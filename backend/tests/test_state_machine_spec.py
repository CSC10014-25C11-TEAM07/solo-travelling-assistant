"""Comprehensive verification tests for the Automated Itinerary Scheduling System Specification:

1. Master Schema (5 metadata groups across all 701 curated records & SQLite `location_metadata`).
2. State Machine Rule 1: Stamina Bar (`current_stamina` starts at 100, break `< 30` forces `energy_cost > 0`,
   hard constraint forbids 2 consecutive heavy-drain `<= -30` activities).
3. State Machine Rule 2: Hunger Guard (`> 4.5 hours` / 270 min elapsed auto-inserts same-`zone_id` `food`).
4. State Machine Rule 3: Post-Lunch Dip (`13:00–15:00` prioritizes/swaps to `is_post_lunch_friendly = True`).
5. State Machine Rule 4: Sleep Debt Guard (Day N `nightlife` or `> 22:30` blocks `early_morning` & pushes Day N+1 `> 09:30`).
6. State Machine Rule 5: Social Battery Balance (Day N `crowded` night boosts `peaceful`/`nature` Day N+1 morning).
"""

from __future__ import annotations

import os
from pathlib import Path
import sys
import tempfile
import unittest

from fastapi.testclient import TestClient

BACKEND_ROOT = Path(__file__).resolve().parent.parent
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

import auth  # noqa: E402
import location_metadata as loc_meta  # noqa: E402
import main as app_main  # noqa: E402
import planner_engine as planner  # noqa: E402
import scheduling_state_machine as sm  # noqa: E402
import travel_store as tstore  # noqa: E402


class StateMachineSpecificationTests(unittest.TestCase):
    def setUp(self):
        os.environ["STA_OFFLINE_EXTERNAL"] = "1"
        os.environ["OPENAI_API_KEY"] = ""
        os.environ["GEMINI_API_KEY"] = ""
        self._tmp = tempfile.TemporaryDirectory()
        self._orig_db = auth.DB_PATH
        auth.DB_PATH = Path(self._tmp.name) / "test_state_machine.sqlite3"
        self.app = app_main.create_app()
        self.client_cm = TestClient(self.app)
        self.client = self.client_cm.__enter__()

        reg = self.client.post(
            "/api/v1/auth/register",
            json={"username": "sm_spec_tester", "password": "Password123!"},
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

    def test_01_master_schema_five_groups_present_and_typed_across_all_701_places(self):
        curated = tstore.load_curated_places("dalat", include_en_route=True, include_hcmc=True)
        self.assertGreaterEqual(len(curated), 700)

        required_fields = (
            # 1.1 Geospatial & Routing
            "lat", "lng", "zone_id", "elevation_warning",
            # 1.2 Temporal Constraints
            "open_time", "close_time", "min_duration_mins", "max_duration_mins", "best_time_tags",
            # 1.3 Biological & Vibe
            "venue_purpose", "energy_cost", "vibe_tag", "is_post_lunch_friendly", "alcohol_served",
            # 1.4 Weather Context
            "indoor_outdoor", "rain_friendly",
            # 1.5 Persona & Budget (Solo)
            "solo_rating", "is_night_safe", "estimated_cost_vnd",
        )
        for p in curated:
            for field in required_fields:
                self.assertIn(field, p, f"{p['place_id']} missing Master Schema field {field}")
            self.assertEqual(loc_meta.validate_location_metadata(p), [])

        # Verify SQLite location_metadata stores and deserializes all 5 groups
        zones = {p["zone_id"] for p in curated}
        self.assertTrue({"city_center", "tuyen_lam_lake", "cau_dat", "suoi_vang"}.issubset(zones))

        night_mkt = tstore.get_location_metadata("DL-FD-010")  # Chợ Đêm Đà Lạt
        self.assertIsNotNone(night_mkt)
        assert night_mkt is not None
        self.assertEqual(night_mkt["venue_purpose"], "night_market")
        self.assertEqual(night_mkt["vibe_tag"], "crowded")
        self.assertEqual(night_mkt["energy_cost"], -30)

        bar = tstore.get_location_metadata("DL-CF-104")  # LOCO Cocktail Bar
        self.assertIsNotNone(bar)
        assert bar is not None
        self.assertEqual(bar["venue_purpose"], "nightlife")
        self.assertTrue(bar["alcohol_served"])
        self.assertEqual(bar["best_time_tags"], ["night"])

        museum = tstore.get_location_metadata("P005")  # Bảo tàng Lâm Đồng
        self.assertIsNotNone(museum)
        assert museum is not None
        self.assertTrue(museum["is_post_lunch_friendly"])
        self.assertTrue(museum["rain_friendly"])
        self.assertEqual(museum["indoor_outdoor"], "indoor")
        self.assertEqual(museum["vibe_tag"], "peaceful")
        self.assertGreaterEqual(museum["solo_rating"], 4)

    def test_02_rule1_stamina_bar_break_condition_and_no_consecutive_heavy_drain(self):
        stay_coords = (11.9400, 108.4380)
        trek_1 = tstore._normalize_place({
            "place_id": "SM-TREK-1",
            "name": "Leo núi LangBiang",
            "category": "SIGHTSEEING",
            "zone_id": "langbiang_north",
            "lat": 11.9700,
            "lng": 108.4300,
            "venue_purpose": "attraction",
            "energy_level": "high",
            "energy_cost": -50,
            "vibe_tag": "nature",
            "is_post_lunch_friendly": False,
            "operating_hours": {"open": "07:00", "close": "17:30"},
            "min_duration_mins": 90,
            "max_duration_mins": 120,
        })
        trek_2 = tstore._normalize_place({
            "place_id": "SM-TREK-2",
            "name": "Chinh phục Thác Datanla",
            "category": "SIGHTSEEING",
            "zone_id": "langbiang_north",
            "lat": 11.9720,
            "lng": 108.4320,
            "venue_purpose": "attraction",
            "energy_level": "high",
            "energy_cost": -35,
            "vibe_tag": "nature",
            "is_post_lunch_friendly": False,
            "operating_hours": {"open": "07:00", "close": "17:30"},
            "min_duration_mins": 75,
            "max_duration_mins": 100,
        })
        drain_3 = tstore._normalize_place({
            "place_id": "SM-WALK-3",
            "name": "Dạo Vườn Thông Rộng",
            "category": "SIGHTSEEING",
            "zone_id": "langbiang_north",
            "lat": 11.9710,
            "lng": 108.4310,
            "venue_purpose": "attraction",
            "energy_level": "medium",
            "energy_cost": -25,
            "vibe_tag": "nature",
            "is_post_lunch_friendly": False,
            "operating_hours": {"open": "07:00", "close": "18:00"},
            "min_duration_mins": 50,
            "max_duration_mins": 70,
        })
        recovery_cafe = tstore._normalize_place({
            "place_id": "SM-REC-CAFE",
            "name": "Tiệm Cà Phê Rừng Thông Yên Tĩnh",
            "category": "CAFE",
            "zone_id": "langbiang_north",
            "lat": 11.9705,
            "lng": 108.4305,
            "venue_purpose": "cafe",
            "energy_level": "low",
            "energy_cost": 20,
            "vibe_tag": "peaceful",
            "is_post_lunch_friendly": True,
            "rain_friendly": True,
            "operating_hours": {"open": "07:00", "close": "21:00"},
            "min_duration_mins": 45,
            "max_duration_mins": 60,
        })
        recovery_food = tstore._normalize_place({
            "place_id": "SM-REC-FOOD",
            "name": "Quán Cơm Lam LangBiang",
            "category": "FOOD",
            "zone_id": "langbiang_north",
            "lat": 11.9708,
            "lng": 108.4308,
            "venue_purpose": "food",
            "energy_level": "low",
            "energy_cost": 30,
            "vibe_tag": "peaceful",
            "is_post_lunch_friendly": True,
            "rain_friendly": True,
            "operating_hours": {"open": "09:00", "close": "21:00"},
            "min_duration_mins": 45,
            "max_duration_mins": 60,
        })

        df = {
            "day_number": 2,
            "day_kind": "FULL",
            "zone_key": "DALAT_NORTH",
            "day_start_m": planner.to_min("08:30"),
            "day_end_m": planner.to_min("20:30"),
            "rain_prob_pct": 10,
            "afternoon_rain_prob_pct": 10,
        }
        # Part A: Consecutive heavy drains (-50 followed immediately by -35) -> must insert positive energy recovery between!
        out_places, _, trace = sm.enforce_day_state_machine(
            ordered_places=[trek_1, trek_2],
            slot_roles={"SM-TREK-1": "MORNING_SIGHT", "SM-TREK-2": "AFTERNOON_SIGHT"},
            day_frame=df,
            all_candidates=[recovery_cafe, recovery_food],
            used_ids=set(),
            pinned_ids={"SM-TREK-1", "SM-TREK-2"},
            stay_coords=stay_coords,
        )
        costs = [sm.place_energy_cost(p) for p in out_places]
        for a, b in zip(costs, costs[1:]):
            self.assertFalse(
                a <= -30 and b <= -30,
                f"Hard constraint violated: consecutive heavy-drain activities in {costs}",
            )
        self.assertTrue(
            any(iv["rule"] == "STAMINA_BAR" for iv in trace["interventions"]),
            f"Expected STAMINA_BAR intervention, got {trace['interventions']}",
        )

        # Part B: Stamina drops < 30 (100 - 50 - 25 = 25 < 30) -> next draining stop (-25) MUST be preceded by energy_cost > 0!
        mild_drain = {**drain_3, "place_id": "SM-WALK-A", "energy_cost": -25}
        mild_drain_2 = {**drain_3, "place_id": "SM-WALK-B", "energy_cost": -25}
        out_b, _, trace_b = sm.enforce_day_state_machine(
            ordered_places=[trek_1, mild_drain, mild_drain_2],
            slot_roles={},
            day_frame=df,
            all_candidates=[recovery_cafe, recovery_food],
            used_ids=set(),
            pinned_ids={"SM-TREK-1", "SM-WALK-A", "SM-WALK-B"},
            stay_coords=stay_coords,
        )
        # Verify stamina trace never triggers a draining stop while stamina < 30
        stamina = 100
        for pl in out_b:
            ec = sm.place_energy_cost(pl)
            if stamina < 30:
                self.assertGreater(
                    ec,
                    0,
                    f"When stamina ({stamina}) < 30, next stop MUST have energy_cost > 0, got {pl['place_id']} ({ec})",
                )
            stamina = max(0, min(100, stamina + ec))

    def test_03_rule2_hunger_guard_inserts_same_zone_food_after_4_5_hours(self):
        # Sequence with NO food spanning 08:30 -> 15:00 (> 4.5h / 270 min) in tuyen_lam_lake:
        # Must interrupt and insert an open `venue_purpose == "food"` stop within `tuyen_lam_lake`!
        stay_coords = (11.9400, 108.4380)
        s1 = tstore._normalize_place({
            "place_id": "HG-S1",
            "name": "Thiền viện Trúc Lâm",
            "category": "SIGHTSEEING",
            "zone_id": "tuyen_lam_lake",
            "lat": 11.9035,
            "lng": 108.4355,
            "venue_purpose": "attraction",
            "energy_cost": -10,
            "is_post_lunch_friendly": True,
            "operating_hours": {"open": "07:00", "close": "17:30"},
            "min_duration_mins": 110,
            "max_duration_mins": 130,
        })
        s2 = tstore._normalize_place({
            "place_id": "HG-S2",
            "name": "Chèo Thuyền Hồ Tuyền Lâm",
            "category": "SIGHTSEEING",
            "zone_id": "tuyen_lam_lake",
            "lat": 11.9020,
            "lng": 108.4330,
            "venue_purpose": "attraction",
            "energy_cost": -20,
            "is_post_lunch_friendly": True,
            "operating_hours": {"open": "07:00", "close": "17:30"},
            "min_duration_mins": 140,
            "max_duration_mins": 160,
        })
        s3 = tstore._normalize_place({
            "place_id": "HG-S3",
            "name": "Đường Hầm Đất Sét Tuyền Lâm",
            "category": "SIGHTSEEING",
            "zone_id": "tuyen_lam_lake",
            "lat": 11.8960,
            "lng": 108.4260,
            "venue_purpose": "attraction",
            "energy_cost": -20,
            "is_post_lunch_friendly": True,
            "operating_hours": {"open": "07:00", "close": "17:30"},
            "min_duration_mins": 90,
            "max_duration_mins": 110,
        })
        same_zone_food = tstore._normalize_place({
            "place_id": "HG-FOOD-TL",
            "name": "Quán Cơm Gà Ven Hồ Tuyền Lâm",
            "category": "FOOD",
            "zone_id": "tuyen_lam_lake",
            "lat": 11.9015,
            "lng": 108.4335,
            "venue_purpose": "food",
            "energy_cost": 30,
            "operating_hours": {"open": "09:00", "close": "21:00"},
            "min_duration_mins": 45,
            "max_duration_mins": 60,
        })
        far_food = tstore._normalize_place({
            "place_id": "HG-FOOD-FAR",
            "name": "Quán Ăn Cầu Đất",
            "category": "FOOD",
            "zone_id": "cau_dat",
            "lat": 11.8800,
            "lng": 108.5500,
            "venue_purpose": "food",
            "energy_cost": 30,
            "operating_hours": {"open": "09:00", "close": "21:00"},
            "min_duration_mins": 45,
            "max_duration_mins": 60,
        })
        df = {
            "day_number": 2,
            "day_kind": "FULL",
            "zone_key": "DALAT_TUYENLAM",
            "day_start_m": planner.to_min("08:00"),
            "day_end_m": planner.to_min("20:00"),
            "rain_prob_pct": 10,
            "afternoon_rain_prob_pct": 10,
        }
        out_places, _, trace = sm.enforce_day_state_machine(
            ordered_places=[s1, s2, s3],
            slot_roles={},
            day_frame=df,
            all_candidates=[far_food, same_zone_food],
            used_ids=set(),
            pinned_ids={"HG-S1", "HG-S2", "HG-S3"},
            stay_coords=stay_coords,
        )
        inserted_ids = [p["place_id"] for p in out_places]
        self.assertIn("HG-FOOD-TL", inserted_ids, f"Hunger Guard must auto-insert same-zone food: {inserted_ids}")
        self.assertTrue(
            any(iv["rule"] == "HUNGER_GUARD" and iv["zone_id"] == "tuyen_lam_lake" for iv in trace["interventions"]),
            f"Expected same-zone HUNGER_GUARD intervention, got {trace['interventions']}",
        )

    def test_04_rule3_post_lunch_dip_prioritizes_post_lunch_friendly_between_13_and_15(self):
        stay_coords = (11.9400, 108.4380)
        lunch = tstore._normalize_place({
            "place_id": "PLD-LUNCH",
            "name": "Cơm Niêu Hương Việt",
            "category": "FOOD",
            "zone_id": "city_center",
            "lat": 11.9410,
            "lng": 108.4390,
            "venue_purpose": "food",
            "energy_cost": 30,
            "operating_hours": {"open": "10:00", "close": "21:00"},
            "min_duration_mins": 55,
            "max_duration_mins": 65,
        })
        hot_outdoor = tstore._normalize_place({
            "place_id": "PLD-HOT-OUT",
            "name": "Vườn Hoa Ngoài Trời Nắng Gắt",
            "category": "SIGHTSEEING",
            "zone_id": "city_center",
            "lat": 11.9420,
            "lng": 108.4400,
            "venue_purpose": "attraction",
            "energy_cost": -25,
            "is_post_lunch_friendly": False,
            "indoor_outdoor": "outdoor",
            "operating_hours": {"open": "07:00", "close": "18:00"},
        })
        cool_indoor = tstore._normalize_place({
            "place_id": "PLD-COOL-IN",
            "name": "Bảo Tàng Nghệ Thuật Trong Nhà",
            "category": "SIGHTSEEING",
            "zone_id": "city_center",
            "lat": 11.9415,
            "lng": 108.4395,
            "venue_purpose": "attraction",
            "energy_cost": -10,
            "is_post_lunch_friendly": True,
            "indoor_outdoor": "indoor",
            "rain_friendly": True,
            "operating_hours": {"open": "08:00", "close": "17:30"},
        })
        cool_cafe = tstore._normalize_place({
            "place_id": "PLD-COOL-CAFE",
            "name": "Tiệm Trà Yên Tĩnh Máy Lạnh",
            "category": "CAFE",
            "zone_id": "city_center",
            "lat": 11.9412,
            "lng": 108.4392,
            "venue_purpose": "cafe",
            "energy_cost": 15,
            "is_post_lunch_friendly": True,
            "indoor_outdoor": "indoor",
            "rain_friendly": True,
            "operating_hours": {"open": "07:30", "close": "21:00"},
        })
        df = {
            "day_number": 2,
            "day_kind": "FULL",
            "zone_key": "DALAT_CENTER",
            "day_start_m": planner.to_min("11:30"),
            "day_end_m": planner.to_min("19:00"),
            "rain_prob_pct": 10,
            "afternoon_rain_prob_pct": 10,
        }
        # Lunch finishes ~12:45 -> next unpinned stop lands ~13:05 (inside 13:00–15:00 dip!) -> must swap to post_lunch_friendly!
        out_places, _, trace = sm.enforce_day_state_machine(
            ordered_places=[lunch, hot_outdoor],
            slot_roles={"PLD-LUNCH": "LUNCH", "PLD-HOT-OUT": "AFTERNOON_SIGHT"},
            day_frame=df,
            all_candidates=[cool_indoor, cool_cafe],
            used_ids=set(),
            pinned_ids={"PLD-LUNCH"},
            stay_coords=stay_coords,
        )
        post_lunch_stop = out_places[1]
        self.assertTrue(
            sm.place_is_post_lunch_friendly(post_lunch_stop),
            f"13:00-15:00 slot must swap to is_post_lunch_friendly=True, got {post_lunch_stop['place_id']}",
        )
        self.assertTrue(
            any(iv["rule"] == "POST_LUNCH_DIP" for iv in trace["interventions"]),
            f"Expected POST_LUNCH_DIP swap intervention, got {trace['interventions']}",
        )

    def test_05_rule4_sleep_debt_guard_blocks_early_morning_and_pushes_next_day_after_0930(self):
        # Day 1 ends with a pinned cocktail bar (22:00–23:55, venue_purpose='nightlife', alcohol_served=True)
        # Even when user asks for cloud_hunting / sunrise:
        # Day 2 MUST start AFTER 09:30 AM and MUST NOT contain any `early_morning` activity!
        res = self.client.post(
            "/api/v3/trips/generate",
            headers=self.headers,
            json={
                "destination_id": "dalat",
                "start_date": "2027-10-01",
                "end_date": "2027-10-03",
                "arrival_time": "10:00",
                "departure_time": "17:00",
                "transport_mode": "LOCAL_ONLY",
                "travel_group": "SOLO",
                "pace": "BALANCED",
                "interests": ["cloud_hunting", "sunrise", "nightlife", "nature", "food"],
                "must_include_place_ids": ["DL-CF-104"],  # LOCO Cocktail Bar Dalat
                "must_visit_days": {"DL-CF-104": 1},
            },
        )
        self.assertEqual(res.status_code, 201, res.text)
        trip = res.json()["trip"]
        day1 = trip["days"][0]
        day2 = trip["days"][1]
        cat_map = tstore.catalog_by_id(self.user_id)

        # Verify Day 1 indeed ended with nightlife bar after 22:30
        day1_bar = next((it for it in day1["items"] if it.get("place_id") == "DL-CF-104"), None)
        self.assertIsNotNone(day1_bar, "Pinned cocktail bar must be on Day 1")
        assert day1_bar is not None
        self.assertGreater(planner.to_min(day1_bar["end_time"]), planner.to_min("22:30"))

        # Verify Rule 4 on Day 2: first activity starts AFTER 09:30 AM & ZERO `early_morning` stops on Day 2!
        day2_stops = [
            it for it in day2["items"]
            if it["item_type"] not in ("STAY", "TRANSPORT", "NOTE")
            and not planner.is_return_to_stay_item(it)
        ]
        self.assertGreaterEqual(len(day2_stops), 2)
        first_start_m = planner.to_min(day2_stops[0]["start_time"])
        self.assertGreater(
            first_start_m,
            planner.to_min("09:30"),
            f"Rule 4 Sleep Debt Guard must push Day 2 start post-09:30 AM, got {day2_stops[0]['start_time']} ({day2_stops[0]['title']})",
        )
        for it in day2_stops:
            pl = cat_map.get(it.get("place_id") or "")
            if pl:
                self.assertFalse(
                    sm.place_has_early_morning_tag(pl),
                    f"Rule 4 Sleep Debt Guard must block early_morning spot on Day 2, found {pl['name']} ({pl['best_time_tags']})",
                )

    def test_06_rule5_social_battery_balance_prioritizes_peaceful_nature_after_crowded_night(self):
        # Day 1 night has `vibe_tag == "crowded"` (Chợ Đêm Đà Lạt, DL-FD-010)
        cat_map = tstore.catalog_by_id(self.user_id)
        night_market_item = {
            "item_id": "nm-1",
            "place_id": "DL-FD-010",
            "item_type": "FOOD",
            "title": "Chợ Đêm Đà Lạt · Khu Ẩm Thực",
            "start_time": "19:30",
            "end_time": "21:00",
            "status": "PLANNED",
        }
        carryover = sm.evaluate_day_carryover([night_market_item], cat_map)
        self.assertTrue(carryover["had_crowded_prev_night"])
        self.assertTrue(carryover["prefer_peaceful_nature_morning"])
        self.assertFalse(carryover["sleep_debt_triggered"])  # Ended at 21:00, not nightlife

        # On Day 2 morning with `prefer_peaceful_nature_morning=True`:
        # Given a crowded plaza vs a peaceful pine forest walk (equidistant), peaceful/nature MUST go first in morning!
        stay_coords = (11.9400, 108.4380)
        crowded_spot = tstore._normalize_place({
            "place_id": "SB-CROWDED",
            "name": "Quảng Trường Đông Đúc Trung Tâm",
            "category": "SIGHTSEEING",
            "zone_id": "city_center",
            "lat": 11.9415,
            "lng": 108.4395,
            "venue_purpose": "attraction",
            "energy_cost": -15,
            "vibe_tag": "crowded",
            "operating_hours": {"open": "07:00", "close": "20:00"},
            "min_duration_mins": 60,
            "max_duration_mins": 75,
        })
        peaceful_forest = tstore._normalize_place({
            "place_id": "SB-NATURE",
            "name": "Rừng Thông Yên Tĩnh & Suối Nhỏ",
            "category": "SIGHTSEEING",
            "zone_id": "city_center",
            "lat": 11.9416,
            "lng": 108.4396,
            "venue_purpose": "attraction",
            "energy_cost": -15,
            "vibe_tag": "nature",
            "operating_hours": {"open": "07:00", "close": "20:00"},
            "min_duration_mins": 60,
            "max_duration_mins": 75,
        })
        lunch = tstore._normalize_place({
            "place_id": "SB-LUNCH",
            "name": "Quán Chay Yên Tĩnh",
            "category": "FOOD",
            "zone_id": "city_center",
            "lat": 11.9414,
            "lng": 108.4394,
            "venue_purpose": "food",
            "energy_cost": 30,
            "vibe_tag": "peaceful",
            "operating_hours": {"open": "10:00", "close": "21:00"},
            "min_duration_mins": 50,
            "max_duration_mins": 60,
        })
        df = {
            "day_number": 2,
            "day_kind": "FULL",
            "zone_key": "DALAT_CENTER",
            "day_start_m": planner.to_min("08:30"),
            "day_end_m": planner.to_min("18:30"),
            "temp_max_c": 22.0,
            "midday_temp_c": 22.0,
            "rain_prob_pct": 10,
            "morning_rain_prob_pct": 10,
            "midday_rain_prob_pct": 10,
            "afternoon_rain_prob_pct": 10,
            "evening_rain_prob_pct": 10,
            "peak_heat_risk": False,
        }
        sm.apply_carryover_to_day_frame(df, carryover)
        self.assertTrue(df["prefer_peaceful_nature_morning"])

        ordered, _ = planner._order_day_places_contextually(
            places=[crowded_spot, lunch, peaceful_forest],
            day_frame=df,
            stay_coords=stay_coords,
            pinned_ids={"SB-CROWDED", "SB-NATURE", "SB-LUNCH"},
        )
        ids = [p["place_id"] for p in ordered]
        self.assertEqual(
            ids[0],
            "SB-NATURE",
            f"Rule 5 Social Battery Balance must place peaceful/nature stop first on morning after crowded night: {ids}",
        )

    def test_07_rule3_post_lunch_dip_never_creates_back_to_back_cafes(self):
        # Regression for CI failure: Post-Lunch Dip swap must NOT replace an attraction next to an existing
        # cafe with a second cafe (e.g. Gió Cầu Đất Coffee -> Ông Bà Ba Garden Cafe).
        stay_coords = (11.9400, 108.4380)
        lunch = tstore._normalize_place({
            "place_id": "NB-LUNCH",
            "name": "Cơm Trưa Cầu Đất",
            "category": "FOOD",
            "zone_id": "cau_dat",
            "lat": 11.8800,
            "lng": 108.5600,
            "venue_purpose": "food",
            "energy_cost": 30,
            "operating_hours": {"open": "09:00", "close": "21:00"},
            "min_duration_mins": 50,
            "max_duration_mins": 60,
        })
        hot_outdoor = tstore._normalize_place({
            "place_id": "NB-OUTDOOR",
            "name": "Samten Hills Ngoài Trời",
            "category": "SIGHTSEEING",
            "zone_id": "cau_dat",
            "lat": 11.8820,
            "lng": 108.5620,
            "venue_purpose": "attraction",
            "energy_cost": -25,
            "is_post_lunch_friendly": False,
            "indoor_outdoor": "outdoor",
            "operating_hours": {"open": "07:00", "close": "17:30"},
            "min_duration_mins": 60,
            "max_duration_mins": 90,
        })
        existing_cafe = tstore._normalize_place({
            "place_id": "NB-CAFE-EXIST",
            "name": "Ông Bà Ba Garden Cafe",
            "category": "CAFE",
            "zone_id": "cau_dat",
            "lat": 11.8830,
            "lng": 108.5630,
            "venue_purpose": "cafe",
            "energy_cost": 15,
            "is_post_lunch_friendly": True,
            "operating_hours": {"open": "08:00", "close": "21:00"},
            "min_duration_mins": 50,
            "max_duration_mins": 60,
        })
        cand_cafe = tstore._normalize_place({
            "place_id": "NB-CAFE-CAND",
            "name": "Gió Cầu Đất Coffee",
            "category": "CAFE",
            "zone_id": "cau_dat",
            "lat": 11.8810,
            "lng": 108.5610,
            "venue_purpose": "cafe",
            "energy_cost": 15,
            "is_post_lunch_friendly": True,
            "rating": 4.9,
            "operating_hours": {"open": "06:00", "close": "21:00"},
            "min_duration_mins": 50,
            "max_duration_mins": 60,
        })
        cand_indoor = tstore._normalize_place({
            "place_id": "NB-INDOOR-MUSEUM",
            "name": "Bảo Tàng Trà Cầu Đất",
            "category": "SIGHTSEEING",
            "zone_id": "cau_dat",
            "lat": 11.8815,
            "lng": 108.5615,
            "venue_purpose": "attraction",
            "energy_cost": -10,
            "is_post_lunch_friendly": True,
            "indoor_outdoor": "indoor",
            "rain_friendly": True,
            "rating": 4.6,
            "operating_hours": {"open": "07:30", "close": "17:30"},
            "min_duration_mins": 45,
            "max_duration_mins": 65,
        })
        df = {
            "day_number": 2,
            "day_kind": "FULL",
            "zone_key": "DALAT_CAUDAT",
            "day_start_m": planner.to_min("11:30"),
            "day_end_m": planner.to_min("19:00"),
            "rain_prob_pct": 10,
            "afternoon_rain_prob_pct": 10,
        }

        # Case A: Existing cafe immediately AFTER the 13:00-15:00 slot -> must pick calm indoor museum, NOT second cafe
        out_a, _, _ = sm.enforce_day_state_machine(
            ordered_places=[lunch, hot_outdoor, existing_cafe],
            slot_roles={"NB-LUNCH": "LUNCH", "NB-OUTDOOR": "AFTERNOON_SIGHT", "NB-CAFE-EXIST": "CAFE"},
            day_frame=df,
            all_candidates=[cand_cafe, cand_indoor],
            used_ids=set(),
            pinned_ids={"NB-LUNCH"},
            stay_coords=stay_coords,
        )
        self.assertEqual(out_a[1]["place_id"], "NB-INDOOR-MUSEUM")
        for a, b in zip(out_a, out_a[1:]):
            self.assertFalse(sm._is_non_bar_cafe(a) and sm._is_non_bar_cafe(b))

        # Case B: Existing cafe immediately BEFORE the 13:00-15:00 slot and ONLY a cafe candidate exists -> skip swap
        out_b, _, _ = sm.enforce_day_state_machine(
            ordered_places=[lunch, existing_cafe, hot_outdoor],
            slot_roles={"NB-LUNCH": "LUNCH", "NB-CAFE-EXIST": "CAFE", "NB-OUTDOOR": "AFTERNOON_SIGHT"},
            day_frame=df,
            all_candidates=[cand_cafe],
            used_ids=set(),
            pinned_ids={"NB-LUNCH"},
            stay_coords=stay_coords,
        )
        for a, b in zip(out_b, out_b[1:]):
            self.assertFalse(sm._is_non_bar_cafe(a) and sm._is_non_bar_cafe(b))

    def test_08_state_machine_never_inserts_duplicate_lunch_via_rules_1_2_or_3(self):
        """Regression test (Option A + B): Rules 1 (Stamina), 2 (Hunger Guard), and 3 (Post-Lunch Dip)
        must never auto-insert a second LUNCH restaurant when a lunch is already eaten or upcoming.
        """
        stay_coords = (11.9400, 108.4380)
        sunrise = tstore._normalize_place({
            "place_id": "DL-SUNRISE-SM",
            "name": "Đồi Săn Mây Cầu Đất",
            "category": "SIGHTSEEING",
            "zone_id": "cau_dat",
            "lat": 11.8800,
            "lng": 108.5600,
            "venue_purpose": "attraction",
            "energy_cost": -40,
            "best_time_tags": ["early_morning", "morning"],
            "time_of_day_tags": ["early_morning", "morning"],
            "operating_hours": {"open": "05:00", "close": "17:00"},
            "min_duration_mins": 90,
            "max_duration_mins": 110,
        })
        morning_trek = tstore._normalize_place({
            "place_id": "DL-TREK-SM",
            "name": "Chinh Phục Đồi Thông",
            "category": "SIGHTSEEING",
            "zone_id": "cau_dat",
            "lat": 11.8810,
            "lng": 108.5610,
            "venue_purpose": "attraction",
            "energy_cost": -35,
            "is_post_lunch_friendly": False,
            "operating_hours": {"open": "07:00", "close": "17:00"},
            "min_duration_mins": 90,
            "max_duration_mins": 110,
        })
        existing_lunch = tstore._normalize_place({
            "place_id": "DL-LUNCH-ORIG",
            "name": "Cơm Niêu Cầu Đất",
            "category": "FOOD",
            "zone_id": "cau_dat",
            "lat": 11.8820,
            "lng": 108.5620,
            "venue_purpose": "food",
            "meal_roles": ["LUNCH"],
            "energy_cost": 30,
            "is_post_lunch_friendly": True,
            "operating_hours": {"open": "10:00", "close": "15:00"},
            "min_duration_mins": 50,
            "max_duration_mins": 60,
        })
        afternoon_outdoor = tstore._normalize_place({
            "place_id": "DL-PM-OUTDOOR",
            "name": "Dạo Đồi Hoa Ngoài Trời",
            "category": "SIGHTSEEING",
            "zone_id": "cau_dat",
            "lat": 11.8830,
            "lng": 108.5630,
            "venue_purpose": "attraction",
            "energy_cost": -20,
            "is_post_lunch_friendly": False,
            "operating_hours": {"open": "07:00", "close": "17:30"},
            "min_duration_mins": 60,
            "max_duration_mins": 75,
        })
        extra_lunch_cand = tstore._normalize_place({
            "place_id": "DL-LUNCH-DUP",
            "name": "Cơm Tấm Thôn Quê",
            "category": "FOOD",
            "zone_id": "cau_dat",
            "lat": 11.8815,
            "lng": 108.5615,
            "venue_purpose": "food",
            "meal_roles": ["LUNCH", "DINNER"],
            "energy_cost": 30,
            "is_post_lunch_friendly": True,
            "rating": 4.9,
            "operating_hours": {"open": "09:00", "close": "21:00"},
            "min_duration_mins": 45,
            "max_duration_mins": 60,
        })
        calm_museum = tstore._normalize_place({
            "place_id": "DL-MUSEUM-REC",
            "name": "Bảo Tàng Trà Trong Nhà",
            "category": "SIGHTSEEING",
            "zone_id": "cau_dat",
            "lat": 11.8822,
            "lng": 108.5622,
            "venue_purpose": "attraction",
            "energy_cost": -10,
            "is_post_lunch_friendly": True,
            "indoor_outdoor": "indoor",
            "rain_friendly": True,
            "rating": 4.7,
            "operating_hours": {"open": "07:30", "close": "17:30"},
            "min_duration_mins": 45,
            "max_duration_mins": 60,
        })
        existing_cafe = tstore._normalize_place({
            "place_id": "DL-CAFE-ONE",
            "name": "Cà Phê Đồi Chè",
            "category": "CAFE",
            "zone_id": "cau_dat",
            "lat": 11.8825,
            "lng": 108.5625,
            "venue_purpose": "cafe",
            "energy_cost": 15,
            "is_post_lunch_friendly": True,
            "rating": 4.8,
            "operating_hours": {"open": "07:00", "close": "20:00"},
            "min_duration_mins": 45,
            "max_duration_mins": 60,
        })

        df = {
            "day_number": 2,
            "day_kind": "FULL",
            "zone_key": "DALAT_CAUDAT",
            "day_start_m": planner.to_min("08:30"),
            "day_end_m": planner.to_min("20:30"),
            "rain_prob_pct": 10,
            "afternoon_rain_prob_pct": 10,
        }

        out_places, out_roles, _ = sm.enforce_day_state_machine(
            ordered_places=[sunrise, morning_trek, existing_lunch, existing_cafe, afternoon_outdoor],
            slot_roles={
                "DL-SUNRISE-SM": "SUNRISE",
                "DL-TREK-SM": "MORNING_SIGHT",
                "DL-LUNCH-ORIG": "LUNCH",
                "DL-CAFE-ONE": "CAFE",
                "DL-PM-OUTDOOR": "AFTERNOON_SIGHT",
            },
            day_frame=df,
            all_candidates=[extra_lunch_cand, calm_museum],
            used_ids=set(),
            pinned_ids={"DL-LUNCH-ORIG"},
            stay_coords=stay_coords,
        )
        lunch_foods = [
            p for p in out_places
            if sm._is_main_meal_food(p) and out_roles.get(p["place_id"]) == "LUNCH"
        ]
        self.assertEqual(
            len(lunch_foods),
            1,
            f"Must keep exactly 1 LUNCH main meal, got {[p['name'] for p in lunch_foods]}",
        )
        self.assertNotIn("DL-LUNCH-DUP", [p["place_id"] for p in out_places])


if __name__ == "__main__":
    unittest.main()
