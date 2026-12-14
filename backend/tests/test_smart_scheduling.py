"""Regression tests for AI Itinerary Generation & Smart Context-Aware Scheduling:

1. Missing Locations Bug Fix:
   - 100% of user-selected desired locations (mixed evening/morning, outer-zone, EN_ROUTE,
     saved snapshots, and live-OSM places in non-curated cities) MUST appear in the final schedule.
   - Late arrival and LLM omission rescue MUST never drop user-selected places.
2. Smart Context-Aware Scheduling:
   - Recommended visit times: Night markets strictly in evening; outdoor sights avoid peak heat
     (11:30-14:30) on hot days while indoor/lunch fills midday.
   - End-user profile personalization: fitness_level, daily_rhythm, dietary notes, children,
     and mountain-pass / exertion feasibility actively shape wake/end times, stop density,
     rest buffers, and venue selection.
"""

from __future__ import annotations

import os
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

import ai_planner
import auth
import external_services as ext
import main as app_main
import planner_engine as planner
import travel_store as tstore


def _non_milestone_items(trip: dict) -> list[dict]:
    return [
        it
        for day in trip["days"]
        for it in day["items"]
        if it["item_type"] not in ("STAY", "TRANSPORT", "NOTE")
    ]


class SmartSchedulingTests(unittest.TestCase):
    def setUp(self):
        self._old_offline = os.environ.get("STA_OFFLINE_EXTERNAL")
        os.environ["STA_OFFLINE_EXTERNAL"] = "1"
        self._tmp = tempfile.TemporaryDirectory()
        self._old_db = auth.DB_PATH
        auth.DB_PATH = Path(self._tmp.name) / "test_smart_sched.sqlite3"
        self.app = app_main.create_app()
        self.client_cm = TestClient(self.app)
        self.client = self.client_cm.__enter__()

        reg = self.client.post(
            "/api/v1/auth/register",
            json={"username": "sched_tester", "password": "password123"},
        )
        self.assertEqual(reg.status_code, 201)
        self.user_id = reg.json()["user_id"]
        log = self.client.post(
            "/api/v1/auth/login",
            json={"username": "sched_tester", "password": "password123"},
        )
        self.assertEqual(log.status_code, 200)
        self.headers = {"Authorization": f"Bearer {log.json()['access_token']}"}

    def tearDown(self):
        self.client_cm.__exit__(None, None, None)
        auth.DB_PATH = self._old_db
        self._tmp.cleanup()
        if self._old_offline is None:
            os.environ.pop("STA_OFFLINE_EXTERNAL", None)
        else:
            os.environ["STA_OFFLINE_EXTERNAL"] = self._old_offline

    def _assert_clean_timeline(self, trip: dict):
        seen_ids: set[str] = set()
        for day in trip["days"]:
            prev_end = -1
            for it in day["items"]:
                sm = planner.to_min(it["start_time"])
                em = planner.to_min(it["end_time"])
                self.assertGreater(em, sm, f"Non-positive duration on {it['title']}")
                self.assertGreaterEqual(
                    sm,
                    prev_end,
                    f"Overlap on day {day['day_number']}: {it['title']} ({it['start_time']}) < {planner.to_clock(prev_end)}",
                )
                prev_end = em
                if it["item_type"] not in ("STAY", "TRANSPORT", "NOTE") and it.get("opening_hours"):
                    self.assertTrue(
                        planner.is_open_for_window({"opening_hours": it["opening_hours"]}, sm, em),
                        f"Opening hours violated for {it['title']}: {it['start_time']}-{it['end_time']} vs {it['opening_hours']}",
                    )
                if it.get("place_id") and it["item_type"] != "STAY":
                    self.assertNotIn(it["place_id"], seen_ids, f"Duplicate place_id {it['place_id']}")
                    seen_ids.add(it["place_id"])

    def test_01_all_desired_locations_included_even_in_adversarial_order(self):
        all_dalat = tstore.load_curated_places("dalat", include_en_route=True)
        night_spot = next(
            (p for p in all_dalat if ai_planner.is_night_spot(p) and p["category"] in ("SIGHTSEEING", "FOOD")),
            None,
        )
        morning_sight = next(
            p for p in all_dalat
            if p["category"] == "SIGHTSEEING"
            and p.get("area") != "EN_ROUTE"
            and planner.open_close_minutes(p)[1] <= planner.to_min("17:30")
            and not ai_planner.is_night_spot(p)
        )
        en_route_sight = next(
            p for p in all_dalat
            if p.get("area") == "EN_ROUTE" and p["category"] == "SIGHTSEEING"
        )
        cafe_spot = next(p for p in all_dalat if p["category"] == "CAFE" and p.get("area") != "EN_ROUTE")
        food_spot = next(
            p for p in all_dalat
            if p["category"] == "FOOD" and p.get("area") != "EN_ROUTE" and planner._is_evening_dinner(p)
        )

        # Put evening/night spot FIRST before early-closing sights (previously caused cursor jump & dropped pins!)
        selected = [p for p in (night_spot, food_spot, morning_sight, en_route_sight, cafe_spot) if p is not None]
        selected_ids = [p["place_id"] for p in selected]
        self.assertGreaterEqual(len(selected_ids), 4)

        res = self.client.post(
            "/api/v3/trips/generate",
            headers=self.headers,
            json={
                "destination_id": "dalat",
                "start_date": "2027-02-10",
                "end_date": "2027-02-12",
                "arrival_time": "11:00",
                "departure_time": "15:30",
                "transport_mode": "CAR",
                "travel_group": "FRIENDS",
                "pace": "BALANCED",
                "must_include_place_ids": selected_ids,
            },
        )
        self.assertEqual(res.status_code, 201, res.text)
        trip = res.json()["trip"]
        self._assert_clean_timeline(trip)

        scheduled_ids = {it["place_id"] for it in _non_milestone_items(trip) if it.get("place_id")}
        for pid in selected_ids:
            self.assertIn(pid, scheduled_ids, f"User-selected desired location {pid} was missing from itinerary!")

        # If a night spot was selected, verify it is strictly scheduled in the evening (>= 18:00)
        if night_spot is not None:
            night_item = next(it for it in _non_milestone_items(trip) if it["place_id"] == night_spot["place_id"])
            self.assertGreaterEqual(
                planner.to_min(night_item["start_time"]),
                planner.to_min("18:00"),
                f"Night spot {night_item['title']} was scheduled too early at {night_item['start_time']}",
            )

    def test_02_live_osm_desired_location_snapshots_included_in_non_curated_city(self):
        # Non-curated city (Đà Nẵng) with live-OSM desired places sent via must_include_places snapshots
        osm_places = [
            {
                "place_id": "OSM-DN-BEACH-1",
                "destination_id": "danang",
                "name": "Bãi biển Mỹ Khê",
                "category": "SIGHTSEEING",
                "area": "CENTER",
                "address": "Võ Nguyên Giáp, Sơn Trà, Đà Nẵng",
                "lat": 16.0596,
                "lng": 108.2469,
                "environment": "OUTDOOR",
                "rating": 4.8,
                "price_min_vnd": 0,
                "price_max_vnd": 0,
                "opening_hours": {"open": "05:30", "close": "18:30"},
                "visit_duration_minutes": 75,
                "interests": ["nature", "beach"],
            },
            {
                "place_id": "OSM-DN-MUSEUM-2",
                "destination_id": "danang",
                "name": "Bảo tàng Điêu khắc Chăm",
                "category": "SIGHTSEEING",
                "area": "CENTER",
                "address": "2 Đường 2/9, Hải Châu, Đà Nẵng",
                "lat": 16.0606,
                "lng": 108.2235,
                "environment": "INDOOR",
                "rating": 4.7,
                "price_min_vnd": 60000,
                "price_max_vnd": 60000,
                "opening_hours": {"open": "07:00", "close": "17:00"},
                "visit_duration_minutes": 60,
                "interests": ["culture"],
            },
            {
                "place_id": "OSM-DN-NIGHT-3",
                "destination_id": "danang",
                "name": "Chợ đêm Sơn Trà",
                "category": "SIGHTSEEING",
                "area": "CENTER",
                "address": "Mai Hắc Đế, Sơn Trà, Đà Nẵng",
                "lat": 16.0612,
                "lng": 108.2314,
                "environment": "OUTDOOR",
                "rating": 4.6,
                "price_min_vnd": 0,
                "price_max_vnd": 100000,
                "opening_hours": {"open": "17:30", "close": "23:00"},
                "visit_duration_minutes": 75,
                "interests": ["nightlife", "food"],
            },
        ]
        hot_weather = {
            "source": "TEST_HOT",
            "city_name": "Đà Nẵng",
            "lat": 16.0544,
            "lng": 108.2022,
            "current_temp_c": 34,
            "temp_min_c": 27,
            "temp_max_c": 35,
            "rain_prob_pct": 10,
            "condition": "Nắng nóng",
            "icon_code": "SUN",
            "has_rain_risk": False,
            "summary": "Trời nắng nóng 35°C",
            "advisory": "Tránh nắng giữa trưa",
            "daily": [
                {"date": "2027-06-10", "temp_min_c": 27, "temp_max_c": 35, "rain_prob_pct": 10, "condition": "Nắng nóng", "icon_code": "SUN"},
                {"date": "2027-06-11", "temp_min_c": 27, "temp_max_c": 35, "rain_prob_pct": 10, "condition": "Nắng nóng", "icon_code": "SUN"},
            ],
        }
        with patch.object(ext, "fetch_destination_weather", return_value=hot_weather):
            res = self.client.post(
                "/api/v3/trips/generate",
                headers=self.headers,
                json={
                    "destination_id": "danang",
                    "start_date": "2027-06-10",
                    "end_date": "2027-06-11",
                    "arrival_time": "09:00",
                    "departure_time": "15:00",
                    "transport_mode": "FLIGHT",
                    "travel_group": "COUPLE",
                    "pace": "BALANCED",
                    "must_include_place_ids": [p["place_id"] for p in osm_places],
                    "must_include_places": osm_places,
                },
            )
        self.assertEqual(res.status_code, 201, res.text)
        trip = res.json()["trip"]
        self._assert_clean_timeline(trip)

        items_by_id = {it["place_id"]: it for it in _non_milestone_items(trip) if it.get("place_id")}
        for p in osm_places:
            self.assertIn(p["place_id"], items_by_id, f"Live OSM pin {p['name']} missing from Đà Nẵng schedule!")

        # Verify Recommended Visit Times on hot 35°C day:
        # 1. Night market strictly in the evening (>= 18:00) on Day 1 (NOT Departure Day 2 ending 14:45!)
        night_item = items_by_id["OSM-DN-NIGHT-3"]
        self.assertGreaterEqual(planner.to_min(night_item["start_time"]), planner.to_min("18:00"))
        # 2. Exposed outdoor beach MUST NOT start in peak midday heat (11:30 - 14:25)
        beach_item = items_by_id["OSM-DN-BEACH-1"]
        beach_start = planner.to_min(beach_item["start_time"])
        self.assertFalse(
            planner.to_min("11:30") <= beach_start < planner.to_min("14:30"),
            f"Outdoor beach {beach_item['title']} was scheduled during peak heat at {beach_item['start_time']}!",
        )

    def test_03_peak_heat_avoidance_schedules_indoor_midday_and_outdoor_cool_hours(self):
        # Single full hot day (34°C) with 1 outdoor beach/hill, 1 indoor museum, 1 lunch, 1 night market
        day_places = [
            {
                "place_id": "HOT-OUT-1",
                "destination_id": "danang",
                "name": "Bán đảo Sơn Trà",
                "category": "SIGHTSEEING",
                "area": "CENTER",
                "address": "Sơn Trà, Đà Nẵng",
                "lat": 16.105,
                "lng": 108.27,
                "environment": "OUTDOOR",
                "rating": 4.8,
                "price_min_vnd": 0,
                "price_max_vnd": 0,
                "opening_hours": {"open": "06:30", "close": "17:30"},
                "visit_duration_minutes": 75,
                "interests": ["nature"],
            },
            {
                "place_id": "HOT-IN-2",
                "destination_id": "danang",
                "name": "Bảo tàng Mỹ thuật Đà Nẵng",
                "category": "SIGHTSEEING",
                "area": "CENTER",
                "address": "78 Lê Duẩn, Hải Châu, Đà Nẵng",
                "lat": 16.071,
                "lng": 108.219,
                "environment": "INDOOR",
                "rating": 4.7,
                "price_min_vnd": 20000,
                "price_max_vnd": 20000,
                "opening_hours": {"open": "08:00", "close": "17:00"},
                "visit_duration_minutes": 60,
                "interests": ["culture"],
            },
            {
                "place_id": "HOT-LUNCH-3",
                "destination_id": "danang",
                "name": "Quán Cơm Niêu Nhà Đỏ",
                "category": "FOOD",
                "area": "CENTER",
                "address": "86 Nguyễn Tri Phương, Đà Nẵng",
                "lat": 16.063,
                "lng": 108.208,
                "environment": "INDOOR",
                "rating": 4.6,
                "price_min_vnd": 90000,
                "price_max_vnd": 150000,
                "opening_hours": {"open": "10:00", "close": "21:00"},
                "visit_duration_minutes": 60,
                "interests": ["food"],
            },
            {
                "place_id": "HOT-NIGHT-4",
                "destination_id": "danang",
                "name": "Chợ đêm Helio Đà Nẵng",
                "category": "SIGHTSEEING",
                "area": "CENTER",
                "address": "Đường 2/9, Hải Châu, Đà Nẵng",
                "lat": 16.038,
                "lng": 108.224,
                "environment": "OUTDOOR",
                "rating": 4.6,
                "price_min_vnd": 0,
                "price_max_vnd": 100000,
                "opening_hours": {"open": "17:30", "close": "22:30"},
                "visit_duration_minutes": 75,
                "interests": ["nightlife", "food"],
            },
        ]
        hot_weather = {
            "source": "TEST_HOT",
            "city_name": "Đà Nẵng",
            "lat": 16.0544,
            "lng": 108.2022,
            "current_temp_c": 34,
            "temp_min_c": 26,
            "temp_max_c": 34,
            "rain_prob_pct": 10,
            "condition": "Nắng gắt",
            "icon_code": "SUN",
            "has_rain_risk": False,
            "summary": "Nắng gắt 34°C",
            "advisory": "Tránh nắng giữa trưa",
            "daily": [
                {"date": "2027-07-01", "temp_min_c": 26, "temp_max_c": 34, "rain_prob_pct": 10, "condition": "Nắng gắt", "icon_code": "SUN"},
            ],
        }
        with patch.object(ext, "fetch_destination_weather", return_value=hot_weather):
            res = self.client.post(
                "/api/v3/trips/generate",
                headers=self.headers,
                json={
                    "destination_id": "danang",
                    "start_date": "2027-07-01",
                    "end_date": "2027-07-01",
                    "arrival_time": "08:30",
                    "departure_time": "21:30",
                    "transport_mode": "LOCAL_ONLY",
                    "travel_group": "SOLO",
                    "pace": "BALANCED",
                    "must_include_place_ids": [p["place_id"] for p in day_places],
                    "must_include_places": day_places,
                },
            )
        self.assertEqual(res.status_code, 201, res.text)
        trip = res.json()["trip"]
        self._assert_clean_timeline(trip)
        items = {it["place_id"]: it for it in _non_milestone_items(trip)}
        self.assertEqual(set(items.keys()), {"HOT-OUT-1", "HOT-IN-2", "HOT-LUNCH-3", "HOT-NIGHT-4"})

        # Outdoor mountain/peninsula MUST be scheduled in cool morning (before indoor museum & lunch)
        out_m = planner.to_min(items["HOT-OUT-1"]["start_time"])
        in_m = planner.to_min(items["HOT-IN-2"]["start_time"])
        night_m = planner.to_min(items["HOT-NIGHT-4"]["start_time"])
        self.assertLess(out_m, planner.to_min("11:30"), f"Outdoor spot should be cool morning, got {items['HOT-OUT-1']['start_time']}")
        self.assertGreaterEqual(in_m, planner.to_min("11:30"), f"Indoor museum should buffer midday heat, got {items['HOT-IN-2']['start_time']}")
        self.assertGreaterEqual(night_m, planner.to_min("18:30"), f"Night market should be evening, got {items['HOT-NIGHT-4']['start_time']}")

    def test_04_end_user_profile_personalizes_pacing_rhythm_and_physical_feasibility(self):
        # 1. Configure LIGHT fitness + LATE_RISER + vegetarian/elderly profile
        prof_res = self.client.put(
            "/api/v3/profile",
            headers=self.headers,
            json={
                "fitness_level": "LIGHT",
                "daily_rhythm": "LATE_RISER",
                "preferred_pace": "RELAXED",
                "preferred_stay_style": "HOMESTAY",
                "dietary_notes": "Ăn chay, đi cùng người lớn tuổi, ít đi bộ",
            },
        )
        self.assertEqual(prof_res.status_code, 200, prof_res.text)
        prof = prof_res.json()["profile"]
        self.assertEqual(prof["fitness_level"], "LIGHT")
        self.assertEqual(prof["daily_rhythm"], "LATE_RISER")
        self.assertEqual(prof["preferred_pace"], "RELAXED")

        light_res = self.client.post(
            "/api/v3/trips/generate",
            headers=self.headers,
            json={
                "destination_id": "dalat",
                "start_date": "2027-03-05",
                "end_date": "2027-03-07",
                "arrival_time": "11:00",
                "departure_time": "15:00",
                "transport_mode": "CAR",
                "travel_group": "FAMILY",
                "party": {"adults": 2, "children": 1},
                "pace": "RELAXED",
                "interests": ["cloud_hunting", "nature", "food"],
            },
        )
        self.assertEqual(light_res.status_code, 201, light_res.text)
        light_trip = light_res.json()["trip"]
        self._assert_clean_timeline(light_trip)

        day2_light = [it for it in light_trip["days"][1]["items"] if it["item_type"] not in ("STAY", "TRANSPORT", "NOTE")]
        self.assertGreaterEqual(len(day2_light), 3)
        self.assertLessEqual(len(day2_light), 5, "LIGHT/FAMILY profile should cap daily stops for physical feasibility")
        # LATE_RISER + LIGHT must NOT schedule a 05:30 dawn start on Day 2!
        self.assertGreaterEqual(
            planner.to_min(day2_light[0]["start_time"]),
            planner.to_min("09:00"),
            f"LATE_RISER profile started too early at {day2_light[0]['start_time']}",
        )
        # Verify zero unpinned STEEP_PASS / HIGH-exertion stops on Day 2 for LIGHT + FAMILY
        cat = tstore.catalog_by_id(self.user_id, include_en_route=True)
        for it in day2_light:
            p = cat.get(it.get("place_id") or "")
            if p:
                self.assertNotEqual(p.get("road_difficulty"), "STEEP_PASS")
                self.assertNotEqual(ai_planner.classify_exertion_level(p), "HIGH")

        # 2. Switch to ACTIVE + EARLY_BIRD + PACKED profile -> starts earlier & supports higher pace
        prof_active = self.client.put(
            "/api/v3/profile",
            headers=self.headers,
            json={
                "fitness_level": "ACTIVE",
                "daily_rhythm": "EARLY_BIRD",
                "preferred_pace": "PACKED",
                "dietary_notes": "",
            },
        )
        self.assertEqual(prof_active.status_code, 200)

        active_res = self.client.post(
            "/api/v3/trips/generate",
            headers=self.headers,
            json={
                "destination_id": "dalat",
                "start_date": "2027-03-10",
                "end_date": "2027-03-12",
                "arrival_time": "10:00",
                "departure_time": "16:00",
                "transport_mode": "MOTORBIKE",
                "travel_group": "SOLO",
                "pace": "PACKED",
                "interests": ["cloud_hunting", "nature", "adventure"],
            },
        )
        self.assertEqual(active_res.status_code, 201, active_res.text)
        active_trip = active_res.json()["trip"]
        self._assert_clean_timeline(active_trip)

        day2_active = [it for it in active_trip["days"][1]["items"] if it["item_type"] not in ("STAY", "TRANSPORT", "NOTE")]
        self.assertLess(
            planner.to_min(day2_active[0]["start_time"]),
            planner.to_min(day2_light[0]["start_time"]),
            "EARLY_BIRD/ACTIVE profile should start earlier than LATE_RISER/LIGHT profile",
        )
        self.assertGreaterEqual(len(day2_active), len(day2_light))

    def test_05_ai_curation_rescues_omitted_pins_and_fixes_misplaced_night_market(self):
        all_dalat = tstore.load_curated_places("dalat", include_en_route=False)
        sights = [p for p in all_dalat if p["category"] == "SIGHTSEEING" and not ai_planner.is_night_spot(p)]
        night_spot = next(p for p in all_dalat if ai_planner.is_night_spot(p) and p["category"] in ("SIGHTSEEING", "FOOD"))
        pin_a, pin_b = sights[0], sights[1]

        # Simulate an LLM response that FORGETS pin_b and wrongly tags night_spot as MORNING_SIGHT!
        flawed_ai_plan = {
            "trip_summary": "Lịch trình AI mô phỏng",
            "days": [
                {
                    "day_number": 1,
                    "day_theme": "Ngày 1 trung tâm",
                    "zone_label": "Trung tâm",
                    "stops": [
                        {"place_id": night_spot["place_id"], "slot_role": "MORNING_SIGHT", "suggested_duration_min": 60, "reason_vi": "Dạo chơi"},
                        {"place_id": pin_a["place_id"], "slot_role": "AFTERNOON_SIGHT", "suggested_duration_min": 60, "reason_vi": "Tham quan"},
                    ],
                },
                {
                    "day_number": 2,
                    "day_theme": "Ngày 2 thư giãn",
                    "zone_label": "Trung tâm",
                    "stops": [
                        {"place_id": sights[2]["place_id"], "slot_role": "MORNING_SIGHT", "suggested_duration_min": 60, "reason_vi": "Tham quan sáng"},
                    ],
                },
            ],
        }
        with patch.object(
            ai_planner,
            "curate_itinerary_with_ai",
            return_value=(flawed_ai_plan, {"provider": "mock", "model": "mock-llm"}),
        ):
            res = self.client.post(
                "/api/v3/trips/generate",
                headers=self.headers,
                json={
                    "destination_id": "dalat",
                    "start_date": "2027-04-01",
                    "end_date": "2027-04-02",
                    "arrival_time": "10:30",
                    "departure_time": "16:00",
                    "transport_mode": "FLIGHT",
                    "travel_group": "SOLO",
                    "pace": "BALANCED",
                    "must_include_place_ids": [pin_a["place_id"], pin_b["place_id"], night_spot["place_id"]],
                    "must_visit_days": {pin_b["place_id"]: 2},
                },
            )
        self.assertEqual(res.status_code, 201, res.text)
        trip = res.json()["trip"]
        self._assert_clean_timeline(trip)

        all_items = {it["place_id"]: it for it in _non_milestone_items(trip) if it.get("place_id")}
        # All 3 pins MUST be present, pin_b MUST be on Day 2, and night_spot MUST be corrected to evening!
        self.assertIn(pin_a["place_id"], all_items)
        self.assertIn(pin_b["place_id"], all_items)
        self.assertIn(night_spot["place_id"], all_items)
        day2_ids = {it.get("place_id") for it in trip["days"][1]["items"]}
        self.assertIn(pin_b["place_id"], day2_ids)
        self.assertGreaterEqual(
            planner.to_min(all_items[night_spot["place_id"]]["start_time"]),
            planner.to_min("18:00"),
            "Night market misplaced by LLM into MORNING_SIGHT must be corrected to evening!",
        )

    def test_06_late_arrival_never_drops_user_desired_locations(self):
        all_dalat = tstore.load_curated_places("dalat", include_en_route=False)
        night_spot = next(p for p in all_dalat if ai_planner.is_night_spot(p) and p["category"] in ("SIGHTSEEING", "FOOD"))
        dinner_spot = next(
            p for p in all_dalat
            if p["category"] == "FOOD" and planner._is_evening_dinner(p) and p["place_id"] != night_spot["place_id"]
        )
        morning_sight = next(
            p for p in all_dalat
            if p["category"] == "SIGHTSEEING"
            and planner.open_close_minutes(p)[1] <= planner.to_min("17:00")
            and not ai_planner.is_night_spot(p)
        )

        res = self.client.post(
            "/api/v3/trips/generate",
            headers=self.headers,
            json={
                "destination_id": "dalat",
                "start_date": "2027-05-01",
                "end_date": "2027-05-02",
                "arrival_time": "19:15",
                "departure_time": "16:00",
                "transport_mode": "FLIGHT",
                "travel_group": "COUPLE",
                "pace": "BALANCED",
                "must_include_place_ids": [night_spot["place_id"], dinner_spot["place_id"], morning_sight["place_id"]],
            },
        )
        self.assertEqual(res.status_code, 201, res.text)
        trip = res.json()["trip"]
        self._assert_clean_timeline(trip)
        scheduled_ids = {it["place_id"] for it in _non_milestone_items(trip) if it.get("place_id")}
        self.assertIn(night_spot["place_id"], scheduled_ids)
        self.assertIn(dinner_spot["place_id"], scheduled_ids)
        self.assertIn(morning_sight["place_id"], scheduled_ids)

    def test_07_characteristic_aware_duration_allocation(self):
        # Verify venue-nature duration scaling: photo stop < church < museum < major theme park,
        # and casual street food < sit-down hotpot dinner.
        quick_photo = {
            "place_id": "CUST-PHOTO-1",
            "destination_id": "dalat",
            "name": "Cổng Trời Bali Check-in",
            "category": "SIGHTSEEING",
            "area": "DALAT_CENTER",
            "address": "Đà Lạt",
            "lat": 11.9450,
            "lng": 108.4380,
            "environment": "OUTDOOR",
            "rating": 4.6,
            "opening_hours": {"open": "07:00", "close": "18:00"},
            "visit_duration_minutes": 90,  # Intentionally flat/inflated catalog default
        }
        museum = {
            "place_id": "CUST-MUSEUM-1",
            "destination_id": "dalat",
            "name": "Bảo tàng Lâm Đồng",
            "category": "SIGHTSEEING",
            "area": "DALAT_CENTER",
            "address": "4 Hùng Vương, Đà Lạt",
            "lat": 11.9475,
            "lng": 108.4640,
            "environment": "INDOOR",
            "rating": 4.7,
            "opening_hours": {"open": "07:30", "close": "17:00"},
            "visit_duration_minutes": 60,  # Intentionally too short for a museum
        }
        major_park = {
            "place_id": "CUST-PARK-1",
            "destination_id": "dalat",
            "name": "Thung Lũng Tình Yêu",
            "category": "SIGHTSEEING",
            "area": "DALAT_NORTH",
            "address": "7 Mai Anh Đào, Đà Lạt",
            "lat": 11.9780,
            "lng": 108.4480,
            "environment": "OUTDOOR",
            "rating": 4.6,
            "opening_hours": {"open": "07:30", "close": "17:00"},
            "visit_duration_minutes": 90,
        }
        church = {
            "place_id": "CUST-CHURCH-1",
            "destination_id": "dalat",
            "name": "Nhà thờ Chính Tòa Đà Lạt (Nhà thờ Con Gà)",
            "category": "SIGHTSEEING",
            "area": "DALAT_CENTER",
            "address": "15 Trần Phú, Đà Lạt",
            "lat": 11.9362,
            "lng": 108.4375,
            "environment": "MIXED",
            "rating": 4.7,
            "opening_hours": {"open": "07:00", "close": "17:30"},
            "visit_duration_minutes": 90,
        }

        # Direct estimator checks (including dining archetypes)
        casual_food_dur = ai_planner.estimate_visit_duration_minutes(
            {"name": "Bánh căn Lệ Đà Lạt", "category": "FOOD", "visit_duration_minutes": 50}
        )
        hotpot_dur = ai_planner.estimate_visit_duration_minutes(
            {"name": "Lẩu gà lá é Tao Ngộ", "category": "FOOD", "visit_duration_minutes": 50}
        )
        self.assertLess(casual_food_dur, hotpot_dur)
        self.assertLessEqual(casual_food_dur, 50)
        self.assertGreaterEqual(hotpot_dur, 70)

        res = self.client.post(
            "/api/v3/trips/generate",
            headers=self.headers,
            json={
                "destination_id": "dalat",
                "start_date": "2027-06-01",
                "end_date": "2027-06-03",
                "arrival_time": "10:00",
                "departure_time": "16:30",
                "transport_mode": "CAR",
                "travel_group": "SOLO",
                "pace": "BALANCED",
                "must_include_places": [quick_photo, museum, major_park, church],
            },
        )
        self.assertEqual(res.status_code, 201, res.text)
        trip = res.json()["trip"]
        self._assert_clean_timeline(trip)

        by_pid = {it["place_id"]: it for it in _non_milestone_items(trip) if it.get("place_id")}
        for pid in ("CUST-PHOTO-1", "CUST-MUSEUM-1", "CUST-PARK-1", "CUST-CHURCH-1"):
            self.assertIn(pid, by_pid)

        photo_dur = by_pid["CUST-PHOTO-1"]["duration_minutes"]
        church_dur = by_pid["CUST-CHURCH-1"]["duration_minutes"]
        museum_dur = by_pid["CUST-MUSEUM-1"]["duration_minutes"]
        park_dur = by_pid["CUST-PARK-1"]["duration_minutes"]

        self.assertLessEqual(photo_dur, 45, f"Quick photo stop bloated to {photo_dur} min")
        self.assertGreaterEqual(museum_dur, 80, f"Museum given too little time: {museum_dur} min")
        self.assertGreater(museum_dur, photo_dur + 40, f"Museum ({museum_dur}m) must greatly exceed photo stop ({photo_dur}m)")
        self.assertGreaterEqual(park_dur, 120, f"Major theme park given too little time: {park_dur} min")
        self.assertGreater(park_dur, church_dur, f"Major park ({park_dur}m) must exceed church ({church_dur}m)")
        self.assertTrue(35 <= church_dur <= 70, f"Church duration out of realistic range: {church_dur}m")

    def test_08_desired_locations_distributed_across_multi_day_trip_not_crammed(self):
        # 4 spread-out desired locations (> 3 km apart) on a 4-day trip MUST be distributed across >= 3 days,
        # NEVER crammed into a single day.
        spread_pins = [
            {
                "place_id": "SPREAD-1",
                "destination_id": "dalat",
                "name": "Bảo tàng Lâm Đồng",
                "category": "SIGHTSEEING",
                "area": "DALAT_CENTER",
                "address": "Phía Đông trung tâm",
                "lat": 11.9475,
                "lng": 108.4640,
                "environment": "INDOOR",
                "rating": 4.7,
                "opening_hours": {"open": "07:30", "close": "17:00"},
            },
            {
                "place_id": "SPREAD-2",
                "destination_id": "dalat",
                "name": "Dinh III Bảo Đại",
                "category": "SIGHTSEEING",
                "area": "DALAT_CENTER",
                "address": "Phía Tây Nam trung tâm",
                "lat": 11.9301,
                "lng": 108.4295,
                "environment": "INDOOR",
                "rating": 4.6,
                "opening_hours": {"open": "07:30", "close": "17:30"},
            },
            {
                "place_id": "SPREAD-3",
                "destination_id": "dalat",
                "name": "Thung Lũng Tình Yêu",
                "category": "SIGHTSEEING",
                "area": "DALAT_NORTH",
                "address": "Phía Bắc Đà Lạt",
                "lat": 11.9780,
                "lng": 108.4480,
                "environment": "OUTDOOR",
                "rating": 4.6,
                "opening_hours": {"open": "07:30", "close": "17:00"},
            },
            {
                "place_id": "SPREAD-4",
                "destination_id": "dalat",
                "name": "Thác Datanla · Máng trượt xuyên rừng",
                "category": "SIGHTSEEING",
                "area": "DALAT_SOUTH",
                "address": "Đèo Prenn, phía Nam Đà Lạt",
                "lat": 11.9035,
                "lng": 108.4494,
                "environment": "OUTDOOR",
                "rating": 4.7,
                "opening_hours": {"open": "07:30", "close": "17:00"},
            },
        ]
        pin_ids = {p["place_id"] for p in spread_pins}

        res = self.client.post(
            "/api/v3/trips/generate",
            headers=self.headers,
            json={
                "destination_id": "dalat",
                "start_date": "2027-07-01",
                "end_date": "2027-07-04",
                "arrival_time": "10:30",
                "departure_time": "16:30",
                "transport_mode": "CAR",
                "travel_group": "COUPLE",
                "pace": "BALANCED",
                "must_include_places": spread_pins,
            },
        )
        self.assertEqual(res.status_code, 201, res.text)
        trip = res.json()["trip"]
        self._assert_clean_timeline(trip)

        pins_per_day = [
            sum(1 for it in day["items"] if it.get("place_id") in pin_ids)
            for day in trip["days"]
        ]
        self.assertEqual(sum(pins_per_day), 4, f"Missing pins! Distribution={pins_per_day}")
        days_with_pins = sum(1 for c in pins_per_day if c > 0)
        self.assertGreaterEqual(days_with_pins, 3, f"Spread-out pins were crammed! Distribution={pins_per_day}")
        self.assertLessEqual(max(pins_per_day), 2, f"Too many spread-out pins on one day: {pins_per_day}")

    def test_09_exact_same_area_desired_locations_logically_grouped_together(self):
        # 2 pins in the exact same tight area (~0.8 km apart at Tuyền Lâm) + 2 distant pins (> 6 km away)
        # on a 3-day trip: the 2 co-located pins SHOULD share the same day, while distant pins spread out.
        coloc_a = {
            "place_id": "COLOC-A",
            "destination_id": "dalat",
            "name": "Thiền viện Trúc Lâm Đà Lạt",
            "category": "SIGHTSEEING",
            "area": "DALAT_TUYENLAM",
            "address": "Núi Phụng Hoàng, Hồ Tuyền Lâm",
            "lat": 11.9024,
            "lng": 108.4352,
            "environment": "MIXED",
            "rating": 4.8,
            "opening_hours": {"open": "07:00", "close": "17:00"},
        }
        coloc_b = {
            "place_id": "COLOC-B",
            "destination_id": "dalat",
            "name": "Hồ Tuyền Lâm · Điểm ngắm cảnh",
            "category": "SIGHTSEEING",
            "area": "DALAT_TUYENLAM",
            "address": "Khu du lịch Hồ Tuyền Lâm",
            "lat": 11.8965,
            "lng": 108.4320,
            "environment": "OUTDOOR",
            "rating": 4.8,
            "opening_hours": {"open": "06:30", "close": "18:00"},
        }
        distant_north = {
            "place_id": "DIST-NORTH",
            "destination_id": "dalat",
            "name": "Khu Du Lịch LangBiang",
            "category": "SIGHTSEEING",
            "area": "DALAT_NORTH",
            "address": "Lạc Dương, phía Bắc",
            "lat": 12.0445,
            "lng": 108.4383,
            "environment": "OUTDOOR",
            "rating": 4.7,
            "opening_hours": {"open": "07:00", "close": "17:00"},
        }
        distant_east = {
            "place_id": "DIST-EAST",
            "destination_id": "dalat",
            "name": "Đồi Chè Cầu Đất",
            "category": "SIGHTSEEING",
            "area": "DALAT_CAUDAT",
            "address": "Xuân Trường, phía Đông Nam",
            "lat": 11.8555,
            "lng": 108.5625,
            "environment": "OUTDOOR",
            "rating": 4.8,
            "opening_hours": {"open": "06:30", "close": "17:00"},
        }

        res = self.client.post(
            "/api/v3/trips/generate",
            headers=self.headers,
            json={
                "destination_id": "dalat",
                "start_date": "2027-08-01",
                "end_date": "2027-08-04",
                "arrival_time": "10:00",
                "departure_time": "16:30",
                "transport_mode": "CAR",
                "travel_group": "FRIENDS",
                "pace": "BALANCED",
                "must_include_places": [coloc_a, distant_north, coloc_b, distant_east],
            },
        )
        self.assertEqual(res.status_code, 201, res.text)
        trip = res.json()["trip"]
        self._assert_clean_timeline(trip)

        day_of: dict[str, int] = {}
        for day in trip["days"]:
            for it in day["items"]:
                if it.get("place_id") in ("COLOC-A", "COLOC-B", "DIST-NORTH", "DIST-EAST"):
                    day_of[it["place_id"]] = day["day_number"]

        self.assertEqual(len(day_of), 4, f"Missing pinned places: {day_of}")
        self.assertEqual(
            day_of["COLOC-A"],
            day_of["COLOC-B"],
            f"Co-located exact-same-area pins (0.7 km apart) should be grouped together: {day_of}",
        )
        self.assertNotEqual(
            day_of["DIST-NORTH"],
            day_of["COLOC-A"],
            f"Distant north pin should not be crammed on Tuyền Lâm day: {day_of}",
        )
        self.assertNotEqual(
            day_of["DIST-EAST"],
            day_of["DIST-NORTH"],
            f"Distant east pin should not be crammed on LangBiang day: {day_of}",
        )

    def test_10_ai_stage1_crammed_pins_and_bad_durations_automatically_corrected(self):
        # Mock an LLM that cram-dumps 4 spread-out pins onto Day 1 AND proposes illogical durations
        # (30 min for a museum, 120 min for a quick photo stop). Deterministic materializer must fix both!
        pins = [
            {
                "place_id": "AI-MUSEUM",
                "destination_id": "dalat",
                "name": "Bảo tàng Lâm Đồng",
                "category": "SIGHTSEEING",
                "area": "DALAT_CENTER",
                "address": "Hùng Vương",
                "lat": 11.9475,
                "lng": 108.4640,
                "environment": "INDOOR",
                "rating": 4.7,
                "opening_hours": {"open": "07:30", "close": "17:00"},
            },
            {
                "place_id": "AI-PHOTO",
                "destination_id": "dalat",
                "name": "Cổng Trời Check-in Viewpoint",
                "category": "SIGHTSEEING",
                "area": "DALAT_SOUTH",
                "address": "Đèo Prenn",
                "lat": 11.9040,
                "lng": 108.4490,
                "environment": "OUTDOOR",
                "rating": 4.5,
                "opening_hours": {"open": "07:00", "close": "18:00"},
            },
            {
                "place_id": "AI-DINH3",
                "destination_id": "dalat",
                "name": "Dinh III Bảo Đại",
                "category": "SIGHTSEEING",
                "area": "DALAT_CENTER",
                "address": "Triệu Việt Vương",
                "lat": 11.9301,
                "lng": 108.4295,
                "environment": "INDOOR",
                "rating": 4.6,
                "opening_hours": {"open": "07:30", "close": "17:30"},
            },
            {
                "place_id": "AI-VALLEY",
                "destination_id": "dalat",
                "name": "Thung Lũng Tình Yêu",
                "category": "SIGHTSEEING",
                "area": "DALAT_NORTH",
                "address": "Mai Anh Đào",
                "lat": 11.9780,
                "lng": 108.4480,
                "environment": "OUTDOOR",
                "rating": 4.6,
                "opening_hours": {"open": "07:30", "close": "17:00"},
            },
        ]
        pin_ids = {p["place_id"] for p in pins}

        crammed_ai_plan = {
            "trip_summary": "Mock crammed plan",
            "days": [
                {
                    "day_number": 1,
                    "day_theme": "Ngày 1 bị dồn toàn bộ điểm",
                    "zone_label": "Trung tâm",
                    "stops": [
                        {"place_id": "AI-MUSEUM", "slot_role": "MORNING_SIGHT", "suggested_duration_min": 30, "reason_vi": "Quá ngắn"},
                        {"place_id": "AI-PHOTO", "slot_role": "AFTERNOON_SIGHT", "suggested_duration_min": 120, "reason_vi": "Quá dài"},
                        {"place_id": "AI-DINH3", "slot_role": "AFTERNOON_SIGHT", "suggested_duration_min": 40, "reason_vi": "Dồn ngày 1"},
                        {"place_id": "AI-VALLEY", "slot_role": "AFTERNOON_SIGHT", "suggested_duration_min": 60, "reason_vi": "Dồn ngày 1"},
                    ],
                },
                {"day_number": 2, "day_theme": "Ngày 2 trống điểm ghim", "zone_label": "Phía Bắc", "stops": []},
                {"day_number": 3, "day_theme": "Ngày 3 trống điểm ghim", "zone_label": "Phía Nam", "stops": []},
                {"day_number": 4, "day_theme": "Ngày 4 về", "zone_label": "Trung tâm", "stops": []},
            ],
        }

        with patch.object(
            ai_planner,
            "curate_itinerary_with_ai",
            return_value=(crammed_ai_plan, {"provider": "mock", "model": "mock-llm"}),
        ):
            res = self.client.post(
                "/api/v3/trips/generate",
                headers=self.headers,
                json={
                    "destination_id": "dalat",
                    "start_date": "2027-09-01",
                    "end_date": "2027-09-04",
                    "arrival_time": "10:00",
                    "departure_time": "16:30",
                    "transport_mode": "CAR",
                    "travel_group": "SOLO",
                    "pace": "BALANCED",
                    "must_include_places": pins,
                },
            )
        self.assertEqual(res.status_code, 201, res.text)
        trip = res.json()["trip"]
        self._assert_clean_timeline(trip)

        pins_per_day = [
            sum(1 for it in day["items"] if it.get("place_id") in pin_ids)
            for day in trip["days"]
        ]
        self.assertEqual(sum(pins_per_day), 4)
        self.assertGreaterEqual(
            sum(1 for c in pins_per_day if c > 0),
            3,
            f"Stage-1 crammed AI plan must be rebalanced across >= 3 days: {pins_per_day}",
        )
        self.assertLessEqual(max(pins_per_day), 2, f"Stage-1 day still crammed: {pins_per_day}")

        by_pid = {it["place_id"]: it for it in _non_milestone_items(trip) if it.get("place_id")}
        self.assertGreaterEqual(by_pid["AI-MUSEUM"]["duration_minutes"], 80)
        self.assertLessEqual(by_pid["AI-PHOTO"]["duration_minutes"], 45)

    def test_11_cocktail_bar_scheduled_strictly_late_evening_with_long_session(self):
        # Even bars that open early (100 Roof Bar at 08:30), contain "sunset" in their name
        # (420 Sunset cocktail bar), or close past midnight (01:00) MUST schedule strictly in late
        # evening (>= 22:00) with a long relaxing session (>= 90 min).
        midnight_bar = {
            "place_id": "CUST-BAR-MIDNIGHT",
            "destination_id": "dalat",
            "name": "Nocturne Speakeasy Cocktail Bar",
            "category": "CAFE",
            "area": "DALAT_CENTER",
            "address": "Đường 3/2, Đà Lạt",
            "lat": 11.9432,
            "lng": 108.4368,
            "environment": "INDOOR",
            "rating": 4.9,
            "opening_hours": {"open": "19:00", "close": "01:00"},
            "visit_duration_minutes": 60,  # Flat catalog duration that must be upgraded to long session
        }

        res = self.client.post(
            "/api/v3/trips/generate",
            headers=self.headers,
            json={
                "destination_id": "dalat",
                "start_date": "2027-10-01",
                "end_date": "2027-10-04",
                "arrival_time": "10:00",
                "departure_time": "16:00",
                "transport_mode": "CAR",
                "travel_group": "FRIENDS",
                "pace": "BALANCED",
                "interests": ["cafe", "nightlife", "food"],
                "must_include_place_ids": ["DL-CF-100", "DL-CF-060"],
                "must_include_places": [midnight_bar],
            },
        )
        self.assertEqual(res.status_code, 201, res.text)
        trip = res.json()["trip"]
        self._assert_clean_timeline(trip)

        # Verify all 3 bars scheduled across the 3 available nights (Days 1, 2, 3), NEVER Day 4 (Departure)
        cat_map = {p["place_id"]: p for p in tstore.load_curated_places("dalat", include_en_route=True)}
        cat_map[midnight_bar["place_id"]] = midnight_bar

        found_bars = []
        for day in trip["days"]:
            day_bars = [
                it for it in day["items"]
                if it.get("place_id") and ai_planner.is_nightlife_bar(cat_map.get(it["place_id"], {"name": it["title"], "category": it["item_type"]}))
            ]
            self.assertLessEqual(
                len(day_bars),
                1,
                f"Day {day['day_number']} exceeded max 1 nightlife bar per night: {[b['title'] for b in day_bars]}",
            )
            if day["day_number"] == 4:
                self.assertEqual(len(day_bars), 0, "Departure day must not schedule late-night cocktail bar")
            for b in day_bars:
                found_bars.append(b)
                self.assertGreaterEqual(
                    planner.to_min(b["start_time"]),
                    planner.to_min("22:00"),
                    f"Cocktail bar '{b['title']}' scheduled too early at {b['start_time']} (expected >= 22:00)",
                )
                self.assertGreaterEqual(
                    b["duration_minutes"],
                    90,
                    f"Cocktail bar '{b['title']}' duration too short ({b['duration_minutes']} min; expected >= 90 min)",
                )

        found_ids = {b["place_id"] for b in found_bars}
        self.assertEqual(found_ids, {"DL-CF-100", "DL-CF-060", "CUST-BAR-MIDNIGHT"})

    def test_12_max_one_nightlife_bar_per_night_enforced_when_bars_exceed_nights(self):
        # User selects 3 downtown cocktail bars (all within 1.5 km!) for a 2-day / 1-night trip.
        # Hard cap MUST enforce <= 1 bar on Night 1 and 0 on Departure Day 2.
        res = self.client.post(
            "/api/v3/trips/generate",
            headers=self.headers,
            json={
                "destination_id": "dalat",
                "start_date": "2027-10-10",
                "end_date": "2027-10-11",
                "arrival_time": "11:00",
                "departure_time": "16:00",
                "transport_mode": "LOCAL_ONLY",
                "travel_group": "COUPLE",
                "pace": "BALANCED",
                "interests": ["nightlife", "food"],
                "must_include_place_ids": ["DL-CF-064", "DL-CF-104", "DL-CF-090"],
            },
        )
        self.assertEqual(res.status_code, 201, res.text)
        trip = res.json()["trip"]
        self._assert_clean_timeline(trip)

        day1_bars = [
            it for it in trip["days"][0]["items"]
            if ai_planner.is_nightlife_bar({"name": it["title"], "category": it["item_type"]})
        ]
        day2_bars = [
            it for it in trip["days"][1]["items"]
            if ai_planner.is_nightlife_bar({"name": it["title"], "category": it["item_type"]})
        ]
        self.assertEqual(len(day1_bars), 1, f"Expected exactly 1 bar on Night 1, got {[b['title'] for b in day1_bars]}")
        self.assertEqual(len(day2_bars), 0, f"Expected 0 bars on Departure Day 2, got {[b['title'] for b in day2_bars]}")
        self.assertGreaterEqual(planner.to_min(day1_bars[0]["start_time"]), planner.to_min("22:00"))
        self.assertGreaterEqual(day1_bars[0]["duration_minutes"], 90)
        self.assertIn("tối đa 1 quán bar", trip["days"][0]["notes"])

    def test_13_ai_stage1_daytime_bars_and_double_bars_per_night_corrected(self):
        # Mock an LLM placing 2 cocktail bars on Day 1 during MORNING/CAFE + 1 bar on Departure Day 3.
        # Deterministic guard must separate them to <= 1 bar/night on Nights 1 & 2, strictly >= 22:00.
        bad_nightlife_ai_plan = {
            "trip_summary": "Mock flawed nightlife plan",
            "days": [
                {
                    "day_number": 1,
                    "day_theme": "Ngày 1 bị xếp 2 bar ban ngày",
                    "zone_label": "Trung tâm",
                    "stops": [
                        {"place_id": "DL-CF-100", "slot_role": "MORNING_SIGHT", "suggested_duration_min": 50, "reason_vi": "Bar sáng"},
                        {"place_id": "DL-CF-104", "slot_role": "CAFE", "suggested_duration_min": 60, "reason_vi": "Bar chiều"},
                    ],
                },
                {
                    "day_number": 2,
                    "day_theme": "Ngày 2",
                    "zone_label": "Trung tâm",
                    "stops": [],
                },
                {
                    "day_number": 3,
                    "day_theme": "Ngày 3 về",
                    "zone_label": "Trung tâm",
                    "stops": [
                        {"place_id": "DL-CF-064", "slot_role": "AFTERNOON_SIGHT", "suggested_duration_min": 60, "reason_vi": "Bar ngày về"},
                    ],
                },
            ],
        }

        with patch.object(
            ai_planner,
            "curate_itinerary_with_ai",
            return_value=(bad_nightlife_ai_plan, {"provider": "mock", "model": "mock-llm"}),
        ):
            res = self.client.post(
                "/api/v3/trips/generate",
                headers=self.headers,
                json={
                    "destination_id": "dalat",
                    "start_date": "2027-11-01",
                    "end_date": "2027-11-03",
                    "arrival_time": "10:30",
                    "departure_time": "16:00",
                    "transport_mode": "FLIGHT",
                    "travel_group": "FRIENDS",
                    "pace": "BALANCED",
                    "interests": ["nightlife", "food"],
                    "must_include_place_ids": ["DL-CF-100", "DL-CF-104"],
                },
            )
        self.assertEqual(res.status_code, 201, res.text)
        trip = res.json()["trip"]
        self._assert_clean_timeline(trip)

        total_bars = 0
        for day in trip["days"]:
            bars = [
                it for it in day["items"]
                if ai_planner.is_nightlife_bar({"name": it["title"], "category": it["item_type"]})
            ]
            self.assertLessEqual(len(bars), 1, f"Day {day['day_number']} has >1 bar: {[b['title'] for b in bars]}")
            if day["day_number"] == 3:
                self.assertEqual(len(bars), 0, "Departure day 3 must have 0 nightlife bars")
            for b in bars:
                total_bars += 1
                self.assertGreaterEqual(planner.to_min(b["start_time"]), planner.to_min("22:00"))
                self.assertGreaterEqual(b["duration_minutes"], 90)
        self.assertEqual(total_bars, 2, "Both pinned cocktail bars should sit on Night 1 and Night 2 (1 per night)")

    def test_14_weather_aware_diurnal_sequencing_avoids_rain_for_outdoor_hikes(self):
        # Same exact 3 places: Outdoor Mountain Hike, Indoor Museum, Lunch.
        # Must flip cleanly depending on whether rain hits in the morning vs afternoon!
        stay_coords = (11.9404, 108.4375)
        outdoor_hike = {
            "place_id": "SEQ-HIKE",
            "name": "Leo núi LangBiang · Trekking Rừng Thông",
            "category": "SIGHTSEEING",
            "lat": 11.9600,
            "lng": 108.4420,
            "environment": "OUTDOOR",
            "opening_hours": {"open": "07:00", "close": "17:30"},
            "interests": ["hiking", "nature"],
        }
        indoor_museum = {
            "place_id": "SEQ-MUSEUM",
            "name": "Bảo tàng Lâm Đồng",
            "category": "SIGHTSEEING",
            "lat": 11.9460,
            "lng": 108.4520,
            "environment": "INDOOR",
            "opening_hours": {"open": "07:30", "close": "17:30"},
            "interests": ["culture"],
        }
        lunch_spot = {
            "place_id": "SEQ-LUNCH",
            "name": "Cơm Niêu Hương Việt",
            "category": "FOOD",
            "lat": 11.9440,
            "lng": 108.4430,
            "environment": "INDOOR",
            "opening_hours": {"open": "10:00", "close": "21:00"},
            "meal_roles": ["LUNCH"],
        }
        places = [outdoor_hike, indoor_museum, lunch_spot]

        # Case A: Rainy morning (85%), clear dry afternoon (15%) -> Indoor Museum BEFORE Outdoor Hike
        df_rainy_am = {
            "day_number": 2,
            "day_kind": "FULL",
            "zone_key": "DALAT_CENTER",
            "day_start_m": planner.to_min("08:30"),
            "day_end_m": planner.to_min("21:00"),
            "temp_max_c": 24.0,
            "midday_temp_c": 24.0,
            "rain_prob_pct": 85,
            "morning_rain_prob_pct": 85,
            "midday_rain_prob_pct": 50,
            "afternoon_rain_prob_pct": 15,
            "evening_rain_prob_pct": 15,
            "peak_heat_risk": False,
        }
        ordered_am, _ = planner._order_day_places_contextually(
            places=places,
            day_frame=df_rainy_am,
            stay_coords=stay_coords,
            pinned_ids=set(),
        )
        ids_am = [p["place_id"] for p in ordered_am]
        self.assertLess(
            ids_am.index("SEQ-MUSEUM"),
            ids_am.index("SEQ-HIKE"),
            f"Rainy morning must sequence Indoor Museum before Outdoor Hike, got {ids_am}",
        )

        # Case B: Clear dry morning (15%), rainy afternoon (85%) -> Outdoor Hike BEFORE Indoor Museum
        df_rainy_pm = {
            **df_rainy_am,
            "morning_rain_prob_pct": 15,
            "midday_rain_prob_pct": 40,
            "afternoon_rain_prob_pct": 85,
        }
        ordered_pm, _ = planner._order_day_places_contextually(
            places=places,
            day_frame=df_rainy_pm,
            stay_coords=stay_coords,
            pinned_ids=set(),
        )
        ids_pm = [p["place_id"] for p in ordered_pm]
        self.assertLess(
            ids_pm.index("SEQ-HIKE"),
            ids_pm.index("SEQ-MUSEUM"),
            f"Clear morning + rainy afternoon must sequence Outdoor Hike before Indoor Museum, got {ids_pm}",
        )

    def test_15_distance_anti_zigzag_sequencing_across_adjacent_stops(self):
        # Stay at South (11.90). Three flexible stops along a North corridor:
        #   S_NEAR (11.915), S_MID (11.945), S_FAR (11.985)
        # Holistic sequencer must sweep monotonically without zig-zagging S_FAR -> S_NEAR -> S_MID!
        stay_coords = (11.9000, 108.4400)
        s_far = {
            "place_id": "ZIG-FAR",
            "name": "Vườn Hoa Cẩm Tú Cầu Bắc",
            "category": "SIGHTSEEING",
            "lat": 11.9850,
            "lng": 108.4400,
            "environment": "MIXED",
            "opening_hours": {"open": "07:00", "close": "18:00"},
        }
        s_near = {
            "place_id": "ZIG-NEAR",
            "name": "Cà Phê Đồi Thông Nam",
            "category": "CAFE",
            "lat": 11.9150,
            "lng": 108.4400,
            "environment": "INDOOR",
            "opening_hours": {"open": "07:00", "close": "21:00"},
        }
        s_mid = {
            "place_id": "ZIG-MID",
            "name": "Phòng Tranh Nghệ Thuật Trung Tâm",
            "category": "SIGHTSEEING",
            "lat": 11.9450,
            "lng": 108.4400,
            "environment": "INDOOR",
            "opening_hours": {"open": "07:00", "close": "18:00"},
        }
        df = {
            "day_number": 2,
            "day_kind": "FULL",
            "zone_key": "DALAT_CENTER",
            "day_start_m": planner.to_min("08:30"),
            "day_end_m": planner.to_min("18:00"),
            "temp_max_c": 22.0,
            "midday_temp_c": 22.0,
            "rain_prob_pct": 15,
            "morning_rain_prob_pct": 15,
            "midday_rain_prob_pct": 15,
            "afternoon_rain_prob_pct": 15,
            "evening_rain_prob_pct": 15,
            "peak_heat_risk": False,
        }
        # Deliberately pass in worst zig-zag input order: FAR -> NEAR -> MID
        ordered, _ = planner._order_day_places_contextually(
            places=[s_far, s_near, s_mid],
            day_frame=df,
            stay_coords=stay_coords,
            pinned_ids=set(),
        )
        ids = [p["place_id"] for p in ordered]

        def _loop_km(seq: list[dict]) -> float:
            pts = [stay_coords, *[(p["lat"], p["lng"]) for p in seq], stay_coords]
            return sum(tstore.haversine_km(a[0], a[1], b[0], b[1]) for a, b in zip(pts, pts[1:]))

        zigzag_km = _loop_km([s_far, s_near, s_mid])
        chosen_km = _loop_km(ordered)
        self.assertLess(
            chosen_km,
            zigzag_km - 4.0,
            f"Holistic sequencing failed to eliminate zig-zag ({chosen_km:.1f} km vs {zigzag_km:.1f} km): {ids}",
        )
        # ZIG-MID must sit between ZIG-NEAR and ZIG-FAR (monotonic out-and-back sweep, never jumping over Mid!)
        self.assertEqual(ids[1], "ZIG-MID", f"Expected monotonic sweep with Mid in center, got {ids}")

    def test_16_profile_exertion_interleaving_for_light_family_traveler(self):
        # LIGHT fitness / FAMILY with kids: 2 HIGH-exertion outdoor stops + 1 LOW-exertion cafe breather.
        # Must NEVER stack the 2 HIGH-exertion stops back-to-back!
        stay_coords = (11.9400, 108.4400)
        hike_1 = {
            "place_id": "EX-HIGH-1",
            "name": "Thác Datanla · Trượt Thác",
            "category": "SIGHTSEEING",
            "lat": 11.9420,
            "lng": 108.4420,
            "environment": "OUTDOOR",
            "opening_hours": {"open": "07:00", "close": "17:30"},
            "interests": ["adventure", "hiking"],
        }
        hike_2 = {
            "place_id": "EX-HIGH-2",
            "name": "Thác Pongour · Leo Bậc Đá",
            "category": "SIGHTSEEING",
            "lat": 11.9430,
            "lng": 108.4430,
            "environment": "OUTDOOR",
            "opening_hours": {"open": "07:00", "close": "17:30"},
            "interests": ["trekking", "waterfall"],
        }
        cafe_rest = {
            "place_id": "EX-LOW-CAFE",
            "name": "Tiệm Cà Phê Vườn Thông Yên Tĩnh",
            "category": "CAFE",
            "lat": 11.9440,
            "lng": 108.4440,
            "environment": "INDOOR",
            "opening_hours": {"open": "07:00", "close": "21:00"},
            "interests": ["cafe", "relax"],
        }
        light_profile = ai_planner.analyze_traveler_profile_context(
            profile={"fitness_level": "LIGHT", "daily_rhythm": "BALANCED", "preferred_pace": "RELAXED"},
            travel_group="FAMILY",
            party={"adults": 2, "children": 2},
            pace="RELAXED",
        )
        df = {
            "day_number": 2,
            "day_kind": "FULL",
            "zone_key": "DALAT_CENTER",
            "day_start_m": planner.to_min("08:30"),
            "day_end_m": planner.to_min("18:30"),
            "temp_max_c": 23.0,
            "midday_temp_c": 23.0,
            "rain_prob_pct": 15,
            "morning_rain_prob_pct": 15,
            "midday_rain_prob_pct": 15,
            "afternoon_rain_prob_pct": 15,
            "evening_rain_prob_pct": 15,
            "peak_heat_risk": False,
        }
        ordered, _ = planner._order_day_places_contextually(
            places=[hike_1, hike_2, cafe_rest],
            day_frame=df,
            stay_coords=stay_coords,
            pinned_ids=set(),
            profile_ctx=light_profile,
        )
        exertions = [ai_planner.classify_exertion_level(p) for p in ordered]
        for a, b in zip(exertions, exertions[1:]):
            self.assertFalse(
                a == "HIGH" and b == "HIGH",
                f"LIGHT/FAMILY profile must not stack back-to-back HIGH exertion stops: {exertions} ({[p['place_id'] for p in ordered]})",
            )

    def test_17_optimize_day_route_preserves_holistic_time_weather_and_nightlife(self):
        # Calling optimize_day_route directly on a day with Afternoon Rain (85%) must:
        # - Keep Outdoor Hike before Rainy-Afternoon Indoor Museum
        # - Keep Lunch near midday and Dinner in evening (never pulling Dinner to morning!)
        # - Keep Cocktail Bar strictly last at late evening!
        stay = {"name": "Dalat Hotel", "lat": 11.9400, "lng": 108.4380}
        raw_items = [
            {
                "item_id": "opt-bar",
                "item_type": "CAFE",
                "title": "LOCO Cocktail Bar Dalat",
                "lat": 11.9405,
                "lng": 108.4382,
                "start_time": "22:00",
                "end_time": "23:55",
                "duration_minutes": 115,
                "status": "PLANNED",
                "environment": "INDOOR",
                "opening_hours": {"open": "18:00", "close": "23:59"},
            },
            {
                "item_id": "opt-museum",
                "item_type": "SIGHTSEEING",
                "title": "Bảo tàng Lâm Đồng",
                "lat": 11.9460,
                "lng": 108.4520,
                "start_time": "09:00",
                "end_time": "10:45",
                "duration_minutes": 105,
                "status": "PLANNED",
                "environment": "INDOOR",
                "opening_hours": {"open": "07:30", "close": "17:30"},
            },
            {
                "item_id": "opt-lunch",
                "item_type": "FOOD",
                "title": "Cơm Niêu Hương Việt",
                "lat": 11.9430,
                "lng": 108.4420,
                "start_time": "12:00",
                "end_time": "13:00",
                "duration_minutes": 60,
                "status": "PLANNED",
                "environment": "INDOOR",
                "opening_hours": {"open": "10:00", "close": "21:00"},
            },
            {
                "item_id": "opt-hike",
                "item_type": "SIGHTSEEING",
                "title": "Leo núi LangBiang · Trekking",
                "lat": 11.9580,
                "lng": 108.4440,
                "start_time": "15:00",
                "end_time": "17:00",
                "duration_minutes": 120,
                "status": "PLANNED",
                "environment": "OUTDOOR",
                "opening_hours": {"open": "07:00", "close": "17:30"},
            },
            {
                "item_id": "opt-dinner",
                "item_type": "FOOD",
                "title": "Lẩu Gà Lá É Tao Ngộ",
                "lat": 11.9410,
                "lng": 108.4390,
                "start_time": "18:30",
                "end_time": "19:45",
                "duration_minutes": 75,
                "status": "PLANNED",
                "environment": "INDOOR",
                "opening_hours": {"open": "16:00", "close": "22:00"},
            },
        ]
        rainy_pm_weather = {
            "temp_max_c": 24.0,
            "midday_temp_c": 24.0,
            "rain_prob_pct": 85,
            "morning_rain_prob_pct": 15,
            "midday_rain_prob_pct": 40,
            "afternoon_rain_prob_pct": 85,
            "evening_rain_prob_pct": 30,
        }
        optimized = planner.optimize_day_route(
            raw_items,
            stay=stay,
            transport_mode="CAR",
            day_weather=rainy_pm_weather,
        )
        ids = [it["item_id"] for it in optimized]
        self.assertEqual(ids[-1], "opt-bar", f"Cocktail bar must remain strictly last: {ids}")
        bar_it = next(it for it in optimized if it["item_id"] == "opt-bar")
        self.assertGreaterEqual(
            planner.to_min(bar_it["start_time"]),
            planner.to_min("22:00"),
            f"Optimized route must keep cocktail bar in late evening (>= 22:00), got {bar_it['start_time']}",
        )
        self.assertLess(
            ids.index("opt-hike"),
            ids.index("opt-museum"),
            f"Holistic optimize_day_route must place Outdoor Hike in clear morning before Rainy-Afternoon Museum: {ids}",
        )
        self.assertLess(
            ids.index("opt-lunch"),
            ids.index("opt-dinner"),
            f"Lunch must precede Dinner after route optimization: {ids}",
        )

    def test_18_activity_variation_prevents_back_to_back_cafes_and_monotony(self):
        # Part A: Sequencing must never cluster 2 cafes back-to-back even when passed consecutively
        stay_coords = (11.9400, 108.4380)
        cafe_1 = {
            "place_id": "VAR-CAFE-1",
            "name": "Tiệm Cà Phê Túi Mơ To",
            "category": "CAFE",
            "lat": 11.9410,
            "lng": 108.4390,
            "environment": "INDOOR",
            "opening_hours": {"open": "07:30", "close": "21:00"},
            "interests": ["cafe", "relax"],
        }
        cafe_2 = {
            "place_id": "VAR-CAFE-2",
            "name": "Tiệm Cà Phê Bình Minh Ơi",
            "category": "CAFE",
            "lat": 11.9415,
            "lng": 108.4395,
            "environment": "INDOOR",
            "opening_hours": {"open": "07:30", "close": "21:00"},
            "interests": ["cafe", "chill"],
        }
        hike_spot = {
            "place_id": "VAR-HIKE-1",
            "name": "Thác Datanla · Trượt Thác",
            "category": "SIGHTSEEING",
            "lat": 11.9425,
            "lng": 108.4405,
            "environment": "OUTDOOR",
            "opening_hours": {"open": "07:00", "close": "17:30"},
            "interests": ["nature", "adventure"],
        }
        museum_spot = {
            "place_id": "VAR-CULTURE-1",
            "name": "Bảo tàng Lâm Đồng",
            "category": "SIGHTSEEING",
            "lat": 11.9430,
            "lng": 108.4410,
            "environment": "INDOOR",
            "opening_hours": {"open": "07:30", "close": "17:30"},
            "interests": ["culture", "history"],
        }
        lunch_spot = {
            "place_id": "VAR-LUNCH-1",
            "name": "Cơm Niêu Hương Việt",
            "category": "FOOD",
            "lat": 11.9420,
            "lng": 108.4400,
            "environment": "INDOOR",
            "opening_hours": {"open": "10:00", "close": "21:00"},
            "interests": ["food"],
        }
        df = {
            "day_number": 2,
            "day_kind": "FULL",
            "zone_key": "DALAT_CENTER",
            "day_start_m": planner.to_min("08:30"),
            "day_end_m": planner.to_min("18:30"),
            "temp_max_c": 22.0,
            "midday_temp_c": 22.0,
            "rain_prob_pct": 15,
            "morning_rain_prob_pct": 15,
            "midday_rain_prob_pct": 15,
            "afternoon_rain_prob_pct": 15,
            "evening_rain_prob_pct": 15,
            "peak_heat_risk": False,
        }
        ordered, _ = planner._order_day_places_contextually(
            places=[cafe_1, cafe_2, hike_spot, museum_spot, lunch_spot],
            day_frame=df,
            stay_coords=stay_coords,
            pinned_ids=set(),
        )
        archs = [ai_planner.classify_activity_archetype(p) for p in ordered]
        for a, b in zip(archs, archs[1:]):
            self.assertFalse(
                a == "CAFE_RELAX" and b == "CAFE_RELAX",
                f"Scheduler must never cluster cafes back-to-back: {archs} ({[p['place_id'] for p in ordered]})",
            )

        # Part B: Full 3-day coffee-lover trip still maintains daily variety & zero back-to-back cafes
        res = self.client.post(
            "/api/v3/trips/generate",
            headers=self.headers,
            json={
                "destination_id": "dalat",
                "start_date": "2027-06-10",
                "end_date": "2027-06-12",
                "transport_mode": "LOCAL_ONLY",
                "travel_group": "SOLO",
                "pace": "BALANCED",
                "interests": ["cafe", "coffee", "sightseeing", "food", "nature"],
            },
        )
        self.assertEqual(res.status_code, 201, res.text)
        trip = res.json()["trip"]
        self._assert_clean_timeline(trip)
        for day in trip["days"]:
            stops = [it for it in day["items"] if it["item_type"] not in ("STAY", "TRANSPORT", "NOTE")]
            non_bar_cafes = [
                it for it in stops
                if it["item_type"] == "CAFE" and not ai_planner.is_nightlife_bar({"name": it["title"], "category": "CAFE"})
            ]
            self.assertLessEqual(
                len(non_bar_cafes),
                2,
                f"Day {day['day_number']} should never cram 3+ cafes in one day: {[c['title'] for c in non_bar_cafes]}",
            )
            for a, b in zip(stops, stops[1:]):
                a_cafe = a["item_type"] == "CAFE" and not ai_planner.is_nightlife_bar({"name": a["title"], "category": "CAFE"})
                b_cafe = b["item_type"] == "CAFE" and not ai_planner.is_nightlife_bar({"name": b["title"], "category": "CAFE"})
                self.assertFalse(
                    a_cafe and b_cafe,
                    f"Day {day['day_number']} must not schedule back-to-back cafes: {a['title']} -> {b['title']}",
                )

    def test_19_biological_energy_alternation_and_early_afternoon_dip(self):
        # Even on a cool 22°C day for a normal MODERATE/BALANCED traveler:
        # 1) Never stack two HIGH-exertion physical activities back-to-back
        # 2) Schedule relaxing recovery stop (spa/cafe) during the natural early-afternoon dip (13:00–15:15)
        # 3) Do NOT schedule a strenuous hike right after lunch during the early-afternoon dip!
        stay_coords = (11.9400, 108.4380)
        hike_1 = {
            "place_id": "BIO-HIKE-1",
            "name": "Leo núi LangBiang · Trekking Đỉnh",
            "category": "SIGHTSEEING",
            "lat": 11.9430,
            "lng": 108.4400,
            "environment": "OUTDOOR",
            "opening_hours": {"open": "07:00", "close": "18:00"},
            "visit_duration_minutes": 110,
            "interests": ["hiking", "adventure"],
        }
        hike_2 = {
            "place_id": "BIO-HIKE-2",
            "name": "Thác Datanla · Trượt Thác Mạo Hiểm",
            "category": "SIGHTSEEING",
            "lat": 11.9435,
            "lng": 108.4405,
            "environment": "OUTDOOR",
            "opening_hours": {"open": "07:00", "close": "18:00"},
            "visit_duration_minutes": 95,
            "interests": ["trekking", "waterfall"],
        }
        lunch = {
            "place_id": "BIO-LUNCH",
            "name": "Cơm Niêu Hương Việt",
            "category": "FOOD",
            "lat": 11.9420,
            "lng": 108.4395,
            "environment": "INDOOR",
            "opening_hours": {"open": "10:00", "close": "21:00"},
            "visit_duration_minutes": 60,
            "interests": ["food"],
        }
        relax_spa = {
            "place_id": "BIO-RELAX",
            "name": "Tiệm Trà & Spa Thư Giãn Đồi Thông",
            "category": "CAFE",
            "lat": 11.9425,
            "lng": 108.4398,
            "environment": "INDOOR",
            "opening_hours": {"open": "08:00", "close": "21:00"},
            "visit_duration_minutes": 70,
            "interests": ["relax", "cafe"],
        }
        df = {
            "day_number": 2,
            "day_kind": "FULL",
            "zone_key": "DALAT_CENTER",
            "day_start_m": planner.to_min("08:30"),
            "day_end_m": planner.to_min("19:00"),
            "temp_max_c": 22.0,
            "midday_temp_c": 22.0,
            "rain_prob_pct": 10,
            "morning_rain_prob_pct": 10,
            "midday_rain_prob_pct": 10,
            "afternoon_rain_prob_pct": 10,
            "evening_rain_prob_pct": 10,
            "peak_heat_risk": False,
        }
        balanced_prof = ai_planner.analyze_traveler_profile_context(
            profile={"fitness_level": "MODERATE", "daily_rhythm": "BALANCED", "preferred_pace": "BALANCED"},
            travel_group="SOLO",
            party={"adults": 1, "children": 0},
            pace="BALANCED",
        )
        ordered, roles = planner._order_day_places_contextually(
            places=[hike_1, hike_2, relax_spa, lunch],
            day_frame=df,
            stay_coords=stay_coords,
            pinned_ids={"BIO-HIKE-1", "BIO-HIKE-2", "BIO-LUNCH", "BIO-RELAX"},
            profile_ctx=balanced_prof,
        )
        exertions = [ai_planner.classify_exertion_level(p) for p in ordered]
        for a, b in zip(exertions, exertions[1:]):
            self.assertFalse(
                a == "HIGH" and b == "HIGH",
                f"Biological pacing must never stack HIGH-exertion stops back-to-back: {exertions} ({[p['place_id'] for p in ordered]})",
            )
        scheduled = planner._build_slot_schedule(
            ordered_places=ordered,
            anchor_lat=stay_coords[0],
            anchor_lng=stay_coords[1],
            day_start_m=df["day_start_m"],
            day_end_m=df["day_end_m"],
            transport_mode="CAR",
            pinned_milestones=[],
            slot_roles=roles,
            pinned_ids={"BIO-HIKE-1", "BIO-HIKE-2", "BIO-LUNCH", "BIO-RELAX"},
            min_rest_buffer_min=10,
        )
        by_id = {it["place_id"]: it for it in scheduled}
        self.assertEqual(set(by_id.keys()), {"BIO-HIKE-1", "BIO-HIKE-2", "BIO-LUNCH", "BIO-RELAX"})
        lunch_start = planner.to_min(by_id["BIO-LUNCH"]["start_time"])
        relax_start = planner.to_min(by_id["BIO-RELAX"]["start_time"])
        self.assertGreaterEqual(lunch_start, planner.to_min("11:30"), f"Lunch must start >= 11:30, got {by_id['BIO-LUNCH']['start_time']}")
        self.assertLessEqual(lunch_start, planner.to_min("13:30"), f"Lunch must start <= 13:30, got {by_id['BIO-LUNCH']['start_time']}")
        self.assertGreaterEqual(
            relax_start,
            planner.to_min("12:30"),
            f"Relaxing spa/cafe should cover early-afternoon biological dip (12:30–14:45), got {by_id['BIO-RELAX']['start_time']}",
        )
        self.assertLessEqual(
            relax_start,
            planner.to_min("14:45"),
            f"Relaxing spa/cafe should cover early-afternoon biological dip (12:30–14:45), got {by_id['BIO-RELAX']['start_time']}",
        )

    def test_20_standard_biological_meal_times_across_generated_and_optimized_trips(self):
        # Meals must align to biological windows (Breakfast 07:00-09:45, Lunch 11:15-13:45 / >=11:30 full day, Dinner 18:00-20:30)
        # both on initial generation AND after running route optimization.
        res = self.client.post(
            "/api/v3/trips/generate",
            headers=self.headers,
            json={
                "destination_id": "dalat",
                "start_date": "2027-05-15",
                "end_date": "2027-05-17",
                "arrival_time": "09:00",
                "departure_time": "17:00",
                "transport_mode": "CAR",
                "travel_group": "COUPLE",
                "pace": "BALANCED",
                "interests": ["food", "nature", "culture", "cafe"],
            },
        )
        self.assertEqual(res.status_code, 201, res.text)
        trip = res.json()["trip"]
        self._assert_clean_timeline(trip)

        # Also optimize Day 2 route via API to ensure reflow preserves biological meal times
        opt_res = self.client.post(
            f"/api/v3/trips/{trip['trip_id']}/days/2/optimize-route",
            headers=self.headers,
        )
        self.assertEqual(opt_res.status_code, 200, opt_res.text)
        trip_after = opt_res.json()["trip"]
        self._assert_clean_timeline(trip_after)

        for day in trip_after["days"]:
            meal_times: list[tuple[int, int, str]] = []
            for it in day["items"]:
                if it["item_type"] != "FOOD":
                    continue
                if ai_planner.is_dessert_or_snack({"name": it["title"], "category": "FOOD"}):
                    continue
                sm = planner.to_min(it["start_time"])
                em = planner.to_min(it["end_time"])
                in_breakfast = planner.to_min("06:45") <= sm <= planner.to_min("09:45")
                in_lunch = planner.to_min("11:15") <= sm <= planner.to_min("13:45")
                in_dinner = planner.to_min("17:45") <= sm <= planner.to_min("20:30")
                self.assertTrue(
                    in_breakfast or in_lunch or in_dinner,
                    f"Day {day['day_number']} main meal «{it['title']}» scheduled at non-biological hour {it['start_time']}",
                )
                if day["day_number"] == 2 and in_lunch:
                    self.assertGreaterEqual(
                        sm,
                        planner.to_min("11:30"),
                        f"Full-day lunch «{it['title']}» should start >= 11:30, got {it['start_time']}",
                    )
                meal_times.append((sm, em, it["title"]))
            for (s1, e1, t1), (s2, e2, t2) in zip(meal_times, meal_times[1:]):
                self.assertGreaterEqual(
                    s2 - e1,
                    165,
                    f"Day {day['day_number']} savory meals «{t1}» and «{t2}» spaced too closely ({s2 - e1} min)",
                )

    def test_21_ai_stage1_monotonous_cafes_and_bad_pacing_corrected(self):
        # Even if Stage-1 LLM outputs 3 unpinned cafes back-to-back on Day 2,
        # deterministic post-LLM guardrails must de-monotonize the day and eliminate back-to-back cafes.
        dalat_places = tstore.query_places(user_id=self.user_id, destination_id="dalat", limit=250)
        cafes = [p for p in dalat_places if p["category"] == "CAFE" and not ai_planner.is_nightlife_bar(p)]
        lunches = [p for p in dalat_places if p["category"] == "FOOD" and planner._is_savory_lunch(p)]
        dinners = [p for p in dalat_places if p["category"] == "FOOD" and planner._is_evening_dinner(p) and p["place_id"] != lunches[0]["place_id"]]
        self.assertGreaterEqual(len(cafes), 3)

        def _monotonous_llm(**kwargs):
            shortlist = kwargs["shortlist"]
            by_id = {p["place_id"]: p for p in shortlist}
            # Pick 3 cafes from shortlist if present (fallback to any cafe in shortlist)
            sl_cafes = [p for p in shortlist if p["category"] == "CAFE" and not ai_planner.is_nightlife_bar(p)][:3]
            sl_lunch = next((p for p in shortlist if p["category"] == "FOOD" and planner._is_savory_lunch(p)), lunches[0])
            sl_dinner = next(
                (p for p in shortlist if p["category"] == "FOOD" and planner._is_evening_dinner(p) and p["place_id"] != sl_lunch["place_id"]),
                dinners[0],
            )
            fake_plan = {
                "trip_summary": "Lịch trình test chống nhàm chán",
                "days": [
                    {
                        "day_number": 1,
                        "day_theme": "Ngày 1: Ba quán cà phê liên tiếp (bad LLM)",
                        "zone_label": "Trung tâm",
                        "stops": [
                            {"place_id": sl_cafes[0]["place_id"], "slot_role": "MORNING_SIGHT", "suggested_duration_min": 60, "reason_vi": "Cafe 1"},
                            {"place_id": sl_cafes[1]["place_id"], "slot_role": "CAFE", "suggested_duration_min": 60, "reason_vi": "Cafe 2"},
                            {"place_id": sl_cafes[2]["place_id"], "slot_role": "AFTERNOON_SIGHT", "suggested_duration_min": 60, "reason_vi": "Cafe 3"},
                            {"place_id": sl_lunch["place_id"], "slot_role": "LUNCH", "suggested_duration_min": 60, "reason_vi": "Ăn trưa"},
                            {"place_id": sl_dinner["place_id"], "slot_role": "DINNER", "suggested_duration_min": 75, "reason_vi": "Ăn tối"},
                        ],
                    }
                ],
            }
            return fake_plan, {"engine": "openai", "model": "mock-monotony", "used_ai": True, "fallback_reason": None}

        with patch.object(ai_planner, "curate_itinerary_with_ai", side_effect=_monotonous_llm):
            res = self.client.post(
                "/api/v3/trips/generate",
                headers=self.headers,
                json={
                    "destination_id": "dalat",
                    "start_date": "2027-08-01",
                    "end_date": "2027-08-01",
                    "arrival_time": "08:30",
                    "departure_time": "21:30",
                    "transport_mode": "LOCAL_ONLY",
                    "travel_group": "SOLO",
                    "pace": "BALANCED",
                },
            )
        self.assertEqual(res.status_code, 201, res.text)
        trip = res.json()["trip"]
        self._assert_clean_timeline(trip)
        stops = _non_milestone_items(trip)
        day_cafes = [
            it for it in stops
            if it["item_type"] == "CAFE" and not ai_planner.is_nightlife_bar({"name": it["title"], "category": "CAFE"})
        ]
        self.assertLessEqual(
            len(day_cafes),
            1,
            f"Stage-1 AI guardrail must trim monotonous 3 unpinned cafes down to <= 1: {[c['title'] for c in day_cafes]}",
        )
        sights = [it for it in stops if it["item_type"] in ("SIGHTSEEING", "ACTIVITY")]
        self.assertGreaterEqual(
            len(sights),
            1,
            f"Trimmed redundant cafes should be replaced with contrasting sightseeing/experiences: {[s['title'] for s in stops]}",
        )

    def test_22_duplicate_lunch_from_llm_is_deduplicated_and_meal_cadence_stays_realistic(self):
        """Option A + B regression test: Even if Stage-1 LLM outputs TWO rice restaurants both
        tagged LUNCH on the same day, deterministic guardrails MUST eliminate duplicate lunches,
        keep <= 1 main meal per meal slot, and preserve natural cuisine diversity & meal spacing.
        """
        def _duplicate_lunch_llm(*, shortlist, day_specs, **kwargs):
            rice_lunches = [
                p for p in shortlist
                if ai_planner.is_main_meal_food(p)
                and "LUNCH" in ai_planner.infer_meal_roles(p)
                and ai_planner.classify_cuisine_family(p) == "RICE"
            ]
            if len(rice_lunches) < 2:
                rice_lunches = [
                    p for p in shortlist
                    if ai_planner.is_main_meal_food(p) and "LUNCH" in ai_planner.infer_meal_roles(p)
                ]
            dinners = [
                p for p in shortlist
                if ai_planner.is_main_meal_food(p)
                and "DINNER" in ai_planner.infer_meal_roles(p)
                and p["place_id"] not in {rice_lunches[0]["place_id"], rice_lunches[1]["place_id"]}
            ]
            sights = [
                p for p in shortlist
                if p["category"] == "SIGHTSEEING"
                and not ai_planner.is_night_spot(p)
                and not ai_planner.is_sunrise_spot(p)
            ]
            fake_plan = {
                "trip_summary": "Duplicate lunch regression case.",
                "days": [
                    {
                        "day_number": 1,
                        "day_theme": "Test chống trùng bữa trưa",
                        "zone_label": "Trung tâm Đà Lạt",
                        "stops": [
                            {"place_id": sights[0]["place_id"], "slot_role": "MORNING_SIGHT", "suggested_duration_min": 65, "reason_vi": "Tham quan sáng"},
                            {"place_id": rice_lunches[0]["place_id"], "slot_role": "LUNCH", "suggested_duration_min": 50, "reason_vi": "Ăn cơm trưa 1"},
                            {"place_id": rice_lunches[1]["place_id"], "slot_role": "LUNCH", "suggested_duration_min": 50, "reason_vi": "Ăn cơm trưa 2 (trùng)"},
                            {"place_id": sights[1]["place_id"], "slot_role": "AFTERNOON_SIGHT", "suggested_duration_min": 65, "reason_vi": "Tham quan chiều"},
                            {"place_id": dinners[0]["place_id"], "slot_role": "DINNER", "suggested_duration_min": 70, "reason_vi": "Ăn tối"},
                        ],
                    }
                ],
            }
            return fake_plan, {"engine": "openai", "model": "mock-dup-lunch", "used_ai": True, "fallback_reason": None}

        with patch.object(ai_planner, "curate_itinerary_with_ai", side_effect=_duplicate_lunch_llm):
            res = self.client.post(
                "/api/v3/trips/generate",
                headers=self.headers,
                json={
                    "destination_id": "dalat",
                    "start_date": "2027-08-05",
                    "end_date": "2027-08-05",
                    "arrival_time": "08:30",
                    "departure_time": "21:30",
                    "transport_mode": "LOCAL_ONLY",
                    "travel_group": "SOLO",
                    "pace": "BALANCED",
                },
            )
        self.assertEqual(res.status_code, 201, res.text)
        trip = res.json()["trip"]
        self._assert_clean_timeline(trip)

        cat_map = tstore.catalog_by_id(self.user_id, include_en_route=True)
        day1_items = trip["days"][0]["items"]
        lunch_items = [
            it for it in day1_items
            if it["item_type"] == "FOOD"
            and planner.to_min("10:00") <= planner.to_min(it["start_time"]) < planner.to_min("14:30")
            and not ai_planner.is_dessert_or_snack(cat_map.get(str(it.get("place_id") or ""), {"name": it["title"], "category": "FOOD"}))
        ]
        self.assertLessEqual(
            len(lunch_items),
            1,
            f"Day 1 must NEVER schedule 2 lunches in the same lunch window: {[(i['title'], i['start_time']) for i in lunch_items]}",
        )
        import scheduling_state_machine as sm
        audit = sm.audit_scheduled_day(day1_items, cat_map, day_start_m=planner.to_min("08:30"))
        self.assertEqual(audit["duplicate_meal_slots"], 0, f"Unexpected duplicate meal slots: {audit}")
        if audit["min_main_meal_gap_mins"] is not None:
            self.assertGreaterEqual(audit["min_main_meal_gap_mins"], 120)

    def test_23_preflight_pin_warnings_for_too_many_snacks_and_smart_spreading(self):
        """Option C regression test: Pre-selecting 4 snack spots for a 2-day trip emits a soft
        TOO_MANY_SNACKS warning in /trips/estimate-budget, still allows trip creation, and spreads
        pinned snacks cleanly across the 2 days (with post-generation PINNED_SNACK_HEAVY warning
        if a day still holds >= 2 pinned snacks).
        """
        all_dalat = tstore.load_curated_places("dalat", include_en_route=False)
        snack_places = [
            p for p in all_dalat
            if ai_planner.is_dessert_or_snack(p)
            and p.get("category") == "FOOD"
            and not ai_planner.is_night_spot(p)
        ][:4]
        self.assertEqual(len(snack_places), 4, "Need at least 4 curated snack places in Dalat catalog")
        snack_ids = [p["place_id"] for p in snack_places]

        # 1. Pre-flight budget estimate must return TOO_MANY_SNACKS soft warning
        est_res = self.client.post(
            "/api/v3/trips/estimate-budget",
            headers=self.headers,
            json={
                "destination_id": "dalat",
                "start_date": "2027-08-10",
                "end_date": "2027-08-11",
                "transport_mode": "LOCAL_ONLY",
                "travel_group": "SOLO",
                "pace": "BALANCED",
                "interests": ["nature", "food"],
                "must_include_place_ids": snack_ids,
                "must_include_places": snack_places,
            },
        )
        self.assertEqual(est_res.status_code, 200, est_res.text)
        est = est_res.json()["estimate"]
        pin_warnings = est.get("pin_warnings") or []
        snack_warn = next((w for w in pin_warnings if w.get("code") == "TOO_MANY_SNACKS"), None)
        self.assertIsNotNone(snack_warn, f"Expected TOO_MANY_SNACKS warning, got {pin_warnings}")
        assert snack_warn is not None
        self.assertEqual(snack_warn["count"], 4)
        self.assertEqual(snack_warn["recommended_max"], 2)

        # 2. User can still proceed to generate (soft warning, non-blocking); snacks spread across both days
        gen_res = self.client.post(
            "/api/v3/trips/generate",
            headers=self.headers,
            json={
                "destination_id": "dalat",
                "start_date": "2027-08-10",
                "end_date": "2027-08-11",
                "arrival_time": "08:30",
                "departure_time": "21:30",
                "transport_mode": "LOCAL_ONLY",
                "travel_group": "SOLO",
                "pace": "BALANCED",
                "interests": ["nature", "food"],
                "must_include_place_ids": snack_ids,
                "must_include_places": snack_places,
            },
        )
        self.assertEqual(gen_res.status_code, 201, gen_res.text)
        trip = gen_res.json()["trip"]
        self._assert_clean_timeline(trip)

        snack_days_used = {
            d["day_number"]
            for d in trip["days"]
            for it in d["items"]
            if it.get("place_id") in set(snack_ids)
        }
        self.assertGreaterEqual(
            len(snack_days_used),
            2,
            f"4 pinned snacks over 2 days should be spread across both days, got days={snack_days_used}",
        )
        # If any day holds >= 2 snacks, enrich_trip attaches PINNED_SNACK_HEAVY warning
        max_snacks_on_one_day = max(
            sum(1 for it in d["items"] if it.get("place_id") in set(snack_ids))
            for d in trip["days"]
        )
        if max_snacks_on_one_day >= 2:
            warn_codes = {w["code"] for w in (trip.get("warnings") or [])}
            self.assertIn("PINNED_SNACK_HEAVY", warn_codes)

    def test_24_corridor_road_trip_enforces_single_lunch_and_no_destination_duplicate(self):
        """Regression test: QL20 road-trip corridors (TP.HCM / Biên Hòa -> Đà Lạt) must never
        pick 2 dining restaurants back-to-back on the highway OR schedule a 2nd lunch upon arrival.
        """
        for origin_name, lat, lng in (
            ("TP. Hồ Chí Minh", 10.7815, 106.6665),
            ("Biên Hòa · Đồng Nai", 10.9574, 106.8427),
        ):
            res = self.client.post(
                "/api/v3/trips/generate",
                headers=self.headers,
                json={
                    "destination_id": "dalat",
                    "start_date": "2027-08-20",
                    "end_date": "2027-08-22",
                    "arrival_time": "14:00",
                    "departure_time": "13:00",
                    "transport_mode": "MOTORBIKE",
                    "travel_group": "SOLO",
                    "pace": "BALANCED",
                    "interests": ["nature", "food", "cafe"],
                    "origin": {"name": origin_name, "lat": lat, "lng": lng},
                    "include_road_trip_leg": True,
                    "origin_departure_time": "06:00",
                    "prefer_ev_charging": False,
                },
            )
            self.assertEqual(res.status_code, 201, res.text)
            trip = res.json()["trip"]
            self._assert_clean_timeline(trip)

            cat_map = tstore.catalog_by_id(self.user_id, include_en_route=True)
            day1_items = trip["days"][0]["items"]
            day1_corridor_meals = [
                it for it in day1_items
                if "dọc tuyến" in (it.get("notes") or "").lower()
                and (
                    it["item_type"] == "FOOD"
                    or planner._is_corridor_dining_place(cat_map.get(str(it.get("place_id") or ""), {"name": it["title"], "category": it["item_type"]}))
                )
            ]
            self.assertLessEqual(
                len(day1_corridor_meals),
                1,
                f"{origin_name} corridor must have <= 1 dining stop, got {[x['title'] for x in day1_corridor_meals]}",
            )
            day1_lunch_window_meals = [
                it for it in day1_items
                if (
                    it["item_type"] == "FOOD"
                    or planner._is_corridor_dining_place(cat_map.get(str(it.get("place_id") or ""), {"name": it["title"], "category": it["item_type"]}))
                )
                and planner.to_min("10:00") <= planner.to_min(it["start_time"]) <= planner.to_min("14:30")
                and not ai_planner.is_dessert_or_snack(cat_map.get(str(it.get("place_id") or ""), {"name": it["title"], "category": it["item_type"]}))
            ]
            self.assertLessEqual(
                len(day1_lunch_window_meals),
                1,
                f"{origin_name} Day 1 must have <= 1 total lunch across corridor + Da Lat: {[(x['title'], x['start_time']) for x in day1_lunch_window_meals]}",
            )

    def test_25_smart_gap_insertion_adds_morning_breakfast_and_preview_explains_tradeoffs(self):
        """Regression test: When Day 2 starts at 08:45 (leaving 06:00-08:45 free), adding a morning
        breakfast place (Bánh căn Út Cưng, open 06:00-13:00) without start_time must auto-insert into
        the morning gap instead of failing after 15:45; and /items/preview must explain feasibility,
        tradeoffs, and 1-tap alternative start time when a closed evening slot is requested.
        """
        # Create a 2-day manual trip with Day 2 starting at 08:45 and ending at 15:45
        create_res = self.client.post(
            "/api/v3/trips",
            headers=self.headers,
            json={
                "destination_id": "dalat",
                "title": "Test Smart Gap & Preview",
                "start_date": "2027-08-25",
                "end_date": "2027-08-26",
                "transport_mode": "LOCAL_ONLY",
                "travel_group": "SOLO",
            },
        )
        self.assertEqual(create_res.status_code, 201, create_res.text)
        trip_id = create_res.json()["trip"]["trip_id"]

        # Seed Day 2 with 08:45 morning cafe + 14:30 afternoon sight (leaving 06:00-08:45 open!)
        all_dalat = tstore.load_curated_places("dalat", include_en_route=False)
        cafe = next(p for p in all_dalat if p["category"] == "CAFE" and planner.open_close_minutes(p)[0] <= planner.to_min("08:30"))
        sight = next(p for p in all_dalat if p["category"] == "SIGHTSEEING" and planner.open_close_minutes(p)[1] >= planner.to_min("16:30"))
        self.assertEqual(
            self.client.post(
                f"/api/v3/trips/{trip_id}/days/2/items",
                headers=self.headers,
                json={"place_id": cafe["place_id"], "start_time": "08:45", "duration_minutes": 45},
            ).status_code,
            201,
        )
        self.assertEqual(
            self.client.post(
                f"/api/v3/trips/{trip_id}/days/2/items",
                headers=self.headers,
                json={"place_id": sight["place_id"], "start_time": "14:45", "duration_minutes": 60},
            ).status_code,
            201,
        )

        # 1. Preview Bánh căn Út Cưng (DL-FD-140, open 06:00-13:00) with auto time -> FEASIBLE in early morning gap!
        prev_auto = self.client.post(
            f"/api/v3/trips/{trip_id}/days/2/items/preview",
            headers=self.headers,
            json={"place_id": "DL-FD-140"},
        )
        self.assertEqual(prev_auto.status_code, 200, prev_auto.text)
        p_auto = prev_auto.json()["preview"]
        self.assertTrue(p_auto["can_add"], p_auto)
        self.assertEqual(p_auto["status"], "FEASIBLE", p_auto)
        self.assertLess(planner.to_min(p_auto["suggested_start_time"]), planner.to_min("08:15"))
        self.assertEqual(p_auto["shifted_items"], [])
        self.assertIn("Bánh căn Út Cưng", p_auto["ai_explanation"])

        # 2. Preview at closed time 16:00 -> NOT_FEASIBLE with 1-tap alternative morning start time!
        prev_closed = self.client.post(
            f"/api/v3/trips/{trip_id}/days/2/items/preview",
            headers=self.headers,
            json={"place_id": "DL-FD-140", "start_time": "16:00"},
        )
        self.assertEqual(prev_closed.status_code, 200, prev_closed.text)
        p_closed = prev_closed.json()["preview"]
        self.assertFalse(p_closed["can_add"])
        self.assertEqual(p_closed["status"], "NOT_FEASIBLE")
        self.assertIsNotNone(p_closed["alternative_start_time"])
        self.assertLess(planner.to_min(p_closed["alternative_start_time"]), planner.to_min("08:15"))

        # 3. Actually adding Bánh căn Út Cưng WITHOUT start_time must succeed (201) into early morning!
        add_res = self.client.post(
            f"/api/v3/trips/{trip_id}/days/2/items",
            headers=self.headers,
            json={"place_id": "DL-FD-140"},
        )
        self.assertEqual(add_res.status_code, 201, add_res.text)
        day2_items = add_res.json()["trip"]["days"][1]["items"]
        ut_cung = next((it for it in day2_items if it.get("place_id") == "DL-FD-140"), None)
        self.assertIsNotNone(ut_cung)
        assert ut_cung is not None
        self.assertLess(planner.to_min(ut_cung["start_time"]), planner.to_min("08:15"))


if __name__ == "__main__":
    unittest.main()
