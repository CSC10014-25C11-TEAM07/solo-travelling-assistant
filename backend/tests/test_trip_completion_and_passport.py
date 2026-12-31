"""Comprehensive unit & integration tests for Post-Trip Proof-of-Completion,
Check-in Photo Storage, Offline Queue Sync, Trip Memory Recap, Clone/Remix,
Multi-Destination Passport Stamps, 12 Tiered Achievements, and AI Memory Loop.
"""

from __future__ import annotations

import base64
from datetime import date, datetime, timedelta, timezone
import os
from pathlib import Path
import sys
import tempfile
import unittest

from fastapi.testclient import TestClient

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

import auth
import main as app_main
import travel_store as tstore

# Minimal valid 1x1 PNG (> 100 bytes padded with trailing benign bytes so magic-byte + size checks pass)
_VALID_PNG_BASE64 = base64.b64encode(
    b"\x89PNG\r\n\x1a\n"
    b"\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01\x08\x02\x00\x00\x00\x90wS\xde"
    b"\x00\x00\x00\x0cIDATx\x9cc\xf8\xcf\xc0\x00\x00\x03\x01\x01\x00\x18\xdd\x8d\xb0"
    b"\x00\x00\x00\x00IEND\xaeB`\x82"
    + b"\x00" * 64
).decode("ascii")

_VALID_JPEG_BASE64 = base64.b64encode(
    b"\xff\xd8\xff\xe0\x00\x10JFIF\x00\x01\x01\x00\x00\x01\x00\x01\x00\x00"
    + b"\x00" * 140
    + b"\xff\xd9"
).decode("ascii")


def _today_vn() -> date:
    return datetime.now(timezone(timedelta(hours=7))).date()


class TripCompletionAndPassportTests(unittest.TestCase):
    def setUp(self):
        self._old_offline = os.environ.get("STA_OFFLINE_EXTERNAL")
        self._old_sim = os.environ.get("STA_ALLOW_SIMULATED_CHECKIN")
        self._old_photos = os.environ.get("STA_CHECKIN_PHOTOS_DIR")
        os.environ["STA_OFFLINE_EXTERNAL"] = "1"
        os.environ.pop("STA_ALLOW_SIMULATED_CHECKIN", None)

        self._tmp = tempfile.TemporaryDirectory()
        self._old_db = auth.DB_PATH
        auth.DB_PATH = Path(self._tmp.name) / "test_completion.sqlite3"
        os.environ["STA_CHECKIN_PHOTOS_DIR"] = str(Path(self._tmp.name) / "checkin_photos")

        self.app = app_main.create_app()
        self.client_cm = TestClient(self.app)
        self.client = self.client_cm.__enter__()

        reg = self.client.post("/api/v1/auth/register", json={"username": "explorer_v3", "password": "password123"})
        self.assertEqual(reg.status_code, 201, reg.text)
        log = self.client.post("/api/v1/auth/login", json={"username": "explorer_v3", "password": "password123"})
        self.assertEqual(log.status_code, 200, log.text)
        self.headers = {"Authorization": f"Bearer {log.json()['access_token']}"}

    def tearDown(self):
        self.client_cm.__exit__(None, None, None)
        auth.DB_PATH = self._old_db
        self._tmp.cleanup()
        if self._old_offline is None:
            os.environ.pop("STA_OFFLINE_EXTERNAL", None)
        else:
            os.environ["STA_OFFLINE_EXTERNAL"] = self._old_offline
        if self._old_sim is None:
            os.environ.pop("STA_ALLOW_SIMULATED_CHECKIN", None)
        else:
            os.environ["STA_ALLOW_SIMULATED_CHECKIN"] = self._old_sim
        if self._old_photos is None:
            os.environ.pop("STA_CHECKIN_PHOTOS_DIR", None)
        else:
            os.environ["STA_CHECKIN_PHOTOS_DIR"] = self._old_photos

    def _create_manual_trip_with_stops(
        self,
        *,
        destination_id: str = "dalat",
        destination_name: str | None = None,
        destination_lat: float | None = None,
        destination_lng: float | None = None,
        start_date: date | None = None,
        end_date: date | None = None,
        travel_group: str = "SOLO",
        budget_vnd: int = 2_000_000,
        stops: list[dict] | None = None,
    ) -> tuple[str, list[dict]]:
        s_date = start_date or _today_vn()
        e_date = end_date or (s_date + timedelta(days=1))
        payload: dict = {
            "destination_id": destination_id,
            "start_date": s_date.isoformat(),
            "end_date": e_date.isoformat(),
            "travel_group": travel_group,
            "budget_vnd": budget_vnd,
        }
        if destination_name:
            payload["destination_name"] = destination_name
        if destination_lat is not None:
            payload["destination_lat"] = destination_lat
        if destination_lng is not None:
            payload["destination_lng"] = destination_lng

        res = self.client.post("/api/v3/trips", headers=self.headers, json=payload)
        self.assertEqual(res.status_code, 201, res.text)
        trip_id = res.json()["trip"]["trip_id"]

        default_stops = stops or [
            {"day": 1, "item_type": "SIGHTSEEING", "title": "Đồi Chè Cầu Đất Săn Mây", "start_time": "05:30", "lat": 11.9404, "lng": 108.4583, "duration_minutes": 60, "estimated_cost_vnd": 0},
            {"day": 1, "item_type": "CAFE", "title": "Tiệm Cà Phê Túi Mơ To", "start_time": "08:30", "lat": 11.9470, "lng": 108.4620, "duration_minutes": 60, "estimated_cost_vnd": 75_000},
            {"day": 1, "item_type": "FOOD", "title": "Bánh Căn Lệ Yersin", "start_time": "11:30", "lat": 11.9410, "lng": 108.4450, "duration_minutes": 50, "estimated_cost_vnd": 80_000},
            {"day": 1, "item_type": "SIGHTSEEING", "title": "Bảo tàng Lâm Đồng", "start_time": "14:00", "lat": 11.9445, "lng": 108.4545, "duration_minutes": 75, "estimated_cost_vnd": 50_000},
            {"day": 2, "item_type": "FOOD", "title": "Lẩu Gà Lá É Tao Ngộ", "start_time": "11:30", "lat": 11.9380, "lng": 108.4410, "duration_minutes": 60, "estimated_cost_vnd": 200_000},
        ]

        added_items: list[dict] = []
        for s in default_stops:
            add_res = self.client.post(
                f"/api/v3/trips/{trip_id}/days/{s['day']}/items",
                headers=self.headers,
                json={
                    "item_type": s["item_type"],
                    "title": s["title"],
                    "start_time": s["start_time"],
                    "lat": s["lat"],
                    "lng": s["lng"],
                    "duration_minutes": s.get("duration_minutes", 60),
                    "estimated_cost_vnd": s.get("estimated_cost_vnd", 50_000),
                },
            )
            self.assertEqual(add_res.status_code, 201, add_res.text)
            added_id = add_res.json()["added_item_id"]
            added_items.append({**s, "item_id": added_id})
        return trip_id, added_items

    def test_geofence_accuracy_and_photo_assisted_rules(self):
        today = _today_vn()
        trip_id, items = self._create_manual_trip_with_stops(start_date=today, end_date=today + timedelta(days=1))
        t0 = datetime(today.year, today.month, today.day, 1, 0, 0, tzinfo=timezone.utc)  # 08:00 VN

        # 1. Within 250m with 20m accuracy -> GPS_VERIFIED
        r1 = self.client.post(
            f"/api/v3/trips/{trip_id}/items/{items[0]['item_id']}/checkin",
            headers=self.headers,
            json={
                "lat": items[0]["lat"] + 0.0004,  # ~45m
                "lng": items[0]["lng"],
                "accuracy_m": 20.0,
                "client_captured_at": t0.isoformat(),
                "mood": "AMAZING",
                "note": "Biển mây siêu đẹp",
                "actual_cost_vnd": 60_000,
                "photo_base64": _VALID_JPEG_BASE64,
            },
        )
        self.assertEqual(r1.status_code, 200, r1.text)
        chk1 = r1.json()["checkin"]
        self.assertEqual(chk1["method"], "GPS_VERIFIED")
        self.assertEqual(chk1["trust_weight"], 1.0)
        self.assertTrue(chk1["photo_url"].endswith(".jpg"))

        # Verify served photo endpoint works & blocks path traversal
        photo_path = "/api/v3/checkins/photos/" + chk1["photo_url"].split("/")[-1]
        img_res = self.client.get(photo_path)
        self.assertEqual(img_res.status_code, 200)
        self.assertEqual(img_res.headers["content-type"], "image/jpeg")

        bad_path = self.client.get("/api/v3/checkins/photos/..%2Ftravel_schema.sql")
        self.assertEqual(bad_path.status_code, 404)

        # 2. 5 km away -> SELF_LOGGED with OUT_OF_GEOFENCE
        r2 = self.client.post(
            f"/api/v3/trips/{trip_id}/items/{items[1]['item_id']}/checkin",
            headers=self.headers,
            json={
                "lat": items[1]["lat"] + 0.05,  # ~5.5 km
                "lng": items[1]["lng"],
                "accuracy_m": 25.0,
                "client_captured_at": (t0 + timedelta(hours=1)).isoformat(),
            },
        )
        self.assertEqual(r2.status_code, 200, r2.text)
        self.assertEqual(r2.json()["checkin"]["method"], "SELF_LOGGED")
        self.assertIn("OUT_OF_GEOFENCE", r2.json()["checkin"]["flags"])

        # 3. IP-level accuracy 1500m WITHOUT photo -> rejected from GPS_VERIFIED
        r3 = self.client.post(
            f"/api/v3/trips/{trip_id}/items/{items[2]['item_id']}/checkin",
            headers=self.headers,
            json={
                "lat": items[2]["lat"],
                "lng": items[2]["lng"],
                "accuracy_m": 1500.0,
                "client_captured_at": (t0 + timedelta(hours=2)).isoformat(),
            },
        )
        self.assertEqual(r3.status_code, 200, r3.text)
        self.assertEqual(r3.json()["checkin"]["method"], "SELF_LOGGED")
        self.assertIn("LOW_GPS_ACCURACY", r3.json()["checkin"]["flags"])

        # 4. Noisy highland GPS (900m) WITH photo -> PHOTO_ASSISTED (0.6 trust weight)
        r4 = self.client.post(
            f"/api/v3/trips/{trip_id}/items/{items[3]['item_id']}/checkin",
            headers=self.headers,
            json={
                "lat": items[3]["lat"] + 0.001,
                "lng": items[3]["lng"],
                "accuracy_m": 900.0,
                "client_captured_at": (t0 + timedelta(hours=3)).isoformat(),
                "photo_base64": _VALID_PNG_BASE64,
            },
        )
        self.assertEqual(r4.status_code, 200, r4.text)
        self.assertEqual(r4.json()["checkin"]["method"], "PHOTO_ASSISTED")
        self.assertAlmostEqual(r4.json()["checkin"]["trust_weight"], 0.6)

        # 5. Invalid photo payload -> HTTP 422
        r_bad = self.client.post(
            f"/api/v3/trips/{trip_id}/items/{items[4]['item_id']}/checkin",
            headers=self.headers,
            json={"photo_base64": base64.b64encode(b"NOT_AN_IMAGE_" * 20).decode("ascii")},
        )
        self.assertEqual(r_bad.status_code, 422)

        # 6. Production ignores simulate_gps=True when STA_ALLOW_SIMULATED_CHECKIN is OFF
        r_sim = self.client.post(
            f"/api/v3/trips/{trip_id}/items/{items[4]['item_id']}/checkin",
            headers=self.headers,
            json={"simulate_gps": True},
        )
        self.assertEqual(r_sim.status_code, 200)
        self.assertEqual(r_sim.json()["checkin"]["method"], "SELF_LOGGED")

    def test_anti_teleportation_blocks_verified_and_partial(self):
        today = _today_vn()
        stops = [
            {"day": 1, "item_type": "SIGHTSEEING", "title": "Điểm Bắc", "start_time": "08:00", "lat": 11.9400, "lng": 108.4400},
            {"day": 1, "item_type": "CAFE", "title": "Điểm Nam 20km", "start_time": "10:00", "lat": 12.1200, "lng": 108.4400},
        ]
        trip_id, items = self._create_manual_trip_with_stops(start_date=today, end_date=today, stops=stops)
        t0 = datetime(today.year, today.month, today.day, 2, 0, 0, tzinfo=timezone.utc)

        r1 = self.client.post(
            f"/api/v3/trips/{trip_id}/items/{items[0]['item_id']}/checkin",
            headers=self.headers,
            json={"lat": 11.9400, "lng": 108.4400, "accuracy_m": 15.0, "client_captured_at": t0.isoformat()},
        )
        self.assertEqual(r1.json()["checkin"]["method"], "GPS_VERIFIED")

        # 20 km jump in 2 minutes (~600 km/h) -> IMPOSSIBLE_SPEED
        r2 = self.client.post(
            f"/api/v3/trips/{trip_id}/items/{items[1]['item_id']}/checkin",
            headers=self.headers,
            json={
                "lat": 12.1200,
                "lng": 108.4400,
                "accuracy_m": 15.0,
                "client_captured_at": (t0 + timedelta(minutes=2)).isoformat(),
            },
        )
        self.assertEqual(r2.json()["checkin"]["method"], "SELF_LOGGED")
        self.assertIn("IMPOSSIBLE_SPEED", r2.json()["checkin"]["flags"])

        prev = self.client.get(f"/api/v3/trips/{trip_id}/completion-preview", headers=self.headers).json()["preview"]
        self.assertEqual(prev["verification_tier"], "SELF_LOGGED")
        self.assertGreaterEqual(prev["teleport_flags_count"], 1)
        self.assertLessEqual(prev["verification_score"], 25)

    def test_future_trip_cannot_be_verified(self):
        future_start = _today_vn() + timedelta(days=7)
        trip_id, items = self._create_manual_trip_with_stops(start_date=future_start, end_date=future_start + timedelta(days=1))
        t_future = datetime(future_start.year, future_start.month, future_start.day, 2, 0, 0, tzinfo=timezone.utc)

        for idx, it in enumerate(items[:4]):
            self.client.post(
                f"/api/v3/trips/{trip_id}/items/{it['item_id']}/checkin",
                headers=self.headers,
                json={
                    "lat": it["lat"],
                    "lng": it["lng"],
                    "accuracy_m": 15.0,
                    "client_captured_at": (t_future + timedelta(hours=idx)).isoformat(),
                },
            )
        prev = self.client.get(f"/api/v3/trips/{trip_id}/completion-preview", headers=self.headers).json()["preview"]
        self.assertTrue(prev["is_future_trip"])
        self.assertEqual(prev["verification_tier"], "SELF_LOGGED")

    def test_70_60_thresholds_and_partial_and_self_logged_tiers(self):
        today = _today_vn()
        # 5 meaningful stops:
        # - 3/5 visited (60% < 70%) with 3 GPS -> PARTIALLY_VERIFIED (NOT VERIFIED!)
        # - 4/5 visited (80% >= 70%) with 2 GPS (50% < 60%) -> PARTIALLY_VERIFIED (NOT VERIFIED!)
        # - 4/5 visited (80% >= 70%) with 3 GPS (75% >= 60%) -> VERIFIED!
        trip_id, items = self._create_manual_trip_with_stops(start_date=today, end_date=today + timedelta(days=1))
        t0 = datetime(today.year, today.month, today.day, 1, 0, 0, tzinfo=timezone.utc)

        # Check-in 1 & 2 with GPS
        for idx in (0, 1):
            res = self.client.post(
                f"/api/v3/trips/{trip_id}/items/{items[idx]['item_id']}/checkin",
                headers=self.headers,
                json={"lat": items[idx]["lat"], "lng": items[idx]["lng"], "accuracy_m": 15.0, "client_captured_at": (t0 + timedelta(hours=idx)).isoformat()},
            )
            self.assertEqual(res.json()["checkin"]["method"], "GPS_VERIFIED")

        # Check-in 3 & 4 self-logged (no GPS) -> 4/5 visited (80%), 2/4 GPS (50% < 60% threshold!)
        for idx in (2, 3):
            res = self.client.post(
                f"/api/v3/trips/{trip_id}/items/{items[idx]['item_id']}/checkin",
                headers=self.headers,
                json={"note": "Tự ghi nhận"},
            )
            self.assertEqual(res.json()["checkin"]["method"], "SELF_LOGGED")

        prev_below_60 = self.client.get(f"/api/v3/trips/{trip_id}/completion-preview", headers=self.headers).json()["preview"]
        self.assertEqual(prev_below_60["verification_tier"], "PARTIALLY_VERIFIED")

        # Upgrade stop 3 with real GPS -> 4/5 visited (80% >= 70%), 3/4 GPS (75% >= 60%) -> VERIFIED!
        res3_gps = self.client.post(
            f"/api/v3/trips/{trip_id}/items/{items[2]['item_id']}/checkin",
            headers=self.headers,
            json={
                "lat": items[2]["lat"],
                "lng": items[2]["lng"],
                "accuracy_m": 18.0,
                "client_captured_at": (t0 + timedelta(hours=2)).isoformat(),
                "actual_cost_vnd": 85_000,
            },
        )
        self.assertEqual(res3_gps.json()["checkin"]["method"], "GPS_VERIFIED")

        prev_verified = self.client.get(f"/api/v3/trips/{trip_id}/completion-preview", headers=self.headers).json()["preview"]
        self.assertEqual(prev_verified["verification_tier"], "VERIFIED")
        self.assertGreaterEqual(prev_verified["verification_score"], 70)

    def test_offline_sync_complete_recap_clone_passport_achievements_and_ai_memory(self):
        today = _today_vn()

        # Trip 1: SELF_LOGGED trip in Đà Nẵng -> creates stamp (SELF_LOGGED) but unlocks ZERO achievements!
        dn_stops = [
            {"day": 1, "item_type": "SIGHTSEEING", "title": "Bãi biển Mỹ Khê", "start_time": "08:00", "lat": 16.0595, "lng": 108.2465},
            {"day": 1, "item_type": "FOOD", "title": "Mì Quảng Bà Mua", "start_time": "11:30", "lat": 16.0680, "lng": 108.2210},
        ]
        dn_trip_id, dn_items = self._create_manual_trip_with_stops(
            destination_id="danang",
            start_date=today,
            end_date=today,
            stops=dn_stops,
        )
        for it in dn_items:
            self.client.post(f"/api/v3/trips/{dn_trip_id}/items/{it['item_id']}/checkin", headers=self.headers, json={})
        dn_comp = self.client.post(
            f"/api/v3/trips/{dn_trip_id}/complete",
            headers=self.headers,
            json={"overall_rating": 4, "reflection_note": "Điểm tự ghi nhận"},
        )
        self.assertEqual(dn_comp.status_code, 200, dn_comp.text)
        self.assertEqual(dn_comp.json()["completion"]["verification_tier"], "SELF_LOGGED")
        self.assertEqual(len(dn_comp.json()["newly_unlocked"]), 0)

        # Trip 2: VERIFIED SOLO trip in Đà Lạt synced via offline queue (4/5 stops = 80% visited, 4/4 = 100% GPS!)
        dl_trip_id, dl_items = self._create_manual_trip_with_stops(
            destination_id="dalat",
            start_date=today,
            end_date=today + timedelta(days=1),
            travel_group="SOLO",
            budget_vnd=2_000_000,
        )
        # Item 0 checked in at 06:00 VN (23:00 UTC prev day) -> Sunrise Chaser!
        t_sunrise = datetime(today.year, today.month, today.day, 6, 0, 0, tzinfo=timezone(timedelta(hours=7)))
        sync_res = self.client.post(
            f"/api/v3/trips/{dl_trip_id}/checkins/sync",
            headers=self.headers,
            json={
                "entries": [
                    {
                        "item_id": dl_items[2]["item_id"],
                        "lat": dl_items[2]["lat"],
                        "lng": dl_items[2]["lng"],
                        "accuracy_m": 20.0,
                        "client_captured_at": (t_sunrise + timedelta(hours=5)).isoformat(),
                        "actual_cost_vnd": 80_000,
                    },
                    {
                        "item_id": dl_items[0]["item_id"],
                        "lat": dl_items[0]["lat"],
                        "lng": dl_items[0]["lng"],
                        "accuracy_m": 18.0,
                        "client_captured_at": t_sunrise.isoformat(),
                        "mood": "AMAZING",
                        "note": "Săn mây thành công",
                    },
                    {
                        "item_id": dl_items[1]["item_id"],
                        "lat": dl_items[1]["lat"],
                        "lng": dl_items[1]["lng"],
                        "accuracy_m": 22.0,
                        "client_captured_at": (t_sunrise + timedelta(hours=2, minutes=30)).isoformat(),
                        "actual_cost_vnd": 75_000,
                    },
                    {
                        "item_id": dl_items[3]["item_id"],
                        "lat": dl_items[3]["lat"],
                        "lng": dl_items[3]["lng"],
                        "accuracy_m": 20.0,
                        "client_captured_at": (t_sunrise + timedelta(hours=7)).isoformat(),
                        "actual_cost_vnd": 50_000,
                    },
                ]
            },
        )
        self.assertEqual(sync_res.status_code, 200, sync_res.text)
        self.assertEqual(sync_res.json()["synced_count"], 4)
        self.assertTrue(all(r["checkin"]["method"] == "GPS_VERIFIED" for r in sync_res.json()["results"]))

        comp_res = self.client.post(
            f"/api/v3/trips/{dl_trip_id}/complete",
            headers=self.headers,
            json={
                "overall_rating": 5,
                "mood_tag": "Trọn vẹn",
                "highlight_item_id": dl_items[0]["item_id"],
                "reflection_note": "Chuyến đi tuyệt vời và bình yên.",
                "generate_ai_memoir": False,
            },
        )
        self.assertEqual(comp_res.status_code, 200, comp_res.text)
        body = comp_res.json()
        self.assertEqual(body["completion"]["verification_tier"], "VERIFIED")
        self.assertGreaterEqual(body["completion"]["verification_score"], 85)
        self.assertEqual(body["stamp"]["destination_code"], "DLI")

        # Verify achievements unlocked: first_footprints, destination_collector, sunrise_chaser, precision_planner (80%), budget_master, solo_spirit
        unlocked_ids = {a["achievement_id"] for a in body["newly_unlocked"]}
        for expected_id in ("first_footprints", "destination_collector", "sunrise_chaser", "precision_planner", "budget_master", "solo_spirit"):
            self.assertIn(expected_id, unlocked_ids, f"Expected {expected_id} in {unlocked_ids}")

        # Verify AI memoir does NOT mention unvisited stop #5 ("Lẩu Gà Lá É Tao Ngộ")
        memoir = body["completion"]["ai_recap_vi"]
        self.assertNotIn("Lẩu Gà Lá É Tao Ngộ", memoir)
        self.assertIn("Đà Lạt", memoir)

        # Verify AI memory loop updated traveler_profiles.ai_memory_summary
        prof = self.client.get("/api/v3/profile", headers=self.headers).json()["profile"]
        self.assertIn("Kinh nghiệm thực tế", prof["ai_memory_summary"])
        self.assertIn("Đà Lạt", prof["ai_memory_summary"])

        # Verify Trip Recap endpoint returns visited-only footprint map & plan-vs-actual
        recap = self.client.get(f"/api/v3/trips/{dl_trip_id}/recap", headers=self.headers)
        self.assertEqual(recap.status_code, 200, recap.text)
        recap_data = recap.json()
        self.assertEqual(len(recap_data["footprint_map"]["stops"]), 4)
        self.assertEqual(recap_data["highlight_stop"]["item_id"], dl_items[0]["item_id"])
        self.assertEqual(recap_data["plan_vs_actual"]["actual_spent_vnd"], 205_000)

        # Verify Travel Passport endpoint covers multiple destinations (Đà Lạt VERIFIED + Đà Nẵng SELF_LOGGED)
        passport = self.client.get("/api/v3/passport", headers=self.headers)
        self.assertEqual(passport.status_code, 200, passport.text)
        p_data = passport.json()
        self.assertEqual(p_data["stats"]["completed_trips_count"], 2)
        self.assertEqual(p_data["stats"]["verified_trips_count"], 1)
        self.assertEqual(p_data["stats"]["destinations_count"], 2)
        self.assertEqual(p_data["stats"]["verified_destinations_count"], 1)
        self.assertEqual(len(p_data["achievements"]), 12)

        # Verify custom OSM destination generates automatic 3-letter stamp code (multi-destination by architecture)
        osm_trip_id, osm_items = self._create_manual_trip_with_stops(
            destination_id="kyoto-jp",
            destination_name="Kyoto",
            destination_lat=35.0116,
            destination_lng=135.7681,
            start_date=today,
            end_date=today,
            stops=[{"day": 1, "item_type": "SIGHTSEEING", "title": "Fushimi Inari", "start_time": "09:00", "lat": 34.9671, "lng": 135.7727}],
        )
        self.client.post(
            f"/api/v3/trips/{osm_trip_id}/items/{osm_items[0]['item_id']}/checkin",
            headers=self.headers,
            json={"lat": 34.9671, "lng": 135.7727, "accuracy_m": 15.0, "client_captured_at": (t_sunrise + timedelta(hours=3)).isoformat()},
        )
        osm_comp = self.client.post(
            f"/api/v3/trips/{osm_trip_id}/complete",
            headers=self.headers,
            json={"overall_rating": 5, "generate_ai_memoir": False},
        )
        self.assertEqual(osm_comp.status_code, 200, osm_comp.text)
        self.assertEqual(osm_comp.json()["stamp"]["destination_code"], "KYO")
        self.assertEqual(osm_comp.json()["completion"]["verification_tier"], "VERIFIED")

        # Verify Clone Trip creates a fresh ACTIVE trip with all statuses reset to PLANNED
        clone_res = self.client.post(
            f"/api/v3/trips/{dl_trip_id}/clone",
            headers=self.headers,
            json={
                "start_date": (today + timedelta(days=14)).isoformat(),
                "prefer_fresh_places": True,
                "set_active": True,
            },
        )
        self.assertEqual(clone_res.status_code, 201, clone_res.text)
        cloned_trip = clone_res.json()["trip"]
        self.assertNotEqual(cloned_trip["trip_id"], dl_trip_id)
        self.assertEqual(cloned_trip["status"], "ACTIVE")
        for d in cloned_trip["days"]:
            for it in d["items"]:
                self.assertEqual(it["status"], "PLANNED")
                self.assertIsNone(it.get("checkin"))

    def test_custom_mood_tags_persist_per_user_and_isolate_accounts(self):
        # User 1 saves custom tags via profile PUT & auto-remembers custom mood on trip completion
        put_res = self.client.put(
            "/api/v3/profile",
            headers=self.headers,
            json={"custom_mood_tags": ["Chữa lành", "  Mưa lãng mạn  ", "chữa lành"]},
        )
        self.assertEqual(put_res.status_code, 200, put_res.text)
        self.assertEqual(put_res.json()["profile"]["custom_mood_tags"], ["Chữa lành", "Mưa lãng mạn"])

        today = _today_vn()
        trip_id, _ = self._create_manual_trip_with_stops(start_date=today, end_date=today + timedelta(days=1))
        comp = self.client.post(
            f"/api/v3/trips/{trip_id}/complete",
            headers=self.headers,
            json={"overall_rating": 5, "mood_tag": "Đáng nhớ nhất năm", "generate_ai_memoir": False},
        )
        self.assertEqual(comp.status_code, 200, comp.text)

        prof_u1 = self.client.get("/api/v3/profile", headers=self.headers).json()["profile"]
        self.assertEqual(
            prof_u1["custom_mood_tags"],
            ["Đáng nhớ nhất năm", "Chữa lành", "Mưa lãng mạn"],
        )

        # User 2 must start with empty custom tags (strict per-user isolation)
        reg2 = self.client.post("/api/v1/auth/register", json={"username": "explorer_other", "password": "password123"})
        self.assertEqual(reg2.status_code, 201)
        log2 = self.client.post("/api/v1/auth/login", json={"username": "explorer_other", "password": "password123"})
        headers2 = {"Authorization": f"Bearer {log2.json()['access_token']}"}
        prof_u2 = self.client.get("/api/v3/profile", headers=headers2).json()["profile"]
        self.assertEqual(prof_u2["custom_mood_tags"], [])

    def test_custom_checkin_tags_persist_per_user_and_isolate_accounts(self):
        # User 1 saves custom check-in tags via profile PUT
        put_res = self.client.put(
            "/api/v3/profile",
            headers=self.headers,
            json={"custom_checkin_tags": ["  View săn mây  ", "Cà phê ấm", "view săn mây"]},
        )
        self.assertEqual(put_res.status_code, 200, put_res.text)
        self.assertEqual(
            put_res.json()["profile"]["custom_checkin_tags"],
            ["View săn mây", "Cà phê ấm"],
        )

        # User 1 checks in a stop with a brand-new custom Vietnamese mood tag
        today = _today_vn()
        trip_id, items = self._create_manual_trip_with_stops(start_date=today, end_date=today + timedelta(days=1))
        chk_res = self.client.post(
            f"/api/v3/trips/{trip_id}/items/{items[0]['item_id']}/checkin",
            headers=self.headers,
            json={
                "lat": items[0]["lat"],
                "lng": items[0]["lng"],
                "accuracy_m": 15.0,
                "mood": "Hoàng hôn chill",
                "note": "Quá đẹp",
            },
        )
        self.assertEqual(chk_res.status_code, 200, chk_res.text)
        self.assertEqual(chk_res.json()["checkin"]["mood"], "Hoàng hôn chill")

        # Custom check-in tag is auto-remembered in User 1's profile
        prof_u1 = self.client.get("/api/v3/profile", headers=self.headers).json()["profile"]
        self.assertEqual(
            prof_u1["custom_checkin_tags"],
            ["Hoàng hôn chill", "View săn mây", "Cà phê ấm"],
        )

        # User 2 must have empty custom_checkin_tags (strict per-user isolation)
        reg2 = self.client.post("/api/v1/auth/register", json={"username": "checkin_other", "password": "password123"})
        self.assertEqual(reg2.status_code, 201)
        log2 = self.client.post("/api/v1/auth/login", json={"username": "checkin_other", "password": "password123"})
        headers2 = {"Authorization": f"Bearer {log2.json()['access_token']}"}
        prof_u2 = self.client.get("/api/v3/profile", headers=headers2).json()["profile"]
        self.assertEqual(prof_u2["custom_checkin_tags"], [])

    def test_multi_photo_checkin_upload_edit_and_recap_gallery(self):
        today = _today_vn()
        trip_id, items = self._create_manual_trip_with_stops(start_date=today, end_date=today + timedelta(days=1))
        item_id = items[0]["item_id"]

        # 1. Upload 3 photos in a single check-in request
        res1 = self.client.post(
            f"/api/v3/trips/{trip_id}/items/{item_id}/checkin",
            headers=self.headers,
            json={
                "lat": items[0]["lat"],
                "lng": items[0]["lng"],
                "accuracy_m": 15.0,
                "mood": "Tuyệt vời",
                "photos_base64": [_VALID_PNG_BASE64, _VALID_JPEG_BASE64, _VALID_PNG_BASE64],
            },
        )
        self.assertEqual(res1.status_code, 200, res1.text)
        chk1 = res1.json()["checkin"]
        self.assertEqual(len(chk1["photo_urls"]), 3)
        self.assertEqual(chk1["photo_url"], chk1["photo_urls"][0])
        for url in chk1["photo_urls"]:
            rel = url.split("/api/v3/", 1)[1]
            img_res = self.client.get(f"/api/v3/{rel}")
            self.assertEqual(img_res.status_code, 200)

        # 2. Edit check-in: keep 1 existing photo, drop 2, add 2 new -> 3 photos total
        res2 = self.client.post(
            f"/api/v3/trips/{trip_id}/items/{item_id}/checkin",
            headers=self.headers,
            json={
                "lat": items[0]["lat"],
                "lng": items[0]["lng"],
                "accuracy_m": 15.0,
                "photo_urls": [chk1["photo_urls"][1]],
                "photos_base64": [_VALID_JPEG_BASE64, _VALID_PNG_BASE64],
            },
        )
        self.assertEqual(res2.status_code, 200, res2.text)
        chk2 = res2.json()["checkin"]
        self.assertEqual(len(chk2["photo_urls"]), 3)
        self.assertEqual(chk2["photo_urls"][0], chk1["photo_urls"][1])

        # 3. Complete trip and verify ALL 3 photos appear in recap.memory_photos
        comp = self.client.post(
            f"/api/v3/trips/{trip_id}/complete",
            headers=self.headers,
            json={"overall_rating": 5, "generate_ai_memoir": False},
        )
        self.assertEqual(comp.status_code, 200, comp.text)
        recap = self.client.get(f"/api/v3/trips/{trip_id}/recap", headers=self.headers)
        self.assertEqual(recap.status_code, 200, recap.text)
        self.assertEqual(len(recap.json()["memory_photos"]), 3)


if __name__ == "__main__":
    unittest.main()
