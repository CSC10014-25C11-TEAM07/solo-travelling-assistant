"""Hybrid AI Travel Curator & Smart ADAPT Proposer powered by `gpt-6.2-sol` (with Gemini fallback).

This module provides the semantic intelligence layer while `planner_engine.py` enforces all
deterministic mathematical, geographic, routing (OSRM), opening-hour, and budget invariants:

1. Semantic interest normalization (bridging Mobile `INTEREST_OPTIONS` & Catalog tags).
2. Travel-group affinity scoring (`SOLO`, `COUPLE`, `FRIENDS`, `FAMILY`).
3. Meal-role & ideal-time-slot inference (honoring AI-enriched metadata when present, and
   protecting against noisy `00:00-23:59` opening-hour entries).
4. Balanced multi-zone candidate shortlisting (~48-60 POIs across all spatial clusters).
5. `curate_itinerary_with_ai`: asks `gpt-6.2-sol` (OpenAI Responses API with cached
   `developer` planning rules & strict JSON Schema) to select and order grounded `place_id`s
   into cohesive, themed, weather- & group-aware days with personalized Vietnamese reasons.
6. `propose_replan_with_ai`: asks `gpt-6.2-sol` to propose 2-3 validated ADAPT schedule
   adjustment options for `FREEFORM_AI`, `WEATHER_RAIN`, `SWAP_PLACE`, `RUNNING_LATE`, and
   `LIGHTEN_DAY` while strictly keeping `VISITED` items immutable.
"""

from __future__ import annotations

import json
import math
import re
import time
from typing import Any

import llm_client
import travel_store as tstore

# ==================== INTEREST ALIASES & SEMANTIC METADATA ====================

INTEREST_ALIASES: dict[str, tuple[str, ...]] = {
    "cafe": ("cafe", "coffee", "tea", "chill"),
    "coffee": ("coffee", "cafe", "tea"),
    "checkin": ("checkin", "photo", "view", "instagram", "scenic"),
    "photo": ("photo", "checkin", "view", "scenic"),
    "relax": ("relax", "chill", "nature", "wellness", "spa", "garden"),
    "chill": ("chill", "relax", "coffee", "cafe"),
    "cloud_hunting": ("cloud_hunting", "sunrise", "dawn", "cloud", "nature"),
    "sunrise": ("sunrise", "cloud_hunting", "dawn", "nature"),
    "nature": ("nature", "forest", "lake", "waterfall", "garden", "sunrise"),
    "food": ("food", "local_food", "culinary", "specialty", "street_food"),
    "culture": ("culture", "history", "architecture", "temple", "museum"),
    "nightlife": ("nightlife", "night_market", "evening", "bar", "street_food"),
    "adventure": ("adventure", "grass_slide", "hiking", "trekking", "nature"),
}


def expand_interests(interests: list[str] | set[str] | None) -> set[str]:
    """Expand Mobile & Catalog interest keys through bidirectional aliases."""
    out: set[str] = set()
    for raw in interests or []:
        key = str(raw or "").strip().lower()
        if not key:
            continue
        out.add(key)
        for alias in INTEREST_ALIASES.get(key, ()):
            out.add(alias)
    return out


def _place_tokens(place: dict[str, Any]) -> set[str]:
    toks = {str(x).strip().lower() for x in (place.get("interests") or []) if x}
    toks.update(str(x).strip().lower() for x in (place.get("vibe_tags") or []) if x)
    return toks


def celestial_pin_window(place: dict[str, Any]) -> str | None:
    """Return `'sunrise'`, `'sunset'`, `'both'`, or `None` when `sunset_sunrise_dependent` is True."""
    if not place.get("sunset_sunrise_dependent"):
        return None
    cw = str(place.get("celestial_window") or "").strip().lower()
    if cw in ("sunrise", "sunset", "both"):
        return cw
    tod = {str(t).strip().lower() for t in (place.get("time_of_day_tags") or [])}
    if "early_morning" in tod and "late_afternoon" in tod:
        return "both"
    if "early_morning" in tod:
        return "sunrise"
    if "late_afternoon" in tod:
        return "sunset"
    return "sunset"


def rain_tolerance(place: dict[str, Any]) -> float:
    """Continuous rain-tolerance weight `0.0..1.0` (`1.0` = fully rainproof indoor, `0.0` = exposed trek)."""
    raw = place.get("rain_tolerance_score")
    if raw is not None:
        try:
            return max(0.0, min(1.0, float(raw)))
        except Exception:
            pass
    if place.get("rain_friendly") is True:
        return 0.85
    if place.get("rain_friendly") is False:
        return 0.20
    vt = str(place.get("venue_type") or place.get("environment") or "mixed").strip().lower()
    if vt == "indoor":
        return 0.92
    if vt == "mixed":
        return 0.65
    return 0.20


def is_rain_friendly(place: dict[str, Any]) -> bool:
    if place.get("rain_friendly") is not None:
        return bool(place["rain_friendly"])
    return rain_tolerance(place) >= 0.65


def elevation_level(place: dict[str, Any]) -> int:
    """Concrete 1..5 steepness/elevation scale (`1` = flat walkable/cyclable, `5` = steep mountain pass)."""
    raw = place.get("elevation_level")
    if raw is not None:
        try:
            return max(1, min(5, int(raw)))
        except Exception:
            pass
    road = str(place.get("road_difficulty") or "EASY").upper()
    if road == "STEEP_PASS":
        return 5
    if road == "MODERATE":
        return 3
    return 2


def night_safety_level(place: dict[str, Any]) -> int:
    """Concrete 1..5 solo night-safety scale (`1` = dark mountain pass, `5` = bright busy city center)."""
    raw = place.get("safety_level_night")
    if raw is not None:
        try:
            return max(1, min(5, int(raw)))
        except Exception:
            pass
    road = str(place.get("road_difficulty") or "EASY").upper()
    if road == "STEEP_PASS":
        return 1
    area = str(place.get("area") or "").upper()
    if area in ("DALAT_CENTER", "CENTER"):
        return 5
    if area in ("DALAT_TANUNG", "DALAT_CAUDAT", "DALAT_NORTH", "DALAT_SOUTH"):
        return 2
    return 3


def night_safety_score(place: dict[str, Any]) -> float:
    raw = place.get("safety_score_night")
    if raw is not None:
        try:
            return max(0.0, min(1.0, float(raw)))
        except Exception:
            pass
    return {1: 0.18, 2: 0.38, 3: 0.58, 4: 0.80, 5: 0.95}.get(night_safety_level(place), 0.70)


def is_sunrise_spot(place: dict[str, Any]) -> bool:
    if is_nightlife_bar(place):
        return False
    if place.get("sunset_sunrise_dependent"):
        cw = celestial_pin_window(place)
        if cw in ("sunrise", "both"):
            return True
    tod = {str(t).strip().lower() for t in (place.get("time_of_day_tags") or [])}
    if "early_morning" in tod and str(place.get("category") or "").upper() not in ("FOOD", "STAY", "UTILITY"):
        return True
    slots = {str(x).upper() for x in (place.get("ideal_time_slots") or [])}
    if "SUNRISE" in slots:
        return True
    toks = _place_tokens(place)
    if toks & {"sunrise", "cloud_hunting"}:
        return True
    name_low = (place.get("name") or "").lower()
    return any(
        k in name_low
        for k in (
            "săn mây", "đồi chè cầu đất", "cầu đất", "đồi đa phú",
            "thiên phúc đức", "bình minh", "đỉnh pinhatt",
        )
    )


_NIGHTLIFE_BAR_RE = re.compile(
    r"\b(cocktail|speakeasy|nightclub|beer\s*club|wine\s*bar|sky\s*bar|rooftop\s*bar|"
    r"roof\s*bar|cocktail\s*bar|pub|lounge|mixology|taproom|club|bar|nobar|mactail)\b"
)
_NON_BAR_CAFE_RE = re.compile(
    r"\b(coffee\s*bar|espresso\s*bar|tea\s*bar|juice\s*bar|salad\s*bar|snack\s*bar|sushi\s*bar|milk\s*bar|matcha\s*bar)\b"
)


def is_nightlife_bar(place: dict[str, Any]) -> bool:
    """True for late-evening nightlife bar venues (cocktail bars, speakeasies, pubs, lounges, clubs)
    that must be scheduled strictly in late evening (22:00–00:00) and capped at max 1 per night.
    """
    if str(place.get("category") or "").upper() in ("STAY", "UTILITY", "EN_ROUTE_REST"):
        return False
    name_n = _norm_notes(str(place.get("name") or ""))
    if _NON_BAR_CAFE_RE.search(name_n):
        return False
    if _NIGHTLIFE_BAR_RE.search(name_n):
        return True
    toks = _place_tokens(place)
    if toks & {"cocktail", "bar", "pub", "speakeasy", "lounge", "nightclub", "wine_bar", "rooftop_bar"}:
        return True
    return False


def is_sunset_spot(place: dict[str, Any]) -> bool:
    if is_nightlife_bar(place):
        return False
    if place.get("sunset_sunrise_dependent"):
        cw = celestial_pin_window(place)
        if cw in ("sunset", "both"):
            return True
    slots = {str(x).upper() for x in (place.get("ideal_time_slots") or [])}
    if "SUNSET" in slots:
        return True
    toks = _place_tokens(place)
    if toks & {"sunset", "golden_hour"}:
        return True
    name_low = (place.get("name") or "").lower()
    if any(
        k in name_low
        for k in (
            "hoàng hôn", "sunset", "túi mơ to", "bình minh ơi", "cầu hôn",
            "cầu tình yêu", "sông hàn", "hồ tây", "đầm lập an", "bến ninh kiều",
            "sunset sanato", "mũi điện", "eo gió", "ghềnh bàng", "đồi vọng cảnh",
        )
    ):
        return True
    best = {str(x).upper() for x in (place.get("best_time_of_day") or [])}
    return bool(
        place.get("category") == "CAFE"
        and "AFTERNOON" in best
        and any(k in name_low for k in ("view đồi", "đồi thông", "thung lũng", "rừng thông"))
    )


def is_night_spot(place: dict[str, Any]) -> bool:
    if is_nightlife_bar(place):
        return True
    slots = {str(x).upper() for x in (place.get("ideal_time_slots") or [])}
    if "NIGHT" in slots or "EVENING" in slots:
        if place.get("category") not in ("FOOD", "STAY"):
            return True
    toks = _place_tokens(place)
    if toks & {"nightlife", "night_market", "bar", "pub", "cocktail", "acoustic"}:
        return True
    name_low = (place.get("name") or "").lower()
    if any(
        k in name_low
        for k in (
            "chợ đêm", "night market", "phố đi bộ", "đèn lồng", "cầu rồng",
            "bùi viện", "tạ hiện", "nhạc sống", "acoustic", "pub", "bar ",
            "cocktail", "beer", "lounge", "rooftop",
        )
    ):
        return True
    om, _, is_24h = _open_close_hm(place)
    if not is_24h and om >= 16 * 60 + 30 and place.get("category") not in ("FOOD", "STAY"):
        return True
    best = {str(x).upper() for x in (place.get("best_time_of_day") or [])}
    return bool(best == {"EVENING"} and place.get("category") not in ("FOOD", "STAY"))


def is_heat_sensitive_outdoor(place: dict[str, Any]) -> bool:
    """True for sun-exposed outdoor sights/beaches/hills/waterfalls that should avoid 11:30-14:30 peak heat."""
    env = str(place.get("environment") or "MIXED").upper()
    if env == "INDOOR":
        return False
    if place.get("category") in ("STAY", "FOOD"):
        return False
    if env == "OUTDOOR":
        return True
    name_low = (place.get("name") or "").lower()
    toks = _place_tokens(place)
    if toks & {"nature", "hiking", "trekking", "beach", "waterfall", "garden", "adventure", "sunrise"}:
        return True
    return any(
        k in name_low
        for k in (
            "thác", "đồi", "vườn", "bãi biển", "bãi ", "biển", "công viên",
            "trek", "leo núi", "langbiang", "đỉnh", "thung lũng", "làng hoa",
            "cầu vàng", "suối", "rừng", "đảo", "bán đảo", "hồ tuyền lâm",
            "hồ xuân hương", "quảng trường", "bà nà", "ngũ hành sơn",
        )
    )


def classify_exertion_level(place: dict[str, Any]) -> str:
    """Classify physical exertion required (`LOW`, `MODERATE`, `HIGH`) honoring DB `energy_level` first."""
    explicit = str(place.get("energy_level") or "").strip().lower()
    if explicit == "low":
        return "LOW"
    if explicit == "medium":
        return "MODERATE"
    if explicit == "high":
        return "HIGH"

    cat = str(place.get("category") or "SIGHTSEEING").upper()
    env = str(place.get("environment") or "MIXED").upper()
    road = str(place.get("road_difficulty") or "EASY").upper()
    name_low = (place.get("name") or "").lower()
    tips_low = (place.get("tips") or "").lower()
    hay = f"{name_low} {tips_low}"
    toks = _place_tokens(place)

    if cat in ("FOOD", "CAFE", "STAY"):
        return "LOW"
    if any(k in hay for k in ("spa", "massage", "onsen", "tắm khoáng", "suối khoáng", "xông hơi", "tiệm trà", "trà đạo", "thiền")):
        return "LOW"
    if road == "STEEP_PASS" or (toks & {"trekking", "hiking", "adventure", "canyoning", "climbing"}) or any(
        k in hay
        for k in (
            "trek", "leo núi", "langbiang", "pinhatt", "canyoning", "zipline",
            "trượt thác", "chèo sup", "kayak", "vượt thác", "đèo ", "thác datanla",
            "thác pongour", "thác voi", "ngũ hành sơn", "fansipan", "hàm rồng",
            "walking tour", "đi bộ khám phá", "chinh phục", "đỉnh ", "bà nà",
            "vinwonders", "theme park", "khu du lịch mạo hiểm", "địa đạo", "hang động",
        )
    ):
        return "HIGH"
    if env == "INDOOR" or any(
        k in name_low
        for k in ("bảo tàng", "museum", "nhà thờ", "chùa", "dinh ", "gallery", "triển lãm", "viewpoint", "góc ngắm", "quảng trường")
    ):
        return "LOW"
    return "MODERATE"


def classify_activity_archetype(place: dict[str, Any]) -> str:
    """Classify a venue into a fine-grained experiential archetype to prevent monotonous clustering.

    Returns one of:
    `NIGHTLIFE_BAR`, `DINING`, `SNACK_DESSERT`, `WELLNESS_RELAX`, `CAFE_RELAX`,
    `MARKET_NIGHT`, `CULTURE_HERITAGE`, `NATURE_ACTIVE`, `NATURE_SCENIC`, `URBAN_LEISURE`.
    """
    if is_nightlife_bar(place):
        return "NIGHTLIFE_BAR"
    cat = str(place.get("category") or "SIGHTSEEING").upper()
    name_low = (place.get("name") or "").lower()
    tips_low = (place.get("tips") or "").lower()
    hay = f"{name_low} {tips_low}"
    toks = _place_tokens(place)

    if cat == "FOOD":
        return "SNACK_DESSERT" if is_dessert_or_snack(place) else "DINING"
    if any(k in hay for k in ("spa", "massage", "onsen", "tắm khoáng", "suối khoáng", "xông hơi", "wellness", "yoga")):
        return "WELLNESS_RELAX"
    if cat == "CAFE" or any(k in name_low for k in ("cà phê", "coffee", "cafe", "tiệm trà", "bakery", "roastery")):
        return "CAFE_RELAX"
    if is_night_spot(place) or any(k in name_low for k in ("chợ đêm", "phố đi bộ", "night market", "chợ ", "trung tâm thương mại")):
        return "MARKET_NIGHT"
    if (toks & {"culture", "history", "architecture", "art", "museum", "workshop"}) or any(
        k in name_low
        for k in (
            "bảo tàng", "museum", "nhà thờ", "chùa", "thiền viện", "dinh ", "biệt thự",
            "ga ", "nhà ga", "làng cổ", "phố cổ", "di tích", "cung điện", "triển lãm",
            "gallery", "workshop", "làng nghề", "tháp ", "đền ", "miếu ", "crazy house",
        )
    ):
        return "CULTURE_HERITAGE"
    exertion = classify_exertion_level(place)
    if exertion == "HIGH" or (toks & {"trekking", "hiking", "adventure", "waterfall", "canyoning", "climbing"}) or any(
        k in name_low for k in ("thác", "leo núi", "trek", "langbiang", "đỉnh ", "mạo hiểm", "cáp treo", "walking tour")
    ):
        return "NATURE_ACTIVE"
    if (toks & {"nature", "garden", "lake", "beach", "view", "sunset", "sunrise", "cloud_hunting", "photo"}) or any(
        k in name_low
        for k in ("hồ ", "vườn", "đồi", "thung lũng", "rừng", "biển", "bãi ", "suối", "cầu ", "viewpoint", "hoàng hôn", "bình minh", "săn mây", "làng hoa", "công viên")
    ):
        return "NATURE_SCENIC"
    return "URBAN_LEISURE"


def is_relaxing_recovery_stop(place: dict[str, Any]) -> bool:
    """True when a venue serves as a restorative / low-energy recovery stop for biological pacing."""
    arch = classify_activity_archetype(place)
    if arch in ("CAFE_RELAX", "WELLNESS_RELAX", "DINING", "SNACK_DESSERT"):
        return True
    if classify_exertion_level(place) == "LOW" and arch in ("CULTURE_HERITAGE", "NATURE_SCENIC"):
        return True
    return False


def recommended_visit_slot(
    place: dict[str, Any],
    *,
    temp_max_c: float = 26.0,
    rain_prob_pct: int = 20,
) -> str:
    """Determine the optimal time-of-day slot role for a place given opening hours, venue nature & climate."""
    cat = str(place.get("category") or "SIGHTSEEING").upper()
    om, cm, is_24h = _open_close_hm(place)

    if is_nightlife_bar(place):
        return "LATE_NIGHT"
    if is_night_spot(place):
        return "EVENING"
    if is_sunrise_spot(place):
        return "SUNRISE"

    if cat == "FOOD":
        if is_dessert_or_snack(place):
            return "SNACK"
        if not is_24h and om >= 16 * 60:
            return "DINNER"
        if not is_24h and cm <= 12 * 60:
            return "BREAKFAST"
        roles = infer_meal_roles(place)
        if roles == ["DINNER"]:
            return "DINNER"
        if roles == ["BREAKFAST"]:
            return "BREAKFAST"
        if "LUNCH" in roles:
            return "LUNCH"
        if "DINNER" in roles:
            return "DINNER"
        if "BREAKFAST" in roles:
            return "BREAKFAST"
        return "AFTERNOON_SIGHT"

    if not is_24h and om >= 16 * 60 + 30:
        return "EVENING"
    if not is_24h and cm <= 12 * 60 + 30:
        return "MORNING_SIGHT"

    if is_sunset_spot(place):
        return "SUNSET"

    env = str(place.get("environment") or "MIXED").upper()
    best = {str(x).upper() for x in (place.get("best_time_of_day") or [])}
    hot_or_rainy = temp_max_c >= 29.0 or rain_prob_pct >= 55

    if env == "INDOOR" and hot_or_rainy and cat in ("SIGHTSEEING", "EXPERIENCE"):
        return "MIDDAY_INDOOR"
    if cat == "CAFE":
        return "MIDDAY_INDOOR" if (env == "INDOOR" and temp_max_c >= 30.0) else "CAFE"
    if is_heat_sensitive_outdoor(place) and temp_max_c >= 29.0:
        return "MORNING_SIGHT"
    if best == {"AFTERNOON"}:
        return "AFTERNOON_SIGHT"
    if best == {"EVENING"}:
        return "EVENING"
    return "MORNING_SIGHT"


def is_dessert_or_snack(place: dict[str, Any]) -> bool:
    roles = {str(x).upper() for x in (place.get("meal_roles") or [])}
    if roles:
        return roles == {"SNACK"} or ("SNACK" in roles and not (roles & {"BREAKFAST", "LUNCH", "DINNER"}))
    name_low = (place.get("name") or "").lower()
    if any(
        k in name_low
        for k in (
            "kem bơ", "bánh tráng nướng", "sữa đậu nành", "chè ", "chè hé",
            "trà sữa", "kem ", "yaourt", "sữa chua", "bánh ngọt", "tiệm bánh",
            "bánh su", "bánh tiêu", "tàu hũ", "sinh tố",
        )
    ):
        return True
    best = set(place.get("best_time_of_day") or [])
    return place.get("category") == "FOOD" and "MORNING" not in best and "AFTERNOON" in best and "EVENING" not in best


def is_main_meal_food(place: dict[str, Any]) -> bool:
    """True for savory main-meal dining venues (breakfast, lunch, or dinner) excluding snack/dessert spots."""
    return str(place.get("category") or "").upper() == "FOOD" and not is_dessert_or_snack(place)


def classify_cuisine_family(place: dict[str, Any]) -> str:
    """Classify a `FOOD` venue into a broad cuisine family so a single day never repeats heavy styles
    (e.g., claypot rice for both lunch and dinner, or noodle soup twice in a row).

    Returns one of:
    `SNACK`, `RICE`, `HOTPOT_BBQ`, `NOODLES`, `BREAKFAST_LOCAL`, `SEAFOOD`, `VEGETARIAN`, `WESTERN_FUSION`, `OTHER`.
    """
    if is_dessert_or_snack(place):
        return "SNACK"
    toks = _place_tokens(place)
    name_low = (place.get("name") or "").lower()
    hay = f" {name_low} "

    if (toks & {"vegetarian", "vegan"}) or any(k in hay for k in (" chay", "quán chay", "nhà hàng chay", "bếp chay")):
        return "VEGETARIAN"
    if (toks & {"hotpot", "bbq", "grill"}) or any(
        k in hay for k in ("lẩu", "nướng", "bbq", "tầm nướng", "gà nướng", "cơm lam", "bò tơ", "dê ")
    ):
        return "HOTPOT_BBQ"
    if (toks & {"seafood", "oysters", "sturgeon", "fish", "fish_soup"}) or any(
        k in hay for k in ("hải sản", "ốc ", "cá hồi", "cá tầm", "tôm ", "cua ")
    ):
        return "SEAFOOD"
    if (toks & {"claypot_rice", "com_nieu", "broken_rice", "rice_meals", "chicken_rice", "rice"}) or any(
        k in hay for k in ("cơm niêu", "cơm tấm", "cơm gà", "cơm gia đình", "cơm nhà", "quán cơm", "cơm ")
    ):
        return "RICE"
    if (toks & {"banh_can", "banh_mi", "banh_uot"}) or any(
        k in hay for k in ("bánh căn", "bánh mì", "xíu mại", "bánh ướt", "bánh cuốn", "bánh bèo", "bò né", "xôi ", "cháo ", "nem nướng")
    ):
        return "BREAKFAST_LOCAL"
    if (toks & {"noodles", "pho", "bun_cha"}) or any(
        k in hay for k in ("phở", "bún ", "hủ tiếu", "mì quảng", "bánh canh", "miến ", "ramen")
    ) or ("mì " in hay and "bánh mì" not in hay):
        return "NOODLES"
    if (toks & {"japanese", "sushi", "thai", "indian", "german", "dimsum"}) or any(
        k in hay for k in ("pizza", "pasta", "steak", "burger", "bistro", "sushi", "dimsum", "taco", "italian", "french")
    ):
        return "WESTERN_FUSION"
    return "OTHER"


def _open_close_hm(place: dict[str, Any]) -> tuple[int, int, bool]:
    hours = place.get("opening_hours") or {}
    open_s = str(hours.get("open") or "07:00")
    close_s = str(hours.get("close") or "21:30")
    is_24h = open_s == "00:00" and close_s in ("23:59", "24:00")
    if is_24h:
        return 0, 23 * 60 + 59, True
    try:
        oh, om = map(int, open_s.split(":")[:2])
        ch, cm = map(int, close_s.split(":")[:2])
        o_min = oh * 60 + om
        c_min = ch * 60 + cm
        if c_min <= o_min:
            c_min = min(23 * 60 + 59, c_min + 24 * 60)
        return o_min, c_min, False
    except Exception:
        return 7 * 60, 21 * 60 + 30, False


def infer_meal_roles(place: dict[str, Any]) -> list[str]:
    """Infer realistic meal roles (`BREAKFAST`, `LUNCH`, `DINNER`, `SNACK`, `COFFEE`)."""
    cat = place.get("category", "SIGHTSEEING")
    name_low = (place.get("name") or "").lower()
    om, cm, is_24h = _open_close_hm(place)

    morning_dominant_dishes = (
        "bánh mì xíu mại", "bánh mì chảo", "xíu mại", "xôi ", "bánh cuốn", "cháo lòng",
    )
    is_morning_only_dish = cat == "FOOD" and (
        any(k in name_low for k in morning_dominant_dishes)
        or ("bánh căn" in name_low and not is_24h and om <= 10 * 60)
    )

    explicit = [str(x).upper() for x in (place.get("meal_roles") or []) if x]
    if explicit:
        if is_morning_only_dish and "DINNER" in explicit and any(r in explicit for r in ("BREAKFAST", "LUNCH")):
            cleaned = [r for r in explicit if r != "DINNER"]
            if cleaned:
                return cleaned
        return explicit

    if cat == "CAFE":
        return ["COFFEE"]
    if cat != "FOOD":
        return []

    best = {str(x).upper() for x in (place.get("best_time_of_day") or [])}

    if is_dessert_or_snack(place):
        return ["SNACK"]

    roles: list[str] = []
    breakfast_cues = ("bánh căn", "bánh mì", "xíu mại", "phở", "bún bò", "hủ tiếu", "mì quảng", "bánh ướt", "cháo", "xôi", "bánh cuốn")
    lunch_cues = ("cơm niêu", "cơm gà", "cơm tấm", "cơm ", "bún ", "phở", "mì quảng", "bánh ướt", "nem nướng", "lẩu gà", "bánh canh", "chay")
    dinner_cues = ("lẩu", "nướng", "ốc", "hải sản", "bbq", "cơm niêu", "gà nướng", "cơm lam", "bánh ướt", "bún", "phở", "nem nướng", "nhà hàng", "quán ăn", "steak", "pizza", "bistro")

    if any(k in name_low for k in breakfast_cues) or (not is_24h and om <= 8 * 60 + 30 and "MORNING" in best and not any(k in name_low for k in ("lẩu", "nướng", "bbq", "ốc"))):
        if om <= 9 * 60:
            roles.append("BREAKFAST")

    if (not is_24h and om <= 11 * 60 + 30 and cm >= 13 * 60 + 30 and best != {"EVENING"}) or (
        is_24h and (any(k in name_low for k in lunch_cues) or "LUNCH" in best or "AFTERNOON" in best)
    ):
        if not (om >= 15 * 60):
            roles.append("LUNCH")

    if not is_morning_only_dish and (
        (not is_24h and cm >= 20 * 60 and (any(k in name_low for k in dinner_cues) or om >= 15 * 60 or "EVENING" in best))
        or (is_24h and (any(k in name_low for k in dinner_cues) or "EVENING" in best))
    ):
        roles.append("DINNER")

    if not roles:
        if cm >= 20 * 60 and not is_24h:
            roles.append("DINNER")
        if om <= 11 * 60 + 30 and cm >= 13 * 60 + 30:
            roles.append("LUNCH")
    if not roles:
        roles.append("LUNCH")
    return roles


def infer_ideal_slots(place: dict[str, Any]) -> list[str]:
    """Infer ideal time-of-day windows (`SUNRISE`, `MORNING`, `LUNCH`, `AFTERNOON`, `SUNSET`, `DINNER`, `NIGHT`)."""
    explicit = [str(x).upper() for x in (place.get("ideal_time_slots") or []) if x]
    if explicit:
        return explicit

    cat = place.get("category", "SIGHTSEEING")
    if cat == "FOOD":
        roles = infer_meal_roles(place)
        mapping = {"BREAKFAST": "MORNING", "LUNCH": "LUNCH", "DINNER": "DINNER", "SNACK": "AFTERNOON"}
        return list(dict.fromkeys(mapping.get(r, "LUNCH") for r in roles))

    slots: list[str] = []
    if is_sunrise_spot(place):
        slots.append("SUNRISE")
    best = {str(x).upper() for x in (place.get("best_time_of_day") or [])}
    name_low = (place.get("name") or "").lower()
    if "MORNING" in best:
        slots.append("MORNING")
    if "AFTERNOON" in best:
        slots.append("AFTERNOON")
    if any(k in name_low for k in ("hoàng hôn", "sunset", "view đồi", "đồi thông", "thung lũng", "túi mơ to", "bình minh ơi")) or (
        cat == "CAFE" and "AFTERNOON" in best
    ):
        slots.append("SUNSET")
    if is_night_spot(place) or "EVENING" in best:
        slots.append("NIGHT")
    return list(dict.fromkeys(slots or ["MORNING", "AFTERNOON"]))


def group_affinity_score(place: dict[str, Any], travel_group: str) -> float:
    """Return a nuanced suitability bonus/penalty for `SOLO`, `COUPLE`, `FRIENDS`, or `FAMILY`."""
    grp = (travel_group or "SOLO").upper()
    suitable = {str(x).upper() for x in (place.get("suitable_groups") or [])}
    if suitable:
        return 0.65 if grp in suitable else -0.45

    toks = _place_tokens(place)
    name_low = (place.get("name") or "").lower()
    road = str(place.get("road_difficulty") or "EASY").upper()
    cat = place.get("category", "")
    score = 0.0

    if grp == "FAMILY":
        if road == "STEEP_PASS":
            score -= 0.9
        elif road == "EASY":
            score += 0.25
        if any(k in name_low for k in ("bar ", "pub", "cocktail", "beer", "lounge")):
            score -= 1.2
        if any(k in name_low for k in ("vườn", "hồ", "công viên", "bảo tàng", "chùa", "cơm niêu", "nhà hàng", "sở thú", "zoo", "làng hoa")):
            score += 0.55
        if toks & {"culture", "nature"}:
            score += 0.2
    elif grp == "COUPLE":
        if cat == "CAFE" or toks & {"chill", "photo", "sunrise", "view"}:
            score += 0.45
        if any(k in name_low for k in ("hoàng hôn", "view", "vườn", "bistro", "wine", "túi mơ to", "hồ tuyền lâm", "đồi thông", "rừng")):
            score += 0.4
    elif grp == "FRIENDS":
        if any(k in name_low for k in ("lẩu", "nướng", "bbq", "chợ đêm", "trượt", "cắm trại", "camp", "ốc")):
            score += 0.55
        if toks & {"nightlife", "grass_slide", "photo", "adventure"}:
            score += 0.4
    else:  # SOLO
        if any(k in name_low for k in ("bánh căn", "bánh mì", "bún", "phở", "bánh ướt", "cà phê", "tiệm cà phê", "bảo tàng", "nhà thờ", "chùa")):
            score += 0.35
        if any(k in name_low for k in ("lẩu bò", "lẩu gà", "buffet")) and "1 người" not in name_low:
            # Large hotpot/BBQ platters are slightly less convenient solo, though still fine if top-rated
            score -= 0.15
        if toks & {"coffee", "chill", "culture", "nature"}:
            score += 0.25

    # Database solo_vibe, solo_rating (1..5) & continuous solo_suitability_score weighting
    solo_vibe = str(place.get("solo_vibe") or "").strip().lower()
    raw_solo_score = place.get("solo_suitability_score")
    raw_solo_rating = place.get("solo_rating")
    if grp == "SOLO":
        if solo_vibe == "romantic":
            score -= 1.45
        elif solo_vibe == "group_oriented":
            score -= 0.65
        elif solo_vibe == "introvert_friendly":
            score += 0.55
        if raw_solo_score is not None:
            try:
                score += (float(raw_solo_score) - 0.65) * 1.4
            except Exception:
                pass
        elif raw_solo_rating is not None:
            try:
                score += (int(raw_solo_rating) - 3) * 0.45
            except Exception:
                pass
        if raw_solo_rating is not None and int(raw_solo_rating) <= 2:
            score -= 0.45
    elif grp == "COUPLE" and solo_vibe == "romantic":
        score += 0.70
    elif grp in ("FRIENDS", "FAMILY") and solo_vibe == "group_oriented":
        score += 0.45

    return score


# ==================== END-USER PROFILE FEASIBILITY & PERSONALIZATION ====================


def _norm_notes(text: str) -> str:
    import unicodedata

    s = (text or "").lower().replace("đ", "d")
    s = unicodedata.normalize("NFD", s)
    return "".join(ch for ch in s if unicodedata.category(ch) != "Mn")


def analyze_traveler_profile_context(
    *,
    profile: dict[str, Any] | None,
    rider_profile: dict[str, Any] | None = None,
    travel_group: str = "SOLO",
    party: dict[str, int] | None = None,
    pace: str = "BALANCED",
    transport_mode: str = "LOCAL_ONLY",
    trip_interests: set[str] | list[str] | None = None,
) -> dict[str, Any]:
    """Analyze the end-user profile, party composition, transport safety & dietary notes into
    concrete scheduling constraints so every day is personalized, well-paced & physically feasible.
    """
    prof = profile or {}
    rider = rider_profile or {}
    grp = (travel_group or prof.get("default_group") or "SOLO").upper()
    pace_key = (pace or prof.get("preferred_pace") or "BALANCED").upper()
    mode = (transport_mode or prof.get("default_transport") or "LOCAL_ONLY").upper()
    children = int((party or {}).get("children") or 0)
    adults = max(1, int((party or {}).get("adults") or 1))

    raw_notes = " ".join(
        filter(None, [str(prof.get("dietary_notes") or ""), str(rider.get("dietary_or_notes") or "")])
    ).strip()
    notes_n = _norm_notes(raw_notes)

    # 1. Fitness / physical exertion capacity
    fitness = str(prof.get("fitness_level") or "MODERATE").upper()
    if fitness not in ("LIGHT", "MODERATE", "ACTIVE"):
        fitness = "MODERATE"
    light_mobility_cues = (
        "nguoi lon tuoi", "cao tuoi", "ong ba", "tre nho", "em be", "it di bo",
        "khong di bo nhieu", "dau chan", "dau goi", "xe lan", "mang thai",
        "bau", "suc khoe yeu", "met", "nhe nhang", "elderly", "wheelchair", "light walking",
    )
    if children > 0 or any(c in notes_n for c in light_mobility_cues):
        fitness = "LIGHT"

    # 2. Biological daily rhythm (wake-up & wrap-up clock)
    rhythm = str(prof.get("daily_rhythm") or "BALANCED").upper()
    if rhythm not in ("EARLY_BIRD", "BALANCED", "LATE_RISER"):
        rhythm = "BALANCED"
    if any(c in notes_n for c in ("day muon", "ngu nuong", "late riser", "khong day som")):
        rhythm = "LATE_RISER"
    elif any(c in notes_n for c in ("day som", "early bird", "san may som")):
        rhythm = "EARLY_BIRD"

    # 3. Rider / mountain-pass / night-riding safety constraints
    experience = str(rider.get("experience_level") or "INTERMEDIATE").upper()
    pass_comfort = str(rider.get("mountain_pass_comfort") or "MEDIUM").upper()
    avoid_night_riding = bool(rider.get("avoid_night_riding", mode == "MOTORBIKE" and experience == "BEGINNER"))
    if any(c in notes_n for c in ("khong di khuya", "ve som", "ngu som", "no late night")):
        avoid_night_riding = True

    allow_steep_pass = (
        fitness != "LIGHT"
        and grp != "FAMILY"
        and children == 0
        and not (
            mode == "MOTORBIKE"
            and (experience == "BEGINNER" or pass_comfort == "LOW")
            and fitness != "ACTIVE"
        )
        and not any(c in notes_n for c in ("so do cao", "khong di deo", "tranh deo"))
    )
    avoid_high_exertion = (
        fitness == "LIGHT"
        or (grp == "FAMILY" and children > 0)
        or any(c in notes_n for c in ("khong leo nui", "khong trek", "tranh leo doc"))
    )

    # 4. Daily start/end window & pacing budgets
    if rhythm == "EARLY_BIRD":
        full_start_m = 7 * 60 + 30
        full_end_m = 20 * 60 + 45
    elif rhythm == "LATE_RISER":
        full_start_m = 9 * 60 + 30
        full_end_m = 22 * 60 + 15
    else:
        full_start_m = (8 * 60) if pace_key == "PACKED" else (8 * 60 + 30)
        full_end_m = 21 * 60 + 30

    if fitness == "LIGHT" or children > 0:
        full_start_m = max(full_start_m, 8 * 60 + 30)
        full_end_m = min(full_end_m, 20 * 60 + 45)
    if any(c in notes_n for c in ("khong di khuya", "ve som", "ngu som")):
        full_end_m = min(full_end_m, 20 * 60 + 30)

    allow_sunrise = (
        rhythm != "LATE_RISER"
        and fitness != "LIGHT"
        and children == 0
    )
    allow_late_night = (
        children == 0
        and not any(c in notes_n for c in ("khong di khuya", "ve som", "ngu som"))
    )

    stop_caps = {
        "LIGHT": {"RELAXED": 4, "BALANCED": 5, "PACKED": 6},
        "MODERATE": {"RELAXED": 5, "BALANCED": 6, "PACKED": 7},
        "ACTIVE": {"RELAXED": 5, "BALANCED": 6, "PACKED": 8},
    }
    max_stops_full_day = stop_caps[fitness].get(pace_key, 6)
    if children > 0:
        max_stops_full_day = min(max_stops_full_day, 5 if pace_key != "PACKED" else 6)

    min_rest_buffer_min = (
        15 if (fitness == "LIGHT" or children > 0 or pace_key == "RELAXED")
        else (5 if (fitness == "ACTIVE" and pace_key == "PACKED") else 10)
    )
    duration_scale = (
        1.12 if (fitness == "LIGHT" or pace_key == "RELAXED")
        else (0.95 if (fitness == "ACTIVE" and pace_key == "PACKED") else 1.0)
    )
    max_daily_transit_min = 95 if (fitness == "LIGHT" or children > 0) else (165 if fitness == "ACTIVE" else 135)
    max_evening_radius_km = 3.5 if (mode == "MOTORBIKE" and avoid_night_riding) else 15.0

    # 5. Dietary & atmosphere preferences parsed from user notes
    dietary_flags = {
        "vegetarian": any(k in notes_n for k in ("an chay", "chay", "vegetarian", "vegan", "thuan chay")),
        "no_seafood": any(k in notes_n for k in ("khong hai san", "di ung hai san", "khong an hai san", "no seafood")),
        "no_alcohol": any(k in notes_n for k in ("khong ruou", "khong bia", "khong bar", "no alcohol")),
        "quiet_preference": any(k in notes_n for k in ("yen tinh", "it dong", "tranh on", "quiet", "calm")),
        "avoid_spicy": any(k in notes_n for k in ("khong cay", "khong an cay", "no spicy")),
    }

    profile_styles = expand_interests(prof.get("travel_styles") or [])
    trip_exp = expand_interests(trip_interests or [])
    preferred_stay_style = str(prof.get("preferred_stay_style") or "HOTEL").upper()

    summary_parts = [
        f"thể lực {'nhẹ nhàng' if fitness == 'LIGHT' else ('năng động' if fitness == 'ACTIVE' else 'vừa phải')}",
        f"giờ giấc {'dậy sớm' if rhythm == 'EARLY_BIRD' else ('khởi hành muộn' if rhythm == 'LATE_RISER' else 'cân bằng')}",
    ]
    if children > 0:
        summary_parts.append(f"có {children} trẻ em")
    if dietary_flags["vegetarian"]:
        summary_parts.append("ưu tiên món chay")
    if dietary_flags["no_seafood"]:
        summary_parts.append("tránh hải sản")
    if dietary_flags["no_alcohol"]:
        summary_parts.append("tránh bar/rượu bia")
    if not allow_steep_pass:
        summary_parts.append("tránh đường đèo dốc")

    return {
        "fitness_level": fitness,
        "daily_rhythm": rhythm,
        "preferred_pace": pace_key,
        "preferred_stay_style": preferred_stay_style,
        "budget_tier": str(prof.get("budget_tier") or "MODERATE").upper(),
        "travel_group": grp,
        "adults": adults,
        "children": children,
        "full_day_start_m": full_start_m,
        "full_day_end_m": full_end_m,
        "allow_sunrise": allow_sunrise,
        "allow_late_night": allow_late_night,
        "allow_steep_pass": allow_steep_pass,
        "avoid_high_exertion": avoid_high_exertion,
        "avoid_night_riding": avoid_night_riding,
        "max_stops_full_day": max_stops_full_day,
        "min_rest_buffer_min": min_rest_buffer_min,
        "duration_scale": duration_scale,
        "max_daily_transit_min": max_daily_transit_min,
        "max_evening_radius_km": max_evening_radius_km,
        "dietary_flags": dietary_flags,
        "raw_notes": raw_notes[:300],
        "profile_interests": profile_styles,
        "combined_interests": trip_exp | profile_styles,
        "summary_vi": ", ".join(summary_parts),
    }


def profile_place_affinity(
    place: dict[str, Any],
    profile_ctx: dict[str, Any] | None,
    stay_coords: tuple[float, float] | None = None,
) -> float:
    """Compute physical feasibility, dietary compliance, and personal preference score for a place."""
    if not profile_ctx:
        return 0.0

    score = 0.0
    name_n = _norm_notes(str(place.get("name") or ""))
    tips_n = _norm_notes(str(place.get("tips") or ""))
    hay = f"{name_n} {tips_n}"
    cat = str(place.get("category") or "SIGHTSEEING").upper()
    road = str(place.get("road_difficulty") or "EASY").upper()
    exertion = classify_exertion_level(place)
    toks = _place_tokens(place)

    # Physical feasibility, elevation steepness & road safety
    elev = elevation_level(place)
    raw_notes_n = _norm_notes(str(profile_ctx.get("raw_notes") or ""))
    wants_walk_or_cycle = any(
        k in raw_notes_n for k in ("di bo", "walking", "xe dap", "cycling", "dap xe", "walk")
    )
    if not profile_ctx.get("allow_steep_pass", True) and (road == "STEEP_PASS" or elev >= 5):
        score -= 2.4
    if (wants_walk_or_cycle or profile_ctx.get("fitness_level") == "LIGHT") and elev >= 4:
        score -= 2.2 if elev == 5 else 1.4
    elif wants_walk_or_cycle and elev <= 2:
        score += 0.45
    if profile_ctx.get("avoid_high_exertion", False):
        if exertion == "HIGH":
            score -= 2.6
        elif exertion == "LOW":
            score += 0.45
    elif profile_ctx.get("fitness_level") == "ACTIVE" and exertion == "HIGH":
        score += 0.45

    if stay_coords and profile_ctx.get("fitness_level") == "LIGHT":
        dist = tstore.haversine_km(stay_coords[0], stay_coords[1], float(place["lat"]), float(place["lng"]))
        if dist <= 4.0:
            score += 0.35
        elif dist > 12.0:
            score -= min(1.5, (dist - 12.0) * 0.1)

    # Dietary & atmosphere restrictions
    diet = profile_ctx.get("dietary_flags") or {}
    if diet.get("vegetarian") and cat == "FOOD":
        if any(k in hay for k in ("chay", "buffet rau", "rau ", "vegetarian", "vegan", "nam ")):
            score += 2.2
        elif any(k in hay for k in ("lau bo", "lau ga", "ga nuong", "nuong", "bbq", "hai san", "oc ", "thit", "bun bo", "steak", "bo to", "de ")):
            score -= 2.8
    elif not diet.get("vegetarian") and cat == "FOOD" and classify_cuisine_family(place) == "VEGETARIAN":
        # Keep non-vegetarian travelers' food pool dominated by diverse local specialties rather than 5.0★ veg cafes
        score -= 0.65
    if diet.get("no_seafood") and cat == "FOOD":
        if any(k in hay for k in ("hai san", "oc ", "tom ", "cua ", "ghe ", "muc ", "ca hoi", "ca tam", "seafood")):
            score -= 2.8
    if diet.get("no_alcohol"):
        if any(k in hay for k in ("pub", "bar ", "cocktail", "beer", "bia ", "wine", "lounge", "nhau")):
            score -= 2.6
    if diet.get("quiet_preference"):
        if toks & {"chill", "relax", "garden", "nature", "culture"} or any(k in hay for k in ("yen tinh", "vuon", "chua", "ho ")):
            score += 0.5
        if any(k in hay for k in ("bar ", "club", "pub", "cho dem")):
            score -= 0.8

    # Secondary affinity from saved profile travel_styles
    prof_interests = profile_ctx.get("profile_interests") or set()
    if prof_interests:
        score += min(0.75, len(prof_interests & toks) * 0.25)

    return score


# ==================== CHARACTERISTIC-AWARE DURATION ALLOCATION ====================

_GENERIC_CATALOG_DURATIONS: dict[str, set[int]] = {
    "SIGHTSEEING": {60, 75, 90},
    "EXPERIENCE": {60, 75, 90},
    "ACTIVITY": {60, 75, 90},
    "CAFE": {60},
    "FOOD": {50, 60},
}


def classify_duration_profile(place: dict[str, Any]) -> dict[str, Any]:
    """Infer realistic visit duration bounds `(min_min, default_min, max_min, kind, label_vi)`
    from the specific nature and scale of a venue rather than flat category defaults.
    """
    cat = str(place.get("category") or "SIGHTSEEING").upper()
    subcat = str(place.get("subcategory") or "").upper()
    name_n = f" {_norm_notes(str(place.get('name') or ''))} "
    tips_n = _norm_notes(str(place.get("tips") or ""))
    highlights_n = _norm_notes(" ".join(str(x) for x in (place.get("highlights") or [])))
    hay = f"{name_n} {tips_n} {highlights_n}"
    toks = _place_tokens(place)
    raw_dur = int(place.get("visit_duration_minutes") or 0)
    explicit_min = place.get("typical_duration_min")
    explicit_max = place.get("typical_duration_max")
    if explicit_min is not None and explicit_max is not None and not is_nightlife_bar(place):
        try:
            emin = max(15, int(explicit_min))
            emax = max(emin, int(explicit_max))
            if raw_dur and emin <= raw_dur <= emax and raw_dur not in _GENERIC_CATALOG_DURATIONS.get(cat, set()):
                edef = raw_dur
            else:
                edef = int(round(((emin + emax) / 2.0) / 5.0) * 5)
            return {
                "kind": "DB_TYPED_DURATION",
                "min_min": emin,
                "default_min": max(emin, min(emax, edef)),
                "max_min": emax,
                "label_vi": "Thời lượng chuẩn theo cơ sở dữ liệu",
            }
        except Exception:
            pass

    if cat == "UTILITY" or subcat in ("EV_CHARGING", "FUEL", "REPAIR", "MEDICAL"):
        if subcat == "EV_CHARGING" or "ev_charging" in toks or "tram sac" in name_n:
            return {"kind": "EV_CHARGING", "min_min": 25, "default_min": 35, "max_min": 45, "label_vi": "Sạc xe điện"}
        return {"kind": "UTILITY_STOP", "min_min": 15, "default_min": 20, "max_min": 35, "label_vi": "Điểm tiện ích"}

    if cat == "EN_ROUTE_REST":
        return {"kind": "EN_ROUTE_REST", "min_min": 20, "default_min": 25, "max_min": 40, "label_vi": "Trạm dừng chân"}

    if cat == "STAY":
        return {"kind": "STAY_MILESTONE", "min_min": 20, "default_min": 30, "max_min": 45, "label_vi": "Nhận / trả phòng"}

    if is_nightlife_bar(place):
        return {
            "kind": "NIGHTLIFE_BAR",
            "min_min": 90,
            "default_min": 115,
            "max_min": 120,
            "label_vi": "Cocktail bar / Nightlife",
        }

    if cat in ("CAFE", "COFFEE"):
        if any(k in name_n for k in ("tra sua", "take away", "mang di", "tra chanh")):
            return {"kind": "CAFE_QUICK", "min_min": 30, "default_min": 40, "max_min": 55, "label_vi": "Giải khát nhanh"}
        if any(
            k in hay
            for k in (
                "view", "san may", "hoang hon", "rung thong", "thung lung",
                "doi thong", "vuon hoa", "tui mo to", "binh minh oi", "cheo veooo", "roastery",
            )
        ):
            return {"kind": "CAFE_SCENIC", "min_min": 50, "default_min": 65, "max_min": 85, "label_vi": "Cà phê ngắm cảnh"}
        return {"kind": "CAFE_STANDARD", "min_min": 45, "default_min": 55, "max_min": 75, "label_vi": "Quán cà phê"}

    if cat == "FOOD":
        if any(
            k in name_n
            for k in (
                " kem ", " che ", "sua dau nanh", "banh trang nuong", "an vat",
                "bakery", "tiem banh", "yaourt", "sua chua", "tra sua",
            )
        ):
            return {"kind": "FOOD_SNACK", "min_min": 25, "default_min": 35, "max_min": 50, "label_vi": "Ăn vặt / tráng miệng"}
        if any(
            k in name_n
            for k in (
                " lau ", "nuong", "bbq", "buffet", "nha hang", "restaurant",
                "bistro", "steak", "hai san", "com nieu", "fine dining", "ga nuong", "tiec",
            )
        ):
            return {"kind": "FOOD_SITDOWN", "min_min": 60, "default_min": 75, "max_min": 95, "label_vi": "Bữa ăn chính / lẩu nướng"}
        if any(
            k in name_n
            for k in (
                " pho ", " bun ", "banh can", "banh uot", "banh mi", "mi quang",
                "hu tieu", " xoi ", "chao ", "com tam", "com ga", "com chay", "cao lau",
            )
        ):
            return {"kind": "FOOD_CASUAL", "min_min": 35, "default_min": 45, "max_min": 60, "label_vi": "Quán ăn địa phương"}
        return {"kind": "FOOD_STANDARD", "min_min": 45, "default_min": 55, "max_min": 75, "label_vi": "Ẩm thực"}

    # SIGHTSEEING / EXPERIENCE / ACTIVITY — match specific venue scale & nature first!
    # 1. Major theme parks, sprawling eco-villages, zoos, mountain summits & large adventure complexes (2h–3.5h)
    if any(
        k in name_n
        for k in (
            "thung lung tinh yeu", "lang cu lan", "langbiang", "lang biang",
            "ba na", "vinwonders", "vinpearl", "sun world", "asia park",
            "vuon thu", "zoodoo", " zoo ", "safari", "puppy farm",
            "cong vien nuoc", "water park", "theme park", "amusement",
            "to hop vui choi", "leo nui", "trekking", "chinh phuc dinh",
            "suoi tien", "dam sen", "hon thom",
        )
    ):
        return {
            "kind": "MAJOR_COMPLEX_PARK",
            "min_min": 120,
            "default_min": 150,
            "max_min": 210,
            "label_vi": "Khu du lịch / tổ hợp lớn",
        }

    # 2. Cable car / adventure waterfall coaster complexes (1.5h–2.5h)
    if any(k in name_n for k in ("cap treo", "cable car", "mang truot", "alpine coaster", "khu du lich")):
        return {
            "kind": "ADVENTURE_COMPLEX",
            "min_min": 90,
            "default_min": 115,
            "max_min": 150,
            "label_vi": "Khu du lịch / trải nghiệm tổng hợp",
        }

    # 3. Museums, historical palaces, art galleries, heritage complexes (1h20–2h15)
    if any(
        k in name_n
        for k in (
            "bao tang", "museum", "trien lam", "exhibition", "gallery", "art space",
            "dinh bao dai", "dinh i", "dinh ii", "dinh iii", "dinh 1", "dinh 2", "dinh 3",
            "dinh tinh truong", "biet dien", "hoang thanh", "kinh thanh", "di tich",
            "crazy house", "biet thu hang nga", "nha tu", "di san", "pho co",
            "ancient town", "van mieu", "bao dai", "lang khong", "lang tu duc", "lang minh mang",
        )
    ):
        return {
            "kind": "MUSEUM_HERITAGE",
            "min_min": 80,
            "default_min": 105,
            "max_min": 135,
            "label_vi": "Bảo tàng / dinh thự / di tích",
        }

    # 4. Night markets & evening walking streets (1h05–2h)
    if any(k in name_n for k in ("cho dem", "cho am phu", "pho di bo", "night market", "walking street")):
        return {
            "kind": "NIGHT_MARKET",
            "min_min": 65,
            "default_min": 90,
            "max_min": 120,
            "label_vi": "Chợ đêm / phố đi bộ",
        }

    # 5. Quick photo stops, scenic squares, iconic statues/gates, viewpoints, bridges, mural alleys (20–45 min)
    if any(
        k in name_n
        for k in (
            "quang truong", " square ", "cong troi", "cay thong co don",
            "photo stop", "quick photo", "chup anh", "check-in", "check in",
            "song ao", "viewpoint", "diem ngam", "dai quan sat", "tuong dai",
            "monument", "statue", "thap dong ho", "clock tower", "con doc",
            "doc nha bo", "doc suong", " hem ", "bich hoa", "cau tinh yeu",
            "cau xoay", "cau rong", "cau vang", "vong xoay", "cot moc",
            " gate ", " tower ", "lookout", "scenic point", "landmark",
        )
    ) or (0 < raw_dur <= 35):
        return {
            "kind": "QUICK_PHOTO_STOP",
            "min_min": 20,
            "default_min": 30,
            "max_min": 45,
            "label_vi": "Điểm check-in / chụp ảnh nhanh",
        }

    # 6. Churches, cathedrals, pagodas, monasteries, historic railway stations (35–70 min)
    if any(
        k in name_n
        for k in (
            "nha tho", "chinh toa", "domaine", "chua ", "thien vien", "tu vien",
            "pagoda", "temple", "cathedral", "church", "ga da lat", "nha ga",
            "nha hat", "cao dang su pham", "den tho", "mieu ",
        )
    ):
        return {
            "kind": "TEMPLE_CHURCH_ARCH",
            "min_min": 35,
            "default_min": 50,
            "max_min": 70,
            "label_vi": "Nhà thờ / chùa / kiến trúc",
        }

    # 7. Waterfalls, botanical gardens, tea hills, lakes/beaches, workshops & active outdoor nature (1h15–2h10)
    if any(
        k in name_n
        for k in (
            "thac ", "waterfall", "vuon hoa", "vuon ", "botanical", "doi che",
            "tea hill", "farm", "nong trai", "kayak", " sup ", "cheo thuyen",
            "truot co", "truot phao", "workshop", "lam gom", "lam nen", "candle",
            "bai bien", "beach", " dao ", "island", "suoi ", "ho tuyen lam",
            "rung thong", "thung lung", "duong ham dieu khac", "san may",
            "binh minh", "cong vien", "lang hoa", "doi co hong",
        )
    ):
        return {
            "kind": "NATURE_ACTIVITY",
            "min_min": 75,
            "default_min": 95,
            "max_min": 130,
            "label_vi": "Thiên nhiên / vườn / trải nghiệm",
        }

    return {
        "kind": "STANDARD_SIGHT",
        "min_min": 45,
        "default_min": 65,
        "max_min": 90,
        "label_vi": "Điểm tham quan",
    }


def estimate_visit_duration_minutes(
    place: dict[str, Any],
    *,
    duration_scale: float = 1.0,
    suggested_duration_min: int | None = None,
) -> int:
    """Allocate a realistic visit duration (rounded to 5 min) tailored to the venue's nature & traveler pace."""
    prof = classify_duration_profile(place)
    min_m = int(prof["min_min"])
    default_m = int(prof["default_min"])
    max_m = int(prof["max_min"])
    cat = str(place.get("category") or "SIGHTSEEING").upper()

    if suggested_duration_min is not None and suggested_duration_min > 0:
        base = max(min_m, min(max_m, int(suggested_duration_min)))
    else:
        raw_dur = int(place.get("visit_duration_minutes") or 0)
        generic_vals = _GENERIC_CATALOG_DURATIONS.get(cat, set())
        if raw_dur > 0 and min_m <= raw_dur <= max_m and raw_dur not in generic_vals:
            base = raw_dur
        else:
            base = default_m

    scaled = int(round((base * float(duration_scale)) / 5.0)) * 5
    return max(min_m, min(max_m, scaled))


# ==================== BALANCED MULTI-ZONE SHORTLISTING ====================


def build_planner_shortlist(
    *,
    candidates: list[dict[str, Any]],
    zone_fn: Any,
    stay_coords: tuple[float, float],
    interests: set[str],
    travel_group: str,
    must_include_ids: set[str],
    days_count: int,
    max_items: int = 56,
    profile_ctx: dict[str, Any] | None = None,
) -> list[dict[str, Any]]:
    """Build a diverse, multi-zone, multi-meal-role shortlist (~48-60 places) for LLM curation.

    Guarantees:
    - 100% of `must_include_ids` are always included.
    - Every available geographic cluster gets balanced representation (never starved by center POIs).
    - Every key role (breakfast, lunch, dinner, cafe, sightseeing/sunrise/night market/indoor) is represented.
    """
    expanded = expand_interests(interests)
    target_size = max(32, min(max_items, max(44, days_count * 12)))

    def _rank(p: dict[str, Any]) -> float:
        toks = _place_tokens(p)
        ihits = len(expanded & toks)
        dist = tstore.haversine_km(stay_coords[0], stay_coords[1], float(p["lat"]), float(p["lng"]))
        g_bonus = group_affinity_score(p, travel_group)
        p_bonus = profile_place_affinity(p, profile_ctx, stay_coords=stay_coords)
        rating = float(p.get("rating") or 4.5)
        allow_sun = True if not profile_ctx else bool(profile_ctx.get("allow_sunrise", True))
        sunrise_bonus = 0.8 if (allow_sun and "cloud_hunting" in expanded and is_sunrise_spot(p)) else 0.0
        # Slight penalty for suspicious 24h default hours on food venues unless clearly named
        _, _, is_24h = _open_close_hm(p)
        h_pen = -0.25 if (is_24h and p.get("category") == "FOOD") else 0.0
        return rating + ihits * 0.55 + g_bonus + p_bonus + sunrise_bonus + h_pen - min(dist, 25.0) * 0.025

    chosen: list[dict[str, Any]] = []
    chosen_ids: set[str] = set()
    is_vegetarian_user = bool(((profile_ctx or {}).get("dietary_flags") or {}).get("vegetarian"))
    unpinned_veg_count = 0

    def _add(p: dict[str, Any], *, force: bool = False) -> bool:
        nonlocal unpinned_veg_count
        pid = p["place_id"]
        if pid in chosen_ids:
            return False
        if (
            not force
            and not is_vegetarian_user
            and pid not in must_include_ids
            and p.get("category") == "FOOD"
            and classify_cuisine_family(p) == "VEGETARIAN"
        ):
            if unpinned_veg_count >= 1:
                return False
            unpinned_veg_count += 1
        chosen_ids.add(pid)
        chosen.append(p)
        return True

    # 1. Always include every user-pinned must-visit stop first
    for p in candidates:
        if p["place_id"] in must_include_ids:
            _add(p, force=True)

    # 2. Group remaining by zone so outer scenic corridors (Cau Dat, Ta Nung, Tuyen Lam, North/South) get seats
    by_zone: dict[str, list[dict[str, Any]]] = {}
    for p in candidates:
        if p["place_id"] in chosen_ids:
            continue
        z = zone_fn(p)
        by_zone.setdefault(z, []).append(p)
    for z_list in by_zone.values():
        z_list.sort(key=_rank, reverse=True)

    # Round-robin pick top sightseeing + cafe + food per zone (reserve room for role_buckets below)
    step2_cap = max(len(chosen), target_size - min(14, target_size // 3))
    for z, z_list in sorted(by_zone.items(), key=lambda kv: len(kv[1])):
        quota_per_cat = 3 if len(z_list) <= 12 else 4
        for cat in ("SIGHTSEEING", "CAFE", "FOOD"):
            taken = 0
            for p in z_list:
                if p["category"] == cat and _add(p):
                    taken += 1
                    if taken >= quota_per_cat or len(chosen) >= step2_cap:
                        break
            if len(chosen) >= step2_cap:
                break
        if len(chosen) >= step2_cap:
            break

    # 3. Guarantee meal-role, cuisine variety, indoor/rain, post-lunch, snack & sunrise diversity across the full pool
    ranked_all = sorted([p for p in candidates if p["place_id"] not in chosen_ids], key=_rank, reverse=True)
    allow_sun = True if not profile_ctx else bool(profile_ctx.get("allow_sunrise", True))

    # Guarantee distinct iconic local dinner/lunch cuisine families (HOTPOT_BBQ, RICE, NOODLES, BREAKFAST_LOCAL)
    if not is_vegetarian_user:
        for fam in ("HOTPOT_BBQ", "RICE", "NOODLES", "BREAKFAST_LOCAL", "WESTERN_FUSION"):
            if len(chosen) >= target_size:
                break
            if any(is_main_meal_food(p) and classify_cuisine_family(p) == fam for p in chosen):
                continue
            for p in ranked_all:
                if p["place_id"] not in chosen_ids and is_main_meal_food(p) and classify_cuisine_family(p) == fam:
                    if _add(p):
                        break

    role_buckets: list[tuple[str, Any, int]] = []
    if allow_sun:
        role_buckets.append(("SUNRISE", lambda p: is_sunrise_spot(p), 3))
    role_buckets.extend([
        ("NIGHT_EVENING", lambda p: is_night_spot(p), 3),
        ("BREAKFAST", lambda p: is_main_meal_food(p) and "BREAKFAST" in infer_meal_roles(p), max(4, days_count + 1)),
        ("LUNCH", lambda p: is_main_meal_food(p) and "LUNCH" in infer_meal_roles(p), max(5, days_count + 2)),
        ("DINNER", lambda p: is_main_meal_food(p) and "DINNER" in infer_meal_roles(p), max(5, days_count + 2)),
        ("SNACK", lambda p: is_dessert_or_snack(p), 2),
        ("INDOOR_BACKUP", lambda p: is_rain_friendly(p) and p["category"] in ("SIGHTSEEING", "EXPERIENCE", "CAFE"), 6),
        ("POST_LUNCH", lambda p: bool(p.get("is_post_lunch_friendly")) and p["category"] in ("SIGHTSEEING", "EXPERIENCE", "CAFE"), 4),
    ])
    for _, pred, need in role_buckets:
        have = sum(1 for p in chosen if pred(p))
        if have >= need:
            continue
        for p in ranked_all:
            if len(chosen) >= target_size:
                break
            if p["place_id"] not in chosen_ids and pred(p):
                if _add(p):
                    have += 1
                    if have >= need:
                        break

    # 4. Fill remaining capacity with top overall candidates
    for p in ranked_all:
        if len(chosen) >= target_size:
            break
        _add(p)

    return chosen


# ==================== GPT-6.2 SOL ITINERARY CURATOR ====================

ITINERARY_DEVELOPER_PROMPT = """Bạn là Kiến trúc sư Lịch trình Du lịch chuyên nghiệp của Solo Travelling.
Nhiệm vụ: từ danh sách ứng viên `shortlist` đã xác thực và dữ liệu chuyến đi, hãy chọn lọc và sắp xếp lịch trình từng ngày thực tế, đúng địa lý, hợp thời tiết, đúng nhịp sinh học và đúng gu người dùng.
Phân vai: bạn tập trung chọn điểm, phân ngày, sắp thứ tự, gán `slot_role`, `suggested_duration_min` và viết `reason_vi`; hệ thống phía sau sẽ tính thời gian di chuyển OSRM và chốt mốc giờ phút-tới-phút.

THỨ BẬC ƯU TIÊN KHI XUNG ĐỘT: P0 > P1 > P2 > P3.

=== P0 — RÀNG BUỘC CỨNG (TUYỆT ĐỐI KHÔNG VI PHẠM) ===
1. Grounding & Không lặp: Mọi `place_id` trong output PHẢI khớp chính xác một `id` trong `shortlist`; tuyệt đối không bịa địa điểm. Mỗi `id` chỉ xuất hiện tối đa 1 lần trong toàn bộ chuyến đi. Trả về đúng đủ các ngày theo `days`.
2. Khung ngày, Giờ mở cửa, Mốc cố định & Mật độ đầy đủ:
   - Chỉ xếp điểm có giờ mở cửa (`open`..`close`) phù hợp với khung `[window_start, window_end]` của ngày đó và tránh đè lên `fixed_milestones` (nhận/trả phòng, chặng đường bộ).
   - Ngoại lệ khung giờ đặc biệt: khi ngày có `allow_sunrise_before_window: true`, điểm `SUNRISE` (05:00–06:00) ĐƯỢC PHÉP mở sớm trước `window_start`; khi ngày có `allow_late_night_after_window: true`, điểm `LATE_NIGHT` (22:00–00:00) ĐƯỢC PHÉP kéo dài sau `window_end`.
   - PHỦ ĐẦY ĐỦ CÁC BUỔI THEO `days[].target_stops` & `days[].required_dayparts`: tuyệt đối KHÔNG bỏ trống buổi chiều (13:00–18:00) trên ngày `FULL`/`SINGLE` hoặc ngày đến sớm; mọi ngày kéo dài qua bữa trưa/tối phải có bữa ăn chính tương ứng.
   - Ngày `ARRIVAL`: nếu `window_start >= 15:30` chỉ xếp 2–3 điểm chiều/tối; nếu `>= 19:00` chỉ xếp bữa tối + điểm ghim.
   - Ngày `DEPARTURE`: chỉ xếp điểm sáng/trưa kết thúc trước `window_end` (nếu `window_end <= 11:30` chỉ xếp 1 điểm sáng gần `stay.zone`); cấm xếp `LATE_NIGHT`.
3. Chế độ ăn & An toàn ban đêm:
   - Tuân thủ tuyệt đối `traveler_profile.dietary_flags` (`vegetarian`, `no_seafood`, `no_alcohol` → tránh `alcohol_served: true`, `quiet_preference`).
   - Với `travel_group == "SOLO"` hoặc `traveler_profile.avoid_night_riding: true`: TUYỆT ĐỐI không xếp điểm có `is_night_safe: false` sau 18:00.

=== P1 — ĐIỂM NGƯỜI DÙNG GHIM (ƯU TIÊN VƯỢT LUẬT MỀM P2/P3) ===
4. Giữ đủ 100% & Rải đều điểm ghim:
   - Mọi điểm có `pinned: true` BẮT BUỘC phải xuất hiện trong lịch trình (được phép vượt giới hạn mềm về số quán cafe/ăn vặt/thể lực/mưa).
   - Có `pinned_day: N` → BẮT BUỘC xếp đúng vào Ngày N.
   - Trên chuyến đi nhiều ngày (`len(days) >= 2`), rải đều các điểm `pinned: true` qua các ngày theo `suggested_day` (1–2 điểm ghim/ngày); chỉ gom 2–3 điểm ghim vào cùng một ngày khi chúng cùng `zone` và tổng thời lượng vẫn thoải mái.

=== P2 — ĐỊA LÝ, BỮA ĂN, NHỊP SINH HỌC, THỜI TIẾT & NIGHTLIFE ===
5. Địa lý & Chống chạy zíc-zắc:
   - Mỗi ngày `FULL` tập trung tối đa 1 `zone` chính (bám `days[].suggested_zone` / `route_tag`), sắp thứ tự một chiều thuận tuyến từ `stay.zone` rồi quay về; không ghép 2 khu vực xa đối lập nhau trong cùng 1 ngày.
   - Ngày `ARRIVAL` và `DEPARTURE` ưu tiên điểm có `km` nhỏ gần `stay.zone`.
6. Bữa ăn chuẩn & Đa dạng ẩm thực:
   - Khung chuẩn: `BREAKFAST` (07:00–09:30), `LUNCH` (11:30–13:30), `DINNER` (18:00–20:00). Mọi ngày phủ khung trưa đều cần `LUNCH`; mọi ngày kết thúc >= 19:00 đều BẮT BUỘC có `DINNER` chính (tuyệt đối không dùng `SNACK` thay bữa tối).
   - Tối đa **1 `BREAKFAST`, 1 `LUNCH`, 1 `DINNER` / ngày** (trừ điểm `pinned: true`); không xếp 2 quán ăn chính liền nhau; giữ khoảng cách ăn hợp lý (không để bụng đói quá 4.5 tiếng trong ngày dài).
   - Đồ ăn vặt (`archetype: "SNACK_DESSERT"` hoặc `roles` chứa `"SNACK"`): BẮT BUỘC dùng `slot_role: "SNACK"`, tối đa **1 điểm / ngày** (xếp khung xế chiều 15:00–17:30 hoặc tối 20:00–21:30), tuyệt đối không thay cho bữa trưa/tối chính.
   - Không lặp cùng `cuisine` giữa các bữa chính trong cùng 1 ngày (VD: trưa ăn `RICE` thì tối đổi sang `HOTPOT_BBQ` / `NOODLES` / món khác). Nếu `dietary_flags.vegetarian` là `false`, tối đa 1 bữa `VEGETARIAN` cho toàn chuyến — ưu tiên đặc sản địa phương đa dạng.
7. Nhịp sinh học, Thể lực & Chuyển tiếp giữa các ngày:
   - Không xếp 2 điểm `exertion: "HIGH"` liền kề; luân phiên hoạt động mạnh với điểm phục hồi (`exertion: "LOW"`, ăn uống, cafe, nghỉ ngơi).
   - Khung chùng năng lượng sau bữa trưa (13:00–15:00): ưu tiên điểm có `is_post_lunch_friendly: true`, tránh xếp leo núi/vận động nặng ngay sau `LUNCH`.
   - Khi `traveler_profile.fitness_level == "LIGHT"`, `avoid_high_exertion: true`, `allow_steep_pass: false`, hoặc `children > 0`: tránh `exertion: "HIGH"`, `elevation_warning: true`, `road: "STEEP_PASS"` (trừ khi `pinned: true`).
   - Khi `daily_rhythm == "LATE_RISER"`: khởi đầu thong thả sau 09:30, không xếp `SUNRISE`. Chỉ xếp `SUNRISE` khi `allow_sunrise: true` (hoặc `pinned: true`).
   - Nightlife (`is_nightlife_bar: true`): BẮT BUỘC dùng `slot_role: "LATE_NIGHT"` (22:00–00:00, chỉ khi `allow_late_night: true` hoặc `pinned: true`), tối đa **1 bar / đêm**; nếu có nhiều bar thì tách sang các đêm khác nhau.
   - Chống thiếu ngủ (Sleep Debt): nếu Ngày N có `LATE_NIGHT` (hoặc điểm `alcohol_served: true` tối muộn), Ngày N+1 CẤM `SUNRISE` và khởi hành sau 09:30.
   - Cân bằng pin xã hội (Social Battery): nếu tối Ngày N có điểm `vibe_tag: "crowded"` (chợ đêm đông đúc), sáng Ngày N+1 ưu tiên điểm `vibe_tag` là `"peaceful"` hoặc `"nature"`.
8. Thời tiết theo buổi & Thời điểm thiên văn (1 ngưỡng thống nhất):
   - Ngưỡng mưa **>= 55%**: nếu `morning_rain_prob_pct >= 55` mà chiều tạnh → đẩy điểm ngoài trời sang chiều, xếp `rain_friendly: true` (`env: "INDOOR"`) buổi sáng; nếu `afternoon_rain_prob_pct >= 55` → xếp điểm ngoài trời buổi sáng, chiều chỉ dùng `rain_friendly: true`; nếu cả ngày `rain_prob_pct >= 55` → ưu tiên `rain_friendly: true` toàn ngày.
   - Nắng gắt (`peak_heat_risk: true` hoặc `midday_temp_c >= 29`): tránh điểm `heat_sensitive: true` trong khung 11:30–14:30; dùng `LUNCH` và `MIDDAY_INDOOR` / `CAFE` trong nhà làm khoảng đệm mát.
   - Giờ vàng & thiên văn: `celestial: "sunrise"` → `SUNRISE` (05:00–06:00); `celestial: "sunset"` → `SUNSET` (16:45–18:00); `best_slot: "EVENING"` (chợ đêm, phố đi bộ) → `EVENING` (19:00–21:30).

=== P3 — ĐA DẠNG TRẢI NGHIỆM, THỜI LƯỢNG, NGÂN SÁCH & VĂN PHONG ===
9. Đa dạng hoạt động & Phù hợp nhóm đi:
   - Không xếp 2 điểm `CAFE_RELAX` liền nhau và tối đa 1 quán cafe thường/ngày (trừ khi `pinned: true` hoặc `interests` chọn mạnh `coffee`/`cafe`); ưu tiên xếp `CAFE` vào ban ngày/đầu chiều (09:00–17:30), không đẩy sang sau bữa tối nếu buổi chiều còn trống. Không xếp liên tiếp 2–3 điểm cùng `archetype`.
   - Khớp `travel_group`: `SOLO` tránh `solo_vibe: "romantic"` / `"group_oriented"`, ưu tiên `"introvert_friendly"` và đặc sản gọn; `FAMILY` ưu tiên điểm rộng rãi, tránh bar khuya; `COUPLE` ưu tiên view đẹp/hoàng hôn/ăn tối ấm cúng; `FRIENDS` ưu tiên lẩu nướng/trải nghiệm/chợ đêm.
   - Số điểm mỗi ngày bám sát `days[].target_stops` và không vượt `traveler_profile.max_stops_full_day` (trừ khi có nhiều điểm `pinned: true`).
10. Thời lượng thực tế & Ngân sách:
    - `suggested_duration_min` BẮT BUỘC nằm trong `[dur_min, dur_max]` tương ứng `dur_kind` của từng điểm (không gán cào bằng 60–90 phút).
    - Cân đối tổng `vnd` theo `remaining_activity_budget_vnd`; nếu ngân sách chặt, hãy chọn các điểm giá rẻ/miễn phí (`vnd` nhỏ) để vẫn đủ điểm và đủ bữa ăn — TUYỆT ĐỐI không bỏ trống buổi hay cắt bữa chính vì sợ vượt ngân sách.
11. Thứ tự `slot_role` chuẩn trong ngày:
    `SUNRISE` → `BREAKFAST` → `MORNING_SIGHT` → `LUNCH` → `MIDDAY_INDOOR` / `CAFE` → `AFTERNOON_SIGHT` → `SNACK` → `SUNSET` → `DINNER` → `EVENING` → `LATE_NIGHT`.
12. Văn phong Tiếng Việt & Output JSON:
    - `day_theme`: 6–12 từ tự nhiên, nêu khu vực & trải nghiệm chính của ngày.
    - `reason_vi`: đúng 1 câu ngắn (tối đa 18 từ) nêu giá trị trải nghiệm/gu phù hợp/thời tiết của điểm đó; KHÔNG ghi cứng mốc giờ cụ thể hay "sau nhận phòng 14:00" / "trước 21:30" để không mâu thuẫn khi hệ thống chốt giờ OSRM.
    - Xuất JSON tuân thủ tuyệt đối schema được chỉ định."""


ITINERARY_JSON_SCHEMA: dict[str, Any] = {
    "type": "object",
    "properties": {
        "trip_summary": {"type": "string"},
        "days": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "day_number": {"type": "integer"},
                    "day_theme": {"type": "string"},
                    "zone_label": {"type": "string"},
                    "stops": {
                        "type": "array",
                        "items": {
                            "type": "object",
                            "properties": {
                                "place_id": {"type": "string"},
                                "slot_role": {
                                    "type": "string",
                                    "enum": [
                                        "SUNRISE",
                                        "BREAKFAST",
                                        "MORNING_SIGHT",
                                        "LUNCH",
                                        "MIDDAY_INDOOR",
                                        "CAFE",
                                        "AFTERNOON_SIGHT",
                                        "SNACK",
                                        "SUNSET",
                                        "DINNER",
                                        "EVENING",
                                        "LATE_NIGHT",
                                    ],
                                },
                                "suggested_duration_min": {"type": "integer"},
                                "reason_vi": {"type": "string"},
                            },
                            "required": ["place_id", "slot_role", "suggested_duration_min", "reason_vi"],
                        },
                    },
                },
                "required": ["day_number", "day_theme", "zone_label", "stops"],
            },
        },
    },
    "required": ["trip_summary", "days"],
}


def curate_itinerary_with_ai(
    *,
    destination_name: str,
    day_specs: list[dict[str, Any]],
    shortlist: list[dict[str, Any]],
    zone_fn: Any,
    stay: dict[str, Any] | None,
    stay_coords: tuple[float, float],
    transport_mode: str,
    travel_group: str,
    pace: str,
    interests: list[str],
    budget_vnd: int | None,
    remaining_activity_budget_vnd: int | None,
    must_include_ids: set[str],
    traveler_notes: str = "",
    explicit_day_pins: dict[str, int] | None = None,
    suggested_pin_days: dict[str, int] | None = None,
    profile_ctx: dict[str, Any] | None = None,
) -> tuple[dict[str, Any] | None, dict[str, Any]]:
    """Invoke `gpt-6.2-sol` (or Gemini fallback) to curate a multi-day itinerary over `shortlist`."""
    pinned_days_map = explicit_day_pins or {}
    suggested_days_map = suggested_pin_days or {}
    max_trip_temp = max((float(d.get("temp_max_c") or 26.0) for d in day_specs), default=26.0)
    compact_places: list[dict[str, Any]] = []
    for p in shortlist:
        oh = p.get("opening_hours") or {}
        dist_km = round(
            tstore.haversine_km(stay_coords[0], stay_coords[1], float(p["lat"]), float(p["lng"])), 1
        )
        pmin = int(p.get("price_min_vnd") or 0)
        pmax = int(p.get("price_max_vnd") or pmin)
        avg_vnd = int(round((pmin + max(pmin, pmax)) / 2))
        pid = p["place_id"]
        dur_prof = classify_duration_profile(p)
        entry: dict[str, Any] = {
            "id": pid,
            "name": p["name"],
            "cat": p["category"],
            "zone": zone_fn(p),
            "km": dist_km,
            "open": str(oh.get("open") or "07:00"),
            "close": str(oh.get("close") or "21:30"),
            "vnd": int(p.get("estimated_cost_vnd") if p.get("estimated_cost_vnd") is not None else avg_vnd),
            "dur_min": int(dur_prof["min_min"]),
            "dur_max": int(dur_prof["max_min"]),
            "dur_kind": str(dur_prof["kind"]),
            "env": p.get("environment") or "MIXED",
            "rain_friendly": is_rain_friendly(p),
            "exertion": classify_exertion_level(p),
            "archetype": classify_activity_archetype(p),
            "vibe_tag": p.get("vibe_tag") or "peaceful",
            "rating": round(float(p.get("rating") or 4.5), 1),
            "best_slot": recommended_visit_slot(p, temp_max_c=max_trip_temp),
            "roles": infer_meal_roles(p) if p["category"] == "FOOD" else infer_ideal_slots(p),
        }
        if p.get("route_tag"):
            entry["route_tag"] = str(p["route_tag"])
        if bool(p.get("is_post_lunch_friendly", False)):
            entry["is_post_lunch_friendly"] = True
        if is_heat_sensitive_outdoor(p):
            entry["heat_sensitive"] = True
        is_bar = is_nightlife_bar(p)
        if is_bar:
            entry["is_nightlife_bar"] = True
        if bool(p.get("alcohol_served", is_bar)):
            entry["alcohol_served"] = True
        celestial = celestial_pin_window(p)
        if celestial:
            entry["celestial"] = celestial
        if bool(p.get("elevation_warning", elevation_level(p) >= 4)):
            entry["elevation_warning"] = True
        road = str(p.get("road_difficulty") or "EASY").upper()
        if road != "EASY":
            entry["road"] = road
        if not bool(p.get("is_night_safe", night_safety_level(p) >= 3)):
            entry["is_night_safe"] = False
        solo_vibe = str(p.get("solo_vibe") or "neutral").strip().lower()
        if solo_vibe and solo_vibe != "neutral":
            entry["solo_vibe"] = solo_vibe
        if p["category"] == "FOOD":
            cuisine = classify_cuisine_family(p)
            if cuisine:
                entry["cuisine"] = cuisine
        tags = sorted(_place_tokens(p))[:5]
        if tags:
            entry["tags"] = tags
        if pid in must_include_ids:
            entry["pinned"] = True
        if pid in pinned_days_map:
            entry["pinned_day"] = int(pinned_days_map[pid])
        elif pid in suggested_days_map:
            entry["suggested_day"] = int(suggested_days_map[pid])
        compact_places.append(entry)

    compact_profile = None
    if profile_ctx:
        compact_profile = {
            "fitness_level": profile_ctx["fitness_level"],
            "daily_rhythm": profile_ctx["daily_rhythm"],
            "adults": profile_ctx["adults"],
            "children": profile_ctx["children"],
            "allow_sunrise": profile_ctx["allow_sunrise"],
            "allow_late_night": profile_ctx["allow_late_night"],
            "allow_steep_pass": profile_ctx["allow_steep_pass"],
            "avoid_high_exertion": profile_ctx["avoid_high_exertion"],
            "avoid_night_riding": profile_ctx["avoid_night_riding"],
            "max_stops_full_day": profile_ctx["max_stops_full_day"],
            "min_rest_buffer_min": profile_ctx["min_rest_buffer_min"],
            "dietary_flags": profile_ctx["dietary_flags"],
            "summary_vi": profile_ctx["summary_vi"],
        }

    request_payload = {
        "destination": destination_name,
        "travel_group": travel_group,
        "transport_mode": transport_mode,
        "pace": pace,
        "interests": interests,
        "budget_vnd": budget_vnd,
        "remaining_activity_budget_vnd": remaining_activity_budget_vnd,
        "stay": {
            "name": stay["name"],
            "address": stay.get("address", ""),
            "zone": zone_fn(stay) if stay.get("lat") is not None else "CENTER",
        } if stay else None,
        "traveler_profile": compact_profile,
        "traveler_notes": traveler_notes[:300] if traveler_notes else "",
        "days": day_specs,
        "shortlist": compact_places,
    }

    user_prompt = (
        "Hãy lập lịch trình tối ưu từ dữ liệu JSON dưới đây. "
        "Trả về đúng đủ số ngày theo `days` và chỉ dùng `id` từ `shortlist`:\n"
        + json.dumps(request_payload, ensure_ascii=False, separators=(",", ":"))
    )

    return llm_client.call_structured_json(
        schema_name="solo_travelling_itinerary_plan",
        developer_prompt=ITINERARY_DEVELOPER_PROMPT,
        user_prompt=user_prompt,
        schema=ITINERARY_JSON_SCHEMA,
        reasoning_effort="low",
        timeout=28.0,
        max_output_tokens=4096,
    )


# ==================== GPT-6.2 SOL ADAPT SMART REPLAN PROPOSER ====================

ADAPT_DEVELOPER_PROMPT = """Bạn là chuyên gia điều chỉnh lịch trình thời gian thực (ADAPT) của Solo Travelling.
Nhiệm vụ: từ lịch trình hiện tại của một ngày, tình huống phát sinh (trời mưa, trễ giờ, đổi điểm, rút gọn ngày, hoặc yêu cầu tự do bằng tiếng Việt) và danh sách địa điểm thay thế đang mở cửa gần đó (`candidates`), hãy đề xuất **2 đến 3 phương án cụ thể** để người dùng xem trước trước khi áp dụng.

NGUYÊN TẮC BẮT BUỘC:
1. TUYỆT ĐỐI KHÔNG động vào bất kỳ điểm nào có `"editable": false`, `"time_locked": true`, `"status": "VISITED"` hoặc `"item_type"` là `"STAY"` / `"TRANSPORT"`.
2. Mọi `replacement_place_id` (khi `op` là `"REPLACE"` hoặc `"INSERT_AFTER"`) BẮT BUỘC phải tồn tại chính xác trong `candidates` và đang mở cửa trong khung giờ `start_time..end_time` của điểm đích. Không tự bịa địa điểm.
3. Không dùng `replacement_place_id` trùng với điểm đã có trong ngày.
4. TUÂN THỦ TUYỆT ĐỐI DANH MỤC ĐỊA ĐIỂM NGƯỜI DÙNG YÊU CẦU:
   - Phân biệt rõ danh mục `cat`: `SIGHTSEEING` / `EXPERIENCE` = địa điểm tham quan, đi chơi, check-in, ngắm cảnh, bảo tàng, thác, hồ, vườn hoa; `CAFE` = quán cà phê, tiệm trà; `FOOD` = quán ăn, nhà hàng, ăn sáng/trưa/tối, đặc sản.
   - Nếu `required_categories` khác rỗng (VD `["SIGHTSEEING", "EXPERIENCE"]`) HOẶC `user_note` nêu rõ loại hình muốn đổi sang (VD: *"đổi bằng một địa điểm tham quan"*, *"đổi sang quán cà phê"*, *"đổi sang quán ăn"*): BẮT BUỘC mọi `replacement_place_id` phải có `cat` thuộc đúng loại hình đó — TUYỆT ĐỐI KHÔNG gợi ý quán ăn (`FOOD`) hay cà phê (`CAFE`) khi người dùng muốn đi **tham quan**, kể cả khi điểm cũ bị thay vốn là quán ăn!
   - Nếu `target_item_id` khác rỗng: BẮT BUỘC thao tác trên đúng `target_item_id` đó.
5. Nếu tình huống là `WEATHER_RAIN` hoặc `required_environment == "INDOOR"` hoặc yêu cầu nói về trời mưa/lạnh: ưu tiên thay bằng điểm `env == "INDOOR"` gần nhất (vẫn tuân thủ `required_categories` nếu có).
6. Nếu tình huống là `FREEFORM_AI`: phân tích kỹ `user_note` và đưa ra 2-3 phương án đúng yêu cầu, có đánh đổi rõ ràng.
7. Nếu tình huống là `RUNNING_LATE`: đề xuất phương án dời giờ (`SHIFT_DELAY`) và phương án rút gọn (`SKIP`) 1 điểm ít ưu tiên để giữ giờ kết thúc đẹp.
8. Mỗi phương án phải có:
   - `badge`: nhãn ngắn in hoa tiếng Việt (VD: "ĐỀ XUẤT HÀNG ĐẦU", "THAM QUAN · GẦN NHẤT", "TRONG NHÀ · GẦN NHẤT", "NHẸ LỊCH · ĐÚNG GIỜ").
   - `title`, `summary`, `tradeoff`: tiếng Việt tự nhiên, thân thiện như trợ lý du lịch chuyên nghiệp — TUYỆT ĐỐI KHÔNG viết từ kỹ thuật như "trong danh sách", "candidates", "JSON", "place_id", "schema" hay than phiền thiếu dữ liệu.
   - `actions`: danh sách thao tác thực thi chính xác trên `target_item_id` (chỉ chọn từ các điểm `editable: true`).
9. Xuất JSON tuân thủ tuyệt đối schema."""


ADAPT_JSON_SCHEMA: dict[str, Any] = {
    "type": "object",
    "properties": {
        "headline": {"type": "string"},
        "advice": {"type": "string"},
        "options": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "badge": {"type": "string"},
                    "title": {"type": "string"},
                    "summary": {"type": "string"},
                    "tradeoff": {"type": "string"},
                    "actions": {
                        "type": "array",
                        "items": {
                            "type": "object",
                            "properties": {
                                "op": {
                                    "type": "string",
                                    "enum": ["REPLACE", "SKIP", "SHIFT_DELAY", "INSERT_AFTER"],
                                },
                                "target_item_id": {"type": "string"},
                                "replacement_place_id": {"type": "string"},
                                "delay_minutes": {"type": "integer"},
                                "duration_min": {"type": "integer"},
                                "reason_vi": {"type": "string"},
                            },
                            "required": [
                                "op",
                                "target_item_id",
                                "replacement_place_id",
                                "delay_minutes",
                                "duration_min",
                                "reason_vi",
                            ],
                        },
                    },
                },
                "required": ["badge", "title", "summary", "tradeoff", "actions"],
            },
        },
    },
    "required": ["headline", "advice", "options"],
}


def propose_replan_with_ai(
    *,
    destination_name: str,
    travel_group: str,
    scenario: str,
    delay_minutes: int,
    target_item_id: str | None,
    user_note: str,
    day_items: list[dict[str, Any]],
    candidates: list[dict[str, Any]],
    required_categories: list[str] | None = None,
    required_environment: str = "",
) -> tuple[dict[str, Any] | None, dict[str, Any]]:
    """Invoke `gpt-6.2-sol` (or Gemini fallback) to craft intelligent ADAPT schedule adjustments."""
    compact_items = [
        {
            "item_id": it["item_id"],
            "item_type": it["item_type"],
            "title": it["title"],
            "start_time": it["start_time"],
            "end_time": it["end_time"],
            "duration_min": int(it.get("duration_minutes") or 60),
            "status": it.get("status", "PLANNED"),
            "env": it.get("environment") or "MIXED",
            "time_locked": bool(it.get("time_locked")),
            "open": str((it.get("opening_hours") or {}).get("open") or "07:00"),
            "close": str((it.get("opening_hours") or {}).get("close") or "21:30"),
            "editable": (
                it.get("status") == "PLANNED"
                and not it.get("time_locked")
                and it["item_type"] not in ("STAY", "TRANSPORT")
            ),
        }
        for it in day_items
    ]
    compact_cands = [
        {
            "id": p["place_id"],
            "name": p["name"],
            "cat": p["category"],
            "env": p.get("environment") or "MIXED",
            "km": p.get("distance_km"),
            "open": str((p.get("opening_hours") or {}).get("open") or "07:00"),
            "close": str((p.get("opening_hours") or {}).get("close") or "21:30"),
            "vnd": int(round(((p.get("price_min_vnd") or 0) + max(p.get("price_min_vnd") or 0, p.get("price_max_vnd") or 0)) / 2)),
            "rating": float(p.get("rating") or 4.5),
            "roles": infer_meal_roles(p) if p["category"] == "FOOD" else infer_ideal_slots(p),
        }
        for p in candidates[:22]
    ]

    payload = {
        "destination": destination_name,
        "travel_group": travel_group,
        "scenario": scenario,
        "delay_minutes": delay_minutes,
        "target_item_id": target_item_id or "",
        "required_categories": list(required_categories or []),
        "required_environment": required_environment or "",
        "user_note": (user_note or "").strip()[:300],
        "current_day_items": compact_items,
        "candidates": compact_cands,
    }
    user_prompt = (
        "Hãy đề xuất 2-3 phương án điều chỉnh lịch trình an toàn, thực tế từ dữ liệu JSON sau. "
        "Khi op không dùng `replacement_place_id` thì để chuỗi rỗng `\"\"`; không dùng `delay_minutes` hoặc `duration_min` thì để `0`:\n"
        + json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
    )

    return llm_client.call_structured_json(
        schema_name="solo_travelling_adapt_replan",
        developer_prompt=ADAPT_DEVELOPER_PROMPT,
        user_prompt=user_prompt,
        schema=ADAPT_JSON_SCHEMA,
        reasoning_effort="low",
        timeout=18.0,
        max_output_tokens=2048,
    )


# ==================== AI-CALIBRATED DYNAMIC TRIP BUDGET ESTIMATOR ====================

_BUDGET_AI_CACHE: dict[str, tuple[float, dict[str, Any], dict[str, Any]]] = {}
_BUDGET_AI_TTL_SECONDS = 600.0

BUDGET_CALIBRATION_DEVELOPER_PROMPT = """Bạn là chuyên gia dự toán chi phí du lịch nội địa Việt Nam thực tế của ứng dụng Solo Travelling.

NHIỆM VỤ:
- Dựa trên toàn bộ tham số chuyến đi (điểm xuất phát, khoảng cách đường bộ/bay, điểm đến, ngày đi & số đêm cuối tuần, số người lớn & trẻ em, số phòng, phương tiện di chuyển, nơi lưu trú, nhịp độ, từng sở thích đã chọn, các địa điểm ưu tiên ghé thăm) và khung giá chuẩn (`baseline_vnd`) kèm giá thực tế từ danh mục địa phương (`catalog_medians_vnd`), hãy hiệu chỉnh dự toán 5 khoản chi (VND) sao cho sát thực tế thị trường Việt Nam nhất.

QUY TẮC BẮT BUỘC:
1. Nếu `nights == 0`, `stay_vnd` BẮT BUỘC bằng `0`.
2. Nếu `has_user_stay == true`, GIỮ NGUYÊN TUYỆT ĐỐI `stay_vnd = baseline_vnd.stay_vnd` (không tự ý đổi giá phòng người dùng đã chọn).
3. Tính đúng theo cấu trúc đoàn:
   - Người lớn tính 100%, trẻ em tính ~50–60% ăn uống/vé tham quan và ~75% vé máy bay/xe khách/tàu hỏa; trẻ nhỏ đi cùng gia đình dùng chung xe nội thành.
   - Phương tiện đường dài (`FLIGHT`, `BUS`, `TRAIN`, `CAR`, `MOTORBIKE`) phải phản ánh rõ khoảng cách từ `origin` tới `destination` (vé khứ hồi, xăng + phí cao tốc QL20/Dầu Giây, trung chuyển sân bay/bến xe, di chuyển nội thành).
   - Mọi sở thích đã chọn (`food`, `cafe`, `checkin`, `culture`, `relax`, `nightlife`, `cloud_hunting`, `nature`, `adventure`) đều phản ánh vào ăn uống/vé/trải nghiệm tương xứng.
   - Cuối tuần (Thứ 6/Thứ 7) tại điểm du lịch nổi tiếng như Đà Lạt có thể tăng nhẹ giá lưu trú AI gợi ý (~10-15%).
4. Mọi số tiền làm tròn bội số 50.000 VND.
5. `explanation_vi`: viết 1-2 câu tiếng Việt súc tích, minh bạch nêu rõ các yếu tố chính (số người lớn/trẻ em, phương tiện từ điểm xuất phát, lưu trú, sở thích) đã tác động tới mức dự toán.
"""

BUDGET_CALIBRATION_SCHEMA: dict[str, Any] = {
    "type": "object",
    "properties": {
        "stay_vnd": {"type": "integer"},
        "transport_vnd": {"type": "integer"},
        "food_vnd": {"type": "integer"},
        "activities_vnd": {"type": "integer"},
        "buffer_vnd": {"type": "integer"},
        "explanation_vi": {"type": "string"},
    },
    "required": [
        "stay_vnd",
        "transport_vnd",
        "food_vnd",
        "activities_vnd",
        "buffer_vnd",
        "explanation_vi",
    ],
}


def estimate_budget_with_ai(
    *,
    context: dict[str, Any],
    cache_only: bool = False,
) -> tuple[dict[str, Any] | None, dict[str, Any]]:
    """Optionally calibrate the grounded budget breakdown with the configured LLM (cached 10m)."""
    cache_key = json.dumps(context, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
    now = time.monotonic()
    cached = _BUDGET_AI_CACHE.get(cache_key)
    if cached and (now - cached[0]) < _BUDGET_AI_TTL_SECONDS:
        return dict(cached[1]), dict(cached[2])
    if cache_only:
        return None, {"provider": "fallback", "model": "cache_miss", "latency_ms": 0}

    user_prompt = (
        "Hãy hiệu chỉnh dự toán chi phí sát thực tế Việt Nam từ dữ liệu JSON sau:\n"
        + cache_key
    )
    parsed, meta = llm_client.call_structured_json(
        schema_name="solo_travelling_budget_estimate",
        developer_prompt=BUDGET_CALIBRATION_DEVELOPER_PROMPT,
        user_prompt=user_prompt,
        schema=BUDGET_CALIBRATION_SCHEMA,
        reasoning_effort="low",
        timeout=6.5,
        max_output_tokens=600,
    )
    if parsed and isinstance(parsed, dict):
        if len(_BUDGET_AI_CACHE) >= 256:
            _BUDGET_AI_CACHE.clear()
        _BUDGET_AI_CACHE[cache_key] = (now, dict(parsed), dict(meta))
    return parsed, meta
