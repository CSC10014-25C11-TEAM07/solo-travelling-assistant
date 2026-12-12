"""Regression tests for dynamic catalog import (CSV/XLSX, validation, dedup, Admin API, live AI RAG)."""

from __future__ import annotations

import base64
import csv
import os
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch
from zipfile import ZipFile

from fastapi.testclient import TestClient

BACKEND_DIR = Path(__file__).resolve().parents[1]
SCRIPTS_DIR = BACKEND_DIR / "scripts"
for p in (BACKEND_DIR, SCRIPTS_DIR):
    if str(p) not in sys.path:
        sys.path.insert(0, str(p))

import auth
import catalog_import_utils as ciu
import import_places
from main import create_app
import upgrade_store as ustore

# Valid minimal JPEG bytes (>= 100 bytes with JPEG magic header + EOI)
SAMPLE_JPEG_BYTES = b"\xff\xd8\xff\xe0\x00\x10JFIF\x00\x01\x01\x00\x00\x01\x00\x01\x00\x00" + (b"\x00" * 120) + b"\xff\xd9"


def _write_minimal_xlsx(path: Path, headers: list[str], rows: list[list[str]]) -> None:
    """Create a valid minimal .xlsx workbook using stdlib zipfile + XML (no openpyxl required)."""
    all_rows = [headers, *rows]
    row_xml: list[str] = []
    for r_idx, cols in enumerate(all_rows, start=1):
        cells_xml: list[str] = []
        for c_idx, val in enumerate(cols):
            col_letter = chr(ord("A") + c_idx)
            esc = (
                str(val)
                .replace("&", "&amp;")
                .replace("<", "&lt;")
                .replace(">", "&gt;")
            )
            cells_xml.append(f'<c r="{col_letter}{r_idx}" t="inlineStr"><is><t>{esc}</t></is></c>')
        row_xml.append(f'<row r="{r_idx}">{"".join(cells_xml)}</row>')

    sheet_xml = (
        '<?xml version="1.0" encoding="UTF-8"?>'
        '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
        f'<sheetData>{"".join(row_xml)}</sheetData>'
        "</worksheet>"
    )
    with ZipFile(path, "w") as zf:
        zf.writestr("xl/worksheets/sheet1.xml", sheet_xml.encode("utf-8"))


class CatalogImportTests(unittest.TestCase):
    def test_csv_xlsx_validation_and_smart_duplicate_upsert(self):
        base_catalog = ustore.load_rich_catalog()
        mongo = next(p for p in base_catalog if p["place_id"] == "DL-SG-019")

        with tempfile.TemporaryDirectory() as tmp:
            tmp_path = Path(tmp)
            photos_dir = tmp_path / "photos"
            photos_dir.mkdir()
            (photos_dir / "sample_farm.jpg").write_bytes(SAMPLE_JPEG_BYTES)

            # 1. Test CSV with 1 new valid place + 1 smart duplicate (<150m from Mongo Land) + 2 invalid rows
            csv_path = tmp_path / "batch.csv"
            headers = ["name", "category", "address", "lat_lng", "opening_hours", "price_min_vnd", "price_max_vnd", "rating", "image", "notes"]
            rows = [
                # Valid new synthetic place with local photo
                ["Nông Trại Thử Nghiệm Đạ Sar Đà Lạt", "SIGHTSEEING", "Xã Đạ Sar, Lạc Dương, Lâm Đồng", "12.0650, 108.5320", "08:00-16:00", "100k", "150k", "4.6", "sample_farm.jpg", "Nông trại thử nghiệm rừng thông"],
                # Smart duplicate near Mongo Land (within ~40m + similar name -> must UPDATE DL-SG-019!)
                ["Mongo Land Đà Lạt", "SIGHTSEEING", mongo["address"], f"{mongo['lat'] + 0.0002:.5f}, {mongo['lng'] + 0.0002:.5f}", "07:00-17:30", "100000", "140000", "4.7", "", "Cập nhật giá vé mới"],
                # Invalid row: swapped lat/lng
                ["Quán Đảo Tọa Độ", "COFFEE", "Phường 1, Đà Lạt", "108.4365, 11.9412", "07:00-21:00", "50000", "80000", "4.5", "", ""],
                # Invalid row: outside corridor (Hanoi)
                ["Cafe Hồ Gươm", "COFFEE", "Hoàn Kiếm, Hà Nội", "21.0285, 105.8542", "07:00-22:00", "50000", "80000", "4.5", "", ""],
            ]
            with csv_path.open("w", encoding="utf-8-sig", newline="") as f:
                w = csv.writer(f)
                w.writerow(headers)
                w.writerows(rows)

            batch = import_places.prepare_import_batch(
                csv_path, existing_catalog=base_catalog, photos_dir=photos_dir, download_urls=False
            )
            self.assertEqual(batch["total_rows"], 4)
            self.assertEqual(len(batch["inserted_ids"]), 1)
            self.assertEqual(batch["updated_ids"], ["DL-SG-019"])
            self.assertEqual(len(batch["errors"]), 2)
            self.assertTrue(any("đảo ngược" in e.lower() for e in batch["errors"]))
            self.assertTrue(any("ngoài hành lang" in e.lower() for e in batch["errors"]))
            self.assertEqual(len(batch["photos_bytes"]), 1)

            # 2. Test zero-dependency .xlsx reader
            xlsx_path = tmp_path / "batch.xlsx"
            _write_minimal_xlsx(xlsx_path, headers, [rows[0]])
            xlsx_batch = import_places.prepare_import_batch(
                xlsx_path, existing_catalog=base_catalog, photos_dir=photos_dir, download_urls=False
            )
            self.assertEqual(len(xlsx_batch["errors"]), 0)
            self.assertEqual(len(xlsx_batch["inserted_ids"]), 1)
            self.assertEqual(xlsx_batch["places"][0]["price_min_vnd"], 100000)

    def test_admin_import_api_security_live_merge_photos_and_ai_rag(self):
        with tempfile.TemporaryDirectory() as tmp:
            tmp_path = Path(tmp)
            db_path = tmp_path / "import_api.sqlite3"
            photos_dir = tmp_path / "place_photos"

            with (
                patch.object(auth, "DB_PATH", db_path),
                patch.dict(
                    os.environ,
                    {
                        "STA_ADMIN_IMPORT_TOKEN": "",
                        "STA_UPLOADED_PHOTOS_DIR": str(photos_dir),
                        "GEMINI_API_KEY": "",
                        "GOOGLE_API_KEY": "",
                    },
                    clear=False,
                ),
            ):
                app = create_app()
                with TestClient(app) as client:
                    # 1. Fail-closed 503 when STA_ADMIN_IMPORT_TOKEN is not configured
                    r_disabled = client.post(
                        "/api/v1/places/admin/import",
                        headers={"X-Admin-Token": "anything"},
                        json={"places": [{"name": "Test", "category": "COFFEE", "address": "Đà Lạt", "lat_lng": "11.94, 108.43"}]},
                    )
                    self.assertEqual(r_disabled.status_code, 503)
                    self.assertEqual(r_disabled.json()["code"], "ADMIN_IMPORT_DISABLED")

                # 2. Configure admin token -> verify 401 on wrong token, 422 on bad photo, 200 on valid import
                with patch.dict(os.environ, {"STA_ADMIN_IMPORT_TOKEN": "test-secret-admin-token"}, clear=False):
                    with TestClient(app) as client:
                        r_unauth = client.post(
                            "/api/v1/places/admin/import",
                            headers={"X-Admin-Token": "wrong-token"},
                            json={"places": [{"name": "Test", "category": "COFFEE", "address": "Đà Lạt", "lat_lng": "11.94, 108.43"}]},
                        )
                        self.assertEqual(r_unauth.status_code, 401)

                        # Reject spoofed non-image bytes
                        r_bad_photo = client.post(
                            "/api/v1/places/admin/import",
                            headers={"X-Admin-Token": "test-secret-admin-token"},
                            json={
                                "places": [{"name": "Test", "category": "COFFEE", "address": "Đà Lạt", "lat_lng": "11.94, 108.43"}],
                                "photos_base64": {"fake.jpg": base64.b64encode(b"NOT_A_REAL_JPEG" * 20).decode("ascii")},
                            },
                        )
                        self.assertEqual(r_bad_photo.status_code, 422)
                        self.assertEqual(r_bad_photo.json()["code"], "INVALID_PHOTO_PAYLOAD")

                        # Valid live import with real JPEG bytes (zero server reload!)
                        r_ok = client.post(
                            "/api/v1/places/admin/import",
                            headers={"X-Admin-Token": "test-secret-admin-token"},
                            json={
                                "places": [
                                    {
                                        "place_id": "DL-SG-999",
                                        "name": "Nông Trại Cừu Lạc Dương Xanh",
                                        "category": "SIGHTSEEING",
                                        "address": "ĐT723, Lạc Dương, Lâm Đồng",
                                        "lat_lng": "12.0123, 108.4812",
                                        "opening_hours": "07:30-17:30",
                                        "price_min_vnd": 90000,
                                        "price_max_vnd": 120000,
                                        "rating": 4.8,
                                        "image_url": "/api/v1/places/photos/dl-sg-999.jpg",
                                        "notes": "Cánh đồng cừu non dễ thương giữa đồi thông, đường nhựa dễ đi xe tay ga",
                                        "interests": "nature|photo|sheep_farm",
                                    }
                                ],
                                "photos_base64": {
                                    "dl-sg-999.jpg": base64.b64encode(SAMPLE_JPEG_BYTES).decode("ascii")
                                },
                                "dry_run": False,
                            },
                        )
                        self.assertEqual(r_ok.status_code, 200, r_ok.text)
                        body = r_ok.json()
                        base_total = len(ustore.load_rich_catalog())
                        self.assertEqual(body["inserted_ids"], ["DL-SG-999"])
                        self.assertEqual(body["saved_photos"], ["dl-sg-999.jpg"])
                        self.assertEqual(body["total_catalog_count"], base_total)

                        # Verify uploaded photo is served immediately from persistent directory
                        p_resp = client.get("/api/v1/places/photos/dl-sg-999.jpg")
                        self.assertEqual(p_resp.status_code, 200)
                        self.assertEqual(p_resp.headers["content-type"], "image/jpeg")
                        self.assertEqual(p_resp.content, SAMPLE_JPEG_BYTES)

                        # Verify new place immediately appears in Explore API AND AI Assistant RAG!
                        token = client.post("/api/v1/auth/demo-login").json()["access_token"]
                        headers = {"Authorization": f"Bearer {token}"}
                        explore = client.get("/api/v1/places?limit=1000", headers=headers).json()
                        self.assertEqual(explore["total"], base_total)
                        self.assertTrue(any(p["place_id"] == "DL-SG-999" for p in explore["places"]))

                        chat = client.post(
                            "/api/v1/ai/chat",
                            headers=headers,
                            json={"message": "Tìm nông trại cừu ở Lạc Dương Đà Lạt"},
                        ).json()
                        self.assertTrue(
                            any(p["place_id"] == "DL-SG-999" for p in chat.get("suggested_places", [])),
                            f"Expected DL-SG-999 in AI RAG suggestions, got {chat}",
                        )

                        # Verify admin export returns the override cleanly
                        exp = client.get(
                            "/api/v1/places/admin/export",
                            headers={"X-Admin-Token": "test-secret-admin-token"},
                        ).json()
                        self.assertEqual(exp["overrides_count"], 1)
                        self.assertEqual(exp["overrides"][0]["place_id"], "DL-SG-999")

    def test_upgraded_dedup_place_id_phone_and_token_jaccard(self):
        existing_by_id = {
            "DL-CF-032": {
                "place_id": "DL-CF-032",
                "name": "Tiệm Cà Phê Túi Mơ To",
                "lat": 11.9541,
                "lng": 108.4712,
                "google_maps_url": "https://www.google.com/maps/search/?api=1&query=Tui+Mo+To&query_place_id=ChIJ5aTO4wITcTER2e8QW8IBp6k",
                "phone": "0938 622 234",
            }
        }
        # 1. Exact Google query_place_id match even with different name/coords
        dup_pid = ciu.find_duplicate_place(
            "Quán Khác Tên Hoàn Toàn",
            11.9400,
            108.4400,
            None,
            existing_by_id,
            google_maps_url="https://maps.google.com/?query_place_id=ChIJ5aTO4wITcTER2e8QW8IBp6k",
        )
        self.assertIsNotNone(dup_pid)
        self.assertEqual(dup_pid["place_id"], "DL-CF-032")

        # 2. Normalized Vietnamese phone match (+84 vs 0) within 500m
        dup_phone = ciu.find_duplicate_place(
            "Túi Mơ To Garden",
            11.9555,
            108.4720,
            None,
            existing_by_id,
            phone="+84 938-622-234",
        )
        self.assertIsNotNone(dup_phone)
        self.assertEqual(dup_phone["place_id"], "DL-CF-032")

        # 3. Token-Jaccard match within 500m
        dup_tok = ciu.find_duplicate_place(
            "Cà Phê Túi Mơ To",
            11.9560,
            108.4725,
            None,
            existing_by_id,
        )
        self.assertIsNotNone(dup_tok)
        self.assertEqual(dup_tok["place_id"], "DL-CF-032")


if __name__ == "__main__":
    unittest.main()
