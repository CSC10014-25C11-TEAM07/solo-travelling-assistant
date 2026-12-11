"""Offline Catalog Metadata Enrichment CLI powered by `gpt-6.2-sol` (or deterministic heuristic).

Adds rich semantic scheduling tags (`meal_roles`, `ideal_time_slots`, `suitable_groups`,
`vibe_tags`) and cleans noisy `00:00-23:59` opening hours on non-24h food/cafe/sightseeing
places without touching existing fields, photos, or coordinates.

Usage (from repo root):
  # Preview deterministic metadata enrichment (zero API cost):
  .\\backend\\.venv\\Scripts\\python.exe backend/enrich_catalog_with_ai.py --mode heuristic --dry-run

  # Run live GPT-6.2 Sol batched enrichment (reads OPENAI_API_KEY from backend/.env):
  .\\backend\\.venv\\Scripts\\python.exe backend/enrich_catalog_with_ai.py --mode ai --only-missing
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path
import sys
from typing import Any

BACKEND_DIR = Path(__file__).resolve().parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

try:
    from dotenv import load_dotenv

    load_dotenv(BACKEND_DIR / ".env")
except Exception:
    pass

import ai_planner  # noqa: E402
import llm_client  # noqa: E402
import location_metadata as loc_meta  # noqa: E402

ENRICH_DEVELOPER_PROMPT = """Bạn là chuyên gia dữ liệu du lịch Việt Nam.
Cho danh sách địa điểm (tên, loại hình, địa chỉ, mô tả ngắn, giờ mở cửa hiện tại), hãy chuẩn hóa metadata lập lịch thực tế cho từng `place_id`:
- `meal_roles`: chỉ áp dụng cho FOOD/CAFE (các giá trị: BREAKFAST, LUNCH, DINNER, SNACK, COFFEE; để mảng rỗng cho SIGHTSEEING/STAY/UTILITY).
- `ideal_time_slots`: các khung giờ lý tưởng thực tế nhất (SUNRISE, MORNING, LUNCH, AFTERNOON, SUNSET, DINNER, NIGHT).
- `suitable_groups`: nhóm du lịch phù hợp (SOLO, COUPLE, FRIENDS, FAMILY).
- `vibe_tags`: tối đa 4 tag tiếng Anh ngắn chuẩn hóa (vd: nature, coffee, food, checkin, culture, relax, nightlife, cloud_hunting, romantic, local, indoor).
- `clean_open`, `clean_close`: chỉ sửa khi giờ hiện tại là `00:00-23:59` nhưng thực tế địa điểm KHÔNG mở 24/24 (định dạng HH:MM); nếu giờ đã hợp lý hoặc thực sự 24/24 thì giữ nguyên giờ hiện tại.
Xuất JSON đúng schema."""

ENRICH_SCHEMA: dict[str, Any] = {
    "type": "object",
    "properties": {
        "items": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "place_id": {"type": "string"},
                    "meal_roles": {"type": "array", "items": {"type": "string"}},
                    "ideal_time_slots": {"type": "array", "items": {"type": "string"}},
                    "suitable_groups": {"type": "array", "items": {"type": "string"}},
                    "vibe_tags": {"type": "array", "items": {"type": "string"}},
                    "clean_open": {"type": "string"},
                    "clean_close": {"type": "string"},
                },
                "required": [
                    "place_id",
                    "meal_roles",
                    "ideal_time_slots",
                    "suitable_groups",
                    "vibe_tags",
                    "clean_open",
                    "clean_close",
                ],
            },
        }
    },
    "required": ["items"],
}


def _heuristic_enrich_one(place: dict[str, Any]) -> dict[str, Any]:
    norm = dict(place)
    raw_cat = str(place.get("category") or "SIGHTSEEING").upper()
    norm["category"] = "CAFE" if raw_cat == "COFFEE" else raw_cat

    meal_roles = ai_planner.infer_meal_roles(norm)
    ideal_slots = ai_planner.infer_ideal_slots(norm)

    groups: list[str] = []
    for g in ("SOLO", "COUPLE", "FRIENDS", "FAMILY"):
        if ai_planner.group_affinity_score(norm, g) >= -0.2:
            groups.append(g)
    if not groups:
        groups = ["SOLO", "COUPLE", "FRIENDS"]

    vibe = sorted(ai_planner.expand_interests(place.get("interests") or []))[:6]
    return {
        "meal_roles": meal_roles,
        "ideal_time_slots": ideal_slots,
        "suitable_groups": groups,
        "vibe_tags": vibe,
    }


def _is_hhmm(val: str) -> bool:
    parts = (val or "").strip().split(":")
    if len(parts) != 2:
        return False
    try:
        h, m = int(parts[0]), int(parts[1])
        return 0 <= h <= 23 and 0 <= m <= 59
    except Exception:
        return False


def enrich_catalog(
    catalog_path: Path,
    *,
    mode: str = "ai",
    only_missing: bool = True,
    batch_size: int = 20,
    limit: int | None = None,
    dry_run: bool = False,
) -> dict[str, int]:
    records: list[dict[str, Any]] = json.loads(catalog_path.read_text(encoding="utf-8-sig"))
    targets = [
        r for r in records
        if str(r.get("category") or "").upper() in ("SIGHTSEEING", "FOOD", "COFFEE", "CAFE", "EXPERIENCE")
        and (not only_missing or not r.get("ideal_time_slots"))
    ]
    if limit is not None:
        targets = targets[: max(0, limit)]

    by_id = {r["place_id"]: r for r in records}
    updated = 0
    hours_cleaned = 0

    if mode == "heuristic":
        for rec in targets:
            enriched = _heuristic_enrich_one(rec)
            rec.update(enriched)
            rec.update(loc_meta.derive_location_metadata(rec, destination_id="dalat", refine_existing=True))
            updated += 1
    else:
        for i in range(0, len(targets), batch_size):
            batch = targets[i : i + batch_size]
            compact = [
                {
                    "place_id": r["place_id"],
                    "name": r["name"],
                    "category": r.get("category"),
                    "address": r.get("address", ""),
                    "area": r.get("area", ""),
                    "opening_hours": r.get("opening_hours", {}),
                    "interests": r.get("interests", []),
                    "best_time_of_day": r.get("best_time_of_day", []),
                    "road_difficulty": r.get("road_difficulty", "EASY"),
                    "tips": str(r.get("tips") or r.get("solo_tips") or "")[:120],
                }
                for r in batch
            ]
            parsed, meta = llm_client.call_structured_json(
                schema_name="solo_travelling_catalog_enrichment",
                developer_prompt=ENRICH_DEVELOPER_PROMPT,
                user_prompt=json.dumps({"places": compact}, ensure_ascii=False),
                schema=ENRICH_SCHEMA,
                reasoning_effort="low",
                timeout=35.0,
                max_output_tokens=4096,
            )
            if not parsed or not isinstance(parsed.get("items"), list):
                print(f"[batch {i // batch_size + 1}] AI unavailable ({meta.get('provider')}); falling back to heuristic.")
                for rec in batch:
                    rec.update(_heuristic_enrich_one(rec))
                    updated += 1
                continue

            print(f"[batch {i // batch_size + 1}] enriched {len(parsed['items'])} places via {meta.get('provider')}:{meta.get('model')} ({meta.get('latency_ms')}ms)")
            for item in parsed["items"]:
                pid = str(item.get("place_id") or "")
                rec = by_id.get(pid)
                if not rec:
                    continue
                rec["meal_roles"] = [str(x).upper() for x in (item.get("meal_roles") or []) if x]
                rec["ideal_time_slots"] = [str(x).upper() for x in (item.get("ideal_time_slots") or []) if x]
                rec["suitable_groups"] = [str(x).upper() for x in (item.get("suitable_groups") or []) if x]
                rec["vibe_tags"] = [str(x).lower() for x in (item.get("vibe_tags") or []) if x][:6]
                oh = rec.get("opening_hours") or {}
                c_open = str(item.get("clean_open") or "").strip()
                c_close = str(item.get("clean_close") or "").strip()
                if oh.get("open") == "00:00" and oh.get("close") in ("23:59", "24:00") and _is_hhmm(c_open) and _is_hhmm(c_close):
                    if not (c_open == "00:00" and c_close in ("23:59", "24:00")):
                        rec["opening_hours"] = {"open": c_open, "close": c_close}
                        hours_cleaned += 1
                rec.update(loc_meta.derive_location_metadata(rec, destination_id="dalat", refine_existing=True))
                updated += 1

    if not dry_run and updated > 0:
        catalog_path.write_text(json.dumps(records, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    return {"total": len(records), "targeted": len(targets), "updated": updated, "hours_cleaned": hours_cleaned}


def main() -> None:
    parser = argparse.ArgumentParser(description="Enrich Solo Travelling catalog metadata using GPT-6.2 Sol or heuristic.")
    parser.add_argument("--catalog", default=str(BACKEND_DIR / "data" / "dalat_rich_catalog.json"))
    parser.add_argument("--mode", choices=("ai", "heuristic"), default="ai")
    parser.add_argument("--only-missing", action="store_true", help="Skip records that already have ideal_time_slots.")
    parser.add_argument("--batch-size", type=int, default=20)
    parser.add_argument("--limit", type=int, default=None)
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()

    stats = enrich_catalog(
        Path(args.catalog),
        mode=args.mode,
        only_missing=args.only_missing,
        batch_size=args.batch_size,
        limit=args.limit,
        dry_run=args.dry_run,
    )
    print(json.dumps(stats, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
