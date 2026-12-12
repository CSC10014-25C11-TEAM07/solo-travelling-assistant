"""Storage and rich-catalog helper module for v2 AI Assistant, Rider Profile,
Checklists, Live Tracking, Quick-ADAPT and Trip Journal features.
"""

from __future__ import annotations

import json
import math
import os
from functools import lru_cache
from pathlib import Path
from typing import Any
from uuid import uuid4

import auth
import itinerary_store as store
import location_metadata as loc_meta

ROOT = Path(__file__).resolve().parent
RICH_CATALOG_PATH = ROOT / "data" / "dalat_rich_catalog.json"
KNOWLEDGE_BASE_PATH = ROOT / "data" / "dalat_knowledge_base.json"

DEFAULT_RIDER_PROFILE: dict[str, Any] = {
    "display_name": "",
    "vehicle_type": "SCOOTER",
    "experience_level": "BEGINNER",
    "mountain_pass_comfort": "LOW",
    "max_continuous_ride_minutes": 90,
    "avoid_night_riding": True,
    "budget_tier": "MODERATE",
    "travel_styles": ["nature", "coffee", "food"],
    "preferred_stay_style": "HOMESTAY",
    "dietary_or_notes": "",
    "emergency_contact_name": "",
    "emergency_contact_phone": "",
    "ai_memory_summary": "",
    "onboarding_completed": False,
}


def initialize_upgrade_db() -> None:
    schema = (ROOT / "upgrade_schema.sql").read_text(encoding="utf-8-sig")
    with store.connect() as db, db:
        db.executescript(schema)
        cols = {row["name"] for row in db.execute("PRAGMA table_info(itinerary_metadata)").fetchall()}
        if "extra_config_json" not in cols:
            db.execute("ALTER TABLE itinerary_metadata ADD COLUMN extra_config_json TEXT NOT NULL DEFAULT '{}'")
        jcols = {row["name"] for row in db.execute("PRAGMA table_info(trip_journal_entries)").fetchall()}
        if "expense_category" not in jcols:
            db.execute("ALTER TABLE trip_journal_entries ADD COLUMN expense_category TEXT NOT NULL DEFAULT 'OTHER'")
        cp_cols = {row["name"] for row in db.execute("PRAGMA table_info(custom_places)").fetchall()}
        for col, decl in (
            ("zone_id", "TEXT NOT NULL DEFAULT 'city_center'"),
            ("route_tag", "TEXT NOT NULL DEFAULT 'central_loop'"),
            ("elevation_level", "INTEGER NOT NULL DEFAULT 2"),
            ("time_of_day_tags_json", "TEXT NOT NULL DEFAULT '[\"morning\",\"afternoon\"]'"),
            ("sunset_sunrise_dependent", "INTEGER NOT NULL DEFAULT 0"),
            ("celestial_window", "TEXT"),
            ("energy_level", "TEXT NOT NULL DEFAULT 'low'"),
            ("typical_duration_min", "INTEGER NOT NULL DEFAULT 45"),
            ("typical_duration_max", "INTEGER NOT NULL DEFAULT 90"),
            ("venue_type", "TEXT NOT NULL DEFAULT 'mixed'"),
            ("rain_friendly", "INTEGER NOT NULL DEFAULT 0"),
            ("rain_tolerance_score", "REAL NOT NULL DEFAULT 0.50"),
            ("solo_vibe", "TEXT NOT NULL DEFAULT 'neutral'"),
            ("solo_suitability_score", "REAL NOT NULL DEFAULT 0.75"),
            ("safety_level_night", "INTEGER NOT NULL DEFAULT 4"),
            ("safety_score_night", "REAL NOT NULL DEFAULT 0.80"),
        ):
            if col not in cp_cols:
                db.execute(f"ALTER TABLE custom_places ADD COLUMN {col} {decl}")
        db.execute(
            """
            CREATE TABLE IF NOT EXISTS catalog_places_overrides (
                place_id TEXT PRIMARY KEY,
                payload_json TEXT NOT NULL,
                updated_at TEXT NOT NULL
            )
            """
        )


def get_uploaded_photos_dir() -> Path:
    """Persistent photo storage outside ~/solo-deploy so admin-imported photos survive releases."""
    env_dir = (os.environ.get("STA_UPLOADED_PHOTOS_DIR") or "").strip()
    if env_dir:
        return Path(env_dir).expanduser().resolve()
    return (Path(auth.DB_PATH).resolve().parent / "place_photos").resolve()


@lru_cache(maxsize=1)
def load_knowledge_base() -> list[dict[str, Any]]:
    if not KNOWLEDGE_BASE_PATH.is_file():
        return []
    return json.loads(KNOWLEDGE_BASE_PATH.read_text(encoding="utf-8-sig"))


def infer_active_rider_position(
    itinerary: dict[str, Any] | None,
    tracking: dict[str, Any] | None,
    catalog: dict[str, dict[str, Any]],
    *,
    metadata: dict[str, Any] | None = None,
    day_number: int | None = None,
    explicit_lat: float | None = None,
    explicit_lng: float | None = None,
) -> tuple[float, float, str]:
    """Resolve the rider's most accurate active coordinates without falling back to stale HCMC GPS.

    Returns (lat, lng, source_label).
    """
    dalat_center = (11.9422, 108.4369)
    stay_pid = (metadata or {}).get("stay_place_id")
    stay_place = catalog.get(stay_pid) if stay_pid else None
    custom_stay = (metadata or {}).get("custom_stay")
    if stay_place:
        stay_coords = (float(stay_place["lat"]), float(stay_place["lng"]))
    elif custom_stay and custom_stay.get("lat") is not None and custom_stay.get("lng") is not None:
        stay_coords = (float(custom_stay["lat"]), float(custom_stay["lng"]))
    else:
        stay_coords = dalat_center

    origin = (metadata or {}).get("origin") or {}
    origin_coords = (
        float(origin.get("lat") or 10.7800),
        float(origin.get("lng") or 106.7000),
    )

    if tracking and tracking.get("simulation_enabled"):
        return (float(tracking["current_lat"]), float(tracking["current_lng"]), "SIMULATION")

    days = (itinerary or {}).get("days") or []
    total_days = len(days)
    target_day_num = day_number or (tracking.get("active_day_number") if tracking else 1) or 1
    target_day = next((d for d in days if d["day_number"] == target_day_num), days[0] if days else None)

    # Find latest DONE activity with known coordinates on target_day (or across itinerary)
    last_done_coords: tuple[float, float] | None = None
    last_done_name = ""
    if target_day:
        for act in target_day.get("activities", []):
            if act.get("status") == "DONE" and act.get("place_id") and act["place_id"] in catalog:
                pl = catalog[act["place_id"]]
                last_done_coords = (float(pl["lat"]), float(pl["lng"]))
                last_done_name = pl["name"]
    if last_done_coords is None and days:
        for d in days:
            if d["day_number"] > target_day_num:
                break
            for act in d.get("activities", []):
                if act.get("status") == "DONE" and act.get("place_id") and act["place_id"] in catalog:
                    pl = catalog[act["place_id"]]
                    last_done_coords = (float(pl["lat"]), float(pl["lng"]))
                    last_done_name = pl["name"]

    is_dalat_day = total_days >= 3 and 1 < target_day_num < total_days
    is_day1_up = target_day_num == 1
    is_return_down = total_days >= 2 and target_day_num == total_days

    # Candidate GPS from caller or persisted tracking state
    cand_lat = explicit_lat if explicit_lat is not None else (float(tracking["current_lat"]) if tracking and tracking.get("updated_at") else None)
    cand_lng = explicit_lng if explicit_lng is not None else (float(tracking["current_lng"]) if tracking and tracking.get("updated_at") else None)

    if is_dalat_day:
        # On a Da Lat exploration day, if GPS is remotely stuck > 35km away (e.g. tester in HCMC), anchor to last DONE stop or Stay!
        if cand_lat is not None and cand_lng is not None and haversine_km(cand_lat, cand_lng, dalat_center[0], dalat_center[1]) <= 35.0:
            return (cand_lat, cand_lng, "LIVE_GPS_DALAT")
        if last_done_coords is not None and haversine_km(last_done_coords[0], last_done_coords[1], dalat_center[0], dalat_center[1]) <= 35.0:
            return (last_done_coords[0], last_done_coords[1], f"LAST_CHECKIN:{last_done_name}")
        return (stay_coords[0], stay_coords[1], "STAY_ANCHOR")

    if is_day1_up:
        # Heading UP toward Da Lat: if last DONE stop is meaningfully closer to Da Lat than stale GPS, trust last DONE stop!
        if last_done_coords is not None:
            done_dist_dl = haversine_km(last_done_coords[0], last_done_coords[1], dalat_center[0], dalat_center[1])
            if cand_lat is not None and cand_lng is not None:
                cand_dist_dl = haversine_km(cand_lat, cand_lng, dalat_center[0], dalat_center[1])
                if cand_dist_dl <= done_dist_dl + 15.0:
                    return (cand_lat, cand_lng, "LIVE_GPS_CORRIDOR")
            return (last_done_coords[0], last_done_coords[1], f"LAST_CHECKIN:{last_done_name}")
        if cand_lat is not None and cand_lng is not None:
            return (cand_lat, cand_lng, "LIVE_GPS_CORRIDOR")
        return (origin_coords[0], origin_coords[1], "ORIGIN_ANCHOR")

    if is_return_down:
        # Heading DOWN toward HCMC: if last DONE stop is closer to HCMC than stale GPS, trust last DONE stop!
        if last_done_coords is not None:
            done_dist_hcmc = haversine_km(last_done_coords[0], last_done_coords[1], origin_coords[0], origin_coords[1])
            if cand_lat is not None and cand_lng is not None:
                cand_dist_hcmc = haversine_km(cand_lat, cand_lng, origin_coords[0], origin_coords[1])
                if cand_dist_hcmc <= done_dist_hcmc + 15.0:
                    return (cand_lat, cand_lng, "LIVE_GPS_RETURN")
            return (last_done_coords[0], last_done_coords[1], f"LAST_CHECKIN:{last_done_name}")
        if cand_lat is not None and cand_lng is not None:
            return (cand_lat, cand_lng, "LIVE_GPS_RETURN")
        return (stay_coords[0], stay_coords[1], "STAY_ANCHOR")

    if cand_lat is not None and cand_lng is not None:
        return (cand_lat, cand_lng, "LIVE_GPS")
    return (dalat_center[0], dalat_center[1], "DALAT_DEFAULT")


@lru_cache(maxsize=1)
def _load_base_rich_catalog() -> list[dict[str, Any]]:
    if not RICH_CATALOG_PATH.is_file():
        return []
    return json.loads(RICH_CATALOG_PATH.read_text(encoding="utf-8-sig"))


def list_catalog_overrides() -> list[dict[str, Any]]:
    try:
        with store.connect() as db:
            rows = db.execute(
                "SELECT payload_json FROM catalog_places_overrides ORDER BY updated_at ASC, place_id ASC"
            ).fetchall()
        return [json.loads(r["payload_json"]) for r in rows]
    except Exception:
        return []


def upsert_catalog_overrides(places: list[dict[str, Any]]) -> None:
    if not places:
        return
    now = store.utc_now()
    with store.connect() as db, db:
        db.execute("BEGIN IMMEDIATE")
        for pl in places:
            db.execute(
                """
                INSERT INTO catalog_places_overrides (place_id, payload_json, updated_at)
                VALUES (?, ?, ?)
                ON CONFLICT(place_id) DO UPDATE SET
                    payload_json = excluded.payload_json,
                    updated_at = excluded.updated_at
                """,
                (pl["place_id"], json.dumps(pl, ensure_ascii=False), now),
            )


def load_rich_catalog() -> list[dict[str, Any]]:
    """Return base JSON catalog merged live with dynamic SQLite overrides (zero server reload needed)."""
    merged: dict[str, dict[str, Any]] = {item["place_id"]: item for item in _load_base_rich_catalog()}
    for override in list_catalog_overrides():
        merged[override["place_id"]] = override
    return list(merged.values())


def rich_catalog_by_id(user_id: str | None = None) -> dict[str, dict[str, Any]]:
    mapping = {item["place_id"]: item for item in load_rich_catalog()}
    if user_id:
        for custom in list_custom_places(user_id):
            mapping[custom["place_id"]] = custom
    return mapping


def haversine_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    r = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lng2 - lng1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return r * 2 * math.atan2(math.sqrt(a), math.sqrt(1 - a))


def estimate_motorbike_minutes(lat1: float, lng1: float, lat2: float, lng2: float) -> int:
    """Realistic motorbike travel time estimate accounting for Vietnam/mountain roads."""
    dist_km = haversine_km(lat1, lng1, lat2, lng2)
    if dist_km < 0.25:
        return 5
    # Mountain/urban winding factor ~1.32x straight-line distance
    road_km = dist_km * 1.32
    speed_kmh = 44.0 if road_km > 25 else 26.0
    return max(5, int(round((road_km / speed_kmh) * 60)))


def list_custom_places(user_id: str) -> list[dict[str, Any]]:
    with store.connect() as db:
        rows = db.execute(
            "SELECT * FROM custom_places WHERE user_id = ? ORDER BY created_at DESC",
            (user_id,),
        ).fetchall()
    result = []
    for r in rows:
        dist_center = round(haversine_km(r["lat"], r["lng"], 11.9424, 108.4375), 1)
        keys = set(r.keys())
        oh = json.loads(r["opening_hours_json"])
        base = {
            "place_id": r["place_id"],
            "name": r["name"],
            "category": r["category"],
            "area": r["area"],
            "address": r["address"],
            "lat": r["lat"],
            "lng": r["lng"],
            "dist_to_center_km": dist_center,
            "environment": r["environment"],
            "road_difficulty": r["road_difficulty"],
            "solo_friendly": bool(r["solo_friendly"]),
            "parking_safe": True,
            "rating": 4.6,
            "price_min_vnd": r["price_min_vnd"],
            "price_max_vnd": r["price_max_vnd"],
            "interests": json.loads(r["interests_json"]),
            "best_time_of_day": ["MORNING", "AFTERNOON"],
            "visit_duration_minutes": r["visit_duration_minutes"],
            "opening_hours": oh,
            "operating_hours": oh,
            "social_highlights": json.loads(r["social_highlights_json"]),
            "solo_tips": r["solo_tips"],
            "warnings": json.loads(r["warnings_json"]),
            "image_url": r["image_url"] or "https://images.unsplash.com/photo-1501339847302-ac426a4a7cbb?auto=format&fit=crop&w=900&q=80",
            "google_maps_url": f"https://www.google.com/maps/search/?api=1&query={r['lat']:.5f},{r['lng']:.5f}",
            "website_url": "",
            "fanpage_url": "",
            "phone": "",
            "verified_source": r["source_platform"] or "USER_CUSTOM",
            "source_platform": r["source_platform"],
            "is_custom": True,
        }
        if "zone_id" in keys:
            base.update({
                "zone_id": r["zone_id"],
                "route_tag": r["route_tag"],
                "elevation_level": int(r["elevation_level"]),
                "elevation_tier": loc_meta.ELEVATION_TIERS.get(int(r["elevation_level"]), "gentle"),
                "time_of_day_tags": json.loads(r["time_of_day_tags_json"]),
                "sunset_sunrise_dependent": bool(r["sunset_sunrise_dependent"]),
                "celestial_window": r["celestial_window"],
                "energy_level": r["energy_level"],
                "typical_duration_min": int(r["typical_duration_min"]),
                "typical_duration_max": int(r["typical_duration_max"]),
                "venue_type": r["venue_type"],
                "rain_friendly": bool(r["rain_friendly"]),
                "rain_tolerance_score": float(r["rain_tolerance_score"]),
                "solo_vibe": r["solo_vibe"],
                "solo_suitability_score": float(r["solo_suitability_score"]),
                "safety_level_night": int(r["safety_level_night"]),
                "safety_score_night": float(r["safety_score_night"]),
            })
        result.append(base)
    return result


def save_custom_place(user_id: str, data: dict[str, Any]) -> dict[str, Any]:
    place_id = data.get("place_id") or f"USR-{uuid4().hex[:8].upper()}"
    now = store.utc_now()
    meta = loc_meta.derive_location_metadata(
        {
            **data,
            "place_id": place_id,
            "lat": float(data.get("lat", 11.9404)),
            "lng": float(data.get("lng", 108.4583)),
            "opening_hours": data.get("opening_hours", {"open": "07:00", "close": "21:30"}),
        },
        destination_id="dalat",
        refine_existing=False,
    )
    with store.connect() as db, db:
        db.execute(
            """
            INSERT OR REPLACE INTO custom_places (
                place_id, user_id, name, category, area, address, lat, lng,
                environment, road_difficulty, solo_friendly, price_min_vnd, price_max_vnd,
                interests_json, visit_duration_minutes, opening_hours_json,
                social_highlights_json, solo_tips, warnings_json,
                source_platform, raw_review_excerpt, image_url,
                zone_id, route_tag, elevation_level, time_of_day_tags_json,
                sunset_sunrise_dependent, celestial_window, energy_level,
                typical_duration_min, typical_duration_max, venue_type,
                rain_friendly, rain_tolerance_score, solo_vibe,
                solo_suitability_score, safety_level_night, safety_score_night, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                place_id,
                user_id,
                data["name"],
                data.get("category", "COFFEE"),
                data.get("area", "DALAT_CENTER"),
                data.get("address", "Đà Lạt, Lâm Đồng"),
                float(data.get("lat", 11.9404)),
                float(data.get("lng", 108.4583)),
                data.get("environment", meta["venue_type"].upper()),
                data.get("road_difficulty", "EASY"),
                1 if data.get("solo_friendly", True) else 0,
                int(data.get("price_min_vnd", 45000)),
                int(data.get("price_max_vnd", 90000)),
                json.dumps(data.get("interests", ["coffee"]), ensure_ascii=False),
                int(data.get("visit_duration_minutes", 60)) if data.get("category") != "STAY" else None,
                json.dumps(meta["operating_hours"], ensure_ascii=False),
                json.dumps(data.get("social_highlights", []), ensure_ascii=False),
                data.get("solo_tips", ""),
                json.dumps(data.get("warnings", []), ensure_ascii=False),
                data.get("source_platform", "SOCIAL_REVIEW"),
                data.get("raw_review_excerpt", ""),
                data.get("image_url", ""),
                meta["zone_id"],
                meta["route_tag"],
                meta["elevation_level"],
                json.dumps(meta["time_of_day_tags"], ensure_ascii=False),
                1 if meta["sunset_sunrise_dependent"] else 0,
                meta["celestial_window"],
                meta["energy_level"],
                meta["typical_duration_min"],
                meta["typical_duration_max"],
                meta["venue_type"],
                1 if meta["rain_friendly"] else 0,
                meta["rain_tolerance_score"],
                meta["solo_vibe"],
                meta["solo_suitability_score"],
                meta["safety_level_night"],
                meta["safety_score_night"],
                now,
            ),
        )
    return rich_catalog_by_id(user_id)[place_id]


def query_rich_places(
    *,
    user_id: str | None = None,
    category: str | None = None,
    interest: str | None = None,
    environment: str | None = None,
    road_difficulty: str | None = None,
    max_price: int | None = None,
    solo_friendly: bool | None = None,
    q: str | None = None,
    lat: float | None = None,
    lng: float | None = None,
    radius_km: float | None = None,
    limit: int = 100,
) -> list[dict[str, Any]]:
    items = list(load_rich_catalog())
    if user_id:
        items = list_custom_places(user_id) + items

    query_text = (q or "").strip().lower()
    results = []
    for item in items:
        if category and item["category"] != category.upper():
            continue
        if interest and interest.lower() not in [i.lower() for i in item.get("interests", [])]:
            continue
        if environment and item.get("environment") != environment.upper():
            continue
        if road_difficulty and item.get("road_difficulty") != road_difficulty.upper():
            continue
        if max_price is not None and item.get("price_min_vnd", 0) > max_price:
            continue
        if solo_friendly is not None and bool(item.get("solo_friendly", True)) != solo_friendly:
            continue
        if query_text:
            haystack = " ".join([
                item["name"],
                item.get("address", ""),
                item.get("solo_tips", ""),
                " ".join(item.get("social_highlights", [])),
                " ".join(item.get("interests", [])),
            ]).lower()
            if query_text not in haystack:
                continue

        entry = dict(item)
        if lat is not None and lng is not None:
            dist = round(haversine_km(lat, lng, item["lat"], item["lng"]), 2)
            if radius_km is not None and dist > radius_km:
                continue
            entry["distance_km"] = dist
            entry["eta_minutes"] = estimate_motorbike_minutes(lat, lng, item["lat"], item["lng"])
        results.append(entry)

    if lat is not None and lng is not None:
        results.sort(key=lambda x: (x.get("distance_km", 9999), -x.get("rating", 0)))
    else:
        results.sort(key=lambda x: (-x.get("rating", 0), x["name"]))
    return results[:limit]


# ==================== RIDER PROFILES ====================

def get_rider_profile(user_id: str) -> dict[str, Any]:
    with store.connect() as db:
        row = db.execute("SELECT * FROM rider_profiles WHERE user_id = ?", (user_id,)).fetchone()
    if row is None:
        return {"user_id": user_id, **DEFAULT_RIDER_PROFILE, "updated_at": None}
    return {
        "user_id": row["user_id"],
        "display_name": row["display_name"] or "",
        "vehicle_type": row["vehicle_type"],
        "experience_level": row["experience_level"],
        "mountain_pass_comfort": row["mountain_pass_comfort"],
        "max_continuous_ride_minutes": row["max_continuous_ride_minutes"],
        "avoid_night_riding": bool(row["avoid_night_riding"]),
        "budget_tier": row["budget_tier"],
        "travel_styles": json.loads(row["travel_styles_json"]),
        "preferred_stay_style": row["preferred_stay_style"],
        "dietary_or_notes": row["dietary_or_notes"] or "",
        "emergency_contact_name": row["emergency_contact_name"] or "",
        "emergency_contact_phone": row["emergency_contact_phone"] or "",
        "ai_memory_summary": row["ai_memory_summary"] or "",
        "onboarding_completed": bool(row["onboarding_completed"]),
        "updated_at": row["updated_at"],
    }


def _build_memory_summary(profile: dict[str, Any]) -> str:
    vehicle_map = {"SCOOTER": "Xe tay ga", "UNDERBONE": "Xe số", "MANUAL_CLUTCH": "Xe côn tay"}
    exp_map = {"BEGINNER": "Tay lái mới", "INTERMEDIATE": "Đã có kinh nghiệm", "EXPERIENCED": "Tay lái cứng"}
    budget_map = {"BUDGET": "Tiết kiệm", "MODERATE": "Vừa phải", "COMFORT": "Thoải mái"}
    parts = [
        vehicle_map.get(profile["vehicle_type"], "Xe máy"),
        exp_map.get(profile["experience_level"], "Tay lái mới"),
        f"nghỉ mỗi {profile['max_continuous_ride_minutes']}p",
        f"ngân sách {budget_map.get(profile['budget_tier'], 'Vừa phải')}",
    ]
    if profile.get("avoid_night_riding"):
        parts.append("tránh đổ đèo đêm")
    return " · ".join(parts)


def upsert_rider_profile(user_id: str, updates: dict[str, Any]) -> dict[str, Any]:
    current = get_rider_profile(user_id)
    merged = {**current, **{k: v for k, v in updates.items() if v is not None}}
    # Clamp continuous ride minutes safely
    merged["max_continuous_ride_minutes"] = max(30, min(240, int(merged.get("max_continuous_ride_minutes", 90))))
    if not merged.get("ai_memory_summary") or any(
        k in updates for k in ("vehicle_type", "experience_level", "max_continuous_ride_minutes", "budget_tier", "avoid_night_riding")
    ):
        merged["ai_memory_summary"] = _build_memory_summary(merged)
    now = store.utc_now()
    with store.connect() as db, db:
        db.execute(
            """
            INSERT INTO rider_profiles (
                user_id, display_name, vehicle_type, experience_level, mountain_pass_comfort,
                max_continuous_ride_minutes, avoid_night_riding, budget_tier, travel_styles_json,
                preferred_stay_style, dietary_or_notes, emergency_contact_name,
                emergency_contact_phone, ai_memory_summary, onboarding_completed, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(user_id) DO UPDATE SET
                display_name = excluded.display_name,
                vehicle_type = excluded.vehicle_type,
                experience_level = excluded.experience_level,
                mountain_pass_comfort = excluded.mountain_pass_comfort,
                max_continuous_ride_minutes = excluded.max_continuous_ride_minutes,
                avoid_night_riding = excluded.avoid_night_riding,
                budget_tier = excluded.budget_tier,
                travel_styles_json = excluded.travel_styles_json,
                preferred_stay_style = excluded.preferred_stay_style,
                dietary_or_notes = excluded.dietary_or_notes,
                emergency_contact_name = excluded.emergency_contact_name,
                emergency_contact_phone = excluded.emergency_contact_phone,
                ai_memory_summary = excluded.ai_memory_summary,
                onboarding_completed = excluded.onboarding_completed,
                updated_at = excluded.updated_at
            """,
            (
                user_id,
                merged.get("display_name", ""),
                merged["vehicle_type"],
                merged["experience_level"],
                merged["mountain_pass_comfort"],
                merged["max_continuous_ride_minutes"],
                1 if merged["avoid_night_riding"] else 0,
                merged["budget_tier"],
                json.dumps(merged.get("travel_styles", ["nature", "coffee", "food"]), ensure_ascii=False),
                merged.get("preferred_stay_style", "HOMESTAY"),
                merged.get("dietary_or_notes", ""),
                merged.get("emergency_contact_name", ""),
                merged.get("emergency_contact_phone", ""),
                merged["ai_memory_summary"],
                1 if merged.get("onboarding_completed") else 0,
                now,
            ),
        )
    return get_rider_profile(user_id)


# ==================== CHAT MESSAGES ====================

def save_chat_message(
    user_id: str,
    role: str,
    content: str,
    *,
    session_id: str = "default",
    rich_cards: list[dict[str, Any]] | None = None,
    quick_replies: list[str] | None = None,
) -> dict[str, Any]:
    message_id = str(uuid4())
    now = store.utc_now()
    with store.connect() as db, db:
        db.execute(
            """
            INSERT INTO chat_messages (
                message_id, user_id, session_id, role, content,
                rich_cards_json, quick_replies_json, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                message_id,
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
        "message_id": message_id,
        "role": role,
        "content": content,
        "rich_cards": rich_cards or [],
        "quick_replies": quick_replies or [],
        "created_at": now,
    }


def list_chat_messages(user_id: str, session_id: str = "default", limit: int = 40) -> list[dict[str, Any]]:
    with store.connect() as db:
        rows = db.execute(
            """
            SELECT * FROM (
                SELECT * FROM chat_messages
                WHERE user_id = ? AND session_id = ?
                ORDER BY created_at DESC LIMIT ?
            ) ORDER BY created_at ASC
            """,
            (user_id, session_id, limit),
        ).fetchall()
    return [
        {
            "message_id": r["message_id"],
            "role": r["role"],
            "content": r["content"],
            "rich_cards": json.loads(r["rich_cards_json"]),
            "quick_replies": json.loads(r["quick_replies_json"]),
            "created_at": r["created_at"],
        }
        for r in rows
    ]


def clear_chat_messages(user_id: str, session_id: str = "default") -> None:
    with store.connect() as db, db:
        db.execute("DELETE FROM chat_messages WHERE user_id = ? AND session_id = ?", (user_id, session_id))


# ==================== ITINERARY METADATA, CHECKLISTS & TRACKING ====================

def save_itinerary_metadata(itinerary_id: str, meta: dict[str, Any]) -> dict[str, Any]:
    now = store.utc_now()
    existing = get_itinerary_metadata(itinerary_id)
    extra_config = dict(existing.get("extra_config") or {})
    if isinstance(meta.get("extra_config"), dict):
        extra_config.update(meta["extra_config"])
    for key in ("origin", "budget_vnd", "trip_pace", "hunt_clouds", "custom_stay", "warnings"):
        if key in meta and meta[key] is not None:
            extra_config[key] = meta[key]

    with store.connect() as db, db:
        db.execute(
            """
            INSERT INTO itinerary_metadata (
                itinerary_id, title, stay_place_id, stay_place_name, budget_tier,
                estimated_budget_json, day_themes_json, activity_notes_json,
                ai_summary, ai_mode, extra_config_json, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(itinerary_id) DO UPDATE SET
                title = excluded.title,
                stay_place_id = excluded.stay_place_id,
                stay_place_name = excluded.stay_place_name,
                budget_tier = excluded.budget_tier,
                estimated_budget_json = excluded.estimated_budget_json,
                day_themes_json = excluded.day_themes_json,
                activity_notes_json = excluded.activity_notes_json,
                ai_summary = excluded.ai_summary,
                ai_mode = excluded.ai_mode,
                extra_config_json = excluded.extra_config_json,
                updated_at = excluded.updated_at
            """,
            (
                itinerary_id,
                meta.get("title", existing.get("title", "Hành trình TP.HCM ⇄ Đà Lạt")),
                meta.get("stay_place_id", existing.get("stay_place_id")),
                meta.get("stay_place_name", existing.get("stay_place_name")),
                meta.get("budget_tier", existing.get("budget_tier", "MODERATE")),
                json.dumps(meta.get("estimated_budget", existing.get("estimated_budget", {})), ensure_ascii=False),
                json.dumps(meta.get("day_themes", existing.get("day_themes", {})), ensure_ascii=False),
                json.dumps(meta.get("activity_notes", existing.get("activity_notes", {})), ensure_ascii=False),
                meta.get("ai_summary", existing.get("ai_summary", "")),
                meta.get("ai_mode", existing.get("ai_mode", "GEMINI")),
                json.dumps(extra_config, ensure_ascii=False),
                now,
                now,
            ),
        )
    return get_itinerary_metadata(itinerary_id)


def get_itinerary_metadata(itinerary_id: str) -> dict[str, Any]:
    with store.connect() as db:
        row = db.execute("SELECT * FROM itinerary_metadata WHERE itinerary_id = ?", (itinerary_id,)).fetchone()
    default_origin = {
        "name": "Quận 1 · Trung tâm TP.HCM",
        "lat": 10.7798,
        "lng": 106.6990,
        "exit_tip": "Đi qua Hầm Thủ Thiêm / Xa lộ Hà Nội → Cầu Đồng Nai; tránh giờ cao điểm 07:00–08:30.",
    }
    if row is None:
        return {
            "itinerary_id": itinerary_id,
            "title": "Hành trình TP.HCM ⇄ Đà Lạt",
            "stay_place_id": None,
            "stay_place_name": None,
            "budget_tier": "MODERATE",
            "estimated_budget": {},
            "day_themes": {},
            "activity_notes": {},
            "ai_summary": "",
            "ai_mode": "STANDARD",
            "origin": default_origin,
            "budget_vnd": None,
            "trip_pace": "BALANCED",
            "hunt_clouds": False,
            "custom_stay": None,
            "warnings": [],
            "extra_config": {},
        }
    raw_extra = row["extra_config_json"] if "extra_config_json" in row.keys() and row["extra_config_json"] else "{}"
    extra = json.loads(raw_extra)
    return {
        "itinerary_id": row["itinerary_id"],
        "title": row["title"],
        "stay_place_id": row["stay_place_id"],
        "stay_place_name": row["stay_place_name"],
        "budget_tier": row["budget_tier"],
        "estimated_budget": json.loads(row["estimated_budget_json"]),
        "day_themes": json.loads(row["day_themes_json"]),
        "activity_notes": json.loads(row["activity_notes_json"]),
        "ai_summary": row["ai_summary"],
        "ai_mode": row["ai_mode"],
        "origin": extra.get("origin") or default_origin,
        "budget_vnd": extra.get("budget_vnd"),
        "trip_pace": extra.get("trip_pace", "BALANCED"),
        "hunt_clouds": bool(extra.get("hunt_clouds", False)),
        "custom_stay": extra.get("custom_stay"),
        "warnings": extra.get("warnings", []),
        "extra_config": extra,
    }


def save_checklist_items(itinerary_id: str, items: list[dict[str, Any]]) -> list[dict[str, Any]]:
    with store.connect() as db, db:
        db.execute("DELETE FROM trip_checklists WHERE itinerary_id = ?", (itinerary_id,))
        for idx, item in enumerate(items):
            db.execute(
                """
                INSERT INTO trip_checklists (item_id, itinerary_id, category, title, reason, is_checked, sort_order)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    str(uuid4()),
                    itinerary_id,
                    item["category"],
                    item["title"],
                    item.get("reason", ""),
                    1 if item.get("is_checked") else 0,
                    idx,
                ),
            )
    return list_checklist_items(itinerary_id)


def list_checklist_items(itinerary_id: str) -> list[dict[str, Any]]:
    with store.connect() as db:
        rows = db.execute(
            "SELECT * FROM trip_checklists WHERE itinerary_id = ? ORDER BY sort_order ASC",
            (itinerary_id,),
        ).fetchall()
    return [
        {
            "item_id": r["item_id"],
            "itinerary_id": r["itinerary_id"],
            "category": r["category"],
            "title": r["title"],
            "reason": r["reason"],
            "is_checked": bool(r["is_checked"]),
            "sort_order": r["sort_order"],
        }
        for r in rows
    ]


def toggle_checklist_item(itinerary_id: str, item_id: str, is_checked: bool) -> dict[str, Any] | None:
    with store.connect() as db, db:
        cur = db.execute(
            "UPDATE trip_checklists SET is_checked = ? WHERE itinerary_id = ? AND item_id = ?",
            (1 if is_checked else 0, itinerary_id, item_id),
        )
        if cur.rowcount == 0:
            return None
        row = db.execute("SELECT * FROM trip_checklists WHERE item_id = ?", (item_id,)).fetchone()
    return {
        "item_id": row["item_id"],
        "itinerary_id": row["itinerary_id"],
        "category": row["category"],
        "title": row["title"],
        "reason": row["reason"],
        "is_checked": bool(row["is_checked"]),
        "sort_order": row["sort_order"],
    }


def get_tracking_state(itinerary_id: str) -> dict[str, Any]:
    with store.connect() as db:
        row = db.execute("SELECT * FROM trip_tracking_state WHERE itinerary_id = ?", (itinerary_id,)).fetchone()
    if row is None:
        return {
            "itinerary_id": itinerary_id,
            "current_phase": "PREP",
            "current_lat": 10.7800,
            "current_lng": 106.7000,
            "active_day_number": 1,
            "active_activity_id": None,
            "safety_checkin_active": False,
            "safety_checkin_due_at": None,
            "safety_checkin_note": "",
            "safety_status": "IDLE",
            "simulation_enabled": False,
            "simulation_progress": 0.0,
            "last_weather_alert": "",
            "updated_at": None,
        }
    return {
        "itinerary_id": row["itinerary_id"],
        "current_phase": row["current_phase"],
        "current_lat": row["current_lat"],
        "current_lng": row["current_lng"],
        "active_day_number": row["active_day_number"],
        "active_activity_id": row["active_activity_id"],
        "safety_checkin_active": bool(row["safety_checkin_active"]),
        "safety_checkin_due_at": row["safety_checkin_due_at"],
        "safety_checkin_note": row["safety_checkin_note"] or "",
        "safety_status": row["safety_status"],
        "simulation_enabled": bool(row["simulation_enabled"]),
        "simulation_progress": float(row["simulation_progress"]),
        "last_weather_alert": row["last_weather_alert"] or "",
        "updated_at": row["updated_at"],
    }


def upsert_tracking_state(itinerary_id: str, updates: dict[str, Any]) -> dict[str, Any]:
    current = get_tracking_state(itinerary_id)
    merged = {**current, **{k: v for k, v in updates.items() if v is not None}}
    now = store.utc_now()
    with store.connect() as db, db:
        db.execute(
            """
            INSERT INTO trip_tracking_state (
                itinerary_id, current_phase, current_lat, current_lng, active_day_number,
                active_activity_id, safety_checkin_active, safety_checkin_due_at,
                safety_checkin_note, safety_status, simulation_enabled, simulation_progress,
                last_weather_alert, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(itinerary_id) DO UPDATE SET
                current_phase = excluded.current_phase,
                current_lat = excluded.current_lat,
                current_lng = excluded.current_lng,
                active_day_number = excluded.active_day_number,
                active_activity_id = excluded.active_activity_id,
                safety_checkin_active = excluded.safety_checkin_active,
                safety_checkin_due_at = excluded.safety_checkin_due_at,
                safety_checkin_note = excluded.safety_checkin_note,
                safety_status = excluded.safety_status,
                simulation_enabled = excluded.simulation_enabled,
                simulation_progress = excluded.simulation_progress,
                last_weather_alert = excluded.last_weather_alert,
                updated_at = excluded.updated_at
            """,
            (
                itinerary_id,
                merged["current_phase"],
                merged["current_lat"],
                merged["current_lng"],
                int(merged["active_day_number"]),
                merged["active_activity_id"],
                1 if merged["safety_checkin_active"] else 0,
                merged["safety_checkin_due_at"],
                merged["safety_checkin_note"],
                merged["safety_status"],
                1 if merged["simulation_enabled"] else 0,
                float(merged["simulation_progress"]),
                merged["last_weather_alert"],
                now,
            ),
        )
    return get_tracking_state(itinerary_id)


def add_journal_entry(
    itinerary_id: str,
    note: str,
    *,
    activity_id: str | None = None,
    place_name: str = "",
    mood: str = "GREAT",
    actual_cost_vnd: int = 0,
    expense_category: str = "OTHER",
) -> dict[str, Any]:
    entry_id = str(uuid4())
    now = store.utc_now()
    cat = (expense_category or "OTHER").upper()
    if cat not in ("FUEL", "STAY", "FOOD", "COFFEE_TICKET", "REPAIR_OTHER", "OTHER"):
        cat = "OTHER"
    with store.connect() as db, db:
        db.execute(
            """
            INSERT INTO trip_journal_entries (
                entry_id, itinerary_id, activity_id, place_name, note, mood, actual_cost_vnd, expense_category, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (entry_id, itinerary_id, activity_id, place_name, note, mood, max(0, int(actual_cost_vnd)), cat, now),
        )
    return {
        "entry_id": entry_id,
        "itinerary_id": itinerary_id,
        "activity_id": activity_id,
        "place_name": place_name,
        "note": note,
        "mood": mood,
        "actual_cost_vnd": max(0, int(actual_cost_vnd)),
        "expense_category": cat,
        "created_at": now,
    }


def list_journal_entries(itinerary_id: str) -> list[dict[str, Any]]:
    with store.connect() as db:
        rows = db.execute(
            "SELECT * FROM trip_journal_entries WHERE itinerary_id = ? ORDER BY created_at DESC",
            (itinerary_id,),
        ).fetchall()
    out = []
    for r in rows:
        item = dict(r)
        item.setdefault("expense_category", "OTHER")
        if not item.get("expense_category"):
            item["expense_category"] = "OTHER"
        out.append(item)
    return out


def delete_journal_entry(itinerary_id: str, entry_id: str) -> bool:
    with store.connect() as db, db:
        cur = db.execute(
            "DELETE FROM trip_journal_entries WHERE itinerary_id = ? AND entry_id = ?",
            (itinerary_id, entry_id),
        )
        return cur.rowcount > 0
