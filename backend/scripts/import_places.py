"""Smart CLI importer & snapshot exporter for manually scraped Google Maps places.

Supports:
  - Input formats: .csv (UTF-8 / UTF-8-BOM), .xlsx (zero-dependency stdlib XML parser), .json
  - Photos: local files in --photos-dir AND direct http(s):// URLs (auto-downloaded & verified)
  - Validation: corridor bounds, swapped lat/lng detection, HH:mm hours, prices, smart <150m dedup
  - Modes:
      dry-run : validate and print exact INSERT/UPDATE/ERROR report without modifying anything
      json    : merge into backend/data/dalat_rich_catalog.json + copy photos to backend/static/places/
      sqlite  : upsert directly into local SQLite catalog_places_overrides + persistent place_photos/
      remote  : push via POST /api/v1/places/admin/import (zero code redeploy on PythonAnywhere!)
  - Snapshot export: --export-snapshot pulls overrides from local SQLite or remote API into JSON.
"""

from __future__ import annotations

import argparse
import base64
import csv
import json
import os
from pathlib import Path
import re
import sys
from typing import Any
import xml.etree.ElementTree as ET
from zipfile import ZipFile

import httpx

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

import catalog_import_utils as ciu
import upgrade_store as ustore

CATALOG_JSON_PATH = BACKEND_DIR / "data" / "dalat_rich_catalog.json"
STATIC_PHOTOS_DIR = BACKEND_DIR / "static" / "places"
TEMPLATE_CSV_PATH = BACKEND_DIR / "data" / "places_import_template.csv"

TEMPLATE_HEADERS = [
    "name",
    "category",
    "address",
    "lat_lng",
    "opening_hours",
    "price_min_vnd",
    "price_max_vnd",
    "rating",
    "phone",
    "website_or_fanpage",
    "image",
    "notes",
    # Optional advanced columns (leave blank for smart auto-inference)
    "place_id",
    "area",
    "environment",
    "road_difficulty",
    "best_time_of_day",
    "visit_duration_minutes",
    "interests",
    "solo_friendly",
    "parking_safe",
    "social_highlights",
    "solo_tips",
    "warnings",
]


def _col_letters_to_idx(ref: str) -> int:
    letters = "".join(ch for ch in ref if ch.isalpha()).upper()
    idx = 0
    for ch in letters:
        idx = idx * 26 + (ord(ch) - ord("A") + 1)
    return max(0, idx - 1)


def read_xlsx_rows(path: Path) -> list[tuple[int, dict[str, Any]]]:
    """Zero-dependency .xlsx reader for the first worksheet (handles sharedStrings & inlineStr)."""
    ns_main = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
    with ZipFile(path, "r") as zf:
        shared: list[str] = []
        if "xl/sharedStrings.xml" in zf.namelist():
            root_ss = ET.fromstring(zf.read("xl/sharedStrings.xml"))
            for si in root_ss.findall(f"{ns_main}si"):
                texts = [t.text or "" for t in si.iter(f"{ns_main}t")]
                shared.append("".join(texts))

        sheet_name = next(
            (n for n in sorted(zf.namelist()) if re.fullmatch(r"xl/worksheets/sheet\d+\.xml", n)),
            None,
        )
        if not sheet_name:
            raise ValueError("File .xlsx không chứa worksheet nào.")

        root = ET.fromstring(zf.read(sheet_name))
        sheet_data = root.find(f"{ns_main}sheetData")
        if sheet_data is None:
            return []

        raw_rows: list[tuple[int, list[str]]] = []
        for row_el in sheet_data.findall(f"{ns_main}row"):
            r_num = int(row_el.attrib.get("r", len(raw_rows) + 1))
            cells: dict[int, str] = {}
            for c_el in row_el.findall(f"{ns_main}c"):
                c_ref = c_el.attrib.get("r", "")
                c_idx = _col_letters_to_idx(c_ref) if c_ref else len(cells)
                c_type = c_el.attrib.get("t", "")
                val = ""
                if c_type == "s":
                    v_el = c_el.find(f"{ns_main}v")
                    if v_el is not None and v_el.text is not None and v_el.text.isdigit():
                        s_i = int(v_el.text)
                        val = shared[s_i] if s_i < len(shared) else ""
                elif c_type == "inlineStr":
                    val = "".join(t.text or "" for t in c_el.iter(f"{ns_main}t"))
                else:
                    v_el = c_el.find(f"{ns_main}v")
                    val = (v_el.text or "") if v_el is not None else ""
                cells[c_idx] = val.strip()
            if not cells:
                continue
            max_col = max(cells.keys())
            raw_rows.append((r_num, [cells.get(i, "") for i in range(max_col + 1)]))

    if not raw_rows:
        return []
    headers = [h.strip().lower() for h in raw_rows[0][1]]
    result: list[tuple[int, dict[str, Any]]] = []
    for r_num, vals in raw_rows[1:]:
        row_dict = {headers[i]: (vals[i] if i < len(vals) else "") for i in range(len(headers)) if headers[i]}
        if any(str(v).strip() for v in row_dict.values()):
            result.append((r_num, row_dict))
    return result


def read_input_rows(path: Path) -> list[tuple[int, dict[str, Any]]]:
    suffix = path.suffix.lower()
    if suffix == ".json":
        data = json.loads(path.read_text(encoding="utf-8-sig"))
        if isinstance(data, dict) and "places" in data:
            data = data["places"]
        if not isinstance(data, list):
            raise ValueError("File JSON phải là danh sách object địa điểm.")
        return [(idx, item) for idx, item in enumerate(data, start=1)]
    if suffix == ".xlsx":
        return read_xlsx_rows(path)
    if suffix == ".csv":
        text = None
        for enc in ("utf-8-sig", "utf-8", "cp1258", "latin-1"):
            try:
                text = path.read_text(encoding=enc)
                break
            except UnicodeDecodeError:
                continue
        if text is None:
            raise ValueError(f"Không đọc được encoding của file CSV: {path}")
        reader = csv.DictReader(text.splitlines())
        rows: list[tuple[int, dict[str, Any]]] = []
        for idx, row in enumerate(reader, start=2):
            clean = {(k or "").strip().lower(): (v or "").strip() for k, v in row.items() if k}
            if any(clean.values()):
                rows.append((idx, clean))
        return rows
    raise ValueError(f"Định dạng file chưa hỗ trợ: '{suffix}'. Dùng .csv, .xlsx hoặc .json.")


def _resolve_photo_for_row(
    image_ref: str,
    place_id: str,
    *,
    photos_dir: Path | None,
    download_urls: bool = True,
) -> tuple[str | None, bytes | None, str | None]:
    """Resolve an `image` cell (local filename OR http(s) URL) into (safe_filename, raw_bytes, error)."""
    ref = (image_ref or "").strip()
    if not ref:
        return None, None, None

    # Already an internal served path
    if ref.startswith("/api/v1/places/photos/"):
        return None, None, None

    if ref.lower().startswith(("http://", "https://")):
        if not download_urls:
            return None, None, None
        try:
            with httpx.Client(timeout=15.0, follow_redirects=True, headers={"User-Agent": "SoloTravellingAssistant/1.0"}) as client:
                resp = client.get(ref)
                resp.raise_for_status()
                raw = resp.content
        except Exception as exc:
            return None, None, f"Không tải được ảnh từ URL '{ref}': {type(exc).__name__}"
        ext = ".jpg"
        if raw.startswith(b"\x89PNG\r\n\x1a\n"):
            ext = ".png"
        elif len(raw) >= 12 and raw[:4] == b"RIFF" and raw[8:12] == b"WEBP":
            ext = ".webp"
        fname = f"{place_id.lower()}{ext}"
        ok, info, safe = ciu.validate_photo_bytes(fname, raw)
        if not ok:
            return None, None, info
        return safe, raw, None

    # Local file lookup inside --photos-dir (or direct path)
    candidates: list[Path] = []
    if photos_dir is not None:
        candidates.append(photos_dir / ref)
    p_direct = Path(ref)
    if p_direct.is_file():
        candidates.append(p_direct)
    found = next((c for c in candidates if c.is_file()), None)
    if found is None:
        return None, None, f"Không tìm thấy file ảnh local '{ref}' (kiểm tra --photos-dir)."
    raw = found.read_bytes()
    ext = found.suffix.lower() if found.suffix.lower() in (".jpg", ".jpeg", ".png", ".webp") else ".jpg"
    fname = f"{place_id.lower()}{ext}"
    ok, info, safe = ciu.validate_photo_bytes(fname, raw)
    if not ok:
        return None, None, info
    return safe, raw, None


def _enrich_row_with_gemini(place: dict[str, Any], notes: str) -> dict[str, Any]:
    """Optional AI enrichment for highlights/tips/warnings when --enrich-ai is explicitly passed."""
    try:
        import ai_service
    except Exception:
        return place
    schema = {
        "type": "object",
        "properties": {
            "social_highlights": {"type": "array", "items": {"type": "string"}},
            "solo_tips": {"type": "string"},
            "warnings": {"type": "array", "items": {"type": "string"}},
            "interests": {"type": "array", "items": {"type": "string"}},
        },
        "required": ["social_highlights", "solo_tips", "warnings", "interests"],
    }
    parsed, _, _ = ai_service._call_gemini_json(
        system_instruction=(
            "Bạn là biên tập viên dữ liệu phượt xe máy TP.HCM ⇄ Đà Lạt. "
            "CHỈ dựa vào thông tin địa điểm và ghi chú người dùng cung cấp (tuyệt đối không bịa giá, giờ hay địa chỉ mới), "
            "viết ngắn gọn bằng tiếng Việt: 2 social_highlights, 1 solo_tips thiết thực, 0-2 warnings nếu cần, và 2-4 tag interests tiếng Anh."
        ),
        prompt=json.dumps({"place": place, "user_notes": notes}, ensure_ascii=False),
        schema=schema,
        timeout=12.0,
        operation="catalog_import_enrich",
    )
    if parsed:
        if parsed.get("social_highlights"):
            place["social_highlights"] = [str(x).strip() for x in parsed["social_highlights"][:3] if str(x).strip()]
        if parsed.get("solo_tips"):
            place["solo_tips"] = str(parsed["solo_tips"]).strip()[:240]
        if parsed.get("warnings") is not None:
            place["warnings"] = [str(x).strip() for x in parsed["warnings"][:3] if str(x).strip()]
        if parsed.get("interests"):
            place["interests"] = [ciu.norm_text(str(x)).replace(" ", "_") for x in parsed["interests"][:5] if str(x).strip()]
    return place


def prepare_import_batch(
    input_path: Path,
    *,
    existing_catalog: list[dict[str, Any]],
    photos_dir: Path | None = None,
    download_urls: bool = True,
    enrich_ai: bool = False,
) -> dict[str, Any]:
    rows = read_input_rows(input_path)
    existing_by_id = {item["place_id"]: dict(item) for item in existing_catalog}

    prepared_places: list[dict[str, Any]] = []
    photos_bytes: dict[str, bytes] = {}
    inserted_ids: list[str] = []
    updated_ids: list[str] = []
    errors: list[str] = []

    for row_num, raw in rows:
        row_label = f"Dòng {row_num}"
        img_ref = str(raw.get("image") or raw.get("image_file") or raw.get("image_url") or "").strip()
        # Don't pass raw external/local filename directly as image_url before resolving photo bytes
        raw_for_val = dict(raw)
        if img_ref and not img_ref.startswith("/api/v1/places/photos/"):
            raw_for_val["image_url"] = ""

        normalized, err, action = ciu.normalize_and_validate_place(
            raw_for_val, existing_by_id, row_label=row_label
        )
        if err or normalized is None:
            errors.append(err or f"{row_label}: dữ liệu không hợp lệ.")
            continue

        if img_ref:
            fname, pbytes, perr = _resolve_photo_for_row(
                img_ref, normalized["place_id"], photos_dir=photos_dir, download_urls=download_urls
            )
            if perr:
                errors.append(f"{row_label} ({normalized['name']}): {perr}")
                continue
            if fname and pbytes:
                photos_bytes[fname] = pbytes
                normalized["image_url"] = f"/api/v1/places/photos/{fname}"

        if enrich_ai:
            normalized = _enrich_row_with_gemini(normalized, str(raw.get("notes") or ""))

        normalized["_row_label"] = row_label
        prepared_places.append(normalized)
        existing_by_id[normalized["place_id"]] = {k: v for k, v in normalized.items() if k != "_row_label"}
        if action == "UPDATE":
            updated_ids.append(normalized["place_id"])
        else:
            inserted_ids.append(normalized["place_id"])

    return {
        "total_rows": len(rows),
        "places": prepared_places,
        "photos_bytes": photos_bytes,
        "inserted_ids": inserted_ids,
        "updated_ids": updated_ids,
        "errors": errors,
        "merged_catalog": list(existing_by_id.values()),
    }


def export_snapshot_to_json(*, api_url: str | None = None, admin_token: str | None = None) -> dict[str, Any]:
    base_list = json.loads(CATALOG_JSON_PATH.read_text(encoding="utf-8-sig")) if CATALOG_JSON_PATH.is_file() else []
    merged: dict[str, dict[str, Any]] = {item["place_id"]: item for item in base_list}

    if api_url:
        token = (admin_token or os.environ.get("STA_ADMIN_IMPORT_TOKEN") or "").strip()
        if not token:
            raise RuntimeError("Thiếu STA_ADMIN_IMPORT_TOKEN để export từ remote API.")
        with httpx.Client(timeout=25.0) as client:
            resp = client.get(
                f"{api_url.rstrip('/')}/api/v1/places/admin/export",
                headers={"X-Admin-Token": token},
            )
            resp.raise_for_status()
            overrides = resp.json().get("overrides", [])
    else:
        ustore.initialize_upgrade_db()
        overrides = ustore.list_catalog_overrides()

    for ov in overrides:
        merged[ov["place_id"]] = ov

    out_list = list(merged.values())
    CATALOG_JSON_PATH.write_text(json.dumps(out_list, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return {"overrides_merged": len(overrides), "total_catalog_count": len(out_list), "path": str(CATALOG_JSON_PATH)}


def write_default_template(dest: Path = TEMPLATE_CSV_PATH) -> Path:
    sample_rows = [
        {
            "name": "Tiệm Cà Phê Bình Minh Ơi",
            "category": "COFFEE",
            "address": "89 Hoàng Hoa Thám, Phường 10, Đà Lạt",
            "lat_lng": "11.9301, 108.4634",
            "opening_hours": "04:30-22:00",
            "price_min_vnd": "55000",
            "price_max_vnd": "85000",
            "rating": "4.7",
            "phone": "",
            "website_or_fanpage": "https://www.facebook.com/tiemcaphebinhminhoi",
            "image": "",
            "notes": "Quán săn mây cực nổi tiếng gần trung tâm, có bán bánh căn sáng, đường dễ đi cho xe tay ga",
            "environment": "MIXED",
            "road_difficulty": "EASY",
            "best_time_of_day": "MORNING|AFTERNOON",
            "interests": "coffee|sunrise|chill|photo",
        },
        {
            "name": "Quán Nướng Ngói Cu Đức",
            "category": "FOOD",
            "address": "6A Nguyễn Lương Bằng, Phường 2, Đà Lạt",
            "lat_lng": "11.9467, 108.4316",
            "opening_hours": "10:00-22:00",
            "price_min_vnd": "120000",
            "price_max_vnd": "250000",
            "rating": "4.5",
            "phone": "0907686848",
            "website_or_fanpage": "",
            "image": "",
            "notes": "Nướng ngói đặc sản Đà Lạt, có chỗ ngồi trong nhà ấm áp, hợp ăn tối trời lạnh",
            "environment": "INDOOR",
            "road_difficulty": "EASY",
            "best_time_of_day": "EVENING",
            "interests": "food|chill",
        },
        {
            "name": "Vườn Thú Zoodoo Đà Lạt",
            "category": "SIGHTSEEING",
            "address": "Tiểu khu 94A, Xã Đạ Nhim, Lạc Dương, Lâm Đồng",
            "lat_lng": "12.1489, 108.5873",
            "opening_hours": "08:00-16:00",
            "price_min_vnd": "100000",
            "price_max_vnd": "150000",
            "rating": "4.6",
            "phone": "0905333861",
            "website_or_fanpage": "https://zoodoo.vn",
            "image": "",
            "notes": "Nông trại thú thân thiện giữa rừng thông, cách trung tâm ~35km đường đèo đẹp nhưng nên đi buổi sáng và đặt vé trước",
            "environment": "OUTDOOR",
            "road_difficulty": "MODERATE",
            "best_time_of_day": "MORNING|AFTERNOON",
            "interests": "nature|photo",
        },
    ]
    dest.parent.mkdir(parents=True, exist_ok=True)
    with dest.open("w", encoding="utf-8-sig", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=TEMPLATE_HEADERS)
        writer.writeheader()
        for r in sample_rows:
            writer.writerow({k: r.get(k, "") for k in TEMPLATE_HEADERS})
    return dest


def main() -> int:
    parser = argparse.ArgumentParser(description="Validate and import manually scraped places into Solo Travelling Assistant.")
    parser.add_argument("--input", type=Path, help="Đường dẫn file .csv, .xlsx hoặc .json")
    parser.add_argument("--photos-dir", type=Path, default=None, help="Thư mục chứa ảnh local (.jpg/.png/.webp)")
    parser.add_argument(
        "--mode",
        choices=("dry-run", "json", "sqlite", "remote"),
        default="dry-run",
        help="Chế độ chạy: dry-run (mặc định), json (ghi vào dalat_rich_catalog.json), sqlite (SQLite local), remote (API backend)",
    )
    parser.add_argument("--api-url", default="http://127.0.0.1:8002", help="Base URL backend cho --mode remote hoặc --export-snapshot")
    parser.add_argument("--admin-token", default=None, help="Admin token (mặc định đọc env STA_ADMIN_IMPORT_TOKEN)")
    parser.add_argument("--skip-invalid", action="store_true", help="Bỏ qua dòng lỗi và vẫn nạp các dòng hợp lệ")
    parser.add_argument("--no-download-urls", action="store_true", help="Không tải ảnh từ URL http(s)")
    parser.add_argument("--enrich-ai", action="store_true", help="Dùng Gemini (nếu đã cấu hình key) để làm đẹp highlights/tips")
    parser.add_argument("--export-snapshot", action="store_true", help="Xuất các địa điểm đã import động về dalat_rich_catalog.json")
    parser.add_argument("--write-template", action="store_true", help="Tạo lại file mẫu places_import_template.csv")
    args = parser.parse_args()

    if args.write_template:
        p = write_default_template()
        print(f"Created template: {p}")
        return 0

    if args.export_snapshot:
        res = export_snapshot_to_json(
            api_url=args.api_url if "--api-url" in sys.argv else None,
            admin_token=args.admin_token,
        )
        print(json.dumps(res, ensure_ascii=False, indent=2))
        return 0

    if not args.input or not args.input.is_file():
        print("ERROR: Vui lòng truyền --input <file.csv|.xlsx|.json> hợp lệ.", file=sys.stderr)
        return 2

    base_catalog = json.loads(CATALOG_JSON_PATH.read_text(encoding="utf-8-sig")) if CATALOG_JSON_PATH.is_file() else []
    batch = prepare_import_batch(
        args.input,
        existing_catalog=base_catalog,
        photos_dir=args.photos_dir,
        download_urls=not args.no_download_urls,
        enrich_ai=args.enrich_ai,
    )

    print(
        f"[{args.mode.upper()}] Rows={batch['total_rows']} | "
        f"INSERT={len(batch['inserted_ids'])} | UPDATE={len(batch['updated_ids'])} | "
        f"PHOTOS={len(batch['photos_bytes'])} | ERRORS={len(batch['errors'])}"
    )
    if batch["inserted_ids"]:
        print("  + Insert:", ", ".join(batch["inserted_ids"]))
    if batch["updated_ids"]:
        print("  ~ Update:", ", ".join(batch["updated_ids"]))
    for err in batch["errors"]:
        print("  ! ERROR:", err)

    if batch["errors"] and not args.skip_invalid:
        print("ABORTED: Có dòng lỗi. Hãy sửa lỗi trên hoặc truyền --skip-invalid.", file=sys.stderr)
        return 1

    if args.mode == "dry-run":
        print("DRY-RUN COMPLETE (không ghi dữ liệu).")
        return 0

    clean_places = [{k: v for k, v in p.items() if k != "_row_label"} for p in batch["places"]]

    if args.mode == "json":
        STATIC_PHOTOS_DIR.mkdir(parents=True, exist_ok=True)
        for fname, raw in batch["photos_bytes"].items():
            (STATIC_PHOTOS_DIR / fname).write_bytes(raw)
        CATALOG_JSON_PATH.write_text(
            json.dumps(batch["merged_catalog"], ensure_ascii=False, indent=2) + "\n",
            encoding="utf-8",
        )
        print(f"SAVED JSON: {len(batch['merged_catalog'])} places -> {CATALOG_JSON_PATH}")
        return 0

    if args.mode == "sqlite":
        ustore.initialize_upgrade_db()
        if batch["photos_bytes"]:
            pdir = ustore.get_uploaded_photos_dir()
            pdir.mkdir(parents=True, exist_ok=True)
            for fname, raw in batch["photos_bytes"].items():
                (pdir / fname).write_bytes(raw)
        ustore.upsert_catalog_overrides(clean_places)
        print(f"SAVED SQLITE: {len(clean_places)} places upserted into catalog_places_overrides.")
        return 0

    if args.mode == "remote":
        token = (args.admin_token or os.environ.get("STA_ADMIN_IMPORT_TOKEN") or "").strip()
        if not token:
            print("ERROR: Thiếu --admin-token hoặc biến môi trường STA_ADMIN_IMPORT_TOKEN.", file=sys.stderr)
            return 2
        photos_b64 = {fname: base64.b64encode(raw).decode("ascii") for fname, raw in batch["photos_bytes"].items()}
        with httpx.Client(timeout=45.0) as client:
            resp = client.post(
                f"{args.api_url.rstrip('/')}/api/v1/places/admin/import",
                headers={"X-Admin-Token": token},
                json={
                    "places": batch["places"],
                    "photos_base64": photos_b64,
                    "dry_run": False,
                    "skip_invalid": args.skip_invalid,
                },
            )
            if resp.status_code >= 400:
                print(f"REMOTE ERROR ({resp.status_code}): {resp.text}", file=sys.stderr)
                return 1
            print("REMOTE OK:", json.dumps(resp.json(), ensure_ascii=False, indent=2))
        return 0

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
