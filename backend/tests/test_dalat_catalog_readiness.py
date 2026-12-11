"""Automated data-quality & 5-Rule Scheduling State Machine readiness tests for the 815-place Da Lat catalog."""

from __future__ import annotations

import json
from pathlib import Path
import re
import sys
import unittest

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

import location_metadata as loc_meta  # noqa: E402
import travel_store as tstore  # noqa: E402

CATALOG_PATH = BACKEND_DIR / "data" / "dalat_rich_catalog.json"
PHOTOS_DIR = BACKEND_DIR / "static" / "places"

CORE_DALAT_ZONES = (
    "city_center",
    "tuyen_lam_lake",
    "cau_dat",
    "ta_nung",
    "suoi_vang",
    "langbiang_north",
    "suburb_hills",
)

KNOWN_NIGHTLIFE_IDS = (
    "DL-CF-060",
    "DL-CF-064",
    "DL-CF-068",
    "DL-CF-089",
    "DL-CF-090",
    "DL-CF-091",
    "DL-CF-092",
    "DL-FD-157",
    "DL-CF-094",
    "DL-CF-096",
    "DL-CF-100",
    "DL-CF-104",
    "DL-CF-109",
    "DL-CF-110",
)

KNOWN_WELLNESS_REST_IDS = (
    "DL-SG-078",  # Sivananda Yoga Resort · Hồ Tuyền Lâm
    "DL-SG-097",  # Charm Spa Grand Đà Lạt
    "DL-SG-098",  # Đà Lạt Hana Spa
    "DL-SG-111",  # Clover Spa Đà Lạt
)


class DalatCatalogReadinessTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.catalog: list[dict] = json.loads(CATALOG_PATH.read_text(encoding="utf-8-sig"))
        cls.by_id: dict[str, dict] = {p["place_id"]: p for p in cls.catalog}
        cls.in_city: list[dict] = [p for p in cls.catalog if p.get("area") not in ("EN_ROUTE", "HCMC")]

    def test_catalog_size_uniqueness_cleanup_and_local_photos(self) -> None:
        self.assertGreaterEqual(len(self.catalog), 800)
        self.assertGreaterEqual(len(self.in_city), 570)

        # Unique place_ids
        pids = [p["place_id"] for p in self.catalog]
        self.assertEqual(len(pids), len(set(pids)), "Duplicate place_id detected in catalog")

        # Unique Google query_place_ids when present
        gpids: dict[str, str] = {}
        for p in self.catalog:
            url = str(p.get("google_maps_url") or "")
            m = re.search(r"query_place_id=([A-Za-z0-9_-]+)", url)
            if m:
                gpid = m.group(1)
                self.assertNotIn(
                    gpid,
                    gpids,
                    f"Duplicate Google place_id {gpid} shared by {gpids.get(gpid)} and {p['place_id']}",
                )
                gpids[gpid] = p["place_id"]

        # Zero missing or empty local photo files
        missing: list[str] = []
        for p in self.catalog:
            img = str(p.get("image_url") or "")
            if img.startswith("/api/v1/places/photos/"):
                fn = img.rsplit("/", 1)[-1]
                fp = PHOTOS_DIR / fn
                if not fp.is_file() or fp.stat().st_size < 2000:
                    missing.append(f"{p['place_id']}:{fn}")
        self.assertEqual(missing, [], f"Missing or corrupt local photos: {missing[:10]}")

        # Known cleaned/removed IDs must stay absent
        self.assertNotIn("DL-CF-069", self.by_id)
        self.assertNotIn("UT-MED-07", self.by_id)
        self.assertIn("UT-IMP-20", self.by_id)
        self.assertEqual(self.by_id["DL-SG-049"]["name"], "Lê Thơ Art Space")

        # Verified review_count preservation (never fabricated negative/string values)
        non_null_rc = 0
        for p in self.catalog:
            rc = p.get("review_count")
            if rc is not None:
                self.assertIsInstance(rc, int, f"{p['place_id']} review_count must be int|None")
                self.assertGreaterEqual(rc, 0)
                non_null_rc += 1
        self.assertGreaterEqual(non_null_rc, 550)

    def test_100pct_location_metadata_validation_and_guardrails(self) -> None:
        all_errors: list[str] = []
        for p in self.catalog:
            all_errors.extend(loc_meta.validate_location_metadata(p))
        self.assertEqual(all_errors, [], f"location_metadata validation errors: {all_errors[:10]}")

        # Nightlife bars properly tagged
        for pid in KNOWN_NIGHTLIFE_IDS:
            p = self.by_id[pid]
            self.assertEqual(p["venue_purpose"], "nightlife", f"{pid} must be nightlife")
            self.assertTrue(p["alcohol_served"], f"{pid} must serve alcohol")
            self.assertFalse(p["is_post_lunch_friendly"], f"{pid} must not be post-lunch friendly")

        # Night market
        nm = self.by_id["DL-FD-010"]
        self.assertEqual(nm["venue_purpose"], "night_market")
        self.assertEqual(nm["vibe_tag"], "crowded")
        self.assertEqual(nm["energy_cost"], -30)

        # Wellness / Spa / Yoga rest recovery venues
        for pid in KNOWN_WELLNESS_REST_IDS:
            p = self.by_id[pid]
            self.assertEqual(p["venue_purpose"], "rest", f"{pid} must be rest")
            self.assertGreaterEqual(p["energy_cost"], 20, f"{pid} energy_cost must be positive recovery")
            self.assertTrue(p["is_post_lunch_friendly"], f"{pid} must be post-lunch friendly")
            self.assertTrue(p["rain_friendly"], f"{pid} must be rain_friendly")

        # No unrealistic 24/7 opening hours on non-24h core Da Lat sightseeing/food/coffee
        bad_24h: list[str] = []
        for p in self.in_city:
            if p.get("category") in ("SIGHTSEEING", "FOOD", "COFFEE"):
                oh = p.get("opening_hours") or {}
                if oh.get("open") == "00:00" and oh.get("close") == "23:59":
                    if "24h" not in p["name"].lower() and "24/24" not in p["name"].lower():
                        bad_24h.append(p["place_id"])
        self.assertEqual(bad_24h, [], f"Unrealistic 24/7 hours remain on: {bad_24h}")

    def test_five_rule_state_machine_readiness_every_core_dalat_zone(self) -> None:
        by_zone: dict[str, list[dict]] = {z: [] for z in CORE_DALAT_ZONES}
        for p in self.in_city:
            z = p["zone_id"]
            if z in by_zone:
                by_zone[z].append(p)

        for z in CORE_DALAT_ZONES:
            pts = by_zone[z]
            self.assertGreaterEqual(len(pts), 15, f"Zone {z} has too few places: {len(pts)}")

            # Rule 1: Stamina recovery (positive energy_cost non-stay/utility venues)
            recovery = [
                p
                for p in pts
                if p.get("category") not in ("STAY", "UTILITY")
                and p["venue_purpose"] in ("cafe", "rest", "food")
                and p["energy_cost"] >= 10
            ]
            self.assertGreaterEqual(len(recovery), 2, f"Zone {z} lacks stamina recovery candidates")

            # Rule 2: Hunger Guard (real savory meal venues)
            foods = [
                p
                for p in pts
                if p["venue_purpose"] == "food"
                and any(r in ("BREAKFAST", "LUNCH", "DINNER") for r in (p.get("meal_roles") or []))
            ]
            self.assertGreaterEqual(len(foods), 2, f"Zone {z} lacks savory food venues (got {len(foods)})")

            # Rule 3: Post-Lunch Dip (13:00-15:00 friendly non-stay/utility venues)
            post_lunch = [
                p
                for p in pts
                if p["is_post_lunch_friendly"] and p.get("category") not in ("STAY", "UTILITY")
            ]
            self.assertGreaterEqual(len(post_lunch), 2, f"Zone {z} lacks post-lunch friendly venues")

            # Rule 4: Rain Fallback (rain_friendly non-stay/utility venues)
            rain_safe = [
                p
                for p in pts
                if p["rain_friendly"] and p.get("category") not in ("STAY", "UTILITY")
            ]
            self.assertGreaterEqual(len(rain_safe), 2, f"Zone {z} lacks rain-friendly shelter venues")

        # Rule 5: Social Battery & Night Safety diversity globally across Da Lat
        vibes_present = {p["vibe_tag"] for p in self.in_city}
        for expected_vibe in loc_meta.VALID_VIBE_TAGS:
            self.assertIn(expected_vibe, vibes_present, f"Missing vibe_tag {expected_vibe} in Da Lat")
        night_safe_spots = [
            p
            for p in self.in_city
            if p["is_night_safe"] and p["venue_purpose"] in ("food", "cafe", "nightlife", "night_market")
        ]
        self.assertGreaterEqual(len(night_safe_spots), 50)

    def test_travel_store_exposes_review_count_and_master_metadata(self) -> None:
        sample = self.by_id["DL-SG-064"]  # Khu Du Lịch Núi Langbiang (newly merged)
        norm = tstore._normalize_place(sample, default_destination_id="dalat")
        self.assertIn("review_count", norm)
        self.assertIsNone(norm["review_count"])
        for key in (
            "zone_id",
            "route_tag",
            "elevation_level",
            "elevation_warning",
            "min_duration_mins",
            "max_duration_mins",
            "venue_purpose",
            "energy_cost",
            "vibe_tag",
            "is_post_lunch_friendly",
            "alcohol_served",
            "rain_friendly",
            "rain_tolerance_score",
            "solo_rating",
            "solo_vibe",
            "is_night_safe",
            "safety_level_night",
            "estimated_cost_vnd",
        ):
            self.assertIn(key, norm, f"_normalize_place missing key {key}")


if __name__ == "__main__":
    unittest.main()
