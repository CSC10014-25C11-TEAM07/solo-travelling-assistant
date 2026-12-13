import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from fastapi.testclient import TestClient

import auth
import external_services as ext
import travel_store as tstore
from main import create_app


class UserTestingBugfixRegressionTests(unittest.TestCase):
    def setUp(self):
        self.tmpdir = tempfile.TemporaryDirectory(prefix="sta-bugfix-regress-")
        self.db_path = Path(self.tmpdir.name) / "nested_volume" / "app.sqlite3"
        self.db_patch = patch.object(auth, "DB_PATH", self.db_path)
        self.db_patch.start()
        self.env_patch = patch.dict(os.environ, {"STA_OFFLINE_EXTERNAL": "1"}, clear=False)
        self.env_patch.start()
        self.app = create_app()
        self.client_cm = TestClient(self.app)
        self.client = self.client_cm.__enter__()

    def tearDown(self):
        self.client_cm.__exit__(None, None, None)
        self.env_patch.stop()
        self.db_patch.stop()
        self.tmpdir.cleanup()

    def _headers(self, token: str) -> dict[str, str]:
        return {"Authorization": f"Bearer {token}"}

    def test_01_guest_sessions_are_strictly_isolated(self):
        """Bug #1: Two guest users must never share profile, trips, saved places, or AI chat history."""
        g1 = self.client.post("/api/v1/auth/guest-login")
        g2 = self.client.post("/api/v1/auth/guest-login")
        self.assertEqual(g1.status_code, 200)
        self.assertEqual(g2.status_code, 200)

        d1, d2 = g1.json(), g2.json()
        self.assertTrue(d1["user"]["is_guest"])
        self.assertTrue(d2["user"]["is_guest"])
        self.assertTrue(auth.is_guest_username(d1["user"]["username"]))
        self.assertNotEqual(d1["user"]["user_id"], d2["user"]["user_id"])
        self.assertNotEqual(d1["user"]["username"], d2["user"]["username"])

        h1 = self._headers(d1["access_token"])
        h2 = self._headers(d2["access_token"])

        # Guest 1 skips mandatory onboarding and cannot mutate password/recovery settings
        prof1_init = self.client.get("/api/v3/profile", headers=h1)
        self.assertEqual(prof1_init.status_code, 200)
        self.assertTrue(prof1_init.json()["profile"]["onboarding_completed"])

        rec1 = self.client.get("/api/v1/auth/recovery-settings", headers=h1)
        self.assertEqual(rec1.status_code, 200)
        self.assertTrue(rec1.json()["is_demo_account"])

        pw_block = self.client.post(
            "/api/v1/auth/password-recovery/request",
            json={"identifier": d1["user"]["username"]},
        )
        self.assertEqual(pw_block.status_code, 400)
        self.assertEqual(pw_block.json()["code"], "DEMO_ACCOUNT_LOCKED")

        # Guest 1 writes private profile, creates a trip, and records an AI chat message
        upd = self.client.put(
            "/api/v3/profile",
            headers=h1,
            json={"display_name": "Boi boi boi", "home_city": "Đà Nẵng"},
        )
        self.assertEqual(upd.status_code, 200)

        created_trip = self.client.post(
            "/api/v3/trips",
            headers=h1,
            json={
                "destination_id": "dalat",
                "title": "Chuyến riêng Guest 1",
                "start_date": "2026-12-20",
                "end_date": "2026-12-22",
                "budget_vnd": 3_000_000,
            },
        )
        self.assertEqual(created_trip.status_code, 201)

        tstore.save_assistant_message(d1["user"]["user_id"], "user", "Gợi ý quán bar ở Đà Lạt")
        tstore.save_assistant_message(d1["user"]["user_id"], "assistant", "Mình sẽ thêm LOCO Cocktail Bar Dalat.")

        # Guest 2 must see ZERO data from Guest 1 (history only contains fresh welcome message)
        prof2 = self.client.get("/api/v3/profile", headers=h2).json()["profile"]
        self.assertEqual(prof2["display_name"], "")

        trips2 = self.client.get("/api/v3/trips", headers=h2).json()["trips"]
        self.assertEqual(trips2, [])

        hist2 = self.client.get("/api/v3/assistant/history", headers=h2).json()["messages"]
        self.assertEqual(len(hist2), 1)
        self.assertNotIn("LOCO Cocktail Bar", str(hist2))
        self.assertNotIn("Gợi ý quán bar", str(hist2))

        # Guest 1 still keeps all of its own data intact
        hist1 = self.client.get("/api/v3/assistant/history", headers=h1).json()["messages"]
        self.assertEqual(len(hist1), 2)
        trips1 = self.client.get("/api/v3/trips", headers=h1).json()["trips"]
        self.assertEqual(len(trips1), 1)

    def test_02_live_osm_search_places_cached_and_detail_never_404s(self):
        """Bug #2: Clicking live-discovered OSM/Nominatim places from search must return 200, never 404."""
        tok = self.client.post("/api/v1/auth/guest-login").json()["access_token"]
        headers = self._headers(tok)

        fake_geo_hits = [
            {
                "place_id": "OSM-N4601279489",
                "name": "Cơm Gà Bà Buội Hội An",
                "address": "22 Phan Chu Trinh, Phường Minh An, Hội An, Quảng Nam",
                "city": "Hội An",
                "lat": 15.8778,
                "lng": 108.3274,
                "osm_type": "restaurant",
                "source": "OSM_NOMINATIM",
                "google_maps_url": "https://www.google.com/maps/search/?api=1&query=15.87780,108.32740",
            }
        ]

        with patch.object(ext, "search_places_global", return_value=fake_geo_hits):
            search_res = self.client.get(
                "/api/v3/explore/places",
                headers=headers,
                params={"destination_id": "hoian", "q": "Cơm Gà Bà Buội", "lat": 15.877, "lng": 108.328},
            )
        self.assertEqual(search_res.status_code, 200)
        body = search_res.json()
        self.assertEqual(body["source_mode"], "LIVE_OSM")
        self.assertEqual(len(body["places"]), 1)
        self.assertEqual(body["places"][0]["place_id"], "OSM-N4601279489")
        self.assertEqual(body["places"][0]["category"], "FOOD")
        self.assertGreater(body["places"][0]["price_max_vnd"], 0)

        # Clicking the search result opens /place/OSM-N4601279489 -> MUST return HTTP 200
        detail = self.client.get("/api/v3/explore/places/OSM-N4601279489", headers=headers)
        self.assertEqual(detail.status_code, 200)
        self.assertEqual(detail.json()["place"]["name"], "Cơm Gà Bà Buội Hội An")

        # Cold-cache fallback via Nominatim /lookup for an uncached OSM ID also returns HTTP 200
        cold_place = ext.build_nominatim_place(
            {
                "place_id": "OSM-W987654321",
                "name": "Chùa Cầu Hội An",
                "address": "Nguyễn Thị Minh Khai, Hội An, Quảng Nam",
                "lat": 15.8771,
                "lng": 108.3261,
                "osm_type": "attraction",
                "source": "OSM_NOMINATIM",
            },
            destination_id="hoian",
        )
        with patch.object(ext, "lookup_osm_place_by_id", return_value=cold_place):
            cold_detail = self.client.get("/api/v3/explore/places/OSM-W987654321", headers=headers)
        self.assertEqual(cold_detail.status_code, 200)
        self.assertEqual(cold_detail.json()["place"]["name"], "Chùa Cầu Hội An")

    def test_03_add_food_from_explore_auto_calculates_cost_for_curated_and_osm(self):
        """Bug #4: Adding food from Explore (curated Da Lat or live OSM) must auto-update estimated trip budget."""
        tok = self.client.post("/api/v1/auth/guest-login").json()["access_token"]
        headers = self._headers(tok)

        trip_res = self.client.post(
            "/api/v3/trips",
            headers=headers,
            json={
                "destination_id": "dalat",
                "title": "Test Chi Phí Ẩm Thực",
                "start_date": "2026-12-20",
                "end_date": "2026-12-21",
                "travel_group": "SOLO",
                "transport_mode": "LOCAL_ONLY",
                "budget_vnd": 2_000_000,
            },
        )
        self.assertEqual(trip_res.status_code, 201)
        trip = trip_res.json()["trip"]
        trip_id = trip["trip_id"]
        initial_food = trip["budget_summary"]["food_estimated_vnd"]
        initial_total = trip["budget_summary"]["total_estimated_vnd"]

        # 1) Add a curated Đà Lạt FOOD place
        foods = self.client.get(
            "/api/v3/explore/places",
            headers=headers,
            params={"destination_id": "dalat", "category": "FOOD", "limit": 3},
        ).json()["places"]
        self.assertTrue(foods)
        curated_food = foods[0]

        add1 = self.client.post(
            f"/api/v3/trips/{trip_id}/days/1/items",
            headers=headers,
            json={"place_id": curated_food["place_id"], "place_snapshot": curated_food},
        )
        self.assertEqual(add1.status_code, 201)
        add1_body = add1.json()
        cost1 = add1_body["added_estimated_cost_vnd"]
        self.assertGreater(cost1, 0)
        bs1 = add1_body["trip"]["budget_summary"]
        self.assertEqual(bs1["food_estimated_vnd"], initial_food + cost1)
        self.assertEqual(bs1["total_estimated_vnd"], initial_total + cost1)
        self.assertEqual(bs1["estimated_remaining_vnd"], 2_000_000 - bs1["total_estimated_vnd"])

        # 2) Add a live OSM FOOD place inside Da Lat (not in curated catalog, even with 0 price range!)
        osm_food_snapshot = {
            "place_id": "OSM-N555666777",
            "destination_id": "dalat",
            "name": "Quán Bún Bò Huế Đà Lạt OSM",
            "category": "FOOD",
            "address": "26 Phan Đình Phùng, Đà Lạt",
            "lat": 11.9462,
            "lng": 108.4351,
            "price_min_vnd": 0,
            "price_max_vnd": 0,
        }
        add2 = self.client.post(
            f"/api/v3/trips/{trip_id}/days/1/items",
            headers=headers,
            json={"place_id": osm_food_snapshot["place_id"], "place_snapshot": osm_food_snapshot},
        )
        self.assertEqual(add2.status_code, 201)
        add2_body = add2.json()
        cost2 = add2_body["added_estimated_cost_vnd"]
        self.assertGreaterEqual(cost2, 80_000)
        bs2 = add2_body["trip"]["budget_summary"]
        self.assertEqual(bs2["food_estimated_vnd"], bs1["food_estimated_vnd"] + cost2)
        self.assertEqual(bs2["total_estimated_vnd"], bs1["total_estimated_vnd"] + cost2)

        # Added OSM snapshot is also cached so clicking it from the trip timeline returns 200
        osm_detail = self.client.get("/api/v3/explore/places/OSM-N555666777", headers=headers)
        self.assertEqual(osm_detail.status_code, 200)
        self.assertEqual(osm_detail.json()["place"]["name"], "Quán Bún Bò Huế Đà Lạt OSM")

    def test_04_sqlite_nested_path_auto_created(self):
        """Bug #3: Nested STA_DATABASE_PATH parent directories are automatically created for persistent volumes."""
        self.assertTrue(self.db_path.parent.is_dir())
        self.assertTrue(self.db_path.is_file())


if __name__ == "__main__":
    unittest.main()
