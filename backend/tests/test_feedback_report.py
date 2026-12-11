"""End-to-end tests covering all items in app_feedback_bug_report.md."""

from __future__ import annotations

import os
from pathlib import Path
import sys
import tempfile
import unittest
from uuid import uuid4

from fastapi.testclient import TestClient

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

import auth
import external_services as ext
import main
import travel_ai


class FeedbackBugReportTest(unittest.TestCase):
    def setUp(self) -> None:
        self._old_offline = os.environ.get("STA_OFFLINE_EXTERNAL")
        os.environ["STA_OFFLINE_EXTERNAL"] = "1"
        self._tmp = tempfile.TemporaryDirectory()
        self._orig_auth_db = auth.DB_PATH
        self._orig_gemini_fn = travel_ai._call_gemini_json
        self._orig_weather_fn = ext.fetch_destination_weather

        test_db = Path(self._tmp.name) / "test_feedback.sqlite3"
        auth.DB_PATH = test_db

        # Offline deterministic stubs for fast isolated execution
        travel_ai._call_gemini_json = lambda *a, **kw: None
        ext.fetch_destination_weather = lambda lat, lng, city, start_date=None, days=4: {
            "source": "OFFLINE_TEST",
            "city_name": city,
            "lat": lat,
            "lng": lng,
            "current_temp_c": 21.0,
            "temp_min_c": 15.0,
            "temp_max_c": 24.0,
            "rain_prob_pct": 15,
            "condition": "Trời mát, nắng nhẹ",
            "icon_code": "partly_cloudy",
            "has_rain_risk": False,
            "summary": "Thời tiết dễ chịu",
            "advisory": "Mang áo khoác mỏng buổi tối.",
            "daily": [],
        }

        self.app = main.create_app()
        self.client_cm = TestClient(self.app)
        self.client = self.client_cm.__enter__()

    def tearDown(self) -> None:
        self.client_cm.__exit__(None, None, None)
        travel_ai._call_gemini_json = self._orig_gemini_fn
        ext.fetch_destination_weather = self._orig_weather_fn
        auth.DB_PATH = self._orig_auth_db
        if self._old_offline is None:
            os.environ.pop("STA_OFFLINE_EXTERNAL", None)
        else:
            os.environ["STA_OFFLINE_EXTERNAL"] = self._old_offline
        self._tmp.cleanup()

    def _register_and_headers(self) -> tuple[dict[str, str], dict]:
        uname = f"u_{uuid4().hex[:10]}"
        res = self.client.post("/api/v1/auth/register", json={"username": uname, "password": "Password123!"})
        self.assertEqual(res.status_code, 201, res.text)
        body = res.json()
        return {"Authorization": f"Bearer {body['access_token']}"}, body

    def test_auto_login_post_registration_and_mandatory_onboarding(self) -> None:
        headers, body = self._register_and_headers()
        self.assertIn("access_token", body)
        self.assertTrue(len(body["access_token"]) >= 20)
        self.assertEqual(body["user"]["user_id"], body["user_id"])

        # Token returned from /register authenticates immediately without visiting /login
        me_res = self.client.get("/api/v1/auth/me", headers=headers)
        self.assertEqual(me_res.status_code, 200, me_res.text)
        self.assertEqual(me_res.json()["user_id"], body["user_id"])

        # Newly registered account starts with onboarding_completed == False
        prof_res = self.client.get("/api/v3/profile", headers=headers)
        self.assertEqual(prof_res.status_code, 200)
        self.assertFalse(prof_res.json()["profile"]["onboarding_completed"])

        # Completing onboarding persists global profile preferences & unlocks app
        put_res = self.client.put(
            "/api/v3/profile",
            headers=headers,
            json={
                "display_name": "Minh Anh",
                "home_city": "Hà Nội",
                "default_transport": "FLIGHT",
                "default_group": "COUPLE",
                "budget_tier": "COMFORT",
                "preferred_stay_style": "RESORT",
                "travel_styles": ["nature", "food", "cafe", "cloud_hunting"],
                "fitness_level": "ACTIVE",
                "daily_rhythm": "EARLY_BIRD",
                "preferred_pace": "RELAXED",
                "onboarding_completed": True,
            },
        )
        self.assertEqual(put_res.status_code, 200, put_res.text)
        saved = put_res.json()["profile"]
        self.assertTrue(saved["onboarding_completed"])
        self.assertEqual(saved["home_city"], "Hà Nội")
        self.assertEqual(saved["default_transport"], "FLIGHT")
        self.assertEqual(saved["default_group"], "COUPLE")
        self.assertEqual(saved["budget_tier"], "COMFORT")
        self.assertEqual(saved["preferred_stay_style"], "RESORT")

    def test_return_to_stay_pinned_non_editable_and_omitted_on_checkout_day(self) -> None:
        headers, _ = self._register_and_headers()
        gen = self.client.post(
            "/api/v3/trips/generate",
            headers=headers,
            json={
                "destination_id": "dalat",
                "start_date": "2026-12-20",
                "end_date": "2026-12-22",
                "transport_mode": "LOCAL_ONLY",
                "travel_group": "SOLO",
                "pace": "BALANCED",
                "interests": ["nature", "food", "cafe"],
                "budget_vnd": 3500000,
            },
        )
        self.assertEqual(gen.status_code, 201, gen.text)
        trip = gen.json()["trip"]
        days = trip["days"]
        self.assertEqual(len(days), 3)

        # Days 1 & 2 MUST end with "Về nơi lưu trú" (is_return_to_stay=True, flexible_time=True)
        for day in days[:-1]:
            last_item = day["items"][-1]
            self.assertTrue(last_item["is_return_to_stay"], f"Day {day['day_number']} missing return-to-stay pin")
            self.assertTrue(last_item["flexible_time"])
            self.assertTrue(last_item["title"].startswith("Về nơi lưu trú"))

        # Final checkout day (Day 3) MUST NOT contain "Về nơi lưu trú"
        self.assertFalse(
            any(it.get("is_return_to_stay") for it in days[-1]["items"]),
            "Final checkout day must not have 'Về nơi lưu trú'",
        )

        # Check-in / Check-out milestones must be tagged is_fixed_milestone=True
        stay_milestones = [
            it for d in days for it in d["items"]
            if it["item_type"] == "STAY" and not it.get("is_return_to_stay")
        ]
        self.assertTrue(len(stay_milestones) >= 1)
        for ms in stay_milestones:
            self.assertTrue(ms["is_fixed_milestone"])

        # Attempting to PATCH or DELETE "Về nơi lưu trú" returns 409 RETURN_TO_STAY_LOCKED
        ret_item = days[0]["items"][-1]
        patch_res = self.client.patch(
            f"/api/v3/trips/{trip['trip_id']}/items/{ret_item['item_id']}",
            headers=headers,
            json={"start_time": "22:00"},
        )
        self.assertEqual(patch_res.status_code, 409, patch_res.text)
        del_res = self.client.delete(
            f"/api/v3/trips/{trip['trip_id']}/items/{ret_item['item_id']}",
            headers=headers,
        )
        self.assertEqual(del_res.status_code, 409, del_res.text)

        # Attempting to reorder "Về nơi lưu trú" to position 0 still pins it strictly at the end
        day1_ids = [it["item_id"] for it in days[0]["items"]]
        bad_order = [day1_ids[-1], *day1_ids[:-1]]
        reord_res = self.client.post(
            f"/api/v3/trips/{trip['trip_id']}/days/1/reorder",
            headers=headers,
            json={"item_ids": bad_order},
        )
        self.assertEqual(reord_res.status_code, 200, reord_res.text)
        reordered_day1 = reord_res.json()["trip"]["days"][0]["items"]
        self.assertTrue(reordered_day1[-1]["is_return_to_stay"])
        self.assertFalse(reordered_day1[0]["is_return_to_stay"])

    def test_strict_ai_location_categorization_no_cafe_for_sightseeing(self) -> None:
        headers, _ = self._register_and_headers()

        # Ask for sightseeing spots -> MUST NOT return CAFE or FOOD
        res_sight = self.client.post(
            "/api/v3/assistant/chat",
            headers=headers,
            json={
                "message": "Gợi ý cho mình vài điểm tham quan đẹp ở Đà Lạt",
                "destination_id": "dalat",
            },
        )
        self.assertEqual(res_sight.status_code, 200, res_sight.text)
        cards = res_sight.json()["message"]["rich_cards"]
        place_cards = [c for c in cards if c["type"] == "PLACE_LIST"]
        self.assertTrue(len(place_cards) >= 1)
        sight_places = place_cards[0]["places"]
        self.assertTrue(len(sight_places) >= 1)
        for p in sight_places:
            self.assertIn(
                p["category"],
                ("SIGHTSEEING", "EXPERIENCE"),
                f"Misclassified place returned for sightseeing query: {p['name']} ({p['category']})",
            )

        # Ask for cafes -> MUST return CAFE only
        res_cafe = self.client.post(
            "/api/v3/assistant/chat",
            headers=headers,
            json={
                "message": "Gợi ý quán cà phê đẹp ở Đà Lạt",
                "destination_id": "dalat",
            },
        )
        self.assertEqual(res_cafe.status_code, 200, res_cafe.text)
        cafe_cards = [c for c in res_cafe.json()["message"]["rich_cards"] if c["type"] == "PLACE_LIST"]
        self.assertTrue(len(cafe_cards) >= 1)
        for p in cafe_cards[0]["places"]:
            self.assertEqual(p["category"], "CAFE")

    def test_ai_direct_itinerary_generation_from_natural_prompt(self) -> None:
        headers, _ = self._register_and_headers()
        res = self.client.post(
            "/api/v3/assistant/chat",
            headers=headers,
            json={
                "message": "Lập lịch trình Đà Lạt 4N3Đ, đi 1 mình, ngân sách 4 triệu",
                "destination_id": "dalat",
            },
        )
        self.assertEqual(res.status_code, 200, res.text)
        payload = res.json()
        self.assertEqual(payload["intent"], "TRIP_GENERATED")

        cards = payload["message"]["rich_cards"]
        gen_cards = [c for c in cards if c["type"] == "TRIP_GENERATED"]
        self.assertEqual(len(gen_cards), 1)
        card = gen_cards[0]
        self.assertEqual(card["destination_id"], "dalat")
        self.assertEqual(card["days_count"], 4)
        self.assertEqual(card["nights"], 3)
        self.assertEqual(card["travel_group"], "SOLO")
        self.assertEqual(card["budget_vnd"], 4_000_000)
        self.assertEqual(card["prefill"]["days_count"], 4)
        self.assertEqual(card["prefill"]["budget_vnd"], 4_000_000)

        # Verify the generated trip is actually saved & loadable
        trip_res = self.client.get(f"/api/v3/trips/{card['trip_id']}", headers=headers)
        self.assertEqual(trip_res.status_code, 200, trip_res.text)
        trip = trip_res.json()["trip"]
        self.assertEqual(len(trip["days"]), 4)
        self.assertEqual(trip["travel_group"], "SOLO")
        self.assertEqual(trip["budget_vnd"], 4_000_000)


if __name__ == "__main__":
    unittest.main()
