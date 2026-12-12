"""Strongly-typed Location Metadata & Flags for AI Scheduling.

Implements all 4 metadata groups (Geospatial & Routing, Temporal & Activity + Operational Constants,
Weather & Context + Continuous Tolerance Weights, and Solo Traveler Specific + Night Safety Ratings)
with concrete data types, strict validation, and domain-accurate refinement for Da Lat & multi-city catalogs.
"""

from __future__ import annotations

import math
import re
import unicodedata
from typing import Any

# ==================== CONCRETE TYPED CONSTANTS & ENUMS ====================

ELEVATION_TIERS: dict[int, str] = {
    1: "flat",
    2: "gentle",
    3: "moderate_hill",
    4: "steep_hill",
    5: "mountain_pass",
}

VALID_TIME_OF_DAY_TAGS: tuple[str, ...] = (
    "early_morning",
    "morning",
    "midday",
    "afternoon",
    "late_afternoon",
    "evening",
    "late_night",
)

VALID_ENERGY_LEVELS: tuple[str, ...] = ("low", "medium", "high")
VALID_VENUE_TYPES: tuple[str, ...] = ("indoor", "outdoor", "mixed")
VALID_SOLO_VIBES: tuple[str, ...] = (
    "introvert_friendly",
    "social",
    "neutral",
    "romantic",
    "group_oriented",
)
VALID_CELESTIAL_WINDOWS: tuple[str, ...] = ("sunrise", "sunset", "both")
VALID_BEST_TIME_TAGS: tuple[str, ...] = ("early_morning", "morning", "afternoon", "sunset", "night")
VALID_VENUE_PURPOSES: tuple[str, ...] = ("attraction", "food", "cafe", "rest", "nightlife", "night_market")
VALID_VIBE_TAGS: tuple[str, ...] = ("acoustic_chill", "loud_club", "crowded", "peaceful", "nature")

LEGACY_AREA_TO_ZONE_ID: dict[str, str] = {
    "DALAT_CENTER": "city_center",
    "DALAT_TUYENLAM": "tuyen_lam_lake",
    "DALAT_CAUDAT": "cau_dat",
    "DALAT_TANUNG": "ta_nung",
    "DALAT_NORTH": "langbiang_north",
    "DALAT_SUOIVANG": "suoi_vang",
    "DALAT_SOUTH": "prenn_south",
    "DALAT_SUBURB": "suburb_hills",
    "EN_ROUTE": "en_route_ql20",
    "HCMC": "hcmc_origin",
    "CENTER": "city_center",
}

ZONE_ID_TO_LEGACY_AREA: dict[str, str] = {
    "city_center": "DALAT_CENTER",
    "tuyen_lam_lake": "DALAT_TUYENLAM",
    "cau_dat": "DALAT_CAUDAT",
    "ta_nung": "DALAT_TANUNG",
    "langbiang_north": "DALAT_NORTH",
    "suoi_vang": "DALAT_NORTH",
    "prenn_south": "DALAT_SOUTH",
    "suburb_hills": "DALAT_SUBURB",
    "en_route_ql20": "EN_ROUTE",
    "hcmc_origin": "HCMC",
    "sector_ne": "SECTOR_NE",
    "sector_se": "SECTOR_SE",
    "sector_sw": "SECTOR_SW",
    "sector_nw": "SECTOR_NW",
}

ZONE_ID_TO_ROUTE_TAG: dict[str, str] = {
    "city_center": "central_loop",
    "tuyen_lam_lake": "tuyen_lam_loop",
    "cau_dat": "cau_dat_trai_mat_corridor",
    "ta_nung": "ta_nung_pass_route",
    "langbiang_north": "langbiang_north_route",
    "suoi_vang": "suoi_vang_pine_route",
    "prenn_south": "prenn_waterfall_corridor",
    "suburb_hills": "suburb_hill_belt",
    "en_route_ql20": "ql20_intercity",
    "hcmc_origin": "hcmc_departure",
    "sector_ne": "ne_route",
    "sector_se": "se_route",
    "sector_sw": "sw_route",
    "sector_nw": "nw_route",
}

# Concrete schema reference covering all 5 Master Schema groups + continuous weight scores
LOCATION_METADATA_SCHEMA_SPEC: dict[str, dict[str, Any]] = {
    "zone_id": {"type": "enum_string", "example": "tuyen_lam_lake"},
    "route_tag": {"type": "string", "example": "tuyen_lam_loop"},
    "lat": {"type": "float", "range": [-90.0, 90.0]},
    "lng": {"type": "float", "range": [-180.0, 180.0]},
    "elevation_level": {"type": "integer", "range": [1, 5]},
    "elevation_tier": {"type": "enum_string", "values": list(ELEVATION_TIERS.values())},
    "elevation_warning": {"type": "boolean"},
    "open_time": {"type": "string_hhmm", "example": "07:00"},
    "close_time": {"type": "string_hhmm", "example": "21:30"},
    "min_duration_mins": {"type": "integer", "min": 10},
    "max_duration_mins": {"type": "integer", "min": 15},
    "best_time_tags": {"type": "array<enum_string>", "values": list(VALID_BEST_TIME_TAGS)},
    "time_of_day_tags": {"type": "array<enum_string>", "values": list(VALID_TIME_OF_DAY_TAGS)},
    "sunset_sunrise_dependent": {"type": "boolean"},
    "celestial_window": {"type": "enum_string|null", "values": list(VALID_CELESTIAL_WINDOWS)},
    "venue_purpose": {"type": "enum_string", "values": list(VALID_VENUE_PURPOSES)},
    "energy_level": {"type": "enum_string", "values": list(VALID_ENERGY_LEVELS)},
    "energy_cost": {"type": "integer", "range": [-60, 40]},
    "vibe_tag": {"type": "enum_string", "values": list(VALID_VIBE_TAGS)},
    "is_post_lunch_friendly": {"type": "boolean"},
    "alcohol_served": {"type": "boolean"},
    "typical_duration_min": {"type": "integer", "min": 10},
    "typical_duration_max": {"type": "integer", "min": 15},
    "operating_hours": {"type": "object", "shape": {"open": "HH:MM", "close": "HH:MM"}},
    "indoor_outdoor": {"type": "enum_string", "values": list(VALID_VENUE_TYPES)},
    "venue_type": {"type": "enum_string", "values": list(VALID_VENUE_TYPES)},
    "rain_friendly": {"type": "boolean"},
    "rain_tolerance_score": {"type": "float", "range": [0.0, 1.0]},
    "solo_rating": {"type": "integer", "range": [1, 5]},
    "solo_vibe": {"type": "enum_string", "values": list(VALID_SOLO_VIBES)},
    "solo_suitability_score": {"type": "float", "range": [0.0, 1.0]},
    "is_night_safe": {"type": "boolean"},
    "safety_level_night": {"type": "integer", "range": [1, 5]},
    "safety_score_night": {"type": "float", "range": [0.0, 1.0]},
    "estimated_cost_vnd": {"type": "integer", "min": 0},
}

DALAT_CENTER_LAT = 11.9422
DALAT_CENTER_LNG = 108.4369


def _norm(text: str) -> str:
    s = (text or "").lower().replace("đ", "d")
    s = unicodedata.normalize("NFD", s)
    return "".join(ch for ch in s if unicodedata.category(ch) != "Mn")


def _haversine_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    r = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lng2 - lng1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return r * 2 * math.atan2(math.sqrt(a), math.sqrt(1 - a))


def _clamp(val: float, lo: float, hi: float) -> float:
    return max(lo, min(hi, val))


def _parse_hm(hhmm: str, fallback: int) -> int:
    try:
        h, m = map(int, str(hhmm).strip().split(":")[:2])
        return h * 60 + m
    except Exception:
        return fallback


def _is_nightlife_bar_raw(raw: dict[str, Any]) -> bool:
    cat = str(raw.get("category") or "").upper()
    if cat in ("STAY", "UTILITY", "EN_ROUTE_REST"):
        return False
    name_n = f" {_norm(str(raw.get('name') or ''))} "
    tags = {_norm(str(x)) for x in (raw.get("vibe_tags") or [])} | {_norm(str(x)) for x in (raw.get("interests") or [])}
    if any(k in name_n for k in ("coffee bar", "espresso bar", "tea bar", "milk tea", "juice bar", "salad bar", "snack bar")):
        return False
    if re.search(r"\b(cocktail|speakeasy|nightclub|club|pub|lounge|mixology|taproom|craft beer|beer club)\b", name_n):
        return True
    if "4:20 grill" in name_n or "420 sunset" in name_n:
        return True
    if re.search(r"\b(roof|rooftop|sky|wine|hidden|classic|acoustic|memory lane|last stop)\s+bar\b", name_n):
        return True
    if re.search(r"\bbar\b", name_n) and cat in ("CAFE", "COFFEE", "SIGHTSEEING", "FOOD"):
        return True
    return bool(tags & {"cocktails", "cocktail", "speakeasy", "bar", "pub", "lounge", "nightclub", "late_night"})


def _infer_dalat_zone_id(raw: dict[str, Any], dest_id: str) -> str:
    area = str(raw.get("area") or "").upper()
    if area == "HCMC":
        return "hcmc_origin"
    if area == "EN_ROUTE":
        return "en_route_ql20"

    lat = float(raw.get("lat") or DALAT_CENTER_LAT)
    lng = float(raw.get("lng") or DALAT_CENTER_LNG)
    name_addr = _norm(f"{raw.get('name', '')} {raw.get('address', '')} {raw.get('solo_tips', '')}")

    if dest_id != "dalat":
        if area in LEGACY_AREA_TO_ZONE_ID:
            return LEGACY_AREA_TO_ZONE_ID[area]
        return "city_center"

    # Explicit semantic & corridor zone refinement for Da Lat
    # Check Suoi Vang / Langbiang North BEFORE Cau Dat so Zoodoo/Da Nhim (12.11, 108.58) stay north!
    if any(k in name_addr for k in ("suoi vang", "dan kia", "cu lan", "ankroet", "ankoret", "zoodoo", "da nhim", "ma rung", "thung lung vang", "quy nui", "doi vo anh", "lac duong tien canh", "cay thong co don", "mang lin", "hoang hac")):
        return "suoi_vang"
    if any(k in name_addr for k in ("langbiang", "lac duong", "da phu", "thien phuc duc", "thung lung tinh yeu", "doi mong mo")):
        return "langbiang_north"
    if any(k in name_addr for k in ("cau dat", "trai mat", "xuan truong", "xuan tho", "samten", "tram hanh", "chua linh phuoc", "tu phuoc", "hung vuong, phuong 11", "phuong 11", "chika farm", "moc tra", "doi may", "thung lung den", "hoa bat tu", "hoa xa", "xom leo", "da chien")):
        return "cau_dat"
    if any(k in name_addr for k in ("ta nung", "me linh", "mongo land", "thac voi", "chua linh an", "cao nguyen hoa", "the florest", "hoa son dien trang", "god valley", "thuy thuan", "chuon chuon", "tam trinh", "nam ban", "dawa", "ho tren may", "trai de thien an", "thon 13", "em ta nung")):
        return "ta_nung"
    if any(k in name_addr for k in ("tuyen lam", "truc lam", "duong ham dieu khac", "duong ham dat set", "dap tran", "tuyen lam photo", "wonderland", "nui voi", "da tien", "kombi land", "happy hill", "canh dong hoa", "thuong uyen bay", "cong troi bali", "rung thong mo", "sivananda", "edensee", "swiss-belresort", "binh an village", "cereja", "mimosa", "khe sanh", "vuon dia dang", "suoi binh yen", "vuon thuong", "reo campsite")):
        return "tuyen_lam_lake"
    if any(k in name_addr for k in ("datanla", "deo prenn", "prenn", "cap treo", "robin", "phuong 3, da lat")):
        if any(k in name_addr for k in ("datanla", "deo prenn", "prenn")):
            return "prenn_south"

    # Respect curated explicit non-suburb Da Lat zones
    if area in ("DALAT_TUYENLAM", "DALAT_CAUDAT", "DALAT_TANUNG", "DALAT_NORTH", "DALAT_SOUTH"):
        return LEGACY_AREA_TO_ZONE_ID[area]

    # Coordinate-based fallback around Da Lat center
    dist_km = _haversine_km(DALAT_CENTER_LAT, DALAT_CENTER_LNG, lat, lng)
    if dist_km <= 3.0:
        return "city_center"
    if lng >= 108.485:
        return "cau_dat"
    if lng <= 108.395:
        return "ta_nung"
    if lat >= 11.975:
        return "langbiang_north"
    if lat <= 11.908:
        return "tuyen_lam_lake" if lng <= 108.445 else "prenn_south"
    return "suburb_hills"


def _refine_venue_type(raw: dict[str, Any], refine_existing: bool) -> str:
    raw_vt = str(raw.get("venue_type") or "").strip().lower()
    raw_env = str(raw.get("environment") or "MIXED").strip().upper()
    if not refine_existing and raw_vt in VALID_VENUE_TYPES:
        return raw_vt

    cat = str(raw.get("category") or "SIGHTSEEING").upper()
    name_n = _norm(str(raw.get("name") or ""))
    tips_n = _norm(str(raw.get("solo_tips") or raw.get("tips") or ""))
    tags = {_norm(str(x)) for x in (raw.get("vibe_tags") or [])} | {_norm(str(x)) for x in (raw.get("interests") or [])}
    hay = f"{name_n} {tips_n}"

    if not refine_existing:
        if raw_env == "INDOOR":
            return "indoor"
        if raw_env == "OUTDOOR":
            return "outdoor"
        return "mixed"

    # Data refinement: fix known misclassified OUTDOOR indoor venues!
    if "indoor" in tags or "(indoor)" in name_n:
        return "indoor"
    if cat == "STAY":
        if any(k in hay for k in ("glamping", "camping", "cam trai", "leu ")):
            return "mixed"
        return "indoor"
    if cat in ("CAFE", "COFFEE"):
        if _is_nightlife_bar_raw(raw):
            return "mixed" if any(k in hay for k in ("rooftop", "san thuong", "ngoai troi", "vuon")) else "indoor"
        if any(k in hay for k in ("bistro", "gaming", "hien tra", "tea shop", "bakery", "book", "roastery")):
            return "indoor"
        if any(k in hay for k in ("san may", "panorama", "trong rung", "hoang hon chieu", "me linh", "doi ankoret", "san vuon")):
            return "mixed" if raw_env == "MIXED" else "outdoor"
        return raw_env.lower() if raw_env in ("INDOOR", "OUTDOOR", "MIXED") else "mixed"
    if cat == "FOOD":
        if any(k in name_n for k in ("cho dem", "banh trang nuong", "sua dau nanh", "via he")):
            return "outdoor" if "cho dem" in name_n else "mixed"
        if raw_env == "OUTDOOR":
            # Brick-and-mortar restaurants / pho / vegetarian / dimsum / banh can / banh mi shops have roofs!
            if any(k in name_n for k in ("pho", "chay", "restaurant", "nha hang", "dimsum", "quan com", "com tam", "com nieu", "chao", "banh uot", "banh can", "banh mi", "banh beo", "bo ne", "lau", "nuong", "tiem ga", "doi dua", "quan ")):
                return "indoor"
        return raw_env.lower() if raw_env in ("INDOOR", "OUTDOOR", "MIXED") else "indoor"
    if cat in ("SIGHTSEEING", "EXPERIENCE"):
        if any(k in name_n for k in ("thac ", "waterfall", "leo nui", "trek", "doi thien phuc duc", "doi da phu", "doi che", "doi co hong", "mongo land", "cu lan")):
            return "outdoor"
        if any(k in name_n for k in ("bao tang", "museum", "workshop", "lop ve", "ceramic", "gom", "candle", "handmade", "lumiere", "dinh ", "cung nam phuong", "dinh tinh truong", "gallery", "trien lam")):
            return "indoor"
        if any(k in name_n for k in ("nha tho", "chua ", "thien vien", "ga da lat", "crazy house", "hang nga", "lang hoa", "puppy farm", "cao nguyen hoa")):
            return "mixed"
        return raw_env.lower() if raw_env in ("INDOOR", "OUTDOOR", "MIXED") else "outdoor"
    if cat == "EN_ROUTE_REST":
        return "outdoor" if any(k in name_n for k in ("tuong duc me", "deo bao loc", "diem dung")) and "tram dung chan" not in name_n else "indoor"
    return raw_env.lower() if raw_env in ("INDOOR", "OUTDOOR", "MIXED") else "mixed"


def _refine_operating_hours(raw: dict[str, Any], refine_existing: bool) -> dict[str, str]:
    hours = raw.get("operating_hours") or raw.get("opening_hours") or {}
    open_s = str(hours.get("open") or "07:00").strip()
    close_s = str(hours.get("close") or "21:30").strip()
    if not refine_existing:
        return {"open": open_s, "close": close_s}

    cat = str(raw.get("category") or "SIGHTSEEING").upper()
    name_n = _norm(str(raw.get("name") or ""))
    is_fake_24h = open_s == "00:00" and close_s in ("23:59", "24:00")
    if is_fake_24h and "24h" not in name_n and "24/7" not in name_n:
        if cat in ("SIGHTSEEING", "EXPERIENCE"):
            if any(k in name_n for k in ("doi co hong", "san may", "binh minh")):
                return {"open": "05:00", "close": "18:00"}
            if any(k in name_n for k in ("vuon dau", "farm", "cam tu cau", "vuon hoa")):
                return {"open": "07:00", "close": "17:30"}
            if any(k in name_n for k in ("photo spot", "tuyen lam", "doc ")):
                return {"open": "06:00", "close": "18:30"}
            return {"open": "07:00", "close": "18:00"}
        if cat == "FOOD":
            if "pho" in name_n or "com tam" in name_n:
                return {"open": "06:30", "close": "21:00"}
            if "tiec cuoi" in name_n or "nha hang" in name_n or "de " in name_n:
                return {"open": "10:00", "close": "22:00"}
            return {"open": "07:00", "close": "21:00"}
        if cat in ("CAFE", "COFFEE"):
            return {"open": "07:00", "close": "21:30"}
    return {"open": open_s, "close": close_s}


def _infer_elevation_level(raw: dict[str, Any], zone_id: str) -> int:
    road = str(raw.get("road_difficulty") or "EASY").upper()
    name_n = _norm(f"{raw.get('name', '')} {raw.get('address', '')} {raw.get('solo_tips', '')} {' '.join(raw.get('warnings') or [])}")

    if road == "STEEP_PASS" or any(k in name_n for k in ("deo ta nung", "deo bao loc", "deo prenn", "langbiang", "pinhatt", "doi thien phuc duc", "doi da phu", "fansipan")):
        return 5
    if zone_id in ("ta_nung", "cau_dat") and any(k in name_n for k in ("doi ", "thac ", "san may", "trong rung", "panorama", "deo ")):
        return 4
    if any(k in name_n for k in ("doc ", "hem doc", "thac ", "canyoning", "trek", "leo nui", "cap treo", "doi ankoret", "cu lan")):
        return 4
    if road == "MODERATE" or zone_id in ("cau_dat", "ta_nung", "langbiang_north", "prenn_south"):
        return 3
    if zone_id == "suburb_hills" or any(k in name_n for k in ("hoang hoa tham", "khe sanh", "doi ", "thung lung", "suon doi", "lung chung doi")):
        return 3
    if zone_id == "tuyen_lam_lake":
        return 2
    if zone_id == "city_center":
        if any(k in name_n for k in ("ho xuan huong", "quang truong", "cho da lat", "cho dem", "nguyen thi minh khai", "tang bat ho", "phan dinh phung", "hoa binh")):
            return 1
        return 2
    return 2


def _infer_energy_level(raw: dict[str, Any], venue_type: str, elevation_level: int) -> str:
    cat = str(raw.get("category") or "SIGHTSEEING").upper()
    name_n = _norm(f"{raw.get('name', '')} {raw.get('solo_tips', '') or raw.get('tips', '')}")
    tags = {_norm(str(x)) for x in (raw.get("interests") or [])} | {_norm(str(x)) for x in (raw.get("vibe_tags") or [])}

    if cat in ("FOOD", "CAFE", "COFFEE", "STAY", "UTILITY", "EN_ROUTE_REST"):
        return "low"
    if any(k in name_n for k in ("spa", "massage", "onsen", "workshop", "lop ve", "ceramic", "gom", "candle", "handmade", "tam khoang")):
        return "low"
    if elevation_level >= 5 or (tags & {"trekking", "hiking", "adventure", "canyoning", "climbing"}) or any(
        k in name_n
        for k in (
            "trek", "leo nui", "langbiang", "pinhatt", "canyoning", "zipline",
            "truot thac", "mang truot", "thac datanla", "thac pongour", "thac voi",
            "walking tour", "chinh phuc", "cu lan", "mongo land", "ngu hanh son",
            "fansipan", "ba na", "vinwonders", "doi thien phuc duc", "doi da phu",
        )
    ):
        return "high"
    if venue_type == "indoor" or any(k in name_n for k in ("bao tang", "museum", "gallery", "trien lam", "lumiere", "photo spot", "viewpoint")):
        return "low"
    return "medium"


def _infer_celestial_and_time_tags(
    raw: dict[str, Any],
    operating_hours: dict[str, str],
) -> tuple[list[str], bool, str | None]:
    cat = str(raw.get("category") or "SIGHTSEEING").upper()
    name_n = _norm(str(raw.get("name") or ""))
    tips_n = _norm(str(raw.get("solo_tips") or raw.get("tips") or ""))
    tags = {_norm(str(x)) for x in (raw.get("interests") or [])} | {_norm(str(x)) for x in (raw.get("vibe_tags") or [])}
    ideal = {str(x).upper() for x in (raw.get("ideal_time_slots") or [])}
    best = {str(x).upper() for x in (raw.get("best_time_of_day") or [])}
    om = _parse_hm(operating_hours["open"], 7 * 60)
    cm = _parse_hm(operating_hours["close"], 21 * 60 + 30)
    if cm <= om:
        cm = 23 * 60 + 59
    is_bar = _is_nightlife_bar_raw(raw)

    # Detect genuine sunrise / cloud-hunting vs sunset spots (excluding cocktail bars & intercity highway stops)
    is_en_route = str(raw.get("area") or "").upper() == "EN_ROUTE" or str(raw.get("zone_id") or "").lower() == "en_route_ql20"
    is_sunrise_strict = (
        not is_bar
        and not is_en_route
        and cat in ("SIGHTSEEING", "EXPERIENCE", "CAFE", "COFFEE")
        and (
            any(k in name_n for k in ("san may", "binh minh", "doi da phu", "doi thien phuc duc", "doi co hong", "cau dat panorama", "doi che cau dat", "doi ankoret"))
            or ("cloud_hunting" in tags and om <= 6 * 60 + 30)
            or ("SUNRISE" in ideal and om <= 6 * 60)
        )
    )
    is_sunset_strict = (
        not is_bar
        and not is_en_route
        and cat in ("SIGHTSEEING", "EXPERIENCE", "CAFE", "COFFEE")
        and (
            any(k in name_n for k in ("hoang hon", "sunset", "cheo veooo", "loi cua gio"))
            or ("sunset" in tags and "hoang hon" in f"{name_n} {tips_n}")
        )
    )

    if is_sunrise_strict and is_sunset_strict:
        celestial: str | None = "both"
        dependent = True
    elif is_sunrise_strict:
        celestial = "sunrise"
        dependent = True
    elif is_sunset_strict:
        celestial = "sunset"
        dependent = True
    else:
        celestial = None
        dependent = False

    tod: list[str] = []
    if is_bar:
        tod = ["late_night"]
    elif cat in ("STAY", "UTILITY", "EN_ROUTE_REST"):
        tod = ["morning", "afternoon", "evening"]
    elif any(k in name_n for k in ("cho dem", "pho di bo", "night market")) or (om >= 16 * 60 + 30 and not is_bar):
        tod = ["evening"]
    elif cat == "FOOD":
        m_roles = {str(x).upper() for x in (raw.get("meal_roles") or [])}
        if "BREAKFAST" in m_roles or any(k in name_n for k in ("banh can", "banh mi", "xiu mai", "pho", "bun bo", "hu tieu", "xoi")):
            if om <= 9 * 60:
                tod.append("morning")
        if "LUNCH" in m_roles or (om <= 11 * 60 + 30 and cm >= 13 * 60 + 30):
            tod.append("midday")
        if "SNACK" in m_roles or any(k in name_n for k in ("kem bo", "banh trang nuong", "che ", "tra sua", "yaourt", "sua chua")):
            tod.append("afternoon")
        if "DINNER" in m_roles or cm >= 19 * 60 + 30 or any(k in name_n for k in ("lau", "nuong", "bbq", "oc ", "hai san")):
            tod.append("evening")
        if not tod:
            tod = ["midday", "evening"]
    else:
        if is_sunrise_strict or om <= 5 * 60 + 30:
            tod.append("early_morning")
        if om <= 10 * 60 and cm >= 11 * 60 and ("MORNING" in best or not best or is_sunrise_strict):
            tod.append("morning")
        if om <= 13 * 60 and cm >= 14 * 60 + 30 and (str(raw.get("environment") or "").upper() == "INDOOR" or cat in ("CAFE", "COFFEE")):
            tod.append("midday")
        if om <= 14 * 60 + 30 and cm >= 16 * 60 and ("AFTERNOON" in best or not best):
            tod.append("afternoon")
        if is_sunset_strict or (cm >= 17 * 60 + 30 and any(k in f"{name_n} {tips_n}" for k in ("hoang hon", "sunset", "view doi", "ho tuyen lam", "ho xuan huong", "tui mo to", "doi thong"))):
            tod.append("late_afternoon")
        if cm >= 20 * 60 and ("EVENING" in best or "NIGHT" in ideal or cat in ("CAFE", "COFFEE")):
            tod.append("evening")
        if not tod:
            tod = ["morning", "afternoon"]

    # Preserve canonical order & uniqueness
    ordered_tod = [t for t in VALID_TIME_OF_DAY_TAGS if t in set(tod)]
    return ordered_tod or ["morning", "afternoon"], dependent, celestial


def _infer_duration_bounds(raw: dict[str, Any]) -> tuple[int, int]:
    cat = str(raw.get("category") or "SIGHTSEEING").upper()
    name_n = f" {_norm(str(raw.get('name') or ''))} "
    if _is_nightlife_bar_raw(raw):
        return 90, 120
    if cat == "STAY":
        return 20, 45
    if cat == "UTILITY":
        return 15, 30
    if cat == "EN_ROUTE_REST":
        return 25, 50
    if cat in ("CAFE", "COFFEE"):
        if any(k in name_n for k in ("san may", "hoang hon", "panorama", "view", "tui mo to", "binh minh", "cheo veooo", "me linh", "horizon", "trong rung", "thong oi")):
            return 50, 85
        return 40, 65
    if cat == "FOOD":
        if any(k in name_n for k in ("kem bo", "banh trang nuong", "sua dau nanh", "che ", "tra sua", "yaourt", "sua chua")):
            return 25, 45
        if any(k in name_n for k in ("lau", "nuong", "bbq", "buffet", "steak", "nha hang", "bistro", "com nieu", "hai san")):
            return 60, 95
        return 35, 60
    if any(k in name_n for k in ("quang truong", "photo spot", "doc ", "dap tran", "check-in", "cong troi", "tuong dai")):
        return 20, 45
    if any(k in name_n for k in ("mongo land", "cu lan", "thung lung tinh yeu", "cao nguyen hoa", "cap treo", "vinwonders", "ba na", "theme park", "langbiang")):
        return 110, 180
    if any(k in name_n for k in ("bao tang tra",)):
        return 45, 75
    if any(k in name_n for k in ("bao tang", "museum", "dinh ", "cung ", "crazy house", "hang nga", "lumiere", "trien lam", "gallery", "duong ham")):
        return 80, 130
    if any(k in name_n for k in ("workshop", "lop ve", "ceramic", "gom", "candle", "chocolate")):
        return 75, 120
    if any(k in name_n for k in ("thac ", "vuon hoa", "doi che", "vuon dau", "farm", "puppy farm", "cho dem", "doi da phu", "doi thien phuc duc")):
        return 70, 120
    if any(k in name_n for k in ("nha tho", "chua ", "thien vien", "ga da lat")):
        return 35, 65
    return 55, 95


def _infer_rain_metrics(raw: dict[str, Any], venue_type: str) -> tuple[bool, float]:
    cat = str(raw.get("category") or "SIGHTSEEING").upper()
    name_n = _norm(str(raw.get("name") or ""))
    energy = _infer_energy_level(raw, venue_type, _infer_elevation_level(raw, _infer_dalat_zone_id(raw, str(raw.get("destination_id") or "dalat"))))

    if venue_type == "indoor":
        if cat in ("SIGHTSEEING", "EXPERIENCE") and any(k in name_n for k in ("bao tang", "museum", "workshop", "lop ve", "ceramic", "gom", "candle", "lumiere", "dinh ", "cung ", "gallery")):
            score = 0.96
        elif cat in ("CAFE", "COFFEE", "FOOD", "STAY"):
            score = 0.92
        else:
            score = 0.88
    elif venue_type == "mixed":
        if cat in ("CAFE", "COFFEE", "FOOD"):
            score = 0.72
        elif any(k in name_n for k in ("nha tho", "chua ", "thien vien", "ga da lat")):
            score = 0.68
        elif any(k in name_n for k in ("crazy house", "lang hoa", "puppy farm", "cao nguyen hoa")):
            score = 0.45
        else:
            score = 0.55
    else:  # outdoor
        if energy == "high" or any(k in name_n for k in ("thac ", "leo nui", "trek", "langbiang", "doi ", "san may", "deo ", "cu lan", "mongo land")):
            score = 0.10
        elif any(k in name_n for k in ("cho dem", "vuon", "ho ", "farm", "bai ", "bien", "quang truong", "doc ")):
            score = 0.22
        else:
            score = 0.25

    score = round(_clamp(score, 0.0, 1.0), 2)
    return score >= 0.65, score


def _infer_solo_vibe_and_score(raw: dict[str, Any]) -> tuple[str, float]:
    cat = str(raw.get("category") or "SIGHTSEEING").upper()
    name_n = _norm(str(raw.get("name") or ""))
    tips_n = _norm(str(raw.get("solo_tips") or raw.get("tips") or ""))
    tags = {_norm(str(x)) for x in (raw.get("vibe_tags") or [])} | {_norm(str(x)) for x in (raw.get("interests") or [])}
    suitable = {str(x).upper() for x in (raw.get("suitable_groups") or [])}
    solo_friendly = bool(raw.get("solo_friendly", True))
    is_bar = _is_nightlife_bar_raw(raw)

    # 1. Romantic / couples-skewed spots (penalized for SOLO travelers)
    is_explicit_romantic = (
        any(k in f"{name_n} {tips_n}" for k in ("thung lung tinh yeu", "lang man", "cap doi", "nen lung linh", "candlelit", "couple dining", "tiec cuoi", "fine dining", "wine dine"))
        or ("romantic" in tags and ("SOLO" not in suitable or cat == "FOOD" or any(k in name_n for k in ("tinh yeu", "cheo veooo", "loi cua gio"))))
    )
    if is_explicit_romantic:
        # Differentiate purely couples/romantic dining (0.30–0.38) vs romantic scenic cafe/spot where solo still works (0.45–0.52)
        if cat == "FOOD" or "tinh yeu" in name_n or "tiec cuoi" in name_n or "SOLO" not in suitable:
            return "romantic", 0.35
        return "romantic", 0.48

    # 2. Large group platters / BBQ / hotpot without solo options
    if cat == "FOOD" and ("SOLO" not in suitable and suitable) or (
        cat == "FOOD" and any(k in name_n for k in ("tiem nuong", "bbq", "lau bo", "lau ga", "buffet", "ga nuong com lam")) and "1 nguoi" not in f"{name_n} {tips_n}"
    ):
        if "SOLO" not in suitable and suitable:
            return "group_oriented", 0.40
        return "group_oriented", 0.55

    # 3. Social spots (bars, hostels, night markets, acoustic live music, gaming cafes, group farms)
    if is_bar or any(k in f"{name_n} {tips_n}" for k in ("hostel", "dorm", "backpacker", "cho dem", "acoustic", "gaming", "mongo land", "puppy farm")):
        return "social", 0.78 if solo_friendly else 0.62

    # 4. Introvert-friendly (quiet cafes, tea shops, museums, galleries, workshops, temples, solo local street eateries)
    if (
        cat in ("CAFE", "COFFEE")
        or any(k in f"{name_n} {tips_n}" for k in ("yen tinh", "doc sach", "bao tang", "museum", "workshop", "gom", "lop ve", "thien vien", "chua ", "nha tho", "dinh ", "hien tra", "tea shop", "bakery", "book", "pho ", "banh can", "banh mi", "bun ", "banh uot", "chay"))
        or bool(tags & {"quiet", "indoor", "culture", "history", "art", "relax"})
    ):
        return "introvert_friendly", 0.92 if solo_friendly else 0.75

    return "neutral", 0.80 if solo_friendly else 0.55


def _infer_night_safety(raw: dict[str, Any], zone_id: str, elevation_level: int) -> tuple[int, float]:
    cat = str(raw.get("category") or "SIGHTSEEING").upper()
    name_n = _norm(f"{raw.get('name', '')} {raw.get('address', '')} {raw.get('solo_tips', '')} {' '.join(raw.get('warnings') or [])}")

    if elevation_level >= 5 or any(k in name_n for k in ("deo ta nung", "deo bao loc", "deo prenn", "langbiang", "doi thien phuc duc", "doi da phu", "cu lan", "suoi vang", "doi ankoret", "thac voi", "thac pongour", "thac datanla")):
        return 1, 0.18
    if zone_id in ("ta_nung", "cau_dat", "langbiang_north", "suoi_vang", "prenn_south"):
        return 2, 0.35
    if zone_id == "en_route_ql20":
        return 2 if cat not in ("UTILITY", "EN_ROUTE_REST") else 3, 0.40 if cat not in ("UTILITY", "EN_ROUTE_REST") else 0.60
    if zone_id == "tuyen_lam_lake":
        return 2 if elevation_level >= 3 or "duong ham" in name_n or "dap tran" in name_n else 3, 0.40 if elevation_level >= 3 else 0.55
    if zone_id == "suburb_hills":
        return 3 if elevation_level <= 3 else 2, 0.60 if elevation_level <= 3 else 0.38
    if zone_id in ("city_center", "hcmc_origin"):
        if any(k in name_n for k in ("hem doc", "hem toi", "vang ve")):
            return 4, 0.78
        return 5, 0.95
    return 4, 0.80


def _infer_best_time_tags(
    time_of_day_tags: list[str],
    celestial_window: str | None,
    is_bar: bool,
) -> list[str]:
    """Map detailed `time_of_day_tags` onto the Master Schema `best_time_tags` enum:
    `early_morning`, `morning`, `afternoon`, `sunset`, `night`.
    """
    out: list[str] = []
    tset = set(time_of_day_tags)
    if is_bar:
        return ["night"]
    if "early_morning" in tset or celestial_window in ("sunrise", "both"):
        out.append("early_morning")
    if "morning" in tset or "midday" in tset:
        out.append("morning")
    if "afternoon" in tset or "midday" in tset:
        out.append("afternoon")
    if "late_afternoon" in tset or celestial_window in ("sunset", "both"):
        out.append("sunset")
    if "evening" in tset or "late_night" in tset:
        out.append("night")
    ordered = [t for t in VALID_BEST_TIME_TAGS if t in set(out)]
    return ordered or ["morning", "afternoon"]


def _infer_venue_purpose(raw: dict[str, Any], is_bar: bool) -> str:
    """Classify `venue_purpose` ∈ (`attraction`, `food`, `cafe`, `rest`, `nightlife`, `night_market`)."""
    cat = str(raw.get("category") or "SIGHTSEEING").upper()
    name_n = _norm(str(raw.get("name") or ""))
    tips_n = _norm(str(raw.get("solo_tips") or raw.get("tips") or ""))
    hay = f"{name_n} {tips_n}"
    if is_bar:
        return "nightlife"
    if any(k in name_n for k in ("cho dem", "night market", "pho di bo")):
        return "night_market"
    if cat in ("STAY", "EN_ROUTE_REST", "UTILITY") or any(
        k in hay for k in ("spa", "massage", "onsen", "tam khoang", "suoi khoang", "xong hoi", "tram dung chan", "sivananda yoga", "tri lieu", "ngam chan")
    ):
        return "rest"
    if cat == "FOOD":
        return "food"
    if cat in ("CAFE", "COFFEE"):
        return "cafe"
    return "attraction"


def _infer_alcohol_served(raw: dict[str, Any], is_bar: bool, venue_purpose: str) -> bool:
    if is_bar or venue_purpose == "nightlife":
        return True
    name_n = f" {_norm(str(raw.get('name') or ''))} "
    tags = {_norm(str(x)) for x in (raw.get("vibe_tags") or [])} | {_norm(str(x)) for x in (raw.get("interests") or [])}
    if tags & {"alcohol", "beer", "wine", "cocktails", "cocktail", "pub", "bar", "speakeasy", "lounge"}:
        return True
    return bool(
        re.search(r"\b(pub|lounge|wine|cocktail|beer|bia|nhau|ruou|taproom|speakeasy|nightclub)\b", name_n)
    )


def _infer_energy_cost(
    raw: dict[str, Any],
    venue_purpose: str,
    energy_level: str,
    elevation_level: int,
) -> int:
    """Signed Stamina Bar delta (e.g. `-50` mountain trekking, `-30` night market/waterfall, `+15` cafe, `+30` dining)."""
    name_n = _norm(str(raw.get("name") or ""))
    if venue_purpose == "food":
        if any(k in name_n for k in ("kem bo", "banh trang nuong", "che ", "tra sua", "yaourt", "sua chua")):
            return 15
        return 30
    if venue_purpose == "rest":
        return 25
    if venue_purpose == "cafe":
        return 15
    if venue_purpose == "night_market":
        return -30
    if venue_purpose == "nightlife":
        return -15
    # attraction
    if energy_level == "high":
        if elevation_level >= 5 or any(k in name_n for k in ("leo nui", "trek", "langbiang", "pinhatt", "canyoning", "fansipan")):
            return -50
        return -35
    if energy_level == "medium":
        if elevation_level >= 4 or any(k in name_n for k in ("thac ", "vuon", "thung lung", "farm", "cu lan", "mongo land")):
            return -25
        return -20
    return -10


def _infer_vibe_tag(
    raw: dict[str, Any],
    venue_purpose: str,
    venue_type: str,
    zone_id: str,
) -> str:
    """Classify atmosphere `vibe_tag` ∈ (`acoustic_chill`, `loud_club`, `crowded`, `peaceful`, `nature`)."""
    name_n = _norm(str(raw.get("name") or ""))
    tips_n = _norm(str(raw.get("solo_tips") or raw.get("tips") or ""))
    tags = {_norm(str(x)) for x in (raw.get("vibe_tags") or [])} | {_norm(str(x)) for x in (raw.get("interests") or [])}
    hay = f"{name_n} {tips_n}"

    if venue_purpose == "nightlife":
        if any(k in hay for k in ("acoustic", "speakeasy", "classic", "hidden", "balcony", "memory lane", "chill", "jazz", "wine")):
            return "acoustic_chill"
        return "loud_club"
    if venue_purpose == "night_market" or any(
        k in hay
        for k in (
            "cho dem", "cho da lat", "quang truong", "thung lung tinh yeu", "mongo land",
            "puppy farm", "vuon hoa thanh pho", "gaming", "buffet", "tiec cuoi", "night market",
        )
    ):
        return "crowded"
    if any(k in hay for k in ("acoustic", "live music", "nhac song", "bistro", "roastery", "bakery", "workshop", "lop ve", "ceramic", "gom", "candle")):
        return "acoustic_chill"
    if any(
        k in hay
        for k in (
            "thien vien", "chua ", "nha tho", "bao tang", "museum", "gallery", "trien lam",
            "dinh ", "cung ", "spa", "massage", "onsen", "hien tra", "tea shop", "book", "yen tinh", "doc sach", "chay",
        )
    ) or "quiet" in tags:
        return "peaceful"
    if (
        zone_id in ("tuyen_lam_lake", "cau_dat", "ta_nung", "langbiang_north", "suoi_vang", "prenn_south")
        or any(k in hay for k in ("rung thong", "doi thong", "doi che", "thac ", "ho ", "suoi ", "vuon", "thung lung", "san may", "binh minh", "hoang hon", "doi ", "pine", "forest", "nature"))
        or (venue_type == "outdoor" and venue_purpose == "attraction")
    ):
        return "nature"
    if venue_purpose == "cafe":
        return "acoustic_chill"
    if venue_purpose == "rest":
        return "peaceful"
    return "peaceful" if venue_type == "indoor" else "nature"


def _infer_post_lunch_friendly(
    venue_purpose: str,
    venue_type: str,
    energy_cost: int,
    rain_tolerance_score: float,
    operating_hours: dict[str, str],
) -> bool:
    """True when suitable for the 13:00–15:00 biological dip (cool, sheltered/indoor, low physical exertion)."""
    if venue_purpose in ("nightlife", "night_market"):
        return False
    om = _parse_hm(operating_hours["open"], 7 * 60)
    cm = _parse_hm(operating_hours["close"], 21 * 60 + 30)
    if cm <= om:
        cm = 23 * 60 + 59
    if om > 14 * 60 or cm < 14 * 60 + 30:
        return False
    if venue_purpose in ("cafe", "rest"):
        return venue_type != "outdoor" or rain_tolerance_score >= 0.65
    if venue_purpose == "food":
        return venue_type != "outdoor"
    # attraction: cool indoor / sheltered low-exertion spots (museums, galleries, workshops, palaces)
    return venue_type == "indoor" and energy_cost >= -15


def _infer_solo_rating(solo_suitability_score: float, solo_vibe: str) -> int:
    """Concrete 1..5 solo friendliness rating derived from `solo_suitability_score` & `solo_vibe`."""
    if solo_vibe == "romantic" and solo_suitability_score <= 0.38:
        return 1
    if solo_suitability_score >= 0.88:
        return 5
    if solo_suitability_score >= 0.72:
        return 4
    if solo_suitability_score >= 0.55:
        return 3
    if solo_suitability_score >= 0.38:
        return 2
    return 1


def _infer_estimated_cost_vnd(raw: dict[str, Any]) -> int:
    if raw.get("estimated_cost_vnd") is not None:
        try:
            return max(0, int(raw["estimated_cost_vnd"]))
        except Exception:
            pass
    pmin = max(0, int(raw.get("price_min_vnd") or 0))
    pmax = max(pmin, int(raw.get("price_max_vnd") or pmin))
    return int(round((pmin + pmax) / 2.0))


def derive_location_metadata(
    raw: dict[str, Any],
    *,
    destination_id: str = "dalat",
    refine_existing: bool = False,
) -> dict[str, Any]:
    """Build or refine the complete strongly-typed scheduling metadata block for any location."""
    dest_id = str(raw.get("destination_id") or destination_id or "dalat").strip().lower()
    is_bar = _is_nightlife_bar_raw(raw)

    # 1. Geospatial & Routing
    raw_zone = str(raw.get("zone_id") or "").strip().lower()
    zone_id = _infer_dalat_zone_id(raw, dest_id) if (refine_existing or not raw_zone) else raw_zone
    raw_route = str(raw.get("route_tag") or "").strip().lower()
    route_tag = ZONE_ID_TO_ROUTE_TAG.get(zone_id, f"{zone_id}_route") if (refine_existing or not raw_route) else raw_route

    if not refine_existing and raw.get("elevation_level") is not None:
        try:
            elevation_level = int(_clamp(int(raw["elevation_level"]), 1, 5))
        except Exception:
            elevation_level = _infer_elevation_level(raw, zone_id)
    else:
        elevation_level = _infer_elevation_level(raw, zone_id)
    elevation_tier = ELEVATION_TIERS[elevation_level]
    if not refine_existing and raw.get("elevation_warning") is not None:
        elevation_warning = bool(raw["elevation_warning"])
    else:
        elevation_warning = elevation_level >= 4

    # 2. Weather & Venue Type (needed for energy & duration refinement)
    if not refine_existing and str(raw.get("indoor_outdoor") or "").strip().lower() in VALID_VENUE_TYPES and not raw.get("venue_type"):
        venue_type = str(raw["indoor_outdoor"]).strip().lower()
    else:
        venue_type = _refine_venue_type(raw, refine_existing=refine_existing)
    indoor_outdoor = venue_type

    if not refine_existing and raw.get("rain_tolerance_score") is not None:
        rain_tolerance_score = round(_clamp(float(raw["rain_tolerance_score"]), 0.0, 1.0), 2)
        rain_friendly = (
            bool(raw["rain_friendly"])
            if raw.get("rain_friendly") is not None
            else rain_tolerance_score >= 0.65
        )
    elif not refine_existing and raw.get("rain_friendly") is not None:
        rain_friendly = bool(raw["rain_friendly"])
        _, derived_rs = _infer_rain_metrics(raw, venue_type)
        rain_tolerance_score = max(0.75, derived_rs) if rain_friendly else min(0.40, derived_rs)
    else:
        rain_friendly, rain_tolerance_score = _infer_rain_metrics(raw, venue_type)

    # 3. Temporal, Operational & Activity Flags
    raw_with_oh = dict(raw)
    if raw.get("open_time") and raw.get("close_time") and not raw.get("operating_hours") and not raw.get("opening_hours"):
        raw_with_oh["operating_hours"] = {"open": str(raw["open_time"]), "close": str(raw["close_time"])}
    operating_hours = _refine_operating_hours(raw_with_oh, refine_existing=refine_existing)
    open_time = operating_hours["open"]
    close_time = operating_hours["close"]

    derived_tod, derived_celestial_dep, derived_celestial_win = _infer_celestial_and_time_tags(raw, operating_hours)
    if not refine_existing and isinstance(raw.get("time_of_day_tags"), list) and raw["time_of_day_tags"]:
        cleaned_tod = [str(t).strip().lower() for t in raw["time_of_day_tags"] if str(t).strip().lower() in VALID_TIME_OF_DAY_TAGS]
        time_of_day_tags = list(dict.fromkeys(cleaned_tod)) or derived_tod
    else:
        time_of_day_tags = derived_tod

    if not refine_existing and raw.get("sunset_sunrise_dependent") is not None:
        sunset_sunrise_dependent = bool(raw["sunset_sunrise_dependent"])
        raw_cw = str(raw.get("celestial_window") or "").strip().lower() or None
        if sunset_sunrise_dependent:
            if raw_cw in VALID_CELESTIAL_WINDOWS:
                celestial_window: str | None = raw_cw
            elif "early_morning" in time_of_day_tags and "late_afternoon" in time_of_day_tags:
                celestial_window = "both"
            elif "early_morning" in time_of_day_tags:
                celestial_window = "sunrise"
            elif "late_afternoon" in time_of_day_tags:
                celestial_window = "sunset"
            else:
                celestial_window = derived_celestial_win or "sunset"
        else:
            celestial_window = None
    else:
        sunset_sunrise_dependent = derived_celestial_dep
        celestial_window = derived_celestial_win

    if not refine_existing and isinstance(raw.get("best_time_tags"), list) and raw["best_time_tags"]:
        cleaned_bt = [str(t).strip().lower() for t in raw["best_time_tags"] if str(t).strip().lower() in VALID_BEST_TIME_TAGS]
        best_time_tags = list(dict.fromkeys(cleaned_bt)) or _infer_best_time_tags(time_of_day_tags, celestial_window, is_bar)
    else:
        best_time_tags = _infer_best_time_tags(time_of_day_tags, celestial_window, is_bar)

    raw_energy = str(raw.get("energy_level") or "").strip().lower()
    if not refine_existing and raw_energy in VALID_ENERGY_LEVELS:
        energy_level = raw_energy
    else:
        energy_level = _infer_energy_level(raw, venue_type, elevation_level)

    d_min, d_max = _infer_duration_bounds(raw)
    explicit_dmin = raw.get("min_duration_mins") if raw.get("min_duration_mins") is not None else raw.get("typical_duration_min")
    explicit_dmax = raw.get("max_duration_mins") if raw.get("max_duration_mins") is not None else raw.get("typical_duration_max")
    if not refine_existing and explicit_dmin is not None and explicit_dmax is not None:
        typical_duration_min = max(10, int(explicit_dmin))
        typical_duration_max = max(typical_duration_min, int(explicit_dmax))
    else:
        typical_duration_min, typical_duration_max = d_min, d_max
    min_duration_mins = typical_duration_min
    max_duration_mins = typical_duration_max

    # 4. Biological & Vibe Group
    raw_purpose = str(raw.get("venue_purpose") or "").strip().lower()
    if not refine_existing and raw_purpose in VALID_VENUE_PURPOSES:
        venue_purpose = raw_purpose
    else:
        venue_purpose = _infer_venue_purpose(raw, is_bar)

    if not refine_existing and raw.get("energy_cost") is not None:
        energy_cost = int(_clamp(int(raw["energy_cost"]), -60, 40))
    else:
        energy_cost = _infer_energy_cost(raw, venue_purpose, energy_level, elevation_level)

    raw_vtag = str(raw.get("vibe_tag") or "").strip().lower()
    if not refine_existing and raw_vtag in VALID_VIBE_TAGS:
        vibe_tag = raw_vtag
    else:
        vibe_tag = _infer_vibe_tag(raw, venue_purpose, venue_type, zone_id)

    if not refine_existing and raw.get("is_post_lunch_friendly") is not None:
        is_post_lunch_friendly = bool(raw["is_post_lunch_friendly"])
    else:
        is_post_lunch_friendly = _infer_post_lunch_friendly(
            venue_purpose, venue_type, energy_cost, rain_tolerance_score, operating_hours
        )

    if not refine_existing and raw.get("alcohol_served") is not None:
        alcohol_served = bool(raw["alcohol_served"])
    else:
        alcohol_served = _infer_alcohol_served(raw, is_bar, venue_purpose)

    # 5. Solo Traveler Persona & Budget Group
    derived_vibe, derived_solo_score = _infer_solo_vibe_and_score(raw)
    raw_vibe = str(raw.get("solo_vibe") or "").strip().lower()
    if not refine_existing and raw_vibe in VALID_SOLO_VIBES:
        solo_vibe = raw_vibe
    else:
        solo_vibe = derived_vibe

    if not refine_existing and raw.get("solo_suitability_score") is not None:
        solo_suitability_score = round(_clamp(float(raw["solo_suitability_score"]), 0.0, 1.0), 2)
    else:
        if solo_vibe == "romantic" and derived_vibe != "romantic":
            solo_suitability_score = 0.35
        elif solo_vibe == "introvert_friendly" and derived_vibe != "introvert_friendly":
            solo_suitability_score = 0.92
        elif solo_vibe == "group_oriented" and derived_vibe != "group_oriented":
            solo_suitability_score = 0.42
        else:
            solo_suitability_score = round(_clamp(derived_solo_score, 0.0, 1.0), 2)

    if not refine_existing and raw.get("solo_rating") is not None:
        solo_rating = int(_clamp(int(raw["solo_rating"]), 1, 5))
    else:
        solo_rating = _infer_solo_rating(solo_suitability_score, solo_vibe)

    derived_night_lvl, derived_night_score = _infer_night_safety(raw, zone_id, elevation_level)
    if not refine_existing and raw.get("safety_level_night") is not None:
        safety_level_night = int(_clamp(int(raw["safety_level_night"]), 1, 5))
        if raw.get("safety_score_night") is not None:
            safety_score_night = round(_clamp(float(raw["safety_score_night"]), 0.0, 1.0), 2)
        else:
            safety_score_night = round({1: 0.18, 2: 0.38, 3: 0.58, 4: 0.80, 5: 0.95}[safety_level_night], 2)
    else:
        safety_level_night = derived_night_lvl
        safety_score_night = round(_clamp(derived_night_score, 0.0, 1.0), 2)

    if not refine_existing and raw.get("is_night_safe") is not None:
        is_night_safe = bool(raw["is_night_safe"])
        if raw.get("safety_level_night") is None:
            safety_level_night = max(3, safety_level_night) if is_night_safe else min(2, safety_level_night)
            safety_score_night = round({1: 0.18, 2: 0.38, 3: 0.58, 4: 0.80, 5: 0.95}[safety_level_night], 2)
    else:
        is_night_safe = safety_level_night >= 3

    estimated_cost_vnd = _infer_estimated_cost_vnd(raw)

    return {
        # 1.1 Geospatial & Routing
        "zone_id": zone_id,
        "route_tag": route_tag,
        "elevation_level": elevation_level,
        "elevation_tier": elevation_tier,
        "elevation_warning": elevation_warning,
        # 1.2 Temporal Constraints
        "open_time": open_time,
        "close_time": close_time,
        "min_duration_mins": min_duration_mins,
        "max_duration_mins": max_duration_mins,
        "best_time_tags": best_time_tags,
        "time_of_day_tags": time_of_day_tags,
        "sunset_sunrise_dependent": sunset_sunrise_dependent,
        "celestial_window": celestial_window,
        "typical_duration_min": typical_duration_min,
        "typical_duration_max": typical_duration_max,
        "operating_hours": operating_hours,
        # 1.3 Biological & Vibe
        "venue_purpose": venue_purpose,
        "energy_level": energy_level,
        "energy_cost": energy_cost,
        "vibe_tag": vibe_tag,
        "is_post_lunch_friendly": is_post_lunch_friendly,
        "alcohol_served": alcohol_served,
        # 1.4 Weather Context
        "indoor_outdoor": indoor_outdoor,
        "venue_type": venue_type,
        "rain_friendly": rain_friendly,
        "rain_tolerance_score": rain_tolerance_score,
        # 1.5 Persona & Budget (Solo Traveler)
        "solo_rating": solo_rating,
        "solo_vibe": solo_vibe,
        "solo_suitability_score": solo_suitability_score,
        "is_night_safe": is_night_safe,
        "safety_level_night": safety_level_night,
        "safety_score_night": safety_score_night,
        "estimated_cost_vnd": estimated_cost_vnd,
    }


def validate_location_metadata(record: dict[str, Any]) -> list[str]:
    """Validate that a place record strictly conforms to all 5 Master Schema groups & typed constraints."""
    errors: list[str] = []
    pid = str(record.get("place_id") or "<unknown>")

    if not isinstance(record.get("zone_id"), str) or not record["zone_id"].strip():
        errors.append(f"{pid}: missing/invalid zone_id")
    if not isinstance(record.get("route_tag"), str) or not record["route_tag"].strip():
        errors.append(f"{pid}: missing/invalid route_tag")
    try:
        lat = float(record["lat"])
        lng = float(record["lng"])
        if not (-90.0 <= lat <= 90.0 and -180.0 <= lng <= 180.0):
            errors.append(f"{pid}: lat/lng out of bounds")
    except Exception:
        errors.append(f"{pid}: missing/invalid lat/lng")

    elev = record.get("elevation_level")
    if not isinstance(elev, int) or isinstance(elev, bool) or not (1 <= elev <= 5):
        errors.append(f"{pid}: elevation_level must be int 1..5, got {elev!r}")
    if record.get("elevation_tier") not in ELEVATION_TIERS.values():
        errors.append(f"{pid}: invalid elevation_tier {record.get('elevation_tier')!r}")
    if not isinstance(record.get("elevation_warning"), bool):
        errors.append(f"{pid}: elevation_warning must be bool")

    if not isinstance(record.get("open_time"), str) or not record.get("open_time"):
        errors.append(f"{pid}: missing/invalid open_time")
    if not isinstance(record.get("close_time"), str) or not record.get("close_time"):
        errors.append(f"{pid}: missing/invalid close_time")
    mmin = record.get("min_duration_mins")
    mmax = record.get("max_duration_mins")
    if not isinstance(mmin, int) or isinstance(mmin, bool) or not isinstance(mmax, int) or isinstance(mmax, bool) or mmin < 10 or mmax < mmin:
        errors.append(f"{pid}: invalid min_duration_mins/max_duration_mins ({mmin!r}, {mmax!r})")
    bt = record.get("best_time_tags")
    if not isinstance(bt, list) or not bt or any(t not in VALID_BEST_TIME_TAGS for t in bt):
        errors.append(f"{pid}: invalid best_time_tags {bt!r}")

    tod = record.get("time_of_day_tags")
    if not isinstance(tod, list) or not tod or any(t not in VALID_TIME_OF_DAY_TAGS for t in tod):
        errors.append(f"{pid}: invalid time_of_day_tags {tod!r}")
    if not isinstance(record.get("sunset_sunrise_dependent"), bool):
        errors.append(f"{pid}: sunset_sunrise_dependent must be bool")
    cw = record.get("celestial_window")
    if cw is not None and cw not in VALID_CELESTIAL_WINDOWS:
        errors.append(f"{pid}: invalid celestial_window {cw!r}")
    if record.get("sunset_sunrise_dependent") and cw is None:
        errors.append(f"{pid}: sunset_sunrise_dependent=True requires celestial_window")

    if record.get("venue_purpose") not in VALID_VENUE_PURPOSES:
        errors.append(f"{pid}: invalid venue_purpose {record.get('venue_purpose')!r}")
    if record.get("energy_level") not in VALID_ENERGY_LEVELS:
        errors.append(f"{pid}: invalid energy_level {record.get('energy_level')!r}")
    ec = record.get("energy_cost")
    if not isinstance(ec, int) or isinstance(ec, bool) or not (-60 <= ec <= 40):
        errors.append(f"{pid}: energy_cost must be int -60..40, got {ec!r}")
    if record.get("vibe_tag") not in VALID_VIBE_TAGS:
        errors.append(f"{pid}: invalid vibe_tag {record.get('vibe_tag')!r}")
    if not isinstance(record.get("is_post_lunch_friendly"), bool):
        errors.append(f"{pid}: is_post_lunch_friendly must be bool")
    if not isinstance(record.get("alcohol_served"), bool):
        errors.append(f"{pid}: alcohol_served must be bool")

    dmin = record.get("typical_duration_min")
    dmax = record.get("typical_duration_max")
    if not isinstance(dmin, int) or not isinstance(dmax, int) or dmin < 10 or dmax < dmin:
        errors.append(f"{pid}: invalid typical_duration_min/max ({dmin!r}, {dmax!r})")
    oh = record.get("operating_hours")
    if not isinstance(oh, dict) or not oh.get("open") or not oh.get("close"):
        errors.append(f"{pid}: invalid operating_hours {oh!r}")

    if record.get("indoor_outdoor") not in VALID_VENUE_TYPES:
        errors.append(f"{pid}: invalid indoor_outdoor {record.get('indoor_outdoor')!r}")
    if record.get("venue_type") not in VALID_VENUE_TYPES:
        errors.append(f"{pid}: invalid venue_type {record.get('venue_type')!r}")
    if not isinstance(record.get("rain_friendly"), bool):
        errors.append(f"{pid}: rain_friendly must be bool")
    rs = record.get("rain_tolerance_score")
    if not isinstance(rs, (int, float)) or isinstance(rs, bool) or not (0.0 <= float(rs) <= 1.0):
        errors.append(f"{pid}: rain_tolerance_score must be float 0..1, got {rs!r}")

    sr = record.get("solo_rating")
    if not isinstance(sr, int) or isinstance(sr, bool) or not (1 <= sr <= 5):
        errors.append(f"{pid}: solo_rating must be int 1..5, got {sr!r}")
    if record.get("solo_vibe") not in VALID_SOLO_VIBES:
        errors.append(f"{pid}: invalid solo_vibe {record.get('solo_vibe')!r}")
    ss = record.get("solo_suitability_score")
    if not isinstance(ss, (int, float)) or isinstance(ss, bool) or not (0.0 <= float(ss) <= 1.0):
        errors.append(f"{pid}: solo_suitability_score must be float 0..1, got {ss!r}")
    if not isinstance(record.get("is_night_safe"), bool):
        errors.append(f"{pid}: is_night_safe must be bool")
    sn = record.get("safety_level_night")
    if not isinstance(sn, int) or isinstance(sn, bool) or not (1 <= sn <= 5):
        errors.append(f"{pid}: safety_level_night must be int 1..5, got {sn!r}")
    sns = record.get("safety_score_night")
    if not isinstance(sns, (int, float)) or isinstance(sns, bool) or not (0.0 <= float(sns) <= 1.0):
        errors.append(f"{pid}: safety_score_night must be float 0..1, got {sns!r}")
    est = record.get("estimated_cost_vnd")
    if not isinstance(est, int) or isinstance(est, bool) or est < 0:
        errors.append(f"{pid}: estimated_cost_vnd must be int >= 0, got {est!r}")

    return errors
