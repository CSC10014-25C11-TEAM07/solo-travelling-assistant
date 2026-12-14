"""Contract & regression tests for the AI itinerary prompt, JSON schema,
lean shortlist payload, `fixed_milestones`, and end-to-end `SNACK` slot_role handling.
"""

from __future__ import annotations

import json
import os
from pathlib import Path
import re
import sys
import tempfile
import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient

BACKEND_ROOT = Path(__file__).resolve().parent.parent
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

import ai_planner  # noqa: E402
import auth  # noqa: E402
import llm_client  # noqa: E402
import main as app_main  # noqa: E402
import planner_engine as planner  # noqa: E402
import travel_store as tstore  # noqa: E402


DEPRECATED_SHORTLIST_KEYS = {
    "zone_id",
    "estimated_cost_vnd",
    "venue_type",
    "rain_score",
    "sunset_sunrise_dependent",
    "tod",
    "best_time_tags",
    "energy_level",
    "energy_cost",
    "solo_rating",
    "solo_score",
    "night_safe",
    "dur",
    "is_relaxing",
    "venue_purpose",
    "elevation_level",
}


class AIPromptContractTests(unittest.TestCase):
    def setUp(self):
        os.environ["STA_OFFLINE_EXTERNAL"] = "1"
        os.environ["OPENAI_API_KEY"] = ""
        os.environ["GEMINI_API_KEY"] = ""
        self._tmp = tempfile.TemporaryDirectory()
        self._orig_db = auth.DB_PATH
        auth.DB_PATH = Path(self._tmp.name) / "test_prompt_contract.sqlite3"
        self.app = app_main.create_app()
        self.client_cm = TestClient(self.app)
        self.client = self.client_cm.__enter__()

        reg = self.client.post(
            "/api/v1/auth/register",
            json={"username": "prompt_tester", "password": "Password123!"},
        )
        self.assertEqual(reg.status_code, 201, reg.text)
        body = reg.json()
        self.user_id = body["user_id"]
        self.headers = {"Authorization": f"Bearer {body['access_token']}"}

    def tearDown(self):
        self.client_cm.__exit__(None, None, None)
        auth.DB_PATH = self._orig_db
        self._tmp.cleanup()

    def test_01_prompt_has_priority_tiers_unique_numbering_and_no_stale_fields(self):
        prompt = ai_planner.ITINERARY_DEVELOPER_PROMPT

        # Explicit 4-tier priority hierarchy
        self.assertIn("P0 > P1 > P2 > P3", prompt)
        for tier in ("=== P0", "=== P1", "=== P2", "=== P3"):
            self.assertIn(tier, prompt)

        # Top-level numbered items must be strictly sequential without duplicates (e.g. no duplicate "6.")
        nums = [int(m.group(1)) for m in re.finditer(r"(?m)^(\d+)\.\s", prompt)]
        self.assertEqual(nums, list(range(1, len(nums) + 1)), f"Non-sequential prompt rule numbers: {nums}")

        # Unified rain threshold (>= 55%) and no conflicting >= 50 threshold
        self.assertIn(">= 55", prompt)
        self.assertNotIn(">= 50", prompt)

        # No stale/mismatched payload field names
        for stale in ("avg_vnd", "arrival_time", "departure_time", "zone_id", "rain_score", "solo_rating", "energy_cost"):
            self.assertNotIn(stale, prompt, f"Stale field name `{stale}` still referenced in prompt")

        # Current exact payload & schema field names are documented
        for expected in ("window_start", "window_end", "fixed_milestones", "`vnd`", "`SNACK`", "`LATE_NIGHT`"):
            self.assertIn(expected, prompt)

    def test_02_schema_slot_role_enum_matches_planner_rank_including_snack(self):
        schema_roles = set(
            ai_planner.ITINERARY_JSON_SCHEMA["properties"]["days"]["items"]["properties"]["stops"]["items"][
                "properties"
            ]["slot_role"]["enum"]
        )
        planner_roles = set(planner._SLOT_ROLE_RANK.keys())
        self.assertIn("SNACK", schema_roles)
        self.assertEqual(
            schema_roles,
            planner_roles,
            f"Schema slot_role enum mismatch with planner._SLOT_ROLE_RANK: {schema_roles ^ planner_roles}",
        )

    def test_03_recommended_visit_slot_tags_afternoon_and_evening_snacks_as_snack(self):
        afternoon_snack = {
            "name": "Kem Bơ Thanh Thảo",
            "category": "FOOD",
            "opening_hours": {"open": "08:00", "close": "21:30"},
            "meal_roles": ["SNACK"],
        }
        evening_snack = {
            "name": "Bánh Tráng Nướng Dì Đinh",
            "category": "FOOD",
            "opening_hours": {"open": "17:00", "close": "22:30"},
            "meal_roles": ["SNACK"],
        }
        self.assertEqual(ai_planner.recommended_visit_slot(afternoon_snack), "SNACK")
        self.assertEqual(
            ai_planner.recommended_visit_slot(evening_snack),
            "SNACK",
            "Evening snack opening after 16:00 must still get best_slot='SNACK', not 'DINNER'",
        )

    def test_04_build_planner_shortlist_guarantees_role_buckets_and_respects_sunrise_flag(self):
        all_dalat = tstore.load_curated_places("dalat", include_en_route=False)
        stay_coords = (11.9404, 108.4583)

        def _zone_fn(p):
            return planner._place_zone_key(p, 11.9404, 108.4583)

        late_riser_ctx = ai_planner.analyze_traveler_profile_context(
            profile={"daily_rhythm": "LATE_RISER"},
            travel_group="SOLO",
            pace="RELAXED",
        )
        shortlist = ai_planner.build_planner_shortlist(
            candidates=all_dalat,
            zone_fn=_zone_fn,
            stay_coords=stay_coords,
            interests={"nature", "food", "coffee"},
            travel_group="SOLO",
            must_include_ids=set(),
            days_count=3,
            profile_ctx=late_riser_ctx,
        )
        self.assertLessEqual(len(shortlist), 56)
        self.assertGreaterEqual(sum(1 for p in shortlist if ai_planner.is_dessert_or_snack(p)), 2)
        self.assertGreaterEqual(
            sum(1 for p in shortlist if ai_planner.is_rain_friendly(p) and p["category"] in ("SIGHTSEEING", "EXPERIENCE", "CAFE")),
            6,
        )
        self.assertGreaterEqual(
            sum(1 for p in shortlist if p.get("is_post_lunch_friendly") and p["category"] in ("SIGHTSEEING", "EXPERIENCE", "CAFE")),
            4,
        )
        self.assertGreaterEqual(
            sum(1 for p in shortlist if ai_planner.is_main_meal_food(p) and "DINNER" in ai_planner.infer_meal_roles(p)),
            5,
        )

    def test_05_llm_payload_is_lean_has_fixed_milestones_and_snack_slot_materializes(self):
        captured_payload: dict = {}

        def _capture_and_return_snack_plan(*, schema_name, developer_prompt, user_prompt, schema, **kwargs):
            json_blob = user_prompt.split(":\n", 1)[1]
            payload = json.loads(json_blob)
            captured_payload.update(payload)

            sl = payload["shortlist"]
            sights = [p for p in sl if p["cat"] == "SIGHTSEEING" and p["best_slot"] not in ("SUNRISE", "EVENING", "LATE_NIGHT")]
            lunches = [p for p in sl if p["cat"] == "FOOD" and "LUNCH" in p["roles"] and p["best_slot"] != "SNACK"]
            dinners = [p for p in sl if p["cat"] == "FOOD" and "DINNER" in p["roles"] and p["best_slot"] != "SNACK"]
            snacks = [p for p in sl if p["best_slot"] == "SNACK"]

            used: set[str] = set()

            def _take(pool):
                for item in pool:
                    if item["id"] not in used:
                        used.add(item["id"])
                        return item
                raise AssertionError("Not enough shortlist items for mock plan")

            d1_stops = [
                {"place_id": _take(sights)["id"], "slot_role": "MORNING_SIGHT", "suggested_duration_min": 60, "reason_vi": "Tham quan sáng"},
                {"place_id": _take(lunches)["id"], "slot_role": "LUNCH", "suggested_duration_min": 55, "reason_vi": "Ăn trưa đặc sản"},
                {"place_id": _take(snacks)["id"], "slot_role": "SNACK", "suggested_duration_min": 35, "reason_vi": "Ăn vặt xế chiều"},
                {"place_id": _take(dinners)["id"], "slot_role": "DINNER", "suggested_duration_min": 75, "reason_vi": "Ăn tối ấm cúng"},
            ]
            d2_stops = [
                {"place_id": _take(sights)["id"], "slot_role": "MORNING_SIGHT", "suggested_duration_min": 55, "reason_vi": "Dạo sáng nhẹ trước khi về"},
            ]
            return {
                "trip_summary": "Lịch trình 2 ngày tinh gọn có điểm ăn vặt chuẩn SNACK.",
                "days": [
                    {"day_number": 1, "day_theme": "Trung tâm Đà Lạt & Ẩm thực chiều", "zone_label": "Trung tâm", "stops": d1_stops},
                    {"day_number": 2, "day_theme": "Buổi sáng nhẹ nhàng trước giờ về", "zone_label": "Trung tâm", "stops": d2_stops},
                ],
            }, {"engine": "openai", "model": "mock-prompt-contract", "used_ai": True, "fallback_reason": None}

        with patch.object(llm_client, "call_structured_json", side_effect=_capture_and_return_snack_plan):
            res = self.client.post(
                "/api/v3/trips/generate",
                headers=self.headers,
                json={
                    "destination_id": "dalat",
                    "start_date": "2027-09-15",
                    "end_date": "2027-09-16",
                    "arrival_time": "09:00",
                    "departure_time": "14:00",
                    "transport_mode": "LOCAL_ONLY",
                    "travel_group": "SOLO",
                    "pace": "BALANCED",
                    "interests": ["nature", "food"],
                },
            )
        self.assertEqual(res.status_code, 201, res.text)
        self.assertTrue(captured_payload, "Expected curate_itinerary_with_ai to invoke call_structured_json")

        # 1. Verify lean shortlist keys (no deprecated redundant fields)
        for entry in captured_payload["shortlist"]:
            leaked = DEPRECATED_SHORTLIST_KEYS & set(entry.keys())
            self.assertEqual(leaked, set(), f"Deprecated redundant keys leaked into shortlist entry: {leaked}")
            for required_key in ("id", "name", "cat", "zone", "km", "open", "close", "vnd", "dur_min", "dur_max", "dur_kind", "env", "rain_friendly", "exertion", "archetype", "vibe_tag", "rating", "best_slot", "roles"):
                self.assertIn(required_key, entry)

        # 2. Verify fixed_milestones are forwarded in day_specs for Arrival (Check-in) & Departure (Check-out)
        days_spec = captured_payload["days"]
        self.assertEqual(len(days_spec), 2)
        self.assertIn("fixed_milestones", days_spec[0])
        self.assertIn("fixed_milestones", days_spec[1])
        self.assertTrue(
            any("Nhận phòng" in m["title"] for m in days_spec[0]["fixed_milestones"]),
            f"Arrival day_specs missing check-in milestone: {days_spec[0]['fixed_milestones']}",
        )
        self.assertTrue(
            any("Trả phòng" in m["title"] for m in days_spec[1]["fixed_milestones"]),
            f"Departure day_specs missing check-out milestone: {days_spec[1]['fixed_milestones']}",
        )

        # 3. Verify the SNACK stop from LLM materialized cleanly in the afternoon (>= 14:30) and never collided with lunch
        trip = res.json()["trip"]
        cat_map = tstore.catalog_by_id(self.user_id, include_en_route=True)
        day1_items = trip["days"][0]["items"]
        snack_items = [
            it for it in day1_items
            if it["item_type"] == "FOOD"
            and ai_planner.is_dessert_or_snack(cat_map.get(str(it.get("place_id") or ""), {"name": it["title"], "category": "FOOD"}))
        ]
        self.assertEqual(len(snack_items), 1, f"Expected 1 SNACK item on Day 1, got {day1_items}")
        self.assertGreaterEqual(
            planner.to_min(snack_items[0]["start_time"]),
            planner.to_min("14:30"),
            f"SNACK item should be scheduled in afternoon/evening, got {snack_items[0]['start_time']}",
        )

    def test_06_non_veg_shortlist_caps_vegetarian_and_breakfast_dishes_avoid_dinner(self):
        # 1. Bánh Mì Xíu Mại must classify as BREAKFAST_LOCAL (not NOODLES from substring "mì ")
        #    and must NOT be assigned DINNER even when noisy catalog metadata includes DINNER.
        banh_mi_xm = {
            "name": "Bánh Mì Xíu Mại 97 - địa chỉ ăn ngon tại Đà Lạt",
            "category": "FOOD",
            "opening_hours": {"open": "07:00", "close": "21:00"},
            "meal_roles": ["BREAKFAST", "LUNCH", "DINNER", "SNACK"],
        }
        self.assertEqual(ai_planner.classify_cuisine_family(banh_mi_xm), "BREAKFAST_LOCAL")
        self.assertNotIn("DINNER", ai_planner.infer_meal_roles(banh_mi_xm))
        self.assertIn("BREAKFAST", ai_planner.infer_meal_roles(banh_mi_xm))

        # 2. Non-vegetarian shortlist must cap unpinned VEGETARIAN food spots to <= 1 and include diverse local cuisines
        all_dalat = tstore.load_curated_places("dalat", include_en_route=False)
        stay_coords = (11.9404, 108.4583)

        def _zone_fn(p):
            return planner._place_zone_key(p, 11.9404, 108.4583)

        normal_ctx = ai_planner.analyze_traveler_profile_context(
            profile={"fitness_level": "ACTIVE", "daily_rhythm": "BALANCED"},
            rider_profile={"experience_level": "BEGINNER", "mountain_pass_comfort": "LOW"},
            travel_group="SOLO",
            pace="BALANCED",
            transport_mode="MOTORBIKE",
        )
        # ACTIVE fitness should allow steep passes unless user explicitly opts out in notes
        self.assertTrue(normal_ctx["allow_steep_pass"])

        shortlist = ai_planner.build_planner_shortlist(
            candidates=all_dalat,
            zone_fn=_zone_fn,
            stay_coords=stay_coords,
            interests={"nature", "food", "coffee"},
            travel_group="SOLO",
            must_include_ids=set(),
            days_count=3,
            profile_ctx=normal_ctx,
        )
        veg_spots = [
            p for p in shortlist
            if p["category"] == "FOOD" and ai_planner.classify_cuisine_family(p) == "VEGETARIAN"
        ]
        self.assertLessEqual(len(veg_spots), 1, f"Non-veg shortlist flooded with veg spots: {[v['name'] for v in veg_spots]}")
        cuisines = {
            ai_planner.classify_cuisine_family(p)
            for p in shortlist
            if ai_planner.is_main_meal_food(p)
        }
        self.assertTrue({"HOTPOT_BBQ", "RICE", "NOODLES"} <= cuisines, f"Expected diverse cuisines in shortlist, got {cuisines}")

    def test_07_sparse_full_day_repairs_afternoon_and_lunch_and_daytime_cafe_stays_before_dinner(self):
        # Simulate LLM returning only 3 stops on a FULL day (sunrise + cafe + dinner, leaving 10h empty!)
        def _sparse_full_day_llm(*, shortlist, day_specs, **kwargs):
            sunrise = next((p for p in shortlist if ai_planner.is_sunrise_spot(p)), shortlist[0])
            cafe = next(
                (
                    p for p in shortlist
                    if p["category"] == "CAFE"
                    and not ai_planner.is_nightlife_bar(p)
                    and not ai_planner.is_night_spot(p)
                    and p["place_id"] != sunrise["place_id"]
                ),
                shortlist[1],
            )
            dinner = next(
                (
                    p for p in shortlist
                    if ai_planner.is_main_meal_food(p)
                    and "DINNER" in ai_planner.infer_meal_roles(p)
                    and p["place_id"] not in {sunrise["place_id"], cafe["place_id"]}
                ),
                shortlist[2],
            )
            return {
                "trip_summary": "Sparse full-day test.",
                "days": [
                    {
                        "day_number": 1,
                        "day_theme": "Ngày 1 thưa điểm",
                        "zone_label": "Trung tâm",
                        "stops": [
                            {"place_id": sunrise["place_id"], "slot_role": "SUNRISE", "suggested_duration_min": 65, "reason_vi": "Săn mây sớm"},
                            {"place_id": cafe["place_id"], "slot_role": "CAFE", "suggested_duration_min": 55, "reason_vi": "Cà phê thư giãn"},
                            {"place_id": dinner["place_id"], "slot_role": "DINNER", "suggested_duration_min": 70, "reason_vi": "Ăn tối ấm cúng"},
                        ],
                    }
                ],
            }, {"engine": "openai", "model": "mock-sparse", "used_ai": True, "fallback_reason": None}

        with patch.object(ai_planner, "curate_itinerary_with_ai", side_effect=_sparse_full_day_llm):
            res = self.client.post(
                "/api/v3/trips/generate",
                headers=self.headers,
                json={
                    "destination_id": "dalat",
                    "start_date": "2027-10-05",
                    "end_date": "2027-10-05",
                    "arrival_time": "08:30",
                    "departure_time": "21:30",
                    "transport_mode": "LOCAL_ONLY",
                    "travel_group": "COUPLE",
                    "pace": "BALANCED",
                    "interests": ["cloud_hunting", "nature", "cafe", "food"],
                },
            )
        self.assertEqual(res.status_code, 201, res.text)
        items = [
            it for it in res.json()["trip"]["days"][0]["items"]
            if it["item_type"] not in ("STAY", "TRANSPORT", "NOTE")
        ]
        # Auto-repair must fill missing lunch + afternoon stops (no 10-hour daytime gap!)
        self.assertGreaterEqual(len(items), 4, f"Expected repaired full day to have >= 4 stops, got {items}")
        has_lunch = any(
            it["item_type"] == "FOOD" and planner.to_min("10:30") <= planner.to_min(it["start_time"]) < planner.to_min("14:30")
            for it in items
        )
        has_afternoon = any(
            planner.to_min("13:00") <= planner.to_min(it["start_time"]) < planner.to_min("17:45")
            for it in items
        )
        self.assertTrue(has_lunch, f"Repaired FULL day still missing lunch: {[(i['title'], i['start_time']) for i in items]}")
        self.assertTrue(has_afternoon, f"Repaired FULL day still missing afternoon stop: {[(i['title'], i['start_time']) for i in items]}")
        # Daytime non-bar CAFE must NOT be pushed after 18:00
        for it in items:
            if it["item_type"] == "CAFE":
                self.assertLess(
                    planner.to_min(it["start_time"]),
                    planner.to_min("18:00"),
                    f"Daytime CAFE wrongly pushed to evening: {it['title']} @ {it['start_time']}",
                )

    def test_08_day_specs_include_targets_extensions_and_late_riser_departure_respects_0930(self):
        self.client.put(
            "/api/v3/profile",
            headers=self.headers,
            json={"fitness_level": "MODERATE", "daily_rhythm": "LATE_RISER"},
        )
        captured_specs: list[dict] = []

        def _capture_specs(*, day_specs, shortlist, **kwargs):
            captured_specs.extend(day_specs)
            return None, {"engine": "heuristic", "used_ai": False}

        with patch.object(ai_planner, "curate_itinerary_with_ai", side_effect=_capture_specs):
            res = self.client.post(
                "/api/v3/trips/generate",
                headers=self.headers,
                json={
                    "destination_id": "dalat",
                    "start_date": "2027-10-10",
                    "end_date": "2027-10-12",
                    "arrival_time": "10:30",
                    "departure_time": "15:00",
                    "transport_mode": "CAR",
                    "travel_group": "SOLO",
                    "pace": "BALANCED",
                },
            )
        self.assertEqual(res.status_code, 201, res.text)
        self.assertEqual(len(captured_specs), 3)
        # Day 2 (FULL): has target_stops, required_dayparts with AFTERNOON & DINNER, and allows late-night after window
        d2 = captured_specs[1]
        self.assertIn("target_stops", d2)
        self.assertIn("AFTERNOON", d2["required_dayparts"])
        self.assertIn("LUNCH", d2["required_dayparts"])
        self.assertIn("DINNER", d2["required_dayparts"])
        self.assertTrue(d2.get("allow_late_night_after_window"))
        # Day 3 (DEPARTURE at 15:00 for LATE_RISER): starts at 09:30 (not pulled earlier to 09:00)
        d3 = captured_specs[2]
        self.assertEqual(d3["window_start"], "09:30")
        self.assertFalse(d3.get("allow_late_night_after_window", False))


if __name__ == "__main__":
    unittest.main()
