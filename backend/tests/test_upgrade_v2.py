"""Comprehensive end-to-end tests for Solo Travelling Assistant v2 upgrade:
- Rich 87-place Da Lat & QL20 catalog + filtering + spatial radius search
- Demo login & relaxed 6-char password + backward compatibility
- Rider Profile & AI Memory extraction from Vietnamese chat
- Smart Social Review Extractor (catalog match & new custom place)
- PLAN v2 (flexible 2-5 days, Stay anchor, beginner vs experienced rest stops, budget, checklist)
- 1-Tap ADAPT v2 (all 5 scenarios: RAIN, FATIGUE, TRAFFIC_INCIDENT, VEHICLE_FUEL, CUSTOM_AI + DONE preservation)
- Live Journey Tracking, Demo Ride Simulator, Safety Check-in Timer & Trip Recap
"""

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
from main import create_app
import upgrade_store as ustore


class UpgradeV2Tests(unittest.TestCase):
    def setUp(self):
        self.tmpdir = tempfile.TemporaryDirectory()
        self.db_patch = patch.object(auth, "DB_PATH", Path(self.tmpdir.name) / "upgrade_test.sqlite3")
        self.db_patch.start()
        # Run offline deterministic mode in unit tests (no network / API key required)
        self.env_patch = patch.dict(os.environ, {"GEMINI_API_KEY": "", "GOOGLE_API_KEY": ""}, clear=False)
        self.env_patch.start()
        self.weather_patch = patch.object(ext, "fetch_corridor_weather", side_effect=ext._fallback_weather)
        self.weather_patch.start()
        self.app = create_app()
        self.client = TestClient(self.app)
        self.client.__enter__()

    def tearDown(self):
        self.client.__exit__(None, None, None)
        self.weather_patch.stop()
        self.env_patch.stop()
        self.db_patch.stop()
        self.tmpdir.cleanup()

    def demo_headers(self) -> dict[str, str]:
        resp = self.client.post("/api/v1/auth/demo-login")
        self.assertEqual(resp.status_code, 200, resp.text)
        return {"Authorization": "Bearer " + resp.json()["access_token"]}

    def test_rich_catalog_and_explore_filters(self):
        headers = self.demo_headers()
        summary = self.client.get("/api/v1/places/categories/summary", headers=headers)
        self.assertEqual(summary.status_code, 200)
        body = summary.json()
        self.assertGreaterEqual(body["total"], 80)
        for cat in ("STAY", "COFFEE", "FOOD", "SIGHTSEEING", "EN_ROUTE_REST", "UTILITY"):
            self.assertGreater(body["counts"].get(cat, 0), 0, f"Missing category {cat}")

        stays = self.client.get("/api/v1/places?category=STAY&max_price=600000", headers=headers)
        self.assertEqual(stays.status_code, 200)
        self.assertGreater(stays.json()["total"], 3)
        self.assertTrue(all(p["category"] == "STAY" for p in stays.json()["places"]))

        indoor = self.client.get(
            "/api/v1/places?environment=INDOOR&lat=11.9408&lng=108.4451&radius_km=6",
            headers=headers,
        )
        self.assertEqual(indoor.status_code, 200)
        self.assertGreater(indoor.json()["total"], 5)
        self.assertIn("distance_km", indoor.json()["places"][0])

        detail = self.client.get("/api/v1/places/DL-STAY-001", headers=headers)
        self.assertEqual(detail.status_code, 200)
        self.assertEqual(detail.json()["place"]["name"], "LengKeng Da Lat Homestay")
        self.assertTrue(len(detail.json()["nearby"]) > 0)

    def test_ai_copilot_onboarding_memory_and_social_import(self):
        headers = self.demo_headers()
        # Initial welcome message seeded automatically
        hist = self.client.get("/api/v1/ai/chat/history", headers=headers)
        self.assertEqual(hist.status_code, 200)
        self.assertEqual(len(hist.json()["messages"]), 1)
        self.assertFalse(hist.json()["profile"]["onboarding_completed"])

        # User introduces themselves naturally -> AI extracts Rider Profile Memory
        chat = self.client.post(
            "/api/v1/ai/chat",
            headers=headers,
            json={
                "message": "Mình chạy xe tay ga Vision, mới đi phượt Đà Lạt lần đầu nên ngại đèo tối, ngân sách khoảng 2 triệu, thích cafe săn mây và ăn lẩu"
            },
        )
        self.assertEqual(chat.status_code, 200, chat.text)
        data = chat.json()
        self.assertTrue(data["profile_updated"])
        profile = data["profile"]
        self.assertEqual(profile["vehicle_type"], "SCOOTER")
        self.assertEqual(profile["experience_level"], "BEGINNER")
        self.assertEqual(profile["budget_tier"], "BUDGET")
        self.assertTrue(profile["avoid_night_riding"])
        self.assertTrue(profile["onboarding_completed"])
        self.assertTrue(any(c["type"] == "PROFILE_MEMORY" for c in data["message"]["rich_cards"]))

        # Social review import: existing catalog match
        existing = self.client.post(
            "/api/v1/ai/import-social",
            headers=headers,
            json={
                "platform": "THREADS",
                "raw_text": "Mới ghé Tiệm Cà Phê Túi Mơ To chiều nay view đẹp xỉu, cúc họa mi nở rộ luôn!",
            },
        )
        self.assertEqual(existing.status_code, 201)
        self.assertTrue(existing.json()["matched_existing"])
        self.assertEqual(existing.json()["place"]["place_id"], "DL-CF-001")

        # Social review import: brand new spot extracted and saved to custom_places
        novel = self.client.post(
            "/api/v1/ai/import-social",
            headers=headers,
            json={
                "platform": "TIKTOK",
                "raw_text": "Tiệm Cà Phê Mây Ngủ Xuân Thọ\nQuán mới mở trên đồi view săn mây cực đỉnh, giá nước 55k-75k, hẻm vào hơi dốc nhưng rất đáng đi một mình!",
            },
        )
        self.assertEqual(novel.status_code, 201)
        self.assertFalse(novel.json()["matched_existing"])
        new_place = novel.json()["place"]
        self.assertEqual(new_place["category"], "COFFEE")
        self.assertEqual(new_place["price_min_vnd"], 55000)

    def test_plan_v2_checklist_tracking_and_all_five_adapt_scenarios(self):
        headers = self.demo_headers()
        # Set beginner profile explicitly
        self.client.put(
            "/api/v1/profile",
            headers=headers,
            json={
                "vehicle_type": "SCOOTER",
                "experience_level": "BEGINNER",
                "mountain_pass_comfort": "LOW",
                "max_continuous_ride_minutes": 75,
                "budget_tier": "MODERATE",
                "emergency_contact_name": "Mẹ",
                "emergency_contact_phone": "0909123456",
            },
        )

        # Generate a 4-day plan (tests flexible 2-5 day range + Stay anchor + no repeating places!)
        gen = self.client.post(
            "/api/v2/plans/generate",
            headers=headers,
            json={
                "departure_date": "2026-12-10",
                "return_date": "2026-12-13",
                "departure_time": "06:00",
                "interests": ["nature", "coffee", "food"],
                "min_rest_minutes": 60,
                "stay_place_id": "DL-STAY-003",
            },
        )
        self.assertEqual(gen.status_code, 201, gen.text)
        draft = gen.json()
        self.assertEqual(len(draft["itinerary"]["days"]), 4)
        self.assertEqual(draft["metadata"]["stay_place_id"], "DL-STAY-003")
        self.assertGreater(draft["metadata"]["estimated_budget"]["total_vnd"], 1000000)
        self.assertGreaterEqual(len(draft["checklist"]), 10)

        # Verify Day 2 & Day 3 Da Lat visits do NOT repeat each other!
        day2_visits = {a["place_id"] for a in draft["itinerary"]["days"][1]["activities"] if a["type"] == "VISIT"}
        day3_visits = {a["place_id"] for a in draft["itinerary"]["days"][2]["activities"] if a["type"] == "VISIT"}
        self.assertGreater(len(day2_visits), 0)
        self.assertGreater(len(day3_visits), 0)
        self.assertEqual(day2_visits.intersection(day3_visits), set())

        # Confirm draft -> CURRENT
        iid = draft["draft_id"]
        conf = self.client.post(f"/api/v2/plans/{iid}/confirm", headers=headers)
        self.assertEqual(conf.status_code, 200)
        itinerary = conf.json()["itinerary"]
        self.assertEqual(itinerary["status"], "CURRENT")

        # Toggle checklist item
        first_item = draft["checklist"][0]
        toggled = self.client.patch(
            f"/api/v2/plans/{iid}/checklist/{first_item['item_id']}",
            headers=headers,
            json={"is_checked": True},
        )
        self.assertEqual(toggled.status_code, 200)
        self.assertTrue(toggled.json()["item"]["is_checked"])

        # Mark first Day-2 activity DONE to verify DONE preservation across 1-Tap ADAPT
        day2_first = itinerary["days"][1]["activities"][0]
        done_resp = self.client.patch(
            f"/api/v1/itineraries/{iid}/activities/{day2_first['activity_id']}",
            headers=headers,
            json={"status": "DONE", "base_version": itinerary["version"]},
        )
        self.assertEqual(done_resp.status_code, 200)
        itinerary = done_resp.json()["itinerary"]

        # Test all 5 1-Tap ADAPT scenarios!
        with patch.object(ext, "fetch_osrm_route", side_effect=lambda wps, alternatives=False: {
            "source": "ESTIMATED_FALLBACK",
            "coordinates": [[lat, lng] for lat, lng in wps],
            "distance_km": 15.0,
            "duration_minutes": 30,
            "alternatives": [],
        }):
            for scenario, day_num, note in (
                ("RAIN", 2, ""),
                ("FATIGUE", 2, ""),
                ("TRAFFIC_INCIDENT", 1, ""),
                ("VEHICLE_FUEL", 1, ""),
                ("CUSTOM_AI", 2, "Quán này đông quá đổi quán cafe vắng gần đây"),
            ):
                prop = self.client.post(
                    f"/api/v2/adapt/{iid}/quick-propose",
                    headers=headers,
                    json={
                        "scenario": scenario,
                        "day_number": day_num,
                        "base_version": itinerary["version"],
                        "current_lat": 11.9408 if day_num == 2 else 11.4250,
                        "current_lng": 108.4451 if day_num == 2 else 107.6450,
                        "user_note": note,
                    },
                )
                self.assertEqual(prop.status_code, 201, f"Scenario {scenario} failed: {prop.text}")
                pbody = prop.json()
                self.assertGreaterEqual(len(pbody["options"]), 1, f"No options for {scenario}")

                # Accept first option on RAIN (Day 2) and TRAFFIC_INCIDENT (Day 1)
                if scenario in ("RAIN", "TRAFFIC_INCIDENT"):
                    dec = self.client.post(
                        f"/api/v2/adapt/proposals/{pbody['proposal_id']}/decision",
                        headers=headers,
                        json={"decision": "ACCEPT", "option_id": pbody["options"][0]["option_id"]},
                    )
                    self.assertEqual(dec.status_code, 200, dec.text)
                    itinerary = dec.json()["itinerary"]
                    # Verify DONE activity on Day 2 remained untouched!
                    kept_done = next(
                        a for a in itinerary["days"][1]["activities"] if a["activity_id"] == day2_first["activity_id"]
                    )
                    self.assertEqual(kept_done["status"], "DONE")
                else:
                    dec = self.client.post(
                        f"/api/v2/adapt/proposals/{pbody['proposal_id']}/decision",
                        headers=headers,
                        json={"decision": "REJECT"},
                    )
                    self.assertEqual(dec.status_code, 200)

            # Test Demo Ride Simulator & Map Data & Safety Timer & Journal Recap
            sim = self.client.post(
                f"/api/v2/tracking/{iid}/simulate",
                headers=headers,
                json={"enabled": True, "progress": 0.55, "day_number": 1, "inject_event": "RAIN_BAOLOC"},
            )
            self.assertEqual(sim.status_code, 200)
            self.assertEqual(sim.json()["proactive_alert"]["scenario"], "RAIN")
            self.assertEqual(sim.json()["tracking"]["current_phase"], "EN_ROUTE_TO_DALAT")

            mdata = self.client.get(f"/api/v2/tracking/{iid}/map-data?day_number=1", headers=headers)
            self.assertEqual(mdata.status_code, 200)
            self.assertGreater(len(mdata.json()["markers"]), 3)

            safety = self.client.post(
                f"/api/v2/tracking/{iid}/safety-timer",
                headers=headers,
                json={"action": "START", "duration_minutes": 45, "checkpoint_note": "Qua Đèo Bảo Lộc"},
            )
            self.assertEqual(safety.status_code, 200)
            self.assertIn("maps.google.com", safety.json()["share_message"])
            self.assertEqual(safety.json()["emergency_contact"]["name"], "Mẹ")

            j = self.client.post(
                f"/api/v2/tracking/{iid}/journal",
                headers=headers,
                json={"place_name": "Đèo Bảo Lộc", "note": "Sương mù nhẹ, chạy rất êm!", "mood": "AMAZING", "actual_cost_vnd": 85000},
            )
            self.assertEqual(j.status_code, 201)
            recap = self.client.get(f"/api/v2/tracking/{iid}/recap", headers=headers)
            self.assertEqual(recap.status_code, 200)
            self.assertEqual(recap.json()["actual_spent_vnd"], 85000)
            self.assertEqual(len(recap.json()["journal_entries"]), 1)

    def test_planning_studio_custom_origin_budget_warnings_and_draft_edits(self):
        headers = self.demo_headers()
        self.client.put(
            "/api/v1/profile",
            headers=headers,
            json={"vehicle_type": "SCOOTER", "experience_level": "BEGINNER"},
        )

        # 1. Presets & verified catalog links & offline geocode
        presets = self.client.get("/api/v2/plans/presets", headers=headers)
        self.assertEqual(presets.status_code, 200)
        pjson = presets.json()
        self.assertGreaterEqual(len(pjson["hcmc_origins"]), 10)
        self.assertEqual(len(pjson["guide_presets"]), 3)
        self.assertGreaterEqual(len(pjson["dalat_prep_tips"]), 4)

        stay_detail = self.client.get("/api/v1/places/DL-STAY-010", headers=headers)
        self.assertEqual(stay_detail.status_code, 200)
        colline = stay_detail.json()["place"]
        self.assertIn("google.com/maps", colline["google_maps_url"])
        self.assertTrue(colline["website_url"].startswith("https://"))
        self.assertIsNotNone(colline["dist_to_center_km"])

        geo = self.client.get("/api/v2/plans/geocode?q=Thủ Đức&area=HCMC", headers=headers)
        self.assertEqual(geo.status_code, 200)
        self.assertGreater(len(geo.json()["results"]), 0)

        # 2. Generate draft from Custom Origin (Quận 7) + Tight Numeric Budget (1.5M VND) + Colline -> OVER_BUDGET warning
        gen = self.client.post(
            "/api/v2/plans/generate",
            headers=headers,
            json={
                "departure_date": "2026-12-15",
                "return_date": "2026-12-17",
                "departure_time": "05:30",
                "interests": ["coffee", "food"],
                "min_rest_minutes": 60,
                "stay_place_id": "DL-STAY-010",
                "budget_vnd": 1500000,
                "origin_name": "Quận 7 · Phú Mỹ Hưng",
                "origin_lat": 10.7308,
                "origin_lng": 106.7196,
                "trip_pace": "BALANCED",
                "hunt_clouds": False,
            },
        )
        self.assertEqual(gen.status_code, 201, gen.text)
        draft = gen.json()
        iid = draft["draft_id"]
        self.assertEqual(draft["metadata"]["origin"]["name"], "Quận 7 · Phú Mỹ Hưng")
        self.assertEqual(draft["metadata"]["budget_vnd"], 1500000)
        self.assertEqual(draft["metadata"]["estimated_budget"]["budget_status"], "OVER_BUDGET")
        self.assertTrue(any(w["code"] == "OVER_BUDGET" for w in draft["metadata"]["warnings"]))
        self.assertIn("10.73080,106.71960", draft["itinerary"]["days"][0]["google_maps_dir_url"])
        # Inter-province corridor Day 1 uses driving mode to avoid Google Maps' two-wheeler inter-province rejection
        self.assertIn("travelmode=driving", draft["itinerary"]["days"][0]["google_maps_dir_url"])
        # Local Da Lat Day 2 uses two-wheeler motorbike mode
        self.assertIn("travelmode=two-wheeler", draft["itinerary"]["days"][1]["google_maps_dir_url"])

        # Map Data reflects custom origin (Quận 7) and exposes safe Google Maps URL + next-stop turn-by-turn URL
        with patch.object(ext, "fetch_osrm_route", side_effect=lambda wps, alternatives=False: {
            "source": "ESTIMATED_FALLBACK",
            "coordinates": [[lat, lng] for lat, lng in wps],
            "distance_km": 310.0,
            "duration_minutes": 420,
            "alternatives": [],
        }):
            mdata = self.client.get(f"/api/v2/tracking/{iid}/map-data?day_number=1", headers=headers)
            self.assertEqual(mdata.status_code, 200)
            self.assertEqual(mdata.json()["markers"][0]["name"], "Quận 7 · Phú Mỹ Hưng")
            self.assertIn("travelmode=driving", mdata.json()["google_maps_dir_url"])
            self.assertIn("dir_action=navigate", mdata.json()["next_stop_maps_url"])

        # 3. Interactive Draft Edits: Alternatives + SWAP + ADD opposite East/West zones + AUTO_OPTIMIZE + CHANGE_STAY
        day2_visits = [a for a in draft["itinerary"]["days"][1]["activities"] if a["type"] == "VISIT"]
        self.assertGreater(len(day2_visits), 0)
        target_act = day2_visits[0]

        alts = self.client.get(
            f"/api/v2/plans/{iid}/alternatives?activity_id={target_act['activity_id']}&day_number=2",
            headers=headers,
        )
        self.assertEqual(alts.status_code, 200)
        self.assertGreater(len(alts.json()["alternatives"]), 0)
        alt_pid = alts.json()["alternatives"][0]["place_id"]

        swapped = self.client.post(
            f"/api/v2/plans/{iid}/edit-activity",
            headers=headers,
            json={"action": "SWAP", "day_number": 2, "activity_id": target_act["activity_id"], "new_place_id": alt_pid},
        )
        self.assertEqual(swapped.status_code, 200, swapped.text)
        swapped_pids = {a["place_id"] for a in swapped.json()["itinerary"]["days"][1]["activities"] if a["type"] == "VISIT"}
        self.assertIn(alt_pid, swapped_pids)

        # Add East (Cầu Đất) + West (Tà Nung steep pass) to Day 2 -> triggers OPPOSITE_ZONES & DIFFICULT_ROAD_FOR_BEGINNER!
        self.client.post(
            f"/api/v2/plans/{iid}/edit-activity",
            headers=headers,
            json={"action": "ADD", "day_number": 2, "new_place_id": "DL-SG-008"},
        )
        added_west = self.client.post(
            f"/api/v2/plans/{iid}/edit-activity",
            headers=headers,
            json={"action": "ADD", "day_number": 2, "new_place_id": "DL-CF-010"},
        )
        self.assertEqual(added_west.status_code, 200, added_west.text)
        warn_codes = {w["code"] for w in added_west.json()["metadata"]["warnings"]}
        self.assertIn("OPPOSITE_ZONES", warn_codes)
        self.assertIn("DIFFICULT_ROAD_FOR_BEGINNER", warn_codes)

        # 1-Tap AUTO_OPTIMIZE resolves opposite zones & beginner steep-pass conflicts!
        opt = self.client.post(
            f"/api/v2/plans/{iid}/edit-activity",
            headers=headers,
            json={"action": "AUTO_OPTIMIZE"},
        )
        self.assertEqual(opt.status_code, 200, opt.text)
        opt_codes = {w["code"] for w in opt.json()["metadata"]["warnings"]}
        self.assertNotIn("OPPOSITE_ZONES", opt_codes)
        self.assertNotIn("DIFFICULT_ROAD_FOR_BEGINNER", opt_codes)

        # Switch to a budget Custom Booked Stay -> clears OVER_BUDGET warning!
        changed_stay = self.client.post(
            f"/api/v2/plans/{iid}/edit-activity",
            headers=headers,
            json={
                "action": "CHANGE_STAY",
                "custom_stay": {
                    "name": "Homestay Nhà Của Tôi",
                    "address": "12 Đường 3/4, Đà Lạt",
                    "lat": 11.9345,
                    "lng": 108.4470,
                    "price_per_night_vnd": 250000,
                },
            },
        )
        self.assertEqual(changed_stay.status_code, 200, changed_stay.text)
        self.assertEqual(changed_stay.json()["metadata"]["stay_place_name"], "Homestay Nhà Của Tôi")
        self.assertLess(
            changed_stay.json()["metadata"]["estimated_budget"]["stay_vnd"],
            draft["metadata"]["estimated_budget"]["stay_vnd"],
        )

    def test_verified_photos_dilinh_and_google_maps_sync_before_and_after_adapt(self):
        headers = self.demo_headers()
        # 1. Verified EN-DILINH stop & real local photo serving (zero Unsplash desert fallback!)
        dilinh = self.client.get("/api/v1/places/EN-DILINH", headers=headers)
        self.assertEqual(dilinh.status_code, 200)
        dl_place = dilinh.json()["place"]
        self.assertIn("99 Books", dl_place["name"])
        self.assertIn("14 Hoàng Hoa Thám", dl_place["address"])
        self.assertIn("/api/v1/places/photos/en-dilinh.jpg", dl_place["image_url"])

        all_places = self.client.get("/api/v1/places?limit=1000", headers=headers).json()["places"]
        self.assertGreaterEqual(len(all_places), 228)
        for p in all_places:
            self.assertNotIn("unsplash.com", p["image_url"])
            self.assertIn("/api/v1/places/photos/", p["image_url"])
        # Photo route returns HTTP 200 JPEG without requiring auth header (for mobile <Image />)
        photo_resp = self.client.get("/api/v1/places/photos/en-dilinh.jpg")
        self.assertEqual(photo_resp.status_code, 200)
        self.assertTrue(photo_resp.headers["content-type"].startswith("image/"))
        self.assertGreater(len(photo_resp.content), 4000)

        # 2. Verify non-zig-zag optimal geographic ordering eliminates A -> C -> B backtracking
        import plan_v2
        stay = {"place_id": "S", "lat": 11.940, "lng": 108.435, "name": "Stay"}
        # Intentionally scrambled stops along an East-ward arc from stay
        far = {"place_id": "FAR", "lat": 11.948, "lng": 108.498, "opening_hours": {"open": "07:00", "close": "18:00"}, "best_time_of_day": ["MORNING"]}
        near = {"place_id": "NEAR", "lat": 11.941, "lng": 108.445, "opening_hours": {"open": "07:00", "close": "18:00"}, "best_time_of_day": ["MORNING"]}
        mid = {"place_id": "MID", "lat": 11.944, "lng": 108.470, "opening_hours": {"open": "07:00", "close": "18:00"}, "best_time_of_day": ["MORNING"]}
        ordered = plan_v2._order_places_nearest_neighbor(stay, [far, near, mid])
        ids = [x["place_id"] for x in ordered]
        self.assertIn(ids, (["NEAR", "MID", "FAR"], ["FAR", "MID", "NEAR"]))

        # 3. Verify plan_v2 & tracking_api Google Maps URLs are 100% identical before & after ADAPT
        gen = self.client.post(
            "/api/v2/plans/generate",
            headers=headers,
            json={
                "departure_date": "2026-12-18",
                "return_date": "2026-12-20",
                "departure_time": "05:30",
                "interests": ["nature", "coffee", "food"],
                "min_rest_minutes": 60,
                "stay_place_id": "DL-STAY-002",
            },
        )
        self.assertEqual(gen.status_code, 201, gen.text)
        iid = gen.json()["draft_id"]
        conf = self.client.post(f"/api/v2/plans/{iid}/confirm", headers=headers)
        self.assertEqual(conf.status_code, 200)
        enriched = conf.json()
        itinerary = enriched["itinerary"]

        with patch.object(ext, "fetch_osrm_route", side_effect=lambda wps, alternatives=False: {
            "source": "ESTIMATED_FALLBACK",
            "coordinates": [[lat, lng] for lat, lng in wps],
            "distance_km": 22.0,
            "duration_minutes": 40,
            "alternatives": [],
        }):
            # Before ADAPT: timeline & live map Google Maps URLs match identically
            m_before = self.client.get(f"/api/v2/tracking/{iid}/map-data?day_number=2", headers=headers).json()
            self.assertEqual(m_before["google_maps_dir_url"], itinerary["days"][1]["google_maps_dir_url"])
            # Real venue name encoded instead of raw lat,lng reverse-geocode
            self.assertIn("Tri%E1%BB%87u+Vi%E1%BB%87t+V%C6%B0%C6%A1ng", m_before["google_maps_dir_url"])

            # Run RAIN ADAPT on Day 2 & ACCEPT
            prop_rain = self.client.post(
                f"/api/v2/adapt/{iid}/quick-propose",
                headers=headers,
                json={"scenario": "RAIN", "day_number": 2, "base_version": itinerary["version"]},
            ).json()
            chosen_opt = prop_rain["options"][0]
            dec_rain = self.client.post(
                f"/api/v2/adapt/proposals/{prop_rain['proposal_id']}/decision",
                headers=headers,
                json={"decision": "ACCEPT", "option_id": chosen_opt["option_id"]},
            ).json()
            itinerary = dec_rain["itinerary"]
            m_after_rain = self.client.get(f"/api/v2/tracking/{iid}/map-data?day_number=2", headers=headers).json()
            self.assertEqual(m_after_rain["google_maps_dir_url"], itinerary["days"][1]["google_maps_dir_url"])
            self.assertNotEqual(m_after_rain["google_maps_dir_url"], m_before["google_maps_dir_url"])
            if chosen_opt.get("highlight_place"):
                marker_pids = {m.get("place_id") for m in m_after_rain["markers"]}
                self.assertIn(chosen_opt["highlight_place"]["place_id"], marker_pids)

            # Run TRAFFIC_INCIDENT Mimosa Pass detour on Day 1 & ACCEPT -> Mimosa appears in map & Google Maps URL!
            prop_detour = self.client.post(
                f"/api/v2/adapt/{iid}/quick-propose",
                headers=headers,
                json={"scenario": "TRAFFIC_INCIDENT", "day_number": 1, "base_version": itinerary["version"]},
            ).json()
            dec_detour = self.client.post(
                f"/api/v2/adapt/proposals/{prop_detour['proposal_id']}/decision",
                headers=headers,
                json={"decision": "ACCEPT", "option_id": prop_detour["options"][0]["option_id"]},
            ).json()
            m_detour = self.client.get(f"/api/v2/tracking/{iid}/map-data?day_number=1", headers=headers).json()
            self.assertEqual(m_detour["google_maps_dir_url"], dec_detour["itinerary"]["days"][0]["google_maps_dir_url"])
            self.assertIn("11.90800,108.47200", m_detour["google_maps_dir_url"])

        # Public production hosts (e.g. PythonAnywhere behind TLS proxy without X-Forwarded-Proto)
        # MUST always emit https:// photo URLs so Android usesCleartextTraffic=false never blocks images.
        prod_res = self.client.get(
            "/api/v1/places?limit=3",
            headers={**headers, "Host": "dangdao2007.pythonanywhere.com"},
        )
        self.assertEqual(prod_res.status_code, 200)
        for item in prod_res.json()["places"]:
            self.assertTrue(
                item["image_url"].startswith("https://dangdao2007.pythonanywhere.com/api/v1/places/photos/"),
                f"Expected HTTPS production photo URL, got {item['image_url']}",
            )

    def test_ai_budget_compliance_remove_reduces_cost_auto_optimize_and_diversity(self):
        headers = self.demo_headers()
        self.client.put(
            "/api/v1/profile",
            headers=headers,
            json={"vehicle_type": "UNDERBONE", "experience_level": "INTERMEDIATE"},
        )

        # 1. Default AI generation with explicit 2.5M budget & NO user-picked stay MUST stay <= 2.5M!
        day1_dinners: list[str] = []
        day2_sets: list[frozenset[str]] = []
        first_draft = None
        for idx in range(3):
            res = self.client.post(
                "/api/v2/plans/generate",
                headers=headers,
                json={
                    "departure_date": f"2026-12-{10 + idx:02d}",
                    "return_date": f"2026-12-{12 + idx:02d}",
                    "departure_time": "05:30",
                    "interests": ["nature", "coffee", "food"],
                    "min_rest_minutes": 60,
                    "budget_vnd": 2500000,
                    "trip_pace": "BALANCED",
                    "hunt_clouds": False,
                },
            )
            self.assertEqual(res.status_code, 201, res.text)
            data = res.json()
            if first_draft is None:
                first_draft = data
            eb = data["metadata"]["estimated_budget"]
            self.assertLessEqual(
                eb["total_vnd"],
                2500000,
                f"AI default draft #{idx} exceeded 2.5M budget: {eb}",
            )
            self.assertNotEqual(eb["budget_status"], "OVER_BUDGET")
            d1_visits = [a["place_id"] for a in data["itinerary"]["days"][0]["activities"] if a["type"] == "VISIT" and a.get("place_id")]
            if d1_visits:
                day1_dinners.append(d1_visits[0])
            d2_visits = frozenset(a["place_id"] for a in data["itinerary"]["days"][1]["activities"] if a["type"] == "VISIT" and a.get("place_id"))
            day2_sets.append(d2_visits)

        # 2. Diversity: 3 consecutive drafts MUST vary Day-1 dinner & Day-2 stops (no hardcoded Tao Ngo every time!)
        self.assertGreaterEqual(len(set(day1_dinners)), 2, f"Day-1 dinners repeated identically: {day1_dinners}")
        self.assertGreaterEqual(len(set(day2_sets)), 2, f"Day-2 visits repeated identically: {day2_sets}")

        # 3. Removing a paid activity MUST strictly reduce estimated total_vnd!
        assert first_draft is not None
        iid = first_draft["draft_id"]
        before_total = first_draft["metadata"]["estimated_budget"]["total_vnd"]
        paid_visit = None
        paid_day = None
        for d in first_draft["itinerary"]["days"][:-1]:
            for a in d["activities"]:
                if a["type"] == "VISIT" and a.get("place") and ((a["place"].get("price_min_vnd") or 0) + (a["place"].get("price_max_vnd") or 0)) > 0:
                    paid_visit = a
                    paid_day = d["day_number"]
                    break
            if paid_visit:
                break
        self.assertIsNotNone(paid_visit)
        removed = self.client.post(
            f"/api/v2/plans/{iid}/edit-activity",
            headers=headers,
            json={"action": "REMOVE", "day_number": paid_day, "activity_id": paid_visit["activity_id"]},
        )
        self.assertEqual(removed.status_code, 200, removed.text)
        after_total = removed.json()["metadata"]["estimated_budget"]["total_vnd"]
        self.assertLess(after_total, before_total, f"Removing paid stop did not reduce cost: {before_total} -> {after_total}")

        # 4. AUTO_OPTIMIZE on an over-budget draft (expensive Hotel Colline + 1.8M budget) MUST bring total_vnd <= budget_vnd!
        over = self.client.post(
            "/api/v2/plans/generate",
            headers=headers,
            json={
                "departure_date": "2026-12-20",
                "return_date": "2026-12-22",
                "departure_time": "05:30",
                "interests": ["coffee", "food"],
                "min_rest_minutes": 60,
                "stay_place_id": "DL-STAY-010",
                "budget_vnd": 1800000,
                "trip_pace": "BALANCED",
            },
        )
        self.assertEqual(over.status_code, 201, over.text)
        over_data = over.json()
        self.assertEqual(over_data["metadata"]["estimated_budget"]["budget_status"], "OVER_BUDGET")
        opt = self.client.post(
            f"/api/v2/plans/{over_data['draft_id']}/edit-activity",
            headers=headers,
            json={"action": "AUTO_OPTIMIZE"},
        )
        self.assertEqual(opt.status_code, 200, opt.text)
        opt_budget = opt.json()["metadata"]["estimated_budget"]
        self.assertLessEqual(opt_budget["total_vnd"], 1800000, f"AUTO_OPTIMIZE still over budget: {opt_budget}")
        self.assertNotEqual(opt_budget["budget_status"], "OVER_BUDGET")


if __name__ == "__main__":
    unittest.main()
