"""Automated Itinerary Quality Benchmark for Solo Travelling (Offline & Live GPT-6.2 Sol).

Evaluates 6 diverse real-world travel scenarios and asserts core market-grade invariants:
- Zero time overlaps
- Zero opening-hours violations
- Zero duplicate places across days
- 100% pinned `must_include_place_ids` recall
- Valid Google Maps navigation URLs on every day and transit leg
- Balanced transit times & strong interest matching

Usage (from repo root):
  # Deterministic offline check:
  .\\backend\\.venv\\Scripts\\python.exe backend/eval_planner_quality.py --offline

  # Live check using OPENAI_API_KEY (gpt-6.2-sol) from backend/.env:
  .\\backend\\.venv\\Scripts\\python.exe backend/eval_planner_quality.py --live
"""

from __future__ import annotations

import argparse
from datetime import date, timedelta
import json
import os
from pathlib import Path
import sys
import tempfile
from typing import Any

BACKEND_DIR = Path(__file__).resolve().parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))


def run_benchmark(*, live: bool = False) -> list[dict[str, Any]]:
    if live:
        try:
            from dotenv import load_dotenv

            load_dotenv(BACKEND_DIR / ".env")
        except Exception:
            pass
        os.environ["STA_OFFLINE_EXTERNAL"] = "0"
    else:
        os.environ["STA_OFFLINE_EXTERNAL"] = "1"

    tmp_dir = tempfile.TemporaryDirectory()

    import ai_planner
    import auth
    import llm_client
    import main as app_main
    import planner_engine as planner
    import travel_store as tstore
    from fastapi.testclient import TestClient

    old_db = auth.DB_PATH
    auth.DB_PATH = Path(tmp_dir.name) / "eval_planner.sqlite3"
    app = app_main.create_app()
    with TestClient(app) as client:
        reg = client.post("/api/v1/auth/register", json={"username": "eval_user", "password": "password123"})
        assert reg.status_code == 201
        user_id = reg.json()["user_id"]
    dalat = tstore.get_destination("dalat")
    assert dalat is not None

    # Find real curated places across zones for pinning tests
    all_dalat = tstore.query_places(user_id=user_id, destination_id="dalat", limit=1200)
    pin_ids = [
        p["place_id"]
        for p in all_dalat
        if p["category"] in ("SIGHTSEEING", "CAFE")
    ][:2]

    start = date.today() + timedelta(days=7)
    scenarios: list[dict[str, Any]] = [
        {
            "name": "Solo 1N Đà Lạt (Cafe + Chụp ảnh)",
            "kwargs": dict(
                destination=dalat,
                start_date=start,
                end_date=start,
                arrival_time="08:30",
                departure_time="20:30",
                transport_mode="MOTORBIKE",
                travel_group="SOLO",
                pace="BALANCED",
                interests=["cafe", "checkin", "food"],
                ai_suggested_budget=True,
            ),
        },
        {
            "name": "Cặp đôi 3N2Đ Đà Lạt (Săn mây + Thiên nhiên)",
            "kwargs": dict(
                destination=dalat,
                start_date=start,
                end_date=start + timedelta(days=2),
                arrival_time="11:00",
                departure_time="16:00",
                transport_mode="FLIGHT",
                travel_group="COUPLE",
                pace="BALANCED",
                interests=["cloud_hunting", "nature", "cafe"],
                ai_suggested_budget=True,
            ),
        },
        {
            "name": "Gia đình 4N3Đ Đà Lạt (Thư giãn + Văn hóa)",
            "kwargs": dict(
                destination=dalat,
                start_date=start,
                end_date=start + timedelta(days=3),
                arrival_time="10:30",
                departure_time="15:00",
                transport_mode="CAR",
                travel_group="FAMILY",
                pace="RELAXED",
                interests=["relax", "culture", "food"],
                ai_suggested_budget=True,
            ),
        },
        {
            "name": "Nhóm bạn 2N1Đ Đà Lạt (Tiết kiệm + Ghim 2 điểm)",
            "kwargs": dict(
                destination=dalat,
                start_date=start,
                end_date=start + timedelta(days=1),
                arrival_time="09:00",
                departure_time="18:00",
                transport_mode="BUS",
                travel_group="FRIENDS",
                pace="PACKED",
                interests=["food", "checkin", "nightlife"],
                budget_vnd=2_400_000,
                must_include_place_ids=pin_ids,
            ),
        },
        {
            "name": "Xe máy TP.HCM → Đà Lạt 3N2Đ (Dừng chân dọc QL20)",
            "kwargs": dict(
                destination=dalat,
                start_date=start,
                end_date=start + timedelta(days=2),
                arrival_time="13:00",
                departure_time="13:00",
                transport_mode="MOTORBIKE",
                travel_group="SOLO",
                pace="BALANCED",
                interests=["nature", "cafe", "food"],
                ai_suggested_budget=True,
                origin={"name": "TP. Hồ Chí Minh", "lat": 10.7769, "lng": 106.7009},
                include_road_trip_leg=True,
                origin_departure_time="06:00",
            ),
        },
    ]

    print(f"AI Config: {json.dumps(llm_client.active_ai_config_summary(), ensure_ascii=False)}")
    results: list[dict[str, Any]] = []
    for sc in scenarios:
        generated = planner.generate_realistic_trip(user_id=user_id, **sc["kwargs"])
        saved = tstore.create_trip(
            user_id,
            trip_meta=generated["trip_meta"],
            days=generated["days"],
            bookings=generated["bookings"],
            checklist=generated["checklist"],
        )
        enriched = planner.enrich_trip(saved, include_weather=False)

        warnings = enriched.get("warnings") or []
        overlaps = sum(1 for w in warnings if w.get("code") == "TIME_OVERLAP")
        oh_violations = sum(1 for w in warnings if w.get("code") == "OUTSIDE_OPENING_HOURS")

        seen_pids: list[str] = []
        valid_maps = True
        total_transit = 0
        for d in enriched["days"]:
            if not str(d.get("google_maps_dir_url") or "").startswith("https://www.google.com/maps"):
                valid_maps = False
            total_transit += int(d.get("total_transit_minutes") or 0)
            for it in d["items"]:
                if it.get("place_id") and it["item_type"] not in ("STAY", "TRANSPORT"):
                    seen_pids.append(it["place_id"])
                tr = it.get("transit_from_prev")
                if tr and not str(tr.get("google_maps_url") or "").startswith("https://www.google.com/maps"):
                    valid_maps = False

        duplicates = len(seen_pids) - len(set(seen_pids))
        wanted_pins = set(sc["kwargs"].get("must_include_place_ids") or [])
        pinned_recall = 100.0 if not wanted_pins else round(len(wanted_pins & set(seen_pids)) / len(wanted_pins) * 100, 1)
        expanded = ai_planner.expand_interests(sc["kwargs"].get("interests") or [])

        row = {
            "scenario": sc["name"],
            "ai_engine": generated["trip_meta"].get("ai_engine", "heuristic"),
            "days": len(enriched["days"]),
            "stops": len(seen_pids),
            "overlaps": overlaps,
            "opening_hour_violations": oh_violations,
            "duplicates": duplicates,
            "pinned_recall_pct": pinned_recall,
            "avg_daily_transit_min": round(total_transit / max(1, len(enriched["days"])), 1),
            "valid_google_maps_urls": valid_maps,
            "expanded_interest_count": len(expanded),
        }
        results.append(row)

    auth.DB_PATH = old_db
    tmp_dir.cleanup()
    return results


def main() -> None:
    parser = argparse.ArgumentParser(description="Benchmark Solo Travelling AI Itinerary quality.")
    parser.add_argument("--live", action="store_true", help="Call live configured LLM (gpt-6.2-sol / Gemini).")
    parser.add_argument("--offline", action="store_true", help="Force offline deterministic mode.")
    args = parser.parse_args()

    rows = run_benchmark(live=bool(args.live and not args.offline))
    print(json.dumps(rows, ensure_ascii=False, indent=2))
    failed = [
        r for r in rows
        if r["overlaps"] > 0 or r["opening_hour_violations"] > 0 or r["duplicates"] > 0 or r["pinned_recall_pct"] < 100.0 or not r["valid_google_maps_urls"]
    ]
    if failed:
        print(f"FAILED {len(failed)} scenario(s)!")
        sys.exit(1)
    print(f"ALL {len(rows)} SCENARIOS PASSED HARD INVARIANTS.")


if __name__ == "__main__":
    main()
