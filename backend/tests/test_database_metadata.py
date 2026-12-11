"""Comprehensive tests for strongly-typed Database Metadata Flags & AI Scheduling integration.

Covers:
1. SQLite `location_metadata` schema, concrete data types, CHECK constraints, and 701-record catalog refinement.
2. Geospatial `zone_id` / `route_tag` block clustering & `elevation_level` (1..5) filtering for walking/cycling.
3. Temporal `time_of_day_tags`, operational constants (`typical_duration_min/max`, `operating_hours`), and strict
   `sunset_sunrise_dependent` pinning (`05:00-06:00` sunrise & `16:45-18:00` sunset).
4. Weather `venue_type`, `rain_friendly`, continuous `rain_tolerance_score` (0.0..1.0), and automatic afternoon rain swap.
5. Solo traveler `solo_vibe` (`romantic` penalty vs `introvert_friendly` bonus), `solo_suitability_score`, and
   `safety_level_night` post-sunset protection for solo profiles.
"""

from __future__ import annotations

import os
from pathlib import Path
import sqlite3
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
import external_services as ext  # noqa: E402
import itinerary_store as store  # noqa: E402
import location_metadata as loc_meta  # noqa: E402
import main as app_main  # noqa: E402
import planner_engine as planner  # noqa: E402
import travel_store as tstore  # noqa: E402


class DatabaseMetadataSchedulingTests(unittest.TestCase):
    def setUp(self):
        os.environ["STA_OFFLINE_EXTERNAL"] = "1"
        os.environ["OPENAI_API_KEY"] = ""
        os.environ["GEMINI_API_KEY"] = ""
        self._tmp = tempfile.TemporaryDirectory()
        self._orig_db = auth.DB_PATH
        auth.DB_PATH = Path(self._tmp.name) / "test_metadata.sqlite3"
        self.app = app_main.create_app()
        self.client_cm = TestClient(self.app)
        self.client = self.client_cm.__enter__()

        reg = self.client.post(
            "/api/v1/auth/register",
            json={
                "username": "solo_meta_tester",
                "password": "Password123!",
            },
        )
        self.assertEqual(reg.status_code, 201, reg.text)
        body = reg.json()
        self.token = body["access_token"]
        self.user_id = body["user_id"]
        self.headers = {"Authorization": f"Bearer {self.token}"}

    def tearDown(self):
        self.client_cm.__exit__(None, None, None)
        auth.DB_PATH = self._orig_db
        self._tmp.cleanup()

    def test_01_sqlite_location_metadata_table_syncs_and_validates_all_records(self):
        curated = tstore.load_curated_places("dalat", include_en_route=True, include_hcmc=True)
        self.assertGreaterEqual(len(curated), 700)

        # Every single catalog record must strictly pass typed metadata validation
        all_errors: list[str] = []
        for p in curated:
            all_errors.extend(loc_meta.validate_location_metadata(p))
        self.assertEqual(all_errors, [], f"Catalog metadata validation errors: {all_errors[:10]}")

        # SQLite `location_metadata` must be populated automatically with matching rows
        with store.connect() as db:
            count = int(db.execute("SELECT COUNT(*) FROM location_metadata").fetchone()[0])
            self.assertEqual(count, len(curated))

            # CHECK constraints must reject invalid elevation_level / rain_tolerance_score
            with self.assertRaises(sqlite3.IntegrityError):
                db.execute(
                    """
                    INSERT INTO location_metadata (
                        place_id, destination_id, name, lat, lng, elevation_level, updated_at
                    ) VALUES ('BAD-ELEV', 'dalat', 'Invalid', 11.94, 108.44, 9, '2026-12-11T00:00:00Z')
                    """
                )
            with self.assertRaises(sqlite3.IntegrityError):
                db.execute(
                    """
                    INSERT INTO location_metadata (
                        place_id, destination_id, name, lat, lng, rain_tolerance_score, updated_at
                    ) VALUES ('BAD-RAIN', 'dalat', 'Invalid', 11.94, 108.44, 1.8, '2026-12-11T00:00:00Z')
                    """
                )

        # Spot-check refined real Da Lat data records
        museum = tstore.get_location_metadata("P005")
        self.assertIsNotNone(museum)
        assert museum is not None
        self.assertEqual(museum["venue_type"], "indoor")
        self.assertTrue(museum["rain_friendly"])
        self.assertGreaterEqual(museum["rain_tolerance_score"], 0.90)
        self.assertEqual(museum["solo_vibe"], "introvert_friendly")

        pottery = tstore.get_location_metadata("DL-SG-046")  # SOUL ceramic & workshop
        self.assertIsNotNone(pottery)
        assert pottery is not None
        self.assertEqual(pottery["venue_type"], "indoor")
        self.assertTrue(pottery["rain_friendly"])
        self.assertGreaterEqual(pottery["rain_tolerance_score"], 0.90)

        cloud_hill = tstore.get_location_metadata("DL-SG-014")  # Đồi Thiên Phúc Đức
        self.assertIsNotNone(cloud_hill)
        assert cloud_hill is not None
        self.assertTrue(cloud_hill["sunset_sunrise_dependent"])
        self.assertEqual(cloud_hill["celestial_window"], "sunrise")
        self.assertIn("early_morning", cloud_hill["time_of_day_tags"])
        self.assertEqual(cloud_hill["elevation_level"], 5)
        self.assertEqual(cloud_hill["safety_level_night"], 1)

        waterfall = tstore.get_location_metadata("DL-SG-026")  # Thác Voi Đèo Tà Nung
        self.assertIsNotNone(waterfall)
        assert waterfall is not None
        self.assertEqual(waterfall["zone_id"], "ta_nung")
        self.assertEqual(waterfall["venue_type"], "outdoor")
        self.assertFalse(waterfall["rain_friendly"])
        self.assertEqual(waterfall["safety_level_night"], 1)

        # Indexed SQLite metadata query works cleanly
        rain_safe_city = tstore.query_location_metadata(
            destination_id="dalat",
            zone_id="city_center",
            rain_friendly=True,
            min_rain_tolerance=0.85,
            max_elevation_level=2,
            min_safety_level_night=4,
            limit=50,
        )
        self.assertGreaterEqual(len(rain_safe_city), 20)
        for row in rain_safe_city:
            self.assertEqual(row["zone_id"], "city_center")
            self.assertTrue(row["rain_friendly"])
            self.assertGreaterEqual(row["rain_tolerance_score"], 0.85)
            self.assertLessEqual(row["elevation_level"], 2)
            self.assertGreaterEqual(row["safety_level_night"], 4)

    def test_02_geospatial_zone_id_block_clustering_prevents_fragmentation(self):
        # Two Tuyen Lam Lake stops + two City Center stops passed in fragmented alternating order:
        # Must cluster same `zone_id` stops into contiguous half-day blocks instead of bouncing zones!
        stay_coords = (11.9400, 108.4380)
        tl_1 = tstore._normalize_place({
            "place_id": "Z-TL-1",
            "name": "Thiền viện Trúc Lâm",
            "category": "SIGHTSEEING",
            "zone_id": "tuyen_lam_lake",
            "route_tag": "tuyen_lam_loop",
            "lat": 11.9035,
            "lng": 108.4355,
            "venue_type": "mixed",
            "energy_level": "medium",
            "opening_hours": {"open": "07:00", "close": "17:30"},
        })
        tl_2 = tstore._normalize_place({
            "place_id": "Z-TL-2",
            "name": "Cà Phê Ven Hồ Tuyền Lâm",
            "category": "CAFE",
            "zone_id": "tuyen_lam_lake",
            "route_tag": "tuyen_lam_loop",
            "lat": 11.9010,
            "lng": 108.4320,
            "venue_type": "mixed",
            "energy_level": "low",
            "opening_hours": {"open": "07:00", "close": "18:00"},
        })
        cc_1 = tstore._normalize_place({
            "place_id": "Z-CC-1",
            "name": "Bảo tàng Lâm Đồng",
            "category": "SIGHTSEEING",
            "zone_id": "city_center",
            "route_tag": "central_loop",
            "lat": 11.9435,
            "lng": 108.4510,
            "venue_type": "indoor",
            "energy_level": "low",
            "opening_hours": {"open": "07:30", "close": "17:30"},
        })
        cc_2 = tstore._normalize_place({
            "place_id": "Z-CC-2",
            "name": "Ga Đà Lạt",
            "category": "SIGHTSEEING",
            "zone_id": "city_center",
            "route_tag": "central_loop",
            "lat": 11.9420,
            "lng": 108.4545,
            "venue_type": "mixed",
            "energy_level": "low",
            "opening_hours": {"open": "07:30", "close": "17:30"},
        })
        df = {
            "day_number": 2,
            "day_kind": "FULL",
            "zone_key": "DALAT_TUYENLAM",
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
        # Fragmented input order: TL -> CC -> TL -> CC
        ordered, _ = planner._order_day_places_contextually(
            places=[tl_1, cc_1, tl_2, cc_2],
            day_frame=df,
            stay_coords=stay_coords,
            pinned_ids=set(),
        )
        zones = [p["zone_id"] for p in ordered]
        # Count zone transitions — contiguous blocks have exactly 1 transition (never 2 or 3!)
        transitions = sum(1 for a, b in zip(zones, zones[1:]) if a != b)
        self.assertEqual(
            transitions,
            1,
            f"Same zone_id places must cluster into contiguous blocks (expected 1 transition), got {zones}",
        )

    def test_03_elevation_level_filters_steep_hills_for_walking_cycling_profiles(self):
        # Traveler intending to walk/cycle ("đi bộ, xe đạp") must receive low-elevation stops over steep passes
        walking_prof = ai_planner.analyze_traveler_profile_context(
            profile={
                "fitness_level": "MODERATE",
                "daily_rhythm": "BALANCED",
                "preferred_pace": "RELAXED",
                "dietary_notes": "Thích đi bộ và đạp xe dạo quanh hồ",
            },
            travel_group="SOLO",
            party={"adults": 1, "children": 0},
            pace="RELAXED",
        )
        flat_spot = tstore._normalize_place({
            "place_id": "EL-FLAT",
            "name": "Hồ Xuân Hương Dạo Bộ",
            "category": "SIGHTSEEING",
            "zone_id": "city_center",
            "elevation_level": 1,
            "lat": 11.9420,
            "lng": 108.4380,
            "venue_type": "outdoor",
            "energy_level": "medium",
            "opening_hours": {"open": "06:00", "close": "21:00"},
        })
        steep_spot = tstore._normalize_place({
            "place_id": "EL-STEEP",
            "name": "Đèo Dốc Đứng Ngoại Ô",
            "category": "SIGHTSEEING",
            "zone_id": "city_center",
            "elevation_level": 5,
            "road_difficulty": "STEEP_PASS",
            "lat": 11.9425,
            "lng": 108.4385,
            "venue_type": "outdoor",
            "energy_level": "high",
            "opening_hours": {"open": "06:00", "close": "18:00"},
        })
        flat_score = ai_planner.profile_place_affinity(flat_spot, walking_prof)
        steep_score = ai_planner.profile_place_affinity(steep_spot, walking_prof)
        self.assertGreater(
            flat_score,
            steep_score + 2.0,
            f"Flat walkable spot ({flat_score}) must strongly outscore steep pass ({steep_score}) for walking/cycling",
        )

    def test_04_strict_celestial_pinning_for_sunrise_and_sunset_dependent_spots(self):
        stay_coords = (11.9400, 108.4380)
        sunrise_hill = tstore._normalize_place({
            "place_id": "CEL-SUNRISE",
            "name": "Đồi Đa Phú · Săn Mây",
            "category": "SIGHTSEEING",
            "zone_id": "langbiang_north",
            "lat": 11.9720,
            "lng": 108.4150,
            "venue_type": "outdoor",
            "energy_level": "medium",
            "time_of_day_tags": ["early_morning"],
            "sunset_sunrise_dependent": True,
            "celestial_window": "sunrise",
            "typical_duration_min": 60,
            "typical_duration_max": 90,
            "operating_hours": {"open": "04:30", "close": "17:30"},
        })
        lunch = tstore._normalize_place({
            "place_id": "CEL-LUNCH",
            "name": "Cơm Niêu Hương Việt",
            "category": "FOOD",
            "zone_id": "city_center",
            "lat": 11.9410,
            "lng": 108.4390,
            "venue_type": "indoor",
            "energy_level": "low",
            "operating_hours": {"open": "10:00", "close": "21:00"},
        })
        sunset_hill = tstore._normalize_place({
            "place_id": "CEL-SUNSET",
            "name": "Đồi Vọng Cảnh Hoàng Hôn",
            "category": "CAFE",
            "zone_id": "cau_dat",
            "lat": 11.9360,
            "lng": 108.4620,
            "venue_type": "mixed",
            "energy_level": "low",
            "time_of_day_tags": ["late_afternoon"],
            "sunset_sunrise_dependent": True,
            "celestial_window": "sunset",
            "typical_duration_min": 55,
            "typical_duration_max": 75,
            "operating_hours": {"open": "07:00", "close": "19:00"},
        })
        df = {
            "day_number": 2,
            "day_kind": "FULL",
            "zone_key": "DALAT_CENTER",
            "day_start_m": planner.to_min("08:30"),
            "day_end_m": planner.to_min("21:00"),
            "temp_max_c": 23.0,
            "midday_temp_c": 23.0,
            "rain_prob_pct": 10,
            "morning_rain_prob_pct": 10,
            "midday_rain_prob_pct": 10,
            "afternoon_rain_prob_pct": 10,
            "evening_rain_prob_pct": 10,
            "peak_heat_risk": False,
        }
        # Deliberately pass sunset first, sunrise last
        ordered, roles = planner._order_day_places_contextually(
            places=[sunset_hill, lunch, sunrise_hill],
            day_frame=df,
            stay_coords=stay_coords,
            pinned_ids={"CEL-SUNRISE", "CEL-SUNSET", "CEL-LUNCH"},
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
            pinned_ids={"CEL-SUNRISE", "CEL-SUNSET", "CEL-LUNCH"},
            allow_sunrise=True,
        )
        by_id = {it["place_id"]: it for it in scheduled}
        sr_start = planner.to_min(by_id["CEL-SUNRISE"]["start_time"])
        ss_start = planner.to_min(by_id["CEL-SUNSET"]["start_time"])
        self.assertGreaterEqual(sr_start, planner.to_min("05:00"), f"Sunrise should pin >= 05:00, got {by_id['CEL-SUNRISE']['start_time']}")
        self.assertLessEqual(sr_start, planner.to_min("06:00"), f"Sunrise should pin <= 06:00, got {by_id['CEL-SUNRISE']['start_time']}")
        self.assertGreaterEqual(ss_start, planner.to_min("16:45"), f"Sunset should pin >= 16:45, got {by_id['CEL-SUNSET']['start_time']}")
        self.assertLessEqual(ss_start, planner.to_min("18:00"), f"Sunset should pin <= 18:00, got {by_id['CEL-SUNSET']['start_time']}")

    def test_05_afternoon_rain_auto_swaps_outdoor_with_rain_friendly_venues(self):
        # Predictable Da Lat afternoon rain (morning dry 10%, afternoon rain 85%):
        # Stage-1 LLM proposes an exposed outdoor farm in afternoon -> guardrail MUST swap it to a rain_friendly=True venue!
        afternoon_rain_weather = {
            "source": "TEST_PM_RAIN",
            "city_name": "Đà Lạt",
            "lat": 11.9422,
            "lng": 108.4369,
            "current_temp_c": 21,
            "temp_min_c": 15,
            "temp_max_c": 23,
            "rain_prob_pct": 85,
            "condition": "Sáng nắng nhẹ, chiều mưa rào",
            "icon_code": "RAIN",
            "has_rain_risk": True,
            "summary": "Chiều mưa 85%",
            "advisory": "Ưu tiên điểm trong nhà buổi chiều",
            "daily": [
                {
                    "date": "2027-09-10",
                    "temp_min_c": 15,
                    "temp_max_c": 23,
                    "midday_temp_c": 23,
                    "rain_prob_pct": 85,
                    "morning_rain_prob_pct": 10,
                    "midday_rain_prob_pct": 45,
                    "afternoon_rain_prob_pct": 85,
                    "evening_rain_prob_pct": 40,
                    "condition": "Mưa rào chiều",
                    "icon_code": "RAIN",
                }
            ],
        }

        def _rain_oblivious_llm(**kwargs):
            shortlist = kwargs["shortlist"]
            # Deliberately pick an exposed outdoor spot (`rain_friendly=False`) for AFTERNOON_SIGHT!
            outdoor_pm = next(
                (p for p in shortlist if p["category"] == "SIGHTSEEING" and not ai_planner.is_rain_friendly(p)),
                shortlist[0],
            )
            lunch = next(
                (p for p in shortlist if p["category"] == "FOOD" and planner._is_savory_lunch(p)),
                shortlist[1],
            )
            dinner = next(
                (p for p in shortlist if p["category"] == "FOOD" and planner._is_evening_dinner(p) and p["place_id"] != lunch["place_id"]),
                shortlist[2],
            )
            return {
                "trip_summary": "Plan before rain pivot",
                "days": [
                    {
                        "day_number": 1,
                        "day_theme": "Ngày 1 Đà Lạt",
                        "zone_label": "Trung tâm",
                        "stops": [
                            {"place_id": lunch["place_id"], "slot_role": "LUNCH", "suggested_duration_min": 60, "reason_vi": "Trưa"},
                            {"place_id": outdoor_pm["place_id"], "slot_role": "AFTERNOON_SIGHT", "suggested_duration_min": 75, "reason_vi": "Chiều"},
                            {"place_id": dinner["place_id"], "slot_role": "DINNER", "suggested_duration_min": 75, "reason_vi": "Tối"},
                        ],
                    }
                ],
            }, {"engine": "openai", "model": "mock-rain", "used_ai": True, "fallback_reason": None}

        with patch.object(ext, "fetch_destination_weather", return_value=afternoon_rain_weather), patch.object(
            ai_planner, "curate_itinerary_with_ai", side_effect=_rain_oblivious_llm
        ):
            res = self.client.post(
                "/api/v3/trips/generate",
                headers=self.headers,
                json={
                    "destination_id": "dalat",
                    "start_date": "2027-09-10",
                    "end_date": "2027-09-10",
                    "arrival_time": "08:30",
                    "departure_time": "21:30",
                    "transport_mode": "LOCAL_ONLY",
                    "travel_group": "SOLO",
                    "pace": "BALANCED",
                },
            )
        self.assertEqual(res.status_code, 201, res.text)
        trip = res.json()["trip"]
        cat_map = tstore.catalog_by_id(self.user_id)
        afternoon_sights = [
            it for it in trip["days"][0]["items"]
            if it["item_type"] in ("SIGHTSEEING", "ACTIVITY", "CAFE")
            and planner.to_min(it["start_time"]) >= planner.to_min("13:00")
            and planner.to_min(it["start_time"]) < planner.to_min("18:30")
        ]
        self.assertGreaterEqual(len(afternoon_sights), 1)
        for it in afternoon_sights:
            pl = cat_map.get(it["place_id"])
            self.assertIsNotNone(pl)
            assert pl is not None
            self.assertTrue(
                ai_planner.is_rain_friendly(pl),
                f"Afternoon rain (85%) must swap outdoor stop to rain_friendly=True, got {pl['name']} (venue={pl['venue_type']}, rain_tol={pl['rain_tolerance_score']})",
            )
            self.assertGreaterEqual(pl["rain_tolerance_score"], 0.65)

    def test_06_solo_vibe_romantic_penalty_and_introvert_bonus_for_solo_travelers(self):
        romantic_dining = tstore._normalize_place({
            "place_id": "VIBE-ROMANTIC",
            "name": "Candlelit Couples Wine Bistro",
            "category": "FOOD",
            "lat": 11.9410,
            "lng": 108.4390,
            "solo_vibe": "romantic",
            "solo_suitability_score": 0.30,
            "venue_type": "indoor",
            "operating_hours": {"open": "17:00", "close": "22:00"},
        })
        solo_eatery = tstore._normalize_place({
            "place_id": "VIBE-SOLO",
            "name": "Quán Phở & Tiệm Trà Yên Tĩnh",
            "category": "FOOD",
            "lat": 11.9410,
            "lng": 108.4390,
            "solo_vibe": "introvert_friendly",
            "solo_suitability_score": 0.94,
            "venue_type": "indoor",
            "operating_hours": {"open": "07:00", "close": "21:30"},
        })
        solo_rom = ai_planner.group_affinity_score(romantic_dining, "SOLO")
        solo_intro = ai_planner.group_affinity_score(solo_eatery, "SOLO")
        couple_rom = ai_planner.group_affinity_score(romantic_dining, "COUPLE")

        self.assertLess(solo_rom, -1.0, f"Romantic venue must get clear penalty for SOLO, got {solo_rom}")
        self.assertGreater(solo_intro, solo_rom + 2.0, f"Introvert-friendly ({solo_intro}) must outrank romantic ({solo_rom}) for SOLO")
        self.assertGreater(couple_rom, 0.5, f"Romantic venue should still score positively for COUPLE, got {couple_rom}")

    def test_07_low_night_safety_mountain_pass_avoided_post_sunset_for_solo(self):
        # For a SOLO traveler: a dark mountain pass (`safety_level_night=1`) MUST be scheduled in daylight (< 17:30),
        # NEVER post-sunset (>= 18:00), while the bright city-center spot (`safety_level_night=5`) takes the evening slot!
        stay_coords = (11.9400, 108.4380)
        dark_pass = tstore._normalize_place({
            "place_id": "SAFE-DARK-PASS",
            "name": "Đèo Tà Nung · Thác Voi",
            "category": "SIGHTSEEING",
            "zone_id": "ta_nung",
            "elevation_level": 5,
            "safety_level_night": 1,
            "safety_score_night": 0.15,
            "lat": 11.9200,
            "lng": 108.3500,
            "venue_type": "outdoor",
            "energy_level": "medium",
            "operating_hours": {"open": "07:00", "close": "21:00"},
        })
        bright_center = tstore._normalize_place({
            "place_id": "SAFE-CENTER",
            "name": "Quán Cà Phê Phố Trung Tâm Sáng Đèn",
            "category": "CAFE",
            "zone_id": "city_center",
            "elevation_level": 1,
            "safety_level_night": 5,
            "safety_score_night": 0.96,
            "lat": 11.9410,
            "lng": 108.4390,
            "venue_type": "indoor",
            "energy_level": "low",
            "operating_hours": {"open": "07:00", "close": "22:00"},
        })
        lunch = tstore._normalize_place({
            "place_id": "SAFE-LUNCH",
            "name": "Cơm Niêu Trung Tâm",
            "category": "FOOD",
            "zone_id": "city_center",
            "safety_level_night": 5,
            "lat": 11.9405,
            "lng": 108.4385,
            "venue_type": "indoor",
            "energy_level": "low",
            "operating_hours": {"open": "10:00", "close": "21:00"},
        })
        solo_profile = ai_planner.analyze_traveler_profile_context(
            profile={"fitness_level": "MODERATE", "daily_rhythm": "BALANCED", "preferred_pace": "BALANCED"},
            travel_group="SOLO",
            party={"adults": 1, "children": 0},
            pace="BALANCED",
        )
        df = {
            "day_number": 2,
            "day_kind": "FULL",
            "zone_key": "DALAT_TANUNG",
            "day_start_m": planner.to_min("10:00"),
            "day_end_m": planner.to_min("21:00"),
            "temp_max_c": 23.0,
            "midday_temp_c": 23.0,
            "rain_prob_pct": 10,
            "morning_rain_prob_pct": 10,
            "midday_rain_prob_pct": 10,
            "afternoon_rain_prob_pct": 10,
            "evening_rain_prob_pct": 10,
            "peak_heat_risk": False,
        }
        # Start late afternoon (15:00) so only ONE spot fits in daylight and the second goes post-sunset (>= 18:00)
        df_late = {**df, "day_start_m": planner.to_min("15:00")}
        ordered, roles = planner._order_day_places_contextually(
            places=[bright_center, dark_pass],
            day_frame=df_late,
            stay_coords=stay_coords,
            pinned_ids={"SAFE-DARK-PASS", "SAFE-CENTER"},
            profile_ctx=solo_profile,
        )
        ids = [p["place_id"] for p in ordered]
        self.assertEqual(
            ids[0],
            "SAFE-DARK-PASS",
            f"Dark mountain pass (safety_level_night=1) must be scheduled in daylight before bright center spot for SOLO: {ids}",
        )
        scheduled = planner._build_slot_schedule(
            ordered_places=ordered,
            anchor_lat=stay_coords[0],
            anchor_lng=stay_coords[1],
            day_start_m=df_late["day_start_m"],
            day_end_m=df_late["day_end_m"],
            transport_mode="MOTORBIKE",
            pinned_milestones=[],
            slot_roles=roles,
            pinned_ids={"SAFE-DARK-PASS", "SAFE-CENTER"},
        )
        pass_item = next(it for it in scheduled if it["place_id"] == "SAFE-DARK-PASS")
        self.assertLess(
            planner.to_min(pass_item["end_time"]),
            planner.to_min("18:00"),
            f"Dark mountain pass must finish before sunset (18:00) for SOLO traveler, got {pass_item['start_time']}-{pass_item['end_time']}",
        )


if __name__ == "__main__":
    unittest.main()
