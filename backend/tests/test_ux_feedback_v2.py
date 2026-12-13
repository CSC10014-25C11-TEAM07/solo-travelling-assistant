"""Regression tests for BA UX/Logic upgrades (Schedule Engine + Sightseeing/Experience filter)."""

from __future__ import annotations

import os
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import auth
import external_services as ext
import planner_engine as planner
import travel_store as tstore
from main import create_app


HCMC_ORIGIN = {"name": "TP. Hồ Chí Minh", "lat": 10.7769, "lng": 106.7009}
DALAT_DEST = {
    "destination_id": "dalat",
    "name": "Đà Lạt",
    "lat": 11.9404,
    "lng": 108.4583,
    "center_lat": 11.9404,
    "center_lng": 108.4583,
}


class UxFeedbackV2Tests(unittest.TestCase):
    def setUp(self):
        self.tmpdir = tempfile.TemporaryDirectory()
        self.db_patch = patch.object(auth, "DB_PATH", Path(self.tmpdir.name) / "ux_v2.sqlite3")
        self.db_patch.start()
        self.env_patch = patch.dict(os.environ, {"GEMINI_API_KEY": "", "GOOGLE_API_KEY": ""}, clear=False)
        self.env_patch.start()
        self.weather_patch = patch.object(
            ext,
            "fetch_destination_weather",
            return_value={
                "source": "TEST_MOCK",
                "city": "Đà Lạt",
                "temp_c": 21.0,
                "temp_max_c": 24.0,
                "temp_min_c": 15.0,
                "rain_prob_pct": 20,
                "daily": [],
            },
        )
        self.weather_patch.start()
        self.app = create_app()
        self.client = TestClient(self.app)
        self.client.__enter__()
        reg = self.client.post("/api/v1/auth/guest-login")
        self.assertEqual(reg.status_code, 200, reg.text)
        self.headers = {"Authorization": "Bearer " + reg.json()["access_token"]}

    def tearDown(self):
        self.client.__exit__(None, None, None)
        self.weather_patch.stop()
        self.env_patch.stop()
        self.db_patch.stop()
        self.tmpdir.cleanup()

    def test_schedule_engine_all_transport_modes_input_to_output(self):
        # 1. MOTORBIKE with road-trip stops HCMC -> Da Lat departing 06:00
        moto = planner.estimate_trip_schedule_window(
            destination=DALAT_DEST,
            days_count=3,
            transport_mode="MOTORBIKE",
            origin=HCMC_ORIGIN,
            origin_departure_time="06:00",
            return_departure_time="13:00",
            include_road_trip_leg=True,
            stay_hours={"check_in": "14:00", "check_out": "12:00"},
        )
        self.assertGreaterEqual(moto["road_distance_km"], 280.0)
        self.assertEqual(moto["outbound_stops_count"], 3)
        # Cannot arrive at 10:00 when departing 06:00 for ~305km on motorbike!
        self.assertGreaterEqual(planner.to_min(moto["estimated_arrival_time"]), planner.to_min("13:30"))
        self.assertGreater(planner.to_min(moto["estimated_return_home_time"]), planner.to_min("19:00"))
        self.assertIn("TP. Hồ Chí Minh", moto["outbound_breakdown"])
        self.assertIn("Đà Lạt", moto["return_breakdown"])

        # 2. FLIGHT HCMC -> Da Lat departing 08:00, return flight 15:00
        flight = planner.estimate_trip_schedule_window(
            destination=DALAT_DEST,
            days_count=3,
            transport_mode="FLIGHT",
            origin=HCMC_ORIGIN,
            origin_departure_time="08:00",
            return_departure_time="15:00",
            stay_hours={"check_in": "14:00", "check_out": "12:00"},
        )
        self.assertEqual(flight["estimated_arrival_time"], "09:35")
        self.assertEqual(flight["planner_departure_time"], "13:15")
        self.assertIn("14:00", flight["stay_hint"])

        # 3. Overnight sleeper BUS departing 22:00 arrives early next morning cleanly
        bus = planner.estimate_trip_schedule_window(
            destination=DALAT_DEST,
            days_count=3,
            transport_mode="BUS",
            origin=HCMC_ORIGIN,
            origin_departure_time="22:00",
            return_departure_time="13:30",
            stay_hours={"check_in": "14:00", "check_out": "12:00"},
        )
        self.assertEqual(bus["estimated_arrival_day_offset"], 1)
        self.assertLess(planner.to_min(bus["estimated_arrival_time"]), planner.to_min("08:00"))
        self.assertEqual(bus["warnings"], [])

        # 4. CAR & TRAIN produce realistic durations
        car = planner.estimate_trip_schedule_window(
            destination=DALAT_DEST,
            days_count=2,
            transport_mode="CAR",
            origin=HCMC_ORIGIN,
            origin_departure_time="07:00",
            return_departure_time="14:00",
            include_road_trip_leg=False,
        )
        self.assertGreater(car["outbound_travel_minutes"], 300)

        train = planner.estimate_trip_schedule_window(
            destination=DALAT_DEST,
            days_count=2,
            transport_mode="TRAIN",
            origin=HCMC_ORIGIN,
            origin_departure_time="07:00",
            return_departure_time="14:00",
        )
        self.assertGreater(train["outbound_travel_minutes"], 300)

        # 5. LOCAL_ONLY maps start/end times directly with zero travel leg
        local = planner.estimate_trip_schedule_window(
            destination=DALAT_DEST,
            days_count=2,
            transport_mode="LOCAL_ONLY",
            origin_departure_time="08:30",
            return_departure_time="18:30",
        )
        self.assertEqual(local["outbound_travel_minutes"], 0)
        self.assertEqual(local["estimated_arrival_time"], "08:30")
        self.assertEqual(local["planner_departure_time"], "18:30")

    def test_estimate_budget_api_includes_schedule_and_generate_handles_late_arrival_early_depart(self):
        est_res = self.client.post(
            "/api/v3/trips/estimate-budget",
            headers=self.headers,
            json={
                "destination_id": "dalat",
                "start_date": "2026-12-20",
                "end_date": "2026-12-22",
                "transport_mode": "CAR",
                "travel_group": "COUPLE",
                "pace": "BALANCED",
                "origin": HCMC_ORIGIN,
                "origin_departure_time": "08:30",
                "return_departure_time": "10:30",
                "include_road_trip_leg": True,
                "stay_hours": {"check_in": "14:00", "check_out": "12:00"},
            },
        )
        self.assertEqual(est_res.status_code, 200, est_res.text)
        sched = est_res.json()["estimate"]["estimated_schedule"]
        # Departing 08:30 arrives after 14:00 -> effective_check_in shifts cleanly after arrival
        self.assertGreater(planner.to_min(sched["estimated_arrival_time"]), planner.to_min("14:00"))
        self.assertGreaterEqual(
            planner.to_min(sched["effective_check_in"]),
            planner.to_min(sched["estimated_arrival_time"]),
        )
        # Leaving at 10:30 before standard 12:00 checkout -> effective_check_out shifts earlier cleanly
        self.assertLess(planner.to_min(sched["effective_check_out"]), planner.to_min("10:30"))

        # Generating trip with default hotel check-in 14:00 / check-out 12:00 MUST NOT crash with 409!
        gen_res = self.client.post(
            "/api/v3/trips/generate",
            headers=self.headers,
            json={
                "destination_id": "dalat",
                "start_date": "2026-12-20",
                "end_date": "2026-12-22",
                "arrival_time": sched["estimated_arrival_time"],
                "departure_time": sched["planner_departure_time"],
                "transport_mode": "CAR",
                "travel_group": "COUPLE",
                "pace": "BALANCED",
                "origin": HCMC_ORIGIN,
                "origin_departure_time": "08:30",
                "include_road_trip_leg": True,
                "stay_hours": {"check_in": "14:00", "check_out": "12:00"},
                "ai_suggested_budget": True,
            },
        )
        self.assertEqual(gen_res.status_code, 201, gen_res.text)
        trip = gen_res.json()["trip"]
        self.assertEqual(len(trip["days"]), 3)

    def test_sightseeing_filter_includes_experience_places_and_excludes_food_cafe(self):
        places = tstore.query_places(destination_id="dalat", category="SIGHTSEEING", limit=500)
        cats = {p["category"] for p in places}
        self.assertIn("SIGHTSEEING", cats)
        self.assertNotIn("FOOD", cats)
        self.assertNotIn("CAFE", cats)
        self.assertNotIn("STAY", cats)

        # Verify API endpoint mirrors the same category union (includes EXPERIENCE if present in catalog)
        all_dalat = tstore.query_places(destination_id="dalat", limit=1000)
        exp_ids = {p["place_id"] for p in all_dalat if p["category"] == "EXPERIENCE"}
        if exp_ids:
            sight_ids = {p["place_id"] for p in places}
            self.assertTrue(exp_ids.issubset(sight_ids), "EXPERIENCE places should appear under SIGHTSEEING filter")


if __name__ == "__main__":
    unittest.main()
