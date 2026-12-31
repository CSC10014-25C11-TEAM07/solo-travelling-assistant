"""Commercial Multi-Destination & Multi-Trip Storage Layer for Solo Travelling (v3).

Provides:
- Data-driven Destination registry (Đà Lạt flagship curated + extensible city packs + live discovery).
- Normalized Place catalog across curated JSONs, SQLite admin overrides, and user custom places.
- Saved Places (Wishlist) across destinations.
- Multi-Trip CRUD (Trips, Days, Items, Bookings, Expenses, Checklists, Smart Replan Proposals).
- General Traveler Profile with graceful migration from legacy rider_profiles.
"""

from __future__ import annotations

from datetime import datetime
from functools import lru_cache
import json
import math
import os
from pathlib import Path
from typing import Any
from uuid import uuid4

import auth
import itinerary_store as store
import location_metadata as loc_meta
import upgrade_store as legacy_store

ROOT = Path(__file__).resolve().parent
DESTINATIONS_PATH = ROOT / "data" / "destinations.json"
DESTINATIONS_DATA_DIR = ROOT / "data" / "destinations"

DEFAULT_TRAVELER_PROFILE: dict[str, Any] = {
    "display_name": "",
    "home_city": "TP. Hồ Chí Minh",
    "default_transport": "LOCAL_ONLY",
    "default_group": "SOLO",
    "budget_tier": "MODERATE",
    "travel_styles": ["nature", "food", "coffee", "culture"],
    "preferred_stay_style": "HOTEL",
    "fitness_level": "MODERATE",
    "daily_rhythm": "BALANCED",
    "preferred_pace": "BALANCED",
    "dietary_notes": "",
    "emergency_contact_name": "",
    "emergency_contact_phone": "",
    "ai_memory_summary": "",
    "custom_mood_tags": [],
    "custom_checkin_tags": [],
    "onboarding_completed": False,
}


def initialize_travel_db() -> None:
    schema = (ROOT / "travel_schema.sql").read_text(encoding="utf-8-sig")
    with store.connect() as db, db:
        db.executescript(schema)
        db.execute("BEGIN IMMEDIATE")
        for table, column, declaration in (
            ("trip_items", "time_locked", "INTEGER NOT NULL DEFAULT 0"),
            ("trip_items", "leg_json", "TEXT"),
            ("trips", "party_json", "TEXT"),
            ("traveler_profiles", "fitness_level", "TEXT NOT NULL DEFAULT 'MODERATE'"),
            ("traveler_profiles", "daily_rhythm", "TEXT NOT NULL DEFAULT 'BALANCED'"),
            ("traveler_profiles", "preferred_pace", "TEXT NOT NULL DEFAULT 'BALANCED'"),
            ("traveler_profiles", "custom_mood_tags_json", "TEXT NOT NULL DEFAULT '[]'"),
            ("traveler_profiles", "custom_checkin_tags_json", "TEXT NOT NULL DEFAULT '[]'"),
            ("traveler_profiles", "onboarding_completed", "INTEGER NOT NULL DEFAULT 1"),
            ("trip_stop_checkins", "photo_urls_json", "TEXT NOT NULL DEFAULT '[]'"),
            ("location_metadata", "elevation_warning", "INTEGER NOT NULL DEFAULT 0"),
            ("location_metadata", "open_time", "TEXT NOT NULL DEFAULT '07:00'"),
            ("location_metadata", "close_time", "TEXT NOT NULL DEFAULT '21:30'"),
            ("location_metadata", "min_duration_mins", "INTEGER NOT NULL DEFAULT 45"),
            ("location_metadata", "max_duration_mins", "INTEGER NOT NULL DEFAULT 90"),
            ("location_metadata", "best_time_tags_json", "TEXT NOT NULL DEFAULT '[\"morning\",\"afternoon\"]'"),
            ("location_metadata", "venue_purpose", "TEXT NOT NULL DEFAULT 'attraction'"),
            ("location_metadata", "energy_cost", "INTEGER NOT NULL DEFAULT -10"),
            ("location_metadata", "vibe_tag", "TEXT NOT NULL DEFAULT 'peaceful'"),
            ("location_metadata", "is_post_lunch_friendly", "INTEGER NOT NULL DEFAULT 0"),
            ("location_metadata", "alcohol_served", "INTEGER NOT NULL DEFAULT 0"),
            ("location_metadata", "indoor_outdoor", "TEXT NOT NULL DEFAULT 'mixed'"),
            ("location_metadata", "solo_rating", "INTEGER NOT NULL DEFAULT 4"),
            ("location_metadata", "is_night_safe", "INTEGER NOT NULL DEFAULT 1"),
            ("location_metadata", "estimated_cost_vnd", "INTEGER NOT NULL DEFAULT 0"),
        ):
            if column not in {row["name"] for row in db.execute(f"PRAGMA table_info({table})")}:
                db.execute(f"ALTER TABLE {table} ADD COLUMN {column} {declaration}")
        db.execute(
            """
            CREATE INDEX IF NOT EXISTS idx_location_metadata_bio
                ON location_metadata (destination_id, venue_purpose, energy_cost, is_post_lunch_friendly, vibe_tag)
            """
        )
        # Relax legacy CHECK (duration_minutes >= 5) on existing SQLite DBs so 1-4 minute edits succeed.
        ddl_row = db.execute(
            "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'trip_items'"
        ).fetchone()
        if ddl_row and ddl_row["sql"] and "duration_minutes >= 5" in ddl_row["sql"]:
            db.execute("PRAGMA foreign_keys = OFF")
            db.execute(
                """
                CREATE TABLE trip_items_migrated (
                    item_id TEXT PRIMARY KEY NOT NULL,
                    day_id TEXT NOT NULL REFERENCES trip_days(day_id) ON DELETE CASCADE,
                    sort_order INTEGER NOT NULL DEFAULT 0,
                    item_type TEXT NOT NULL DEFAULT 'SIGHTSEEING'
                        CHECK (item_type IN ('SIGHTSEEING', 'FOOD', 'CAFE', 'STAY', 'TRANSPORT', 'ACTIVITY', 'NOTE')),
                    place_id TEXT,
                    title TEXT NOT NULL,
                    address TEXT NOT NULL DEFAULT '',
                    lat REAL,
                    lng REAL,
                    start_time TEXT NOT NULL,
                    end_time TEXT NOT NULL,
                    duration_minutes INTEGER NOT NULL DEFAULT 60 CHECK (duration_minutes >= 1),
                    estimated_cost_vnd INTEGER NOT NULL DEFAULT 0 CHECK (estimated_cost_vnd >= 0),
                    booking_code TEXT NOT NULL DEFAULT '',
                    notes TEXT NOT NULL DEFAULT '',
                    status TEXT NOT NULL DEFAULT 'PLANNED'
                        CHECK (status IN ('PLANNED', 'VISITED', 'SKIPPED')),
                    image_url TEXT NOT NULL DEFAULT '',
                    environment TEXT NOT NULL DEFAULT 'MIXED',
                    time_locked INTEGER NOT NULL DEFAULT 0,
                    leg_json TEXT,
                    opening_hours_json TEXT NOT NULL DEFAULT '{}',
                    created_at TEXT NOT NULL
                )
                """
            )
            cols = (
                "item_id, day_id, sort_order, item_type, place_id, title, address, lat, lng, "
                "start_time, end_time, duration_minutes, estimated_cost_vnd, booking_code, notes, "
                "status, image_url, environment, time_locked, leg_json, opening_hours_json, created_at"
            )
            db.execute(f"INSERT INTO trip_items_migrated ({cols}) SELECT {cols} FROM trip_items")
            db.execute("DROP TABLE trip_items")
            db.execute("ALTER TABLE trip_items_migrated RENAME TO trip_items")
            db.execute(
                "CREATE INDEX IF NOT EXISTS idx_trip_items_day_order ON trip_items (day_id, sort_order, start_time)"
            )
            db.execute("PRAGMA foreign_keys = ON")

        # Relax legacy CHECK (mood IN (...)) on trip_stop_checkins so users can save custom mood tags.
        chk_ddl_row = db.execute(
            "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'trip_stop_checkins'"
        ).fetchone()
        if chk_ddl_row and chk_ddl_row["sql"] and "CHECK (mood IN" in chk_ddl_row["sql"]:
            db.execute("PRAGMA foreign_keys = OFF")
            db.execute(
                """
                CREATE TABLE trip_stop_checkins_migrated (
                    checkin_id TEXT PRIMARY KEY NOT NULL,
                    trip_id TEXT NOT NULL REFERENCES trips(trip_id) ON DELETE CASCADE,
                    item_id TEXT NOT NULL,
                    user_id TEXT NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
                    place_id TEXT,
                    method TEXT NOT NULL CHECK (method IN ('GPS_VERIFIED', 'PHOTO_ASSISTED', 'SELF_LOGGED')),
                    user_lat REAL,
                    user_lng REAL,
                    accuracy_m REAL,
                    distance_m REAL,
                    implied_speed_kmh REAL,
                    flags_json TEXT NOT NULL DEFAULT '[]',
                    trust_weight REAL NOT NULL DEFAULT 0.0 CHECK (trust_weight BETWEEN 0.0 AND 1.0),
                    mood TEXT NOT NULL DEFAULT '',
                    note TEXT NOT NULL DEFAULT '',
                    photo_url TEXT NOT NULL DEFAULT '',
                    photo_urls_json TEXT NOT NULL DEFAULT '[]',
                    actual_cost_vnd INTEGER NOT NULL DEFAULT 0 CHECK (actual_cost_vnd >= 0),
                    checked_in_at TEXT NOT NULL,
                    client_captured_at TEXT,
                    created_at TEXT NOT NULL,
                    UNIQUE (trip_id, item_id)
                )
                """
            )
            chk_cols = (
                "checkin_id, trip_id, item_id, user_id, place_id, method, user_lat, user_lng, "
                "accuracy_m, distance_m, implied_speed_kmh, flags_json, trust_weight, mood, note, "
                "photo_url, photo_urls_json, actual_cost_vnd, checked_in_at, client_captured_at, created_at"
            )
            db.execute(f"INSERT INTO trip_stop_checkins_migrated ({chk_cols}) SELECT {chk_cols} FROM trip_stop_checkins")
            db.execute("DROP TABLE trip_stop_checkins")
            db.execute("ALTER TABLE trip_stop_checkins_migrated RENAME TO trip_stop_checkins")
            db.execute(
                "CREATE INDEX IF NOT EXISTS idx_trip_stop_checkins_trip ON trip_stop_checkins (trip_id, checked_in_at ASC)"
            )
            db.execute(
                "CREATE INDEX IF NOT EXISTS idx_trip_stop_checkins_user ON trip_stop_checkins (user_id, method, checked_in_at DESC)"
            )
            db.execute("PRAGMA foreign_keys = ON")
    sync_location_metadata_table()


def sync_location_metadata_table(*, force: bool = False) -> int:
    """Populate/refresh the strongly-typed SQLite `location_metadata` table from curated catalogs."""
    curated = load_curated_places(None, include_en_route=True, include_hcmc=True)
    if not curated:
        return 0
    with store.connect() as db:
        existing_count = int(db.execute("SELECT COUNT(*) FROM location_metadata").fetchone()[0])
    if not force and existing_count >= len(curated):
        return existing_count

    now = store.utc_now()
    rows = [
        (
            p["place_id"],
            p["destination_id"],
            p["name"],
            p["category"],
            p["zone_id"],
            p["route_tag"],
            float(p["lat"]),
            float(p["lng"]),
            int(p["elevation_level"]),
            p["elevation_tier"],
            1 if p["elevation_warning"] else 0,
            p["open_time"],
            p["close_time"],
            int(p["min_duration_mins"]),
            int(p["max_duration_mins"]),
            json.dumps(p["best_time_tags"], ensure_ascii=False),
            json.dumps(p["time_of_day_tags"], ensure_ascii=False),
            1 if p["sunset_sunrise_dependent"] else 0,
            p["celestial_window"],
            p["venue_purpose"],
            p["energy_level"],
            int(p["energy_cost"]),
            p["vibe_tag"],
            1 if p["is_post_lunch_friendly"] else 0,
            1 if p["alcohol_served"] else 0,
            int(p["typical_duration_min"]),
            int(p["typical_duration_max"]),
            json.dumps(p["operating_hours"], ensure_ascii=False),
            p["indoor_outdoor"],
            p["venue_type"],
            1 if p["rain_friendly"] else 0,
            float(p["rain_tolerance_score"]),
            int(p["solo_rating"]),
            p["solo_vibe"],
            float(p["solo_suitability_score"]),
            1 if p["is_night_safe"] else 0,
            int(p["safety_level_night"]),
            float(p["safety_score_night"]),
            int(p["estimated_cost_vnd"]),
            now,
        )
        for p in curated
    ]
    with store.connect() as db, db:
        db.executemany(
            """
            INSERT OR REPLACE INTO location_metadata (
                place_id, destination_id, name, category,
                zone_id, route_tag, lat, lng, elevation_level, elevation_tier, elevation_warning,
                open_time, close_time, min_duration_mins, max_duration_mins, best_time_tags_json,
                time_of_day_tags_json, sunset_sunrise_dependent, celestial_window,
                venue_purpose, energy_level, energy_cost, vibe_tag, is_post_lunch_friendly, alcohol_served,
                typical_duration_min, typical_duration_max, operating_hours_json,
                indoor_outdoor, venue_type, rain_friendly, rain_tolerance_score,
                solo_rating, solo_vibe, solo_suitability_score, is_night_safe,
                safety_level_night, safety_score_night, estimated_cost_vnd,
                updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            rows,
        )
    return len(rows)


def _deserialize_location_metadata_row(row: Any) -> dict[str, Any]:
    return {
        "place_id": row["place_id"],
        "destination_id": row["destination_id"],
        "name": row["name"],
        "category": row["category"],
        "zone_id": row["zone_id"],
        "route_tag": row["route_tag"],
        "lat": float(row["lat"]),
        "lng": float(row["lng"]),
        "elevation_level": int(row["elevation_level"]),
        "elevation_tier": row["elevation_tier"],
        "elevation_warning": bool(row["elevation_warning"]),
        "open_time": row["open_time"],
        "close_time": row["close_time"],
        "min_duration_mins": int(row["min_duration_mins"]),
        "max_duration_mins": int(row["max_duration_mins"]),
        "best_time_tags": json.loads(row["best_time_tags_json"]),
        "time_of_day_tags": json.loads(row["time_of_day_tags_json"]),
        "sunset_sunrise_dependent": bool(row["sunset_sunrise_dependent"]),
        "celestial_window": row["celestial_window"],
        "venue_purpose": row["venue_purpose"],
        "energy_level": row["energy_level"],
        "energy_cost": int(row["energy_cost"]),
        "vibe_tag": row["vibe_tag"],
        "is_post_lunch_friendly": bool(row["is_post_lunch_friendly"]),
        "alcohol_served": bool(row["alcohol_served"]),
        "typical_duration_min": int(row["typical_duration_min"]),
        "typical_duration_max": int(row["typical_duration_max"]),
        "operating_hours": json.loads(row["operating_hours_json"]),
        "indoor_outdoor": row["indoor_outdoor"],
        "venue_type": row["venue_type"],
        "rain_friendly": bool(row["rain_friendly"]),
        "rain_tolerance_score": float(row["rain_tolerance_score"]),
        "solo_rating": int(row["solo_rating"]),
        "solo_vibe": row["solo_vibe"],
        "solo_suitability_score": float(row["solo_suitability_score"]),
        "is_night_safe": bool(row["is_night_safe"]),
        "safety_level_night": int(row["safety_level_night"]),
        "safety_score_night": float(row["safety_score_night"]),
        "estimated_cost_vnd": int(row["estimated_cost_vnd"]),
    }


def get_location_metadata(place_id: str) -> dict[str, Any] | None:
    with store.connect() as db:
        row = db.execute("SELECT * FROM location_metadata WHERE place_id = ?", (place_id,)).fetchone()
    return _deserialize_location_metadata_row(row) if row else None


def query_location_metadata(
    *,
    destination_id: str | None = "dalat",
    zone_id: str | None = None,
    rain_friendly: bool | None = None,
    min_rain_tolerance: float | None = None,
    max_elevation_level: int | None = None,
    min_safety_level_night: int | None = None,
    energy_level: str | None = None,
    solo_vibe: str | None = None,
    limit: int = 200,
) -> list[dict[str, Any]]:
    clauses: list[str] = []
    params: list[Any] = []
    if destination_id:
        clauses.append("destination_id = ?")
        params.append(destination_id.strip().lower())
    if zone_id:
        clauses.append("zone_id = ?")
        params.append(zone_id.strip().lower())
    if rain_friendly is not None:
        clauses.append("rain_friendly = ?")
        params.append(1 if rain_friendly else 0)
    if min_rain_tolerance is not None:
        clauses.append("rain_tolerance_score >= ?")
        params.append(float(min_rain_tolerance))
    if max_elevation_level is not None:
        clauses.append("elevation_level <= ?")
        params.append(int(max_elevation_level))
    if min_safety_level_night is not None:
        clauses.append("safety_level_night >= ?")
        params.append(int(min_safety_level_night))
    if energy_level:
        clauses.append("energy_level = ?")
        params.append(energy_level.strip().lower())
    if solo_vibe:
        clauses.append("solo_vibe = ?")
        params.append(solo_vibe.strip().lower())
    where = f"WHERE {' AND '.join(clauses)}" if clauses else ""
    params.append(max(1, min(1000, int(limit))))
    with store.connect() as db:
        rows = db.execute(
            f"SELECT * FROM location_metadata {where} ORDER BY rain_tolerance_score DESC, solo_suitability_score DESC LIMIT ?",
            tuple(params),
        ).fetchall()
    return [_deserialize_location_metadata_row(r) for r in rows]


def haversine_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    r = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lng2 - lng1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return r * 2 * math.atan2(math.sqrt(a), math.sqrt(1 - a))


def estimate_travel_minutes(
    lat1: float,
    lng1: float,
    lat2: float,
    lng2: float,
    transport_mode: str = "LOCAL_ONLY",
) -> tuple[float, int]:
    """Return (road_km, duration_minutes) calibrated realistically by transport mode."""
    straight = haversine_km(lat1, lng1, lat2, lng2)
    if straight < 0.15:
        return round(straight, 2), 3
    winding = 1.28 if straight < 15 else 1.32
    road_km = round(straight * winding, 1)
    mode = (transport_mode or "LOCAL_ONLY").upper()
    if road_km <= 0.8 and mode in ("LOCAL_ONLY", "FLIGHT", "BUS", "TRAIN"):
        speed = 5.0  # short walk
    elif mode == "MOTORBIKE":
        speed = 42.0 if road_km > 25 else 26.0
    elif mode == "CAR":
        speed = 52.0 if road_km > 25 else 28.0
    else:
        # Taxi / Grab / rental within destination
        speed = 46.0 if road_km > 25 else 26.0
    minutes = max(4, int(round((road_km / speed) * 60)))
    return road_km, minutes


def _to_min(hhmm: str) -> int:
    try:
        h, m = map(int, str(hhmm).strip().split(":")[:2])
        return h * 60 + m
    except Exception:
        return 0


def is_place_open_at(place: dict[str, Any], hhmm: str | None = None) -> bool:
    hours = place.get("opening_hours") or {}
    open_s = hours.get("open")
    close_s = hours.get("close")
    if not open_s or not close_s:
        return True
    if open_s == "00:00" and close_s in ("23:59", "24:00"):
        return True
    now_m = _to_min(hhmm) if hhmm else (datetime.now().hour * 60 + datetime.now().minute)
    open_m = _to_min(open_s)
    close_m = _to_min(close_s)
    if close_m < open_m:
        return now_m >= open_m or now_m <= close_m
    return open_m <= now_m <= close_m


# ==================== DESTINATIONS REGISTRY ====================


@lru_cache(maxsize=1)
def load_destinations() -> list[dict[str, Any]]:
    if not DESTINATIONS_PATH.is_file():
        return []
    return json.loads(DESTINATIONS_PATH.read_text(encoding="utf-8-sig"))


def get_destination(destination_id: str) -> dict[str, Any] | None:
    key = (destination_id or "").strip().lower()
    for dest in load_destinations():
        if dest["destination_id"].lower() == key or dest["slug"].lower() == key:
            return dict(dest)
    return None


def find_destination_by_query(query: str) -> dict[str, Any] | None:
    q = (query or "").strip().lower()
    if not q:
        return None
    for dest in load_destinations():
        hay = f"{dest['destination_id']} {dest['name']} {dest['region']}".lower()
        if q in hay or dest["name"].lower() in q:
            return dict(dest)
    return None


# ==================== NORMALIZED MULTI-DESTINATION PLACE CATALOG ====================


def _normalize_category(raw_cat: str) -> str:
    cat = (raw_cat or "SIGHTSEEING").upper()
    if cat == "COFFEE":
        return "CAFE"
    if cat in ("STAY", "FOOD", "CAFE", "SIGHTSEEING", "EXPERIENCE", "UTILITY", "EN_ROUTE_REST"):
        return cat
    return "SIGHTSEEING"


def _compute_price_level(category: str, pmin: int, pmax: int) -> int:
    avg = (pmin + max(pmin, pmax)) / 2
    if avg <= 0:
        return 1
    if category == "STAY":
        if avg < 450_000:
            return 1
        if avg < 900_000:
            return 2
        if avg < 1_800_000:
            return 3
        return 4
    if avg < 60_000:
        return 1
    if avg < 150_000:
        return 2
    if avg < 320_000:
        return 3
    return 4


def _derive_place_subcategory(raw: dict[str, Any], norm_cat: str) -> str:
    """Derive a clean, granular user-facing service/category tag without breaking core category invariants."""
    if norm_cat == "EN_ROUTE_REST":
        return "REST_STOP"
    if norm_cat == "UTILITY":
        pid = str(raw.get("place_id") or "")
        tags = {str(x).lower() for x in (raw.get("interests") or [])}
        if "motorbike_rental" in tags or "car_rental" in tags:
            return "RENTAL"
        if "medical" in tags or pid.startswith("UT-MED"):
            return "MEDICAL"
        if "ev_charging" in tags or pid.startswith("UT-EV"):
            return "EV_CHARGING"
        if "fuel" in tags or pid.startswith("UT-FUEL"):
            return "FUEL"
        if "rescue" in tags or pid.startswith("UT-FIX"):
            return "REPAIR"
        return "UTILITY"
    return norm_cat


def _normalize_place(raw: dict[str, Any], default_destination_id: str = "dalat") -> dict[str, Any]:
    cat = _normalize_category(raw.get("category", "SIGHTSEEING"))
    subcat = _derive_place_subcategory(raw, cat)
    pmin = int(raw.get("price_min_vnd") or 0)
    pmax = int(raw.get("price_max_vnd") or pmin)
    area = str(raw.get("area") or "CENTER")
    dest_id = str(raw.get("destination_id") or default_destination_id)
    meta = loc_meta.derive_location_metadata(
        {**raw, "category": cat, "destination_id": dest_id},
        destination_id=dest_id,
        refine_existing=False,
    )
    hours = meta["operating_hours"]
    tips = str(raw.get("tips") or raw.get("solo_tips") or "").strip()
    visit_dur = raw.get("visit_duration_minutes")
    if visit_dur is None:
        if cat == "STAY":
            visit_dur = 30
        elif cat == "UTILITY":
            visit_dur = 20
        else:
            visit_dur = int(round((meta["typical_duration_min"] + meta["typical_duration_max"]) / 2.0 / 5.0) * 5)
    return {
        "place_id": str(raw["place_id"]),
        "destination_id": dest_id,
        "name": str(raw["name"]),
        "category": cat,
        "subcategory": subcat,
        "legacy_category": str(raw.get("category") or cat),
        "area": area,
        "address": str(raw.get("address") or ""),
        "lat": float(raw["lat"]),
        "lng": float(raw["lng"]),
        "dist_to_center_km": raw.get("dist_to_center_km"),
        "environment": meta["venue_type"].upper(),
        "road_difficulty": str(raw.get("road_difficulty") or "EASY").upper(),
        "rating": round(float(raw.get("rating") or 4.5), 1),
        "review_count": int(raw["review_count"]) if isinstance(raw.get("review_count"), int) and raw["review_count"] >= 0 else None,
        "price_min_vnd": pmin,
        "price_max_vnd": pmax,
        "price_level": _compute_price_level(cat, pmin, pmax),
        "interests": list(raw.get("interests") or []),
        "best_time_of_day": list(raw.get("best_time_of_day") or ["MORNING", "AFTERNOON"]),
        "meal_roles": list(raw.get("meal_roles") or []),
        "ideal_time_slots": list(raw.get("ideal_time_slots") or []),
        "suitable_groups": list(raw.get("suitable_groups") or []),
        "vibe_tags": list(raw.get("vibe_tags") or []),
        "visit_duration_minutes": int(visit_dur),
        "opening_hours": {"open": str(hours.get("open", "07:00")), "close": str(hours.get("close", "21:30"))},
        # Strongly-typed 5-group Master Schema metadata flags & continuous weight scores
        "zone_id": meta["zone_id"],
        "route_tag": meta["route_tag"],
        "elevation_level": meta["elevation_level"],
        "elevation_tier": meta["elevation_tier"],
        "elevation_warning": meta["elevation_warning"],
        "open_time": meta["open_time"],
        "close_time": meta["close_time"],
        "min_duration_mins": meta["min_duration_mins"],
        "max_duration_mins": meta["max_duration_mins"],
        "best_time_tags": meta["best_time_tags"],
        "time_of_day_tags": meta["time_of_day_tags"],
        "sunset_sunrise_dependent": meta["sunset_sunrise_dependent"],
        "celestial_window": meta["celestial_window"],
        "venue_purpose": meta["venue_purpose"],
        "energy_level": meta["energy_level"],
        "energy_cost": meta["energy_cost"],
        "vibe_tag": meta["vibe_tag"],
        "is_post_lunch_friendly": meta["is_post_lunch_friendly"],
        "alcohol_served": meta["alcohol_served"],
        "typical_duration_min": meta["typical_duration_min"],
        "typical_duration_max": meta["typical_duration_max"],
        "operating_hours": meta["operating_hours"],
        "indoor_outdoor": meta["indoor_outdoor"],
        "venue_type": meta["venue_type"],
        "rain_friendly": meta["rain_friendly"],
        "rain_tolerance_score": meta["rain_tolerance_score"],
        "solo_rating": meta["solo_rating"],
        "solo_vibe": meta["solo_vibe"],
        "solo_suitability_score": meta["solo_suitability_score"],
        "is_night_safe": meta["is_night_safe"],
        "safety_level_night": meta["safety_level_night"],
        "safety_score_night": meta["safety_score_night"],
        "estimated_cost_vnd": meta["estimated_cost_vnd"],
        "highlights": list(raw.get("highlights") or raw.get("social_highlights") or []),
        "tips": tips,
        "warnings": list(raw.get("warnings") or []),
        "image_url": str(raw.get("image_url") or ""),
        "google_maps_url": str(
            raw.get("google_maps_url")
            or f"https://www.google.com/maps/search/?api=1&query={float(raw['lat']):.5f},{float(raw['lng']):.5f}"
        ),
        "website_url": str(raw.get("website_url") or ""),
        "fanpage_url": str(raw.get("fanpage_url") or ""),
        "phone": str(raw.get("phone") or ""),
        "source": str(raw.get("verified_source") or raw.get("source_platform") or "CURATED"),
        "is_custom": bool(raw.get("is_custom", False)),
    }


def load_curated_places(
    destination_id: str | None = None,
    *,
    include_en_route: bool = False,
    include_hcmc: bool = False,
) -> list[dict[str, Any]]:
    """Load curated places for one or all destinations.

    - `dalat`: backed by verified `dalat_rich_catalog.json` + SQLite overrides.
    - `include_en_route=True`: includes TP.HCM <-> Da Lat corridor (`EN_ROUTE`) stops
      while excluding the HCMC start anchor (`area == 'HCMC'`) unless `include_hcmc=True`.
    - Any future `backend/data/destinations/<slug>/places.json` is automatically discovered!
    """
    out: list[dict[str, Any]] = []
    target = (destination_id or "").strip().lower()

    if not target or target == "dalat":
        for item in legacy_store.load_rich_catalog():
            area = str(item.get("area") or "")
            if area == "HCMC" and not include_hcmc:
                continue
            if area == "EN_ROUTE" and not include_en_route:
                continue
            out.append(_normalize_place(item, default_destination_id="dalat"))

    if DESTINATIONS_DATA_DIR.is_dir():
        for slug_dir in sorted(DESTINATIONS_DATA_DIR.iterdir()):
            if not slug_dir.is_dir():
                continue
            slug = slug_dir.name.lower()
            if target and slug != target:
                continue
            places_file = slug_dir / "places.json"
            if places_file.is_file():
                try:
                    raw_items = json.loads(places_file.read_text(encoding="utf-8-sig"))
                    for item in raw_items:
                        out.append(_normalize_place(item, default_destination_id=slug))
                except Exception:
                    continue
    return out


def cache_discovered_places(places: list[dict[str, Any]]) -> int:
    """Persist live-discovered OSM/Nominatim/AI places so detail lookups & add-to-trip never 404."""
    valid = [p for p in places if isinstance(p, dict) and p.get("place_id") and p.get("name")]
    if not valid:
        return 0
    now = store.utc_now()
    rows: list[tuple[str, str, str, str]] = []
    for raw in valid:
        pid = str(raw["place_id"]).strip()
        if not pid:
            continue
        dest_id = str(raw.get("destination_id") or "").strip().lower()
        if not dest_id and raw.get("lat") is not None and raw.get("lng") is not None:
            dest_id = _infer_destination_from_coords(float(raw["lat"]), float(raw["lng"]))
        dest_id = dest_id or "custom"
        payload = dict(raw)
        payload["place_id"] = pid
        payload["destination_id"] = dest_id
        rows.append((pid, dest_id, json.dumps(payload, ensure_ascii=False), now))
    if not rows:
        return 0
    try:
        with store.connect() as db, db:
            db.execute(
                """
                CREATE TABLE IF NOT EXISTS discovered_places (
                    place_id TEXT PRIMARY KEY NOT NULL,
                    destination_id TEXT NOT NULL DEFAULT 'custom',
                    payload_json TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                )
                """
            )
            db.executemany(
                """
                INSERT INTO discovered_places (place_id, destination_id, payload_json, updated_at)
                VALUES (?, ?, ?, ?)
                ON CONFLICT(place_id) DO UPDATE SET
                    destination_id = excluded.destination_id,
                    payload_json = excluded.payload_json,
                    updated_at = excluded.updated_at
                """,
                rows,
            )
    except Exception:
        return 0
    return len(rows)


def get_discovered_place(place_id: str) -> dict[str, Any] | None:
    pid = (place_id or "").strip()
    if not pid:
        return None
    try:
        with store.connect() as db:
            row = db.execute(
                "SELECT payload_json, destination_id FROM discovered_places WHERE place_id = ?",
                (pid,),
            ).fetchone()
    except Exception:
        return None
    if row is None:
        return None
    try:
        raw = json.loads(row["payload_json"])
        if not isinstance(raw, dict) or not raw.get("name"):
            return None
        dest_id = str(raw.get("destination_id") or row["destination_id"] or "custom")
        if raw.get("lat") is not None and raw.get("lng") is not None:
            return _normalize_place(raw, default_destination_id=dest_id)
        return raw
    except Exception:
        return None


def list_discovered_places(destination_id: str, *, limit: int = 20) -> list[dict[str, Any]]:
    dest_key = (destination_id or "").strip().lower()
    if not dest_key:
        return []
    try:
        with store.connect() as db:
            rows = db.execute(
                """
                SELECT payload_json, destination_id FROM discovered_places
                WHERE destination_id = ?
                ORDER BY updated_at DESC
                LIMIT ?
                """,
                (dest_key, max(1, min(100, int(limit)))),
            ).fetchall()
    except Exception:
        return []
    out: list[dict[str, Any]] = []
    for row in rows:
        try:
            raw = json.loads(row["payload_json"])
            if isinstance(raw, dict) and raw.get("name") and raw.get("lat") is not None and raw.get("lng") is not None:
                out.append(_normalize_place(raw, default_destination_id=dest_key))
        except Exception:
            continue
    return out


def catalog_by_id(user_id: str | None = None, *, include_en_route: bool = True) -> dict[str, dict[str, Any]]:
    mapping = {
        p["place_id"]: p
        for p in load_curated_places(None, include_en_route=include_en_route, include_hcmc=include_en_route)
    }
    if user_id:
        for custom in legacy_store.list_custom_places(user_id):
            dest_id = _infer_destination_from_coords(float(custom["lat"]), float(custom["lng"]))
            mapping[custom["place_id"]] = _normalize_place(custom, default_destination_id=dest_id)
        for saved in list_saved_places(user_id):
            snap = saved.get("place")
            if snap and snap.get("place_id") and snap["place_id"] not in mapping:
                mapping[snap["place_id"]] = snap
    return mapping


def _infer_destination_from_coords(lat: float, lng: float) -> str:
    best_id = "dalat"
    best_dist = 999999.0
    for dest in load_destinations():
        d = haversine_km(lat, lng, float(dest["lat"]), float(dest["lng"]))
        if d < best_dist:
            best_dist = d
            best_id = dest["destination_id"]
    return best_id if best_dist <= 80.0 else "custom"


_CORRIDOR_QUERY_HINTS = (
    "vinfast", "tram sac", "sac xe", "ev_charging", "petrolimex", "cay xang", "tram xang",
    "tram dung", "dung chan", "sua xe", "va vo", "cuu ho", "dau giay", "dinh quan",
    "tan phu", "madagui", "da huoai", "bao loc", "di linh", "duc trong", "long thanh",
    "cao toc", "ql20", "quoc lo 20", "la nga", "gia kiem", "lien nghia", "doc tuyen",
    "pongour", "bobla", "lien khuong", "thung lung xanh",
)


def _strip_vi_accents(text: str) -> str:
    import unicodedata
    s = (text or "").lower().replace("đ", "d")
    s = unicodedata.normalize("NFD", s)
    return "".join(ch for ch in s if unicodedata.category(ch) != "Mn")


_SUBCATEGORY_FILTERS = {"EV_CHARGING", "FUEL", "REPAIR", "MEDICAL", "REST_STOP", "RENTAL"}


def query_places(
    *,
    user_id: str | None = None,
    destination_id: str | None = "dalat",
    category: str | None = None,
    q: str | None = None,
    min_price: int | None = None,
    max_price: int | None = None,
    min_rating: float | None = None,
    environment: str | None = None,
    open_now: bool = False,
    lat: float | None = None,
    lng: float | None = None,
    radius_km: float | None = None,
    sort: str = "recommended",
    include_en_route: bool = False,
    limit: int = 100,
) -> list[dict[str, Any]]:
    raw_cat = (category or "").strip().upper()
    en_route_only = raw_cat == "EN_ROUTE"
    subcat_filter = (
        "REST_STOP"
        if raw_cat == "EN_ROUTE_REST"
        else (raw_cat if raw_cat in _SUBCATEGORY_FILTERS else None)
    )
    query_text = (q or "").strip().lower()
    query_norm = _strip_vi_accents(query_text)
    effective_include_en_route = (
        include_en_route
        or en_route_only
        or subcat_filter is not None
        or (bool(query_norm) and any(h in query_norm for h in _CORRIDOR_QUERY_HINTS))
    )
    items = load_curated_places(destination_id, include_en_route=effective_include_en_route)
    if user_id:
        for custom in legacy_store.list_custom_places(user_id):
            dest_id = _infer_destination_from_coords(float(custom["lat"]), float(custom["lng"]))
            if destination_id and dest_id != destination_id.lower():
                continue
            items.insert(0, _normalize_place(custom, default_destination_id=dest_id))

    norm_cat = (
        None
        if (not raw_cat or en_route_only or subcat_filter is not None)
        else _normalize_category(raw_cat)
    )
    dest_obj = get_destination(destination_id) if destination_id else None
    ref_lat = lat if lat is not None else (float(dest_obj["center_lat"]) if dest_obj else None)
    ref_lng = lng if lng is not None else (float(dest_obj["center_lng"]) if dest_obj else None)

    results: list[dict[str, Any]] = []
    for item in items:
        if en_route_only and item.get("area") != "EN_ROUTE":
            continue
        if subcat_filter and item.get("subcategory") != subcat_filter:
            continue
        if norm_cat:
            if norm_cat == "SIGHTSEEING":
                if item["category"] not in ("SIGHTSEEING", "EXPERIENCE"):
                    continue
            elif item["category"] != norm_cat:
                continue
        if environment and item["environment"] != environment.upper():
            continue
        if min_price is not None and item["price_max_vnd"] < min_price:
            continue
        if max_price is not None and item["price_min_vnd"] > max_price:
            continue
        if min_rating is not None and item["rating"] < min_rating:
            continue
        if open_now and not is_place_open_at(item):
            continue
        if query_text:
            hay = " ".join([
                item["name"],
                item["address"],
                item["area"],
                item["tips"],
                " ".join(item["highlights"]),
                " ".join(item["interests"]),
            ]).lower()
            if query_text not in hay and query_norm not in _strip_vi_accents(hay):
                continue

        entry = dict(item)
        entry["is_open_now"] = is_place_open_at(entry)
        if ref_lat is not None and ref_lng is not None:
            dist = round(haversine_km(ref_lat, ref_lng, entry["lat"], entry["lng"]), 2)
            if lat is not None and lng is not None and radius_km is not None and dist > radius_km:
                continue
            entry["distance_km"] = dist
            _, eta = estimate_travel_minutes(ref_lat, ref_lng, entry["lat"], entry["lng"])
            entry["eta_minutes"] = eta
        results.append(entry)

    sort_key = (sort or "recommended").lower()
    if sort_key == "rating":
        results.sort(key=lambda x: (-x["rating"], x.get("distance_km", 999), x["name"]))
    elif sort_key == "price_asc":
        results.sort(key=lambda x: (x["price_min_vnd"], -x["rating"], x["name"]))
    elif sort_key == "price_desc":
        results.sort(key=lambda x: (-x["price_max_vnd"], -x["rating"], x["name"]))
    elif sort_key == "distance":
        results.sort(key=lambda x: (x.get("distance_km", 9999), -x["rating"]))
    else:
        # Recommended / Relevance: prioritize exact & title query matches, then rating & proximity
        def _relevance_key(x: dict[str, Any]):
            match_rank = 0
            if query_norm:
                name_norm = _strip_vi_accents(x["name"].lower())
                if name_norm == query_norm:
                    match_rank = 4
                elif name_norm.startswith(query_norm):
                    match_rank = 3
                elif query_norm in name_norm:
                    match_rank = 2
                else:
                    match_rank = 1
            return (
                match_rank,
                x["category"] != "UTILITY",
                round(x["rating"], 1),
                -(x.get("distance_km", 5.0) * 0.04),
                x["name"],
            )

        results.sort(key=_relevance_key, reverse=True)
    return results[:limit]


# ==================== TRAVELER PROFILE ====================


def _build_traveler_summary(profile: dict[str, Any]) -> str:
    t_map = {
        "FLIGHT": "Máy bay",
        "CAR": "Ô tô",
        "BUS": "Xe khách",
        "TRAIN": "Tàu hỏa",
        "MOTORBIKE": "Xe máy",
        "LOCAL_ONLY": "Tự túc linh hoạt",
    }
    g_map = {"SOLO": "Đi một mình", "COUPLE": "Cặp đôi", "FRIENDS": "Nhóm bạn", "FAMILY": "Gia đình"}
    b_map = {"BUDGET": "Tiết kiệm", "MODERATE": "Cân bằng", "COMFORT": "Thoải mái", "LUXURY": "Cao cấp"}
    f_map = {"LIGHT": "Thể lực nhẹ nhàng", "MODERATE": "Thể lực vừa phải", "ACTIVE": "Năng động"}
    r_map = {"EARLY_BIRD": "Dậy sớm", "BALANCED": "Giờ giấc cân bằng", "LATE_RISER": "Khởi hành muộn"}
    parts = [
        g_map.get(profile.get("default_group", "SOLO"), "Đi một mình"),
        t_map.get(profile.get("default_transport", "LOCAL_ONLY"), "Tự túc linh hoạt"),
        f"Ngân sách {b_map.get(profile.get('budget_tier', 'MODERATE'), 'Cân bằng')}",
        f_map.get(profile.get("fitness_level", "MODERATE"), "Thể lực vừa phải"),
        r_map.get(profile.get("daily_rhythm", "BALANCED"), "Giờ giấc cân bằng"),
    ]
    if profile.get("home_city"):
        parts.append(f"Từ {profile['home_city']}")
    return " · ".join(parts)


def get_traveler_profile(user_id: str) -> dict[str, Any]:
    with store.connect() as db:
        row = db.execute("SELECT * FROM traveler_profiles WHERE user_id = ?", (user_id,)).fetchone()
        has_existing_trip = False
        is_demo_account = False
        if row is None:
            has_existing_trip = (
                db.execute("SELECT 1 FROM trips WHERE user_id = ? LIMIT 1", (user_id,)).fetchone()
                is not None
            )
            user_row = db.execute("SELECT username FROM users WHERE user_id = ?", (user_id,)).fetchone()
            is_demo_account = bool(user_row and auth.is_guest_or_demo_username(str(user_row["username"])))
    if row is not None:
        row_keys = set(row.keys())
        return {
            "user_id": row["user_id"],
            "display_name": row["display_name"],
            "home_city": row["home_city"],
            "default_transport": row["default_transport"],
            "default_group": row["default_group"],
            "budget_tier": row["budget_tier"],
            "travel_styles": json.loads(row["travel_styles_json"]),
            "preferred_stay_style": row["preferred_stay_style"],
            "fitness_level": (row["fitness_level"] if "fitness_level" in row_keys and row["fitness_level"] else "MODERATE"),
            "daily_rhythm": (row["daily_rhythm"] if "daily_rhythm" in row_keys and row["daily_rhythm"] else "BALANCED"),
            "preferred_pace": (row["preferred_pace"] if "preferred_pace" in row_keys and row["preferred_pace"] else "BALANCED"),
            "dietary_notes": row["dietary_notes"],
            "emergency_contact_name": row["emergency_contact_name"],
            "emergency_contact_phone": row["emergency_contact_phone"],
            "ai_memory_summary": row["ai_memory_summary"],
            "custom_mood_tags": (
                json.loads(row["custom_mood_tags_json"] or "[]")
                if "custom_mood_tags_json" in row_keys and row["custom_mood_tags_json"]
                else []
            ),
            "custom_checkin_tags": (
                json.loads(row["custom_checkin_tags_json"] or "[]")
                if "custom_checkin_tags_json" in row_keys and row["custom_checkin_tags_json"]
                else []
            ),
            "onboarding_completed": bool(row["onboarding_completed"]) if "onboarding_completed" in row_keys else True,
            "updated_at": row["updated_at"],
        }

    # Seed gracefully from legacy rider_profiles if user already had one
    seed = dict(DEFAULT_TRAVELER_PROFILE)
    legacy_completed = False
    try:
        legacy = legacy_store.get_rider_profile(user_id)
        if legacy.get("display_name"):
            seed["display_name"] = legacy["display_name"]
            legacy_completed = True
        if legacy.get("emergency_contact_name"):
            seed["emergency_contact_name"] = legacy["emergency_contact_name"]
        if legacy.get("emergency_contact_phone"):
            seed["emergency_contact_phone"] = legacy["emergency_contact_phone"]
        if legacy.get("budget_tier") in ("BUDGET", "MODERATE", "COMFORT"):
            seed["budget_tier"] = legacy["budget_tier"]
        if legacy.get("travel_styles"):
            seed["travel_styles"] = list(legacy["travel_styles"])
    except Exception:
        pass
    seed["onboarding_completed"] = bool(has_existing_trip or legacy_completed or is_demo_account)
    seed["ai_memory_summary"] = _build_traveler_summary(seed)
    return {"user_id": user_id, **seed, "updated_at": None}


def upsert_traveler_profile(user_id: str, updates: dict[str, Any]) -> dict[str, Any]:
    current = get_traveler_profile(user_id)
    merged = {**current, **{k: v for k, v in updates.items() if v is not None}}
    onboarding_done = (
        bool(updates["onboarding_completed"])
        if "onboarding_completed" in updates and updates["onboarding_completed"] is not None
        else True
    )
    merged["onboarding_completed"] = onboarding_done
    base_summary = _build_traveler_summary(merged)
    existing_mem = str(current.get("ai_memory_summary") or "")
    if " | Kinh nghiệm thực tế: " in existing_mem:
        learned_part = existing_mem.split(" | Kinh nghiệm thực tế: ", 1)[1].strip()
        merged["ai_memory_summary"] = f"{base_summary} | Kinh nghiệm thực tế: {learned_part}" if learned_part else base_summary
    else:
        merged["ai_memory_summary"] = base_summary
    def _sanitize_tags(raw_list: Any) -> list[str]:
        out: list[str] = []
        seen_low: set[str] = set()
        for raw_tag in raw_list or []:
            tag = " ".join(str(raw_tag or "").split()).strip()[:28]
            if tag and tag.lower() not in seen_low:
                seen_low.add(tag.lower())
                out.append(tag)
            if len(out) >= 20:
                break
        return out

    clean_mood_tags = _sanitize_tags(merged.get("custom_mood_tags"))
    clean_checkin_tags = _sanitize_tags(merged.get("custom_checkin_tags"))
    merged["custom_mood_tags"] = clean_mood_tags
    merged["custom_checkin_tags"] = clean_checkin_tags

    now = store.utc_now()
    with store.connect() as db, db:
        db.execute(
            """
            INSERT INTO traveler_profiles (
                user_id, display_name, home_city, default_transport, default_group,
                budget_tier, travel_styles_json, preferred_stay_style,
                fitness_level, daily_rhythm, preferred_pace,
                dietary_notes, emergency_contact_name, emergency_contact_phone,
                ai_memory_summary, custom_mood_tags_json, custom_checkin_tags_json, onboarding_completed, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(user_id) DO UPDATE SET
                display_name = excluded.display_name,
                home_city = excluded.home_city,
                default_transport = excluded.default_transport,
                default_group = excluded.default_group,
                budget_tier = excluded.budget_tier,
                travel_styles_json = excluded.travel_styles_json,
                preferred_stay_style = excluded.preferred_stay_style,
                fitness_level = excluded.fitness_level,
                daily_rhythm = excluded.daily_rhythm,
                preferred_pace = excluded.preferred_pace,
                dietary_notes = excluded.dietary_notes,
                emergency_contact_name = excluded.emergency_contact_name,
                emergency_contact_phone = excluded.emergency_contact_phone,
                ai_memory_summary = excluded.ai_memory_summary,
                custom_mood_tags_json = excluded.custom_mood_tags_json,
                custom_checkin_tags_json = excluded.custom_checkin_tags_json,
                onboarding_completed = excluded.onboarding_completed,
                updated_at = excluded.updated_at
            """,
            (
                user_id,
                str(merged.get("display_name") or "").strip(),
                str(merged.get("home_city") or "TP. Hồ Chí Minh").strip(),
                merged.get("default_transport", "LOCAL_ONLY"),
                merged.get("default_group", "SOLO"),
                merged.get("budget_tier", "MODERATE"),
                json.dumps(merged.get("travel_styles") or ["nature", "food", "coffee"], ensure_ascii=False),
                merged.get("preferred_stay_style", "HOTEL"),
                merged.get("fitness_level", "MODERATE"),
                merged.get("daily_rhythm", "BALANCED"),
                merged.get("preferred_pace", "BALANCED"),
                str(merged.get("dietary_notes") or "").strip(),
                str(merged.get("emergency_contact_name") or "").strip(),
                str(merged.get("emergency_contact_phone") or "").strip(),
                merged["ai_memory_summary"],
                json.dumps(clean_mood_tags, ensure_ascii=False),
                json.dumps(clean_checkin_tags, ensure_ascii=False),
                1 if onboarding_done else 0,
                now,
            ),
        )
    return get_traveler_profile(user_id)


# ==================== SAVED PLACES (WISHLIST) ====================


def list_saved_places(user_id: str, destination_id: str | None = None) -> list[dict[str, Any]]:
    with store.connect() as db:
        if destination_id:
            rows = db.execute(
                """
                SELECT * FROM saved_places
                WHERE user_id = ? AND destination_id = ?
                ORDER BY created_at DESC
                """,
                (user_id, destination_id.lower()),
            ).fetchall()
        else:
            rows = db.execute(
                "SELECT * FROM saved_places WHERE user_id = ? ORDER BY created_at DESC",
                (user_id,),
            ).fetchall()

    curated_map = {p["place_id"]: p for p in load_curated_places(None, include_en_route=True)}
    out: list[dict[str, Any]] = []
    for r in rows:
        pid = r["place_id"]
        snapshot = json.loads(r["place_snapshot_json"] or "{}")
        place = curated_map.get(pid) or (snapshot if snapshot.get("name") else None)
        out.append({
            "place_id": pid,
            "destination_id": r["destination_id"],
            "collection_name": r["collection_name"],
            "created_at": r["created_at"],
            "place": place,
        })
    return out


def list_saved_place_ids(user_id: str) -> set[str]:
    with store.connect() as db:
        rows = db.execute("SELECT place_id FROM saved_places WHERE user_id = ?", (user_id,)).fetchall()
    return {str(r["place_id"]) for r in rows}


def save_place_bookmark(
    user_id: str,
    place_id: str,
    *,
    destination_id: str = "dalat",
    collection_name: str = "Yêu thích",
    place_snapshot: dict[str, Any] | None = None,
) -> dict[str, Any]:
    now = store.utc_now()
    snap = place_snapshot or {}
    if not snap:
        cat = catalog_by_id(user_id)
        if place_id in cat:
            snap = cat[place_id]
            destination_id = snap.get("destination_id", destination_id)
    with store.connect() as db, db:
        db.execute(
            """
            INSERT INTO saved_places (user_id, place_id, destination_id, collection_name, place_snapshot_json, created_at)
            VALUES (?, ?, ?, ?, ?, ?)
            ON CONFLICT(user_id, place_id) DO UPDATE SET
                collection_name = excluded.collection_name,
                place_snapshot_json = CASE
                    WHEN excluded.place_snapshot_json <> '{}' THEN excluded.place_snapshot_json
                    ELSE saved_places.place_snapshot_json
                END
            """,
            (
                user_id,
                place_id,
                destination_id.lower(),
                collection_name or "Yêu thích",
                json.dumps(snap, ensure_ascii=False),
                now,
            ),
        )
    return {
        "place_id": place_id,
        "destination_id": destination_id.lower(),
        "collection_name": collection_name or "Yêu thích",
        "saved": True,
        "place": snap or None,
    }


def remove_place_bookmark(user_id: str, place_id: str) -> bool:
    with store.connect() as db, db:
        cur = db.execute(
            "DELETE FROM saved_places WHERE user_id = ? AND place_id = ?",
            (user_id, place_id),
        )
    return cur.rowcount > 0


# ==================== MULTI-TRIP CRUD ====================


def _row_to_trip_summary(row) -> dict[str, Any]:
    return {
        "trip_id": row["trip_id"],
        "user_id": row["user_id"],
        "destination_id": row["destination_id"],
        "destination_name": row["destination_name"],
        "destination_lat": float(row["destination_lat"]),
        "destination_lng": float(row["destination_lng"]),
        "title": row["title"],
        "cover_image_url": row["cover_image_url"],
        "start_date": row["start_date"],
        "end_date": row["end_date"],
        "arrival_time": row["arrival_time"],
        "departure_time": row["departure_time"],
        "transport_mode": row["transport_mode"],
        "travel_group": row["travel_group"],
        "party": json.loads(row["party_json"]) if row["party_json"] else None,
        "pace": row["pace"],
        "budget_vnd": row["budget_vnd"],
        "interests": json.loads(row["interests_json"] or "[]"),
        "origin": json.loads(row["origin_json"]) if row["origin_json"] else None,
        "stay": json.loads(row["stay_json"]) if row["stay_json"] else None,
        "status": row["status"],
        "is_active": bool(row["is_active"]),
        "ai_summary": row["ai_summary"],
        "version": int(row["version"]),
        "created_at": row["created_at"],
        "updated_at": row["updated_at"],
    }


def list_trips(user_id: str) -> list[dict[str, Any]]:
    with store.connect() as db:
        rows = db.execute(
            """
            SELECT t.*,
                (SELECT COUNT(*) FROM trip_days d WHERE d.trip_id = t.trip_id) AS days_count,
                (SELECT COUNT(*) FROM trip_items i JOIN trip_days d ON d.day_id = i.day_id
                 WHERE d.trip_id = t.trip_id AND i.status <> 'SKIPPED') AS total_items,
                (SELECT COUNT(*) FROM trip_items i JOIN trip_days d ON d.day_id = i.day_id
                 WHERE d.trip_id = t.trip_id AND i.status = 'VISITED') AS visited_items,
                (SELECT COUNT(*) FROM trip_stop_checkins c
                 WHERE c.trip_id = t.trip_id AND c.method = 'GPS_VERIFIED') AS gps_verified_items,
                (SELECT COALESCE(SUM(e.amount_vnd), 0) FROM trip_expenses e WHERE e.trip_id = t.trip_id) AS actual_spent_vnd,
                tc.verification_tier AS completion_verification_tier,
                tc.verification_score AS completion_verification_score,
                tc.completed_at AS completion_completed_at,
                tc.persona_title_vi AS completion_persona_title_vi
            FROM trips t
            LEFT JOIN trip_completions tc ON tc.trip_id = t.trip_id
            WHERE t.user_id = ? AND t.status <> 'ARCHIVED'
            ORDER BY t.is_active DESC, t.updated_at DESC
            """,
            (user_id,),
        ).fetchall()
    out: list[dict[str, Any]] = []
    for r in rows:
        t = _row_to_trip_summary(r)
        t["days_count"] = int(r["days_count"] or 0)
        t["total_items"] = int(r["total_items"] or 0)
        t["visited_items"] = int(r["visited_items"] or 0)
        t["gps_verified_items"] = int(r["gps_verified_items"] or 0)
        t["actual_spent_vnd"] = int(r["actual_spent_vnd"] or 0)
        t["verification_tier"] = r["completion_verification_tier"]
        t["verification_score"] = int(r["completion_verification_score"]) if r["completion_verification_score"] is not None else None
        t["completed_at"] = r["completion_completed_at"]
        t["persona_title_vi"] = r["completion_persona_title_vi"] or ""
        out.append(t)
    return out


def visited_place_ids(user_id: str) -> set[str]:
    with store.connect() as db:
        return {row["place_id"] for row in db.execute(
            """SELECT DISTINCT i.place_id FROM trip_items AS i
               JOIN trip_days AS d ON i.day_id = d.day_id
               JOIN trips AS t ON d.trip_id = t.trip_id
               WHERE t.user_id = ? AND i.status = 'VISITED' AND i.place_id IS NOT NULL""",
            (user_id,),
        )}


def load_trip(trip_id: str, user_id: str) -> dict[str, Any] | None:
    with store.connect() as db:
        row = db.execute(
            "SELECT * FROM trips WHERE trip_id = ? AND user_id = ?",
            (trip_id, user_id),
        ).fetchone()
        if row is None:
            return None
        trip = _row_to_trip_summary(row)

        checkin_rows = db.execute(
            "SELECT * FROM trip_stop_checkins WHERE trip_id = ? ORDER BY checked_in_at ASC",
            (trip_id,),
        ).fetchall()
        checkins = [_deserialize_checkin_row(cr) for cr in checkin_rows]
        checkin_by_item = {c["item_id"]: c for c in checkins}

        day_rows = db.execute(
            "SELECT * FROM trip_days WHERE trip_id = ? ORDER BY day_number ASC",
            (trip_id,),
        ).fetchall()
        days: list[dict[str, Any]] = []
        for dr in day_rows:
            item_rows = db.execute(
                "SELECT * FROM trip_items WHERE day_id = ? ORDER BY sort_order ASC, start_time ASC",
                (dr["day_id"],),
            ).fetchall()
            items = []
            for ir in item_rows:
                items.append({
                    "item_id": ir["item_id"],
                    "day_id": ir["day_id"],
                    "sort_order": int(ir["sort_order"]),
                    "item_type": ir["item_type"],
                    "place_id": ir["place_id"],
                    "title": ir["title"],
                    "address": ir["address"],
                    "lat": float(ir["lat"]) if ir["lat"] is not None else None,
                    "lng": float(ir["lng"]) if ir["lng"] is not None else None,
                    "start_time": ir["start_time"],
                    "end_time": ir["end_time"],
                    "duration_minutes": int(ir["duration_minutes"]),
                    "estimated_cost_vnd": int(ir["estimated_cost_vnd"] or 0),
                    "booking_code": ir["booking_code"],
                    "notes": ir["notes"],
                    "status": ir["status"],
                    "time_locked": bool(ir["time_locked"]),
                    "leg_from_prev": json.loads(ir["leg_json"]) if ir["leg_json"] else None,
                    "image_url": ir["image_url"],
                    "environment": ir["environment"],
                    "opening_hours": json.loads(ir["opening_hours_json"] or "{}"),
                    "checkin": checkin_by_item.get(ir["item_id"]),
                    "created_at": ir["created_at"],
                })
            days.append({
                "day_id": dr["day_id"],
                "day_number": int(dr["day_number"]),
                "date": dr["date"],
                "title": dr["title"],
                "zone_label": dr["zone_label"],
                "notes": dr["notes"],
                "items": items,
            })
        trip["days"] = days
        trip["checkins"] = checkins

        completion_row = db.execute(
            "SELECT * FROM trip_completions WHERE trip_id = ?",
            (trip_id,),
        ).fetchone()
        trip["completion"] = _deserialize_completion_row(completion_row) if completion_row else None

        booking_rows = db.execute(
            "SELECT * FROM trip_bookings WHERE trip_id = ? ORDER BY created_at DESC",
            (trip_id,),
        ).fetchall()
        trip["bookings"] = [dict(br) for br in booking_rows]

        expense_rows = db.execute(
            "SELECT * FROM trip_expenses WHERE trip_id = ? ORDER BY created_at DESC",
            (trip_id,),
        ).fetchall()
        trip["expenses"] = [dict(er) for er in expense_rows]

        check_rows = db.execute(
            "SELECT * FROM trip_checklists_v3 WHERE trip_id = ? ORDER BY sort_order ASC, item_id ASC",
            (trip_id,),
        ).fetchall()
        trip["checklist"] = [
            {**dict(cr), "is_checked": bool(cr["is_checked"])}
            for cr in check_rows
        ]
    return trip


def create_trip(
    user_id: str,
    *,
    trip_meta: dict[str, Any],
    days: list[dict[str, Any]],
    bookings: list[dict[str, Any]] | None = None,
    checklist: list[dict[str, Any]] | None = None,
    set_active: bool = True,
) -> dict[str, Any]:
    trip_id = str(uuid4())
    now = store.utc_now()
    with store.connect() as db, db:
        db.execute("BEGIN IMMEDIATE")
        if set_active:
            db.execute("UPDATE trips SET is_active = 0 WHERE user_id = ? AND is_active = 1", (user_id,))
        db.execute(
            """
            INSERT INTO trips (
                trip_id, user_id, destination_id, destination_name, destination_lat, destination_lng,
                title, cover_image_url, start_date, end_date, arrival_time, departure_time,
                transport_mode, travel_group, pace, budget_vnd, interests_json,
                origin_json, stay_json, party_json, status, is_active, ai_summary, version, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
            """,
            (
                trip_id,
                user_id,
                trip_meta["destination_id"],
                trip_meta["destination_name"],
                float(trip_meta["destination_lat"]),
                float(trip_meta["destination_lng"]),
                trip_meta["title"],
                trip_meta.get("cover_image_url") or "",
                trip_meta["start_date"],
                trip_meta["end_date"],
                trip_meta.get("arrival_time") or "11:00",
                trip_meta.get("departure_time") or "16:00",
                trip_meta.get("transport_mode") or "LOCAL_ONLY",
                trip_meta.get("travel_group") or "SOLO",
                trip_meta.get("pace") or "BALANCED",
                trip_meta.get("budget_vnd"),
                json.dumps(trip_meta.get("interests") or [], ensure_ascii=False),
                json.dumps(trip_meta["origin"], ensure_ascii=False) if trip_meta.get("origin") else None,
                json.dumps(trip_meta["stay"], ensure_ascii=False) if trip_meta.get("stay") else None,
                json.dumps(trip_meta["party"]) if trip_meta.get("party") else None,
                trip_meta.get("status") or "ACTIVE",
                1 if set_active else 0,
                trip_meta.get("ai_summary") or "",
                now,
                now,
            ),
        )

        for d_idx, day in enumerate(days, start=1):
            day_id = str(uuid4())
            db.execute(
                """
                INSERT INTO trip_days (day_id, trip_id, day_number, date, title, zone_label, notes)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    day_id,
                    trip_id,
                    int(day.get("day_number") or d_idx),
                    day["date"],
                    day.get("title") or f"Ngày {d_idx}",
                    day.get("zone_label") or "",
                    day.get("notes") or "",
                ),
            )
            _insert_day_items(db, day_id, day.get("items") or [], now)

        for b in bookings or []:
            db.execute(
                """
                INSERT INTO trip_bookings (
                    booking_id, trip_id, booking_type, provider_name, title, confirmation_code,
                    check_in_date, check_out_date, cost_vnd, address, lat, lng, notes, status, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    str(uuid4()),
                    trip_id,
                    b.get("booking_type") or "STAY",
                    b.get("provider_name") or "",
                    b["title"],
                    b.get("confirmation_code") or "",
                    b.get("check_in_date") or trip_meta["start_date"],
                    b.get("check_out_date") or trip_meta["end_date"],
                    int(b.get("cost_vnd") or 0),
                    b.get("address") or "",
                    b.get("lat"),
                    b.get("lng"),
                    b.get("notes") or "",
                    b.get("status") or "PLANNED",
                    now,
                ),
            )

        for c_idx, c in enumerate(checklist or []):
            db.execute(
                """
                INSERT INTO trip_checklists_v3 (item_id, trip_id, category, title, reason, is_checked, sort_order)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    str(uuid4()),
                    trip_id,
                    c.get("category") or "OTHER",
                    c["title"],
                    c.get("reason") or "",
                    1 if c.get("is_checked") else 0,
                    c_idx,
                ),
            )
    loaded = load_trip(trip_id, user_id)
    assert loaded is not None
    return loaded


def update_trip_meta(trip_id: str, user_id: str, updates: dict[str, Any]) -> dict[str, Any] | None:
    now = store.utc_now()
    with store.connect() as db, db:
        db.execute("BEGIN IMMEDIATE")
        row = db.execute("SELECT * FROM trips WHERE trip_id = ? AND user_id = ?", (trip_id, user_id)).fetchone()
        if row is None:
            return None
        if updates.get("is_active") is True:
            db.execute("UPDATE trips SET is_active = 0 WHERE user_id = ? AND is_active = 1", (user_id,))

        fields: list[str] = []
        values: list[Any] = []
        for col in ("title", "status", "budget_vnd", "pace", "transport_mode", "travel_group", "arrival_time", "departure_time"):
            if col in updates and updates[col] is not None:
                val = " ".join(str(updates[col]).split()) if col == "title" else updates[col]
                if col == "title" and (len(val) < 2 or len(val) > 140):
                    continue
                fields.append(f"{col} = ?")
                values.append(val)
        if "is_active" in updates and updates["is_active"] is not None:
            fields.append("is_active = ?")
            values.append(1 if updates["is_active"] else 0)
        if "stay" in updates:
            fields.append("stay_json = ?")
            values.append(json.dumps(updates["stay"], ensure_ascii=False) if updates["stay"] else None)

        fields.append("version = version + 1")
        fields.append("updated_at = ?")
        values.append(now)
        values.extend([trip_id, user_id])
        db.execute(f"UPDATE trips SET {', '.join(fields)} WHERE trip_id = ? AND user_id = ?", tuple(values))
    return load_trip(trip_id, user_id)


def delete_trip(trip_id: str, user_id: str) -> bool:
    with store.connect() as db, db:
        db.execute("BEGIN IMMEDIATE")
        cur = db.execute("DELETE FROM trips WHERE trip_id = ? AND user_id = ?", (trip_id, user_id))
        if cur.rowcount > 0:
            # Ensure another trip becomes active if one exists
            remaining = db.execute(
                "SELECT trip_id FROM trips WHERE user_id = ? AND status <> 'ARCHIVED' ORDER BY updated_at DESC LIMIT 1",
                (user_id,),
            ).fetchone()
            if remaining:
                db.execute("UPDATE trips SET is_active = 1 WHERE trip_id = ?", (remaining["trip_id"],))
    return cur.rowcount > 0


class TripWriteConflict(Exception):
    """The itinerary or proposal changed before the write."""


def _insert_day_items(db, day_id: str, items: list[dict[str, Any]], now: str) -> None:
    for idx, item in enumerate(items):
        db.execute(
            """
            INSERT INTO trip_items (
                item_id, day_id, sort_order, item_type, place_id, title, address,
                lat, lng, start_time, end_time, duration_minutes, estimated_cost_vnd,
                booking_code, notes, status, image_url, environment, opening_hours_json, time_locked, leg_json, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                item.get("item_id") or str(uuid4()),
                day_id,
                idx,
                item.get("item_type") or "SIGHTSEEING",
                item.get("place_id"),
                item["title"],
                item.get("address") or "",
                item.get("lat"),
                item.get("lng"),
                item["start_time"],
                item["end_time"],
                int(item.get("duration_minutes") or 60),
                int(item.get("estimated_cost_vnd") or 0),
                item.get("booking_code") or "",
                item.get("notes") or "",
                item.get("status") or "PLANNED",
                item.get("image_url") or "",
                item.get("environment") or "MIXED",
                json.dumps(item.get("opening_hours") or {}, ensure_ascii=False),
                int(bool(item.get("time_locked"))),
                json.dumps(item["leg_from_prev"]) if item.get("leg_from_prev") else None,
                item.get("created_at") or now,
            ),
        )


def replace_trip_days(
    trip_id: str,
    user_id: str,
    days: dict[int, list[dict[str, Any]]],
    *,
    expected_version: int | None = None,
    proposal_id: str | None = None,
    option_id: str | None = None,
) -> dict[str, Any] | None:
    now = store.utc_now()
    with store.connect() as db, db:
        db.execute("BEGIN IMMEDIATE")
        trip = db.execute(
            "SELECT version FROM trips WHERE trip_id = ? AND user_id = ?", (trip_id, user_id),
        ).fetchone()
        if trip is None:
            return None
        if proposal_id:
            proposal = db.execute(
                "SELECT decision, base_version FROM replan_proposals_v3 "
                "WHERE proposal_id = ? AND trip_id = ? AND user_id = ?",
                (proposal_id, trip_id, user_id),
            ).fetchone()
            if proposal is None or proposal["decision"] is not None:
                raise TripWriteConflict("Đề xuất này đã được xử lý. Hãy tải lại lịch.")
            if option_id:
                expected_version = proposal["base_version"]
        if expected_version is not None and trip["version"] != expected_version:
            raise TripWriteConflict("Lịch đã thay đổi. Hãy tải lại lịch và thử lại.")
        day_ids = {
            row["day_number"]: row["day_id"]
            for row in db.execute("SELECT day_number, day_id FROM trip_days WHERE trip_id = ?", (trip_id,))
        }
        if any(number not in day_ids for number in days):
            return None
        # Delete both sets before reinserting so an item can retain its ID when moving days.
        db.executemany("DELETE FROM trip_items WHERE day_id = ?", [(day_ids[n],) for n in days])
        for number, items in days.items():
            _insert_day_items(db, day_ids[number], items, now)
        if days:
            db.execute(
                "UPDATE trips SET version = version + 1, updated_at = ? WHERE trip_id = ?",
                (now, trip_id),
            )
        if proposal_id:
            db.execute(
                "UPDATE replan_proposals_v3 SET decision = ?, selected_option_id = ?, decided_at = ? "
                "WHERE proposal_id = ?",
                ("ACCEPT" if option_id else "REJECT", option_id, now, proposal_id),
            )
    return load_trip(trip_id, user_id)


def replace_day_items(
    trip_id: str, user_id: str, day_number: int, items: list[dict[str, Any]], *, expected_version: int | None = None,
) -> dict[str, Any] | None:
    return replace_trip_days(trip_id, user_id, {day_number: items}, expected_version=expected_version)


# ==================== BOOKINGS, EXPENSES & CHECKLIST ====================


def add_booking(trip_id: str, user_id: str, payload: dict[str, Any]) -> dict[str, Any] | None:
    now = store.utc_now()
    bid = str(uuid4())
    with store.connect() as db, db:
        db.execute("BEGIN IMMEDIATE")
        trip_row = db.execute("SELECT * FROM trips WHERE trip_id = ? AND user_id = ?", (trip_id, user_id)).fetchone()
        if trip_row is None:
            return None
        db.execute(
            """
            INSERT INTO trip_bookings (
                booking_id, trip_id, booking_type, provider_name, title, confirmation_code,
                check_in_date, check_out_date, cost_vnd, address, lat, lng, notes, status, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                bid,
                trip_id,
                payload.get("booking_type") or "STAY",
                payload.get("provider_name") or "",
                payload["title"],
                payload.get("confirmation_code") or "",
                payload.get("check_in_date") or trip_row["start_date"],
                payload.get("check_out_date") or trip_row["end_date"],
                int(payload.get("cost_vnd") or 0),
                payload.get("address") or "",
                payload.get("lat"),
                payload.get("lng"),
                payload.get("notes") or "",
                payload.get("status") or "CONFIRMED",
                now,
            ),
        )
        # If adding a STAY booking, anchor the trip's stay_json automatically!
        if (payload.get("booking_type") or "STAY") == "STAY":
            days_span = max(
                1,
                (datetime.fromisoformat(trip_row["end_date"]) - datetime.fromisoformat(trip_row["start_date"])).days,
            )
            nightly = int(round(int(payload.get("cost_vnd") or 0) / days_span)) if payload.get("cost_vnd") else 500_000
            stay_obj = {
                "place_id": payload.get("place_id"),
                "name": payload["title"],
                "address": payload.get("address") or "",
                "lat": payload.get("lat") or float(trip_row["destination_lat"]),
                "lng": payload.get("lng") or float(trip_row["destination_lng"]),
                "price_per_night_vnd": nightly,
                "confirmation_code": payload.get("confirmation_code") or "",
                "provider_name": payload.get("provider_name") or "",
            }
            db.execute(
                "UPDATE trips SET stay_json = ?, updated_at = ? WHERE trip_id = ?",
                (json.dumps(stay_obj, ensure_ascii=False), now, trip_id),
            )
    return load_trip(trip_id, user_id)


def delete_booking(trip_id: str, user_id: str, booking_id: str) -> bool:
    with store.connect() as db, db:
        owner = db.execute("SELECT 1 FROM trips WHERE trip_id = ? AND user_id = ?", (trip_id, user_id)).fetchone()
        if owner is None:
            return False
        cur = db.execute("DELETE FROM trip_bookings WHERE trip_id = ? AND booking_id = ?", (trip_id, booking_id))
    return cur.rowcount > 0


def add_expense(trip_id: str, user_id: str, payload: dict[str, Any]) -> dict[str, Any] | None:
    now = store.utc_now()
    eid = str(uuid4())
    with store.connect() as db, db:
        owner = db.execute("SELECT 1 FROM trips WHERE trip_id = ? AND user_id = ?", (trip_id, user_id)).fetchone()
        if owner is None:
            return None
        db.execute(
            """
            INSERT INTO trip_expenses (
                expense_id, trip_id, day_number, item_id, category, title, amount_vnd, note, spent_at, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                eid,
                trip_id,
                payload.get("day_number"),
                payload.get("item_id"),
                payload.get("category") or "OTHER",
                payload["title"],
                int(payload["amount_vnd"]),
                payload.get("note") or "",
                payload.get("spent_at") or now[:10],
                now,
            ),
        )
    return {
        "expense_id": eid,
        "trip_id": trip_id,
        "day_number": payload.get("day_number"),
        "category": payload.get("category") or "OTHER",
        "title": payload["title"],
        "amount_vnd": int(payload["amount_vnd"]),
        "note": payload.get("note") or "",
        "spent_at": payload.get("spent_at") or now[:10],
        "created_at": now,
    }


def delete_expense(trip_id: str, user_id: str, expense_id: str) -> bool:
    with store.connect() as db, db:
        owner = db.execute("SELECT 1 FROM trips WHERE trip_id = ? AND user_id = ?", (trip_id, user_id)).fetchone()
        if owner is None:
            return False
        cur = db.execute("DELETE FROM trip_expenses WHERE trip_id = ? AND expense_id = ?", (trip_id, expense_id))
    return cur.rowcount > 0


def add_checklist_item(trip_id: str, user_id: str, title: str, category: str = "OTHER", reason: str = "") -> dict[str, Any] | None:
    item_id = str(uuid4())
    with store.connect() as db, db:
        owner = db.execute("SELECT 1 FROM trips WHERE trip_id = ? AND user_id = ?", (trip_id, user_id)).fetchone()
        if owner is None:
            return None
        max_ord = db.execute(
            "SELECT COALESCE(MAX(sort_order), -1) FROM trip_checklists_v3 WHERE trip_id = ?",
            (trip_id,),
        ).fetchone()[0]
        db.execute(
            """
            INSERT INTO trip_checklists_v3 (item_id, trip_id, category, title, reason, is_checked, sort_order)
            VALUES (?, ?, ?, ?, ?, 0, ?)
            """,
            (item_id, trip_id, category, title.strip(), reason.strip(), int(max_ord) + 1),
        )
    return {
        "item_id": item_id,
        "trip_id": trip_id,
        "category": category,
        "title": title.strip(),
        "reason": reason.strip(),
        "is_checked": False,
        "sort_order": int(max_ord) + 1,
    }


def toggle_checklist_item(trip_id: str, user_id: str, item_id: str, is_checked: bool) -> dict[str, Any] | None:
    with store.connect() as db, db:
        owner = db.execute("SELECT 1 FROM trips WHERE trip_id = ? AND user_id = ?", (trip_id, user_id)).fetchone()
        if owner is None:
            return None
        cur = db.execute(
            "UPDATE trip_checklists_v3 SET is_checked = ? WHERE trip_id = ? AND item_id = ?",
            (1 if is_checked else 0, trip_id, item_id),
        )
        if cur.rowcount == 0:
            return None
        row = db.execute("SELECT * FROM trip_checklists_v3 WHERE item_id = ?", (item_id,)).fetchone()
    return {**dict(row), "is_checked": bool(row["is_checked"])} if row else None


def delete_checklist_item(trip_id: str, user_id: str, item_id: str) -> bool:
    with store.connect() as db, db:
        owner = db.execute("SELECT 1 FROM trips WHERE trip_id = ? AND user_id = ?", (trip_id, user_id)).fetchone()
        if owner is None:
            return False
        cur = db.execute("DELETE FROM trip_checklists_v3 WHERE trip_id = ? AND item_id = ?", (trip_id, item_id))
    return cur.rowcount > 0


# ==================== REPLAN PROPOSALS & ASSISTANT CHAT ====================


def save_replan_proposal(
    *,
    trip_id: str,
    user_id: str,
    day_number: int,
    scenario: str,
    base_version: int,
    payload: dict[str, Any],
) -> str:
    pid = str(uuid4())
    with store.connect() as db, db:
        db.execute(
            """
            INSERT INTO replan_proposals_v3 (
                proposal_id, trip_id, user_id, day_number, scenario, base_version, payload_json, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (pid, trip_id, user_id, day_number, scenario, base_version, json.dumps(payload, ensure_ascii=False), store.utc_now()),
        )
    return pid


def get_replan_proposal(proposal_id: str, user_id: str) -> dict[str, Any] | None:
    with store.connect() as db:
        row = db.execute(
            "SELECT * FROM replan_proposals_v3 WHERE proposal_id = ? AND user_id = ?",
            (proposal_id, user_id),
        ).fetchone()
    if row is None:
        return None
    return {
        "proposal_id": row["proposal_id"],
        "trip_id": row["trip_id"],
        "user_id": row["user_id"],
        "day_number": int(row["day_number"]),
        "scenario": row["scenario"],
        "base_version": int(row["base_version"]),
        "payload": json.loads(row["payload_json"]),
        "decision": row["decision"],
        "selected_option_id": row["selected_option_id"],
    }


def list_assistant_messages(user_id: str, session_id: str = "default", limit: int = 50) -> list[dict[str, Any]]:
    with store.connect() as db:
        rows = db.execute(
            """
            SELECT * FROM assistant_messages_v3
            WHERE user_id = ? AND session_id = ?
            ORDER BY created_at DESC, rowid DESC LIMIT ?
            """,
            (user_id, session_id, limit),
        ).fetchall()
        rows = list(reversed(rows))
        messages = [
            {
                "message_id": r["message_id"],
                "role": r["role"],
                "content": r["content"],
                "rich_cards": json.loads(r["rich_cards_json"] or "[]"),
                "quick_replies": json.loads(r["quick_replies_json"] or "[]"),
                "created_at": r["created_at"],
            }
            for r in rows
        ]
        proposal_ids = [
            str(card["proposal_id"])
            for msg in messages
            for card in msg["rich_cards"]
            if isinstance(card, dict) and card.get("type") == "REPLAN_PREVIEW" and card.get("proposal_id")
        ]
        if proposal_ids:
            placeholders = ",".join("?" for _ in proposal_ids)
            prop_rows = db.execute(
                f"SELECT proposal_id, decision FROM replan_proposals_v3 WHERE user_id = ? AND proposal_id IN ({placeholders})",
                (user_id, *proposal_ids),
            ).fetchall()
            decisions = {r["proposal_id"]: r["decision"] for r in prop_rows}
            for msg in messages:
                for card in msg["rich_cards"]:
                    if isinstance(card, dict) and card.get("type") == "REPLAN_PREVIEW":
                        pid = str(card.get("proposal_id") or "")
                        if pid in decisions and decisions[pid] is not None:
                            card["decision"] = decisions[pid]
    return messages


def save_assistant_message(
    user_id: str,
    role: str,
    content: str,
    *,
    session_id: str = "default",
    rich_cards: list[dict[str, Any]] | None = None,
    quick_replies: list[str] | None = None,
) -> dict[str, Any]:
    mid = str(uuid4())
    now = store.utc_now()
    with store.connect() as db, db:
        db.execute(
            """
            INSERT INTO assistant_messages_v3 (
                message_id, user_id, session_id, role, content, rich_cards_json, quick_replies_json, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                mid,
                user_id,
                session_id,
                role,
                content,
                json.dumps(rich_cards or [], ensure_ascii=False),
                json.dumps(quick_replies or [], ensure_ascii=False),
                now,
            ),
        )
    return {
        "message_id": mid,
        "role": role,
        "content": content,
        "rich_cards": rich_cards or [],
        "quick_replies": quick_replies or [],
        "created_at": now,
    }


def clear_assistant_messages(user_id: str, session_id: str = "default") -> None:
    with store.connect() as db, db:
        db.execute(
            "DELETE FROM assistant_messages_v3 WHERE user_id = ? AND session_id = ?",
            (user_id, session_id),
        )


# ==================== POST-TRIP CHECK-INS, COMPLETIONS & PASSPORT ====================


def get_checkin_photos_dir() -> Path:
    """Persistent storage directory for user check-in memory photos (sibling to uploaded place photos)."""
    env_dir = (os.environ.get("STA_CHECKIN_PHOTOS_DIR") or "").strip()
    if env_dir:
        return Path(env_dir).expanduser().resolve()
    return (legacy_store.get_uploaded_photos_dir().parent / "checkin_photos").resolve()


def _normalize_photo_urls_list(raw_urls: Any, fallback_url: str = "") -> list[str]:
    out: list[str] = []
    seen: set[str] = set()
    candidates: list[str] = []
    if isinstance(raw_urls, list):
        candidates.extend(str(u or "").strip() for u in raw_urls)
    if fallback_url:
        candidates.append(str(fallback_url).strip())
    for u in candidates:
        if not u or u in seen:
            continue
        seen.add(u)
        out.append(u)
        if len(out) >= 8:
            break
    return out


def _deserialize_checkin_row(row: Any) -> dict[str, Any]:
    raw_list: list[Any] = []
    if "photo_urls_json" in row.keys():
        try:
            parsed = json.loads(row["photo_urls_json"] or "[]")
            if isinstance(parsed, list):
                raw_list = parsed
        except Exception:
            raw_list = []
    photo_urls = _normalize_photo_urls_list(raw_list, str(row["photo_url"] or ""))
    primary_photo = photo_urls[0] if photo_urls else ""
    return {
        "checkin_id": row["checkin_id"],
        "trip_id": row["trip_id"],
        "item_id": row["item_id"],
        "user_id": row["user_id"],
        "place_id": row["place_id"],
        "method": row["method"],
        "user_lat": float(row["user_lat"]) if row["user_lat"] is not None else None,
        "user_lng": float(row["user_lng"]) if row["user_lng"] is not None else None,
        "accuracy_m": float(row["accuracy_m"]) if row["accuracy_m"] is not None else None,
        "distance_m": float(row["distance_m"]) if row["distance_m"] is not None else None,
        "implied_speed_kmh": float(row["implied_speed_kmh"]) if row["implied_speed_kmh"] is not None else None,
        "flags": json.loads(row["flags_json"] or "[]"),
        "trust_weight": float(row["trust_weight"] or 0.0),
        "mood": row["mood"] or "",
        "note": row["note"] or "",
        "photo_url": primary_photo,
        "photo_urls": photo_urls,
        "actual_cost_vnd": int(row["actual_cost_vnd"] or 0),
        "checked_in_at": row["checked_in_at"],
        "client_captured_at": row["client_captured_at"],
        "created_at": row["created_at"],
    }


def _deserialize_completion_row(row: Any) -> dict[str, Any]:
    return {
        "trip_id": row["trip_id"],
        "user_id": row["user_id"],
        "verification_tier": row["verification_tier"],
        "verification_score": int(row["verification_score"] or 0),
        "verification_summary": json.loads(row["verification_summary_json"] or "{}"),
        "visited_stops_count": int(row["visited_stops_count"] or 0),
        "total_meaningful_stops": int(row["total_meaningful_stops"] or 0),
        "gps_verified_stops_count": int(row["gps_verified_stops_count"] or 0),
        "verified_distance_km": float(row["verified_distance_km"] or 0.0),
        "actual_spent_vnd": int(row["actual_spent_vnd"] or 0),
        "estimated_total_vnd": int(row["estimated_total_vnd"] or 0),
        "overall_rating": int(row["overall_rating"]) if row["overall_rating"] is not None else None,
        "mood_tag": row["mood_tag"] or "",
        "highlight_item_id": row["highlight_item_id"],
        "reflection_note": row["reflection_note"] or "",
        "persona_title_vi": row["persona_title_vi"] or "",
        "ai_recap_vi": row["ai_recap_vi"] or "",
        "verification_hash": row["verification_hash"] or "",
        "completed_at": row["completed_at"],
        "updated_at": row["updated_at"],
    }


def get_trip_checkins(trip_id: str, user_id: str) -> list[dict[str, Any]]:
    with store.connect() as db:
        rows = db.execute(
            """
            SELECT * FROM trip_stop_checkins
            WHERE trip_id = ? AND user_id = ?
            ORDER BY checked_in_at ASC, created_at ASC
            """,
            (trip_id, user_id),
        ).fetchall()
    return [_deserialize_checkin_row(r) for r in rows]


def upsert_stop_checkin(
    *,
    trip_id: str,
    item_id: str,
    user_id: str,
    place_id: str | None,
    method: str,
    user_lat: float | None,
    user_lng: float | None,
    accuracy_m: float | None,
    distance_m: float | None,
    implied_speed_kmh: float | None,
    flags: list[str],
    trust_weight: float,
    mood: str = "",
    note: str = "",
    photo_url: str = "",
    photo_urls: list[str] | None = None,
    actual_cost_vnd: int = 0,
    checked_in_at: str | None = None,
    client_captured_at: str | None = None,
    mark_item_visited: bool = True,
) -> dict[str, Any]:
    now = store.utc_now()
    ts = checked_in_at or now
    cid = str(uuid4())
    with store.connect() as db, db:
        db.execute("BEGIN IMMEDIATE")
        existing = db.execute(
            "SELECT checkin_id, photo_url, photo_urls_json, created_at FROM trip_stop_checkins WHERE trip_id = ? AND item_id = ?",
            (trip_id, item_id),
        ).fetchone()
        if existing is not None:
            cid = str(existing["checkin_id"])

        if photo_urls is not None:
            final_urls = _normalize_photo_urls_list(photo_urls, photo_url)
        elif photo_url:
            final_urls = _normalize_photo_urls_list([photo_url])
        elif existing is not None:
            try:
                prev_parsed = json.loads(existing["photo_urls_json"] or "[]")
            except Exception:
                prev_parsed = []
            final_urls = _normalize_photo_urls_list(prev_parsed, str(existing["photo_url"] or ""))
        else:
            final_urls = []
        primary_photo_url = final_urls[0] if final_urls else ""

        db.execute(
            """
            INSERT INTO trip_stop_checkins (
                checkin_id, trip_id, item_id, user_id, place_id, method,
                user_lat, user_lng, accuracy_m, distance_m, implied_speed_kmh,
                flags_json, trust_weight, mood, note, photo_url, photo_urls_json, actual_cost_vnd,
                checked_in_at, client_captured_at, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(trip_id, item_id) DO UPDATE SET
                place_id = excluded.place_id,
                method = excluded.method,
                user_lat = excluded.user_lat,
                user_lng = excluded.user_lng,
                accuracy_m = excluded.accuracy_m,
                distance_m = excluded.distance_m,
                implied_speed_kmh = excluded.implied_speed_kmh,
                flags_json = excluded.flags_json,
                trust_weight = excluded.trust_weight,
                mood = excluded.mood,
                note = excluded.note,
                photo_url = excluded.photo_url,
                photo_urls_json = excluded.photo_urls_json,
                actual_cost_vnd = excluded.actual_cost_vnd,
                checked_in_at = excluded.checked_in_at,
                client_captured_at = excluded.client_captured_at
            """,
            (
                cid,
                trip_id,
                item_id,
                user_id,
                place_id,
                method,
                user_lat,
                user_lng,
                accuracy_m,
                distance_m,
                implied_speed_kmh,
                json.dumps(flags or [], ensure_ascii=False),
                float(max(0.0, min(1.0, trust_weight))),
                " ".join((mood or "").split()).strip()[:28],
                (note or "").strip()[:500],
                primary_photo_url,
                json.dumps(final_urls, ensure_ascii=False),
                max(0, int(actual_cost_vnd or 0)),
                ts,
                client_captured_at,
                existing["created_at"] if existing else now,
            ),
        )
        if mark_item_visited:
            db.execute(
                """
                UPDATE trip_items
                SET status = 'VISITED'
                WHERE item_id = ?
                  AND day_id IN (SELECT day_id FROM trip_days WHERE trip_id = ?)
                """,
                (item_id, trip_id),
            )
            db.execute(
                "UPDATE trips SET version = version + 1, updated_at = ? WHERE trip_id = ? AND user_id = ?",
                (now, trip_id, user_id),
            )
        row = db.execute(
            "SELECT * FROM trip_stop_checkins WHERE trip_id = ? AND item_id = ?",
            (trip_id, item_id),
        ).fetchone()
    assert row is not None
    return _deserialize_checkin_row(row)


def delete_stop_checkin(trip_id: str, item_id: str, user_id: str) -> bool:
    with store.connect() as db, db:
        cur = db.execute(
            "DELETE FROM trip_stop_checkins WHERE trip_id = ? AND item_id = ? AND user_id = ?",
            (trip_id, item_id, user_id),
        )
    return cur.rowcount > 0


def save_trip_completion(
    *,
    trip_id: str,
    user_id: str,
    verification_tier: str,
    verification_score: int,
    verification_summary: dict[str, Any],
    visited_stops_count: int,
    total_meaningful_stops: int,
    gps_verified_stops_count: int,
    verified_distance_km: float,
    actual_spent_vnd: int,
    estimated_total_vnd: int,
    overall_rating: int | None,
    mood_tag: str,
    highlight_item_id: str | None,
    reflection_note: str,
    persona_title_vi: str,
    ai_recap_vi: str,
    verification_hash: str,
    completed_at: str | None = None,
) -> dict[str, Any]:
    now = store.utc_now()
    done_at = completed_at or now
    with store.connect() as db, db:
        db.execute("BEGIN IMMEDIATE")
        existing = db.execute(
            "SELECT completed_at FROM trip_completions WHERE trip_id = ?",
            (trip_id,),
        ).fetchone()
        if existing and existing["completed_at"] and not completed_at:
            done_at = str(existing["completed_at"])
        db.execute(
            """
            INSERT INTO trip_completions (
                trip_id, user_id, verification_tier, verification_score, verification_summary_json,
                visited_stops_count, total_meaningful_stops, gps_verified_stops_count,
                verified_distance_km, actual_spent_vnd, estimated_total_vnd,
                overall_rating, mood_tag, highlight_item_id, reflection_note,
                persona_title_vi, ai_recap_vi, verification_hash, completed_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(trip_id) DO UPDATE SET
                verification_tier = excluded.verification_tier,
                verification_score = excluded.verification_score,
                verification_summary_json = excluded.verification_summary_json,
                visited_stops_count = excluded.visited_stops_count,
                total_meaningful_stops = excluded.total_meaningful_stops,
                gps_verified_stops_count = excluded.gps_verified_stops_count,
                verified_distance_km = excluded.verified_distance_km,
                actual_spent_vnd = excluded.actual_spent_vnd,
                estimated_total_vnd = excluded.estimated_total_vnd,
                overall_rating = excluded.overall_rating,
                mood_tag = excluded.mood_tag,
                highlight_item_id = excluded.highlight_item_id,
                reflection_note = excluded.reflection_note,
                persona_title_vi = excluded.persona_title_vi,
                ai_recap_vi = excluded.ai_recap_vi,
                verification_hash = excluded.verification_hash,
                updated_at = excluded.updated_at
            """,
            (
                trip_id,
                user_id,
                verification_tier,
                max(0, min(100, int(verification_score))),
                json.dumps(verification_summary or {}, ensure_ascii=False),
                int(visited_stops_count),
                int(total_meaningful_stops),
                int(gps_verified_stops_count),
                round(float(verified_distance_km or 0.0), 2),
                max(0, int(actual_spent_vnd or 0)),
                max(0, int(estimated_total_vnd or 0)),
                int(overall_rating) if overall_rating is not None else None,
                (mood_tag or "").strip()[:60],
                highlight_item_id,
                (reflection_note or "").strip()[:1000],
                (persona_title_vi or "").strip()[:120],
                (ai_recap_vi or "").strip()[:2000],
                (verification_hash or "").strip()[:40],
                done_at,
                now,
            ),
        )
        db.execute(
            "UPDATE trips SET status = 'COMPLETED', version = version + 1, updated_at = ? WHERE trip_id = ? AND user_id = ?",
            (now, trip_id, user_id),
        )
        row = db.execute("SELECT * FROM trip_completions WHERE trip_id = ?", (trip_id,)).fetchone()
    assert row is not None
    return _deserialize_completion_row(row)


def get_trip_completion(trip_id: str, user_id: str) -> dict[str, Any] | None:
    with store.connect() as db:
        row = db.execute(
            "SELECT * FROM trip_completions WHERE trip_id = ? AND user_id = ?",
            (trip_id, user_id),
        ).fetchone()
    return _deserialize_completion_row(row) if row else None


def list_user_completions(user_id: str) -> list[dict[str, Any]]:
    with store.connect() as db:
        rows = db.execute(
            """
            SELECT tc.*, t.title AS trip_title, t.destination_id, t.destination_name,
                   t.start_date, t.end_date, t.cover_image_url, t.travel_group, t.budget_vnd, t.transport_mode
            FROM trip_completions tc
            JOIN trips t ON t.trip_id = tc.trip_id
            WHERE tc.user_id = ?
            ORDER BY tc.completed_at DESC
            """,
            (user_id,),
        ).fetchall()
    out: list[dict[str, Any]] = []
    for r in rows:
        item = _deserialize_completion_row(r)
        item["trip_title"] = r["trip_title"]
        item["destination_id"] = r["destination_id"]
        item["destination_name"] = r["destination_name"]
        item["start_date"] = r["start_date"]
        item["end_date"] = r["end_date"]
        item["cover_image_url"] = r["cover_image_url"] or ""
        item["travel_group"] = r["travel_group"]
        item["budget_vnd"] = r["budget_vnd"]
        item["transport_mode"] = r["transport_mode"]
        out.append(item)
    return out


def list_user_verified_checkins(user_id: str) -> list[dict[str, Any]]:
    """Return all GPS_VERIFIED check-ins belonging to COMPLETED & VERIFIED trips for achievement evaluation."""
    with store.connect() as db:
        rows = db.execute(
            """
            SELECT c.*, i.item_type, i.title AS item_title, i.start_time, i.environment, i.place_id AS item_place_id,
                   t.destination_id, t.destination_name, t.travel_group
            FROM trip_stop_checkins c
            JOIN trip_completions tc ON tc.trip_id = c.trip_id
            JOIN trips t ON t.trip_id = c.trip_id
            LEFT JOIN trip_items i ON i.item_id = c.item_id
            WHERE c.user_id = ?
              AND tc.verification_tier = 'VERIFIED'
              AND c.method = 'GPS_VERIFIED'
            ORDER BY c.checked_in_at ASC
            """,
            (user_id,),
        ).fetchall()
    out: list[dict[str, Any]] = []
    for r in rows:
        rec = _deserialize_checkin_row(r)
        rec["item_type"] = r["item_type"] or "SIGHTSEEING"
        rec["item_title"] = r["item_title"] or ""
        rec["start_time"] = r["start_time"] or ""
        rec["environment"] = r["environment"] or "MIXED"
        rec["place_id"] = rec["place_id"] or r["item_place_id"]
        rec["destination_id"] = r["destination_id"]
        rec["destination_name"] = r["destination_name"]
        rec["travel_group"] = r["travel_group"]
        out.append(rec)
    return out


def count_verified_replan_adaptations(user_id: str) -> int:
    """Count accepted Smart Replan proposals on trips whose replacement stop was GPS-verified."""
    with store.connect() as db:
        rows = db.execute(
            """
            SELECT p.proposal_id, p.trip_id, p.payload_json, p.selected_option_id
            FROM replan_proposals_v3 p
            JOIN trip_completions tc ON tc.trip_id = p.trip_id
            WHERE p.user_id = ?
              AND p.decision = 'ACCEPT'
              AND tc.verification_tier = 'VERIFIED'
            """,
            (user_id,),
        ).fetchall()
        if not rows:
            return 0
        verified_by_trip: dict[str, set[str]] = {}
        for cr in db.execute(
            """
            SELECT c.trip_id, c.item_id, c.place_id
            FROM trip_stop_checkins c
            JOIN trip_completions tc ON tc.trip_id = c.trip_id
            WHERE c.user_id = ? AND tc.verification_tier = 'VERIFIED' AND c.method = 'GPS_VERIFIED'
            """,
            (user_id,),
        ).fetchall():
            s = verified_by_trip.setdefault(str(cr["trip_id"]), set())
            if cr["item_id"]:
                s.add(str(cr["item_id"]))
            if cr["place_id"]:
                s.add(str(cr["place_id"]))

    matched = 0
    for r in rows:
        trip_verified = verified_by_trip.get(str(r["trip_id"])) or set()
        if not trip_verified:
            continue
        try:
            payload = json.loads(r["payload_json"] or "{}")
            opts = payload.get("options") or []
            chosen = next((o for o in opts if o.get("option_id") == r["selected_option_id"]), opts[0] if opts else None)
            if not chosen:
                continue
            hp = chosen.get("highlight_place") or {}
            if hp.get("place_id") and str(hp["place_id"]) in trip_verified:
                matched += 1
                continue
            prop_items = chosen.get("proposed_items") or []
            if any(
                (str(it.get("item_id") or "") in trip_verified) or (str(it.get("place_id") or "") in trip_verified)
                for it in prop_items
            ):
                matched += 1
        except Exception:
            continue
    return matched


def replace_user_passport_stamps(user_id: str, stamps: list[dict[str, Any]]) -> list[dict[str, Any]]:
    with store.connect() as db, db:
        db.execute("BEGIN IMMEDIATE")
        db.execute("DELETE FROM passport_stamps WHERE user_id = ?", (user_id,))
        for st in stamps:
            db.execute(
                """
                INSERT INTO passport_stamps (
                    stamp_id, user_id, destination_id, destination_name, destination_code,
                    region, country, best_verification_tier, completed_trips_count,
                    verified_trips_count, first_completed_at, last_completed_at, latest_trip_id
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    st.get("stamp_id") or str(uuid4()),
                    user_id,
                    st["destination_id"],
                    st["destination_name"],
                    st["destination_code"],
                    st.get("region") or "",
                    st.get("country") or "Việt Nam",
                    st["best_verification_tier"],
                    int(st.get("completed_trips_count") or 1),
                    int(st.get("verified_trips_count") or 0),
                    st["first_completed_at"],
                    st["last_completed_at"],
                    st["latest_trip_id"],
                ),
            )
    return list_user_passport_stamps(user_id)


def list_user_passport_stamps(user_id: str) -> list[dict[str, Any]]:
    with store.connect() as db:
        rows = db.execute(
            "SELECT * FROM passport_stamps WHERE user_id = ? ORDER BY last_completed_at DESC",
            (user_id,),
        ).fetchall()
    return [dict(r) for r in rows]


def list_user_achievements(user_id: str) -> dict[str, dict[str, Any]]:
    with store.connect() as db:
        rows = db.execute(
            "SELECT * FROM user_achievements WHERE user_id = ?",
            (user_id,),
        ).fetchall()
    return {
        str(r["achievement_id"]): {
            "achievement_id": str(r["achievement_id"]),
            "tier": str(r["tier"]),
            "progress_value": float(r["progress_value"] or 0.0),
            "next_target_value": float(r["next_target_value"] or 1.0),
            "unlocked_at": r["unlocked_at"],
            "updated_at": r["updated_at"],
        }
        for r in rows
    }


def upsert_user_achievements(user_id: str, items: list[dict[str, Any]]) -> None:
    now = store.utc_now()
    with store.connect() as db, db:
        db.execute("BEGIN IMMEDIATE")
        for it in items:
            db.execute(
                """
                INSERT INTO user_achievements (
                    user_id, achievement_id, tier, progress_value, next_target_value, unlocked_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(user_id, achievement_id) DO UPDATE SET
                    tier = excluded.tier,
                    progress_value = excluded.progress_value,
                    next_target_value = excluded.next_target_value,
                    unlocked_at = COALESCE(user_achievements.unlocked_at, excluded.unlocked_at),
                    updated_at = excluded.updated_at
                """,
                (
                    user_id,
                    it["achievement_id"],
                    it["tier"],
                    float(it.get("progress_value") or 0.0),
                    float(it.get("next_target_value") or 1.0),
                    it.get("unlocked_at"),
                    now,
                ),
            )


def update_traveler_ai_memory(user_id: str, learned_summary: str) -> dict[str, Any]:
    """Persist post-trip learned preferences into traveler_profiles.ai_memory_summary."""
    profile = get_traveler_profile(user_id)
    base = _build_traveler_summary(profile)
    clean_learned = " ".join((learned_summary or "").split()).strip()[:420]
    full_memory = f"{base} | Kinh nghiệm thực tế: {clean_learned}" if clean_learned else base
    now = store.utc_now()
    with store.connect() as db, db:
        exists = db.execute("SELECT 1 FROM traveler_profiles WHERE user_id = ?", (user_id,)).fetchone()
        if exists:
            db.execute(
                "UPDATE traveler_profiles SET ai_memory_summary = ?, updated_at = ? WHERE user_id = ?",
                (full_memory, now, user_id),
            )
        else:
            upsert_traveler_profile(user_id, {"onboarding_completed": profile.get("onboarding_completed", True)})
            db.execute(
                "UPDATE traveler_profiles SET ai_memory_summary = ?, updated_at = ? WHERE user_id = ?",
                (full_memory, now, user_id),
            )
    return get_traveler_profile(user_id)
