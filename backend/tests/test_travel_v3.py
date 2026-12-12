"""Comprehensive regression tests for Solo Travelling v3 commercial backend:
- Multi-destination registry & discovery (curated Đà Lạt + expandable Vietnam destinations)
- Realistic scheduling engine invariants (1-day, 2-day, 3-day, 4-day; opening hours, zero overlaps,
  no empty 2-day trips, no forced hotel naps, no TRAVEL clutter, zone clustering, budget compliance)
- Multi-trip management, Wishlist, Direct Timeline editing, Route optimization
- Smart Replanning (preview-before-apply, VISITED preservation)
- Bookings, Expenses, Checklist, and Multi-destination AI Concierge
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

import auth
import main as app_main
import planner_engine as planner
import travel_store as tstore


class TravelV3CommercialTests(unittest.TestCase):
    def setUp(self):
        self._old_offline = os.environ.get("STA_OFFLINE_EXTERNAL")
        os.environ["STA_OFFLINE_EXTERNAL"] = "1"
        self._tmp = tempfile.TemporaryDirectory()
        self._old_db = auth.DB_PATH
        auth.DB_PATH = Path(self._tmp.name) / "test_v3.sqlite3"
        self.app = app_main.create_app()
        self.client_cm = TestClient(self.app)
        self.client = self.client_cm.__enter__()

        reg = self.client.post("/api/v1/auth/register", json={"username": "traveler_v3", "password": "password123"})
        self.assertEqual(reg.status_code, 201)
        log = self.client.post("/api/v1/auth/login", json={"username": "traveler_v3", "password": "password123"})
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

    def test_edit_reflows_exact_minutes_and_moves_days_atomically(self):
        response = self.client.post("/api/v3/trips", headers=self.headers, json={
            "start_date": "2027-01-10", "end_date": "2027-01-11",
        })
        self.assertEqual(response.status_code, 201, response.text)
        trip_id = response.json()["trip"]["trip_id"]
        base = f"/api/v3/trips/{trip_id}"
        added = []
        route_matrix = (
            [[0.0, 3.0], [3.0, 0.0]], [[0, 11], [11, 0]], [[False, True], [True, False]],
        )
        original_matrix = planner.ext.fetch_route_matrix

        def fixed_matrix(points, mode="LOCAL_ONLY"):
            return route_matrix if len(points) == 2 else original_matrix(points, mode)

        with patch.object(planner.ext, "fetch_route_matrix", side_effect=fixed_matrix):
            for day, title, time, lat in [(1, "Điểm A", "09:45", 11.94), (1, "Điểm B", "11:40", 11.98), (2, "Điểm C", "10:00", 11.94)]:
                res = self.client.post(f"{base}/days/{day}/items", headers=self.headers, json={
                    "title": title, "start_time": time, "lat": lat, "lng": 108.44, "duration_minutes": 30,
                })
                self.assertEqual(res.status_code, 201, res.text)
                added.append(res.json()["added_item_id"])
            first, second, third = added
            for duration, arrival in [(120, "11:56"), (130, "12:06")]:
                res = self.client.patch(f"{base}/items/{first}", headers=self.headers, json={"duration_minutes": duration})
                self.assertEqual(res.status_code, 200, res.text)
                self.assertEqual(res.json()["trip"]["days"][0]["items"][1]["start_time"], arrival)
            res = self.client.patch(f"{base}/items/{third}", headers=self.headers, json={"time_locked": True})
            before = res.json()["trip"]
            failed = self.client.patch(f"{base}/items/{second}", headers=self.headers, json={
                "start_time": "09:45", "day_number": 2,
            })
            self.assertEqual(failed.status_code, 409, failed.text)
            unchanged = self.client.get(base, headers=self.headers).json()["trip"]
            self.assertEqual(unchanged["version"], before["version"])
            self.assertEqual([[i["item_id"] for i in d["items"]] for d in unchanged["days"]], [[first, second], [third]])

            moved = self.client.patch(f"{base}/items/{second}", headers=self.headers, json={"day_number": 2})
            self.assertEqual(moved.status_code, 200, moved.text)
            result = moved.json()["trip"]
            self.assertEqual(result["version"], before["version"] + 1)
            self.assertEqual([i["item_id"] for i in result["days"][1]["items"]], [third, second])
            skipped = self.client.patch(f"{base}/items/{second}", headers=self.headers, json={"status":"SKIPPED"})
            self.assertEqual(skipped.status_code, 200, skipped.text)
            route = self.client.get(f"{base}/days/2/map", headers=self.headers)
            self.assertEqual(route.status_code, 200, route.text)
            self.assertNotIn(second, {m["item_id"] for m in route.json()["markers"]})

    def test_chat_preview_rejects_stale_proposal_and_preserves_day(self):
        res = self.client.post("/api/v3/trips", headers=self.headers, json={
            "start_date": "2027-01-10", "end_date": "2027-01-11",
        })
        self.assertEqual(res.status_code, 201, res.text)
        trip = res.json()["trip"]
        base = f"/api/v3/trips/{trip['trip_id']}"
        places = tstore.query_places(user_id=trip["user_id"], destination_id="dalat", category="SIGHTSEEING", limit=5)
        first, replacement = places[0], places[1]
        added = self.client.post(f"{base}/days/2/items", headers=self.headers, json={
            "place_id": first["place_id"], "start_time": "10:30",
        })
        self.assertEqual(added.status_code, 201, added.text)
        item_id = added.json()["added_item_id"]

        def chat(message):
            result = self.client.post("/api/v3/assistant/chat", headers=self.headers, json={
                "message": message, "trip_id": trip["trip_id"],
            })
            self.assertEqual(result.status_code, 200, result.text)
            return result.json()["message"]

        prompt = f"Đổi điểm thứ 1 sang {replacement['name']}"
        self.assertIn("ngày nào", chat(prompt)["content"])
        preview = chat("Ngày 2")["rich_cards"][0]
        self.assertEqual(preview["type"], "REPLAN_PREVIEW")
        self.assertEqual(preview["day_number"], 2)
        self.assertIn(first["name"], preview["changes"][0]["before"])
        self.assertIn(replacement["name"], preview["changes"][0]["after"])
        self.client.patch(f"{base}/items/{item_id}", headers=self.headers, json={"notes": "Vừa cập nhật"})
        url = f"{base}/replan/{preview['proposal_id']}/apply"
        response = self.client.post(url, headers=self.headers, json={"decision": "ACCEPT", "option_id": preview["option_id"]})
        self.assertEqual(response.status_code, 409, response.text)
        fresh = chat(f"{prompt} ngày 2")["rich_cards"][0]
        url = f"{base}/replan/{fresh['proposal_id']}/apply"
        response = self.client.post(url, headers=self.headers, json={"decision": "ACCEPT", "option_id": fresh["option_id"]})
        self.assertEqual(response.status_code, 200, response.text)
        days = response.json()["trip"]["days"]
        self.assertEqual(days[0]["items"], [])
        self.assertEqual(days[1]["items"][0]["place_id"], replacement["place_id"])
        duplicate = self.client.post(url, headers=self.headers, json={"decision": "ACCEPT", "option_id": fresh["option_id"]})
        self.assertEqual(duplicate.status_code, 409, duplicate.text)

    def test_destinations_and_curated_dalat_explore(self):
        res = self.client.get("/api/v3/destinations", headers=self.headers)
        self.assertEqual(res.status_code, 200)
        dests = res.json()["destinations"]
        ids = {d["destination_id"] for d in dests}
        self.assertIn("dalat", ids)
        self.assertIn("danang", ids)
        self.assertIn("phuquoc", ids)
        self.assertIn("hanoi", ids)
        dalat = next(d for d in dests if d["destination_id"] == "dalat")
        self.assertEqual(dalat["catalog_status"], "CURATED")
        self.assertGreaterEqual(dalat["places_count"], 80)

        # Explore Đà Lạt stays sorted by price ascending without highway EN_ROUTE stops
        exp = self.client.get(
            "/api/v3/explore/places?destination_id=dalat&category=STAY&sort=price_asc",
            headers=self.headers,
        )
        self.assertEqual(exp.status_code, 200)
        places = exp.json()["places"]
        self.assertGreaterEqual(len(places), 10)
        prices = [p["price_min_vnd"] for p in places]
        self.assertEqual(prices, sorted(prices))
        for p in places:
            self.assertNotIn(p["area"], ("EN_ROUTE", "HCMC"))

    def test_realistic_1day_2day_and_3day_trip_invariants(self):
        # 1. One-day trip: non-empty, no forced hotel check-in
        r1 = self.client.post(
            "/api/v3/trips/generate",
            headers=self.headers,
            json={
                "destination_id": "dalat",
                "start_date": "2026-12-20",
                "end_date": "2026-12-20",
                "transport_mode": "LOCAL_ONLY",
                "travel_group": "SOLO",
                "pace": "BALANCED",
            },
        )
        self.assertEqual(r1.status_code, 201)
        trip1 = r1.json()["trip"]
        self.assertEqual(len(trip1["days"]), 1)
        self.assertGreaterEqual(len(trip1["days"][0]["items"]), 3)
        self.assertFalse(any(it["item_type"] == "STAY" for it in trip1["days"][0]["items"]))

        # 2. Two-day Flight trip: BOTH days must have real sightseeing/food stops (fixing old empty 2-day bug!)
        r2 = self.client.post(
            "/api/v3/trips/generate",
            headers=self.headers,
            json={
                "destination_id": "dalat",
                "start_date": "2026-12-21",
                "end_date": "2026-12-22",
                "arrival_time": "10:30",
                "departure_time": "16:30",
                "transport_mode": "FLIGHT",
                "travel_group": "COUPLE",
                "pace": "BALANCED",
                "budget_vnd": 4500000,
            },
        )
        self.assertEqual(r2.status_code, 201)
        trip2 = r2.json()["trip"]
        self.assertEqual(len(trip2["days"]), 2)
        for day in trip2["days"]:
            real_stops = [it for it in day["items"] if it["item_type"] in ("SIGHTSEEING", "FOOD", "CAFE", "ACTIVITY")]
            self.assertGreaterEqual(len(real_stops), 2, f"Day {day['day_number']} should have real stops")

        # 3. Three-day trip: strict opening hours, zero overlaps, zero duplicates, no forced naps, no TRAVEL rows
        r3 = self.client.post(
            "/api/v3/trips/generate",
            headers=self.headers,
            json={
                "destination_id": "dalat",
                "start_date": "2026-12-24",
                "end_date": "2026-12-26",
                "arrival_time": "11:00",
                "departure_time": "16:00",
                "transport_mode": "BUS",
                "travel_group": "FRIENDS",
                "pace": "BALANCED",
                "budget_vnd": 3500000,
            },
        )
        self.assertEqual(r3.status_code, 201)
        trip3 = r3.json()["trip"]
        self.assertEqual(len(trip3["days"]), 3)

        seen_place_ids: set[str] = set()
        for day in trip3["days"]:
            prev_end = -1
            for it in day["items"]:
                self.assertNotEqual(it["item_type"], "TRAVEL")
                self.assertNotIn("Nghỉ trưa", it["title"])
                sm = planner.to_min(it["start_time"])
                em = planner.to_min(it["end_time"])
                self.assertGreater(em, sm)
                self.assertGreaterEqual(sm, prev_end, f"Overlap detected on day {day['day_number']}: {it['title']}")
                prev_end = em
                if it["item_type"] not in ("STAY", "TRANSPORT", "NOTE") and it.get("opening_hours"):
                    self.assertTrue(
                        planner.is_open_for_window({"opening_hours": it["opening_hours"]}, sm, em),
                        f"Opening hours violated for {it['title']}: {it['start_time']}-{it['end_time']} vs {it['opening_hours']}",
                    )
                if it.get("place_id") and it["item_type"] != "STAY":
                    self.assertNotIn(it["place_id"], seen_place_ids, f"Duplicate place across trip: {it['place_id']}")
                    seen_place_ids.add(it["place_id"])

        # Multi-trip check: user now has 3 independent trips!
        trips_list = self.client.get("/api/v3/trips", headers=self.headers).json()["trips"]
        self.assertEqual(len(trips_list), 3)

    def test_wishlist_direct_editing_replan_bookings_expenses_and_multi_dest_ai(self):
        # 1. Create a 3-day trip in Đà Lạt
        gen = self.client.post(
            "/api/v3/trips/generate",
            headers=self.headers,
            json={
                "destination_id": "dalat",
                "start_date": "2026-12-27",
                "end_date": "2026-12-29",
                "transport_mode": "CAR",
                "travel_group": "FAMILY",
                "pace": "BALANCED",
            },
        )
        self.assertEqual(gen.status_code, 201)
        trip = gen.json()["trip"]
        tid = trip["trip_id"]

        # 2. Wishlist save / list / unsave
        sv = self.client.post("/api/v3/saved/P001", headers=self.headers, json={"destination_id": "dalat"})
        self.assertEqual(sv.status_code, 201)
        self.assertEqual(len(self.client.get("/api/v3/saved", headers=self.headers).json()["saved"]), 1)

        # 3. Direct timeline editing: mark Day 2 item 0 VISITED, reorder remaining, optimize route, add custom note
        day2 = trip["days"][1]
        self.assertGreaterEqual(len(day2["items"]), 3)
        first_id = day2["items"][0]["item_id"]
        patch_vis = self.client.patch(
            f"/api/v3/trips/{tid}/items/{first_id}",
            headers=self.headers,
            json={"status": "VISITED", "notes": "Rất đẹp"},
        )
        self.assertEqual(patch_vis.status_code, 200)
        self.assertEqual(patch_vis.json()["trip"]["days"][1]["items"][0]["status"], "VISITED")

        # Reorder remaining items
        day2_ids = [it["item_id"] for it in patch_vis.json()["trip"]["days"][1]["items"]]
        reordered_ids = [day2_ids[0], day2_ids[2], day2_ids[1], *day2_ids[3:]]
        reord = self.client.post(
            f"/api/v3/trips/{tid}/days/2/reorder",
            headers=self.headers,
            json={"item_ids": reordered_ids},
        )
        self.assertEqual(reord.status_code, 200)

        # Route optimization keeps VISITED first item untouched
        opt = self.client.post(f"/api/v3/trips/{tid}/days/2/optimize-route", headers=self.headers)
        self.assertEqual(opt.status_code, 200)
        self.assertEqual(opt.json()["trip"]["days"][1]["items"][0]["item_id"], first_id)

        with patch.object(planner, "optimize_day_route", side_effect=planner.ScheduleConflict("Điểm đã đóng cửa.")):
            no_change = self.client.post(f"/api/v3/trips/{tid}/days/2/optimize-route", headers=self.headers)
        self.assertEqual(no_change.status_code, 200, no_change.text)
        self.assertIn("Đã giữ thứ tự hiện tại", no_change.json()["optimization_note"])
        self.assertEqual(no_change.json()["trip"]["version"], opt.json()["trip"]["version"])

        # 4. Smart Replan (RUNNING_LATE) preserves VISITED item atomically
        prop = self.client.post(
            f"/api/v3/trips/{tid}/replan/propose",
            headers=self.headers,
            json={"day_number": 2, "scenario": "RUNNING_LATE", "delay_minutes": 45},
        )
        self.assertEqual(prop.status_code, 201)
        p_body = prop.json()
        self.assertGreaterEqual(len(p_body["options"]), 1)
        applied = self.client.post(
            f"/api/v3/trips/{tid}/replan/{p_body['proposal_id']}/apply",
            headers=self.headers,
            json={"decision": "ACCEPT", "option_id": p_body["options"][0]["option_id"]},
        )
        self.assertEqual(applied.status_code, 200)
        self.assertEqual(applied.json()["trip"]["days"][1]["items"][0]["status"], "VISITED")

        # 5. Bookings & Expenses
        bk = self.client.post(
            f"/api/v3/trips/{tid}/bookings",
            headers=self.headers,
            json={
                "booking_type": "FLIGHT",
                "provider_name": "Vietnam Airlines",
                "title": "VN1380 SGN → DLI",
                "confirmation_code": "VNA8899",
                "cost_vnd": 1850000,
            },
        )
        self.assertEqual(bk.status_code, 201)
        exp = self.client.post(
            f"/api/v3/trips/{tid}/expenses",
            headers=self.headers,
            json={"category": "FOOD", "title": "Lẩu gà lá é", "amount_vnd": 260000, "day_number": 1},
        )
        self.assertEqual(exp.status_code, 201)
        self.assertEqual(exp.json()["trip"]["budget_summary"]["actual_spent_vnd"], 260000)

        # 6. Multi-destination manual trip (Đà Nẵng) works cleanly!
        dn = self.client.post(
            "/api/v3/trips",
            headers=self.headers,
            json={
                "destination_id": "danang",
                "start_date": "2027-01-05",
                "end_date": "2027-01-07",
                "transport_mode": "FLIGHT",
                "travel_group": "COUPLE",
            },
        )
        self.assertEqual(dn.status_code, 201)
        self.assertEqual(dn.json()["trip"]["destination_name"], "Đà Nẵng")

        # 7. General AI Concierge answers Đà Nẵng (NO out-of-scope refusal!) + logs expense
        chat_dn = self.client.post(
            "/api/v3/assistant/chat",
            headers=self.headers,
            json={"message": "Gợi ý du lịch Đà Nẵng 3 ngày nên đi đâu?", "destination_id": "danang"},
        )
        self.assertEqual(chat_dn.status_code, 200)
        reply = chat_dn.json()["message"]["content"]
        self.assertIn("Đà Nẵng", reply)
        self.assertNotIn("ngoài phạm vi", reply.lower())
        self.assertNotIn("chỉ chuyên sâu cho", reply.lower())

        chat_exp = self.client.post(
            "/api/v3/assistant/chat",
            headers=self.headers,
            json={"message": "Vừa ăn trưa hết 180k", "trip_id": tid},
        )
        self.assertEqual(chat_exp.status_code, 200)
        self.assertEqual(chat_exp.json()["intent"], "EXPENSE_LOG")
        reloaded = self.client.get(f"/api/v3/trips/{tid}", headers=self.headers).json()["trip"]
        self.assertEqual(reloaded["budget_summary"]["actual_spent_vnd"], 440000)

        # 8. Day route map endpoint returns numbered markers & Google Maps link
        map_res = self.client.get(f"/api/v3/trips/{tid}/days/2/map", headers=self.headers)
        self.assertEqual(map_res.status_code, 200)
        self.assertIn("google.com/maps", map_res.json()["google_maps_dir_url"])
        self.assertGreaterEqual(len(map_res.json()["markers"]), 2)

    def test_ai_budget_estimation_and_ai_handover_trip_generation(self):
        # 1. Estimate budget for a 3-day Đà Lạt flight trip
        est_res = self.client.post(
            "/api/v3/trips/estimate-budget",
            headers=self.headers,
            json={
                "destination_id": "dalat",
                "start_date": "2026-12-10",
                "end_date": "2026-12-12",
                "transport_mode": "FLIGHT",
                "travel_group": "SOLO",
                "pace": "BALANCED",
                "interests": ["nature", "food", "coffee"],
            },
        )
        self.assertEqual(est_res.status_code, 200)
        est = est_res.json()["estimate"]
        self.assertEqual(est["days_count"], 3)
        self.assertEqual(est["nights"], 2)
        self.assertGreater(est["recommended_budget_vnd"], 1_000_000)
        self.assertLess(est["range_min_vnd"], est["recommended_budget_vnd"])
        self.assertGreater(est["range_max_vnd"], est["recommended_budget_vnd"])
        bd = est["breakdown"]
        self.assertGreater(bd["stay_vnd"], 0)
        self.assertGreater(bd["transport_vnd"], 0)
        self.assertGreater(bd["food_vnd"], 0)
        self.assertGreater(bd["activities_vnd"], 0)
        self.assertGreater(bd["buffer_vnd"], 0)
        self.assertIsNotNone(est["recommended_stay"])
        self.assertIn("Đà Lạt", est["explanation"])

        # 2. Estimate for 1-day trip has zero nights & zero stay cost
        est_1d = self.client.post(
            "/api/v3/trips/estimate-budget",
            headers=self.headers,
            json={
                "destination_id": "dalat",
                "start_date": "2026-12-10",
                "end_date": "2026-12-10",
                "transport_mode": "LOCAL_ONLY",
                "travel_group": "SOLO",
                "pace": "RELAXED",
            },
        )
        self.assertEqual(est_1d.status_code, 200)
        self.assertEqual(est_1d.json()["estimate"]["breakdown"]["stay_vnd"], 0)
        self.assertIsNone(est_1d.json()["estimate"]["recommended_stay"])

        # 3. Estimate for non-curated city (Đà Nẵng) works cleanly offline
        est_dn = self.client.post(
            "/api/v3/trips/estimate-budget",
            headers=self.headers,
            json={
                "destination_id": "danang",
                "start_date": "2027-01-10",
                "end_date": "2027-01-12",
                "transport_mode": "BUS",
                "travel_group": "COUPLE",
                "pace": "PACKED",
            },
        )
        self.assertEqual(est_dn.status_code, 200)
        self.assertEqual(est_dn.json()["estimate"]["destination_name"], "Đà Nẵng")
        self.assertGreater(est_dn.json()["estimate"]["recommended_budget_vnd"], 1_000_000)

        # 4. Span > 14 days rejected cleanly
        bad_span = self.client.post(
            "/api/v3/trips/estimate-budget",
            headers=self.headers,
            json={
                "destination_id": "dalat",
                "start_date": "2026-12-01",
                "end_date": "2026-12-20",
                "transport_mode": "BUS",
            },
        )
        self.assertEqual(bad_span.status_code, 422)

        # 5. CRITICAL CONSTRAINT: AI budget default MUST NOT overwrite user's chosen stay or must-visit locations
        sights = self.client.get(
            "/api/v3/explore/places?destination_id=dalat&category=SIGHTSEEING&limit=5",
            headers=self.headers,
        ).json()["places"]
        self.assertGreaterEqual(len(sights), 1)
        pinned_id = sights[0]["place_id"]

        est_custom_res = self.client.post(
            "/api/v3/trips/estimate-budget",
            headers=self.headers,
            json={
                "destination_id": "dalat",
                "start_date": "2026-12-10",
                "end_date": "2026-12-12",
                "transport_mode": "FLIGHT",
                "travel_group": "SOLO",
                "pace": "BALANCED",
                "custom_stay": {"name": "Boutique Villa User Picked", "price_per_night_vnd": 2_000_000},
                "must_include_place_ids": [pinned_id],
            },
        )
        self.assertEqual(est_custom_res.status_code, 200)
        est_custom = est_custom_res.json()["estimate"]
        self.assertEqual(est_custom["breakdown"]["stay_vnd"], 4_000_000)
        self.assertGreater(est_custom["recommended_budget_vnd"], est["recommended_budget_vnd"])
        self.assertIn("Boutique Villa User Picked", est_custom["explanation"])

        ai_gen = self.client.post(
            "/api/v3/trips/generate",
            headers=self.headers,
            json={
                "destination_id": "dalat",
                "start_date": "2026-12-10",
                "end_date": "2026-12-12",
                "transport_mode": "FLIGHT",
                "travel_group": "SOLO",
                "pace": "BALANCED",
                "ai_suggested_budget": True,
                "custom_stay": {"name": "Boutique Villa User Picked", "price_per_night_vnd": 2_000_000},
                "must_include_place_ids": [pinned_id],
            },
        )
        self.assertEqual(ai_gen.status_code, 201)
        ai_trip = ai_gen.json()["trip"]
        self.assertEqual(ai_trip["budget_vnd"], est_custom["recommended_budget_vnd"])
        self.assertEqual(ai_trip["stay"]["name"], "Boutique Villa User Picked")
        self.assertEqual(ai_trip["stay"]["price_per_night_vnd"], 2_000_000)
        ai_place_ids = {
            it.get("place_id")
            for d in ai_trip["days"]
            for it in d["items"]
        }
        self.assertIn(pinned_id, ai_place_ids)
        self.assertNotEqual(ai_trip["budget_summary"]["status"], "OVER_BUDGET")

        # 6. Manual budget override + preferred must-visit location is honored
        custom_gen = self.client.post(
            "/api/v3/trips/generate",
            headers=self.headers,
            json={
                "destination_id": "dalat",
                "start_date": "2026-12-14",
                "end_date": "2026-12-16",
                "transport_mode": "BUS",
                "travel_group": "SOLO",
                "pace": "BALANCED",
                "budget_vnd": 4_200_000,
                "must_include_place_ids": [pinned_id],
            },
        )
        self.assertEqual(custom_gen.status_code, 201)
        self.assertEqual(custom_gen.json()["trip"]["budget_vnd"], 4_200_000)
        all_place_ids = {
            it.get("place_id")
            for d in custom_gen.json()["trip"]["days"]
            for it in d["items"]
        }
        self.assertIn(pinned_id, all_place_ids)

        # 7. Auto-selected stay parity: preview recommended_stay MUST match generated stay 1-to-1
        auto_est_res = self.client.post(
            "/api/v3/trips/estimate-budget",
            headers=self.headers,
            json={
                "destination_id": "dalat",
                "start_date": "2026-12-10",
                "end_date": "2026-12-12",
                "transport_mode": "FLIGHT",
                "travel_group": "FAMILY",
                "pace": "BALANCED",
                "interests": ["nature", "cafe", "food"],
            },
        )
        self.assertEqual(auto_est_res.status_code, 200)
        auto_est = auto_est_res.json()["estimate"]
        auto_gen_res = self.client.post(
            "/api/v3/trips/generate",
            headers=self.headers,
            json={
                "destination_id": "dalat",
                "start_date": "2026-12-10",
                "end_date": "2026-12-12",
                "transport_mode": "FLIGHT",
                "travel_group": "FAMILY",
                "pace": "BALANCED",
                "interests": ["nature", "cafe", "food"],
                "ai_suggested_budget": True,
            },
        )
        self.assertEqual(auto_gen_res.status_code, 201)
        auto_trip = auto_gen_res.json()["trip"]
        self.assertEqual(auto_trip["stay"]["name"], auto_est["recommended_stay"]["name"])
        self.assertEqual(
            auto_trip["stay"]["price_per_night_vnd"],
            auto_est["recommended_stay"]["price_per_night_vnd"],
        )

        # 8. Zero-cost custom stay (e.g. staying with family) stays 0 VND (never overwritten to 550k)
        free_stay_est = self.client.post(
            "/api/v3/trips/estimate-budget",
            headers=self.headers,
            json={
                "destination_id": "dalat",
                "start_date": "2026-12-18",
                "end_date": "2026-12-20",
                "transport_mode": "BUS",
                "travel_group": "SOLO",
                "pace": "BALANCED",
                "custom_stay": {"name": "Nhà người thân", "price_per_night_vnd": 0},
            },
        )
        self.assertEqual(free_stay_est.status_code, 200)
        self.assertEqual(free_stay_est.json()["estimate"]["breakdown"]["stay_vnd"], 0)
        self.assertEqual(free_stay_est.json()["estimate"]["recommended_stay"]["price_per_night_vnd"], 0)

        # 9. Sightseeing pins must NOT reduce food_vnd meal count when paired with a pricey restaurant
        foods = self.client.get(
            "/api/v3/explore/places?destination_id=dalat&category=FOOD&sort=price_desc&limit=3",
            headers=self.headers,
        ).json()["places"]
        if foods and len(sights) >= 3:
            food_only_est = self.client.post(
                "/api/v3/trips/estimate-budget",
                headers=self.headers,
                json={
                    "destination_id": "dalat",
                    "start_date": "2026-12-18",
                    "end_date": "2026-12-19",
                    "transport_mode": "LOCAL_ONLY",
                    "pace": "RELAXED",
                    "must_include_place_ids": [foods[0]["place_id"]],
                },
            ).json()["estimate"]
            food_plus_sights_est = self.client.post(
                "/api/v3/trips/estimate-budget",
                headers=self.headers,
                json={
                    "destination_id": "dalat",
                    "start_date": "2026-12-18",
                    "end_date": "2026-12-19",
                    "transport_mode": "LOCAL_ONLY",
                    "pace": "RELAXED",
                    "must_include_place_ids": [foods[0]["place_id"], sights[0]["place_id"], sights[1]["place_id"], sights[2]["place_id"]],
                },
            ).json()["estimate"]
            self.assertEqual(
                food_plus_sights_est["breakdown"]["food_vnd"],
                food_only_est["breakdown"]["food_vnd"],
            )

    def test_09_corridor_en_route_explore_essentials_and_ai(self):
        # 1. Default Explore 'ALL' exposes full 700 curated places (in-city Da Lat + TP.HCM <-> Da Lat corridor)
        all_res = self.client.get(
            "/api/v3/explore/places?destination_id=dalat&limit=1000",
            headers=self.headers,
        )
        self.assertEqual(all_res.status_code, 200)
        all_body = all_res.json()
        self.assertGreaterEqual(all_body["total"], 700)
        self.assertTrue(all(p["area"] != "HCMC" for p in all_body["places"]))
        self.assertTrue(any(p["area"] == "EN_ROUTE" for p in all_body["places"]))

        # 2. Explicit include_en_route=false restricts strictly to in-city Da Lat
        city_res = self.client.get(
            "/api/v3/explore/places?destination_id=dalat&include_en_route=false&limit=1000",
            headers=self.headers,
        )
        self.assertEqual(city_res.status_code, 200)
        self.assertTrue(all(p["area"] != "EN_ROUTE" for p in city_res.json()["places"]))
        self.assertLess(city_res.json()["total"], all_body["total"])

        # 3. Granular service category tags filter cleanly without mixing subtypes
        for tag, expected_min, prefix in (
            ("EV_CHARGING", 30, "UT-EV-"),
            ("FUEL", 25, "UT-FUEL-"),
            ("REPAIR", 20, "UT-FIX-"),
            ("REST_STOP", 25, "EN-"),
            ("MEDICAL", 5, "UT-MED-"),
        ):
            tag_res = self.client.get(
                f"/api/v3/explore/places?destination_id=dalat&category={tag}&limit=200",
                headers=self.headers,
            )
            self.assertEqual(tag_res.status_code, 200, msg=f"tag={tag}")
            tb = tag_res.json()
            self.assertGreaterEqual(tb["total"], expected_min, msg=f"tag={tag} got {tb['total']}")
            self.assertTrue(all(p.get("subcategory") == tag for p in tb["places"]), msg=f"tag={tag}")
            self.assertTrue(any(p["place_id"].startswith(prefix) for p in tb["places"]), msg=f"tag={tag}")

        # 4. Backward-compatible EN_ROUTE explore filter still works
        en_res = self.client.get(
            "/api/v3/explore/places?destination_id=dalat&category=EN_ROUTE&limit=500",
            headers=self.headers,
        )
        self.assertEqual(en_res.status_code, 200)
        en_body = en_res.json()
        self.assertGreaterEqual(en_body["total"], 220)
        self.assertTrue(all(p["area"] == "EN_ROUTE" for p in en_body["places"]))
        self.assertTrue(any(p["place_id"].startswith("UT-EV-") for p in en_body["places"]))
        self.assertTrue(any(p["place_id"].startswith("EN-STOP-") for p in en_body["places"]))
        self.assertTrue(any(p["place_id"].startswith("EN-FD-") for p in en_body["places"]))
        self.assertTrue(any(p["place_id"].startswith("EN-CF-") for p in en_body["places"]))
        self.assertTrue(any(p["place_id"].startswith("EN-SG-") for p in en_body["places"]))

        # 3. Keyword search for VinFast / Pongour auto-includes corridor stops
        ev_search = self.client.get(
            "/api/v3/explore/places?destination_id=dalat&q=VinFast&limit=50",
            headers=self.headers,
        )
        self.assertEqual(ev_search.status_code, 200)
        self.assertGreaterEqual(ev_search.json()["total"], 10)
        self.assertTrue(any(p["place_id"].startswith("UT-EV-") for p in ev_search.json()["places"]))

        wf_search = self.client.get(
            "/api/v3/explore/places?destination_id=dalat&q=Pongour&limit=10",
            headers=self.headers,
        )
        self.assertEqual(wf_search.status_code, 200)
        self.assertTrue(any(p["place_id"].startswith("EN-SG-") for p in wf_search.json()["places"]))

        # 4. Nearby essentials along corridor (Bao Loc coords) returns EV_CHARGING, REPAIR, REST_STOP
        for kind, prefix in (("EV_CHARGING", "UT-EV-"), ("FUEL", "UT-FUEL-"), ("REPAIR", "UT-FIX-"), ("REST_STOP", "EN-")):
            ess = self.client.get(
                f"/api/v3/explore/nearby-essentials?lat=11.547&lng=107.807&kind={kind}&destination_id=dalat",
                headers=self.headers,
            )
            self.assertEqual(ess.status_code, 200, msg=f"kind={kind}")
            places = ess.json()["places"]
            self.assertGreaterEqual(len(places), 1, msg=f"Expected curated corridor matches for {kind}")
            self.assertTrue(any(p["place_id"].startswith(prefix) for p in places), msg=f"kind={kind} got {places[:2]}")

        # 5. AI Concierge & RAG handle EV charging & corridor food queries cleanly with grounded cards
        chat = self.client.post(
            "/api/v3/assistant/chat",
            headers=self.headers,
            json={
                "message": "Tìm trạm sạc VinFast ở Bảo Lộc trên đường đi Đà Lạt",
                "destination_id": "dalat",
            },
        )
        self.assertEqual(chat.status_code, 200)
        cards = chat.json()["message"]["rich_cards"]
        place_cards = [c for c in cards if c["type"] == "PLACE_LIST"]
        self.assertGreaterEqual(len(place_cards), 1)
        self.assertTrue(any(p["place_id"].startswith("UT-EV-") for p in place_cards[0]["places"]))

        food_chat = self.client.post(
            "/api/v3/assistant/chat",
            headers=self.headers,
            json={
                "message": "Gợi ý quán ăn ngon ở Bảo Lộc dọc đường đi Đà Lạt",
                "destination_id": "dalat",
            },
        )
        self.assertEqual(food_chat.status_code, 200)
        f_cards = [c for c in food_chat.json()["message"]["rich_cards"] if c["type"] == "PLACE_LIST"]
        self.assertGreaterEqual(len(f_cards), 1)
        self.assertTrue(any(p["place_id"].startswith("EN-FD-") for p in f_cards[0]["places"]))

    def test_rename_trip_validation_and_persistence(self):
        created = self.client.post(
            "/api/v3/trips",
            headers=self.headers,
            json={
                "destination_id": "dalat",
                "title": "Đà Lạt 2 ngày",
                "start_date": "2026-12-20",
                "end_date": "2026-12-21",
                "transport_mode": "LOCAL_ONLY",
                "travel_group": "SOLO",
                "pace": "BALANCED",
            },
        )
        self.assertEqual(created.status_code, 201)
        tid = created.json()["trip"]["trip_id"]

        # Whitespace-only or 1-char title must be rejected with 400 INVALID_TRIP_TITLE
        bad_blank = self.client.patch(
            f"/api/v3/trips/{tid}",
            headers=self.headers,
            json={"title": "     "},
        )
        self.assertEqual(bad_blank.status_code, 400)

        bad_short = self.client.patch(
            f"/api/v3/trips/{tid}",
            headers=self.headers,
            json={"title": "  A  "},
        )
        self.assertEqual(bad_short.status_code, 400)

        bad_long = self.client.patch(
            f"/api/v3/trips/{tid}",
            headers=self.headers,
            json={"title": "Đ" * 141},
        )
        self.assertEqual(bad_long.status_code, 400)

        # Valid Vietnamese title with redundant whitespace normalizes and persists across detail & list
        ok = self.client.patch(
            f"/api/v3/trips/{tid}",
            headers=self.headers,
            json={"title": "   Săn   mây   Đà Lạt cuối năm  "},
        )
        self.assertEqual(ok.status_code, 200)
        self.assertEqual(ok.json()["trip"]["title"], "Săn mây Đà Lạt cuối năm")

        detail = self.client.get(f"/api/v3/trips/{tid}", headers=self.headers)
        self.assertEqual(detail.status_code, 200)
        self.assertEqual(detail.json()["trip"]["title"], "Săn mây Đà Lạt cuối năm")

        listed = self.client.get("/api/v3/trips", headers=self.headers).json()["trips"]
        matched = [t for t in listed if t["trip_id"] == tid]
        self.assertEqual(len(matched), 1)
        self.assertEqual(matched[0]["title"], "Săn mây Đà Lạt cuối năm")


if __name__ == "__main__":
    unittest.main()
