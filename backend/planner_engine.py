"""Realistic Multi-Destination Travel Scheduling, Optimization & Smart Replanning Engine.

Design Guarantees:
1. Works for 1 to 14 days, any destination (curated or live OSM discovery), any transport mode,
   and any travel group (solo, couple, friends, family).
2. Arrival/departure & stay check-in (14:00) / check-out (12:00) aware — zero empty sightseeing days
   on 1-day or 2-day trips.
3. Spatial zone clustering per full exploration day (eliminates cross-city zig-zags).
4. True road travel times via OSRM distance/duration matrix (with mode-calibrated fallback).
5. Strict opening-hours compliance, natural meal/activity cadence, zero forced hotel-nap REST blocks,
   zero unintended >45m dead gaps, and compact transit connectors instead of cluttered TRAVEL rows.
6. Preview-before-apply Smart Replanning preserving all VISITED stops intact.
"""

from __future__ import annotations

import copy
from datetime import date, timedelta
import itertools
import math
import random
import re
from typing import Any
from uuid import uuid4

import ai_planner
import external_services as ext
import location_metadata as loc_meta
import scheduling_state_machine as sm
import travel_store as tstore
import upgrade_store as legacy_store

# ==================== CLOCK & HELPERS ====================


def to_min(hhmm: str) -> int:
    try:
        h, m = map(int, str(hhmm).strip().split(":")[:2])
        return h * 60 + m
    except Exception:
        return 9 * 60


def to_clock(total_min: int) -> str:
    clamped = max(0, min(23 * 60 + 59, int(round(total_min))))
    return f"{clamped // 60:02d}:{clamped % 60:02d}"


def round_up_5(minutes: int) -> int:
    return int(math.ceil(minutes / 5.0) * 5)


def round_to_5(minutes: int) -> int:
    return round_up_5(minutes)


def avg_price(place: dict[str, Any]) -> int:
    pmin = int(place.get("price_min_vnd") or 0)
    pmax = int(place.get("price_max_vnd") or pmin)
    avg = int(round((pmin + max(pmin, pmax)) / 2))
    if avg > 0:
        return avg
    est = int(place.get("estimated_cost_vnd") or 0)
    if est > 0:
        return est
    cat = str(place.get("category") or "").upper()
    if cat == "FOOD":
        return 80_000
    if cat in ("CAFE", "COFFEE"):
        return 55_000
    return 0


def open_close_minutes(place: dict[str, Any]) -> tuple[int, int]:
    hours = place.get("opening_hours") or {}
    open_s = str(hours.get("open") or "07:00")
    close_s = str(hours.get("close") or "21:30")
    if open_s == "00:00" and close_s in ("23:59", "24:00"):
        return 0, 23 * 60 + 59
    om = to_min(open_s)
    cm = to_min(close_s)
    if cm <= om:
        cm = min(23 * 60 + 59, cm + 24 * 60)
    return om, cm


def is_open_for_window(place: dict[str, Any], start_m: int, end_m: int) -> bool:
    om, cm = open_close_minutes(place)
    return om <= start_m and end_m <= cm


def _is_dessert_or_snack(place: dict[str, Any]) -> bool:
    return ai_planner.is_dessert_or_snack(place)


def _is_evening_dinner(place: dict[str, Any]) -> bool:
    if place.get("category") != "FOOD" or _is_dessert_or_snack(place):
        return False
    return "DINNER" in ai_planner.infer_meal_roles(place)


def _is_savory_lunch(place: dict[str, Any]) -> bool:
    if place.get("category") != "FOOD" or _is_dessert_or_snack(place):
        return False
    return "LUNCH" in ai_planner.infer_meal_roles(place)


def _is_morning_breakfast(place: dict[str, Any]) -> bool:
    if place.get("category") != "FOOD" or _is_dessert_or_snack(place):
        return False
    return "BREAKFAST" in ai_planner.infer_meal_roles(place)


def _place_to_item(
    place: dict[str, Any],
    *,
    start_m: int,
    duration_min: int | None = None,
    item_type_override: str | None = None,
    notes: str = "",
) -> dict[str, Any]:
    cat = place.get("category", "SIGHTSEEING")
    item_type = item_type_override or (
        "FOOD" if cat == "FOOD"
        else "CAFE" if cat in ("CAFE", "COFFEE")
        else "STAY" if cat == "STAY"
        else "ACTIVITY" if cat == "EXPERIENCE"
        else "SIGHTSEEING"
    )
    if duration_min is not None:
        dur = max(1, min(360, int(duration_min)))
    else:
        dur = ai_planner.estimate_visit_duration_minutes(place)
    est_cost = avg_price(place) if item_type != "STAY" else 0
    if est_cost <= 0:
        if item_type == "FOOD":
            est_cost = 80_000
        elif item_type == "CAFE":
            est_cost = 55_000
    return {
        "item_id": str(uuid4()),
        "item_type": item_type,
        "place_id": place.get("place_id"),
        "title": place["name"],
        "address": place.get("address") or "",
        "lat": float(place["lat"]),
        "lng": float(place["lng"]),
        "start_time": to_clock(start_m),
        "end_time": to_clock(start_m + dur),
        "duration_minutes": dur,
        "estimated_cost_vnd": est_cost,
        "booking_code": "",
        "notes": notes or (place.get("tips") or ""),
        "status": "PLANNED",
        "image_url": place.get("image_url") or "",
        "environment": place.get("environment") or "MIXED",
        "opening_hours": place.get("opening_hours") or {"open": "07:00", "close": "21:30"},
    }


def _milestone_item(
    *,
    item_type: str,
    title: str,
    address: str,
    lat: float,
    lng: float,
    start_m: int,
    duration_min: int,
    place_id: str | None = None,
    image_url: str = "",
    notes: str = "",
    time_locked: bool = False,
) -> dict[str, Any]:
    return {
        "item_id": str(uuid4()),
        "item_type": item_type,
        "place_id": place_id,
        "title": title,
        "address": address,
        "lat": float(lat),
        "lng": float(lng),
        "start_time": to_clock(start_m),
        "end_time": to_clock(start_m + duration_min),
        "duration_minutes": duration_min,
        "estimated_cost_vnd": 0,
        "booking_code": "",
        "notes": notes,
        "status": "PLANNED",
        "time_locked": time_locked,
        "image_url": image_url,
        "environment": "INDOOR",
        "opening_hours": {"open": "00:00", "close": "23:59"},
    }


# ==================== STAY ANCHOR SELECTION ====================


def select_stay_for_trip(
    *,
    user_id: str,
    destination: dict[str, Any],
    stay_place_id: str | None,
    custom_stay: dict[str, Any] | None,
    budget_vnd: int | None,
    nights: int,
    rooms: int = 1,
    budget_tier: str = "MODERATE",
    reserved_non_stay_vnd: int = 0,
    preferred_stay_style: str = "HOTEL",
) -> dict[str, Any] | None:
    if nights <= 0:
        return None
    if custom_stay and custom_stay.get("name"):
        raw_price = custom_stay.get("price_per_night_vnd")
        price_val = max(0, int(raw_price)) if raw_price is not None else 550_000
        return {
            "place_id": None,
            "name": str(custom_stay["name"]).strip(),
            "address": str(custom_stay.get("address") or destination["name"]).strip(),
            "lat": float(custom_stay.get("lat") or destination["center_lat"]),
            "lng": float(custom_stay.get("lng") or destination["center_lng"]),
            "price_per_night_vnd": price_val,
            "image_url": "",
            "is_custom": True,
        }

    cat_map = tstore.catalog_by_id(user_id, include_en_route=False)
    if stay_place_id and stay_place_id in cat_map:
        st = cat_map[stay_place_id]
        return {
            "place_id": st["place_id"],
            "name": st["name"],
            "address": st["address"],
            "lat": st["lat"],
            "lng": st["lng"],
            "price_per_night_vnd": avg_price(st) or 550_000,
            "image_url": st.get("image_url", ""),
            "rating": st.get("rating", 4.6),
            "is_custom": False,
        }

    stays = tstore.query_places(
        user_id=user_id,
        destination_id=destination["destination_id"],
        category="STAY",
        limit=30,
    )
    if not stays:
        # Live discovery fallback for non-curated cities
        stays = ext.fetch_overpass_pois(
            float(destination["center_lat"]),
            float(destination["center_lng"]),
            kind="STAY",
            destination_id=destination["destination_id"],
            radius_m=4500,
            limit=8,
        )
        if stays:
            tstore.cache_discovered_places(stays)
    if not stays:
        return {
            "place_id": None,
            "name": f"Khách sạn trung tâm {destination['name']}",
            "address": f"Trung tâm {destination['name']}",
            "lat": float(destination["center_lat"]),
            "lng": float(destination["center_lng"]),
            "price_per_night_vnd": 650_000 if budget_tier != "BUDGET" else 400_000,
            "image_url": destination.get("hero_image_url") or "",
            "is_custom": False,
        }

    if budget_vnd:
        # Honor total trip budget by accounting for transport & daily meals/activities and room count
        room_nights = max(1, nights * max(1, rooms))
        ratio_cap = int((budget_vnd * 0.42) / room_nights)
        rem_cap = int(max(220_000, budget_vnd - reserved_non_stay_vnd) / room_nights)
        nightly_cap = max(220_000, min(ratio_cap, rem_cap))
    else:
        nightly_cap = {"BUDGET": 450_000, "MODERATE": 800_000, "COMFORT": 1_500_000, "LUXURY": 4_000_000}.get(
            budget_tier, 800_000
        )

    style_keywords = {
        "HOMESTAY": ("homestay", "nhà gỗ", "villa", "garden", "pine", "cabin"),
        "RESORT": ("resort", "retreat", "villa", "lodge", "spa"),
        "HOSTEL": ("hostel", "dorm", "backpacker"),
        "HOTEL": ("hotel", "khách sạn", "boutique", "palace", "plaza"),
    }.get((preferred_stay_style or "HOTEL").upper(), ())

    def _stay_style_bonus(s: dict[str, Any]) -> float:
        if not style_keywords:
            return 0.0
        hay = f"{s.get('name', '')} {' '.join(s.get('interests') or [])}".lower()
        return 0.35 if any(k in hay for k in style_keywords) else 0.0

    fitting = [s for s in stays if avg_price(s) <= nightly_cap]
    pool = fitting or sorted(stays, key=avg_price)[:4]
    pool.sort(
        key=lambda s: (
            round(float(s.get("rating", 4.5)) + _stay_style_bonus(s), 2),
            -(s.get("distance_km") or 3.0) * 0.1,
            -avg_price(s),
        ),
        reverse=True,
    )
    chosen = pool[0]
    return {
        "place_id": chosen["place_id"],
        "name": chosen["name"],
        "address": chosen["address"],
        "lat": chosen["lat"],
        "lng": chosen["lng"],
        "price_per_night_vnd": avg_price(chosen) or 550_000,
        "image_url": chosen.get("image_url", ""),
        "rating": chosen.get("rating", 4.6),
        "is_custom": False,
    }


# ==================== GEOGRAPHIC ZONE CLUSTERING ====================


ZONE_LABELS_VI: dict[str, str] = {
    "DALAT_CENTER": "Trung tâm & Hồ Xuân Hương",
    "DALAT_TUYENLAM": "Hồ Tuyền Lâm & Phía Nam",
    "DALAT_CAUDAT": "Trại Mát & Đồi chè Cầu Đất",
    "DALAT_TANUNG": "Cung đường Tà Nung & Phía Tây",
    "DALAT_NORTH": "Langbiang & Phía Bắc",
    "DALAT_SOUTH": "Đèo Prenn & Phía Nam",
    "DALAT_SUBURB": "Đồi thông & Ngoại ô",
    "CENTER": "Khu vực Trung tâm",
    "SECTOR_NE": "Khu vực Đông Bắc",
    "SECTOR_SE": "Khu vực Đông Nam",
    "SECTOR_SW": "Khu vực Tây Nam",
    "SECTOR_NW": "Khu vực Tây Bắc",
}


def _place_zone_key(place: dict[str, Any], center_lat: float, center_lng: float) -> str:
    # Honor database `zone_id` directly for accurate geospatial corridor clustering
    raw_zone = str(place.get("zone_id") or "").strip().lower()
    if raw_zone:
        mapped = loc_meta.ZONE_ID_TO_LEGACY_AREA.get(raw_zone)
        if mapped and mapped != "DALAT_SUBURB":
            return mapped
        if raw_zone != "suburb_hills":
            return raw_zone.upper()
    area = str(place.get("area") or "").upper()
    if area.startswith("DALAT_") and area != "DALAT_SUBURB":
        return area
    dist = tstore.haversine_km(center_lat, center_lng, float(place["lat"]), float(place["lng"]))
    if dist <= 3.0:
        return "DALAT_CENTER" if area.startswith("DALAT") else "CENTER"
    angle = math.degrees(math.atan2(float(place["lat"]) - center_lat, float(place["lng"]) - center_lng))
    if 0 <= angle < 90:
        return "SECTOR_NE"
    if -90 <= angle < 0:
        return "SECTOR_SE"
    if -180 <= angle < -90:
        return "SECTOR_SW"
    return "SECTOR_NW"


def _zones_conflict(zone_a: str, zone_b: str) -> bool:
    pair = {zone_a, zone_b}
    return pair in (
        {"DALAT_CAUDAT", "DALAT_TANUNG"},
        {"DALAT_CAUDAT", "DALAT_NORTH"},
        {"DALAT_NORTH", "DALAT_SOUTH"},
        {"DALAT_NORTH", "DALAT_TUYENLAM"},
        {"SECTOR_NE", "SECTOR_SW"},
        {"SECTOR_NW", "SECTOR_SE"},
    )


# ==================== REALISTIC DAY SCHEDULER & OSRM ORDERING ====================


def _two_opt_indices(start_idx: int, mid_indices: list[int], end_idx: int, dur_mat: list[list[int]]) -> list[int]:
    if len(mid_indices) <= 1:
        return list(mid_indices)

    def path_cost(seq: list[int]) -> int:
        cost = dur_mat[start_idx][seq[0]]
        for a, b in zip(seq, seq[1:]):
            cost += dur_mat[a][b]
        cost += dur_mat[seq[-1]][end_idx]
        return cost

    if len(mid_indices) <= 6:
        best = min(itertools.permutations(mid_indices), key=lambda p: path_cost(list(p)))
        return list(best)

    seq = list(mid_indices)
    improved = True
    while improved:
        improved = False
        best_c = path_cost(seq)
        for i in range(len(seq) - 1):
            for j in range(i + 1, len(seq)):
                cand = seq[:i] + list(reversed(seq[i : j + 1])) + seq[j + 1 :]
                c = path_cost(cand)
                if c + 1 < best_c:
                    seq = cand
                    best_c = c
                    improved = True
                    break
            if improved:
                break
    return seq


def _build_slot_schedule(
    *,
    ordered_places: list[dict[str, Any]],
    anchor_lat: float,
    anchor_lng: float,
    day_start_m: int,
    day_end_m: int,
    transport_mode: str,
    pinned_milestones: list[dict[str, Any]] | None = None,
    prefer_evening_start_m: int = 18 * 60,
    slot_roles: dict[str, str] | None = None,
    pinned_ids: set[str] | None = None,
    place_notes: dict[str, str] | None = None,
    suggested_durations: dict[str, int] | None = None,
    min_rest_buffer_min: int = 0,
    duration_scale: float = 1.0,
    peak_heat_risk: bool = False,
    allow_sunrise: bool = True,
    force_pinned: bool = False,
) -> list[dict[str, Any]]:
    """Lay out ordered places + optional fixed check-in/check-out milestones into a
    strictly non-overlapping, opening-hours-valid timeline honoring recommended visit times,
    midday peak-heat avoidance, and user-profile rest pacing.
    """
    milestones = sorted(copy.deepcopy(pinned_milestones or []), key=lambda x: to_min(x["start_time"]))
    if not ordered_places:
        return milestones

    roles_map = slot_roles or {}
    pinned_set = pinned_ids or set()
    notes_map = place_notes or {}
    dur_map = suggested_durations or {}

    coords: list[tuple[float, float]] = [(anchor_lat, anchor_lng)]
    for p in ordered_places:
        coords.append((float(p["lat"]), float(p["lng"])))
    _, dur_mat = ext.fetch_osrm_duration_matrix(coords, transport_mode)

    # Allow dawn sunrise stops (especially `sunset_sunrise_dependent=True`) to pin strictly to 05:00-06:00
    # Respect Rule 4 (Sleep Debt Guard): when allow_sunrise=False and day_start_m > 09:30, do not pull back to 05:00
    first_pid = str(ordered_places[0].get("place_id") or "")
    first_role = roles_map.get(first_pid, "")
    first_celestial = ai_planner.celestial_pin_window(ordered_places[0])
    effective_day_start = day_start_m
    if (allow_sunrise or (first_pid in pinned_set and day_start_m <= to_min("09:30"))) and (
        first_role == "SUNRISE"
        or first_celestial == "sunrise"
        or (ai_planner.is_sunrise_spot(ordered_places[0]) and day_start_m <= to_min("09:30"))
    ):
        first_open, _ = open_close_minutes(ordered_places[0])
        if first_open <= to_min("06:30"):
            dawn_target = to_min("05:00") if first_celestial in ("sunrise", "both") else to_min("05:30")
            effective_day_start = min(day_start_m, max(first_open, dawn_target))

    scheduled: list[dict[str, Any]] = []
    scheduled_nightlife_bars = 0
    scheduled_main_meals: set[str] = set()
    last_main_meal_end_m: int | None = None
    scheduled_snacks = 0
    cursor = effective_day_start
    prev_idx = 0
    prev_lat, prev_lng = anchor_lat, anchor_lng
    ms_ptr = 0

    def _flush_due_milestones(next_earliest: int) -> None:
        nonlocal cursor, prev_lat, prev_lng, ms_ptr, last_main_meal_end_m
        while ms_ptr < len(milestones):
            ms = milestones[ms_ptr]
            ms_start = to_min(ms["start_time"])
            ms_end = to_min(ms["end_time"])
            if ms_start <= next_earliest:
                scheduled.append(ms)
                cursor = max(cursor, ms_end)
                if ms.get("lat") is not None and ms.get("lng") is not None:
                    prev_lat, prev_lng = float(ms["lat"]), float(ms["lng"])
                # Sync en-route corridor meals so destination scheduling never adds a duplicate lunch/dinner
                if ms.get("item_type") == "FOOD" or _is_corridor_dining_place(
                    {"name": ms.get("title") or "", "category": ms.get("item_type") or ""}
                ):
                    ms_slot = (
                        "BREAKFAST" if ms_start < to_min("10:00")
                        else ("LUNCH" if ms_start < to_min("14:30") else "DINNER")
                    )
                    scheduled_main_meals.add(ms_slot)
                    last_main_meal_end_m = max(last_main_meal_end_m or 0, ms_end)
                ms_ptr += 1
            else:
                break

    for pos, place in enumerate(ordered_places):
        p_idx = pos + 1
        pid = str(place.get("place_id") or "")
        role = roles_map.get(pid, "")
        is_pinned = pid in pinned_set
        is_bar = ai_planner.is_nightlife_bar(place)
        if is_bar:
            if scheduled_nightlife_bars >= 1:
                continue
            role = "LATE_NIGHT"
        elif place.get("category") == "CAFE" and not is_pinned:
            # Defense-in-depth: never emit back-to-back unpinned cafes if an intermediate stop was skipped
            prev_real = next(
                (it for it in reversed(scheduled) if it["item_type"] not in ("STAY", "TRANSPORT", "NOTE")),
                None,
            )
            if (
                prev_real is not None
                and prev_real["item_type"] == "CAFE"
                and not ai_planner.is_nightlife_bar({"name": prev_real["title"], "category": "CAFE"})
            ):
                continue
        open_m, close_m = open_close_minutes(place)
        dur_prof = ai_planner.classify_duration_profile(place)
        dur = ai_planner.estimate_visit_duration_minutes(
            place,
            duration_scale=(1.0 if force_pinned and is_pinned else duration_scale),
            suggested_duration_min=dur_map.get(pid),
        )

        # Compute realistic travel time + profile-calibrated rest buffer between stops
        _, est_t = tstore.estimate_travel_minutes(prev_lat, prev_lng, float(place["lat"]), float(place["lng"]), transport_mode)
        t_min = dur_mat[prev_idx][p_idx] if prev_idx == pos else est_t
        t_min = max(5, min(90, t_min))
        rest_buf = 0 if (pos == 0 or (force_pinned and is_pinned)) else max(0, min(20, int(min_rest_buffer_min)))
        leg_lead = t_min + rest_buf

        is_snack = _is_dessert_or_snack(place) or role == "SNACK"
        is_main_meal = place["category"] == "FOOD" and not is_snack
        if is_snack and not is_pinned and scheduled_snacks >= 1:
            continue

        if not role and is_snack:
            role = "SNACK"
        elif not role and is_main_meal:
            roles = ai_planner.infer_meal_roles(place)
            if "BREAKFAST" in roles and "BREAKFAST" not in scheduled_main_meals and cursor + leg_lead <= to_min("09:00"):
                role = "BREAKFAST"
            elif "LUNCH" in roles and "LUNCH" not in scheduled_main_meals and cursor + leg_lead <= to_min("12:30"):
                role = "LUNCH"
            elif "DINNER" in roles and "DINNER" not in scheduled_main_meals and day_end_m >= to_min("19:00"):
                role = "DINNER"
            elif "LUNCH" in roles and "LUNCH" not in scheduled_main_meals:
                role = "LUNCH"
            elif "DINNER" in roles and "DINNER" not in scheduled_main_meals:
                role = "DINNER"
            elif "BREAKFAST" in roles and "BREAKFAST" not in scheduled_main_meals:
                role = "BREAKFAST"
        elif not role and ai_planner.is_night_spot(place) and day_end_m >= to_min("19:00"):
            role = "EVENING"
        elif not role and ai_planner.is_sunset_spot(place) and day_end_m >= to_min("16:30"):
            role = "SUNSET"

        # Hard guard: never schedule duplicate unpinned main-meal slots (e.g. two lunches) on the same day
        if is_main_meal and not is_pinned and role in ("BREAKFAST", "LUNCH", "DINNER") and role in scheduled_main_meals:
            continue

        # Set contextual start floors honoring standard biological meal times, peak-heat avoidance, and night markets
        meal_windows = {"BREAKFAST": ("07:00", "09:30"), "LUNCH": ("11:15", "13:30"), "DINNER": ("18:00", "20:15")}
        natural_floor = open_m
        is_last = pos == len(ordered_places) - 1
        is_dinner_slot = (
            role == "DINNER"
            or (
                not role
                and place["category"] == "FOOD"
                and _is_evening_dinner(place)
                and day_end_m >= to_min("19:00")
                and (is_last or cursor >= to_min("14:30"))
            )
        )
        celestial_win = ai_planner.celestial_pin_window(place)
        if role == "SUNRISE":
            dawn_floor = to_min("05:00") if celestial_win in ("sunrise", "both") else to_min("05:30")
            natural_floor = max(open_m, dawn_floor)
        elif role == "BREAKFAST":
            natural_floor = max(open_m, to_min("07:00"))
        elif is_dinner_slot:
            natural_floor = max(open_m, to_min("18:00"), prefer_evening_start_m)
            role = "DINNER"
        elif role == "LATE_NIGHT" or is_bar:
            role = "LATE_NIGHT"
            # Cocktail bars / speakeasies / nightlife venues belong strictly in late evening (22:00–00:00)
            if close_m >= to_min("23:30"):
                natural_floor = max(open_m, to_min("22:00"))
            elif close_m >= to_min("22:30"):
                natural_floor = max(open_m, min(to_min("22:00"), close_m - dur), to_min("21:00"))
            else:
                natural_floor = max(open_m, close_m - dur)
        elif role == "EVENING":
            evening_floor = to_min("19:00") if (day_end_m >= to_min("20:30") and pos > 0) else to_min("18:30")
            natural_floor = max(open_m, evening_floor)
        elif role == "SUNSET":
            if celestial_win in ("sunset", "both") and close_m >= to_min("17:30") and day_end_m >= to_min("17:45"):
                # Strictly pin sunset-dependent spots to the golden-hour timeframe (16:45-18:00)
                sunset_start = min(to_min("17:00"), max(open_m, close_m - min(dur, 60)))
                natural_floor = max(open_m, to_min("16:45"), sunset_start)
            else:
                natural_floor = max(open_m, min(to_min("16:15"), max(to_min("15:15"), cursor + leg_lead)))
        elif role == "MIDDAY_INDOOR":
            natural_floor = max(open_m, min(to_min("13:15"), max(to_min("11:45"), cursor + leg_lead)))
        elif role == "LUNCH" or (
            not role
            and is_main_meal
            and _is_savory_lunch(place)
            and to_min("10:00") <= cursor <= to_min("13:15")
        ):
            # Standard biological lunch window: >= 11:30 on normal days (>= 11:15 on tight early departures)
            lunch_floor = to_min("11:30") if day_end_m >= to_min("13:30") else to_min("11:15")
            if last_main_meal_end_m is not None and "BREAKFAST" in scheduled_main_meals:
                # Keep natural digestion gap (>= 2.5h) after breakfast before lunch
                lunch_floor = max(lunch_floor, min(to_min("13:00"), last_main_meal_end_m + 150))
            natural_floor = max(open_m, lunch_floor)
            role = "LUNCH"
        elif is_snack or role == "SNACK":
            role = "SNACK" if role != "EVENING" else role
            if scheduled_snacks == 0:
                if day_end_m >= to_min("15:30") and close_m >= to_min("15:30"):
                    snack_floor = to_min("15:00")
                    if last_main_meal_end_m is not None:
                        if last_main_meal_end_m >= to_min("18:00"):
                            max_feasible = max(open_m, min(close_m, day_end_m) - dur)
                            snack_floor = min(last_main_meal_end_m + 90, max(last_main_meal_end_m + 60, max_feasible))
                        else:
                            snack_floor = max(to_min("14:30"), last_main_meal_end_m + 90)
                    natural_floor = max(open_m, snack_floor)
                else:
                    snack_floor = (last_main_meal_end_m + 90) if last_main_meal_end_m is not None else open_m
                    natural_floor = max(open_m, min(snack_floor, max(open_m, day_end_m - dur)))
            else:
                # Separate a 2nd user-pinned snack into late evening (>= 20:00) when open & within day window
                if close_m >= to_min("20:45") and day_end_m >= to_min("20:45"):
                    natural_floor = max(open_m, to_min("20:00"))
                else:
                    natural_floor = max(open_m, cursor + leg_lead)
        elif role == "AFTERNOON_SIGHT":
            # Avoid 11:30-14:30 peak heat for sun-exposed outdoor sights & early-afternoon dip for HIGH-exertion hikes
            if (
                peak_heat_risk
                and ai_planner.is_heat_sensitive_outdoor(place)
                and close_m >= to_min("16:00")
                and day_end_m >= to_min("16:00")
            ):
                natural_floor = max(open_m, to_min("14:30"))
            elif (
                ai_planner.classify_exertion_level(place) == "HIGH"
                and cursor >= to_min("12:00")
                and cursor <= to_min("13:30")
                and close_m >= to_min("16:30")
                and day_end_m >= to_min("17:00")
            ):
                # Allow a natural post-lunch digestion breather before high-energy physical activity
                natural_floor = max(open_m, min(to_min("14:15"), cursor + leg_lead + 25))
            else:
                natural_floor = max(open_m, to_min("13:30"))
        elif place["category"] in ("SIGHTSEEING", "CAFE") and pos >= 3 and not is_last and cursor < to_min("15:00"):
            natural_floor = max(open_m, min(to_min("15:30"), cursor + leg_lead + 20))

        # Late-night cocktail bars extend the evening window up to 23:55 (leaving room for flexible return-to-stay)
        effective_item_day_end = (
            max(day_end_m, min(close_m, to_min("23:55")))
            if (role == "LATE_NIGHT" and day_end_m >= to_min("19:00"))
            else day_end_m
        )

        # For non-bar pinned stops whose soft role floor would exceed close_m or day_end_m, relax back to real open_m
        if is_pinned and role != "LATE_NIGHT" and natural_floor + 30 > min(close_m, effective_item_day_end + (30 if force_pinned else 0)):
            natural_floor = open_m

        first_arrival = effective_day_start if (pos == 0 and role == "SUNRISE") else (cursor + leg_lead)
        prospective_start = round_up_5(max(first_arrival, natural_floor))
        while ms_ptr < len(milestones):
            next_ms_start = to_min(milestones[ms_ptr]["start_time"])
            if prospective_start + dur + 10 > next_ms_start:
                _flush_due_milestones(next_ms_start)
                _, t_min = tstore.estimate_travel_minutes(prev_lat, prev_lng, float(place["lat"]), float(place["lng"]), transport_mode)
                t_min = max(5, min(90, t_min))
                leg_lead = t_min + rest_buf
                prospective_start = round_up_5(max(cursor + leg_lead, natural_floor))
            else:
                break

        # Prevent awkward > 50 min dead gap before non-dinner/non-evening/non-heat-deferred venues
        heat_deferred = (
            peak_heat_risk
            and ai_planner.is_heat_sensitive_outdoor(place)
            and role in ("AFTERNOON_SIGHT", "SUNSET")
            and prospective_start >= to_min("14:30")
        )
        gap_before = prospective_start - (cursor + t_min)
        if (
            role not in meal_windows
            and role not in ("SUNRISE", "SUNSET", "EVENING", "LATE_NIGHT", "SNACK")
            and not is_snack
            and not heat_deferred
            and gap_before > 50
            and open_m <= cursor + leg_lead + 35
        ):
            pulled = round_up_5(max(open_m, cursor + leg_lead + 15))
            if role == "AFTERNOON_SIGHT" and day_end_m >= to_min("16:00"):
                pulled = max(pulled, to_min("13:05"))
            prospective_start = pulled

        if role in meal_windows and prospective_start > to_min(meal_windows[role][1]):
            if not is_pinned:
                continue

        # Final clock-based duplicate-meal & minimum-gap guard for unpinned main meals
        if is_main_meal and not is_pinned:
            eff_meal_role = (
                role
                if role in ("BREAKFAST", "LUNCH", "DINNER")
                else ("BREAKFAST" if prospective_start < to_min("10:00") else ("LUNCH" if prospective_start < to_min("14:30") else "DINNER"))
            )
            if eff_meal_role in scheduled_main_meals:
                continue
            if last_main_meal_end_m is not None:
                min_gap = 120 if eff_meal_role == "LUNCH" and "BREAKFAST" in scheduled_main_meals else 180
                if (prospective_start - last_main_meal_end_m) < min_gap:
                    continue

        is_quick_stop = int(dur_prof["default_min"]) <= 40
        min_fit = (
            min(dur, 20) if is_quick_stop
            else (min(dur, 25) if (force_pinned and is_pinned) else (min(dur, 30) if is_pinned else min(dur, 35)))
        )
        end_m = prospective_start + dur
        if end_m > close_m:
            earliest_possible = round_up_5(max(open_m, cursor + t_min))
            if (
                role not in ("DINNER", "EVENING", "LATE_NIGHT", "SUNSET")
                and earliest_possible < prospective_start
                and close_m - earliest_possible > close_m - prospective_start
            ):
                prospective_start = max(earliest_possible, round_up_5(close_m - dur))
                end_m = prospective_start + dur
        if end_m > close_m:
            if close_m - prospective_start >= min_fit:
                dur = max(min_fit, round_to_5(close_m - prospective_start))
                if prospective_start + dur > close_m:
                    dur = max(min_fit, close_m - prospective_start)
                end_m = prospective_start + dur
            elif is_pinned and open_m <= cursor + t_min and close_m - (cursor + t_min) >= min_fit:
                prospective_start = round_up_5(max(open_m, cursor + t_min))
                dur = max(min_fit, min(dur, close_m - prospective_start))
                end_m = prospective_start + dur
            else:
                continue

        hard_cap = min(close_m, effective_item_day_end + (0 if role == "LATE_NIGHT" else (30 if is_pinned else 0)))
        if end_m > effective_item_day_end:
            earliest_possible = round_up_5(max(open_m, cursor + t_min))
            if (
                role not in ("DINNER", "EVENING", "LATE_NIGHT", "SUNSET")
                and earliest_possible < prospective_start
                and hard_cap - earliest_possible > hard_cap - prospective_start
            ):
                prospective_start = max(earliest_possible, round_up_5(hard_cap - dur))
                end_m = prospective_start + dur
        if end_m > effective_item_day_end:
            if hard_cap - prospective_start >= min_fit:
                dur = max(min_fit, min(dur, hard_cap - prospective_start))
                end_m = prospective_start + dur
            elif is_pinned and role != "LATE_NIGHT" and open_m <= cursor + t_min and hard_cap - (cursor + t_min) >= min_fit:
                prospective_start = round_up_5(max(open_m, cursor + t_min))
                dur = max(min_fit, min(dur, hard_cap - prospective_start))
                end_m = prospective_start + dur
            else:
                continue

        scheduled.append(
            _place_to_item(
                place,
                start_m=prospective_start,
                duration_min=dur,
                notes=notes_map.get(pid, ""),
            )
        )
        if is_bar:
            scheduled_nightlife_bars += 1
        if is_main_meal:
            committed_meal = (
                role
                if role in ("BREAKFAST", "LUNCH", "DINNER")
                else ("BREAKFAST" if prospective_start < to_min("10:00") else ("LUNCH" if prospective_start < to_min("14:30") else "DINNER"))
            )
            scheduled_main_meals.add(committed_meal)
            last_main_meal_end_m = end_m
        elif is_snack:
            scheduled_snacks += 1
        cursor = end_m
        prev_idx = p_idx
        prev_lat, prev_lng = float(place["lat"]), float(place["lng"])

    # Flush any remaining milestones (e.g. Check-out or Return corridor stops), preserving inter-stop travel gaps
    carry_shift = 0
    while ms_ptr < len(milestones):
        ms = milestones[ms_ptr]
        orig_ms_start = to_min(ms["start_time"]) + carry_shift
        if ms.get("time_locked"):
            if scheduled and to_min(scheduled[-1]["end_time"]) > to_min(ms["start_time"]):
                raise ScheduleConflict(f"Không còn đủ thời gian trước «{ms['title']}».")
            scheduled.append(ms)
            cursor = max(cursor, to_min(ms["end_time"]))
            ms_ptr += 1
            continue
        if orig_ms_start < cursor + 10:
            carry_shift += (cursor + 10) - orig_ms_start
            ms_start = cursor + 10
        else:
            ms_start = orig_ms_start
        if ms_start <= to_min("23:15"):
            dur_ms = int(ms.get("duration_minutes") or 30)
            ms["start_time"] = to_clock(round_to_5(ms_start))
            ms["end_time"] = to_clock(round_to_5(min(to_min("23:45"), ms_start + dur_ms)))
            scheduled.append(ms)
            cursor = to_min(ms["end_time"])
        ms_ptr += 1

    scheduled.sort(key=lambda x: (to_min(x["start_time"]), x["title"]))
    return scheduled


def _pick_day_places(
    *,
    day_kind: str,  # "SINGLE" | "ARRIVAL" | "FULL" | "DEPARTURE"
    zone_key: str,
    pool: list[dict[str, Any]],
    used_ids: set[str],
    must_queue: list[dict[str, Any]],
    interests: set[str],
    stay_coords: tuple[float, float],
    center_coords: tuple[float, float],
    pace: str,
    rain_risk: bool,
    remaining_activity_budget: int | None,
    remaining_days: int,
    arrival_m: int,
    departure_m: int,
    rng: random.Random,
    travel_group: str = "SOLO",
    temp_max_c: float = 26.0,
    profile_ctx: dict[str, Any] | None = None,
    existing_day_pins: list[dict[str, Any]] | None = None,
    existing_roles: dict[str, str] | None = None,
    afternoon_rain_risk: bool = False,
    block_early_morning: bool = False,
    prefer_peaceful_nature_morning: bool = False,
) -> list[dict[str, Any]]:
    """Select a realistic, cohesive, context-aware & profile-feasible set of stops for one day."""
    expanded_interests = ai_planner.expand_interests(interests)
    wants_cafe = bool(expanded_interests & {"cafe", "coffee", "relax", "chill"})
    wants_nightlife = bool(expanded_interests & {"nightlife", "night_market", "street_food"})
    allow_sunrise = (False if block_early_morning else (True if not profile_ctx else bool(profile_ctx.get("allow_sunrise", True))))
    allow_late_night = True if not profile_ctx else bool(profile_ctx.get("allow_late_night", True))
    wants_sunrise = (not block_early_morning) and allow_sunrise and bool(expanded_interests & {"cloud_hunting", "sunrise"})
    peak_heat_risk = temp_max_c >= 29.0
    max_full = int((profile_ctx or {}).get("max_stops_full_day") or {"RELAXED": 5, "BALANCED": 6, "PACKED": 7}[pace])
    light_profile = bool(profile_ctx and (profile_ctx.get("fitness_level") == "LIGHT" or profile_ctx.get("children", 0) > 0))

    target_count = {
        "SINGLE": max(3, min(max_full, {"RELAXED": 4, "BALANCED": 5, "PACKED": 6}[pace])),
        "FULL": max_full,
        "ARRIVAL": (
            2 if arrival_m >= to_min("15:30")
            else (3 if (arrival_m >= to_min("12:30") or light_profile) else 4)
        ),
        "DEPARTURE": (
            1 if departure_m <= to_min("11:30")
            else (2 if (departure_m <= to_min("14:30") or light_profile) else 3)
        ),
    }[day_kind]

    existing_pins = list(existing_day_pins or [])
    chosen: list[dict[str, Any]] = []
    per_day_budget = (
        int(remaining_activity_budget / max(1, remaining_days))
        if remaining_activity_budget is not None
        else None
    )
    day_spent = sum(avg_price(p) for p in existing_pins)
    pin_slots_taken = len(existing_pins)

    # Pull must-includes compatible with this day's zone (force-fit remaining on last day)
    kept_must: list[dict[str, Any]] = []
    for mp in must_queue:
        if mp["place_id"] in used_ids:
            continue
        mp_zone = _place_zone_key(mp, center_coords[0], center_coords[1])
        can_place = (not _zones_conflict(zone_key, mp_zone)) or remaining_days <= 1
        if len(chosen) + pin_slots_taken < max(2, target_count - 1) and can_place:
            chosen.append(mp)
            used_ids.add(mp["place_id"])
            day_spent += avg_price(mp)
        else:
            kept_must.append(mp)
    must_queue[:] = kept_must

    def take(
        category: str,
        *,
        slot: str,  # "SUNRISE" | "MORNING" | "LUNCH" | "MIDDAY_INDOOR" | "AFTERNOON" | "SUNSET" | "DINNER" | "EVENING"
        prefer_indoor: bool = False,
        anchor: tuple[float, float] = stay_coords,
    ) -> dict[str, Any] | None:
        nonlocal day_spent
        cands = [
            p for p in pool
            if p["place_id"] not in used_ids
            and p["category"] == category
            and not _zones_conflict(zone_key, _place_zone_key(p, center_coords[0], center_coords[1]))
        ]
        # Never schedule cocktail bars / late-night venues in daytime slots, and strictly max 1 bar per night
        day_so_far = [*existing_pins, *chosen]
        day_has_bar = any(ai_planner.is_nightlife_bar(p) for p in day_so_far)
        day_cafe_count = sum(
            1 for p in day_so_far
            if p.get("category") == "CAFE" and not ai_planner.is_nightlife_bar(p)
        )
        # Prevent cafe monotony: cap non-bar cafes to <= 1 per day (<= 2 only on PACKED full days if user wants coffee)
        max_day_cafes = 2 if (wants_cafe and pace == "PACKED" and day_kind == "FULL") else 1
        if category == "CAFE" and slot != "LATE_NIGHT" and day_cafe_count >= max_day_cafes:
            return None

        no_alcohol = bool(profile_ctx and (profile_ctx.get("dietary_flags") or {}).get("no_alcohol"))
        allow_bar_slot = (
            slot == "LATE_NIGHT"
            and allow_late_night
            and not day_has_bar
            and not no_alcohol
            and travel_group != "FAMILY"
            and day_kind != "DEPARTURE"
        )
        if slot == "LATE_NIGHT":
            if not allow_bar_slot:
                return None
            cands = [p for p in cands if ai_planner.is_nightlife_bar(p) and open_close_minutes(p)[1] >= to_min("22:30")]
        else:
            cands = [p for p in cands if not ai_planner.is_nightlife_bar(p)]
        if not cands:
            return None

        # Profile physical feasibility, elevation steepness, rain-friendly & solo night-safety guardrails
        if profile_ctx or travel_group == "SOLO":
            safe_cands = list(cands)
            raw_notes_low = ai_planner._norm_notes(str((profile_ctx or {}).get("raw_notes") or ""))
            walk_or_cycle = any(k in raw_notes_low for k in ("di bo", "walking", "xe dap", "cycling", "dap xe", "walk"))
            if profile_ctx and not profile_ctx.get("allow_steep_pass", True):
                no_steep = [
                    p for p in safe_cands
                    if str(p.get("road_difficulty") or "EASY").upper() != "STEEP_PASS"
                    and ai_planner.elevation_level(p) < 5
                ]
                if no_steep:
                    safe_cands = no_steep
            if (walk_or_cycle or (profile_ctx and profile_ctx.get("fitness_level") == "LIGHT")):
                gentle_elev = [p for p in safe_cands if ai_planner.elevation_level(p) <= 3]
                if gentle_elev:
                    safe_cands = gentle_elev
            if profile_ctx and profile_ctx.get("avoid_high_exertion", False):
                gentle = [p for p in safe_cands if ai_planner.classify_exertion_level(p) != "HIGH"]
                if gentle:
                    safe_cands = gentle
            if slot in ("DINNER", "EVENING", "LATE_NIGHT"):
                if travel_group == "SOLO":
                    night_safe = [p for p in safe_cands if ai_planner.night_safety_level(p) >= 3]
                    if night_safe:
                        safe_cands = night_safe
                if profile_ctx and profile_ctx.get("avoid_night_riding", False):
                    max_ev_km = float(profile_ctx.get("max_evening_radius_km") or 4.0)
                    near_stay = [
                        p for p in safe_cands
                        if tstore.haversine_km(stay_coords[0], stay_coords[1], float(p["lat"]), float(p["lng"])) <= max_ev_km
                    ]
                    if near_stay:
                        safe_cands = near_stay
            cands = safe_cands

        # Automatic forecast afternoon-rain pivot: prefer rain_friendly=True venues in rainy afternoon slots
        if (afternoon_rain_risk or rain_risk) and slot in ("AFTERNOON_DIP", "MIDDAY_INDOOR", "AFTERNOON", "SUNSET"):
            rf_cands = [p for p in cands if ai_planner.is_rain_friendly(p)]
            if rf_cands:
                cands = rf_cands

        # Rule 4 (Sleep Debt Guard): strictly block all `early_morning` venues on Day N+1 after late nightlife
        if block_early_morning:
            non_early = [p for p in cands if not sm.place_has_early_morning_tag(p)]
            if non_early:
                cands = non_early
            elif slot == "SUNRISE":
                return None

        # Rule 3 (Post-Lunch Dip 13:00-15:00): prioritize `is_post_lunch_friendly == True`
        if slot in ("AFTERNOON_DIP", "MIDDAY_INDOOR"):
            pl_cands = [p for p in cands if sm.place_is_post_lunch_friendly(p)]
            if pl_cands:
                cands = pl_cands

        # Slot-specific opening-hour, heat-avoidance, biological dip & circadian filtering
        if slot == "SUNRISE":
            filtered = [p for p in cands if ai_planner.is_sunrise_spot(p) and open_close_minutes(p)[0] <= to_min("06:30")]
        elif slot == "MORNING":
            filtered = [
                p for p in cands
                if open_close_minutes(p)[0] <= to_min("09:00")
                and open_close_minutes(p)[1] >= to_min("11:00")
                and not _is_dessert_or_snack(p)
                and not ai_planner.is_night_spot(p)
                and (category != "FOOD" or _is_morning_breakfast(p))
            ]
        elif slot == "LUNCH":
            filtered = [p for p in cands if _is_savory_lunch(p)]
        elif slot == "AFTERNOON_DIP":
            # Natural post-lunch energy dip (13:00–15:15): prioritize light, restorative, non-strenuous stops
            filtered = [
                p for p in cands
                if open_close_minutes(p)[0] <= to_min("13:30")
                and open_close_minutes(p)[1] >= to_min("15:00")
                and ai_planner.classify_exertion_level(p) == "LOW"
                and not ai_planner.is_night_spot(p)
                and not ai_planner.is_sunrise_spot(p)
                and not _is_evening_dinner(p)
                and (not peak_heat_risk or p.get("environment") == "INDOOR" or not ai_planner.is_heat_sensitive_outdoor(p))
            ]
            if not filtered:
                filtered = [
                    p for p in cands
                    if open_close_minutes(p)[0] <= to_min("13:30")
                    and open_close_minutes(p)[1] >= to_min("15:00")
                    and ai_planner.classify_exertion_level(p) != "HIGH"
                    and not ai_planner.is_night_spot(p)
                    and not ai_planner.is_sunrise_spot(p)
                ]
        elif slot == "MIDDAY_INDOOR":
            filtered = [
                p for p in cands
                if open_close_minutes(p)[0] <= to_min("13:00")
                and open_close_minutes(p)[1] >= to_min("15:00")
                and p.get("environment") == "INDOOR"
                and ai_planner.classify_exertion_level(p) != "HIGH"
                and not ai_planner.is_night_spot(p)
                and not ai_planner.is_sunrise_spot(p)
                and not _is_evening_dinner(p)
            ]
            if not filtered:
                filtered = [
                    p for p in cands
                    if open_close_minutes(p)[0] <= to_min("13:00")
                    and open_close_minutes(p)[1] >= to_min("15:00")
                    and not ai_planner.is_heat_sensitive_outdoor(p)
                    and not ai_planner.is_night_spot(p)
                ]
        elif slot == "SUNSET":
            filtered = [
                p for p in cands
                if open_close_minutes(p)[0] <= to_min("16:00")
                and open_close_minutes(p)[1] >= to_min("17:30")
                and not ai_planner.is_nightlife_bar(p)
                and (ai_planner.is_sunset_spot(p) or "SUNSET" in ai_planner.infer_ideal_slots(p))
            ]
            if not filtered:
                filtered = [
                    p for p in cands
                    if open_close_minutes(p)[0] <= to_min("15:30")
                    and open_close_minutes(p)[1] >= to_min("17:30")
                    and not _is_evening_dinner(p)
                    and not ai_planner.is_sunrise_spot(p)
                    and not ai_planner.is_nightlife_bar(p)
                ]
        elif slot == "AFTERNOON":
            filtered = [
                p for p in cands
                if open_close_minutes(p)[0] <= to_min("14:30")
                and open_close_minutes(p)[1] >= to_min("16:30")
                and not _is_evening_dinner(p)
                and not ai_planner.is_sunrise_spot(p)
                and not ai_planner.is_night_spot(p)
            ]
        elif slot == "DINNER":
            filtered = [p for p in cands if _is_evening_dinner(p)]
        elif slot == "LATE_NIGHT":
            filtered = [p for p in cands if ai_planner.is_nightlife_bar(p) and open_close_minutes(p)[1] >= to_min("22:30")]
        else:  # EVENING
            filtered = [
                p for p in cands
                if open_close_minutes(p)[1] >= to_min("20:30")
                and not ai_planner.is_nightlife_bar(p)
                and (ai_planner.is_night_spot(p) or "NIGHT" in ai_planner.infer_ideal_slots(p))
            ]
            if not filtered:
                filtered = [
                    p for p in cands
                    if open_close_minutes(p)[1] >= to_min("20:30")
                    and not ai_planner.is_sunrise_spot(p)
                    and not ai_planner.is_nightlife_bar(p)
                ]
        cands = filtered or cands

        remaining_slots = max(1, target_count - (len(chosen) + pin_slots_taken))
        slot_cap = (
            max(60_000, int((per_day_budget - day_spent) / remaining_slots * 1.4))
            if per_day_budget is not None
            else None
        )
        already_high_exertion = sum(
            1 for p in day_so_far if ai_planner.classify_exertion_level(p) == "HIGH"
        )
        arch_counts: dict[str, int] = {}
        seen_cuisines: set[str] = set()
        for p_done in day_so_far:
            a_done = ai_planner.classify_activity_archetype(p_done)
            arch_counts[a_done] = arch_counts.get(a_done, 0) + 1
            if ai_planner.is_main_meal_food(p_done):
                cf_done = ai_planner.classify_cuisine_family(p_done)
                if cf_done not in ("OTHER", "SNACK"):
                    seen_cuisines.add(cf_done)
        last_arch = ai_planner.classify_activity_archetype(day_so_far[-1]) if day_so_far else ""

        def score(p: dict[str, Any]) -> tuple[int, int, int, float]:
            pz = _place_zone_key(p, center_coords[0], center_coords[1])
            same_zone = 1 if (pz == zone_key or (slot in ("DINNER", "EVENING") and pz in ("DALAT_CENTER", "CENTER"))) else 0
            fits_budget = 1 if (slot_cap is None or avg_price(p) <= slot_cap) else 0
            indoor_hit = 1 if (prefer_indoor and p.get("environment") == "INDOOR") else 0
            place_tags = {str(x).lower() for x in (p.get("interests") or [])} | {
                str(x).lower() for x in (p.get("vibe_tags") or [])
            }
            interest_hits = len(expanded_interests.intersection(place_tags))
            group_bonus = ai_planner.group_affinity_score(p, travel_group)
            profile_bonus = ai_planner.profile_place_affinity(p, profile_ctx, stay_coords=stay_coords)
            # Context-aware recommended visit-time & rain-tolerance bonus
            visit_bonus = 0.0
            r_tol = ai_planner.rain_tolerance(p)
            if (afternoon_rain_risk or rain_risk) and slot in ("AFTERNOON_DIP", "MIDDAY_INDOOR", "AFTERNOON", "SUNSET"):
                visit_bonus += (r_tol - 0.45) * 1.4
            if slot == "MORNING" and peak_heat_risk and ai_planner.is_heat_sensitive_outdoor(p):
                visit_bonus += 0.45
            elif slot == "MIDDAY_INDOOR" and (p.get("environment") == "INDOOR" or ai_planner.is_rain_friendly(p)):
                visit_bonus += 0.75
            elif slot == "MIDDAY_INDOOR" and ai_planner.is_heat_sensitive_outdoor(p):
                visit_bonus -= 1.2
            elif slot == "SUNSET" and ai_planner.is_sunset_spot(p):
                visit_bonus += 0.7
            elif slot == "EVENING" and ai_planner.is_night_spot(p):
                visit_bonus += 0.9

            # Activity Variation: reward fresh archetypes & penalize repeating the same experience type or cuisine in one day
            p_arch = ai_planner.classify_activity_archetype(p)
            diversity_delta = 0.0
            if p_arch != "DINING":
                seen_n = arch_counts.get(p_arch, 0)
                if seen_n == 0:
                    diversity_delta += 0.65
                elif seen_n == 1:
                    diversity_delta -= 1.35
                else:
                    diversity_delta -= 3.20
                if last_arch and p_arch == last_arch:
                    diversity_delta -= 0.85
            elif ai_planner.is_main_meal_food(p):
                p_cuisine = ai_planner.classify_cuisine_family(p)
                if p_cuisine not in ("OTHER", "SNACK"):
                    if p_cuisine in seen_cuisines:
                        diversity_delta -= 2.40
                    else:
                        diversity_delta += 0.40

            # Human Biological Rhythms & State Machine Rules (Post-Lunch Dip + Social Battery Balance)
            p_exert = ai_planner.classify_exertion_level(p)
            p_relax = ai_planner.is_relaxing_recovery_stop(p)
            p_vibe = sm.place_vibe_tag(p)
            bio_delta = 0.0
            if slot in ("AFTERNOON_DIP", "MIDDAY_INDOOR"):
                if sm.place_is_post_lunch_friendly(p):
                    bio_delta += 1.25
                if p_exert == "LOW" or p_relax:
                    bio_delta += 1.05
                elif p_exert == "HIGH":
                    bio_delta -= 2.60
            elif slot == "MORNING":
                if prefer_peaceful_nature_morning:
                    # Rule 5 (Social Battery Balance): previous crowded night -> boost peaceful/nature morning
                    if p_vibe in ("peaceful", "nature"):
                        bio_delta += 1.65
                    elif p_vibe in ("crowded", "loud_club"):
                        bio_delta -= 1.50
                if not rain_risk and not (profile_ctx and profile_ctx.get("avoid_high_exertion")):
                    if already_high_exertion == 0 and p_exert == "HIGH":
                        bio_delta += 0.30
            if already_high_exertion >= 1 and p_exert == "HIGH":
                bio_delta -= 1.85 if already_high_exertion == 1 else 3.60
            elif already_high_exertion >= 1 and p_relax and slot not in ("LUNCH", "DINNER"):
                bio_delta += 0.55

            dist_km = tstore.haversine_km(anchor[0], anchor[1], float(p["lat"]), float(p["lng"]))
            return (
                fits_budget,
                same_zone,
                indoor_hit,
                float(p.get("rating", 4.5))
                + interest_hits * 0.55
                + group_bonus
                + profile_bonus
                + visit_bonus
                + diversity_delta
                + bio_delta
                - dist_km * 0.08
                - avg_price(p) / 400_000.0,
            )

        cands.sort(key=score, reverse=True)
        top_n = cands[:3]
        pick = rng.choice(top_n) if len(top_n) > 1 and score(top_n[0])[:2] == score(top_n[1])[:2] else top_n[0]
        used_ids.add(pick["place_id"])
        day_spent += avg_price(pick)
        return pick

    # Determine adaptive slot blueprint honoring activity variation, natural post-lunch dip & climate
    existing_all = [*existing_pins, *chosen]
    ex_roles = existing_roles or {}
    have_lunch = any(
        (ex_roles[p["place_id"]] == "LUNCH")
        if p["place_id"] in ex_roles
        else _is_savory_lunch(p)
        for p in existing_all
    )
    have_dinner = any(
        (ex_roles[p["place_id"]] == "DINNER")
        if p["place_id"] in ex_roles
        else _is_evening_dinner(p)
        for p in existing_all
    )
    have_evening = any(ai_planner.is_night_spot(p) and not ai_planner.is_nightlife_bar(p) for p in existing_all)
    have_bar = any(ai_planner.is_nightlife_bar(p) for p in existing_all)
    have_cafe = any(p.get("category") == "CAFE" and not ai_planner.is_nightlife_bar(p) for p in existing_all)

    # Early-afternoon biological dip (13:00–15:15): restorative cafe / wellness / calm indoor cultural stop
    eff_pm_rain = afternoon_rain_risk or rain_risk
    midday_dip_slot = (
        ("SIGHTSEEING", "MIDDAY_INDOOR", True)
        if (peak_heat_risk or eff_pm_rain)
        else (("SIGHTSEEING", "AFTERNOON_DIP", False) if have_cafe else ("CAFE", "AFTERNOON_DIP", False))
    )
    # Late-afternoon second wind (15:15–17:45): contrasting scenic/sunset sightseeing (rain-friendly if afternoon rains!)
    late_afternoon_slot = (
        ("SIGHTSEEING", "SUNSET", False)
        if not eff_pm_rain
        else ("SIGHTSEEING", "MIDDAY_INDOOR", True)
    )

    if day_kind == "ARRIVAL":
        if arrival_m <= to_min("12:00"):
            blueprint = [
                ("FOOD", "LUNCH", False),
                midday_dip_slot,
                late_afternoon_slot,
                ("FOOD", "DINNER", True),
            ]
        elif arrival_m <= to_min("15:30"):
            blueprint = [
                late_afternoon_slot,
                ("CAFE", "AFTERNOON_DIP", rain_risk),
                ("FOOD", "DINNER", True),
            ]
        else:
            blueprint = [
                ("FOOD", "DINNER", True),
                ("SIGHTSEEING" if (wants_nightlife and allow_late_night) else "CAFE", "EVENING", True),
            ]
    elif day_kind == "DEPARTURE":
        if departure_m <= to_min("11:30"):
            blueprint = [("CAFE" if wants_cafe else "SIGHTSEEING", "MORNING", False)]
        elif departure_m <= to_min("14:30"):
            blueprint = [
                ("SIGHTSEEING", "MORNING", False),
                ("FOOD", "LUNCH", False),
            ]
        else:
            blueprint = [
                ("SIGHTSEEING", "MORNING", False),
                ("FOOD", "LUNCH", False),
                ("CAFE", "MIDDAY_INDOOR" if (peak_heat_risk or rain_risk) else "AFTERNOON_DIP", rain_risk or peak_heat_risk),
            ]
    else:
        # FULL or SINGLE day — biologically paced cadence:
        # Morning Peak -> Biological Lunch -> Restorative Afternoon Dip -> Late-Afternoon Second Wind -> Dinner -> Optional Evening
        first_slot = (
            ("SIGHTSEEING", "SUNRISE", False)
            if (wants_sunrise and not rain_risk and day_kind == "FULL")
            else ("SIGHTSEEING", "MORNING", False)
        )
        evening_slot = ("SIGHTSEEING", "EVENING", False) if (wants_nightlife and allow_late_night) else None

        if pace == "RELAXED" or max_full <= 4:
            blueprint = [
                first_slot,
                ("FOOD", "LUNCH", False),
                midday_dip_slot,
                late_afternoon_slot,
                ("FOOD", "DINNER", True),
            ]
        elif pace == "PACKED" and max_full >= 7:
            blueprint = [
                first_slot,
                ("FOOD", "MORNING", False),
                ("SIGHTSEEING", "MORNING", False),
                ("FOOD", "LUNCH", False),
                midday_dip_slot,
                late_afternoon_slot,
                ("FOOD", "DINNER", True),
            ]
            if evening_slot:
                blueprint.append(evening_slot)
        else:
            if evening_slot and max_full >= 6:
                blueprint = [
                    first_slot,
                    ("FOOD", "LUNCH", False),
                    midday_dip_slot,
                    late_afternoon_slot,
                    ("FOOD", "DINNER", True),
                    evening_slot,
                ]
            else:
                # Pair morning peak with a contrasting cultural/scenic stop, then lunch + post-lunch restorative dip
                blueprint = [
                    first_slot,
                    ("SIGHTSEEING", "MORNING", False),
                    ("FOOD", "LUNCH", False),
                    midday_dip_slot,
                    late_afternoon_slot,
                    ("FOOD", "DINNER", True),
                ]

    for cat, slot, pref_indoor in blueprint:
        if len(chosen) + pin_slots_taken >= target_count:
            break
        if slot == "LUNCH" and have_lunch:
            continue
        if slot == "DINNER" and have_dinner:
            continue
        if slot == "EVENING" and (have_evening or not allow_late_night):
            continue
        if slot == "LATE_NIGHT" and (have_bar or not allow_late_night):
            continue
        anchor = (float(chosen[-1]["lat"]), float(chosen[-1]["lng"])) if chosen else stay_coords
        picked = take(cat, slot=slot, prefer_indoor=pref_indoor, anchor=anchor)
        if not picked and slot == "AFTERNOON_DIP":
            picked = (
                take("SIGHTSEEING", slot="AFTERNOON_DIP", prefer_indoor=pref_indoor, anchor=anchor)
                or take("EXPERIENCE", slot="AFTERNOON_DIP", prefer_indoor=pref_indoor, anchor=anchor)
                or take("CAFE", slot="AFTERNOON_DIP", prefer_indoor=pref_indoor, anchor=anchor)
            )
        if not picked and slot == "EVENING" and wants_nightlife and allow_late_night and not have_bar:
            picked = take("CAFE", slot="LATE_NIGHT", prefer_indoor=True, anchor=anchor)
        if not picked and slot == "SUNRISE":
            picked = take("SIGHTSEEING", slot="MORNING", prefer_indoor=pref_indoor, anchor=anchor)
        if not picked and slot == "MIDDAY_INDOOR":
            picked = (
                take("SIGHTSEEING", slot="AFTERNOON_DIP", prefer_indoor=True, anchor=anchor)
                or take("EXPERIENCE", slot="MIDDAY_INDOOR", prefer_indoor=True, anchor=anchor)
                or take("CAFE", slot="MIDDAY_INDOOR", prefer_indoor=True, anchor=anchor)
            )
        if not picked and cat == "SIGHTSEEING":
            picked = take("EXPERIENCE", slot=slot, prefer_indoor=pref_indoor, anchor=anchor)
        if not picked and cat == "CAFE" and slot != "LATE_NIGHT":
            picked = take("SIGHTSEEING", slot=slot, prefer_indoor=pref_indoor, anchor=anchor)
        if picked:
            chosen.append(picked)
            if slot == "LUNCH":
                have_lunch = True
            if slot == "DINNER":
                have_dinner = True
            if ai_planner.is_nightlife_bar(picked):
                have_bar = True
            elif slot == "EVENING":
                have_evening = True
            elif picked.get("category") == "CAFE":
                have_cafe = True

    return chosen


# ==================== MAIN TRIP GENERATOR ====================


def generate_packing_checklist(
    *,
    destination_name: str,
    weather: dict[str, Any],
    transport_mode: str,
    travel_group: str,
    stay: dict[str, Any] | None,
    nights: int,
) -> list[dict[str, Any]]:
    items: list[dict[str, Any]] = [
        {
            "category": "DOCUMENTS",
            "title": "CCCD / Hộ chiếu & xác nhận đặt chỗ",
            "reason": f"Cần thiết khi làm thủ tục di chuyển và nhận phòng tại {destination_name}.",
        },
        {
            "category": "TECH",
            "title": "Sạc dự phòng, cáp sạc & kết nối 4G/eSIM",
            "reason": "Đảm bảo pin cho bản đồ chỉ đường, chụp ảnh và tra cứu lịch trình cả ngày.",
        },
    ]

    if stay:
        items.append({
            "category": "DOCUMENTS",
            "title": f"Xác nhận lưu trú tại {stay['name']}",
            "reason": f"{nights} đêm · {stay.get('address', destination_name)}.",
        })

    tmin = int(weather.get("temp_min_c") or 20)
    tmax = int(weather.get("temp_max_c") or 28)
    rain_prob = int(weather.get("rain_prob_pct") or 30)

    if tmin <= 17:
        items.append({
            "category": "CLOTHING",
            "title": f"Áo khoác giữ ấm & khăn nhẹ (đêm xuống ~{tmin}°C)",
            "reason": f"Nhiệt độ tại {destination_name} khá se lạnh vào sáng sớm và buổi tối.",
        })
    if tmax >= 31:
        items.append({
            "category": "CLOTHING",
            "title": "Kem chống nắng, kính râm & mũ rộng vành",
            "reason": f"Ban ngày có thể nắng cao tới {tmax}°C.",
        })
    if rain_prob >= 45:
        items.append({
            "category": "CLOTHING",
            "title": "Ô gấp gọn hoặc áo mưa mỏng",
            "reason": f"Dự báo có khoảng {rain_prob}% khả năng mưa trong thời gian chuyến đi.",
        })

    mode = (transport_mode or "LOCAL_ONLY").upper()
    if mode == "FLIGHT":
        items.append({
            "category": "TRANSPORT",
            "title": "Kiểm tra hành lý xách tay & giới hạn chất lỏng (<100ml)",
            "reason": "Tránh phát sinh phí hành lý ký gửi tại sân bay.",
        })
    elif mode in ("CAR", "MOTORBIKE"):
        items.append({
            "category": "TRANSPORT",
            "title": "GPLX, giấy tờ xe & kiểm tra lốp / phanh trước khi đi",
            "reason": "Đảm bảo an toàn khi chủ động tự lái đường dài hoặc tham quan ngoại ô.",
        })

    items.append({
        "category": "HEALTH",
        "title": "Thuốc cơ bản (đau đầu, say xe, băng cá nhân) & nước uống",
        "reason": "Tiện xử lý nhanh khi thay đổi thời tiết hoặc ẩm thực địa phương.",
    })
    if travel_group == "SOLO":
        items.append({
            "category": "OTHER",
            "title": "Chia sẻ lịch trình & địa chỉ lưu trú cho người thân",
            "reason": "Thói quen an toàn hữu ích khi du lịch một mình.",
        })
    return items


def _round_50k(amount: float) -> int:
    return max(50_000, int(round(amount / 50_000.0)) * 50_000)


def normalize_party(group: str, party: dict[str, int] | None) -> dict[str, int]:
    defaults = {"SOLO": (1, 0), "COUPLE": (2, 0), "FRIENDS": (3, 0), "FAMILY": (2, 1)}
    adults, children = defaults.get(group, (1, 0))
    if party and group in ("FRIENDS", "FAMILY"):
        adults = max(2 if group == "FRIENDS" else 1, party["adults"])
        children = party.get("children", 0) if group == "FAMILY" else 0
    return {"adults": adults, "children": children}


def budget_quantities(group: str, party: dict[str, int] | None, mode: str) -> dict[str, Any]:
    counts = normalize_party(group, party)
    adults = counts["adults"]
    children = counts["children"]
    people = adults + children
    # Family rooming: 2 adults + 1 child share 1 room; additional children add 0.65 room-bed capacity
    effective_beds = adults + max(0, children - (adults // 2)) * 0.65
    rooms = max(1, math.ceil(effective_beds / 2.0))
    m = (mode or "LOCAL_ONLY").upper()
    seats = {"MOTORBIKE": 2, "CAR": 4, "LOCAL_ONLY": 4}.get(m)
    transport_units = max(1, math.ceil(people / seats)) if seats else people
    return {
        **counts,
        "people": people,
        "rooms": rooms,
        "transport_units": transport_units,
        "food_units": round(adults + children * 0.6, 2),
        "activity_units": round(adults + children * 0.5, 2),
        "intercity_ticket_units": round(adults + children * 0.75, 2),
        "local_vehicle_units": max(1, math.ceil(people / 4)),
    }


_INTEREST_DAILY_DELTAS: dict[str, tuple[int, int]] = {
    # (food_delta_vnd_per_adult_per_day, activity_delta_vnd_per_adult_per_day)
    "food": (95_000, 0),
    "cafe": (65_000, 0),
    "coffee": (65_000, 0),
    "nightlife": (70_000, 65_000),
    "cloud_hunting": (15_000, 90_000),
    "sunrise": (15_000, 85_000),
    "checkin": (0, 80_000),
    "photo": (0, 75_000),
    "culture": (0, 55_000),
    "nature": (0, 45_000),
    "adventure": (15_000, 160_000),
    "relax": (55_000, 110_000),
}


def _count_weekend_nights(start_date: date, nights: int) -> int:
    return sum(
        1 for offset in range(max(0, nights))
        if (start_date + timedelta(days=offset)).weekday() in (4, 5)  # Friday & Saturday nights
    )


def _catalog_price_medians(user_id: str, dest_id: str) -> dict[str, int]:
    places = tstore.query_places(user_id=user_id, destination_id=dest_id, limit=250)
    by_cat: dict[str, list[int]] = {"FOOD": [], "CAFE": [], "SIGHTSEEING": [], "STAY": []}
    for p in places:
        cat = p.get("category")
        if cat in by_cat:
            val = avg_price(p)
            if val > 0:
                by_cat[cat].append(val)
    medians: dict[str, int] = {}
    for cat, vals in by_cat.items():
        if vals:
            vals.sort()
            medians[cat.lower()] = vals[len(vals) // 2]
    return medians


def _format_duration_vi(minutes: int) -> str:
    mins = max(0, int(round(minutes)))
    if mins < 60:
        return f"{mins}p"
    h, m = divmod(mins, 60)
    return f"{h}g" if m == 0 else f"{h}g{m:02d}p"


def estimate_trip_schedule_window(
    *,
    destination: dict[str, Any],
    days_count: int,
    transport_mode: str = "LOCAL_ONLY",
    origin: dict[str, Any] | None = None,
    origin_departure_time: str | None = None,
    return_departure_time: str | None = None,
    include_road_trip_leg: bool = False,
    prefer_ev_charging: bool = False,
    stay_hours: dict[str, str | None] | None = None,
) -> dict[str, Any]:
    """Compute realistic arrival & return schedule outputs purely from user inputs + geography."""
    mode = (transport_mode or "LOCAL_ONLY").upper()
    dest_name = str(destination.get("name") or "Điểm đến")
    dest_lat = float(destination.get("center_lat") or destination["lat"])
    dest_lng = float(destination.get("center_lng") or destination["lng"])
    origin_name = str((origin or {}).get("name") or "Điểm xuất phát").strip()
    has_origin_coords = bool(
        mode != "LOCAL_ONLY"
        and origin
        and origin.get("lat") is not None
        and origin.get("lng") is not None
    )
    direct_km = (
        tstore.haversine_km(float(origin["lat"]), float(origin["lng"]), dest_lat, dest_lng)
        if has_origin_coords
        else 0.0
    )
    winding = 1.28 if direct_km < 15.0 else 1.32
    road_km = round(direct_km * winding, 1) if direct_km >= 0.15 else round(direct_km, 2)

    default_out = "08:00" if mode == "FLIGHT" else ("08:30" if mode == "LOCAL_ONLY" else "06:00")
    default_ret = "15:00" if mode == "FLIGHT" else ("18:00" if mode == "LOCAL_ONLY" else "13:30")
    dep_str = (origin_departure_time or default_out).strip() or default_out
    ret_str = (return_departure_time or default_ret).strip() or default_ret
    dep_m = to_min(dep_str)
    ret_dep_m = to_min(ret_str)

    check_in_str = (stay_hours or {}).get("check_in") or ("14:00" if days_count > 1 else None)
    check_out_str = (stay_hours or {}).get("check_out") or ("12:00" if days_count > 1 else None)

    outbound_travel_min = 0
    return_travel_min = 0
    outbound_stops_count = 0
    return_stops_count = 0
    planner_departure_m = ret_dep_m
    estimated_arrival_total_m = dep_m
    estimated_return_home_total_m = ret_dep_m
    outbound_breakdown = ""
    return_breakdown = ""
    warnings: list[str] = []

    if mode == "LOCAL_ONLY":
        outbound_breakdown = f"Tự túc tại {dest_name} · Bắt đầu khám phá từ {to_clock(dep_m)}"
        return_breakdown = f"Kết thúc lịch trình ngày cuối tại {dest_name} lúc {to_clock(ret_dep_m)}"
    elif mode == "FLIGHT":
        flight_min = (
            max(50, int(round((direct_km / 750.0) * 60.0 + 25.0)))
            if has_origin_coords
            else 75
        )
        airport_arrival_transfer = 45
        airport_dep_buffer = 105
        outbound_travel_min = flight_min + airport_arrival_transfer
        estimated_arrival_total_m = round_up_5(dep_m + outbound_travel_min)
        planner_departure_m = max(to_min("05:00"), ret_dep_m - airport_dep_buffer)
        return_travel_min = airport_dep_buffer + flight_min + 25
        estimated_return_home_total_m = round_up_5(ret_dep_m + flight_min + 25)
        dist_label = f" (~{int(round(direct_km))} km đường bay)" if has_origin_coords else ""
        outbound_breakdown = (
            f"Bay từ {origin_name} lúc {to_clock(dep_m)} + ~{_format_duration_vi(flight_min)} bay{dist_label} "
            f"+ ~{airport_arrival_transfer}p hành lý & vào trung tâm"
        )
        return_breakdown = (
            f"Rời trung tâm {dest_name} lúc {to_clock(planner_departure_m)} ra sân bay (trước 1g45p) · "
            f"Bay {to_clock(ret_dep_m)} → Hạ cánh {origin_name}"
        )
    elif mode in ("CAR", "MOTORBIKE"):
        if has_origin_coords:
            _, drive_min = tstore.estimate_travel_minutes(
                float(origin["lat"]), float(origin["lng"]), dest_lat, dest_lng, mode
            )
        else:
            drive_min = 180
        use_road_stops = bool(include_road_trip_leg and has_origin_coords and direct_km >= 60.0)
        ev_extra = 10 if prefer_ev_charging else 0
        if use_road_stops:
            if direct_km >= 180.0:
                outbound_stops_count = 3
                out_rest_min = 15 + 80 + ev_extra
            elif direct_km >= 100.0:
                outbound_stops_count = 2
                out_rest_min = 15 + 55 + ev_extra
            else:
                outbound_stops_count = 1
                out_rest_min = 15 + 25 + ev_extra
            if direct_km >= 100.0:
                return_stops_count = 2
                ret_rest_min = 15 + 50 + ev_extra
            else:
                return_stops_count = 1
                ret_rest_min = 15 + 25 + ev_extra
        else:
            out_rest_min = 25 if road_km >= 150.0 else (15 if road_km >= 80.0 else 0)
            ret_rest_min = out_rest_min
        outbound_travel_min = drive_min + out_rest_min
        return_travel_min = drive_min + ret_rest_min
        estimated_arrival_total_m = round_up_5(dep_m + outbound_travel_min)
        planner_departure_m = ret_dep_m
        estimated_return_home_total_m = round_up_5(ret_dep_m + return_travel_min)
        dist_label = f" (~{int(round(road_km))} km)" if has_origin_coords else ""
        stop_label = (
            f" + {outbound_stops_count} trạm dừng nghỉ (~{_format_duration_vi(out_rest_min)})"
            if use_road_stops
            else (f" + nghỉ ngắn ~{out_rest_min}p" if out_rest_min > 0 else "")
        )
        outbound_breakdown = (
            f"Xuất phát từ {origin_name} lúc {to_clock(dep_m)} + ~{_format_duration_vi(drive_min)} lái xe{dist_label}{stop_label}"
        )
        ret_stop_label = (
            f" + {return_stops_count} trạm dừng nghỉ" if use_road_stops else ""
        )
        return_breakdown = (
            f"Rời {dest_name} lúc {to_clock(ret_dep_m)} + ~{_format_duration_vi(drive_min)} lái xe{ret_stop_label} về {origin_name}"
        )
    elif mode == "BUS":
        if has_origin_coords:
            _, drive_min = tstore.estimate_travel_minutes(
                float(origin["lat"]), float(origin["lng"]), dest_lat, dest_lng, "BUS"
            )
        else:
            drive_min = 240
        rest_min = 25 if road_km >= 120.0 else 0
        station_min = 20
        outbound_travel_min = drive_min + rest_min + station_min
        return_travel_min = drive_min + rest_min + station_min
        estimated_arrival_total_m = round_up_5(dep_m + outbound_travel_min)
        planner_departure_m = ret_dep_m
        estimated_return_home_total_m = round_up_5(ret_dep_m + drive_min + rest_min)
        dist_label = f" (~{int(round(road_km))} km)" if has_origin_coords else ""
        outbound_breakdown = (
            f"Xe khởi hành từ {origin_name} lúc {to_clock(dep_m)} + ~{_format_duration_vi(drive_min + rest_min)}{dist_label} "
            f"+ ~{station_min}p từ bến vào trung tâm"
        )
        return_breakdown = (
            f"Lên xe rời {dest_name} lúc {to_clock(ret_dep_m)} + ~{_format_duration_vi(drive_min + rest_min)} về {origin_name}"
        )
    else:  # TRAIN
        rail_min = (
            max(20, int(round((road_km / 52.0) * 60.0)))
            if has_origin_coords
            else 240
        )
        station_min = 25
        outbound_travel_min = rail_min + station_min
        return_travel_min = rail_min + station_min
        estimated_arrival_total_m = round_up_5(dep_m + outbound_travel_min)
        planner_departure_m = ret_dep_m
        estimated_return_home_total_m = round_up_5(ret_dep_m + rail_min)
        dist_label = f" (~{int(round(road_km))} km)" if has_origin_coords else ""
        outbound_breakdown = (
            f"Tàu xuất phát từ {origin_name} lúc {to_clock(dep_m)} + ~{_format_duration_vi(rail_min)}{dist_label} "
            f"+ ~{station_min}p từ ga vào trung tâm"
        )
        return_breakdown = (
            f"Lên tàu rời {dest_name} lúc {to_clock(ret_dep_m)} + ~{_format_duration_vi(rail_min)} về {origin_name}"
        )

    arrival_day_offset = estimated_arrival_total_m // (24 * 60)
    return_day_offset = estimated_return_home_total_m // (24 * 60)
    effective_arrival_m = estimated_arrival_total_m % (24 * 60)
    effective_return_home_m = estimated_return_home_total_m % (24 * 60)

    is_overnight_transit = arrival_day_offset > 0 and mode in ("BUS", "TRAIN") and dep_m >= to_min("18:00")
    if arrival_day_offset > 0 and not is_overnight_transit:
        warnings.append(
            f"Dự kiến đến {dest_name} sau nửa đêm (~{to_clock(effective_arrival_m)} hôm sau). Nên chọn giờ khởi hành sớm hơn."
        )
    elif is_overnight_transit:
        outbound_breakdown += f" (chuyến đêm, đến sáng sớm {to_clock(effective_arrival_m)})"

    if return_day_offset > 0 and mode in ("CAR", "MOTORBIKE"):
        warnings.append(
            f"Dự kiến về đến {origin_name} qua nửa đêm (~{to_clock(effective_return_home_m)} hôm sau). Nên rời {dest_name} sớm hơn."
        )

    stay_hint = ""
    effective_check_in = check_in_str
    effective_check_out = check_out_str
    if days_count > 1 and check_in_str:
        ci_m = to_min(check_in_str)
        if effective_arrival_m < ci_m - 20:
            early_gap = _format_duration_vi(ci_m - effective_arrival_m)
            stay_hint = (
                f"Đến sớm ~{early_gap} trước giờ nhận phòng ({check_in_str}) — "
                "AI sẽ xếp tham quan / ăn uống nhẹ trước khi check-in."
            )
        elif effective_arrival_m > ci_m:
            adj_ci = min(to_min("23:25"), round_up_5(effective_arrival_m))
            effective_check_in = to_clock(adj_ci)
            stay_hint = (
                f"Đến sau giờ nhận phòng chuẩn ({check_in_str}) — "
                f"lịch sẽ xếp nhận phòng ngay khi đến ({effective_check_in})."
            )
        else:
            stay_hint = f"Vừa khớp giờ nhận phòng khách sạn ({check_in_str})."

    if days_count > 1 and check_out_str:
        co_m = to_min(check_out_str)
        if planner_departure_m < co_m + 30:
            adj_co = max(to_min("06:00"), planner_departure_m - 45)
            effective_check_out = to_clock(adj_co)
            if planner_departure_m < to_min("06:45"):
                warnings.append("Giờ khởi hành về khá sớm so với giờ trả phòng, hãy kiểm tra lại giờ đi.")
            else:
                checkout_note = f"Rời đi sớm hơn giờ trả phòng chuẩn ({check_out_str}) — lịch sẽ xếp trả phòng sớm lúc {effective_check_out}."
                stay_hint = f"{stay_hint} {checkout_note}".strip()

    return {
        "transport_mode": mode,
        "origin_name": origin_name if mode != "LOCAL_ONLY" else dest_name,
        "destination_name": dest_name,
        "road_distance_km": round(road_km, 1) if has_origin_coords else None,
        "direct_distance_km": round(direct_km, 1) if has_origin_coords else None,
        "origin_departure_time": to_clock(dep_m),
        "return_departure_time": to_clock(ret_dep_m),
        "estimated_arrival_time": to_clock(effective_arrival_m),
        "estimated_arrival_day_offset": arrival_day_offset,
        "planner_departure_time": to_clock(planner_departure_m),
        "estimated_return_home_time": to_clock(effective_return_home_m),
        "estimated_return_day_offset": return_day_offset,
        "outbound_travel_minutes": outbound_travel_min,
        "return_travel_minutes": return_travel_min,
        "outbound_stops_count": outbound_stops_count,
        "return_stops_count": return_stops_count,
        "effective_check_in": effective_check_in,
        "effective_check_out": effective_check_out,
        "outbound_breakdown": outbound_breakdown,
        "return_breakdown": return_breakdown,
        "stay_hint": stay_hint,
        "warnings": warnings,
    }


def analyze_pinned_places_warnings(
    *,
    resolved_places: list[dict[str, Any]],
    days_count: int,
    must_visit_days: dict[str, int] | None = None,
    interests: list[str] | None = None,
) -> list[dict[str, Any]]:
    """Evaluate soft pre-flight balance warnings for user-selected must-visit places.

    Never blocks itinerary creation; gives early, human-friendly warnings when the user
    pre-selects an unusually dense set of snacks, main meals, cafes, or nightlife bars
    relative to trip length or per-day pin locks.
    """
    if not resolved_places:
        return []

    num_days = max(1, int(days_count))
    nights = max(1, num_days - 1) if num_days > 1 else 1
    day_locks = must_visit_days or {}
    norm_interests = {str(x).strip().lower() for x in (interests or []) if x}
    wants_cafe = bool(norm_interests & {"cafe", "coffee"})

    snacks: list[dict[str, Any]] = []
    main_meals: list[dict[str, Any]] = []
    cafes: list[dict[str, Any]] = []
    bars: list[dict[str, Any]] = []

    snacks_by_day: dict[int, list[dict[str, Any]]] = {}
    meals_by_day: dict[int, list[dict[str, Any]]] = {}
    cafes_by_day: dict[int, list[dict[str, Any]]] = {}
    bars_by_day: dict[int, list[dict[str, Any]]] = {}

    for p in resolved_places:
        pid = str(p.get("place_id") or "")
        locked_day = day_locks.get(pid)
        if not isinstance(locked_day, int) or not (1 <= locked_day <= num_days):
            locked_day = None

        if ai_planner.is_nightlife_bar(p):
            bars.append(p)
            if locked_day is not None:
                bars_by_day.setdefault(locked_day, []).append(p)
        elif ai_planner.is_dessert_or_snack(p):
            snacks.append(p)
            if locked_day is not None:
                snacks_by_day.setdefault(locked_day, []).append(p)
        elif ai_planner.is_main_meal_food(p):
            main_meals.append(p)
            if locked_day is not None:
                meals_by_day.setdefault(locked_day, []).append(p)
        elif str(p.get("category") or "").upper() in ("CAFE", "COFFEE"):
            cafes.append(p)
            if locked_day is not None:
                cafes_by_day.setdefault(locked_day, []).append(p)

    out: list[dict[str, Any]] = []

    # 1. Snack spots warning (> 1/day overall OR >= 2 locked into the same day)
    snack_over_days = [d for d, arr in sorted(snacks_by_day.items()) if len(arr) >= 2]
    if snack_over_days:
        d0 = snack_over_days[0]
        cnt = len(snacks_by_day[d0])
        out.append({
            "code": "TOO_MANY_SNACKS",
            "severity": "MEDIUM",
            "category_group": "SNACK",
            "count": cnt,
            "recommended_max": 1,
            "day_number": d0,
            "title": f"Ngày {d0}: Đang chọn {cnt} điểm ăn vặt",
            "detail": (
                f"Bạn đang ghim {cnt} điểm ăn vặt vào cùng Ngày {d0} (gợi ý tối đa 1 điểm/ngày). "
                "Đi nhiều quán ăn vặt trong cùng ngày dễ no ngang — bạn có thể bỏ bớt hoặc để 'Tự xếp ngày' để AI dàn đều sang xế chiều & tối."
            ),
        })
    elif len(snacks) > num_days:
        out.append({
            "code": "TOO_MANY_SNACKS",
            "severity": "MEDIUM",
            "category_group": "SNACK",
            "count": len(snacks),
            "recommended_max": num_days,
            "day_number": None,
            "title": f"Chọn khá nhiều điểm ăn vặt ({len(snacks)} điểm / {num_days} ngày)",
            "detail": (
                f"Gợi ý tối đa 1 điểm ăn vặt/ngày (tối đa {num_days} điểm). Nếu giữ nguyên để đi food tour, "
                "AI sẽ tự tách đều sang khung xế chiều (15:00+) và tối muộn (20:00+) để không bị no ngay sau bữa chính."
            ),
        })

    # 2. Main-meal restaurants warning (> 2/day overall OR > 2 / same-slot conflict locked in 1 day)
    meal_day_issue: tuple[int, int, str] | None = None
    for d, arr in sorted(meals_by_day.items()):
        if len(arr) > 2:
            meal_day_issue = (d, len(arr), "quán ăn chính")
            break
        if len(arr) == 2:
            r0 = set(ai_planner.infer_meal_roles(arr[0]))
            r1 = set(ai_planner.infer_meal_roles(arr[1]))
            if r0 and r1 and r0 == r1 and len(r0) == 1:
                slot_vi = {"BREAKFAST": "bữa sáng", "LUNCH": "bữa trưa", "DINNER": "bữa tối"}.get(next(iter(r0)), "cùng buổi")
                meal_day_issue = (d, 2, f"quán chuyên {slot_vi}")
                break
    if meal_day_issue:
        d0, cnt, desc = meal_day_issue
        out.append({
            "code": "TOO_MANY_MAIN_MEALS",
            "severity": "MEDIUM",
            "category_group": "MAIN_MEAL",
            "count": cnt,
            "recommended_max": 2,
            "day_number": d0,
            "title": f"Ngày {d0}: Chọn {cnt} {desc} trong cùng 1 ngày",
            "detail": (
                f"Ghim {cnt} {desc} vào cùng Ngày {d0} dễ bị trùng bữa hoặc ăn sát giờ nhau. "
                "Bạn nên tách bớt sang ngày khác hoặc để 'Tự xếp ngày'."
            ),
        })
    elif len(main_meals) > num_days * 2:
        out.append({
            "code": "TOO_MANY_MAIN_MEALS",
            "severity": "MEDIUM",
            "category_group": "MAIN_MEAL",
            "count": len(main_meals),
            "recommended_max": num_days * 2,
            "day_number": None,
            "title": f"Chọn nhiều quán ăn chính ({len(main_meals)} quán / {num_days} ngày)",
            "detail": (
                f"Chuyến {num_days} ngày thường hợp lý nhất khoảng {num_days * 2} quán ăn chính (trưa & tối). "
                "Bạn vẫn có thể giữ nguyên nếu đi theo kiểu food tour, AI sẽ cố gắng giãn cách giờ hợp lý nhất."
            ),
        })

    # 3. Cafes warning (> 1/day when user didn't choose cafe interest, or >= 2 locked on the same day)
    cafe_over_days = [d for d, arr in sorted(cafes_by_day.items()) if len(arr) >= 2]
    if cafe_over_days:
        d0 = cafe_over_days[0]
        cnt = len(cafes_by_day[d0])
        out.append({
            "code": "TOO_MANY_CAFES",
            "severity": "LOW",
            "category_group": "CAFE",
            "count": cnt,
            "recommended_max": 1,
            "day_number": d0,
            "title": f"Ngày {d0}: Đang chọn {cnt} quán cà phê",
            "detail": (
                f"Bạn đang ghim {cnt} quán cà phê vào cùng Ngày {d0}, có thể làm giảm thời gian tham quan. "
                "Bạn có thể tách sang ngày khác hoặc giữ nguyên nếu muốn chill cà phê."
            ),
        })
    elif not wants_cafe and len(cafes) > num_days:
        out.append({
            "code": "TOO_MANY_CAFES",
            "severity": "LOW",
            "category_group": "CAFE",
            "count": len(cafes),
            "recommended_max": num_days,
            "day_number": None,
            "title": f"Chọn khá nhiều quán cà phê ({len(cafes)} quán / {num_days} ngày)",
            "detail": (
                f"Gợi ý tối đa 1 quán cà phê/ngày (tối đa {num_days} quán) để cân bằng với điểm tham quan. "
                "Nếu bạn thích săn quán cà phê đẹp thì cứ giữ nguyên để AI dàn đều sang các ngày."
            ),
        })

    # 4. Nightlife bars warning (> nights OR >= 2 locked on the same night)
    bar_over_days = [d for d, arr in sorted(bars_by_day.items()) if len(arr) >= 2]
    if bar_over_days:
        d0 = bar_over_days[0]
        cnt = len(bars_by_day[d0])
        out.append({
            "code": "TOO_MANY_BARS",
            "severity": "HIGH",
            "category_group": "NIGHTLIFE_BAR",
            "count": cnt,
            "recommended_max": 1,
            "day_number": d0,
            "title": f"Đêm Ngày {d0}: Chọn {cnt} quán bar (giới hạn 1 bar/đêm)",
            "detail": (
                "Hệ thống giới hạn tối đa 1 cocktail bar/pub mỗi đêm để đảm bảo an toàn và sức khỏe. "
                "Hãy tách mỗi quán sang một đêm khác nhau hoặc bỏ bớt."
            ),
        })
    elif len(bars) > nights:
        out.append({
            "code": "TOO_MANY_BARS",
            "severity": "HIGH",
            "category_group": "NIGHTLIFE_BAR",
            "count": len(bars),
            "recommended_max": nights,
            "day_number": None,
            "title": f"Chọn {len(bars)} quán bar cho chuyến {nights} đêm",
            "detail": (
                f"Mỗi đêm chỉ xếp tối đa 1 quán bar (chuyến này có {nights} đêm). "
                "Các quán bar vượt quá số đêm có thể không được xếp đủ nếu bạn không bỏ bớt hoặc tăng số ngày."
            ),
        })

    return out


def estimate_trip_budget(
    *,
    user_id: str,
    destination: dict[str, Any],
    start_date: date,
    end_date: date,
    transport_mode: str = "LOCAL_ONLY",
    travel_group: str = "SOLO",
    party: dict[str, int] | None = None,
    pace: str = "BALANCED",
    interests: list[str] | None = None,
    stay_place_id: str | None = None,
    custom_stay: dict[str, Any] | None = None,
    must_include_place_ids: list[str] | None = None,
    must_include_places: list[dict[str, Any]] | None = None,
    must_visit_days: dict[str, int] | None = None,
    origin: dict[str, Any] | None = None,
    origin_departure_time: str | None = None,
    return_departure_time: str | None = None,
    include_road_trip_leg: bool = False,
    prefer_ev_charging: bool = False,
    stay_hours: dict[str, str | None] | None = None,
    allow_llm_call: bool = True,
) -> dict[str, Any]:
    """Compute a grounded, responsive, optionally LLM-calibrated trip budget preview strictly
    honoring all user-chosen options (dates, party, transport, origin distance, stay, interests,
    and preferred must-visit places) without modifying or overriding any prior user selection.
    """
    days_count = max(1, (end_date - start_date).days + 1)
    nights = max(0, days_count - 1)
    weekend_nights = _count_weekend_nights(start_date, nights)
    center_lat = float(destination.get("center_lat") or destination["lat"])
    center_lng = float(destination.get("center_lng") or destination["lng"])

    profile = tstore.get_traveler_profile(user_id)
    budget_tier = profile.get("budget_tier", "MODERATE")

    quantities = budget_quantities(travel_group, party, transport_mode)
    pace_key = (pace or "BALANCED").upper()
    transport_vnd = _estimate_transport_cost_for_party(
        transport_mode=transport_mode,
        days_count=days_count,
        origin=origin,
        dest_lat=center_lat,
        dest_lng=center_lng,
        quantities=quantities,
        pace=pace_key,
    )
    has_user_stay = bool(stay_place_id or (custom_stay and custom_stay.get("name")))
    recommended_stay = select_stay_for_trip(
        user_id=user_id,
        destination=destination,
        stay_place_id=stay_place_id,
        custom_stay=custom_stay,
        budget_vnd=None,
        nights=nights,
        rooms=quantities["rooms"],
        budget_tier=budget_tier,
        reserved_non_stay_vnd=transport_vnd + int(days_count * 260_000 * quantities["food_units"]),
        preferred_stay_style=str(profile.get("preferred_stay_style") or "HOTEL"),
    )
    if recommended_stay and nights > 0:
        nightly_rate = int(recommended_stay.get("price_per_night_vnd") or 0)
        if has_user_stay:
            stay_vnd = nightly_rate * nights * quantities["rooms"]
        else:
            # Apply realistic ~12% weekend surcharge on AI-recommended stays for Fri/Sat nights
            weekday_nights = max(0, nights - weekend_nights)
            stay_vnd = _round_50k(
                nightly_rate * quantities["rooms"] * (weekday_nights + weekend_nights * 1.12)
            )
    else:
        stay_vnd = 0

    # Calibrate daily food & activity baseline from destination avg budget + catalog medians + pace + EVERY interest
    dest_daily_ref = int(destination.get("avg_daily_budget_vnd") or 1_050_000)
    city_factor = max(0.85, min(1.45, dest_daily_ref / 1_000_000.0))
    cat_medians = _catalog_price_medians(user_id, destination["destination_id"])
    catalog_food_ref = cat_medians.get("food", 110_000)
    catalog_cafe_ref = cat_medians.get("cafe", 60_000)
    catalog_sight_ref = cat_medians.get("sightseeing", 90_000)

    pace_food = {
        "RELAXED": max(240_000, int(catalog_food_ref * 2.0 + catalog_cafe_ref * 0.8)),
        "BALANCED": max(310_000, int(catalog_food_ref * 2.5 + catalog_cafe_ref * 1.1)),
        "PACKED": max(390_000, int(catalog_food_ref * 3.0 + catalog_cafe_ref * 1.4)),
    }.get(pace_key, 320_000)
    pace_act = {
        "RELAXED": max(110_000, int(catalog_sight_ref * 1.3)),
        "BALANCED": max(175_000, int(catalog_sight_ref * 2.0)),
        "PACKED": max(250_000, int(catalog_sight_ref * 2.8)),
    }.get(pace_key, 180_000)

    raw_interests = sorted({str(x).strip().lower() for x in (interests or []) if str(x).strip()})
    interest_food_bonus = 0
    interest_act_bonus = 0
    seen_interest_buckets: set[str] = set()
    for key in raw_interests:
        canon = "cafe" if key == "coffee" else ("checkin" if key == "photo" else ("cloud_hunting" if key == "sunrise" else key))
        if canon in seen_interest_buckets:
            continue
        seen_interest_buckets.add(canon)
        f_delta, a_delta = _INTEREST_DAILY_DELTAS.get(canon, (0, 25_000))
        interest_food_bonus += f_delta
        interest_act_bonus += a_delta

    # Apply diminishing returns when many interests are picked so cost stays realistic yet responsive to every toggle
    if interest_food_bonus > 0:
        interest_food_bonus = int(round(interest_food_bonus * 0.72))
    if interest_act_bonus > 0:
        interest_act_bonus = int(round(interest_act_bonus * 0.68))

    base_food_per_unit = days_count * (pace_food + interest_food_bonus) * city_factor
    base_act_per_unit = days_count * (pace_act + interest_act_bonus) * city_factor

    # Factor in actual pricing of user-selected must-visit places when provided
    pinned_food_sum = 0
    pinned_food_count = 0
    pinned_act_sum = 0
    pinned_names: list[dict[str, Any]] = []
    resolved_pin_places: list[dict[str, Any]] = []
    if must_include_place_ids or must_include_places:
        cat_map = tstore.catalog_by_id(user_id, include_en_route=True)
        snap_map: dict[str, dict[str, Any]] = {}
        for raw in must_include_places or []:
            if isinstance(raw, dict) and raw.get("place_id") and raw.get("name"):
                snap_map[str(raw["place_id"])] = raw
        all_pin_ids = list(dict.fromkeys([*(must_include_place_ids or []), *snap_map.keys()]))
        seen_pins: set[str] = set()
        for pid in all_pin_ids:
            if not pid or pid in seen_pins:
                continue
            place = cat_map.get(pid) or snap_map.get(pid)
            if not place:
                continue
            seen_pins.add(pid)
            resolved_pin_places.append(place)
            p_cost = avg_price(place)
            pinned_names.append({"name": place["name"], "category": place.get("category"), "avg_price_vnd": p_cost})
            if place.get("category") in ("FOOD", "CAFE"):
                pinned_food_sum += p_cost
                pinned_food_count += 1
            elif place.get("category") in ("SIGHTSEEING", "EXPERIENCE", "ACTIVITY"):
                pinned_act_sum += p_cost

    pin_warnings = analyze_pinned_places_warnings(
        resolved_places=resolved_pin_places,
        days_count=days_count,
        must_visit_days=must_visit_days,
        interests=raw_interests,
    )

    # Blend pinned costs cleanly so choosing pricey restaurants/tickets visibly adjusts the preview
    # Only subtract food/cafe pins from remaining daily meal allowance (never sightseeing pins).
    food_per_unit = max(base_food_per_unit, pinned_food_sum + max(0, days_count * 2 - pinned_food_count) * 95_000)
    act_per_unit = max(base_act_per_unit, pinned_act_sum + days_count * 80_000)

    food_vnd = _round_50k(food_per_unit * quantities["food_units"])
    activities_vnd = _round_50k(act_per_unit * quantities["activity_units"])
    subtotal = stay_vnd + transport_vnd + food_vnd + activities_vnd
    buffer_vnd = _round_50k(max(150_000, subtotal * 0.12))

    # Optional LLM Calibration (runs when online & configured, cached 10m for exact 1-to-1 parity with generation)
    origin_dist_km = (
        round(tstore.haversine_km(float(origin["lat"]), float(origin["lng"]), center_lat, center_lng) * 1.3, 1)
        if origin and origin.get("lat") is not None and origin.get("lng") is not None
        else None
    )
    ai_source = "AI_ESTIMATE"
    ai_engine: str | None = None
    ai_explanation: str | None = None

    llm_ctx = {
        "destination": destination["name"],
        "destination_id": destination["destination_id"],
        "start_date": start_date.isoformat(),
        "end_date": end_date.isoformat(),
        "days_count": days_count,
        "nights": nights,
        "weekend_nights": weekend_nights,
        "origin_name": (origin or {}).get("name") or "",
        "origin_road_km": origin_dist_km,
        "transport_mode": (transport_mode or "LOCAL_ONLY").upper(),
        "travel_group": travel_group,
        "adults": quantities["adults"],
        "children": quantities["children"],
        "rooms": quantities["rooms"],
        "pace": pace_key,
        "interests": raw_interests,
        "has_user_stay": has_user_stay,
        "stay_name": recommended_stay["name"] if recommended_stay else "",
        "pinned_places": pinned_names,
        "catalog_medians_vnd": cat_medians,
        "baseline_vnd": {
            "stay_vnd": stay_vnd,
            "transport_vnd": transport_vnd,
            "food_vnd": food_vnd,
            "activities_vnd": activities_vnd,
            "buffer_vnd": buffer_vnd,
        },
    }
    ai_cal, ai_meta = ai_planner.estimate_budget_with_ai(
        context=llm_ctx,
        cache_only=not allow_llm_call,
    )
    if ai_cal:
        def _bounded_round(ai_val: Any, base_val: int, lo: float = 0.70, hi: float = 1.65) -> int:
            try:
                val = int(ai_val)
            except Exception:
                return base_val
            if base_val <= 0:
                return 0
            clamped = max(int(base_val * lo), min(int(base_val * hi), val))
            return _round_50k(clamped)

        if nights == 0:
            stay_vnd = 0
        elif not has_user_stay and stay_vnd > 0:
            stay_vnd = _bounded_round(ai_cal.get("stay_vnd"), stay_vnd, 0.75, 1.45)

        transport_vnd = _bounded_round(ai_cal.get("transport_vnd"), transport_vnd, 0.70, 1.65)
        food_vnd = _bounded_round(ai_cal.get("food_vnd"), food_vnd, 0.75, 1.55)
        activities_vnd = _bounded_round(ai_cal.get("activities_vnd"), activities_vnd, 0.70, 1.65)
        subtotal = stay_vnd + transport_vnd + food_vnd + activities_vnd
        buffer_vnd = _bounded_round(ai_cal.get("buffer_vnd"), _round_50k(max(150_000, subtotal * 0.12)), 0.70, 1.50)
        cand_exp = str(ai_cal.get("explanation_vi") or "").strip()
        if cand_exp:
            ai_explanation = cand_exp
        ai_source = "AI_LLM_CALIBRATED"
        ai_engine = f"{ai_meta.get('provider', 'openai')}:{ai_meta.get('model', 'gpt-6.2-sol')}"

    recommended_total = _round_50k(subtotal + buffer_vnd)
    range_min = _round_50k(max(200_000, subtotal * 0.92))
    range_max = _round_50k(recommended_total * 1.18)

    mode_vi = {
        "FLIGHT": "máy bay",
        "CAR": "ô tô",
        "BUS": "xe khách",
        "TRAIN": "tàu hỏa",
        "MOTORBIKE": "xe máy",
        "LOCAL_ONLY": "di chuyển nội thành",
    }.get((transport_mode or "LOCAL_ONLY").upper(), "di chuyển nội thành")
    pace_vi = {"RELAXED": "thư giãn", "BALANCED": "cân bằng", "PACKED": "khám phá trọn vẹn"}.get(
        pace_key, "cân bằng"
    )
    party_note = (
        f"{quantities['adults']} người lớn + {quantities['children']} trẻ em"
        if quantities["children"] > 0
        else (f"{quantities['adults']} người lớn" if quantities["adults"] > 1 else "1 người")
    )
    origin_note = (
        f" từ {origin['name']} (~{int(round(origin_dist_km))} km)"
        if origin and origin.get("name") and origin_dist_km is not None and (transport_mode or "").upper() != "LOCAL_ONLY"
        else ""
    )
    if recommended_stay and nights > 0:
        room_suffix = f" ({quantities['rooms']} phòng)" if quantities["rooms"] > 1 else ""
        stay_note = (
            f" lưu trú {nights} đêm{room_suffix} tại {recommended_stay['name']} (bạn đã chọn),"
            if has_user_stay
            else f" lưu trú {nights} đêm{room_suffix} (ước tính theo {recommended_stay['name']}),"
        )
    else:
        stay_note = ""
    pin_note = f" {len(pinned_names)} địa điểm ưu tiên đã chọn," if pinned_names else ""
    fallback_explanation = (
        f"Dự toán cho {party_note}, {days_count}N{nights}Đ tại {destination['name']} ({mode_vi}{origin_note}, {pace_vi}): "
        f"gồm{stay_note}{pin_note} di chuyển, ăn uống, trải nghiệm theo sở thích và ~12% dự phòng."
    )
    explanation = ai_explanation or fallback_explanation
    if has_user_stay and recommended_stay and recommended_stay["name"] not in explanation:
        explanation = f"{explanation} (Đã giữ nguyên giá lưu trú tại {recommended_stay['name']}.)"

    estimated_schedule = estimate_trip_schedule_window(
        destination=destination,
        days_count=days_count,
        transport_mode=transport_mode,
        origin=origin,
        origin_departure_time=origin_departure_time,
        return_departure_time=return_departure_time,
        include_road_trip_leg=include_road_trip_leg,
        prefer_ev_charging=prefer_ev_charging,
        stay_hours=stay_hours,
    )

    return {
        "destination_id": destination["destination_id"],
        "destination_name": destination["name"],
        "days_count": days_count,
        "nights": nights,
        "recommended_budget_vnd": recommended_total,
        "quantities": {
            "adults": quantities["adults"],
            "children": quantities["children"],
            "people": quantities["people"],
            "rooms": quantities["rooms"],
            "transport_units": quantities["transport_units"],
        },
        "range_min_vnd": range_min,
        "range_max_vnd": range_max,
        "breakdown": {
            "stay_vnd": stay_vnd,
            "transport_vnd": transport_vnd,
            "food_vnd": food_vnd,
            "activities_vnd": activities_vnd,
            "buffer_vnd": buffer_vnd,
        },
        "recommended_stay": recommended_stay,
        "estimated_schedule": estimated_schedule,
        "pin_warnings": pin_warnings,
        "explanation": explanation,
        "source": ai_source,
        "ai_engine": ai_engine,
    }


_SLOT_ROLE_RANK: dict[str, int] = {
    "SUNRISE": 0,
    "BREAKFAST": 1,
    "MORNING_SIGHT": 2,
    "LUNCH": 3,
    "MIDDAY_INDOOR": 4,
    "CAFE": 5,
    "AFTERNOON_SIGHT": 6,
    "SNACK": 7,
    "SUNSET": 8,
    "DINNER": 9,
    "EVENING": 10,
    "LATE_NIGHT": 11,
}


def _day_allows_nightlife_bar(df: dict[str, Any]) -> bool:
    """True when a day has an evening/overnight stay window able to host a late-night cocktail bar (22:00–00:00)."""
    if df.get("day_kind") == "DEPARTURE":
        return int(df.get("day_end_m") or 0) >= to_min("22:00")
    return int(df.get("day_end_m") or 0) >= to_min("19:00")


def _infer_default_slot_role(
    place: dict[str, Any],
    *,
    temp_max_c: float = 26.0,
    rain_prob_pct: int = 20,
    day_frame: dict[str, Any] | None = None,
) -> str:
    """Infer the most realistic contextual visit-time slot for a place on a given day."""
    if ai_planner.is_nightlife_bar(place):
        return "LATE_NIGHT"
    role = ai_planner.recommended_visit_slot(
        place,
        temp_max_c=temp_max_c,
        rain_prob_pct=rain_prob_pct,
    )
    if day_frame:
        day_kind = day_frame.get("day_kind", "FULL")
        day_start_m = int(day_frame.get("day_start_m", to_min("08:30")))
        day_end_m = int(day_frame.get("day_end_m", to_min("21:30")))
        # Adapt role to the day's real arrival/departure boundaries without ever making a stop unschedulable
        if role == "SUNRISE" and (day_kind == "ARRIVAL" or day_start_m > to_min("09:30")):
            role = "MORNING_SIGHT" if day_start_m <= to_min("11:30") else "AFTERNOON_SIGHT"
        if role == "BREAKFAST" and day_start_m > to_min("10:00"):
            role = "LUNCH" if day_start_m <= to_min("13:00") else "AFTERNOON_SIGHT"
        if role == "MORNING_SIGHT" and day_start_m >= to_min("12:30"):
            role = "MIDDAY_INDOOR" if (place.get("environment") == "INDOOR" and temp_max_c >= 29.0) else "AFTERNOON_SIGHT"
        if role == "DINNER" and day_end_m < to_min("18:30"):
            role = "LUNCH" if day_end_m >= to_min("11:30") else "BREAKFAST"
        if role == "EVENING" and day_end_m < to_min("18:30"):
            open_m, _ = open_close_minutes(place)
            if open_m < to_min("16:30"):
                role = "AFTERNOON_SIGHT" if day_end_m >= to_min("14:30") else "MORNING_SIGHT"
        if role == "SUNSET" and day_end_m < to_min("16:00"):
            role = "MORNING_SIGHT" if day_start_m <= to_min("11:00") else "AFTERNOON_SIGHT"
    return role


def _resolve_pinned_places(
    *,
    user_id: str,
    dest_id: str,
    all_candidates: list[dict[str, Any]],
    must_include_place_ids: list[str] | None,
    must_include_places: list[dict[str, Any]] | None,
) -> tuple[dict[str, dict[str, Any]], set[str], list[dict[str, Any]]]:
    """Guarantee every user-selected desired location resolves (catalog, >600, EN_ROUTE, saved, or live OSM)."""
    cand_by_id: dict[str, dict[str, Any]] = {p["place_id"]: p for p in all_candidates}
    full_catalog: dict[str, dict[str, Any]] | None = None

    snapshot_by_id: dict[str, dict[str, Any]] = {}
    ordered_ids: list[str] = []
    for pid in must_include_place_ids or []:
        clean = str(pid or "").strip()
        if clean and clean not in ordered_ids:
            ordered_ids.append(clean)
    for raw in must_include_places or []:
        if not isinstance(raw, dict):
            continue
        pid = str(raw.get("place_id") or "").strip()
        if not pid:
            continue
        if pid not in ordered_ids:
            ordered_ids.append(pid)
        if raw.get("name") and raw.get("lat") is not None and raw.get("lng") is not None:
            try:
                snapshot_by_id[pid] = tstore._normalize_place(raw, default_destination_id=dest_id)
            except Exception:
                pass

    must_queue: list[dict[str, Any]] = []
    pinned_ids: set[str] = set()
    for pid in ordered_ids:
        resolved = cand_by_id.get(pid)
        if resolved is None:
            if full_catalog is None:
                full_catalog = tstore.catalog_by_id(user_id, include_en_route=True)
            resolved = full_catalog.get(pid)
        if resolved is None:
            resolved = snapshot_by_id.get(pid)
        if resolved is None:
            continue
        if pid not in cand_by_id:
            cand_by_id[pid] = resolved
            all_candidates.append(resolved)
        if pid not in pinned_ids:
            pinned_ids.add(pid)
            must_queue.append(resolved)

    return cand_by_id, pinned_ids, must_queue


def _place_fits_day_window(place: dict[str, Any], df: dict[str, Any]) -> bool:
    """Check whether `place`'s real opening hours overlap `df`'s schedulable window by >= 30 minutes."""
    open_m, close_m = open_close_minutes(place)
    if ai_planner.is_nightlife_bar(place):
        if not _day_allows_nightlife_bar(df):
            return False
        return close_m >= to_min("22:30") and min(close_m, to_min("23:55")) - max(open_m, to_min("21:30")) >= 60
    eff_start = int(df["day_start_m"])
    if ai_planner.is_sunrise_spot(place) and df["day_kind"] in ("FULL", "SINGLE") and open_m <= to_min("06:30"):
        eff_start = min(eff_start, max(open_m, to_min("05:30")))
    grace = 0 if df["day_kind"] == "DEPARTURE" else 30
    eff_end = min(to_min("23:30"), int(df["day_end_m"]) + grace)
    return min(close_m, eff_end) - max(open_m, eff_start) >= 30


def _day_visit_time_penalty(place: dict[str, Any], df: dict[str, Any]) -> int:
    """Lower is better: measure how well `df` supports `place`'s optimal visit time of day."""
    open_m, close_m = open_close_minutes(place)
    day_kind = df["day_kind"]
    day_start = int(df["day_start_m"])
    day_end = int(df["day_end_m"])

    if ai_planner.is_nightlife_bar(place):
        return 0 if _day_allows_nightlife_bar(df) else 12
    if ai_planner.is_night_spot(place) or open_m >= to_min("16:30"):
        if day_end >= to_min("20:00"):
            return 0
        return 3 if day_end >= to_min("18:30") else 10
    if ai_planner.is_sunrise_spot(place):
        if day_kind == "FULL":
            return 0
        return 1 if (day_kind == "SINGLE" and day_start <= to_min("09:00")) else 4
    if close_m <= to_min("13:00"):
        return 0 if day_start <= to_min("09:30") else 6
    if ai_planner.is_sunset_spot(place):
        return 0 if day_end >= to_min("17:30") and day_start <= to_min("16:00") else 3
    if place.get("category") == "FOOD" and _is_evening_dinner(place) and not _is_savory_lunch(place):
        return 0 if day_end >= to_min("19:30") else 6
    return 0


TIGHT_MICRO_CLUSTER_KM = 2.2
MAX_MICRO_CLUSTER_DIAMETER_KM = 3.0


def _places_distance_km(a: dict[str, Any], b: dict[str, Any]) -> float:
    return tstore.haversine_km(float(a["lat"]), float(a["lng"]), float(b["lat"]), float(b["lng"]))


def _pins_share_exclusive_slot(a: dict[str, Any], b: dict[str, Any]) -> bool:
    """Prevent forcing two mutually-exclusive circadian anchors (e.g. 2 cocktail bars, 2 sunrises,
    2 lunches, 2 dinners, 2 breakfasts, or 2 snack spots) into one cluster on the same day.
    """
    if ai_planner.is_nightlife_bar(a) and ai_planner.is_nightlife_bar(b):
        return True
    if ai_planner.is_sunrise_spot(a) and ai_planner.is_sunrise_spot(b):
        return True
    if ai_planner.is_night_spot(a) and ai_planner.is_night_spot(b):
        return True
    if _is_dessert_or_snack(a) and _is_dessert_or_snack(b):
        return True
    if a.get("category") == "FOOD" and b.get("category") == "FOOD":
        if _is_evening_dinner(a) and _is_evening_dinner(b):
            return True
        if _is_savory_lunch(a) and _is_savory_lunch(b):
            return True
        if _is_morning_breakfast(a) and _is_morning_breakfast(b):
            return True
    return False


def _cluster_pinned_places_by_proximity(
    auto_places: list[dict[str, Any]],
    *,
    max_cluster_size: int,
    max_cluster_dur_min: int = 220,
    duration_scale: float = 1.0,
) -> list[list[dict[str, Any]]]:
    """Group user-selected desired locations ONLY when they lie in the exact same immediate area
    (<= 2.2 km nearest-neighbor & <= 3.0 km diameter) without slot conflict or duration overload.
    Spread-out places remain singleton clusters so they distribute sensibly across the entire trip.
    """
    if len(auto_places) <= 1 or max_cluster_size <= 1:
        return [[p] for p in auto_places]

    def _constraint_priority(p: dict[str, Any]) -> tuple[int, int]:
        om, cm = open_close_minutes(p)
        span = max(0, cm - om)
        special = 0 if (ai_planner.is_night_spot(p) or ai_planner.is_sunrise_spot(p) or om >= to_min("16:00") or cm <= to_min("13:00")) else 1
        return (special, span)

    ordered = sorted(auto_places, key=_constraint_priority)
    clusters: list[list[dict[str, Any]]] = []
    cluster_durs: list[int] = []

    for place in ordered:
        p_dur = ai_planner.estimate_visit_duration_minutes(place, duration_scale=duration_scale)
        best_idx: int | None = None
        best_dist = TIGHT_MICRO_CLUSTER_KM + 1.0

        for idx, cl in enumerate(clusters):
            if len(cl) >= max_cluster_size:
                continue
            if cluster_durs[idx] + p_dur > max_cluster_dur_min:
                continue
            if any(_pins_share_exclusive_slot(place, m) for m in cl):
                continue
            dists = [_places_distance_km(place, m) for m in cl]
            min_d = min(dists)
            max_d = max(dists)
            if min_d <= TIGHT_MICRO_CLUSTER_KM and max_d <= MAX_MICRO_CLUSTER_DIAMETER_KM and min_d < best_dist:
                best_dist = min_d
                best_idx = idx

        if best_idx is not None:
            clusters[best_idx].append(place)
            cluster_durs[best_idx] += p_dur
        else:
            clusters.append([place])
            cluster_durs.append(p_dur)

    # Assign larger/more time-constrained clusters first so full days receive them cleanly
    def _cluster_sort_key(cl: list[dict[str, Any]]) -> tuple[int, int, int]:
        min_special = min(_constraint_priority(p)[0] for p in cl)
        min_span = min(_constraint_priority(p)[1] for p in cl)
        return (min_special, -len(cl), min_span)

    clusters.sort(key=_cluster_sort_key)
    return clusters


def _assign_pinned_places_to_days(
    *,
    must_queue: list[dict[str, Any]],
    day_frames: list[dict[str, Any]],
    explicit_days: dict[str, int],
    center_coords: tuple[float, float],
    profile_ctx: dict[str, Any] | None = None,
) -> dict[int, list[dict[str, Any]]]:
    """Sensibly distribute user-selected desired locations across the entire trip.

    Rules:
    - Explicitly day-locked pins (`explicit_days`) always stay on their requested day.
    - Remaining pins are NOT crammed into one day: load balance strictly outranks broad zone matching.
    - Pins in the exact same tight area (<= 2.2 km, compatible slots & comfortable duration) stay
      logically grouped together on the same day so the traveler avoids backtracking.
    - Full days align their `zone_key` to outer-zone pins assigned to them so filler stops stay cohesive.
    """
    by_day: dict[int, list[dict[str, Any]]] = {df["day_number"]: [] for df in day_frames}
    auto_places: list[dict[str, Any]] = []
    for place in must_queue:
        pid = place["place_id"]
        if pid in explicit_days:
            by_day[explicit_days[pid]].append(place)
        else:
            auto_places.append(place)

    if not auto_places:
        return by_day

    dur_scale = float((profile_ctx or {}).get("duration_scale") or 1.0)
    eligible_days = [df for df in day_frames if (df["day_end_m"] - df["day_start_m"]) >= 180]
    eff_day_count = max(1, len(eligible_days))
    total_pins = len(must_queue)
    target_per_day = max(1, math.ceil(total_pins / eff_day_count))
    max_cluster_size = (
        len(auto_places)
        if len(day_frames) <= 1
        else min(3, max(2, target_per_day))
    )

    clusters = _cluster_pinned_places_by_proximity(
        auto_places,
        max_cluster_size=max_cluster_size,
        max_cluster_dur_min=220,
        duration_scale=dur_scale,
    )

    def _day_pin_minutes(day_num: int) -> int:
        return sum(
            ai_planner.estimate_visit_duration_minutes(p, duration_scale=dur_scale)
            for p in by_day[day_num]
        )

    def _day_pin_cap(df: dict[str, Any]) -> int:
        window_m = max(60, int(df["day_end_m"]) - int(df["day_start_m"]))
        if df["day_kind"] in ("FULL", "SINGLE") or window_m >= 480:
            return max(2, target_per_day)
        if window_m >= 240:
            return max(1, min(2, target_per_day))
        return 1

    for cl in clusters:
        cl_dur = sum(ai_planner.estimate_visit_duration_minutes(p, duration_scale=dur_scale) for p in cl)
        cl_zones = [_place_zone_key(p, center_coords[0], center_coords[1]) for p in cl]
        primary_zone = cl_zones[0]
        cl_has_bar = any(ai_planner.is_nightlife_bar(p) for p in cl)

        # Enforce hard max 1 nightlife bar per night across the entire trip
        if cl_has_bar:
            bar_free_days = [
                df for df in day_frames
                if _day_allows_nightlife_bar(df)
                and not any(ai_planner.is_nightlife_bar(e) for e in by_day[df["day_number"]])
            ]
            if not bar_free_days:
                # No night left without a bar: skip assigning an extra bar to avoid >1 bar/night
                continue
            target_pool = bar_free_days
        else:
            target_pool = day_frames

        def _day_score(df: dict[str, Any]) -> tuple[int, int, int, int, int, int, int, int, int]:
            dnum = df["day_number"]
            existing = by_day[dnum]
            fits = 0 if all(_place_fits_day_window(p, df) for p in cl) else 1
            time_pen = sum(_day_visit_time_penalty(p, df) for p in cl)
            bar_conflict = 1 if (cl_has_bar and any(ai_planner.is_nightlife_bar(e) for e in existing)) else 0

            # Check if this cluster is genuinely co-located (<= 2.2 km) with an existing pin on this day
            tightly_colocated = bool(
                existing
                and any(_places_distance_km(p, e) <= TIGHT_MICRO_CLUSTER_KM for p in cl for e in existing)
                and not any(_pins_share_exclusive_slot(p, e) for p in cl for e in existing)
            )
            window_m = max(90, int(df["day_end_m"]) - int(df["day_start_m"]))
            proj_count = len(existing) + len(cl)
            proj_dur = _day_pin_minutes(dnum) + cl_dur
            comfortable_dur_budget = int(window_m * 0.65)
            cap = _day_pin_cap(df)

            if proj_count <= cap and proj_dur <= comfortable_dur_budget:
                cram_pen = 0
            elif tightly_colocated and proj_count <= min(3, cap + 1) and proj_dur <= int(window_m * 0.78):
                cram_pen = 0
            else:
                cram_pen = 1 + max(0, proj_count - cap)

            # Distribute pins across empty/lighter days FIRST; only co-locate on a loaded day if genuinely same exact area
            effective_load = len(existing) if not tightly_colocated else max(0, len(existing) - 1)
            slot_conflict = 1 if any(_pins_share_exclusive_slot(p, e) for p in cl for e in existing) else 0
            z_pen = 0 if df["zone_key"] == primary_zone else (1 if not _zones_conflict(df["zone_key"], primary_zone) else 2)
            kind_pen = 0 if df["day_kind"] in ("FULL", "SINGLE") else (1 if df["day_kind"] == "ARRIVAL" else 2)
            return (bar_conflict, fits, time_pen, cram_pen, slot_conflict, effective_load, proj_dur, z_pen, kind_pen)

        best_df = min(target_pool, key=_day_score)
        by_day[best_df["day_number"]].extend(cl)

    # Align FULL day zone_keys with outer-zone pins assigned to them so surrounding filler stops stay geographically cohesive
    center_zones = {"DALAT_CENTER", "CENTER"}
    for df in day_frames:
        if df["day_kind"] != "FULL":
            continue
        assigned = by_day[df["day_number"]]
        outer_pin_zones = [
            _place_zone_key(p, center_coords[0], center_coords[1])
            for p in assigned
            if _place_zone_key(p, center_coords[0], center_coords[1]) not in center_zones
        ]
        if outer_pin_zones:
            dom_zone = max(set(outer_pin_zones), key=outer_pin_zones.count)
            df["zone_key"] = dom_zone

    return by_day


def _rebalance_crammed_pins_in_staged_days(
    *,
    staged_days: list[dict[str, Any]],
    pinned_ids: set[str],
    explicit_days: dict[str, int],
    center_coords: tuple[float, float],
    profile_ctx: dict[str, Any] | None = None,
) -> None:
    """Prevent Stage-1 AI curation from cramming spread-out un-day-locked desired locations into 1 day
    when other window-compatible days have spare capacity. Genuinely co-located pins (<= 2.2 km) stay grouped.
    """
    if len(staged_days) <= 1 or len(pinned_ids) <= 1:
        return

    dur_scale = float((profile_ctx or {}).get("duration_scale") or 1.0)
    eligible = [s for s in staged_days if (s["frame"]["day_end_m"] - s["frame"]["day_start_m"]) >= 180]
    if len(eligible) <= 1:
        return

    def _unlocked_pins(stage: dict[str, Any]) -> list[dict[str, Any]]:
        return [p for p in stage["picks"] if p["place_id"] in pinned_ids and p["place_id"] not in explicit_days]

    def _all_pins(stage: dict[str, Any]) -> list[dict[str, Any]]:
        return [p for p in stage["picks"] if p["place_id"] in pinned_ids]

    total_unlocked = sum(len(_unlocked_pins(s)) for s in staged_days)
    if total_unlocked <= 1:
        return
    soft_target = max(1, math.ceil(total_unlocked / len(eligible)))

    for _ in range(total_unlocked * 2):
        # Find the most pin-heavy day that has >= 2 unlocked pins exceeding fair share
        overloaded = sorted(
            [
                s for s in staged_days
                if len(_unlocked_pins(s)) >= 2
                and (
                    len(_all_pins(s)) > max(2, soft_target)
                    or (len(_all_pins(s)) >= 2 and any(len(_all_pins(other)) == 0 for other in eligible))
                )
            ],
            key=lambda s: len(_all_pins(s)),
            reverse=True,
        )
        if not overloaded:
            break

        moved_any = False
        for src in overloaded:
            src_pins = _all_pins(src)
            src_unlocked = _unlocked_pins(src)

            # Only move a pin that is NOT tightly co-located (<= 2.2 km) with another pin on src
            movable: list[tuple[float, dict[str, Any]]] = []
            for p in src_unlocked:
                others = [o for o in src_pins if o["place_id"] != p["place_id"]]
                if not others:
                    continue
                min_d = min(_places_distance_km(p, o) for o in others)
                if min_d > TIGHT_MICRO_CLUSTER_KM:
                    movable.append((min_d, p))
            if not movable:
                continue

            # Move the farthest spread-out pin first
            movable.sort(key=lambda pair: pair[0], reverse=True)
            for _, cand in movable:
                src_time_pen = _day_visit_time_penalty(cand, src["frame"])
                cand_dur = ai_planner.estimate_visit_duration_minutes(cand, duration_scale=dur_scale)
                c_zone = _place_zone_key(cand, center_coords[0], center_coords[1])

                dest_candidates = [
                    dst for dst in staged_days
                    if dst is not src
                    and len(_all_pins(dst)) + 1 < len(src_pins)
                    and _place_fits_day_window(cand, dst["frame"])
                    and _day_visit_time_penalty(cand, dst["frame"]) <= src_time_pen + 1
                    and not any(_pins_share_exclusive_slot(cand, e) for e in _all_pins(dst))
                ]
                if not dest_candidates:
                    continue

                def _dst_key(dst: dict[str, Any]) -> tuple[int, int, int, int, int]:
                    dst_pins = _all_pins(dst)
                    coloc = 0 if (dst_pins and any(_places_distance_km(cand, e) <= TIGHT_MICRO_CLUSTER_KM for e in dst_pins)) else 1
                    dst_pin_min = sum(
                        ai_planner.estimate_visit_duration_minutes(e, duration_scale=dur_scale)
                        for e in dst_pins
                    )
                    z_pen = 0 if dst["frame"]["zone_key"] == c_zone else (1 if not _zones_conflict(dst["frame"]["zone_key"], c_zone) else 2)
                    return (
                        len(dst_pins),
                        coloc,
                        _day_visit_time_penalty(cand, dst["frame"]),
                        dst_pin_min + cand_dur,
                        z_pen,
                    )

                best_dst = min(dest_candidates, key=_dst_key)
                pid = cand["place_id"]
                src["picks"] = [p for p in src["picks"] if p["place_id"] != pid]
                best_dst["picks"].append(cand)
                note = src["place_notes"].pop(pid, None)
                if note:
                    best_dst["place_notes"][pid] = note
                s_dur = src["suggested_durations"].pop(pid, None)
                if s_dur:
                    best_dst["suggested_durations"][pid] = s_dur
                src["slot_roles"].pop(pid, None)
                best_dst["slot_roles"][pid] = _infer_default_slot_role(
                    cand,
                    temp_max_c=float(best_dst["frame"].get("temp_max_c") or 26.0),
                    rain_prob_pct=int(best_dst["frame"].get("rain_prob_pct") or 20),
                    day_frame=best_dst["frame"],
                )
                moved_any = True
                break
            if moved_any:
                break

        if not moved_any:
            break


def _enforce_max_one_bar_per_night_in_staged_days(
    *,
    staged_days: list[dict[str, Any]],
    pinned_ids: set[str],
) -> None:
    """Enforce hard nightlife realism across Stage-1 AI days:
    - Every nightlife bar/cocktail bar gets `slot_role = 'LATE_NIGHT'`.
    - No nightlife bar sits on an early departure day (relocated to a bar-free night if available).
    - Strictly MAXIMUM 1 nightlife bar per night across the entire trip (excess bars relocated to
      another bar-free eligible night, or dropped if every eligible night already has 1 bar).
    """
    def _bars_on(stage: dict[str, Any]) -> list[dict[str, Any]]:
        return [p for p in stage["picks"] if ai_planner.is_nightlife_bar(p)]

    def _find_bar_free_night(exclude_stage: dict[str, Any]) -> dict[str, Any] | None:
        cands = [
            s for s in staged_days
            if s is not exclude_stage
            and _day_allows_nightlife_bar(s["frame"])
            and not _bars_on(s)
        ]
        if not cands:
            return None
        cands.sort(key=lambda s: (0 if s["frame"]["day_kind"] in ("FULL", "SINGLE") else 1, len(s["picks"])))
        return cands[0]

    # 1. Relocate any bar placed on an ineligible departure day
    for stage in staged_days:
        if _day_allows_nightlife_bar(stage["frame"]):
            continue
        for bar in list(_bars_on(stage)):
            pid = bar["place_id"]
            stage["picks"] = [p for p in stage["picks"] if p["place_id"] != pid]
            note = stage["place_notes"].pop(pid, None)
            s_dur = stage["suggested_durations"].pop(pid, None)
            stage["slot_roles"].pop(pid, None)
            dst = _find_bar_free_night(stage)
            if dst is not None and pid in pinned_ids:
                dst["picks"].append(bar)
                dst["slot_roles"][pid] = "LATE_NIGHT"
                if note:
                    dst["place_notes"][pid] = note
                if s_dur:
                    dst["suggested_durations"][pid] = s_dur

    # 2. Cap every night strictly to max 1 nightlife bar (pinned preferred over unpinned)
    for stage in staged_days:
        bars = _bars_on(stage)
        if len(bars) <= 1:
            for b in bars:
                stage["slot_roles"][b["place_id"]] = "LATE_NIGHT"
            continue
        bars_sorted = sorted(bars, key=lambda b: (0 if b["place_id"] in pinned_ids else 1))
        keeper = bars_sorted[0]
        stage["slot_roles"][keeper["place_id"]] = "LATE_NIGHT"
        for extra in bars_sorted[1:]:
            pid = extra["place_id"]
            stage["picks"] = [p for p in stage["picks"] if p["place_id"] != pid]
            note = stage["place_notes"].pop(pid, None)
            s_dur = stage["suggested_durations"].pop(pid, None)
            stage["slot_roles"].pop(pid, None)
            dst = _find_bar_free_night(stage)
            if dst is not None and pid in pinned_ids:
                dst["picks"].append(extra)
                dst["slot_roles"][pid] = "LATE_NIGHT"
                if note:
                    dst["place_notes"][pid] = note
                if s_dur:
                    dst["suggested_durations"][pid] = s_dur


def _enforce_activity_variation_in_staged_days(
    *,
    staged_days: list[dict[str, Any]],
    all_candidates: list[dict[str, Any]],
    used_ids: set[str],
    pinned_ids: set[str],
    stay_coords: tuple[float, float],
    center_coords: tuple[float, float],
    profile_ctx: dict[str, Any] | None = None,
) -> None:
    """Prevent monotonous Stage-1 LLM days (e.g., 2–3 unpinned cafes in one day, or 3+ identical-archetype
    unpinned sightseeing stops) by swapping excess unpinned duplicates for a contrasting archetype.
    Never modifies or drops user-pinned places.
    """
    for stage in staged_days:
        df = stage["frame"]
        picks = stage["picks"]
        if len(picks) <= 2:
            continue

        # 1. Cap unpinned non-bar cafes to <= 1 per day (pinned cafes always preserved)
        day_cafes = [p for p in picks if p.get("category") == "CAFE" and not ai_planner.is_nightlife_bar(p)]
        if len(day_cafes) > 1:
            pinned_cafes = [p for p in day_cafes if p["place_id"] in pinned_ids]
            unpinned_cafes = [p for p in day_cafes if p["place_id"] not in pinned_ids]
            keep_unpinned = max(0, 1 - len(pinned_cafes))
            excess_cafes = unpinned_cafes[keep_unpinned:]
            if excess_cafes:
                existing_archs = {ai_planner.classify_activity_archetype(p) for p in picks}
                for exc in excess_cafes:
                    epid = exc["place_id"]
                    stage["picks"] = [p for p in stage["picks"] if p["place_id"] != epid]
                    stage["slot_roles"].pop(epid, None)
                    stage["place_notes"].pop(epid, None)
                    stage["suggested_durations"].pop(epid, None)
                    # Try replacing with a contrasting sightseeing/cultural/scenic stop in a compatible zone
                    rep = next(
                        (
                            c for c in all_candidates
                            if c["place_id"] not in used_ids
                            and c.get("category") in ("SIGHTSEEING", "EXPERIENCE")
                            and not ai_planner.is_nightlife_bar(c)
                            and not ai_planner.is_night_spot(c)
                            and not ai_planner.is_sunrise_spot(c)
                            and ai_planner.classify_activity_archetype(c) not in existing_archs
                            and not _zones_conflict(df["zone_key"], _place_zone_key(c, center_coords[0], center_coords[1]))
                            and _place_fits_day_window(c, df)
                            and (not (profile_ctx and profile_ctx.get("avoid_high_exertion")) or ai_planner.classify_exertion_level(c) != "HIGH")
                        ),
                        None,
                    )
                    if rep is not None:
                        rpid = rep["place_id"]
                        used_ids.add(rpid)
                        existing_archs.add(ai_planner.classify_activity_archetype(rep))
                        stage["picks"].append(rep)
                        stage["slot_roles"][rpid] = _infer_default_slot_role(
                            rep,
                            temp_max_c=float(df.get("temp_max_c") or 26.0),
                            rain_prob_pct=int(df.get("rain_prob_pct") or 20),
                            day_frame=df,
                        )
                        stage["place_notes"][rpid] = "Bổ sung điểm trải nghiệm đa dạng giúp lịch trình cân bằng nhịp độ."

        # 1b. Cap unpinned main meals to <= 1 per meal slot (BREAKFAST / LUNCH / DINNER) & unpinned snacks to <= 1/day
        def _stage_meal_slot(pl: dict[str, Any]) -> str:
            r = stage["slot_roles"].get(pl["place_id"], "")
            if r in ("BREAKFAST", "LUNCH", "DINNER"):
                return r
            m_roles = ai_planner.infer_meal_roles(pl)
            if "LUNCH" in m_roles:
                return "LUNCH"
            if "DINNER" in m_roles:
                return "DINNER"
            if "BREAKFAST" in m_roles:
                return "BREAKFAST"
            return "LUNCH"

        def _find_diverse_sight_replacement(existing_archs_set: set[str]) -> dict[str, Any] | None:
            return next(
                (
                    c for c in all_candidates
                    if c["place_id"] not in used_ids
                    and c.get("category") in ("SIGHTSEEING", "EXPERIENCE")
                    and not ai_planner.is_nightlife_bar(c)
                    and not ai_planner.is_night_spot(c)
                    and not ai_planner.is_sunrise_spot(c)
                    and ai_planner.classify_activity_archetype(c) not in existing_archs_set
                    and not _zones_conflict(df["zone_key"], _place_zone_key(c, center_coords[0], center_coords[1]))
                    and _place_fits_day_window(c, df)
                    and (not (profile_ctx and profile_ctx.get("avoid_high_exertion")) or ai_planner.classify_exertion_level(c) != "HIGH")
                ),
                None,
            )

        day_main_meals = [p for p in stage["picks"] if ai_planner.is_main_meal_food(p)]
        if len(day_main_meals) > 1:
            by_meal_slot: dict[str, list[dict[str, Any]]] = {"BREAKFAST": [], "LUNCH": [], "DINNER": []}
            for mp in day_main_meals:
                by_meal_slot[_stage_meal_slot(mp)].append(mp)

            for mslot in ("LUNCH", "DINNER", "BREAKFAST"):
                group_m = by_meal_slot[mslot]
                if len(group_m) <= 1:
                    continue
                pinned_m = [p for p in group_m if p["place_id"] in pinned_ids]
                unpinned_m = [p for p in group_m if p["place_id"] not in pinned_ids]
                keep_unpinned_m = max(0, 1 - len(pinned_m))
                kept_m = [*pinned_m, *unpinned_m[:keep_unpinned_m]]
                excess_m = unpinned_m[keep_unpinned_m:]
                kept_cuisines = {ai_planner.classify_cuisine_family(k) for k in kept_m}
                existing_archs_m = {ai_planner.classify_activity_archetype(p) for p in stage["picks"]}

                for exc in excess_m:
                    epid = exc["place_id"]
                    exc_cuisine = ai_planner.classify_cuisine_family(exc)
                    # Try reassigning an excess unpinned LUNCH to DINNER (or vice-versa) if that slot is empty & cuisine differs
                    reassigned = False
                    if (
                        mslot == "LUNCH"
                        and not by_meal_slot["DINNER"]
                        and df["day_end_m"] >= to_min("19:00")
                        and _is_evening_dinner(exc)
                        and (exc_cuisine == "OTHER" or exc_cuisine not in kept_cuisines)
                    ):
                        stage["slot_roles"][epid] = "DINNER"
                        by_meal_slot["DINNER"].append(exc)
                        reassigned = True
                    elif (
                        mslot == "DINNER"
                        and not by_meal_slot["LUNCH"]
                        and df["day_start_m"] <= to_min("13:00")
                        and _is_savory_lunch(exc)
                        and (exc_cuisine == "OTHER" or exc_cuisine not in kept_cuisines)
                    ):
                        stage["slot_roles"][epid] = "LUNCH"
                        by_meal_slot["LUNCH"].append(exc)
                        reassigned = True

                    if reassigned:
                        continue

                    stage["picks"] = [p for p in stage["picks"] if p["place_id"] != epid]
                    stage["slot_roles"].pop(epid, None)
                    stage["place_notes"].pop(epid, None)
                    stage["suggested_durations"].pop(epid, None)
                    rep = _find_diverse_sight_replacement(existing_archs_m)
                    if rep is not None:
                        rpid = rep["place_id"]
                        used_ids.add(rpid)
                        existing_archs_m.add(ai_planner.classify_activity_archetype(rep))
                        stage["picks"].append(rep)
                        stage["slot_roles"][rpid] = _infer_default_slot_role(
                            rep,
                            temp_max_c=float(df.get("temp_max_c") or 26.0),
                            rain_prob_pct=int(df.get("rain_prob_pct") or 20),
                            day_frame=df,
                        )
                        stage["place_notes"][rpid] = "Bổ sung điểm tham quan để tránh trùng bữa ăn chính trong ngày."

        # 1c. Enforce daily main-meal cuisine diversity (swap duplicate unpinned cuisines like 2 VEGETARIAN or 2 RICE)
        is_veg_user = bool(((profile_ctx or {}).get("dietary_flags") or {}).get("vegetarian"))
        seen_day_cuisines: set[str] = set()
        main_meals_ordered = sorted(
            [p for p in stage["picks"] if ai_planner.is_main_meal_food(p)],
            key=lambda p: (0 if p["place_id"] in pinned_ids else 1),
        )
        for mp in main_meals_ordered:
            mpid = mp["place_id"]
            cf = ai_planner.classify_cuisine_family(mp)
            if not cf or cf in ("OTHER", "SNACK"):
                continue
            if cf not in seen_day_cuisines:
                seen_day_cuisines.add(cf)
                continue
            if mpid in pinned_ids or (is_veg_user and cf == "VEGETARIAN"):
                continue
            mslot = _stage_meal_slot(mp)
            rep_food = next(
                (
                    c for c in all_candidates
                    if c["place_id"] not in used_ids
                    and ai_planner.is_main_meal_food(c)
                    and mslot in ai_planner.infer_meal_roles(c)
                    and ai_planner.classify_cuisine_family(c) not in seen_day_cuisines
                    and (is_veg_user or ai_planner.classify_cuisine_family(c) != "VEGETARIAN")
                    and not _zones_conflict(df["zone_key"], _place_zone_key(c, center_coords[0], center_coords[1]))
                    and _place_fits_day_window(c, df)
                ),
                None,
            )
            if rep_food is not None:
                rfpid = rep_food["place_id"]
                used_ids.add(rfpid)
                rf_cf = ai_planner.classify_cuisine_family(rep_food)
                if rf_cf and rf_cf not in ("OTHER", "SNACK"):
                    seen_day_cuisines.add(rf_cf)
                idx_m = next((i for i, x in enumerate(stage["picks"]) if x["place_id"] == mpid), None)
                if idx_m is not None:
                    stage["picks"][idx_m] = rep_food
                    stage["slot_roles"].pop(mpid, None)
                    stage["place_notes"].pop(mpid, None)
                    stage["suggested_durations"].pop(mpid, None)
                    stage["slot_roles"][rfpid] = mslot
                    stage["place_notes"][rfpid] = "Đổi món đặc sản địa phương để bữa ăn trong ngày đa dạng hơn."

        # Cap unpinned SNACK stops to <= 1 per day (pinned snacks always preserved)
        day_snacks = [p for p in stage["picks"] if _is_dessert_or_snack(p)]
        if len(day_snacks) > 1:
            pinned_sn = [p for p in day_snacks if p["place_id"] in pinned_ids]
            unpinned_sn = [p for p in day_snacks if p["place_id"] not in pinned_ids]
            keep_unpinned_sn = max(0, 1 - len(pinned_sn))
            for exc in unpinned_sn[keep_unpinned_sn:]:
                epid = exc["place_id"]
                stage["picks"] = [p for p in stage["picks"] if p["place_id"] != epid]
                stage["slot_roles"].pop(epid, None)
                stage["place_notes"].pop(epid, None)
                stage["suggested_durations"].pop(epid, None)

        # 2. Prevent 3+ unpinned stops of the exact same sightseeing archetype on one day
        by_arch: dict[str, list[dict[str, Any]]] = {}
        for p in stage["picks"]:
            arch = ai_planner.classify_activity_archetype(p)
            if arch in ("DINING", "NIGHTLIFE_BAR"):
                continue
            by_arch.setdefault(arch, []).append(p)
        for arch, group in by_arch.items():
            if len(group) <= 2:
                continue
            unpinned_extra = [p for p in group if p["place_id"] not in pinned_ids][1:]
            present_archs = {ai_planner.classify_activity_archetype(p) for p in stage["picks"]}
            for exc in unpinned_extra:
                if sum(1 for p in stage["picks"] if ai_planner.classify_activity_archetype(p) == arch) <= 2:
                    break
                epid = exc["place_id"]
                rep = next(
                    (
                        c for c in all_candidates
                        if c["place_id"] not in used_ids
                        and c.get("category") in ("SIGHTSEEING", "EXPERIENCE", "CAFE")
                        and not ai_planner.is_nightlife_bar(c)
                        and ai_planner.classify_activity_archetype(c) not in present_archs
                        and not _zones_conflict(df["zone_key"], _place_zone_key(c, center_coords[0], center_coords[1]))
                        and _place_fits_day_window(c, df)
                    ),
                    None,
                )
                stage["picks"] = [p for p in stage["picks"] if p["place_id"] != epid]
                stage["slot_roles"].pop(epid, None)
                stage["place_notes"].pop(epid, None)
                stage["suggested_durations"].pop(epid, None)
                if rep is not None:
                    rpid = rep["place_id"]
                    used_ids.add(rpid)
                    present_archs.add(ai_planner.classify_activity_archetype(rep))
                    stage["picks"].append(rep)
                    stage["slot_roles"][rpid] = _infer_default_slot_role(
                        rep,
                        temp_max_c=float(df.get("temp_max_c") or 26.0),
                        rain_prob_pct=int(df.get("rain_prob_pct") or 20),
                        day_frame=df,
                    )


def _pivot_rainy_afternoon_outdoor_stops_in_staged_days(
    *,
    staged_days: list[dict[str, Any]],
    all_candidates: list[dict[str, Any]],
    used_ids: set[str],
    pinned_ids: set[str],
    center_coords: tuple[float, float],
) -> None:
    """When afternoon rain is forecasted (`afternoon_rain_prob_pct >= 55`), automatically swap unpinned
    afternoon `outdoor` (`rain_friendly == False`) stops for `rain_friendly == True` (`rain_tolerance_score >= 0.70`)
    venues (art museums, pottery workshops, indoor cafes) in a compatible zone.
    """
    for stage in staged_days:
        df = stage["frame"]
        if int(df.get("afternoon_rain_prob_pct") or 0) < 55:
            continue
        for idx, p in enumerate(list(stage["picks"])):
            pid = p["place_id"]
            if pid in pinned_ids:
                continue
            role = stage["slot_roles"].get(pid, "")
            if role not in ("AFTERNOON_SIGHT", "MIDDAY_INDOOR", "SUNSET", "CAFE"):
                continue
            if ai_planner.is_rain_friendly(p):
                continue
            # Find closest high rain-tolerance venue matching compatible zone & afternoon hours
            cands = [
                c for c in all_candidates
                if c["place_id"] not in used_ids
                and c.get("category") in ("SIGHTSEEING", "EXPERIENCE", "CAFE")
                and not ai_planner.is_nightlife_bar(c)
                and not ai_planner.is_night_spot(c)
                and ai_planner.is_rain_friendly(c)
                and ai_planner.rain_tolerance(c) >= 0.70
                and not _zones_conflict(df["zone_key"], _place_zone_key(c, center_coords[0], center_coords[1]))
                and open_close_minutes(c)[0] <= to_min("14:00")
                and open_close_minutes(c)[1] >= to_min("16:30")
            ]
            if not cands:
                continue
            cands.sort(
                key=lambda c: (
                    0 if _place_zone_key(c, center_coords[0], center_coords[1]) == df["zone_key"] else 1,
                    0 if c.get("category") == p.get("category") else 1,
                    -ai_planner.rain_tolerance(c),
                    tstore.haversine_km(float(p["lat"]), float(p["lng"]), float(c["lat"]), float(c["lng"])),
                )
            )
            rep = cands[0]
            rpid = rep["place_id"]
            used_ids.add(rpid)
            stage["picks"][idx] = rep
            stage["slot_roles"].pop(pid, None)
            stage["place_notes"].pop(pid, None)
            stage["suggested_durations"].pop(pid, None)
            stage["slot_roles"][rpid] = "MIDDAY_INDOOR" if rep.get("category") != "CAFE" else "CAFE"
            stage["place_notes"][rpid] = "Tự động chuyển sang điểm trong nhà phù hợp trời mưa buổi chiều."


def _extract_day_weather_windows(day_frame: dict[str, Any] | None) -> dict[str, float | int]:
    """Normalize diurnal weather periods (morning/midday/afternoon/evening rain & midday peak heat)."""
    df = day_frame or {}
    rain_max = int(df.get("rain_prob_pct") or 20)
    temp_max = float(df.get("temp_max_c") or 26.0)
    return {
        "rain_prob_pct": rain_max,
        "morning_rain_prob_pct": int(
            df["morning_rain_prob_pct"]
            if df.get("morning_rain_prob_pct") is not None
            else max(10, int(round(rain_max * 0.50)))
        ),
        "midday_rain_prob_pct": int(
            df["midday_rain_prob_pct"]
            if df.get("midday_rain_prob_pct") is not None
            else max(10, int(round(rain_max * 0.70)))
        ),
        "afternoon_rain_prob_pct": int(
            df["afternoon_rain_prob_pct"]
            if df.get("afternoon_rain_prob_pct") is not None
            else rain_max
        ),
        "evening_rain_prob_pct": int(
            df["evening_rain_prob_pct"]
            if df.get("evening_rain_prob_pct") is not None
            else max(10, int(round(rain_max * 0.65)))
        ),
        "temp_max_c": temp_max,
        "midday_temp_c": float(df.get("midday_temp_c") or temp_max),
    }


def evaluate_adjacent_sequence(
    *,
    sequence: list[dict[str, Any]],
    start_pt: tuple[float, float],
    end_pt: tuple[float, float],
    dur_mat: list[list[int]],
    idx_by_pid: dict[str, int],
    end_idx: int,
    day_start_m: int,
    day_end_m: int,
    roles_map: dict[str, str],
    weather_windows: dict[str, float | int],
    profile_ctx: dict[str, Any] | None = None,
    transport_mode: str = "LOCAL_ONLY",
    prefer_peaceful_nature_morning: bool = False,
) -> dict[str, float]:
    """Holistically score a day's adjacent stop sequence across all 6 coupled quality pillars:
    1. Time (opening/closing feasibility, realistic duration, standard biological meal windows & spacing)
    2. Distance (real pairwise transit minutes + anti-zig-zag backtracking penalty)
    3. Weather (diurnal rain probability & midday peak heat vs indoor/outdoor & exertion)
    4. Activity Variation (anti-monotony: no back-to-back cafes, no clustering identical archetypes)
    5. Human Biological Rhythms (energy alternation HIGH <-> LOW, early-afternoon post-lunch dip, morning peak)
    6. User Profile (fitness, travel pace, family/demographic constraints, interest match)
    Lower total score is strictly better.
    """
    if not sequence:
        return {
            "total": 0.0,
            "time": 0.0,
            "distance": 0.0,
            "weather": 0.0,
            "profile": 0.0,
            "variation": 0.0,
            "biorhythm": 0.0,
        }

    prof = profile_ctx or {}
    fitness = str(prof.get("fitness_level") or "MODERATE").upper()
    pace = str(prof.get("preferred_pace") or "BALANCED").upper()
    children = int(prof.get("children") or 0)
    travel_group = str(prof.get("travel_group") or "SOLO").upper()
    light_or_family = fitness == "LIGHT" or children > 0 or travel_group == "FAMILY"
    dur_scale = float(prof.get("duration_scale") or 1.0)
    rest_buf = max(0, min(20, int(prof.get("min_rest_buffer_min") or 10)))
    combined_interests = prof.get("combined_interests") or set()

    dist_weight = 1.45 if light_or_family else (1.15 if pace == "RELAXED" else 1.0)
    m_rain = int(weather_windows.get("morning_rain_prob_pct") or 20)
    md_rain = int(weather_windows.get("midday_rain_prob_pct") or 20)
    af_rain = int(weather_windows.get("afternoon_rain_prob_pct") or 20)
    ev_rain = int(weather_windows.get("evening_rain_prob_pct") or 20)
    midday_temp = float(weather_windows.get("midday_temp_c") or 26.0)
    rainy_morning_only = m_rain >= 55 and af_rain < 45

    def _rain_at(minute_val: int) -> int:
        if minute_val < 12 * 60:
            return m_rain
        if minute_val < 15 * 60:
            return md_rain
        if minute_val < 19 * 60:
            return af_rain
        return ev_rain

    time_cost = 0.0
    distance_cost = 0.0
    weather_cost = 0.0
    profile_cost = 0.0
    variation_cost = 0.0
    biorhythm_cost = 0.0

    cursor = day_start_m
    prev_idx = 0
    prev_pt: tuple[float, float] = start_pt
    prev_prev_pt: tuple[float, float] | None = None
    prev_place: dict[str, Any] | None = None
    prev_exertion: str | None = None
    prev_archetype: str | None = None
    prev_role: str = ""
    prev_zone_id: str | None = None
    closed_corridor_zones: set[str] = set()
    consec_same_arch = 0
    consec_sightseeing = 0
    consec_active_exert = 0
    last_savory_meal_end: int | None = None
    hunger_anchor_m = day_start_m
    stamina = sm.STAMINA_START
    prev_heavy_drain = False
    two_wheel_mode = str(transport_mode or "").upper() in ("MOTORBIKE", "BICYCLE", "WALKING")

    for pos, place in enumerate(sequence):
        pid = str(place.get("place_id") or f"idx-{pos}")
        c_idx = idx_by_pid[pid]
        c_pt = (float(place["lat"]), float(place["lng"]))
        role = roles_map.get(pid, "")
        cat = str(place.get("category") or "SIGHTSEEING").upper()
        env = str(place.get("environment") or "MIXED").upper()
        zone_id = str(place.get("zone_id") or "").strip().lower()
        celestial_win = ai_planner.celestial_pin_window(place)
        rain_tol = ai_planner.rain_tolerance(place)
        night_safe = ai_planner.night_safety_level(place)
        energy_cost = sm.place_energy_cost(place)
        heavy_drain = sm.is_heavy_energy_drain(place)
        venue_purpose = sm.place_venue_purpose(place)
        vibe_tag = sm.place_vibe_tag(place)
        post_lunch_ok = sm.place_is_post_lunch_friendly(place)
        exertion = ai_planner.classify_exertion_level(place)
        archetype = ai_planner.classify_activity_archetype(place)
        is_relaxing = ai_planner.is_relaxing_recovery_stop(place)
        heat_sens = ai_planner.is_heat_sensitive_outdoor(place)
        is_bar = ai_planner.is_nightlife_bar(place)
        is_sunset = ai_planner.is_sunset_spot(place)
        is_night = ai_planner.is_night_spot(place)
        open_m, close_m = open_close_minutes(place)
        dur_m = (
            int(place["duration_minutes"])
            if place.get("duration_minutes") and not place.get("visit_duration_minutes")
            else ai_planner.estimate_visit_duration_minutes(place, duration_scale=dur_scale)
        )

        # ---- 1. DISTANCE, GEOSPATIAL ZONE CLUSTERING & ANTI-ZIG-ZAG ----
        t_min = max(5, min(90, int(dur_mat[prev_idx][c_idx])))
        if two_wheel_mode and bool(place.get("elevation_warning", False)):
            t_min = min(90, int(round(t_min * 1.18)))
        distance_cost += t_min * dist_weight
        if light_or_family and t_min > 28:
            distance_cost += (t_min - 28) * 0.85

        if zone_id and prev_zone_id:
            if zone_id == prev_zone_id:
                distance_cost -= 9.0 if zone_id != "city_center" else 3.5
            else:
                if prev_zone_id != "city_center":
                    closed_corridor_zones.add(prev_zone_id)
                if zone_id in closed_corridor_zones:
                    # Penalize leaving a corridor zone and zig-zagging back into it later
                    distance_cost += 18.0 * dist_weight

        if prev_prev_pt is not None:
            d_ab = tstore.haversine_km(prev_prev_pt[0], prev_prev_pt[1], prev_pt[0], prev_pt[1])
            d_bc = tstore.haversine_km(prev_pt[0], prev_pt[1], c_pt[0], c_pt[1])
            d_ac = tstore.haversine_km(prev_prev_pt[0], prev_prev_pt[1], c_pt[0], c_pt[1])
            # Penalize clear geographic backtracking (A -> far B -> back near A)
            if d_ab >= 2.0 and d_bc >= 2.0 and (d_ab + d_bc - d_ac) >= 3.2 and (d_ab + d_bc) / max(0.5, d_ac) >= 2.1:
                distance_cost += 16.0 * dist_weight

        # ---- 2. SIMULATED CLOCK, CELESTIAL PINNING & STANDARD BIOLOGICAL MEAL TIMES ----
        lead = t_min + (0 if pos == 0 else rest_buf)
        arr = cursor + lead
        soft_floor = open_m
        if role == "SUNRISE":
            dawn_t = to_min("05:00") if celestial_win in ("sunrise", "both") else to_min("05:30")
            soft_floor = max(open_m, dawn_t)
            if pos == 0 and open_m <= to_min("06:30"):
                arr = min(arr, max(open_m, dawn_t))
        elif role == "BREAKFAST":
            soft_floor = max(open_m, to_min("07:00"))
        elif role == "LUNCH":
            lunch_floor = to_min("11:30") if day_end_m >= to_min("13:30") else to_min("11:15")
            soft_floor = max(open_m, lunch_floor)
        elif role == "SNACK":
            if day_end_m >= to_min("15:30") and close_m >= to_min("15:30"):
                soft_floor = max(open_m, to_min("15:00"))
        elif role == "SUNSET" and celestial_win in ("sunset", "both") and close_m >= to_min("17:30"):
            soft_floor = max(open_m, to_min("16:45"))
        elif role == "DINNER":
            soft_floor = max(open_m, to_min("18:00"))
        elif role == "EVENING":
            soft_floor = max(open_m, to_min("18:30"))
        elif role == "LATE_NIGHT" or is_bar:
            soft_floor = max(open_m, to_min("22:00")) if close_m >= to_min("23:30") else max(open_m, close_m - dur_m)

        start = max(arr, soft_floor)
        end = start + dur_m
        eff_day_end = max(day_end_m, min(close_m, to_min("23:55"))) if (role == "LATE_NIGHT" or is_bar) else day_end_m

        if end > close_m:
            time_cost += 260.0 + (end - close_m) * 4.0
        if end > eff_day_end:
            time_cost += 180.0 + (end - eff_day_end) * 3.0
        if role not in ("DINNER", "EVENING", "LATE_NIGHT", "SUNSET") and (open_m - arr) > 45:
            time_cost += (open_m - arr - 45) * 0.9

        if role == "BREAKFAST":
            if start > to_min("09:45"):
                time_cost += 130.0
            elif to_min("07:00") <= start <= to_min("09:30"):
                time_cost -= 12.0
        elif role == "LUNCH":
            if start < to_min("11:15") or start > to_min("13:45"):
                time_cost += 150.0
            elif to_min("11:30") <= start <= to_min("13:15"):
                time_cost -= 16.0
        elif role == "DINNER":
            if start < to_min("17:30"):
                time_cost += 170.0
            elif start > to_min("20:45"):
                time_cost += 115.0
            elif to_min("18:00") <= start <= to_min("19:45"):
                time_cost -= 16.0
        elif is_bar or role == "LATE_NIGHT":
            if start < to_min("21:30"):
                time_cost += 300.0
        elif is_night or role == "EVENING":
            if start < to_min("18:00"):
                time_cost += 200.0
        elif celestial_win == "sunrise":
            if to_min("05:00") <= start <= to_min("06:00"):
                time_cost -= 28.0
            elif start > to_min("06:30"):
                time_cost += 115.0
        elif celestial_win == "sunset":
            if to_min("16:45") <= start <= to_min("17:45"):
                time_cost -= 28.0
            elif start < to_min("16:00") or start > to_min("18:15"):
                time_cost += 115.0
        elif is_sunset or role == "SUNSET":
            if to_min("15:15") <= start <= to_min("17:45"):
                time_cost -= 18.0
            elif start < to_min("14:00"):
                time_cost += 26.0
            elif start >= to_min("18:15"):
                time_cost += 120.0
        elif role == "SNACK":
            if to_min("15:00") <= start <= to_min("17:30") or to_min("20:00") <= start <= to_min("21:30"):
                time_cost -= 12.0
            elif start < to_min("14:00") and day_end_m >= to_min("16:00"):
                time_cost += 45.0
            if last_savory_meal_end is not None and (start - last_savory_meal_end) < 75:
                time_cost += 65.0

        # Keep daytime non-bar cafes in morning/afternoon rather than after dinner (independent of is_sunset)
        if role == "CAFE" and not is_bar and not is_night and day_start_m < to_min("17:00"):
            if to_min("13:00") <= start <= to_min("17:30"):
                time_cost -= 16.0
            elif to_min("09:00") <= start < to_min("11:30"):
                time_cost -= 8.0
            elif start >= to_min("18:00"):
                time_cost += 165.0

        # Biological meal spacing: savory main meals must be spaced by >= 2h45m (165 min)
        if role in ("BREAKFAST", "LUNCH", "DINNER") and archetype == "DINING":
            if last_savory_meal_end is not None and (start - last_savory_meal_end) < 165:
                time_cost += 145.0
            last_savory_meal_end = end

        # ---- 3. ACTIVITY VARIATION (PREVENTING MONOTONY) ----
        if prev_archetype is not None and prev_archetype == archetype:
            consec_same_arch += 1
        else:
            consec_same_arch = 1

        if prev_place is not None:
            if archetype == "DINING" and prev_archetype == "DINING":
                variation_cost += 150.0
            elif archetype == "CAFE_RELAX" and prev_archetype == "CAFE_RELAX":
                # Never cluster 2+ cafes back-to-back (and severely penalize 3 in a row)
                variation_cost += 145.0 if consec_same_arch == 2 else 220.0
            elif archetype == "NATURE_ACTIVE" and prev_archetype == "NATURE_ACTIVE":
                variation_cost += 64.0
            elif archetype == "CULTURE_HERITAGE" and prev_archetype == "CULTURE_HERITAGE":
                variation_cost += 36.0 if consec_same_arch == 2 else 72.0
            elif archetype == "NATURE_SCENIC" and prev_archetype == "NATURE_SCENIC":
                variation_cost += 28.0 if consec_same_arch == 2 else 60.0
            elif archetype == "WELLNESS_RELAX" and prev_archetype == "WELLNESS_RELAX":
                variation_cost += 52.0
            elif prev_archetype == archetype and archetype not in ("DINING", "NIGHTLIFE_BAR"):
                variation_cost += 32.0
            elif prev_archetype != archetype and archetype != "DINING" and prev_archetype != "DINING":
                # Gentle reward for fresh experiential variety across adjacent stops
                variation_cost -= 6.0

        if cat in ("SIGHTSEEING", "EXPERIENCE"):
            consec_sightseeing += 1
            if consec_sightseeing >= 3:
                variation_cost += 46.0 if (light_or_family or pace == "RELAXED") else (32.0 if pace == "BALANCED" else 20.0)
        else:
            consec_sightseeing = 0

        # ---- 4. WEATHER FIT AT SIMULATED VISIT TIME ----
        mid_m = (start + end) // 2
        rain_mid = _rain_at(mid_m)
        rain_peak = max(_rain_at(start), rain_mid, _rain_at(max(start, end - 1)))
        eff_rain = int(round(rain_mid * 0.65 + rain_peak * 0.35))

        if eff_rain >= 55:
            rain_scale = min(1.8, (eff_rain - 40) / 30.0)
            if rain_tol < 0.65:
                exposure = 1.0 - rain_tol
                base_pen = 115.0 if exertion == "HIGH" else 85.0
                weather_cost += base_pen * exposure * rain_scale
            else:
                # Continuous rain-tolerance reward (indoor museums/workshops 0.95 > covered patios 0.70)
                weather_cost -= 26.0 * ((rain_tol - 0.50) / 0.50)
        elif eff_rain <= 30 and env == "OUTDOOR" and exertion == "HIGH":
            weather_cost -= 8.0

        # Midday peak-heat protection (11:30–14:30 on hot days >= 29°C)
        midday_overlap = max(0, min(end, to_min("14:30")) - max(start, to_min("11:30")))
        if midday_temp >= 29.0 and midday_overlap > 0:
            cov = min(1.0, midday_overlap / max(45.0, float(dur_m)))
            if heat_sens and exertion == "HIGH":
                weather_cost += 68.0 * (0.55 + 0.45 * cov)
            elif heat_sens:
                weather_cost += 42.0 * (0.55 + 0.45 * cov)
            elif env == "INDOOR" and cat in ("SIGHTSEEING", "EXPERIENCE"):
                weather_cost -= 24.0 * cov
                if to_min("11:30") <= start <= to_min("13:30"):
                    weather_cost -= 12.0
            elif env == "INDOOR" or cat in ("FOOD", "CAFE"):
                weather_cost -= 10.0 * cov

        # ---- 5. HUMAN BIOLOGICAL RHYTHMS & STATE MACHINE RULES 1, 2, 3, 5 ----
        # Rule 1 (Stamina Bar): forbid consecutive heavy-drain (energy_cost <= -30) & enforce < 30 break condition
        if prev_heavy_drain and heavy_drain:
            biorhythm_cost += 120.0
        if stamina < sm.STAMINA_BREAK_THRESHOLD and energy_cost <= 0:
            biorhythm_cost += 140.0
        elif stamina < 45 and energy_cost > 0:
            biorhythm_cost -= 18.0

        # Rule 2 (Hunger Guard): penalize > 4.5h (270 min) without a food stop
        if venue_purpose == "food":
            hunger_anchor_m = end
        elif (start - hunger_anchor_m) > sm.HUNGER_MAX_ELAPSED_MINS:
            biorhythm_cost += 95.0

        if prev_exertion is not None:
            if prev_exertion == "HIGH" and exertion == "HIGH":
                biorhythm_cost += 82.0 if light_or_family else (64.0 if (pace == "RELAXED" or fitness == "MODERATE") else 48.0)
            elif prev_exertion == "HIGH" and (exertion == "LOW" or is_relaxing):
                biorhythm_cost -= 26.0 if (light_or_family or pace == "RELAXED") else 18.0
            elif prev_exertion == "MODERATE" and archetype in ("CAFE_RELAX", "WELLNESS_RELAX"):
                biorhythm_cost -= 8.0

        # Track cumulative active-exertion streak without a LOW/relaxing recovery breather
        if exertion in ("HIGH", "MODERATE") and not is_relaxing:
            consec_active_exert += 1
            if consec_active_exert >= 3:
                biorhythm_cost += 40.0 if (light_or_family or pace == "RELAXED") else (28.0 if pace == "BALANCED" else 16.0)
        else:
            consec_active_exert = 0

        # Morning biological energy peak (08:00–11:30): favor dry HIGH-exertion activities while fresh
        if exertion == "HIGH" and m_rain < 50:
            if start < to_min("11:30"):
                biorhythm_cost -= 14.0
            elif start >= to_min("15:30"):
                biorhythm_cost += 10.0

        # Rule 3 (Post-Lunch Dip 13:00–15:00) & early-afternoon energy restoration:
        dip_overlap = max(0, min(end, to_min("15:15")) - max(start, to_min("13:00")))
        if to_min("13:00") <= start < to_min("15:00") and venue_purpose != "food":
            if post_lunch_ok:
                biorhythm_cost -= 20.0
            elif energy_cost < 0 and not (rainy_morning_only and env == "OUTDOOR"):
                biorhythm_cost += 42.0

        if exertion == "HIGH" and (
            to_min("12:45") <= start < to_min("15:00")
            or (prev_role == "LUNCH" and start < to_min("15:15"))
        ):
            dip_pen = 29.0 if (rainy_morning_only and env == "OUTDOOR") else 58.0
            biorhythm_cost += dip_pen
        elif (
            is_relaxing
            and archetype != "DINING"
            and not is_bar
            and dip_overlap >= 25
            and to_min("12:30") <= start <= to_min("14:45")
        ):
            biorhythm_cost -= 24.0
            if prev_role == "LUNCH":
                biorhythm_cost -= 8.0

        # Rule 5 (Social Battery Balance): previous night crowded -> prioritize peaceful/nature next morning
        if prefer_peaceful_nature_morning and start < to_min("12:00") and venue_purpose != "food":
            if vibe_tag in ("peaceful", "nature"):
                biorhythm_cost -= 28.0
            elif vibe_tag in ("crowded", "loud_club"):
                biorhythm_cost += 40.0

        # Late-afternoon second wind (15:00–17:45): gentle scenic/cultural rebound
        if exertion == "MODERATE" and to_min("15:00") <= start <= to_min("17:45"):
            biorhythm_cost -= 8.0

        stamina = max(sm.STAMINA_MIN, min(sm.STAMINA_MAX, stamina + energy_cost))
        prev_heavy_drain = heavy_drain

        # ---- 6. USER PROFILE, SOLO NIGHT SAFETY & DEMOGRAPHIC FIT ----
        if (travel_group == "SOLO" or prof.get("avoid_night_riding", False)) and not is_bar:
            if night_safe == 1 and (start >= to_min("17:15") or end > to_min("17:45")):
                # Very low night safety (dark mountain pass): must finish and depart before sunset (17:45)
                profile_cost += 165.0
            elif night_safe == 2 and (start >= to_min("17:45") or end > to_min("18:00")):
                # Low night safety (dim suburb/remote corridor): avoid post-sunset for solo travelers
                profile_cost += 105.0

        if light_or_family and not is_bar and end > to_min("20:45"):
            profile_cost += (end - to_min("20:45")) * 0.6

        if pos == 0 and combined_interests:
            if ai_planner._place_tokens(place) & combined_interests:
                profile_cost -= 3.0

        cursor = end
        prev_prev_pt = prev_pt
        prev_pt = c_pt
        prev_idx = c_idx
        prev_place = place
        prev_exertion = exertion
        prev_archetype = archetype
        prev_role = role
        if zone_id:
            prev_zone_id = zone_id

    # Return leg toward end anchor (hotel/stay)
    distance_cost += max(5, min(90, int(dur_mat[prev_idx][end_idx]))) * 0.65 * dist_weight

    total = time_cost + distance_cost + weather_cost + profile_cost + variation_cost + biorhythm_cost
    return {
        "total": round(total, 2),
        "time": round(time_cost, 2),
        "distance": round(distance_cost, 2),
        "weather": round(weather_cost, 2),
        "profile": round(profile_cost, 2),
        "variation": round(variation_cost, 2),
        "biorhythm": round(biorhythm_cost, 2),
    }


def _optimize_sequence_holistically(
    *,
    prefix: list[dict[str, Any]],
    core_places: list[dict[str, Any]],
    suffix: list[dict[str, Any]],
    start_pt: tuple[float, float],
    end_pt: tuple[float, float],
    day_start_m: int,
    day_end_m: int,
    roles_map: dict[str, str],
    weather_windows: dict[str, float | int],
    transport_mode: str = "LOCAL_ONLY",
    profile_ctx: dict[str, Any] | None = None,
    prefer_peaceful_nature_morning: bool = False,
) -> list[dict[str, Any]]:
    """Find the globally optimal ordering of `core_places` between fixed `prefix` & `suffix`
    evaluating Time, Distance, Weather, and User Profile simultaneously.
    Exact search for <= 6 core stops (<= 720 perms, < 2ms); greedy + 2-opt/swap/relocate for >= 7.
    """
    if len(core_places) <= 1:
        return [*prefix, *core_places, *suffix]

    all_items = [*prefix, *core_places, *suffix]
    pts = [start_pt, *[(float(x["lat"]), float(x["lng"])) for x in all_items], end_pt]
    _, dur_mat = ext.fetch_osrm_duration_matrix(pts, transport_mode)
    idx_by_pid: dict[str, int] = {}
    for pos, p in enumerate(all_items):
        idx_by_pid[str(p.get("place_id") or f"idx-{pos}")] = pos + 1
    end_idx = len(pts) - 1

    def _cost(core_seq: list[dict[str, Any]]) -> float:
        return evaluate_adjacent_sequence(
            sequence=[*prefix, *core_seq, *suffix],
            start_pt=start_pt,
            end_pt=end_pt,
            dur_mat=dur_mat,
            idx_by_pid=idx_by_pid,
            end_idx=end_idx,
            day_start_m=day_start_m,
            day_end_m=day_end_m,
            roles_map=roles_map,
            weather_windows=weather_windows,
            profile_ctx=profile_ctx,
            transport_mode=transport_mode,
            prefer_peaceful_nature_morning=prefer_peaceful_nature_morning,
        )["total"]

    if len(core_places) <= 6:
        best_core = min(itertools.permutations(core_places), key=lambda perm: _cost(list(perm)))
        return [*prefix, *list(best_core), *suffix]

    # For larger days (>= 7 core stops): seed by role rank + local swap/relocate/2-opt refinement
    best_seq = sorted(core_places, key=lambda p: _SLOT_ROLE_RANK.get(roles_map.get(str(p.get("place_id") or ""), "MORNING_SIGHT"), 5))
    best_score = _cost(best_seq)

    improved = True
    passes = 0
    while improved and passes < 8:
        improved = False
        passes += 1
        n = len(best_seq)
        # Try pairwise swaps
        for i in range(n - 1):
            for j in range(i + 1, n):
                cand = list(best_seq)
                cand[i], cand[j] = cand[j], cand[i]
                sc = _cost(cand)
                if sc + 0.1 < best_score:
                    best_seq = cand
                    best_score = sc
                    improved = True
        # Try single-element relocations
        for i in range(n):
            for j in range(n):
                if i == j:
                    continue
                cand = list(best_seq)
                item = cand.pop(i)
                cand.insert(j, item)
                sc = _cost(cand)
                if sc + 0.1 < best_score:
                    best_seq = cand
                    best_score = sc
                    improved = True

    return [*prefix, *best_seq, *suffix]


def _order_day_places_contextually(
    *,
    places: list[dict[str, Any]],
    day_frame: dict[str, Any],
    stay_coords: tuple[float, float],
    pinned_ids: set[str],
    explicit_roles: dict[str, str] | None = None,
    profile_ctx: dict[str, Any] | None = None,
    transport_mode: str = "LOCAL_ONLY",
) -> tuple[list[dict[str, Any]], dict[str, str]]:
    """Holistically order all stops on a day (pinned + unpinned) evaluating:
    1. Time (opening hours, realistic durations, meals, sunset, night markets, late-night bars)
    2. Distance (OSRM pairwise transit minutes & anti-zig-zag backtracking minimization)
    3. Weather (diurnal rain windows & midday peak-heat avoidance for outdoor hikes)
    4. User Profile (exertion recovery transitions, travel pace, family/fitness constraints)
    """
    if not places:
        return [], {}

    day_kind = day_frame["day_kind"]
    day_start_m = int(day_frame["day_start_m"])
    day_end_m = int(day_frame["day_end_m"])
    weather_windows = _extract_day_weather_windows(day_frame)
    temp_max_c = float(weather_windows["temp_max_c"])
    midday_temp_c = float(weather_windows["midday_temp_c"])
    rain_prob_pct = int(weather_windows["rain_prob_pct"])
    morning_rain = int(weather_windows["morning_rain_prob_pct"])
    afternoon_rain = int(weather_windows["afternoon_rain_prob_pct"])
    peak_heat_risk = bool(day_frame.get("peak_heat_risk", midday_temp_c >= 29.0))
    allow_sunrise = True if not profile_ctx else bool(profile_ctx.get("allow_sunrise", True))

    raw_roles = dict(explicit_roles or {})
    resolved_roles: dict[str, str] = {}

    needs_lunch = (
        not bool(day_frame.get("corridor_has_lunch", False))
        and (
            day_kind in ("FULL", "SINGLE")
            or (day_kind == "DEPARTURE" and day_end_m >= to_min("12:00"))
            or (day_kind == "ARRIVAL" and day_start_m <= to_min("13:00"))
        )
    )
    needs_dinner = day_end_m >= to_min("19:00")
    has_breakfast_assigned = False
    has_lunch_assigned = False
    has_dinner_assigned = False
    assigned_snack_count = 0

    # Reserve pinned places' roles before unpinned places so duplicate unpinned meals are reliably deduplicated
    prioritized_places = sorted(
        places,
        key=lambda p: (0 if p["place_id"] in pinned_ids else 1),
    )
    kept_places: list[dict[str, Any]] = []

    # First pass: honor unmistakable circadian anchors (Nightlife bars, Night markets, Sunrise, Meals)
    for p in prioritized_places:
        pid = p["place_id"]
        is_pin = pid in pinned_ids
        role = raw_roles.get(pid, "")
        if role not in _SLOT_ROLE_RANK:
            role = ""

        if ai_planner.is_nightlife_bar(p):
            role = "LATE_NIGHT"
        elif ai_planner.is_night_spot(p) and day_end_m >= to_min("18:30"):
            role = "EVENING"
        elif ai_planner.is_sunrise_spot(p) and (allow_sunrise or is_pin) and day_kind in ("FULL", "SINGLE") and day_start_m <= to_min("09:30"):
            role = "SUNRISE"
        elif p["category"] == "FOOD":
            if _is_dessert_or_snack(p):
                if not is_pin and assigned_snack_count >= 1:
                    continue
                if assigned_snack_count == 0:
                    role = "SNACK"
                else:
                    role = "EVENING" if day_end_m >= to_min("20:00") else "SNACK"
                assigned_snack_count += 1
            else:
                if not role or role not in ("BREAKFAST", "LUNCH", "DINNER"):
                    m_roles = ai_planner.infer_meal_roles(p)
                    if m_roles == ["DINNER"] and needs_dinner and not has_dinner_assigned:
                        role = "DINNER"
                    elif m_roles == ["BREAKFAST"] and day_start_m <= to_min("09:30") and not has_breakfast_assigned:
                        role = "BREAKFAST"
                    elif needs_lunch and not has_lunch_assigned and _is_savory_lunch(p):
                        role = "LUNCH"
                    elif needs_dinner and not has_dinner_assigned and _is_evening_dinner(p):
                        role = "DINNER"
                    elif day_start_m <= to_min("09:30") and not has_breakfast_assigned and _is_morning_breakfast(p):
                        role = "BREAKFAST"
                    else:
                        role = _infer_default_slot_role(p, temp_max_c=temp_max_c, rain_prob_pct=rain_prob_pct, day_frame=day_frame)

                if role == "DINNER" and not needs_dinner:
                    role = "LUNCH" if (needs_lunch and day_end_m >= to_min("11:30")) else "BREAKFAST"
                if role == "BREAKFAST" and day_start_m > to_min("10:00"):
                    role = "LUNCH" if (needs_lunch and day_start_m <= to_min("13:00")) else ("DINNER" if needs_dinner else "AFTERNOON_SIGHT")
                if role == "LUNCH" and not needs_lunch and not is_pin:
                    if needs_dinner and not has_dinner_assigned and _is_evening_dinner(p):
                        role = "DINNER"
                    else:
                        continue

                # Hard deduplication of meal slots across ALL main-meal FOOD stops (even those with LLM raw_roles)
                if role == "LUNCH" and has_lunch_assigned:
                    if needs_dinner and not has_dinner_assigned and _is_evening_dinner(p):
                        role = "DINNER"
                    elif day_start_m <= to_min("09:30") and not has_breakfast_assigned and _is_morning_breakfast(p):
                        role = "BREAKFAST"
                    elif not is_pin:
                        continue
                elif role == "DINNER" and has_dinner_assigned:
                    if needs_lunch and not has_lunch_assigned and _is_savory_lunch(p):
                        role = "LUNCH"
                    elif not is_pin:
                        continue
                elif role == "BREAKFAST" and has_breakfast_assigned:
                    if needs_lunch and not has_lunch_assigned and _is_savory_lunch(p):
                        role = "LUNCH"
                    elif needs_dinner and not has_dinner_assigned and _is_evening_dinner(p):
                        role = "DINNER"
                    elif not is_pin:
                        continue

                if role == "BREAKFAST":
                    has_breakfast_assigned = True
                elif role == "LUNCH":
                    has_lunch_assigned = True
                elif role == "DINNER":
                    has_dinner_assigned = True
        elif not role:
            role = _infer_default_slot_role(
                p,
                temp_max_c=temp_max_c,
                rain_prob_pct=rain_prob_pct,
                day_frame=day_frame,
            )

        # Weather-guided initial hints: adapt indoor/outdoor role to diurnal rain & peak heat
        env = str(p.get("environment") or "MIXED").upper()
        spans_morning_and_afternoon = day_kind in ("FULL", "SINGLE") or (
            day_start_m <= to_min("10:30") and day_end_m >= to_min("16:30")
        )
        if morning_rain >= 55 and afternoon_rain < 45 and spans_morning_and_afternoon:
            if role == "MORNING_SIGHT" and env == "OUTDOOR":
                role = "AFTERNOON_SIGHT"
            elif role == "AFTERNOON_SIGHT" and env == "INDOOR":
                role = "MORNING_SIGHT"
        elif afternoon_rain >= 55 and morning_rain < 45 and spans_morning_and_afternoon:
            if role == "AFTERNOON_SIGHT" and env == "OUTDOOR" and not ai_planner.is_sunset_spot(p):
                role = "MORNING_SIGHT"
            elif role == "MORNING_SIGHT" and env == "INDOOR":
                role = "AFTERNOON_SIGHT"

        if peak_heat_risk and day_kind in ("FULL", "SINGLE"):
            if role in ("MORNING_SIGHT", "AFTERNOON_SIGHT", "CAFE") and env == "INDOOR":
                if not any(r == "MIDDAY_INDOOR" for r in resolved_roles.values()):
                    role = "MIDDAY_INDOOR"
            elif role == "MIDDAY_INDOOR" and ai_planner.is_heat_sensitive_outdoor(p):
                role = "MORNING_SIGHT" if day_start_m <= to_min("10:30") else "AFTERNOON_SIGHT"

        resolved_roles[pid] = role
        kept_places.append(p)

    places = kept_places

    # Partition hard start/end anchors from the flexible daytime/evening core so holistic optimization
    # optimizes across ALL adjacent daytime stops (including Lunch, Sights, Cafes, Sunset & Dinner!)
    sunrise_b = [p for p in places if resolved_roles[p["place_id"]] == "SUNRISE"]
    breakfast_b = [p for p in places if resolved_roles[p["place_id"]] == "BREAKFAST"]
    evening_b = [p for p in places if resolved_roles[p["place_id"]] == "EVENING"]
    late_night_raw = sorted(
        [p for p in places if resolved_roles[p["place_id"]] == "LATE_NIGHT"],
        key=lambda p: (0 if p["place_id"] in pinned_ids else 1),
    )
    late_night_b = late_night_raw[:1] if _day_allows_nightlife_bar(day_frame) else []

    fixed_pids = {p["place_id"] for p in [*sunrise_b, *breakfast_b, *evening_b, *late_night_raw]}
    core_places = [p for p in places if p["place_id"] not in fixed_pids]

    prefix = [*sunrise_b, *breakfast_b]
    suffix = [*evening_b, *late_night_b]

    ordered_all = _optimize_sequence_holistically(
        prefix=prefix,
        core_places=core_places,
        suffix=suffix,
        start_pt=stay_coords,
        end_pt=stay_coords,
        day_start_m=day_start_m,
        day_end_m=day_end_m,
        roles_map=resolved_roles,
        weather_windows=weather_windows,
        transport_mode=transport_mode,
        profile_ctx=profile_ctx,
        prefer_peaceful_nature_morning=bool(day_frame.get("prefer_peaceful_nature_morning", False)),
    )

    # Re-synchronize flexible sightseeing roles with their holistically chosen chronological position
    # so `_build_slot_schedule` preserves the holistic sequence without imposing stale pre-opt floors!
    lunch_pos = next((i for i, p in enumerate(ordered_all) if resolved_roles.get(p["place_id"]) == "LUNCH"), None)
    for pos, p in enumerate(ordered_all):
        pid = p["place_id"]
        role = resolved_roles.get(pid, "")
        if role in ("SUNRISE", "BREAKFAST", "LUNCH", "DINNER", "EVENING", "LATE_NIGHT", "SUNSET", "CAFE", "SNACK"):
            continue
        if lunch_pos is not None:
            if pos < lunch_pos:
                resolved_roles[pid] = "MORNING_SIGHT"
            elif peak_heat_risk and p.get("environment") == "INDOOR" and pos == lunch_pos + 1:
                resolved_roles[pid] = "MIDDAY_INDOOR"
            else:
                resolved_roles[pid] = "AFTERNOON_SIGHT"

    return ordered_all, resolved_roles


def _ensure_all_pinned_places_scheduled(
    *,
    days_out: list[dict[str, Any]],
    day_frames: list[dict[str, Any]],
    must_queue: list[dict[str, Any]],
    explicit_days: dict[str, int],
    cand_by_id: dict[str, dict[str, Any]],
    pinned_ids: set[str],
    stay_coords: tuple[float, float],
    center_coords: tuple[float, float],
    transport_mode: str,
    profile_ctx: dict[str, Any] | None = None,
) -> list[dict[str, Any]]:
    """Final hard guarantee pass: verify 100% of user-selected desired locations appear in `days_out`,
    rescuing any dropped pins onto a compatible day (evicting lower-priority unpinned filler if needed).
    """
    if not must_queue:
        return days_out

    min_buf = int((profile_ctx or {}).get("min_rest_buffer_min") or 0)
    dur_scale = float((profile_ctx or {}).get("duration_scale") or 1.0)
    allow_sunrise = bool((profile_ctx or {}).get("allow_sunrise", True))

    def _scheduled_ids_on_day(day: dict[str, Any]) -> set[str]:
        return {
            str(it.get("place_id"))
            for it in day["items"]
            if it.get("place_id") and it.get("item_type") not in ("STAY", "TRANSPORT", "NOTE")
        }

    def _all_scheduled_ids() -> set[str]:
        out: set[str] = set()
        for d in days_out:
            out.update(_scheduled_ids_on_day(d))
        return out

    def _day_places_and_notes(day: dict[str, Any]) -> tuple[list[dict[str, Any]], dict[str, str]]:
        places: list[dict[str, Any]] = []
        notes: dict[str, str] = {}
        seen: set[str] = set()
        for it in day["items"]:
            if it.get("item_type") in ("STAY", "TRANSPORT", "NOTE"):
                continue
            pid = str(it.get("place_id") or "")
            if pid and pid in cand_by_id and pid not in seen:
                places.append(cand_by_id[pid])
                seen.add(pid)
                if it.get("notes"):
                    notes[pid] = str(it["notes"])
        return places, notes

    # First ensure explicitly day-locked pins are on their exact requested day (not on another day)
    for pid, req_day in explicit_days.items():
        if pid not in cand_by_id:
            continue
        for idx, d in enumerate(days_out):
            if d["day_number"] != req_day and pid in _scheduled_ids_on_day(d):
                d_places, d_notes = _day_places_and_notes(d)
                d_places = [p for p in d_places if p["place_id"] != pid]
                df = day_frames[idx]
                ordered, roles = _order_day_places_contextually(
                    places=d_places,
                    day_frame=df,
                    stay_coords=stay_coords,
                    pinned_ids=pinned_ids,
                    profile_ctx=profile_ctx,
                    transport_mode=transport_mode,
                )
                d["items"] = _build_slot_schedule(
                    ordered_places=ordered,
                    anchor_lat=stay_coords[0],
                    anchor_lng=stay_coords[1],
                    day_start_m=df["day_start_m"],
                    day_end_m=df["day_end_m"],
                    transport_mode=transport_mode,
                    pinned_milestones=df["milestones"],
                    slot_roles=roles,
                    pinned_ids=pinned_ids,
                    place_notes=d_notes,
                    min_rest_buffer_min=min_buf,
                    duration_scale=dur_scale,
                    peak_heat_risk=bool(df.get("peak_heat_risk", False)),
                    allow_sunrise=allow_sunrise,
                )

    for pin_place in must_queue:
        pid = pin_place["place_id"]
        pin_is_bar = ai_planner.is_nightlife_bar(pin_place)
        if pid in explicit_days:
            target_day_num = explicit_days[pid]
            if pid in _scheduled_ids_on_day(days_out[target_day_num - 1]):
                continue
            if pin_is_bar:
                # Respect hard max 1 nightlife bar per night even on explicit day locks
                if any(
                    ai_planner.is_nightlife_bar(cand_by_id[x])
                    for x in _scheduled_ids_on_day(days_out[target_day_num - 1])
                    if x in cand_by_id
                ):
                    continue
            candidate_indices = [target_day_num - 1]
        else:
            if pid in _all_scheduled_ids():
                continue
            p_zone = _place_zone_key(pin_place, center_coords[0], center_coords[1])

            def _rescue_day_key(i: int) -> tuple[int, int, int, int, int]:
                day_pins = [
                    cand_by_id[x]
                    for x in _scheduled_ids_on_day(days_out[i])
                    if x in pinned_ids and x in cand_by_id
                ]
                coloc = bool(day_pins and any(_places_distance_km(pin_place, dp) <= TIGHT_MICRO_CLUSTER_KM for dp in day_pins))
                eff_pin_load = max(0, len(day_pins) - 1) if (coloc and len(day_pins) < 3) else len(day_pins)
                z_pen = 0 if day_frames[i]["zone_key"] == p_zone else (1 if not _zones_conflict(day_frames[i]["zone_key"], p_zone) else 2)
                return (
                    0 if _place_fits_day_window(pin_place, day_frames[i]) else 1,
                    _day_visit_time_penalty(pin_place, day_frames[i]),
                    eff_pin_load,
                    z_pen,
                    len(_scheduled_ids_on_day(days_out[i])),
                )

            if pin_is_bar:
                eligible_indices = [
                    i for i in range(len(day_frames))
                    if _day_allows_nightlife_bar(day_frames[i])
                    and not any(
                        ai_planner.is_nightlife_bar(cand_by_id[x])
                        for x in _scheduled_ids_on_day(days_out[i])
                        if x in cand_by_id
                    )
                ]
                candidate_indices = sorted(eligible_indices, key=_rescue_day_key)
            else:
                candidate_indices = sorted(range(len(day_frames)), key=_rescue_day_key)

        rescued = False
        for d_idx in candidate_indices:
            df = day_frames[d_idx]
            day = days_out[d_idx]
            existing_places, existing_notes = _day_places_and_notes(day)
            existing_pins_on_day = {p["place_id"] for p in existing_places if p["place_id"] in pinned_ids}
            working_places = [p for p in existing_places if p["place_id"] != pid] + [pin_place]
            existing_notes.setdefault(pid, "Địa điểm mong muốn bạn đã chọn.")

            # Try fitting directly; if full, iteratively evict lowest-priority unpinned filler (never another pin!)
            evictable = [p for p in working_places if p["place_id"] not in pinned_ids]
            # Prefer evicting extra cafes/sights before main meals
            evictable.sort(key=lambda p: (1 if p["category"] == "FOOD" else 0, float(p.get("rating") or 4.5)))

            while True:
                ordered, roles = _order_day_places_contextually(
                    places=working_places,
                    day_frame=df,
                    stay_coords=stay_coords,
                    pinned_ids=pinned_ids,
                    profile_ctx=profile_ctx,
                    transport_mode=transport_mode,
                )
                try:
                    trial_items = _build_slot_schedule(
                        ordered_places=ordered,
                        anchor_lat=stay_coords[0],
                        anchor_lng=stay_coords[1],
                        day_start_m=df["day_start_m"],
                        day_end_m=df["day_end_m"],
                        transport_mode=transport_mode,
                        pinned_milestones=df["milestones"],
                        slot_roles=roles,
                        pinned_ids=pinned_ids,
                        place_notes=existing_notes,
                        min_rest_buffer_min=min_buf,
                        duration_scale=dur_scale,
                        peak_heat_risk=bool(df.get("peak_heat_risk", False)),
                        allow_sunrise=allow_sunrise,
                        force_pinned=True,
                    )
                except ScheduleConflict:
                    trial_items = []

                trial_ids = {
                    str(it.get("place_id"))
                    for it in trial_items
                    if it.get("place_id") and it.get("item_type") not in ("STAY", "TRANSPORT", "NOTE")
                }
                if pid in trial_ids and existing_pins_on_day.issubset(trial_ids):
                    day["items"] = trial_items
                    rescued = True
                    break

                if not evictable:
                    break
                drop_place = evictable.pop(0)
                working_places = [p for p in working_places if p["place_id"] != drop_place["place_id"]]

            if rescued:
                break

        if not rescued and pid in explicit_days:
            req_d = explicit_days[pid]
            raise ScheduleConflict(
                f"Ngày {req_d} không đủ khung giờ mở cửa phù hợp cho «{pin_place['name']}». Hãy chọn ngày khác hoặc để AI tự xếp ngày."
            )

    return days_out


def _materialize_ai_trip_days(
    *,
    ai_plan: dict[str, Any],
    day_frames: list[dict[str, Any]],
    cand_by_id: dict[str, dict[str, Any]],
    all_candidates: list[dict[str, Any]],
    pinned_ids: set[str],
    must_queue: list[dict[str, Any]],
    explicit_days: dict[str, int],
    destination_name: str,
    stay_coords: tuple[float, float],
    center_coords: tuple[float, float],
    transport_mode: str,
    travel_group: str,
    pace: str,
    interests: set[str],
    remaining_act_budget: int | None,
    departure_m: int,
    rng: random.Random,
    profile_ctx: dict[str, Any] | None = None,
) -> list[dict[str, Any]] | None:
    """Validate, ground, context-order, schedule (OSRM + opening hours + heat/profile), and auto-repair an AI plan."""
    ai_days_by_num: dict[int, dict[str, Any]] = {}
    for entry in ai_plan.get("days") or []:
        if isinstance(entry, dict) and isinstance(entry.get("day_number"), int):
            ai_days_by_num[entry["day_number"]] = entry

    used_ids: set[str] = set()
    staged_days: list[dict[str, Any]] = []

    for df in day_frames:
        ai_day = ai_days_by_num.get(df["day_number"]) or {}
        raw_stops = ai_day.get("stops") or []
        picks: list[dict[str, Any]] = []
        slot_roles: dict[str, str] = {}
        place_notes: dict[str, str] = {}
        suggested_durations: dict[str, int] = {}

        for st in raw_stops:
            if not isinstance(st, dict):
                continue
            pid = str(st.get("place_id") or "").strip()
            if not pid or pid in used_ids or pid not in cand_by_id:
                continue
            # If user explicitly locked this pin to a different day, skip it here so it gets placed on its locked day
            if pid in explicit_days and explicit_days[pid] != df["day_number"]:
                continue
            place = cand_by_id[pid]
            used_ids.add(pid)
            picks.append(place)
            role = str(st.get("slot_role") or "").upper()
            if role in _SLOT_ROLE_RANK:
                slot_roles[pid] = role
            reason = str(st.get("reason_vi") or "").strip()
            if reason:
                place_notes[pid] = reason
            try:
                s_dur = int(st.get("suggested_duration_min") or 0)
                if 20 <= s_dur <= 210:
                    suggested_durations[pid] = s_dur
            except Exception:
                pass

        staged_days.append({
            "frame": df,
            "ai_day": ai_day,
            "picks": picks,
            "slot_roles": slot_roles,
            "place_notes": place_notes,
            "suggested_durations": suggested_durations,
        })

    # Inject any user-pinned locations missed by the LLM into their explicit or best window-compatible day
    for place in must_queue:
        pid = place["place_id"]
        if pid in used_ids or pid not in cand_by_id:
            continue
        if pid in explicit_days:
            best_stage = staged_days[explicit_days[pid] - 1]
        else:
            p_zone = _place_zone_key(place, center_coords[0], center_coords[1])

            def _inject_stage_key(s: dict[str, Any]) -> tuple[int, int, int, int, int, int]:
                s_pins = [p for p in s["picks"] if p["place_id"] in pinned_ids]
                coloc = bool(s_pins and any(_places_distance_km(place, sp) <= TIGHT_MICRO_CLUSTER_KM for sp in s_pins))
                eff_pin_load = max(0, len(s_pins) - 1) if (coloc and len(s_pins) < 3) else len(s_pins)
                z_pen = 0 if s["frame"]["zone_key"] == p_zone else (1 if not _zones_conflict(s["frame"]["zone_key"], p_zone) else 2)
                return (
                    0 if _place_fits_day_window(place, s["frame"]) else 1,
                    _day_visit_time_penalty(place, s["frame"]),
                    eff_pin_load,
                    z_pen,
                    0 if s["frame"]["day_kind"] in ("FULL", "SINGLE") else 1,
                    len(s["picks"]),
                )

            best_stage = min(staged_days, key=_inject_stage_key)
        best_stage["picks"].append(place)
        best_stage["slot_roles"][pid] = _infer_default_slot_role(
            place,
            temp_max_c=float(best_stage["frame"].get("temp_max_c") or 26.0),
            rain_prob_pct=int(best_stage["frame"].get("rain_prob_pct") or 20),
            day_frame=best_stage["frame"],
        )
        best_stage["place_notes"].setdefault(pid, "Địa điểm mong muốn bạn đã chọn.")
        used_ids.add(pid)

    # Guard against AI cramming spread-out un-day-locked desired locations into a single day
    _rebalance_crammed_pins_in_staged_days(
        staged_days=staged_days,
        pinned_ids=pinned_ids,
        explicit_days=explicit_days,
        center_coords=center_coords,
        profile_ctx=profile_ctx,
    )

    # Enforce strict late-night placement & max 1 nightlife bar per night across Stage-1 AI days
    _enforce_max_one_bar_per_night_in_staged_days(
        staged_days=staged_days,
        pinned_ids=pinned_ids,
    )

    # Prevent monotonous Stage-1 AI days (excess unpinned cafes or 3+ identical sightseeing archetypes)
    _enforce_activity_variation_in_staged_days(
        staged_days=staged_days,
        all_candidates=all_candidates,
        used_ids=used_ids,
        pinned_ids=pinned_ids,
        stay_coords=stay_coords,
        center_coords=center_coords,
        profile_ctx=profile_ctx,
    )

    # Automatically swap unpinned afternoon outdoor stops with rain_friendly=True venues when afternoon rain >= 55%
    _pivot_rainy_afternoon_outdoor_stops_in_staged_days(
        staged_days=staged_days,
        all_candidates=all_candidates,
        used_ids=used_ids,
        pinned_ids=pinned_ids,
        center_coords=center_coords,
    )

    min_buf = int((profile_ctx or {}).get("min_rest_buffer_min") or 0)
    dur_scale = float((profile_ctx or {}).get("duration_scale") or 1.0)
    allow_sunrise = bool((profile_ctx or {}).get("allow_sunrise", True))
    max_stops_cap = int((profile_ctx or {}).get("max_stops_full_day") or 6)

    total_valid_stops = 0
    days_out: list[dict[str, Any]] = []
    prev_day_carryover: dict[str, Any] | None = None

    for idx_pos, stage in enumerate(staged_days):
        df = dict(stage["frame"])
        # Apply Cross-Day State Machine Rules 4 (Sleep Debt Guard) & 5 (Social Battery Balance)
        sm.apply_carryover_to_day_frame(df, prev_day_carryover)
        ai_day = stage["ai_day"]
        picks = list(stage["picks"])
        slot_roles = dict(stage["slot_roles"])
        place_notes = dict(stage["place_notes"])
        suggested_durations = dict(stage["suggested_durations"])
        day_allow_sunrise = allow_sunrise and not bool(df.get("block_early_morning", False))

        # Respect late arrival (>= 19:00) WITHOUT ever dropping user-pinned places
        if df["day_kind"] == "ARRIVAL" and df["day_start_m"] >= to_min("19:00"):
            pinned_here = [p for p in picks if p["place_id"] in pinned_ids]
            unpinned_ev = [
                p for p in picks
                if p["place_id"] not in pinned_ids
                and (slot_roles.get(p["place_id"]) in ("DINNER", "EVENING") or _is_evening_dinner(p) or ai_planner.is_night_spot(p))
            ]
            picks = [*pinned_here, *unpinned_ev[:max(0, 2 - len(pinned_here))]]

        ordered_picks, resolved_roles = _order_day_places_contextually(
            places=picks,
            day_frame=df,
            stay_coords=stay_coords,
            pinned_ids=pinned_ids,
            explicit_roles=slot_roles,
            profile_ctx=profile_ctx,
            transport_mode=transport_mode,
        )
        # Re-check rainy afternoon pivot after holistic ordering in case a morning outdoor stop shifted post-lunch
        if int(df.get("afternoon_rain_prob_pct") or 0) >= 55:
            post_order_stage = {
                "frame": df,
                "picks": list(ordered_picks),
                "slot_roles": dict(resolved_roles),
                "place_notes": place_notes,
                "suggested_durations": suggested_durations,
            }
            _pivot_rainy_afternoon_outdoor_stops_in_staged_days(
                staged_days=[post_order_stage],
                all_candidates=all_candidates,
                used_ids=used_ids,
                pinned_ids=pinned_ids,
                center_coords=center_coords,
            )
            ordered_picks = post_order_stage["picks"]
            resolved_roles = post_order_stage["slot_roles"]
        # Run 5-Rule Biological State Machine (Rules 1-4: Stamina Bar, Hunger Guard, Post-Lunch Dip, Sleep Debt)
        ordered_picks, resolved_roles, _ = sm.enforce_day_state_machine(
            ordered_places=ordered_picks,
            slot_roles=resolved_roles,
            day_frame=df,
            all_candidates=all_candidates,
            used_ids=used_ids,
            pinned_ids=pinned_ids,
            stay_coords=stay_coords,
            transport_mode=transport_mode,
            travel_group=travel_group,
            profile_ctx=profile_ctx,
        )

        items = _build_slot_schedule(
            ordered_places=ordered_picks,
            anchor_lat=stay_coords[0],
            anchor_lng=stay_coords[1],
            day_start_m=df["day_start_m"],
            day_end_m=df["day_end_m"],
            transport_mode=transport_mode,
            pinned_milestones=df["milestones"],
            slot_roles=resolved_roles,
            pinned_ids=pinned_ids,
            place_notes=place_notes,
            suggested_durations=suggested_durations,
            min_rest_buffer_min=min_buf,
            duration_scale=dur_scale,
            peak_heat_risk=bool(df.get("peak_heat_risk", False)),
            allow_sunrise=day_allow_sunrise,
        )

        # Auto-repair under-populated days or days with missing afternoon / main-meal coverage
        non_ms = [it for it in items if it["item_type"] not in ("STAY", "TRANSPORT", "NOTE")]
        has_corridor_ms = any(ms.get("item_type") == "TRANSPORT" for ms in (df.get("milestones") or []))
        avail_h = max(0.0, (df["day_end_m"] - df["day_start_m"]) / 60.0)
        if df["day_kind"] in ("FULL", "SINGLE"):
            min_expected = max(4, min(5, max_stops_cap - 1)) if max_stops_cap >= 5 else 4
        elif has_corridor_ms:
            min_expected = 2 if avail_h >= 4.0 else (1 if avail_h >= 1.75 else 0)
        else:
            min_expected = (
                4 if avail_h >= 9.0
                else (3 if avail_h >= 6.0 else (2 if avail_h >= 3.5 else (1 if avail_h >= 1.75 else 0)))
            )

        def _is_main_meal_item(it: dict[str, Any]) -> bool:
            if it["item_type"] != "FOOD":
                return False
            pl = cand_by_id.get(str(it.get("place_id") or ""))
            return ai_planner.is_main_meal_food(pl) if pl else not _is_dessert_or_snack({"name": it["title"], "category": "FOOD"})

        has_lunch_item = any(
            _is_main_meal_item(it) and to_min("10:30") <= to_min(it["start_time"]) < to_min("14:30")
            for it in non_ms
        )
        has_afternoon_item = any(
            to_min(it["start_time"]) < to_min("17:45") and to_min(it["end_time"]) >= to_min("13:45")
            for it in non_ms
        )
        has_dinner_item = any(
            _is_main_meal_item(it) and to_min(it["start_time"]) >= to_min("17:30")
            for it in non_ms
        )

        needs_lunch_cov = (
            df["day_start_m"] <= to_min("12:00")
            and df["day_end_m"] >= to_min("13:45")
            and not (df["day_kind"] == "ARRIVAL" and has_corridor_ms)
        )
        needs_afternoon_cov = (
            df["day_start_m"] <= to_min("14:30")
            and df["day_end_m"] >= to_min("17:30")
            and not (df["day_kind"] == "DEPARTURE" and has_corridor_ms)
            and df["day_kind"] != "DEPARTURE"
        )
        needs_dinner_cov = df["day_end_m"] >= to_min("19:30")

        has_daypart_gap = (
            (needs_lunch_cov and not has_lunch_item)
            or (needs_afternoon_cov and not has_afternoon_item)
            or (needs_dinner_cov and not has_dinner_item)
        )

        if (len(non_ms) < min_expected or has_daypart_gap) and all_candidates:
            af_rain = int(df.get("afternoon_rain_prob_pct") or df.get("rain_prob_pct") or 20) >= 55
            repair_picks = _pick_day_places(
                day_kind=df["day_kind"],
                zone_key=df["zone_key"],
                pool=all_candidates,
                used_ids=used_ids,
                must_queue=[],
                interests=interests,
                stay_coords=stay_coords,
                center_coords=center_coords,
                pace=pace,
                rain_risk=df["day_rain"],
                remaining_activity_budget=remaining_act_budget,
                remaining_days=max(1, len(day_frames) - idx_pos),
                arrival_m=df["day_start_m"],
                departure_m=departure_m,
                rng=rng,
                travel_group=travel_group,
                temp_max_c=float(df.get("temp_max_c") or 26.0),
                profile_ctx=profile_ctx,
                existing_day_pins=ordered_picks,
                existing_roles=resolved_roles,
                afternoon_rain_risk=af_rain,
                block_early_morning=bool(df.get("block_early_morning", False)),
                prefer_peaceful_nature_morning=bool(df.get("prefer_peaceful_nature_morning", False)),
            )
            merged_places = list(ordered_picks)
            seen_local = {p["place_id"] for p in merged_places}
            repair_cap = max(len(merged_places), min_expected, max_stops_cap if df["day_kind"] in ("FULL", "SINGLE") else min_expected + 1)
            for rp in repair_picks:
                if rp["place_id"] not in seen_local and len(merged_places) < repair_cap:
                    merged_places.append(rp)
                    seen_local.add(rp["place_id"])
            if len(merged_places) > len(ordered_picks):
                ordered_merged, merged_roles = _order_day_places_contextually(
                    places=merged_places,
                    day_frame=df,
                    stay_coords=stay_coords,
                    pinned_ids=pinned_ids,
                    explicit_roles=resolved_roles,
                    profile_ctx=profile_ctx,
                    transport_mode=transport_mode,
                )
                if af_rain:
                    repair_stage = {
                        "frame": df,
                        "picks": list(ordered_merged),
                        "slot_roles": dict(merged_roles),
                        "place_notes": place_notes,
                        "suggested_durations": suggested_durations,
                    }
                    _pivot_rainy_afternoon_outdoor_stops_in_staged_days(
                        staged_days=[repair_stage],
                        all_candidates=all_candidates,
                        used_ids=used_ids,
                        pinned_ids=pinned_ids,
                        center_coords=center_coords,
                    )
                    ordered_merged = repair_stage["picks"]
                    merged_roles = repair_stage["slot_roles"]
                ordered_merged, merged_roles, _ = sm.enforce_day_state_machine(
                    ordered_places=ordered_merged,
                    slot_roles=merged_roles,
                    day_frame=df,
                    all_candidates=all_candidates,
                    used_ids=used_ids,
                    pinned_ids=pinned_ids,
                    stay_coords=stay_coords,
                    transport_mode=transport_mode,
                    travel_group=travel_group,
                    profile_ctx=profile_ctx,
                )
                items = _build_slot_schedule(
                    ordered_places=ordered_merged,
                    anchor_lat=stay_coords[0],
                    anchor_lng=stay_coords[1],
                    day_start_m=df["day_start_m"],
                    day_end_m=df["day_end_m"],
                    transport_mode=transport_mode,
                    pinned_milestones=df["milestones"],
                    slot_roles=merged_roles,
                    pinned_ids=pinned_ids,
                    place_notes=place_notes,
                    suggested_durations=suggested_durations,
                    min_rest_buffer_min=min_buf,
                    duration_scale=dur_scale,
                    peak_heat_risk=bool(df.get("peak_heat_risk", False)),
                    allow_sunrise=day_allow_sunrise,
                )
                non_ms = [it for it in items if it["item_type"] not in ("STAY", "TRANSPORT", "NOTE")]

        total_valid_stops += len(non_ms)
        ai_theme = str(ai_day.get("day_theme") or "").strip()
        ai_zone = str(ai_day.get("zone_label") or "").strip()
        days_out.append({
            "day_number": df["day_number"],
            "date": df["date"],
            "title": ai_theme or df["day_title"],
            "zone_label": ai_zone or ZONE_LABELS_VI.get(df["zone_key"], destination_name),
            "notes": "",
            "items": items,
        })
        prev_day_carryover = sm.evaluate_day_carryover(items, cand_by_id)

    if total_valid_stops == 0 and not must_queue:
        return None

    days_out = _ensure_all_pinned_places_scheduled(
        days_out=days_out,
        day_frames=day_frames,
        must_queue=must_queue,
        explicit_days=explicit_days,
        cand_by_id=cand_by_id,
        pinned_ids=pinned_ids,
        stay_coords=stay_coords,
        center_coords=center_coords,
        transport_mode=transport_mode,
        profile_ctx=profile_ctx,
    )
    return days_out


def _project_on_corridor(
    lat: float,
    lng: float,
    o_lat: float,
    o_lng: float,
    d_lat: float,
    d_lng: float,
) -> tuple[float, float]:
    """Return `(progress_t, perp_km)` of `(lat, lng)` along segment `origin -> destination`."""
    dx = d_lat - o_lat
    dy = d_lng - o_lng
    len_sq = dx * dx + dy * dy
    if len_sq < 1e-9:
        return 0.0, tstore.haversine_km(lat, lng, o_lat, o_lng)
    t = ((lat - o_lat) * dx + (lng - o_lng) * dy) / len_sq
    proj_lat = o_lat + max(0.0, min(1.0, t)) * dx
    proj_lng = o_lng + max(0.0, min(1.0, t)) * dy
    perp_km = tstore.haversine_km(lat, lng, proj_lat, proj_lng)
    return t, perp_km


def _is_corridor_dining_place(place: dict[str, Any]) -> bool:
    """True for genuine en-route main-meal restaurants (cơm niêu, phở, nhà hàng, FOOD)
    as distinct from pure highway rest stops, viewpoints, or coffee breaks.
    """
    cat = str(place.get("category") or "").upper()
    if cat == "FOOD" and not _is_dessert_or_snack(place):
        return True
    m_roles = {str(x).upper() for x in (place.get("meal_roles") or []) if x}
    if m_roles & {"BREAKFAST", "LUNCH", "DINNER"}:
        return True
    name_low = (place.get("name") or "").lower()
    if any(k in name_low for k in ("cơm niêu", "com nieu", "cơm tấm", "quán cơm", "phở ", "bún ", "nhà hàng", "cá hồi")):
        if "trạm dừng chân" not in name_low or any(k in name_low for k in ("cơm niêu", "phở ", "nhà hàng")):
            return True
    return False


def _build_corridor_leg_milestones(
    *,
    dest_id: str,
    origin_name: str,
    origin_coords: tuple[float, float],
    dest_name: str,
    dest_coords: tuple[float, float],
    depart_m: int,
    transport_mode: str,
    direction: str,  # "OUTBOUND" | "RETURN"
    prefer_ev_charging: bool = False,
    exclude_place_ids: set[str] | None = None,
) -> tuple[list[dict[str, Any]], int, set[str]]:
    """Build real, geographically ordered en-route rest stops along a road corridor.

    Works for ANY origin -> destination >= 60 km (curated TP.HCM <-> Da Lat corridor stops
    including QL20 rest areas, cafes, food & VinFast EV charging stations; graceful Overpass
    midpoint fallback for other cities).
    Enforces realistic road-trip cadence:
    - Strictly separates pure rest/coffee stops (~25m) from main-meal dining stops (~45m, `FOOD`).
    - At most ONE main-meal dining stop per road leg, scheduled ONLY when a corridor band hits
      a biological meal window (lunch 10:45–13:15 or dinner 17:45–20:00).
    - Minimum geographic spacing between consecutive stops so two stops never bunch in the same town.
    Returns `(milestone_items, arrival_minutes_at_end, used_place_ids)`.
    """
    o_lat, o_lng = origin_coords
    d_lat, d_lng = dest_coords
    direct_km = tstore.haversine_km(o_lat, o_lng, d_lat, d_lng)
    road_km, total_drive_min = tstore.estimate_travel_minutes(o_lat, o_lng, d_lat, d_lng, transport_mode)
    skip_ids = set(exclude_place_ids or set())

    # Gather curated EN_ROUTE / EN_ROUTE_REST / EV charging stops along this corridor
    curated_all = tstore.load_curated_places(dest_id, include_en_route=True)
    corridor_pool: list[tuple[float, float, dict[str, Any]]] = []
    for p in curated_all:
        if p["place_id"] in skip_ids:
            continue
        is_en_route = str(p.get("area") or "").upper() == "EN_ROUTE" or p.get("legacy_category") == "EN_ROUTE_REST" or p.get("category") == "EN_ROUTE_REST"
        if not is_en_route:
            continue
        t_val, perp_km = _project_on_corridor(float(p["lat"]), float(p["lng"]), o_lat, o_lng, d_lat, d_lng)
        if 0.14 <= t_val <= 0.88 and perp_km <= 22.0:
            corridor_pool.append((t_val, perp_km, p))

    # Choose target progression bands along the corridor (3 stops on long outbound >= 200km, 2 on shorter/return)
    if direction == "OUTBOUND" and direct_km >= 180.0:
        targets = [0.27, 0.53, 0.74]
    elif direct_km >= 100.0:
        targets = [0.34, 0.68]
    else:
        targets = [0.50]

    picked_stops: list[tuple[float, dict[str, Any], str]] = []
    picked_ids: set[str] = set()
    corridor_has_main_meal = False
    prev_picked_t: float | None = None
    prev_picked_coords: tuple[float, float] = (o_lat, o_lng)
    sim_clock_m = depart_m + 15

    def _is_ev(p: dict[str, Any]) -> bool:
        tags = {str(x).lower() for x in (p.get("interests") or [])}
        return "ev_charging" in tags or p["place_id"].startswith("UT-EV")

    def _is_fuel(p: dict[str, Any]) -> bool:
        tags = {str(x).lower() for x in (p.get("interests") or [])}
        return "fuel" in tags or p["place_id"].startswith("UT-FUEL")

    def _is_pure_rest(p: dict[str, Any]) -> bool:
        if _is_corridor_dining_place(p) or _is_fuel(p) or _is_ev(p):
            return False
        return (
            p.get("legacy_category") == "EN_ROUTE_REST"
            or p.get("category") == "EN_ROUTE_REST"
            or p["place_id"] in ("EN-DAUGIAY", "EN-DINHQUAN", "EN-MADAGUI", "EN-DEOBL", "CTHAO-LANGA")
            or p.get("category") == "CAFE"
        )

    for idx, target_t in enumerate(targets):
        want_ev_here = prefer_ev_charging and idx == (1 if len(targets) >= 2 else 0)
        # Estimate realistic clock when reaching this corridor band
        delta_t = target_t - (prev_picked_t or 0.0)
        est_clock_m = sim_clock_m + max(25, int(round(total_drive_min * max(0.08, delta_t))))
        in_lunch_window = to_min("10:45") <= est_clock_m <= to_min("13:15")
        in_dinner_window = to_min("17:45") <= est_clock_m <= to_min("20:00")
        want_meal_here = (not want_ev_here) and (not corridor_has_main_meal) and (in_lunch_window or in_dinner_window)

        def _within_spacing(t_val: float, p: dict[str, Any]) -> bool:
            if prev_picked_t is None:
                return True
            if t_val < prev_picked_t + 0.12:
                return False
            return tstore.haversine_km(prev_picked_coords[0], prev_picked_coords[1], float(p["lat"]), float(p["lng"])) >= 32.0

        window = [
            (t_val, perp_km, p)
            for t_val, perp_km, p in corridor_pool
            if p["place_id"] not in picked_ids
            and abs(t_val - target_t) <= 0.14
            and _within_spacing(t_val, p)
        ]
        if not window:
            window = [
                (t_val, perp_km, p)
                for t_val, perp_km, p in corridor_pool
                if p["place_id"] not in picked_ids
                and abs(t_val - target_t) <= 0.22
                and _within_spacing(t_val, p)
            ]
        if not window:
            continue

        # Never pick a second main-meal restaurant on the same road leg, and avoid restaurants outside meal windows
        if not want_meal_here:
            non_dining = [e for e in window if not _is_corridor_dining_place(e[2])]
            if non_dining:
                window = non_dining

        def _score_corridor(entry: tuple[float, float, dict[str, Any]]) -> tuple[int, int, float]:
            t_val, perp_km, p = entry
            if want_ev_here:
                role_fit = 3 if _is_ev(p) else (2 if _is_pure_rest(p) else 0)
            elif want_meal_here:
                role_fit = 3 if _is_corridor_dining_place(p) else (2 if _is_pure_rest(p) else 0)
            else:
                role_fit = 3 if _is_pure_rest(p) else (1 if p["category"] == "CAFE" else 0)
            rating = float(p.get("rating") or 4.3)
            # Favor iconic curated rest stops and closer alignment to target progress
            iconic_bonus = 0.25 if p["place_id"] in ("EN-DAUGIAY", "EN-DINHQUAN", "EN-MADAGUI", "EN-DEOBL", "CTHAO-LANGA") else 0.0
            return (role_fit, 1 if perp_km <= 8.0 else 0, rating + iconic_bonus - abs(t_val - target_t) * 2.5 - perp_km * 0.03)

        window.sort(key=_score_corridor, reverse=True)
        best_t, _, best_p = window[0]
        picked_ids.add(best_p["place_id"])
        is_meal_stop = _is_corridor_dining_place(best_p) and not _is_ev(best_p)
        if _is_ev(best_p):
            role_tag = "EV"
        elif is_meal_stop:
            role_tag = "MEAL_DINNER" if in_dinner_window and not in_lunch_window else "MEAL_LUNCH"
            corridor_has_main_meal = True
        else:
            role_tag = "REST"
        picked_stops.append((best_t, best_p, role_tag))
        _, est_leg_m = tstore.estimate_travel_minutes(
            prev_picked_coords[0], prev_picked_coords[1], float(best_p["lat"]), float(best_p["lng"]), transport_mode
        )
        sim_clock_m = round_up_5(sim_clock_m + max(20, est_leg_m)) + (45 if is_meal_stop else (35 if role_tag == "EV" else 25))
        prev_picked_t = best_t
        prev_picked_coords = (float(best_p["lat"]), float(best_p["lng"]))

    if not picked_stops and direct_km >= 80.0:
        live_route = ext.fetch_osrm_route_v3([origin_coords, dest_coords], transport_mode=transport_mode)
        route_coords = live_route["coordinates"]
        if live_route["source"] == "OSRM_LIVE" and len(route_coords) > 2:
            for fraction in targets:
                lat, lng = route_coords[round((len(route_coords) - 1) * fraction)]
                live_rests = ext.fetch_overpass_pois(
                    lat, lng, kind="REST_STOP", destination_id=dest_id, radius_m=3000, limit=3,
                )
                stop = next((p for p in live_rests if p["place_id"] not in picked_ids | skip_ids), None)
                if stop:
                    picked_stops.append((fraction, stop, "REST"))
                    picked_ids.add(stop["place_id"])

    picked_stops.sort(key=lambda x: x[0])

    milestones: list[dict[str, Any]] = []
    start_title = (
        f"Xuất phát từ {origin_name} → {dest_name}"
        if direction == "OUTBOUND"
        else f"Khởi hành từ {origin_name} về {dest_name}"
    )
    milestones.append(
        _milestone_item(
            item_type="TRANSPORT",
            title=start_title,
            address=origin_name,
            lat=o_lat,
            lng=o_lng,
            start_m=depart_m,
            duration_min=15,
            notes=(
                f"Chặng đường bộ ~{road_km:.0f} km (~{total_drive_min // 60}g{total_drive_min % 60:02d}p lái xe), "
                f"gồm {len(picked_stops)} điểm dừng chân nghỉ ngơi dọc tuyến."
                if picked_stops
                else f"Chặng di chuyển đường bộ ~{road_km:.0f} km; nên dừng nghỉ mỗi 90–120 phút."
            ),
        )
    )

    cursor = depart_m + 15
    prev_lat, prev_lng = o_lat, o_lng

    for stop_idx, (_, place, role_tag) in enumerate(picked_stops, start=1):
        leg_km, leg_min = tstore.estimate_travel_minutes(
            prev_lat, prev_lng, float(place["lat"]), float(place["lng"]), transport_mode
        )
        cursor = round_up_5(cursor + max(20, leg_min))
        is_meal = role_tag in ("MEAL_LUNCH", "MEAL_DINNER")
        dur_min = (
            45 if is_meal
            else (35 if role_tag == "EV" else (30 if stop_idx == len(picked_stops) and direction == "OUTBOUND" else 25))
        )
        km_from_origin = round(tstore.haversine_km(o_lat, o_lng, float(place["lat"]), float(place["lng"])) * 1.28)
        if role_tag == "EV":
            stop_label = f"Trạm sạc EV dọc tuyến · Chặng {stop_idx} (~{km_from_origin} km từ {origin_name}): sạc pin & nghỉ ngơi ~{dur_min} phút."
        elif role_tag == "MEAL_DINNER":
            stop_label = f"Dừng ăn tối dọc tuyến · Chặng {stop_idx} (~{km_from_origin} km từ {origin_name}): nghỉ ngơi & ăn tối ~{dur_min} phút."
        elif role_tag == "MEAL_LUNCH":
            stop_label = f"Dừng ăn trưa dọc tuyến · Chặng {stop_idx} (~{km_from_origin} km từ {origin_name}): nghỉ ngơi & ăn trưa ~{dur_min} phút."
        else:
            stop_label = f"Điểm dừng chân dọc tuyến · Chặng {stop_idx} (~{km_from_origin} km từ {origin_name}): nghỉ ngơi, uống nước & nạp năng lượng ~{dur_min} phút."
        item_type = (
            "FOOD" if (is_meal or place["category"] == "FOOD")
            else ("CAFE" if place["category"] == "CAFE" else "ACTIVITY")
        )
        item = _place_to_item(
            place,
            start_m=cursor,
            duration_min=dur_min,
            item_type_override=item_type,
            notes=stop_label,
        )
        # Ensure highway stops never get flagged outside opening hours on dawn/evening corridors
        item["opening_hours"] = {"open": "00:00", "close": "23:59"}
        milestones.append(item)
        cursor += dur_min
        prev_lat, prev_lng = float(place["lat"]), float(place["lng"])

    _, final_leg_min = tstore.estimate_travel_minutes(prev_lat, prev_lng, d_lat, d_lng, transport_mode)
    arrive_end_m = round_up_5(cursor + max(15, final_leg_min))
    if arrive_end_m + 15 > to_min("23:59"):
        raise ScheduleConflict("Chặng đường dự kiến qua nửa đêm. Hãy chọn giờ khởi hành sớm hơn hoặc tăng số ngày.")


    if direction == "RETURN":
        milestones.append(
            _milestone_item(
                item_type="TRANSPORT",
                title=f"Về đến {dest_name}",
                address=dest_name,
                lat=d_lat,
                lng=d_lng,
                start_m=min(to_min("23:00"), arrive_end_m),
                duration_min=15,
                notes=f"Hoàn tất hành trình đường bộ từ {origin_name} về {dest_name}.",
            )
        )

    return milestones, arrive_end_m, picked_ids


def generate_realistic_trip(
    *,
    user_id: str,
    destination: dict[str, Any],
    start_date: date,
    end_date: date,
    arrival_time: str = "11:00",
    departure_time: str = "16:00",
    transport_mode: str = "LOCAL_ONLY",
    travel_group: str = "SOLO",
    party: dict[str, int] | None = None,
    pace: str = "BALANCED",
    interests: list[str] | None = None,
    budget_vnd: int | None = None,
    ai_suggested_budget: bool = False,
    stay_place_id: str | None = None,
    custom_stay: dict[str, Any] | None = None,
    must_include_place_ids: list[str] | None = None,
    must_include_places: list[dict[str, Any]] | None = None,
    origin: dict[str, Any] | None = None,
    must_visit_days: dict[str, int] | None = None,
    stay_hours: dict[str, str | None] | None = None,
    include_road_trip_leg: bool = False,
    origin_departure_time: str = "06:00",
    prefer_ev_charging: bool = False,
    title: str | None = None,
) -> dict[str, Any]:
    """Generate a complete, constraint-validated, context-aware & profile-personalized multi-day trip."""
    days_count = (end_date - start_date).days + 1
    nights = max(0, days_count - 1)
    dest_id = destination["destination_id"]
    center_lat = float(destination.get("center_lat") or destination["lat"])
    center_lng = float(destination.get("center_lng") or destination["lng"])

    profile = tstore.get_traveler_profile(user_id)
    try:
        rider_profile = legacy_store.get_rider_profile(user_id)
    except Exception:
        rider_profile = None

    interest_set = set(interests or profile.get("travel_styles") or ["nature", "food", "coffee"])
    party = normalize_party(travel_group, party)
    profile_ctx = ai_planner.analyze_traveler_profile_context(
        profile=profile,
        rider_profile=rider_profile,
        travel_group=travel_group,
        party=party,
        pace=pace,
        transport_mode=transport_mode,
        trip_interests=interest_set,
    )
    quantities = budget_quantities(travel_group, party, transport_mode)
    estimated_stay: dict[str, Any] | None = None
    if ai_suggested_budget or budget_vnd is None:
        # AI acts strictly as a cost estimator — never overwrite user's chosen stay or must-visit places.
        est = estimate_trip_budget(
            user_id=user_id,
            destination=destination,
            start_date=start_date,
            end_date=end_date,
            transport_mode=transport_mode,
            travel_group=travel_group,
            party=party,
            pace=pace,
            interests=list(interest_set),
            stay_place_id=stay_place_id,
            custom_stay=custom_stay,
            must_include_place_ids=must_include_place_ids,
            must_include_places=must_include_places,
            origin=origin,
            allow_llm_call=False,
        )
        budget_vnd = est["recommended_budget_vnd"]
        estimated_stay = est.get("recommended_stay")

    budget_tier = profile.get("budget_tier", "MODERATE")
    if budget_vnd:
        per_day = budget_vnd / max(1.0, days_count * max(1.0, float(quantities["food_units"])))
        budget_tier = "BUDGET" if per_day < 700_000 else ("MODERATE" if per_day <= 1_400_000 else "COMFORT")

    weather = ext.fetch_destination_weather(
        center_lat, center_lng, destination["name"], start_date=start_date.isoformat(), days=min(7, days_count)
    )
    transport_est = _estimate_transport_cost_for_party(
        transport_mode=transport_mode,
        days_count=days_count,
        origin=origin,
        dest_lat=center_lat,
        dest_lng=center_lng,
        quantities=quantities,
        pace=pace,
    )
    reserved_non_stay = transport_est + int(days_count * 260_000 * quantities["food_units"])
    has_user_stay = bool(stay_place_id or (custom_stay and custom_stay.get("name")))
    if not has_user_stay and estimated_stay is not None:
        # Keep exact 1-to-1 parity with the stay shown in the AI cost preview card
        stay = copy.deepcopy(estimated_stay)
    else:
        stay = select_stay_for_trip(
            user_id=user_id,
            destination=destination,
            stay_place_id=stay_place_id,
            custom_stay=custom_stay,
            budget_vnd=budget_vnd,
            nights=nights,
            rooms=quantities["rooms"],
            budget_tier=budget_tier,
            reserved_non_stay_vnd=reserved_non_stay,
            preferred_stay_style=str(profile.get("preferred_stay_style") or "HOTEL"),
        )
    stay_coords = (float(stay["lat"]), float(stay["lng"])) if stay else (center_lat, center_lng)

    # Gather ALL destination candidate POIs (no artificial 600 cap; Overpass fallback for non-curated cities)
    all_candidates = [
        p for p in tstore.query_places(
            user_id=user_id, destination_id=dest_id, limit=2000
        )
        if p["category"] in ("SIGHTSEEING", "FOOD", "CAFE", "EXPERIENCE")
    ]
    if len(all_candidates) < 6:
        for kind in ("SIGHTSEEING", "FOOD", "CAFE"):
            live_batch = ext.fetch_overpass_pois(
                center_lat, center_lng, kind=kind, destination_id=dest_id, radius_m=7000, limit=12
            )
            existing_ids = {x["place_id"] for x in all_candidates}
            all_candidates.extend([p for p in live_batch if p["place_id"] not in existing_ids])

    requested_pin_ids = set(must_include_place_ids or []) | {
        str(x.get("place_id")) for x in (must_include_places or []) if isinstance(x, dict) and x.get("place_id")
    }
    visited = tstore.visited_place_ids(user_id) - requested_pin_ids
    all_candidates = [p for p in all_candidates if p["place_id"] not in visited]

    # Resolve 100% of user-selected desired locations (catalog, >600, EN_ROUTE, saved, or live OSM snapshots)
    cand_by_id, pinned_ids, must_queue = _resolve_pinned_places(
        user_id=user_id,
        dest_id=dest_id,
        all_candidates=all_candidates,
        must_include_place_ids=must_include_place_ids,
        must_include_places=must_include_places,
    )
    explicit_days = must_visit_days or {}
    if any(pid not in pinned_ids or not 1 <= number <= days_count for pid, number in explicit_days.items()):
        raise ScheduleConflict("Hãy chọn ngày hợp lệ cho từng địa điểm ưu tiên.")

    # Budget left after stay & estimated transport
    stay_total_est = (stay["price_per_night_vnd"] * nights * quantities["rooms"]) if (stay and nights > 0) else 0
    remaining_act_budget = (
        max(150_000 * days_count, int((budget_vnd - stay_total_est - transport_est) / max(1.0, float(quantities["food_units"]))))
        if budget_vnd
        else None
    )

    def _zone_of(p: dict[str, Any]) -> str:
        return _place_zone_key(p, center_lat, center_lng)

    # Determine distinct geographic zones for full days (prioritize outer zones containing user-pinned places!)
    zone_counts: dict[str, int] = {}
    for p in all_candidates:
        z = _zone_of(p)
        zone_counts[z] = zone_counts.get(z, 0) + 1
    available_zones = sorted(zone_counts.keys(), key=lambda z: zone_counts[z], reverse=True) or ["CENTER"]

    # Prefer Center first on Arrival/Departure, scenic outer zones (especially pinned ones) on middle days
    center_zone = "DALAT_CENTER" if "DALAT_CENTER" in available_zones else ("CENTER" if "CENTER" in available_zones else available_zones[0])
    pinned_outer_zones = list(
        dict.fromkeys(_zone_of(p) for p in must_queue if _zone_of(p) != center_zone)
    )
    other_outer_zones = [
        z for z in available_zones if z != center_zone and z not in pinned_outer_zones and zone_counts.get(z, 0) >= 2
    ]
    explore_zones = [*pinned_outer_zones, *other_outer_zones, center_zone]

    arrival_m = to_min(arrival_time)
    departure_m = to_min(departure_time)

    # Handle road-trip en-route rest stops whenever opted-in with a distant origin (>= 60 km)
    has_long_origin = bool(
        include_road_trip_leg
        and transport_mode in ("MOTORBIKE", "CAR")
        and origin
        and origin.get("lat") is not None
        and origin.get("lng") is not None
        and tstore.haversine_km(float(origin["lat"]), float(origin["lng"]), center_lat, center_lng) >= 60.0
    )
    corridor_used_ids: set[str] = set()
    origin_name = str((origin or {}).get("name") or "Điểm xuất phát").strip()
    origin_dep_m = to_min(origin_departure_time or "06:00")

    # Build day skeletons (profile-calibrated windows, milestones, climate/heat & default zone)
    day_frames: list[dict[str, Any]] = []
    for d_idx in range(1, days_count + 1):
        day_date = (start_date + timedelta(days=d_idx - 1)).isoformat()
        day_weather = weather["daily"][d_idx - 1] if d_idx - 1 < len(weather.get("daily") or []) else weather
        rain_prob_pct = int(day_weather.get("rain_prob_pct") or 30)
        temp_max_c = float(day_weather.get("temp_max_c") or weather.get("temp_max_c") or 26.0)
        temp_min_c = float(day_weather.get("temp_min_c") or weather.get("temp_min_c") or 18.0)
        midday_temp_c = float(day_weather.get("midday_temp_c") or temp_max_c)
        morning_rain_prob_pct = int(
            day_weather["morning_rain_prob_pct"]
            if day_weather.get("morning_rain_prob_pct") is not None
            else max(10, int(round(rain_prob_pct * 0.50)))
        )
        midday_rain_prob_pct = int(
            day_weather["midday_rain_prob_pct"]
            if day_weather.get("midday_rain_prob_pct") is not None
            else max(10, int(round(rain_prob_pct * 0.70)))
        )
        afternoon_rain_prob_pct = int(
            day_weather["afternoon_rain_prob_pct"]
            if day_weather.get("afternoon_rain_prob_pct") is not None
            else rain_prob_pct
        )
        evening_rain_prob_pct = int(
            day_weather["evening_rain_prob_pct"]
            if day_weather.get("evening_rain_prob_pct") is not None
            else max(10, int(round(rain_prob_pct * 0.65)))
        )
        day_rain = rain_prob_pct >= 55
        peak_heat_risk = midday_temp_c >= 29.0 or temp_max_c >= 29.0

        if days_count == 1:
            day_kind = "SINGLE"
            zone_key = pinned_outer_zones[0] if (pinned_outer_zones and len(must_queue) == len([p for p in must_queue if _zone_of(p) == pinned_outer_zones[0]])) else center_zone
            milestones: list[dict[str, Any]] = []
            if has_long_origin and origin:
                corridor_ms, arrive_dest_m, c_ids = _build_corridor_leg_milestones(
                    dest_id=dest_id,
                    origin_name=origin_name,
                    origin_coords=(float(origin["lat"]), float(origin["lng"])),
                    dest_name=destination["name"],
                    dest_coords=stay_coords,
                    depart_m=origin_dep_m,
                    transport_mode=transport_mode,
                    direction="OUTBOUND",
                    prefer_ev_charging=prefer_ev_charging,
                )
                milestones.extend(corridor_ms)
                return_start = max(departure_m, arrive_dest_m + 60)
                try:
                    return_ms, _, _ = _build_corridor_leg_milestones(
                        dest_id=dest_id, origin_name=destination["name"], origin_coords=stay_coords,
                        dest_name=origin_name, dest_coords=(float(origin["lat"]), float(origin["lng"])),
                        depart_m=return_start, transport_mode=transport_mode, direction="RETURN",
                        prefer_ev_charging=prefer_ev_charging, exclude_place_ids=c_ids,
                    )
                    milestones.extend(return_ms)
                    day_end_m = max(arrive_dest_m + 45, return_start - 10)
                except ScheduleConflict:
                    # For long 1-day corridors (e.g. TP.HCM -> Da Lat), keep outbound + destination exploration cleanly
                    day_end_m = min(to_min("21:00"), profile_ctx["full_day_end_m"])
                day_start_m = arrive_dest_m
                day_title = f"{origin_name} → {destination['name']} · Dừng chân dọc tuyến & Khám phá"
            else:
                default_single_start = min(to_min("09:30"), profile_ctx["full_day_start_m"])
                day_start_m = min(arrival_m, default_single_start) if arrival_time == "11:00" else arrival_m
                day_end_m = max(departure_m, min(to_min("21:00"), profile_ctx["full_day_end_m"])) if departure_time == "16:00" else departure_m
                day_title = f"Khám phá trọn ngày tại {destination['name']}"
        elif d_idx == 1:
            day_kind = "ARRIVAL"
            zone_key = center_zone
            milestones = []
            if has_long_origin and origin:
                corridor_ms, arrive_dest_m, c_ids = _build_corridor_leg_milestones(
                    dest_id=dest_id,
                    origin_name=origin_name,
                    origin_coords=(float(origin["lat"]), float(origin["lng"])),
                    dest_name=destination["name"],
                    dest_coords=stay_coords,
                    depart_m=origin_dep_m,
                    transport_mode=transport_mode,
                    direction="OUTBOUND",
                    prefer_ev_charging=prefer_ev_charging,
                )
                milestones.extend(corridor_ms)
                corridor_used_ids.update(c_ids)
                effective_arr = max(to_min("11:30"), arrive_dest_m)
            else:
                effective_arr = arrival_m

            check_in = (stay_hours or {}).get("check_in")
            checkin_m = max(to_min(check_in), round_up_5(effective_arr)) if check_in else max(to_min("14:00"), round_to_5(effective_arr))
            if stay and check_in and checkin_m + 30 > to_min("23:59"):
                raise ScheduleConflict("Giờ nhận phòng phải đủ 30 phút trước khi hết ngày.")
            if stay and (check_in or checkin_m <= to_min("21:00")):
                milestones.append(
                    _milestone_item(
                        item_type="STAY",
                        title=f"Nhận phòng · {stay['name']}",
                        address=stay.get("address") or destination["name"],
                        lat=stay_coords[0],
                        lng=stay_coords[1],
                        start_m=checkin_m,
                        duration_min=30,
                        place_id=stay.get("place_id"),
                        image_url=stay.get("image_url") or "",
                        notes="Check-in, cất hành lý và nghỉ ngơi ngắn trước khi dạo phố.",
                        time_locked=bool(check_in),
                    )
                )
            day_start_m = effective_arr
            day_end_m = profile_ctx["full_day_end_m"]
            day_title = (
                f"{origin_name} → {destination['name']} · Dừng chân dọc tuyến & Nhận phòng"
                if has_long_origin
                else f"Đến {destination['name']} · Nhận phòng & Khám phá trung tâm"
            )
        elif d_idx == days_count:
            day_kind = "DEPARTURE"
            zone_key = center_zone
            milestones = []
            checkout_m = min(to_min("11:30"), max(to_min("06:00"), departure_m - 45))
            check_out = (stay_hours or {}).get("check_out")
            if stay and check_out:
                requested_co = to_min(check_out)
                if requested_co + 30 > departure_m:
                    if departure_m >= to_min("06:30"):
                        checkout_m = max(to_min("06:00"), departure_m - 45)
                    else:
                        raise ScheduleConflict("Hãy dành ít nhất 30 phút trả phòng trước giờ rời điểm đến.")
                else:
                    checkout_m = requested_co
            if stay:
                milestones.append(
                    _milestone_item(
                        item_type="STAY",
                        title=f"Trả phòng · {stay['name']}",
                        address=stay.get("address") or destination["name"],
                        lat=stay_coords[0],
                        lng=stay_coords[1],
                        start_m=checkout_m,
                        duration_min=30,
                        place_id=stay.get("place_id"),
                        image_url=stay.get("image_url") or "",
                        notes="Kiểm tra hành lý và hoàn tất thủ tục trả phòng.",
                        time_locked=bool(check_out),
                    )
                )
            if has_long_origin and origin:
                ret_depart_m = max(checkout_m + 45, min(to_min("14:30"), departure_m))
                return_ms, _, _ = _build_corridor_leg_milestones(
                    dest_id=dest_id,
                    origin_name=destination["name"],
                    origin_coords=stay_coords,
                    dest_name=origin_name,
                    dest_coords=(float(origin["lat"]), float(origin["lng"])),
                    depart_m=ret_depart_m,
                    transport_mode=transport_mode,
                    direction="RETURN",
                    prefer_ev_charging=prefer_ev_charging,
                    exclude_place_ids=corridor_used_ids,
                )
                milestones.extend(return_ms)
                day_end_m = max(to_min("11:15"), ret_depart_m - 15)
                day_title = f"{destination['name']} → {origin_name} · Trả phòng & Dừng chân về"
            else:
                day_end_m = max(to_min("11:30"), departure_m - 15)
                day_title = f"Buổi sáng thảnh thơi & Rời {destination['name']}"
            if profile_ctx.get("daily_rhythm") == "LATE_RISER" and day_end_m >= to_min("12:30"):
                day_start_m = to_min("09:30")
            else:
                day_start_m = min(to_min("09:00"), max(to_min("08:00"), profile_ctx["full_day_start_m"]))
        else:
            day_kind = "FULL"
            zone_key = explore_zones[(d_idx - 2) % len(explore_zones)]
            milestones = []
            day_start_m = profile_ctx["full_day_start_m"]
            day_end_m = profile_ctx["full_day_end_m"]
            day_title = f"{ZONE_LABELS_VI.get(zone_key, destination['name'])}"

        corridor_has_lunch = any(
            (ms.get("item_type") == "FOOD" or _is_corridor_dining_place({"name": ms.get("title") or "", "category": ms.get("item_type") or ""}))
            and to_min("10:15") <= to_min(ms["start_time"]) <= to_min("14:30")
            for ms in milestones
        )
        day_frames.append({
            "day_number": d_idx,
            "date": day_date,
            "day_kind": day_kind,
            "zone_key": zone_key,
            "day_start_m": day_start_m,
            "day_end_m": day_end_m,
            "milestones": milestones,
            "corridor_has_lunch": corridor_has_lunch,
            "day_title": day_title,
            "rain_prob_pct": rain_prob_pct,
            "morning_rain_prob_pct": morning_rain_prob_pct,
            "midday_rain_prob_pct": midday_rain_prob_pct,
            "afternoon_rain_prob_pct": afternoon_rain_prob_pct,
            "evening_rain_prob_pct": evening_rain_prob_pct,
            "temp_max_c": temp_max_c,
            "midday_temp_c": midday_temp_c,
            "temp_min_c": temp_min_c,
            "day_rain": day_rain,
            "peak_heat_risk": peak_heat_risk,
        })

    # Assign pinned places AFTER day_frames are built so opening hours, proximity clustering & multi-day distribution are respected
    by_day = _assign_pinned_places_to_days(
        must_queue=must_queue,
        day_frames=day_frames,
        explicit_days=explicit_days,
        center_coords=(center_lat, center_lng),
        profile_ctx=profile_ctx,
    )
    suggested_pin_days = {
        p["place_id"]: dnum
        for dnum, plist in by_day.items()
        for p in plist
        if p["place_id"] not in explicit_days
    }

    # === STAGE 1: Hybrid AI Curation (`gpt-6.2-sol` -> Gemini -> deterministic fallback) ===
    rng = random.SystemRandom()
    ai_engine = "heuristic"
    ai_summary_text: str | None = None
    days_out: list[dict[str, Any]] | None = None

    if all_candidates:
        shortlist = ai_planner.build_planner_shortlist(
            candidates=all_candidates,
            zone_fn=_zone_of,
            stay_coords=stay_coords,
            interests=interest_set,
            travel_group=travel_group,
            must_include_ids=pinned_ids,
            days_count=days_count,
            profile_ctx=profile_ctx,
        )
        max_stops_cap = int(profile_ctx["max_stops_full_day"])
        day_specs = []
        for df in day_frames:
            ms_list = [
                {
                    "title": str(ms.get("title") or ""),
                    "start": str(ms.get("start_time") or ""),
                    "end": str(ms.get("end_time") or ""),
                }
                for ms in (df.get("milestones") or [])
                if ms.get("start_time") and ms.get("end_time")
            ]
            has_corridor = any(ms.get("item_type") == "TRANSPORT" for ms in (df.get("milestones") or []))
            d_kind = df["day_kind"]
            d_start = int(df["day_start_m"])
            d_end = int(df["day_end_m"])
            avail_h = max(0.0, (d_end - d_start) / 60.0)
            req_parts: list[str] = []
            if d_start <= to_min("10:30") and d_end >= to_min("11:30") and not (d_kind == "ARRIVAL" and has_corridor):
                req_parts.append("MORNING")
            if d_start <= to_min("12:00") and d_end >= to_min("13:45") and not (d_kind == "ARRIVAL" and has_corridor):
                req_parts.append("LUNCH")
            if d_start <= to_min("15:00") and d_end >= to_min("17:00") and not (d_kind == "DEPARTURE" and has_corridor) and d_kind != "DEPARTURE":
                req_parts.append("AFTERNOON")
            if d_end >= to_min("19:30"):
                req_parts.append("DINNER")

            if d_kind in ("FULL", "SINGLE"):
                lo_t = max(4, max_stops_cap - 1) if max_stops_cap >= 5 else 4
                target_stops = f"{lo_t}-{max_stops_cap}"
            elif has_corridor:
                target_stops = "2-3" if avail_h >= 4.0 else "1-2"
            elif avail_h >= 9.0:
                target_stops = "4-5"
            elif avail_h >= 6.0:
                target_stops = "3-4"
            elif avail_h >= 3.5:
                target_stops = "2-3"
            elif avail_h >= 1.5:
                target_stops = "1-2"
            else:
                target_stops = "0-1"

            spec_entry: dict[str, Any] = {
                "day_number": df["day_number"],
                "date": df["date"],
                "day_kind": d_kind,
                "suggested_zone": df["zone_key"],
                "window_start": to_clock(d_start),
                "window_end": to_clock(d_end),
                "target_stops": target_stops,
                "required_dayparts": req_parts,
                "rain_prob_pct": df["rain_prob_pct"],
                "morning_rain_prob_pct": df["morning_rain_prob_pct"],
                "midday_rain_prob_pct": df["midday_rain_prob_pct"],
                "afternoon_rain_prob_pct": df["afternoon_rain_prob_pct"],
                "temp_max_c": df["temp_max_c"],
                "midday_temp_c": df["midday_temp_c"],
                "peak_heat_risk": df["peak_heat_risk"],
                "fixed_milestones": ms_list,
            }
            if d_kind in ("FULL", "SINGLE") and bool(profile_ctx.get("allow_sunrise", True)):
                spec_entry["allow_sunrise_before_window"] = True
            if _day_allows_nightlife_bar(df) and bool(profile_ctx.get("allow_late_night", True)):
                spec_entry["allow_late_night_after_window"] = True
            day_specs.append(spec_entry)
        ai_plan, ai_meta = ai_planner.curate_itinerary_with_ai(
            destination_name=destination["name"],
            day_specs=day_specs,
            shortlist=shortlist,
            zone_fn=_zone_of,
            stay=stay,
            stay_coords=stay_coords,
            transport_mode=transport_mode,
            travel_group=travel_group,
            pace=pace,
            interests=list(interest_set),
            budget_vnd=budget_vnd,
            remaining_activity_budget_vnd=remaining_act_budget,
            must_include_ids=pinned_ids,
            traveler_notes=str(profile.get("dietary_notes") or ""),
            explicit_day_pins=explicit_days,
            suggested_pin_days=suggested_pin_days,
            profile_ctx=profile_ctx,
        )
        if ai_plan and isinstance(ai_plan.get("days"), list) and ai_plan["days"]:
            materialized = _materialize_ai_trip_days(
                ai_plan=ai_plan,
                day_frames=day_frames,
                cand_by_id=cand_by_id,
                all_candidates=all_candidates,
                pinned_ids=pinned_ids,
                must_queue=must_queue,
                explicit_days=explicit_days,
                destination_name=destination["name"],
                stay_coords=stay_coords,
                center_coords=(center_lat, center_lng),
                transport_mode=transport_mode,
                travel_group=travel_group,
                pace=pace,
                interests=interest_set,
                remaining_act_budget=remaining_act_budget,
                departure_m=departure_m,
                rng=rng,
                profile_ctx=profile_ctx,
            )
            if materialized is not None:
                all_materialized_ids = {
                    it.get("place_id") for d in materialized for it in d["items"] if it.get("place_id")
                }
                non_bar_pinned_ids = {
                    pid for pid in pinned_ids if pid in cand_by_id and not ai_planner.is_nightlife_bar(cand_by_id[pid])
                }
                bar_pinned_ids = pinned_ids - non_bar_pinned_ids
                max_bar_nights = sum(1 for df in day_frames if _day_allows_nightlife_bar(df))
                scheduled_bar_pins = len(bar_pinned_ids & all_materialized_ids)
                expected_bar_pins = min(len(bar_pinned_ids), max_bar_nights)
                if (
                    (non_bar_pinned_ids - all_materialized_ids)
                    or scheduled_bar_pins < expected_bar_pins
                    or any(
                        not any(it.get("place_id") == pid for it in materialized[number - 1]["items"])
                        for pid, number in explicit_days.items()
                        if pid in non_bar_pinned_ids
                    )
                ):
                    materialized = None
            if materialized is not None:
                days_out = materialized
                ai_engine = f"{ai_meta.get('provider', 'openai')}:{ai_meta.get('model', 'gpt-6.2-sol')}"
                cand_sum = str(ai_plan.get("trip_summary") or "").strip()
                if cand_sum:
                    ai_summary_text = cand_sum

    # === STAGE 2: Deterministic Upgraded Context-Aware Fallback (if AI offline or unusable) ===
    if days_out is None:
        used_ids: set[str] = set()
        days_out = []
        pinned_place_ids = {p["place_id"] for p in must_queue}
        unpinned_candidates = [p for p in all_candidates if p["place_id"] not in pinned_place_ids]
        min_buf = int(profile_ctx["min_rest_buffer_min"])
        dur_scale = float(profile_ctx["duration_scale"])
        allow_sunrise = bool(profile_ctx["allow_sunrise"])

        prev_day_carryover_s2: dict[str, Any] | None = None
        for idx_pos, raw_df in enumerate(day_frames):
            df = dict(raw_df)
            # Apply Cross-Day State Machine Rules 4 (Sleep Debt Guard) & 5 (Social Battery Balance)
            sm.apply_carryover_to_day_frame(df, prev_day_carryover_s2)
            day_allow_sunrise = allow_sunrise and not bool(df.get("block_early_morning", False))
            day_pins = list(by_day[df["day_number"]])

            # If Sleep Debt Guard blocked early_morning on this day and an un-day-locked early_morning pin sits here,
            # shift it to a later non-sleep-debt day if available to preserve both 100% pinned recall and sleep health!
            if df.get("block_early_morning") and idx_pos + 1 < len(day_frames):
                stay_pins: list[dict[str, Any]] = []
                for dp in day_pins:
                    dpid = dp["place_id"]
                    if dpid not in explicit_days and sm.place_has_early_morning_tag(dp):
                        next_dnum = day_frames[idx_pos + 1]["day_number"]
                        by_day[next_dnum].append(dp)
                    else:
                        stay_pins.append(dp)
                day_pins = stay_pins

            filler_picks = _pick_day_places(
                day_kind=df["day_kind"],
                zone_key=df["zone_key"],
                pool=unpinned_candidates,
                used_ids=used_ids,
                must_queue=[],
                interests=interest_set,
                stay_coords=stay_coords,
                center_coords=(center_lat, center_lng),
                pace=pace,
                rain_risk=df["day_rain"],
                afternoon_rain_risk=int(df.get("afternoon_rain_prob_pct") or 0) >= 55,
                block_early_morning=bool(df.get("block_early_morning", False)),
                prefer_peaceful_nature_morning=bool(df.get("prefer_peaceful_nature_morning", False)),
                remaining_activity_budget=remaining_act_budget,
                remaining_days=max(1, days_count - idx_pos),
                arrival_m=df["day_start_m"],
                departure_m=departure_m,
                rng=rng,
                travel_group=travel_group,
                temp_max_c=float(df["temp_max_c"]),
                profile_ctx=profile_ctx,
                existing_day_pins=day_pins,
            )

            combined = [*day_pins, *filler_picks]

            # Respect late arrival (>= 19:00) WITHOUT ever dropping user-pinned places
            if df["day_kind"] == "ARRIVAL" and df["day_start_m"] >= to_min("19:00"):
                pinned_here = [p for p in combined if p["place_id"] in pinned_ids]
                unpinned_ev = [
                    p for p in combined
                    if p["place_id"] not in pinned_ids and (_is_evening_dinner(p) or ai_planner.is_night_spot(p))
                ]
                combined = [*pinned_here, *unpinned_ev[:max(0, 2 - len(pinned_here))]]

            ordered_places, resolved_roles = _order_day_places_contextually(
                places=combined,
                day_frame=df,
                stay_coords=stay_coords,
                pinned_ids=pinned_ids,
                profile_ctx=profile_ctx,
                transport_mode=transport_mode,
            )
            # Run 5-Rule Biological State Machine (Rules 1-4: Stamina Bar, Hunger Guard, Post-Lunch Dip, Sleep Debt)
            ordered_places, resolved_roles, _ = sm.enforce_day_state_machine(
                ordered_places=ordered_places,
                slot_roles=resolved_roles,
                day_frame=df,
                all_candidates=unpinned_candidates,
                used_ids=used_ids,
                pinned_ids=pinned_ids,
                stay_coords=stay_coords,
                transport_mode=transport_mode,
                travel_group=travel_group,
                profile_ctx=profile_ctx,
            )
            pin_notes = {
                p["place_id"]: (p.get("tips") or "Địa điểm mong muốn bạn đã chọn.")
                for p in day_pins
            }

            items = _build_slot_schedule(
                ordered_places=ordered_places,
                anchor_lat=stay_coords[0],
                anchor_lng=stay_coords[1],
                day_start_m=df["day_start_m"],
                day_end_m=df["day_end_m"],
                transport_mode=transport_mode,
                pinned_milestones=df["milestones"],
                slot_roles=resolved_roles,
                pinned_ids=pinned_ids,
                place_notes=pin_notes,
                min_rest_buffer_min=min_buf,
                duration_scale=dur_scale,
                peak_heat_risk=bool(df["peak_heat_risk"]),
                allow_sunrise=day_allow_sunrise,
            )

            days_out.append({
                "day_number": df["day_number"],
                "date": df["date"],
                "title": df["day_title"],
                "zone_label": ZONE_LABELS_VI.get(df["zone_key"], destination["name"]),
                "notes": "",
                "items": items,
            })
            prev_day_carryover_s2 = sm.evaluate_day_carryover(items, cand_by_id)

        # Guarantee 100% inclusion of ALL feasible user-selected desired locations across all days
        days_out = _ensure_all_pinned_places_scheduled(
            days_out=days_out,
            day_frames=day_frames,
            must_queue=must_queue,
            explicit_days=explicit_days,
            cand_by_id=cand_by_id,
            pinned_ids=pinned_ids,
            stay_coords=stay_coords,
            center_coords=(center_lat, center_lng),
            transport_mode=transport_mode,
            profile_ctx=profile_ctx,
        )

        # If any auto-assigned pin was still physically impossible across all days' opening hours, note transparently
        final_scheduled_ids = {
            str(it.get("place_id"))
            for d in days_out
            for it in d["items"]
            if it.get("place_id") and it.get("item_type") not in ("STAY", "TRANSPORT", "NOTE")
        }
        still_missing_bars = [
            p["name"] for p in must_queue
            if p["place_id"] not in final_scheduled_ids and ai_planner.is_nightlife_bar(p)
        ]
        still_missing_other = [
            p["name"] for p in must_queue
            if p["place_id"] not in final_scheduled_ids and not ai_planner.is_nightlife_bar(p)
        ]
        extra_notes: list[str] = []
        if still_missing_bars:
            extra_notes.append(
                f"Mỗi đêm chỉ xếp tối đa 1 quán bar/nightlife để lịch trình thực tế nên chưa ghép thêm: {', '.join(still_missing_bars)}."
            )
        if still_missing_other:
            extra_notes.append(
                f"Một số điểm ưu tiên ({', '.join(still_missing_other)}) nằm ngoài khung giờ mở cửa của khung ngày đi/về."
            )
        if extra_notes and days_out:
            days_out[0]["notes"] = " ".join(filter(None, (days_out[0].get("notes"), *extra_notes)))

    for day, frame in zip(days_out, day_frames):
        meals = (("bữa sáng", "07:00", "09:30"), ("bữa trưa", "10:30", "13:00"), ("bữa tối", "18:00", "20:15"))
        missing_meals = [label for label, start, end in meals
                         if frame["day_start_m"] <= to_min(start) and frame["day_end_m"] >= to_min(end)
                         and not any(it["item_type"] == "FOOD" and start <= it["start_time"] <= end for it in day["items"])]
        if missing_meals:
            day["notes"] = " ".join(filter(None, (day.get("notes"), "Chưa xếp được " + ", ".join(missing_meals) + " trong khung giờ phù hợp.")))

    if stay:
        stay.update({key: value for key, value in (stay_hours or {}).items() if value})
        for day_idx, day in enumerate(days_out):
            is_final = day_idx == len(days_out) - 1
            day["items"] = ensure_return_to_stay_pinned(
                day["items"],
                stay=stay,
                is_final_day=is_final,
                transport_mode=transport_mode,
                destination_name=destination["name"],
            )
    trip_title = (title or "").strip() or f"{destination['name']} {days_count}N{nights}Đ"
    group_label = {"SOLO": "tự túc", "COUPLE": "cặp đôi", "FRIENDS": "nhóm bạn", "FAMILY": "gia đình"}.get(travel_group, "")
    pin_summary = f" giữ đủ {len(must_queue)} điểm mong muốn," if must_queue else ""
    ai_summary = ai_summary_text or (
        f"Lịch trình {days_count} ngày {nights} đêm tại {destination['name']} ({group_label}; {profile_ctx['summary_vi']}): "
        f"đã tối ưu khung giờ tham quan theo thời tiết & đặc thù điểm đến,{pin_summary} gom cụm khu vực và kiểm tra giờ mở cửa thực tế."
    )

    bookings: list[dict[str, Any]] = []
    if stay and nights > 0:
        bookings.append({
            "booking_type": "STAY",
            "provider_name": "Gợi ý lưu trú" if not stay.get("is_custom") else "Đã đặt trước",
            "title": stay["name"],
            "confirmation_code": "",
            "check_in_date": start_date.isoformat(),
            "check_out_date": end_date.isoformat(),
            "cost_vnd": stay["price_per_night_vnd"] * nights * quantities["rooms"],
            "address": stay.get("address") or destination["name"],
            "lat": stay["lat"],
            "lng": stay["lng"],
            "notes": f"{stay['price_per_night_vnd']:,}đ/đêm × {nights} đêm".replace(",", "."),
            "status": "CONFIRMED" if stay.get("is_custom") else "PLANNED",
        })

    checklist = generate_packing_checklist(
        destination_name=destination["name"],
        weather=weather,
        transport_mode=transport_mode,
        travel_group=travel_group,
        stay=stay,
        nights=nights,
    )

    return {
        "trip_meta": {
            "destination_id": dest_id,
            "destination_name": destination["name"],
            "destination_lat": center_lat,
            "destination_lng": center_lng,
            "title": trip_title,
            "cover_image_url": destination.get("hero_image_url") or "",
            "start_date": start_date.isoformat(),
            "end_date": end_date.isoformat(),
            "arrival_time": arrival_time,
            "departure_time": departure_time,
            "transport_mode": transport_mode,
            "travel_group": travel_group,
            "pace": pace,
            "budget_vnd": budget_vnd,
            "interests": list(interest_set),
            "origin": origin,
            "party": party,
            "stay": stay,
            "status": "ACTIVE",
            "ai_summary": ai_summary,
            "ai_engine": ai_engine,
        },
        "days": days_out,
        "bookings": bookings,
        "checklist": checklist,
    }


def _estimate_transport_cost(
    transport_mode: str,
    days_count: int,
    origin: dict[str, Any] | None,
    dest_lat: float,
    dest_lng: float,
) -> int:
    """Single-adult transport cost baseline (kept for backward compatibility)."""
    return _estimate_transport_cost_for_party(
        transport_mode=transport_mode,
        days_count=days_count,
        origin=origin,
        dest_lat=dest_lat,
        dest_lng=dest_lng,
        quantities=budget_quantities("SOLO", None, transport_mode),
        pace="BALANCED",
    )


def _estimate_transport_cost_for_party(
    *,
    transport_mode: str,
    days_count: int,
    origin: dict[str, Any] | None,
    dest_lat: float,
    dest_lng: float,
    quantities: dict[str, Any],
    pace: str = "BALANCED",
) -> int:
    """Estimate realistic round-trip + local intra-city transport cost for the full party."""
    m = (transport_mode or "LOCAL_ONLY").upper()
    pace_factor = {"RELAXED": 0.88, "BALANCED": 1.0, "PACKED": 1.18}.get((pace or "BALANCED").upper(), 1.0)
    local_vehicles = int(quantities.get("local_vehicle_units") or 1)
    ticket_units = float(quantities.get("intercity_ticket_units") or quantities.get("people") or 1)
    vehicle_units = int(quantities.get("transport_units") or 1)

    has_origin = bool(origin and origin.get("lat") is not None and origin.get("lng") is not None)
    straight_km = (
        tstore.haversine_km(float(origin["lat"]), float(origin["lng"]), dest_lat, dest_lng)
        if has_origin
        else 250.0
    )
    one_way_road_km = straight_km * 1.32

    # Local daily transport inside destination (shared per car/bike group, not per person)
    local_day_per_vehicle = int(round(160_000 * pace_factor))

    if m == "LOCAL_ONLY":
        return _round_50k(local_day_per_vehicle * days_count * local_vehicles)

    if m == "MOTORBIKE":
        if has_origin and straight_km >= 35.0:
            round_trip_km = one_way_road_km * 2.0 + days_count * 35.0 * pace_factor
            # Fuel (~650đ/km) + oil/maintenance/parking buffer (~250đ/km) per bike
            per_bike = max(150_000, round_trip_km * 900.0 + days_count * 35_000)
            return _round_50k(per_bike * vehicle_units)
        # Local motorbike rental + fuel
        return _round_50k((155_000 * days_count * pace_factor) * vehicle_units)

    if m == "CAR":
        if has_origin and straight_km >= 35.0:
            round_trip_km = one_way_road_km * 2.0 + days_count * 35.0 * pace_factor
            # Fuel (~2.100đ/km) + expressway tolls (~900đ/km) + local parking (~70k/day) per car
            per_car = round_trip_km * 3_000.0 + days_count * 90_000
            return _round_50k(per_car * vehicle_units)
        # Self-drive car rental / taxi per car
        return _round_50k((650_000 * days_count * pace_factor) * vehicle_units)

    if m == "BUS":
        # Sleeper/limousine round-trip ticket scaled smoothly by road distance
        if one_way_road_km <= 220:
            rt_ticket = 420_000 + one_way_road_km * 850
        elif one_way_road_km <= 500:
            rt_ticket = 520_000 + one_way_road_km * 950
        else:
            rt_ticket = 680_000 + one_way_road_km * 920
        local_cost = local_day_per_vehicle * days_count * local_vehicles
        return _round_50k(rt_ticket * ticket_units + local_cost)

    if m == "TRAIN":
        # Round-trip train ticket + last-mile shuttle (e.g., Thap Cham/Nha Trang -> Da Lat)
        rt_ticket = 560_000 + one_way_road_km * 1_250
        local_cost = local_day_per_vehicle * days_count * local_vehicles
        return _round_50k(rt_ticket * ticket_units + local_cost)

    if m == "FLIGHT":
        # Domestic Vietnam round-trip airfare bands (short/mid/long haul) + airport transfer
        if straight_km <= 420:
            rt_airfare = 1_850_000 + straight_km * 1_650
        elif straight_km <= 850:
            rt_airfare = 2_150_000 + straight_km * 1_550
        else:
            rt_airfare = 2_400_000 + straight_km * 1_450
        airport_transfer = 480_000 * local_vehicles
        local_cost = local_day_per_vehicle * days_count * local_vehicles
        return _round_50k(rt_airfare * ticket_units + airport_transfer + local_cost)

    return _round_50k(local_day_per_vehicle * days_count * local_vehicles)


# ==================== ENRICHMENT, TRANSIT CONNECTORS & QUALITY VALIDATION ====================


def is_return_to_stay_item(item: dict[str, Any] | None) -> bool:
    """Return True if an item is the flexible end-of-day 'Về nơi lưu trú' pin."""
    if not item or item.get("item_type") != "STAY":
        return False
    title = str(item.get("title") or "").strip().lower()
    return title.startswith("về nơi lưu trú") or title.startswith("ve noi luu tru")


def is_checkin_checkout_item(item: dict[str, Any] | None) -> bool:
    """Return True if an item is a fixed Check-in or Check-out accommodation milestone."""
    if not item or item.get("item_type") != "STAY":
        return False
    return not is_return_to_stay_item(item)


def ensure_return_to_stay_pinned(
    items: list[dict[str, Any]],
    *,
    stay: dict[str, Any] | None,
    is_final_day: bool,
    transport_mode: str = "LOCAL_ONLY",
    destination_name: str = "",
) -> list[dict[str, Any]]:
    """Pin 'Về nơi lưu trú' as the final flexible node of every non-checkout day.

    - On the final checkout day (or when no stay is configured), any return-to-stay node is omitted.
    - On all other days with a stay, preserves its existing item_id (if any), removes duplicates,
      and appends it strictly at the very end with a valid non-overlapping time window so DB
      invariants stay clean while UI displays it as flexible end-of-day (un-clickable/un-editable).
    """
    existing_ret = next((it for it in items if is_return_to_stay_item(it)), None)
    regular = [copy.deepcopy(it) for it in items if not is_return_to_stay_item(it)]

    if is_final_day or not stay or stay.get("lat") is None or stay.get("lng") is None:
        for idx, it in enumerate(regular):
            it["sort_order"] = idx
        return regular

    stay_coords = (float(stay["lat"]), float(stay["lng"]))
    active_regular = [it for it in regular if it.get("status") != "SKIPPED"]
    last_active = active_regular[-1] if active_regular else None
    last_geo = next(
        (it for it in reversed(active_regular) if it.get("lat") is not None and it.get("lng") is not None),
        None,
    )

    leg_from_prev: dict[str, Any] | None = None
    transit_min = 10
    if last_geo is not None and (float(last_geo["lat"]), float(last_geo["lng"])) != stay_coords:
        dist_m, dur_m, routed_m = ext.fetch_route_matrix(
            [(float(last_geo["lat"]), float(last_geo["lng"])), stay_coords],
            transport_mode,
        )
        transit_min = int(dur_m[0][1])
        leg_from_prev = {
            "distance_km": dist_m[0][1],
            "duration_minutes": transit_min,
            "source": "OSRM_LIVE" if routed_m[0][1] else "ESTIMATED",
        }
    elif last_geo is not None:
        transit_min = 0

    last_end_m = to_min(last_active["end_time"]) if last_active else to_min("21:00")
    raw_start = last_end_m + transit_min
    if raw_start + 15 <= to_min("23:59"):
        start_m = raw_start
        dur_m_item = 15
    elif last_end_m < to_min("23:59"):
        start_m = last_end_m
        dur_m_item = max(1, min(15, to_min("23:59") - start_m))
    else:
        start_m = to_min("23:58")
        dur_m_item = 1

    ret_item = _milestone_item(
        item_type="STAY",
        title=f"Về nơi lưu trú · {stay['name']}",
        address=stay.get("address") or destination_name or "",
        lat=stay_coords[0],
        lng=stay_coords[1],
        start_m=start_m,
        duration_min=dur_m_item,
        place_id=stay.get("place_id"),
        notes="Linh hoạt cuối ngày — tự động ghim cuối lịch trình",
    )
    if existing_ret and existing_ret.get("item_id"):
        ret_item["item_id"] = existing_ret["item_id"]
    ret_item["status"] = "PLANNED"
    ret_item["time_locked"] = False
    ret_item["leg_from_prev"] = leg_from_prev
    ret_item["is_return_to_stay"] = True
    ret_item["flexible_time"] = True

    out = [*regular, ret_item]
    for idx, it in enumerate(out):
        it["sort_order"] = idx
    return out


def enrich_trip(trip: dict[str, Any], *, include_weather: bool = True) -> dict[str, Any]:
    """Attach compact transit connectors, daily stats, Google Maps URLs, live weather,
    budget breakdown, and quality warnings to a persisted trip.
    """
    enriched = copy.deepcopy(trip)
    stay = enriched.get("stay")
    dest_lat = float(enriched["destination_lat"])
    dest_lng = float(enriched["destination_lng"])
    mode = enriched.get("transport_mode", "LOCAL_ONLY")
    days = enriched.get("days") or []
    nights = max(0, len(days) - 1)

    weather = (
        ext.fetch_destination_weather(
            dest_lat, dest_lng, enriched["destination_name"], start_date=enriched["start_date"], days=min(7, max(1, len(days)))
        )
        if include_weather
        else None
    )
    weather_by_date = {d["date"]: d for d in (weather.get("daily") or [])} if weather else {}

    total_km_all = 0.0
    food_est = 0
    activities_est = 0
    warnings: list[dict[str, Any]] = []

    for day in days:
        items = day.get("items") or []
        active_items = [it for it in items if it.get("status") != "SKIPPED"]
        day_km = 0.0
        day_transit_min = 0
        map_stops: list[dict[str, Any]] = []

        # Anchor start at stay for full days / departure day
        prev_pt: tuple[float, float] | None = (
            (float(stay["lat"]), float(stay["lng"]))
            if stay and stay.get("lat") is not None and day["day_number"] > 1
            else None
        )
        if prev_pt:
            map_stops.append({
                "lat": prev_pt[0],
                "lng": prev_pt[1],
                "name": stay["name"],
                "address": stay.get("address", ""),
            })

        day_zones: set[str] = set()
        prev_end_m: int | None = None
        day_snack_titles: list[str] = []
        day_meal_slot_titles: dict[str, list[str]] = {"BREAKFAST": [], "LUNCH": [], "DINNER": []}
        catalog_lookup = tstore.catalog_by_id(enriched.get("user_id"), include_en_route=True) if any(
            it.get("item_type") == "FOOD" for it in active_items
        ) else {}

        for it in items:
            is_ret = is_return_to_stay_item(it)
            it["is_return_to_stay"] = is_ret
            it["is_fixed_milestone"] = is_checkin_checkout_item(it)
            it["flexible_time"] = is_ret
            it["transit_from_prev"] = None
            if it.get("status") == "SKIPPED":
                continue

            if it["item_type"] in ("FOOD", "CAFE"):
                food_est += int(it.get("estimated_cost_vnd") or 0)
            elif it["item_type"] in ("SIGHTSEEING", "ACTIVITY"):
                activities_est += int(it.get("estimated_cost_vnd") or 0)

            if it["item_type"] == "FOOD" and not is_ret:
                pid_it = str(it.get("place_id") or "")
                ref_place = catalog_lookup.get(pid_it) or {"name": it.get("title") or "", "category": "FOOD"}
                if ai_planner.is_dessert_or_snack(ref_place):
                    day_snack_titles.append(str(it.get("title") or ""))
                else:
                    sm_food = to_min(it["start_time"])
                    mslot_food = "BREAKFAST" if sm_food < to_min("10:00") else ("LUNCH" if sm_food < to_min("14:30") else "DINNER")
                    day_meal_slot_titles[mslot_food].append(str(it.get("title") or ""))

            lat, lng = it.get("lat"), it.get("lng")
            if lat is not None and lng is not None:
                if prev_pt is not None:
                    leg = it.get("leg_from_prev")
                    if leg:
                        km, mins = leg["distance_km"], leg["duration_minutes"]
                    else:
                        km, mins = tstore.estimate_travel_minutes(prev_pt[0], prev_pt[1], float(lat), float(lng), mode)
                    if km >= 0.08:
                        day_km += km
                        day_transit_min += mins
                        it["transit_from_prev"] = {
                            "distance_km": km,
                            "duration_minutes": mins,
                            "source": leg["source"] if leg else "ESTIMATED",
                            "mode": "WALK" if km <= 0.8 and mode in ("LOCAL_ONLY", "FLIGHT", "BUS", "TRAIN") else mode,
                            "google_maps_url": ext.build_maps_single_leg_url(
                                prev_pt[0], prev_pt[1],
                                {"lat": lat, "lng": lng, "name": it["title"], "address": it.get("address", "")},
                                transport_mode=mode,
                            ),
                        }
                prev_pt = (float(lat), float(lng))
                map_stops.append({
                    "lat": float(lat),
                    "lng": float(lng),
                    "name": it["title"],
                    "address": it.get("address", ""),
                })
                if it["item_type"] in ("SIGHTSEEING", "FOOD", "CAFE", "ACTIVITY"):
                    day_zones.add(_place_zone_key({"lat": lat, "lng": lng, "area": ""}, dest_lat, dest_lng))

            # Quality checks: overlap & opening hours (skip strict clock checks on flexible end-of-day return)
            sm = to_min(it["start_time"])
            em = to_min(it["end_time"])
            if not is_ret:
                if prev_end_m is not None and sm < prev_end_m:
                    warnings.append({
                        "code": "TIME_OVERLAP",
                        "severity": "HIGH",
                        "day_number": day["day_number"],
                        "title": f"Ngày {day['day_number']}: Trùng khung giờ tại {it['title']}",
                        "detail": f"Bắt đầu {it['start_time']} trước khi điểm trước kết thúc ({to_clock(prev_end_m)}).",
                        "can_auto_fix": True,
                    })
                prev_end_m = em

            oh = it.get("opening_hours") or {}
            if oh.get("open") and oh.get("close") and it["item_type"] not in ("STAY", "TRANSPORT", "NOTE"):
                if not is_open_for_window({"opening_hours": oh}, sm, em):
                    warnings.append({
                        "code": "OUTSIDE_OPENING_HOURS",
                        "severity": "MEDIUM",
                        "day_number": day["day_number"],
                        "title": f"Ngày {day['day_number']}: {it['title']} ngoài giờ mở cửa",
                        "detail": f"Giờ mở cửa {oh['open']}–{oh['close']}, lịch hiện tại {it['start_time']}–{it['end_time']}.",
                        "can_auto_fix": True,
                    })

        day["total_distance_km"] = round(day_km, 1)
        day["total_transit_minutes"] = day_transit_min
        day["stops_count"] = len(active_items)
        day["visited_count"] = sum(1 for it in active_items if it.get("status") == "VISITED")
        day["google_maps_dir_url"] = ext.build_maps_directions_url(map_stops, transport_mode=mode)
        day["weather"] = weather_by_date.get(day["date"])
        total_km_all += day_km

        if day_transit_min > 140 and day["day_number"] not in (1, len(days)):
            warnings.append({
                "code": "HIGH_TRANSIT_TIME",
                "severity": "MEDIUM",
                "day_number": day["day_number"],
                "title": f"Ngày {day['day_number']}: Di chuyển nhiều (~{day_transit_min} phút)",
                "detail": "Bạn có thể bấm 'Tối ưu tuyến' để rút ngắn quãng đường giữa các điểm.",
                "can_auto_fix": True,
            })

        if len(day_snack_titles) >= 2:
            warnings.append({
                "code": "PINNED_SNACK_HEAVY",
                "severity": "LOW",
                "day_number": day["day_number"],
                "title": f"Ngày {day['day_number']}: Có {len(day_snack_titles)} điểm ăn vặt",
                "detail": (
                    f"Các điểm ăn vặt ({', '.join(day_snack_titles[:3])}) được xếp cùng ngày. "
                    "Bạn có thể đổi bớt hoặc chuyển sang ngày khác nếu thấy no ngang."
                ),
                "can_auto_fix": False,
            })

        for mslot_key, mslot_vi in (("BREAKFAST", "bữa sáng"), ("LUNCH", "bữa trưa"), ("DINNER", "bữa tối")):
            titles_in_slot = day_meal_slot_titles[mslot_key]
            if len(titles_in_slot) >= 2:
                warnings.append({
                    "code": "DUPLICATE_MEAL_SLOT",
                    "severity": "MEDIUM",
                    "day_number": day["day_number"],
                    "title": f"Ngày {day['day_number']}: Có {len(titles_in_slot)} quán ăn chính vào khung {mslot_vi}",
                    "detail": (
                        f"Gồm: {', '.join(titles_in_slot[:3])}. "
                        "Bạn có thể bỏ bớt hoặc dời 1 quán sang ngày khác cho nhẹ bụng hơn."
                    ),
                    "can_auto_fix": False,
                })

    quantities = budget_quantities(enriched["travel_group"], enriched.get("party"), mode)
    food_est = int(round(food_est * quantities["food_units"]))
    activities_est = int(round(activities_est * quantities["activity_units"]))
    # Budget summary combining Bookings + Planned Items + Actual Expenses
    bookings = enriched.get("bookings") or []
    stay_booked = sum(int(b.get("cost_vnd") or 0) for b in bookings if b.get("booking_type") == "STAY" and b.get("status") != "CANCELLED")
    transport_booked = sum(int(b.get("cost_vnd") or 0) for b in bookings if b.get("booking_type") in ("FLIGHT", "BUS", "TRAIN", "CAR_RENTAL") and b.get("status") != "CANCELLED")
    stay_est = stay_booked if stay_booked > 0 else ((int(stay.get("price_per_night_vnd") or 0) * nights * quantities["rooms"]) if stay and nights > 0 else 0)
    transport_est = transport_booked if transport_booked > 0 else _estimate_transport_cost_for_party(
        transport_mode=mode,
        days_count=len(days),
        origin=enriched.get("origin"),
        dest_lat=dest_lat,
        dest_lng=dest_lng,
        quantities=quantities,
        pace=enriched.get("pace") or "BALANCED",
    )
    total_est = stay_est + transport_est + food_est + activities_est

    expenses = enriched.get("expenses") or []
    actual_by_cat: dict[str, int] = {
        "STAY": 0, "TRANSPORT": 0, "FOOD": 0, "ACTIVITIES": 0, "SHOPPING": 0, "OTHER": 0
    }
    for e in expenses:
        c = str(e.get("category") or "OTHER").upper()
        if c not in actual_by_cat:
            c = "OTHER"
        actual_by_cat[c] += int(e.get("amount_vnd") or 0)
    actual_total = sum(actual_by_cat.values())

    budget_cap = enriched.get("budget_vnd")
    status = "OK"
    if budget_cap:
        if total_est > budget_cap:
            status = "OVER_BUDGET"
            warnings.append({
                "code": "OVER_BUDGET",
                "severity": "MEDIUM",
                "day_number": None,
                "title": f"Dự toán vượt ngân sách {total_est - budget_cap:,}đ".replace(",", "."),
                "detail": "Bạn có thể chọn nơi lưu trú tiết kiệm hơn hoặc điều chỉnh một số điểm tốn phí.",
                "can_auto_fix": False,
            })
        elif total_est >= budget_cap * 0.9:
            status = "NEAR_LIMIT"

    enriched["weather"] = weather
    enriched["warnings"] = warnings
    enriched["budget_summary"] = {
        "nights": nights,
        "stay_estimated_vnd": stay_est,
        "transport_estimated_vnd": transport_est,
        "food_estimated_vnd": food_est,
        "activities_estimated_vnd": activities_est,
        "total_estimated_vnd": total_est,
        "budget_vnd": budget_cap,
        "actual_spent_vnd": actual_total,
        "remaining_budget_vnd": (budget_cap - actual_total) if budget_cap else None,
        "estimated_remaining_vnd": (budget_cap - total_est) if budget_cap else None,
        "utilization_pct": round((total_est / budget_cap) * 100) if budget_cap else None,
        "actual_utilization_pct": round((actual_total / budget_cap) * 100) if budget_cap else None,
        "status": status,
        "actual_by_category": actual_by_cat,
        "total_distance_km": round(total_km_all, 1),
    }
    return enriched


# ==================== DIRECT EDIT REFLOW & ROUTE OPTIMIZATION ====================


class ScheduleConflict(ValueError):
    """An edited schedule cannot fit within its time constraints."""


def reflow_day_items(
    items: list[dict[str, Any]],
    *,
    stay: dict[str, Any] | None = None,
    transport_mode: str = "LOCAL_ONLY",
    day_start_m: int | None = None,
    from_index: int = 0,
    keep_start_id: str | None = None,
    preserve_existing_starts: bool = False,
) -> list[dict[str, Any]]:
    """Schedule items in order, preserving the unchanged prefix, locked times, and pinned return-to-stay."""
    raw_copy = copy.deepcopy(items)
    had_return = next((it for it in raw_copy if is_return_to_stay_item(it)), None)
    # Count how many return-to-stay items appeared before from_index so prefix index stays exact
    removed_before = sum(1 for it in raw_copy[:from_index] if is_return_to_stay_item(it))
    out = [it for it in raw_copy if not is_return_to_stay_item(it)]
    eff_from = max(0, min(len(out), from_index - removed_before))
    active_after_edit = [it for it in out[eff_from:] if it.get("status") != "SKIPPED"]

    def point(it):
        if it.get("lat") is not None and it.get("lng") is not None:
            return (float(it["lat"]), float(it["lng"]))
        return None

    prefix = [it for it in out[:eff_from] if it.get("status") != "SKIPPED"]
    last_point = next((p for p in map(point, reversed(prefix)) if p is not None), point(stay or {}))
    points = list(dict.fromkeys(p for p in [last_point, *map(point, active_after_edit)] if p is not None))
    indices = {p: i for i, p in enumerate(points)}
    distances, durations, routed = ext.fetch_route_matrix(points, transport_mode)
    cursor = to_min(prefix[-1]["end_time"]) if prefix else day_start_m

    for idx, item in enumerate(out):
        item["sort_order"] = idx
        if idx < eff_from:
            continue
        if item.get("status") == "SKIPPED":
            item["leg_from_prev"] = None
            continue
        sm = to_min(item["start_time"])
        original_end = to_min(item["end_time"])
        current_point = point(item)
        transit = 0
        item["leg_from_prev"] = None
        if cursor is not None and last_point is not None and current_point is not None:
            source, target = indices[last_point], indices[current_point]
            transit = durations[source][target]
            item["leg_from_prev"] = {
                "distance_km": distances[source][target], "duration_minutes": transit,
                "source": "OSRM_LIVE" if routed[source][target] else "ESTIMATED",
            }
        earliest = cursor + transit if cursor is not None else sm
        if item.get("status") == "VISITED":
            if (prefix or idx > 0) and cursor is not None and earliest > sm:
                raise ScheduleConflict(f"Không đủ thời gian trước điểm đã đến «{item['title']}».")
            cursor, last_point = original_end, current_point or last_point
            continue
        duration = int(item.get("duration_minutes") or original_end - sm or 60)
        hours = item.get("opening_hours") or {}
        opens = to_min(hours["open"]) if hours.get("open") else 0
        closes = open_close_minutes(item)[1] if hours.get("close") else to_min("23:59")
        start = max(earliest, opens)
        if sm > start and (preserve_existing_starts or sm - start <= 60 or cursor is None):
            start = sm
        elif not (keep_start_id and item.get("item_id") == keep_start_id):
            is_bar_item = ai_planner.is_nightlife_bar(
                {"name": item.get("title", ""), "category": item.get("item_type", "")}
            )
            if (
                is_bar_item
                and sm >= to_min("21:30")
                and closes >= to_min("23:30")
                and start < to_min("22:00")
                and to_min("22:00") + duration <= min(closes, to_min("23:59"))
            ):
                start = max(start, min(sm, to_min("22:00")))
            elif (
                item.get("item_type") == "FOOD"
                and sm >= to_min("17:30")
                and start < to_min("18:00")
                and to_min("18:00") + duration <= min(closes, to_min("23:59"))
            ):
                # Preserve biological dinner window (>= 18:00) during route reflow
                start = max(start, min(sm, to_min("18:00")))
            elif (
                item.get("item_type") == "FOOD"
                and to_min("11:00") <= sm <= to_min("14:00")
                and start < to_min("11:30")
                and to_min("11:30") + duration <= min(closes, to_min("23:59"))
            ):
                # Preserve biological lunch window (>= 11:30) during route reflow
                start = max(start, min(sm, to_min("11:30")))
        if item.get("time_locked") or (keep_start_id and item.get("item_id") == keep_start_id):
            if sm < earliest or sm < opens:
                raise ScheduleConflict(f"Không thể giữ giờ {item['start_time']} cho «{item['title']}». Hãy chỉnh lại các điểm trước đó hoặc mở khóa và chọn giờ khác.")
            start = sm
        end = start + duration
        if end > closes or end > to_min("23:59"):
            raise ScheduleConflict(f"«{item['title']}» không đủ thời gian trước giờ đóng cửa hoặc hết ngày.")
        item.update(start_time=to_clock(start), end_time=to_clock(end), duration_minutes=duration)
        cursor, last_point = end, current_point or last_point

    if had_return is not None:
        stay_info = stay or {
            "name": had_return["title"].replace("Về nơi lưu trú · ", "").strip() or "Nơi lưu trú",
            "address": had_return.get("address") or "",
            "lat": had_return.get("lat"),
            "lng": had_return.get("lng"),
            "place_id": had_return.get("place_id"),
        }
        out = ensure_return_to_stay_pinned(
            [*out, had_return],
            stay=stay_info,
            is_final_day=False,
            transport_mode=transport_mode,
        )
    return out


def _preferred_clock_window_for_place(place: dict[str, Any] | None) -> tuple[int, int]:
    """Return ideal `(pref_start_m, pref_end_m)` window for inserting a place based on its tags."""
    if not place:
        return to_min("09:00"), to_min("17:00")
    if ai_planner.is_nightlife_bar(place):
        return to_min("22:00"), to_min("23:30")
    if ai_planner.is_sunrise_spot(place):
        return to_min("05:15"), to_min("06:45")
    cat = str(place.get("category") or "").upper()
    if cat == "FOOD":
        if _is_dessert_or_snack(place):
            return to_min("15:00"), to_min("17:30")
        m_roles = ai_planner.infer_meal_roles(place)
        if "BREAKFAST" in m_roles and ("DINNER" not in m_roles or open_close_minutes(place)[1] <= to_min("14:30")):
            return to_min("06:30"), to_min("08:45")
        if "LUNCH" in m_roles and "DINNER" not in m_roles:
            return to_min("11:30"), to_min("13:15")
        if "DINNER" in m_roles and "LUNCH" not in m_roles and "BREAKFAST" not in m_roles:
            return to_min("18:00"), to_min("20:30")
        if "BREAKFAST" in m_roles:
            return to_min("07:00"), to_min("09:00")
        if "LUNCH" in m_roles:
            return to_min("11:30"), to_min("13:15")
        return to_min("18:00"), to_min("20:15")
    if ai_planner.is_night_spot(place):
        return to_min("19:00"), to_min("21:15")
    if ai_planner.is_sunset_spot(place):
        return to_min("16:15"), to_min("17:45")
    if cat == "CAFE":
        return to_min("13:30"), to_min("16:30")
    return to_min("08:30"), to_min("17:00")


def find_best_insertion_time(
    existing_items: list[dict[str, Any]],
    *,
    place: dict[str, Any] | None = None,
    duration_minutes: int | None = None,
    stay: dict[str, Any] | None = None,
    transport_mode: str = "LOCAL_ONLY",
) -> tuple[int, str]:
    """Find the smartest free-gap start minute for inserting a place into an existing day.

    Scans:
    1. Early-morning gap before the first stop (e.g. 06:00–08:45 for breakfast spots).
    2. Mid-day free gaps between existing stops.
    3. End-of-day slot after the last non-return stop.
    Honors the place's real opening hours, duration, transit time, and ideal meal/activity window
    so morning spots never fail by being blindly appended after closing time.
    """
    active = [
        it for it in existing_items
        if it.get("status") != "SKIPPED" and not is_return_to_stay_item(it)
    ]
    active.sort(key=lambda x: (to_min(x["start_time"]), to_min(x["end_time"])))

    if place:
        open_m, close_m = open_close_minutes(place)
        dur = int(duration_minutes or place.get("visit_duration_minutes") or ai_planner.estimate_visit_duration_minutes(place))
        p_lat = float(place["lat"]) if place.get("lat") is not None else None
        p_lng = float(place["lng"]) if place.get("lng") is not None else None
        is_bar = ai_planner.is_nightlife_bar(place)
        is_dawn = ai_planner.is_sunrise_spot(place)
    else:
        open_m, close_m = to_min("06:00"), to_min("22:30")
        dur = int(duration_minutes or 60)
        p_lat = p_lng = None
        is_bar = False
        is_dawn = False

    dur = max(15, min(240, dur))
    pref_start, pref_end = _preferred_clock_window_for_place(place)
    pref_mid = (pref_start + pref_end) // 2
    day_floor = to_min("05:15") if is_dawn else to_min("06:00")
    day_ceil = to_min("23:55") if is_bar else to_min("22:30")

    def _transit_min(lat1: float | None, lng1: float | None, lat2: float | None, lng2: float | None) -> int:
        if None in (lat1, lng1, lat2, lng2):
            return 10
        _, mins = tstore.estimate_travel_minutes(float(lat1), float(lng1), float(lat2), float(lng2), transport_mode)
        return max(5, min(75, mins))

    def _dist_km(lat1: float | None, lng1: float | None, lat2: float | None, lng2: float | None) -> float:
        if None in (lat1, lng1, lat2, lng2):
            return 0.0
        return tstore.haversine_km(float(lat1), float(lng1), float(lat2), float(lng2))

    stay_lat = float(stay["lat"]) if stay and stay.get("lat") is not None else None
    stay_lng = float(stay["lng"]) if stay and stay.get("lng") is not None else None

    if not active:
        cand_start = round_up_5(max(day_floor, open_m, min(pref_start, close_m - dur)))
        return max(open_m, min(cand_start, max(open_m, close_m - dur))), "khung giờ mở cửa lý tưởng"

    # Candidate gaps: (gap_lo, gap_hi, detour_km, label)
    gaps: list[tuple[int, int, float, str]] = []

    # 1. Early-morning gap before the first stop
    first = active[0]
    first_sm = to_min(first["start_time"])
    t_to_first = _transit_min(p_lat, p_lng, first.get("lat"), first.get("lng"))
    gap0_lo = max(day_floor, open_m)
    gap0_hi = min(close_m, first_sm - t_to_first)
    if gap0_hi - gap0_lo >= dur:
        d_base = _dist_km(stay_lat, stay_lng, first.get("lat"), first.get("lng"))
        d_new = _dist_km(stay_lat, stay_lng, p_lat, p_lng) + _dist_km(p_lat, p_lng, first.get("lat"), first.get("lng"))
        gaps.append((gap0_lo, gap0_hi, max(0.0, d_new - d_base), "khe trống đầu sáng"))

    # 2. Mid-day gaps between consecutive items
    for i in range(len(active) - 1):
        a_it, b_it = active[i], active[i + 1]
        t_from_a = _transit_min(a_it.get("lat"), a_it.get("lng"), p_lat, p_lng)
        t_to_b = _transit_min(p_lat, p_lng, b_it.get("lat"), b_it.get("lng"))
        g_lo = max(open_m, to_min(a_it["end_time"]) + t_from_a)
        g_hi = min(close_m, to_min(b_it["start_time"]) - t_to_b)
        if g_hi - g_lo >= dur:
            d_base = _dist_km(a_it.get("lat"), a_it.get("lng"), b_it.get("lat"), b_it.get("lng"))
            d_new = _dist_km(a_it.get("lat"), a_it.get("lng"), p_lat, p_lng) + _dist_km(p_lat, p_lng, b_it.get("lat"), b_it.get("lng"))
            gaps.append((g_lo, g_hi, max(0.0, d_new - d_base), "khe trống giữa ngày"))

    # 3. End-of-day gap after the last item
    last = active[-1]
    t_from_last = _transit_min(last.get("lat"), last.get("lng"), p_lat, p_lng)
    g_end_lo = max(open_m, to_min(last["end_time"]) + t_from_last)
    g_end_hi = min(close_m, day_ceil)
    if g_end_hi - g_end_lo >= dur:
        detour = _dist_km(last.get("lat"), last.get("lng"), p_lat, p_lng)
        gaps.append((g_end_lo, g_end_hi, detour, "cuối lịch trình trong ngày"))

    if gaps:
        best_choice: tuple[tuple[int, float, float], int, str] | None = None
        for g_lo, g_hi, detour_km, label in gaps:
            max_start = g_hi - dur
            # Pick the most natural clock inside [g_lo, max_start] aligned with [pref_start, pref_end]
            if g_lo <= pref_start <= max_start:
                chosen_start = round_up_5(pref_start)
                if chosen_start > max_start:
                    chosen_start = max_start
            elif g_lo <= pref_end and max_start >= pref_start:
                chosen_start = round_up_5(max(g_lo, min(pref_mid, max_start)))
                if chosen_start > max_start:
                    chosen_start = max_start
            elif max_start < pref_start:
                # Gap ends before preferred window -> pick latest comfortable moment inside gap
                chosen_start = round_to_5(max_start)
                if chosen_start < g_lo:
                    chosen_start = g_lo
            else:
                chosen_start = round_up_5(g_lo)
                if chosen_start > max_start:
                    chosen_start = max_start

            in_pref = 1 if (pref_start <= chosen_start <= pref_end) else 0
            dist_from_pref = abs(chosen_start - pref_mid) / 60.0
            rank_key = (in_pref, -dist_from_pref, -detour_km * 0.15)
            if best_choice is None or rank_key > best_choice[0]:
                best_choice = (rank_key, chosen_start, label)
        assert best_choice is not None
        return best_choice[1], best_choice[2]

    # Fallback when no zero-shift gap fits: try before close_m near pref_start (allowing reflow to shift later stops)
    if close_m - dur >= max(day_floor, open_m):
        cand_lo = max(day_floor, open_m)
        cand_hi = close_m - dur
        if cand_lo <= pref_start <= cand_hi:
            return round_up_5(pref_start), "khung giờ phù hợp (sẽ tự giãn các điểm sau)"
        return round_up_5(cand_lo), "khung giờ mở cửa gần nhất"

    last_end = max((to_min(it["end_time"]) for it in active), default=to_min("08:45"))
    return min(to_min("21:00"), round_to_5(last_end + 15)), "cuối lịch trình trong ngày"


def _day_total_route_metrics(
    items: list[dict[str, Any]],
    *,
    stay: dict[str, Any] | None,
    day_number: int,
    transport_mode: str,
) -> tuple[float, int]:
    total_km = 0.0
    total_min = 0
    prev_pt: tuple[float, float] | None = (
        (float(stay["lat"]), float(stay["lng"]))
        if stay and stay.get("lat") is not None and day_number > 1
        else None
    )
    for it in items:
        if it.get("status") == "SKIPPED":
            continue
        lat, lng = it.get("lat"), it.get("lng")
        if lat is None or lng is None:
            continue
        if prev_pt is not None:
            leg = it.get("leg_from_prev")
            if leg:
                km, mins = float(leg["distance_km"]), int(leg["duration_minutes"])
            else:
                km, mins = tstore.estimate_travel_minutes(prev_pt[0], prev_pt[1], float(lat), float(lng), transport_mode)
            if km >= 0.08:
                total_km += km
                total_min += mins
        prev_pt = (float(lat), float(lng))
    return round(total_km, 1), total_min


def preview_add_item_to_day(
    *,
    trip: dict[str, Any],
    day_number: int,
    place: dict[str, Any] | None = None,
    title: str | None = None,
    item_type: str | None = None,
    address: str = "",
    lat: float | None = None,
    lng: float | None = None,
    start_time: str | None = None,
    duration_minutes: int | None = None,
    estimated_cost_vnd: int | None = None,
    notes: str = "",
    user_id: str | None = None,
    check_alternative_days: bool = True,
) -> dict[str, Any]:
    """Simulate adding a place/activity to a trip day WITHOUT mutating persistence.

    Returns a complete AI Tradeoff Assessment:
    - `status`: `FEASIBLE` | `FEASIBLE_WITH_TRADEOFFS` | `NOT_FEASIBLE`
    - `can_add`: bool
    - `suggested_start_time`, `suggested_end_time`, `slot_label`
    - `shifted_items`, `extra_distance_km`, `extra_transit_minutes`, `estimated_cost_vnd`
    - `tradeoffs`: list of structured impact/warning dicts
    - `verdict_headline` & `ai_explanation`: crisp Vietnamese explanation grounded in real numbers
    - `alternative_start_time` / `alternative_day_number`: 1-tap smarter placement suggestions
    """
    days = trip.get("days") or []
    day = next((d for d in days if d["day_number"] == day_number), None)
    if day is None:
        raise ScheduleConflict("Không tìm thấy ngày tương ứng trong chuyến đi.")

    stay = trip.get("stay")
    mode = trip.get("transport_mode", "LOCAL_ONLY")
    existing_items = copy.deepcopy(day.get("items") or [])
    before_by_id = {
        it["item_id"]: (it["title"], it["start_time"], it["end_time"])
        for it in existing_items
        if it.get("item_id") and not is_return_to_stay_item(it)
    }
    before_km, before_transit = _day_total_route_metrics(
        existing_items, stay=stay, day_number=day_number, transport_mode=mode
    )

    if start_time:
        chosen_start_m = to_min(start_time)
        slot_label = f"khung giờ bạn chọn ({start_time})"
    else:
        chosen_start_m, slot_label = find_best_insertion_time(
            existing_items,
            place=place,
            duration_minutes=duration_minutes,
            stay=stay,
            transport_mode=mode,
        )

    if place:
        new_item = _place_to_item(
            place,
            start_m=chosen_start_m,
            duration_min=duration_minutes,
            item_type_override=item_type,
            notes=notes,
        )
        if estimated_cost_vnd is not None:
            new_item["estimated_cost_vnd"] = estimated_cost_vnd
    else:
        clean_title = (title or "").strip() or "Hoạt động mới"
        dur = max(15, int(duration_minutes or 60))
        new_item = {
            "item_id": "__preview_new_item__",
            "item_type": item_type or "ACTIVITY",
            "place_id": None,
            "title": clean_title,
            "address": address.strip(),
            "lat": lat,
            "lng": lng,
            "start_time": to_clock(chosen_start_m),
            "end_time": to_clock(min(to_min("23:59"), chosen_start_m + dur)),
            "duration_minutes": dur,
            "estimated_cost_vnd": int(estimated_cost_vnd or 0),
            "booking_code": "",
            "notes": notes,
            "status": "PLANNED",
            "image_url": "",
            "environment": "MIXED",
            "opening_hours": {},
        }

    # Check if already present in this trip
    already_in_day: int | None = None
    if place and place.get("place_id"):
        target_pid = str(place["place_id"])
        for d_other in days:
            if any(str(it.get("place_id") or "") == target_pid and it.get("status") != "SKIPPED" for it in (d_other.get("items") or [])):
                already_in_day = int(d_other["day_number"])
                break

    trial_items = copy.deepcopy(existing_items)
    trial_items.append(new_item)
    trial_items.sort(
        key=lambda x: (1 if is_return_to_stay_item(x) else 0, to_min(x["start_time"]), x["title"])
    )
    new_idx = next(i for i, it in enumerate(trial_items) if it["item_id"] == new_item["item_id"])

    conflict_reason: str | None = None
    reflowed: list[dict[str, Any]] | None = None
    try:
        reflowed = reflow_day_items(
            trial_items,
            stay=stay,
            transport_mode=mode,
            from_index=new_idx,
            keep_start_id=new_item["item_id"] if start_time else None,
            preserve_existing_starts=True,
        )
    except ScheduleConflict as exc:
        conflict_reason = str(exc)

    tradeoffs: list[dict[str, Any]] = []
    shifted_items: list[dict[str, Any]] = []
    extra_km = 0.0
    extra_transit = 0
    final_start_str = to_clock(chosen_start_m)
    final_end_str = new_item["end_time"]

    if already_in_day is not None:
        tradeoffs.append({
            "code": "ALREADY_IN_TRIP",
            "severity": "MEDIUM",
            "title": f"Địa điểm đã có trong Ngày {already_in_day}",
            "detail": f"«{new_item['title']}» hiện đã nằm trong lịch Ngày {already_in_day} của chuyến đi này.",
        })

    if reflowed is not None:
        placed_new = next((it for it in reflowed if it["item_id"] == new_item["item_id"]), new_item)
        final_start_str = placed_new["start_time"]
        final_end_str = placed_new["end_time"]

        for it in reflowed:
            iid = it.get("item_id")
            if iid in before_by_id:
                orig_title, old_s, _ = before_by_id[iid]
                delta_m = to_min(it["start_time"]) - to_min(old_s)
                if abs(delta_m) >= 5:
                    shifted_items.append({
                        "title": orig_title,
                        "old_start": old_s,
                        "new_start": it["start_time"],
                        "delta_minutes": delta_m,
                    })

        after_km, after_transit = _day_total_route_metrics(
            reflowed, stay=stay, day_number=day_number, transport_mode=mode
        )
        extra_km = round(max(0.0, after_km - before_km), 1)
        extra_transit = max(0, after_transit - before_transit)

        if shifted_items:
            max_shift = max(abs(x["delta_minutes"]) for x in shifted_items)
            sample = ", ".join(f"{x['title']} ({x['old_start']}→{x['new_start']})" for x in shifted_items[:2])
            tradeoffs.append({
                "code": "TIME_SHIFT",
                "severity": "MEDIUM" if max_shift >= 20 or len(shifted_items) >= 2 else "LOW",
                "title": f"Đẩy giờ {len(shifted_items)} điểm phía sau (~{max_shift} phút)",
                "detail": f"Các điểm bị dời giờ: {sample}.",
            })

        if extra_km >= 8.0 or extra_transit >= 20:
            tradeoffs.append({
                "code": "ROUTE_DETOUR",
                "severity": "MEDIUM" if extra_km >= 12.0 else "LOW",
                "title": f"Tăng +{extra_km:.1f} km (~+{extra_transit} phút di chuyển)",
                "detail": "Điểm này khá xa cụm khu vực hiện tại của ngày, có thể phải chạy vòng thêm.",
            })

        # Meal & snack balance check on this day
        cat_map = tstore.catalog_by_id(user_id, include_en_route=True) if user_id else {}
        final_sm = to_min(final_start_str)
        if place and place.get("category") == "FOOD":
            if _is_dessert_or_snack(place):
                existing_snacks = sum(
                    1 for it in existing_items
                    if it.get("status") != "SKIPPED"
                    and it.get("item_type") == "FOOD"
                    and ai_planner.is_dessert_or_snack(
                        cat_map.get(str(it.get("place_id") or ""), {"name": it.get("title") or "", "category": "FOOD"})
                    )
                )
                if existing_snacks >= 1:
                    tradeoffs.append({
                        "code": "SNACK_OVERLOAD",
                        "severity": "LOW",
                        "title": f"Ngày {day_number} sẽ có {existing_snacks + 1} điểm ăn vặt",
                        "detail": "Ăn vặt nhiều trong cùng ngày dễ no ngang trước bữa chính.",
                    })
            else:
                new_meal_slot = "BREAKFAST" if final_sm < to_min("10:00") else ("LUNCH" if final_sm < to_min("14:30") else "DINNER")
                same_slot_existing = [
                    it["title"]
                    for it in existing_items
                    if it.get("status") != "SKIPPED"
                    and it.get("item_type") == "FOOD"
                    and not ai_planner.is_dessert_or_snack(
                        cat_map.get(str(it.get("place_id") or ""), {"name": it.get("title") or "", "category": "FOOD"})
                    )
                    and (
                        ("BREAKFAST" if to_min(it["start_time"]) < to_min("10:00") else ("LUNCH" if to_min(it["start_time"]) < to_min("14:30") else "DINNER"))
                        == new_meal_slot
                    )
                ]
                if same_slot_existing:
                    slot_vi = {"BREAKFAST": "bữa sáng", "LUNCH": "bữa trưa", "DINNER": "bữa tối"}[new_meal_slot]
                    tradeoffs.append({
                        "code": "DUPLICATE_MEAL",
                        "severity": "MEDIUM",
                        "title": f"Trùng {slot_vi} với «{same_slot_existing[0]}»",
                        "detail": f"Ngày {day_number} đã có quán ăn chính vào khung {slot_vi}. Bạn có thể đổi sang khung giờ khác hoặc thay thế quán cũ.",
                    })

        # Weather rain & solo night-safety check
        day_weather = day.get("weather") or {}
        rain_prob = int(day_weather.get("rain_prob_pct") or 0)
        if place and rain_prob >= 55 and not ai_planner.is_rain_friendly(place) and final_sm >= to_min("12:00"):
            tradeoffs.append({
                "code": "WEATHER_RAIN_OUTDOOR",
                "severity": "MEDIUM",
                "title": f"Dự báo mưa ({rain_prob}%) — điểm ngoài trời",
                "detail": "Nên mang áo mưa hoặc chọn khung buổi sáng khô ráo hơn.",
            })
        if (
            place
            and trip.get("travel_group") == "SOLO"
            and final_sm >= to_min("18:00")
            and not bool(place.get("is_night_safe", True))
        ):
            tradeoffs.append({
                "code": "NIGHT_SAFETY",
                "severity": "HIGH",
                "title": "Điểm ngoại ô/đèo tối không khuyến nghị đi tối 1 mình",
                "detail": "Nên dời địa điểm này sang ban ngày trước 17:30 để đảm bảo an toàn di chuyển.",
            })

        # Budget impact check
        item_cost = int(new_item.get("estimated_cost_vnd") or 0)
        budget_cap = trip.get("budget_vnd")
        if budget_cap and item_cost > 0:
            quantities = budget_quantities(trip.get("travel_group", "SOLO"), trip.get("party"), mode)
            unit_mult = quantities["food_units"] if new_item["item_type"] in ("FOOD", "CAFE") else quantities["activity_units"]
            added_scaled = int(round(item_cost * unit_mult))
            cur_est = int((trip.get("budget_summary") or {}).get("total_estimated_vnd") or 0)
            if cur_est > 0 and cur_est + added_scaled > int(budget_cap):
                over_by = (cur_est + added_scaled) - int(budget_cap)
                tradeoffs.append({
                    "code": "OVER_BUDGET",
                    "severity": "LOW",
                    "title": f"Vượt ngân sách dự kiến ~{over_by:,}đ".replace(",", "."),
                    "detail": f"Thêm điểm này cộng khoảng {added_scaled:,}đ vào tổng dự kiến.".replace(",", "."),
                })

    # Smart alternative time on the SAME day (if conflict OR user-picked time had time shift / duplicate meal)
    alt_start_time: str | None = None
    alt_start_reason: str | None = None
    if start_time and (conflict_reason is not None or any(t["code"] in ("TIME_SHIFT", "DUPLICATE_MEAL", "NIGHT_SAFETY") for t in tradeoffs)):
        auto_m, auto_label = find_best_insertion_time(
            existing_items,
            place=place,
            duration_minutes=duration_minutes,
            stay=stay,
            transport_mode=mode,
        )
        auto_str = to_clock(auto_m)
        if auto_str != start_time:
            # Verify auto_str actually passes reflow_day_items
            check_item = copy.deepcopy(new_item)
            check_item["start_time"] = auto_str
            check_item["end_time"] = to_clock(min(to_min("23:59"), auto_m + int(check_item["duration_minutes"])))
            check_list = copy.deepcopy(existing_items)
            check_list.append(check_item)
            check_list.sort(key=lambda x: (1 if is_return_to_stay_item(x) else 0, to_min(x["start_time"]), x["title"]))
            try:
                reflow_day_items(
                    check_list,
                    stay=stay,
                    transport_mode=mode,
                    from_index=next(i for i, it in enumerate(check_list) if it["item_id"] == check_item["item_id"]),
                    keep_start_id=check_item["item_id"],
                    preserve_existing_starts=True,
                )
                alt_start_time = auto_str
                alt_start_reason = f"Xếp vào {auto_str} ({auto_label}) hợp giờ mở cửa và ít ảnh hưởng lịch hơn."
            except ScheduleConflict:
                pass

    # Smart alternative DAY if NOT_FEASIBLE or heavy detour/duplicate meal
    alt_day_number: int | None = None
    alt_day_reason: str | None = None
    if check_alternative_days and len(days) > 1 and (
        conflict_reason is not None
        or any(t["code"] in ("ROUTE_DETOUR", "DUPLICATE_MEAL") for t in tradeoffs)
    ):
        best_alt: tuple[tuple[int, int, float], int, str] | None = None
        for d_other in days:
            dn = int(d_other["day_number"])
            if dn == day_number:
                continue
            sub = preview_add_item_to_day(
                trip=trip,
                day_number=dn,
                place=place,
                title=title,
                item_type=item_type,
                address=address,
                lat=lat,
                lng=lng,
                start_time=None,
                duration_minutes=duration_minutes,
                estimated_cost_vnd=estimated_cost_vnd,
                notes=notes,
                user_id=user_id,
                check_alternative_days=False,
            )
            if not sub["can_add"]:
                continue
            sub_rank = (
                2 if sub["status"] == "FEASIBLE" else 1,
                -len(sub["tradeoffs"]),
                -float(sub["extra_distance_km"]),
            )
            reason = f"Ngày {dn} còn trống lúc {sub['suggested_start_time']} (+{sub['extra_distance_km']:.1f} km)."
            if best_alt is None or sub_rank > best_alt[0]:
                best_alt = (sub_rank, dn, reason)
        if best_alt is not None and (conflict_reason is not None or best_alt[0][0] == 2):
            alt_day_number = best_alt[1]
            alt_day_reason = best_alt[2]

    if conflict_reason is not None:
        status = "NOT_FEASIBLE"
        can_add = False
        verdict_headline = "Chưa thêm được vào khung giờ này"
        oh = (place or {}).get("opening_hours") or {}
        oh_hint = f" (mở cửa {oh.get('open')}–{oh.get('close')})" if oh.get("open") and oh.get("close") else ""
        parts = [f"{conflict_reason}{oh_hint}"]
        if alt_start_time:
            parts.append(f"Gợi ý: đổi sang {alt_start_time} sẽ lọt gọn vào khe trống Ngày {day_number}.")
        elif alt_day_number:
            parts.append(f"Gợi ý: chuyển sang Ngày {alt_day_number} ({alt_day_reason}).")
        ai_explanation = " ".join(parts)
    elif any(t["severity"] in ("HIGH", "MEDIUM") for t in tradeoffs):
        status = "FEASIBLE_WITH_TRADEOFFS"
        can_add = True
        verdict_headline = "Thêm được, nhưng có vài đánh đổi cần lưu ý"
        top_issues = "; ".join(t["title"].lower() for t in tradeoffs[:2])
        parts = [
            f"Có thể xếp «{new_item['title']}» lúc {final_start_str}–{final_end_str} ({slot_label}), nhưng sẽ {top_issues}."
        ]
        if alt_start_time:
            parts.append(f"Hoặc chuyển sang {alt_start_time} để lịch mượt hơn.")
        elif alt_day_number:
            parts.append(f"Hoặc chuyển sang Ngày {alt_day_number} sẽ thuận đường hơn.")
        ai_explanation = " ".join(parts)
    else:
        status = "FEASIBLE"
        can_add = True
        verdict_headline = "Rất hợp lý — thêm được ngay"
        km_txt = f", chỉ tăng +{extra_km:.1f} km (~+{extra_transit}p di chuyển)" if extra_km >= 0.3 else ", rất gần tuyến hiện tại"
        ai_explanation = (
            f"«{new_item['title']}» lọt gọn vào khung {final_start_str}–{final_end_str} ({slot_label}){km_txt} "
            "và không làm xáo trộn các điểm còn lại."
        )

    return {
        "status": status,
        "can_add": can_add,
        "day_number": day_number,
        "title": new_item["title"],
        "suggested_start_time": final_start_str,
        "suggested_end_time": final_end_str,
        "duration_minutes": int(new_item["duration_minutes"]),
        "slot_label": slot_label,
        "estimated_cost_vnd": int(new_item.get("estimated_cost_vnd") or 0),
        "extra_distance_km": extra_km,
        "extra_transit_minutes": extra_transit,
        "shifted_items": shifted_items,
        "tradeoffs": tradeoffs,
        "conflict_reason": conflict_reason,
        "verdict_headline": verdict_headline,
        "ai_explanation": ai_explanation,
        "alternative_start_time": alt_start_time,
        "alternative_start_reason": alt_start_reason,
        "alternative_day_number": alt_day_number,
        "alternative_day_reason": alt_day_reason,
    }


def optimize_day_route(
    items: list[dict[str, Any]],
    *,
    stay: dict[str, Any] | None = None,
    transport_mode: str = "LOCAL_ONLY",
    day_weather: dict[str, Any] | None = None,
    profile_ctx: dict[str, Any] | None = None,
    day_end_m: int | None = None,
) -> list[dict[str, Any]]:
    """Holistically optimize adjacent stop order of PLANNED non-milestone stops evaluating
    Time, Distance (OSRM anti-zig-zag), Forecasted Weather, and User Profile while preserving
    VISITED stops and fixed STAY/TRANSPORT milestones.
    """
    visited = [copy.deepcopy(it) for it in items if it.get("status") == "VISITED"]
    skipped = [copy.deepcopy(it) for it in items if it.get("status") == "SKIPPED"]
    planned = [copy.deepcopy(it) for it in items if it.get("status") == "PLANNED"]

    fixed = [
        it for it in planned
        if it.get("time_locked") or it["item_type"] in ("STAY", "TRANSPORT", "NOTE") or it.get("lat") is None
    ]
    movable = [it for it in planned if it not in fixed]

    if len(movable) <= 1:
        return reflow_day_items(items, stay=stay, transport_mode=transport_mode)

    if visited and visited[-1].get("lat") is not None:
        start_pt = (float(visited[-1]["lat"]), float(visited[-1]["lng"]))
    elif stay and stay.get("lat") is not None:
        start_pt = (float(stay["lat"]), float(stay["lng"]))
    else:
        start_pt = (float(movable[0]["lat"]), float(movable[0]["lng"]))

    end_pt = (float(stay["lat"]), float(stay["lng"])) if stay and stay.get("lat") is not None else start_pt
    earliest_planned_start = min(
        (to_min(it["start_time"]) for it in planned if not is_return_to_stay_item(it)),
        default=to_min("08:30"),
    )
    start_clock = (
        to_min(visited[-1]["end_time"]) + 15
        if visited
        else earliest_planned_start
    )
    eff_day_end = day_end_m or int((profile_ctx or {}).get("full_day_end_m") or to_min("21:30"))
    weather_windows = _extract_day_weather_windows(day_weather)

    # Convert movable items to place-like proxies with inferred circadian roles
    proxy_by_id: dict[str, dict[str, Any]] = {}
    item_by_id: dict[str, dict[str, Any]] = {}
    roles_map: dict[str, str] = {}
    for m_item in movable:
        iid = str(m_item["item_id"])
        cat_map = {"FOOD": "FOOD", "CAFE": "CAFE", "ACTIVITY": "EXPERIENCE", "SIGHTSEEING": "SIGHTSEEING"}
        proxy = {
            "place_id": iid,
            "name": m_item.get("title") or "",
            "category": cat_map.get(str(m_item.get("item_type") or "SIGHTSEEING").upper(), "SIGHTSEEING"),
            "lat": float(m_item["lat"]),
            "lng": float(m_item["lng"]),
            "environment": str(m_item.get("environment") or "MIXED").upper(),
            "opening_hours": m_item.get("opening_hours") or {"open": "07:00", "close": "21:30"},
            "duration_minutes": int(m_item.get("duration_minutes") or 60),
            "tips": str(m_item.get("notes") or ""),
        }
        proxy_by_id[iid] = proxy
        item_by_id[iid] = m_item
        sm = to_min(m_item["start_time"])
        if ai_planner.is_nightlife_bar(proxy):
            roles_map[iid] = "LATE_NIGHT"
        elif ai_planner.is_night_spot(proxy):
            roles_map[iid] = "EVENING"
        elif proxy["category"] == "FOOD":
            if sm < to_min("10:00"):
                roles_map[iid] = "BREAKFAST"
            elif sm < to_min("14:30"):
                roles_map[iid] = "LUNCH"
            else:
                roles_map[iid] = "DINNER"
        elif ai_planner.is_sunset_spot(proxy):
            roles_map[iid] = "SUNSET"
        else:
            roles_map[iid] = _infer_default_slot_role(
                proxy,
                temp_max_c=float(weather_windows["temp_max_c"]),
                rain_prob_pct=int(weather_windows["rain_prob_pct"]),
            )

    all_proxies = list(proxy_by_id.values())
    prefix_p = [p for p in all_proxies if roles_map[p["place_id"]] in ("SUNRISE", "BREAKFAST")]
    suffix_p = [p for p in all_proxies if roles_map[p["place_id"]] in ("EVENING", "LATE_NIGHT")]
    anchor_ids = {p["place_id"] for p in [*prefix_p, *suffix_p]}
    core_p = [p for p in all_proxies if p["place_id"] not in anchor_ids]

    ordered_proxies = _optimize_sequence_holistically(
        prefix=prefix_p,
        core_places=core_p,
        suffix=suffix_p,
        start_pt=start_pt,
        end_pt=end_pt,
        day_start_m=start_clock,
        day_end_m=eff_day_end,
        roles_map=roles_map,
        weather_windows=weather_windows,
        transport_mode=transport_mode,
        profile_ctx=profile_ctx,
    )
    reordered = [item_by_id[p["place_id"]] for p in ordered_proxies]

    # Merge fixed milestones back at their intended chronological position
    combined = list(visited)
    fixed_sorted = sorted(fixed, key=lambda x: to_min(x["start_time"]))
    f_ptr = 0
    est_clock = start_clock
    for m_item in reordered:
        while f_ptr < len(fixed_sorted) and to_min(fixed_sorted[f_ptr]["start_time"]) <= est_clock + 15:
            combined.append(fixed_sorted[f_ptr])
            est_clock = max(est_clock, to_min(fixed_sorted[f_ptr]["end_time"]))
            f_ptr += 1
        combined.append(m_item)
        est_clock += int(m_item.get("duration_minutes") or 60) + 15
    while f_ptr < len(fixed_sorted):
        combined.append(fixed_sorted[f_ptr])
        f_ptr += 1
    combined.extend(skipped)

    return reflow_day_items(
        combined,
        stay=stay,
        transport_mode=transport_mode,
        day_start_m=earliest_planned_start if (not visited and planned) else None,
    )


# ==================== SMART SCHEDULE ADJUSTMENT (PREVIEW-BEFORE-APPLY) ====================


def detect_replan_preferences(
    user_note: str,
    desired_category: str | None = None,
) -> tuple[set[str] | None, str | None]:
    """Infer explicit category and indoor/outdoor preferences from a replan request.

    Carefully separates Vietnamese multi-word category phrases (e.g. 'tham quan' -> SIGHTSEEING,
    never confused with 'quán ăn' -> FOOD).
    """
    cats: set[str] = set()
    dc = (desired_category or "").strip().upper()
    if dc in ("SIGHTSEEING", "EXPERIENCE"):
        cats.update({"SIGHTSEEING", "EXPERIENCE"})
    elif dc in ("FOOD", "CAFE"):
        cats.add(dc)

    norm = ext._norm_ascii(user_note or "")
    # Focus on the desired replacement clause when user says "đổi [old] bằng/sang/thành [new]"
    m_clause = re.search(r"\b(?:bang|sang|thanh)\s+(.+)$", norm)
    clause = m_clause.group(1) if m_clause else norm

    if not cats and clause:
        sight_cues = (
            "tham quan", "di choi", "du lich", "check in", "checkin", "chup anh",
            "ngam canh", "san may", "thac ", "ho ", "doi ", "chua ", "nha tho",
            "bao tang", "dinh ", "vuon hoa", "di tich", "cong vien", "lang hoa",
            "kham pha", "trai nghiem", "diem dep", "canh dep", "bai bien",
        )
        cafe_cues = (
            "ca phe", "cafe", "coffee", "tiem tra", "tra sua", "tra chieu",
            "uong nuoc", "ngoi chill",
        )
        food_cues = (
            "quan an", "nha hang", "an sang", "an trua", "an toi", "an vat",
            "am thuc", "dac san", "do an", "mon an", "di an", "lau ", "nuong",
            "bbq", "com ", "pho ", "bun ", "banh can", "banh mi", "banh uot",
            "hai san", "chay",
        )
        padded = f" {clause} "
        if any(k in padded for k in sight_cues):
            cats.update({"SIGHTSEEING", "EXPERIENCE"})
        if any(k in padded for k in cafe_cues):
            cats.add("CAFE")
        if any(k in padded for k in food_cues):
            cats.add("FOOD")

    env: str | None = None
    if any(k in norm for k in ("trong nha", "co mai che", "tru mua", "tranh mua", "am cung", "may lanh")):
        env = "INDOOR"
    elif any(k in norm for k in ("ngoai troi", "san vuon", "thoang mat")):
        env = "OUTDOOR"

    return (cats or None), env


def _materialize_ai_replan_options(
    *,
    ai_proposal: dict[str, Any],
    items: list[dict[str, Any]],
    cand_map: dict[str, dict[str, Any]],
    stay: dict[str, Any] | None,
    transport_mode: str,
    required_categories: set[str] | None = None,
) -> list[dict[str, Any]]:
    """Deterministically apply, validate, and reflow AI-proposed ADAPT options.

    Hard invariants enforced unconditionally:
    - VISITED stops and STAY/TRANSPORT milestones are 100% immutable.
    - Every replacement/inserted place_id must exist in `cand_map` (zero hallucination).
    - Every returned option passes through `reflow_day_items` so no time overlaps exist.
    """
    editable_ids = {
        it["item_id"]
        for it in items
        if it.get("status") == "PLANNED" and not it.get("time_locked") and it["item_type"] not in ("STAY", "TRANSPORT")
    }
    if not editable_ids:
        return []

    def _day_end(seq: list[dict[str, Any]]) -> str:
        active = [x for x in seq if x.get("status") != "SKIPPED"]
        return max((x["end_time"] for x in active), default="18:00")

    validated_options: list[dict[str, Any]] = []
    for idx, raw_opt in enumerate((ai_proposal.get("options") or [])[:3]):
        if not isinstance(raw_opt, dict):
            continue
        actions = raw_opt.get("actions") or []
        if not isinstance(actions, list) or not actions:
            continue

        cand_items = copy.deepcopy(items)
        used_in_opt = {it.get("place_id") for it in cand_items if it.get("place_id")}
        diff_items: list[dict[str, str]] = []
        highlight_place: dict[str, Any] | None = None
        applied_ops = 0

        first_edited_idx = len(cand_items)
        for act in actions:
            if not isinstance(act, dict):
                continue
            op = str(act.get("op") or "").upper()
            tid = str(act.get("target_item_id") or "").strip()
            rep_id = str(act.get("replacement_place_id") or "").strip()
            reason = str(act.get("reason_vi") or "").strip()

            if op == "SHIFT_DELAY":
                delay = max(15, min(180, int(act.get("delay_minutes") or 45)))
                shifted_any = False
                for it in cand_items:
                    if it["item_id"] not in editable_ids:
                        continue
                    if tid and it["item_id"] != tid and shifted_any:
                        pass
                    ns = to_min(it["start_time"]) + delay
                    dur = int(it.get("duration_minutes") or 60)
                    ne = ns + dur
                    oh = it.get("opening_hours") or {}
                    if oh.get("close") and ne > open_close_minutes({"opening_hours": oh})[1]:
                        it["status"] = "SKIPPED"
                    else:
                        it["start_time"] = to_clock(min(to_min("22:30"), ns))
                        it["end_time"] = to_clock(min(to_min("23:30"), ne))
                    shifted_any = True
                if shifted_any:
                    applied_ops += 1
                    diff_items.append({"label": "Dời lịch", "detail": f"+{delay} phút cho các điểm chưa đi"})
                continue

            # All remaining ops must target a strictly editable PLANNED non-milestone item
            if tid not in editable_ids:
                continue
            pos = next((i for i, x in enumerate(cand_items) if x["item_id"] == tid), None)
            if pos is None:
                continue
            target = cand_items[pos]

            if op == "SKIP":
                first_edited_idx = min(first_edited_idx, pos)
                cand_items.pop(pos)
                applied_ops += 1
                diff_items.append({"label": "Rút gọn", "detail": target["title"]})
            elif op == "REPLACE":
                rep = cand_map.get(rep_id)
                if not rep or rep_id in used_in_opt:
                    continue
                if required_categories and rep.get("category") not in required_categories:
                    continue
                t_start = to_min(target["start_time"])
                dur = int(act.get("duration_min") or 0)
                if dur < 30 or dur > 150:
                    dur = int(target.get("duration_minutes") or 60)
                if not is_open_for_window(rep, t_start, t_start + min(dur, 45)):
                    om, cm = open_close_minutes(rep)
                    if cm - max(t_start, om) < 35:
                        continue
                first_edited_idx = min(first_edited_idx, pos)
                new_item = _place_to_item(rep, start_m=t_start, duration_min=dur, notes=reason)
                new_item["item_id"] = target["item_id"]
                cand_items[pos] = new_item
                used_in_opt.add(rep_id)
                applied_ops += 1
                diff_items.append({"label": "Đổi điểm", "detail": f"{target['title']} → {rep['name']}"})
                if highlight_place is None:
                    highlight_place = {
                        "place_id": rep["place_id"],
                        "name": rep["name"],
                        "lat": rep["lat"],
                        "lng": rep["lng"],
                    }
            elif op == "INSERT_AFTER":
                rep = cand_map.get(rep_id)
                if not rep or rep_id in used_in_opt:
                    continue
                if required_categories and rep.get("category") not in required_categories:
                    continue
                ins_start = to_min(target["end_time"]) + 10
                dur = int(act.get("duration_min") or 0)
                if dur < 25 or dur > 120:
                    dur = int(rep.get("visit_duration_minutes") or 55)
                if not is_open_for_window(rep, ins_start, ins_start + min(dur, 40)):
                    continue
                first_edited_idx = min(first_edited_idx, pos + 1)
                new_item = _place_to_item(rep, start_m=ins_start, duration_min=dur, notes=reason)
                cand_items.insert(pos + 1, new_item)
                used_in_opt.add(rep_id)
                applied_ops += 1
                diff_items.append({"label": "Thêm điểm", "detail": f"{rep['name']} sau {target['title']}"})
                if highlight_place is None:
                    highlight_place = {
                        "place_id": rep["place_id"],
                        "name": rep["name"],
                        "lat": rep["lat"],
                        "lng": rep["lng"],
                    }

        if applied_ops == 0:
            continue

        reflow_from = first_edited_idx if first_edited_idx < len(cand_items) else 0
        try:
            cand_items = reflow_day_items(
                cand_items, stay=stay, transport_mode=transport_mode, from_index=reflow_from
            )
        except ScheduleConflict:
            # Retry once with compact durations (trimming non-locked planned stops slightly) before discarding AI option
            trimmed = copy.deepcopy(cand_items)
            for it in trimmed[reflow_from:]:
                if it.get("status") == "PLANNED" and not it.get("time_locked") and it["item_type"] not in ("STAY", "TRANSPORT"):
                    cur_dur = int(it.get("duration_minutes") or 60)
                    if cur_dur > 40:
                        it["duration_minutes"] = max(35, cur_dur - 15)
            try:
                cand_items = reflow_day_items(
                    trimmed, stay=stay, transport_mode=transport_mode, from_index=reflow_from
                )
            except ScheduleConflict:
                continue
        # Double-check every original VISITED item stayed untouched
        orig_visited = [x["item_id"] for x in items if x.get("status") == "VISITED"]
        cand_visited = [x["item_id"] for x in cand_items if x.get("status") == "VISITED"]
        if orig_visited != cand_visited:
            continue

        end_clock = _day_end(cand_items)
        diff_items.append({"label": "Kết thúc dự kiến", "detail": end_clock})
        validated_options.append({
            "option_id": str(uuid4()),
            "badge": str(raw_opt.get("badge") or ("ĐỀ XUẤT AI" if idx == 0 else "LỰA CHỌN KHÁC")).strip()[:36],
            "title": str(raw_opt.get("title") or "Phương án điều chỉnh lịch trình").strip()[:120],
            "summary": str(raw_opt.get("summary") or "").strip()[:260],
            "tradeoff": str(raw_opt.get("tradeoff") or f"Dự kiến kết thúc lúc {end_clock}.").strip()[:220],
            "estimated_end_time": end_clock,
            "diff_items": diff_items[:4],
            "highlight_place": highlight_place,
            "proposed_items": cand_items,
        })

    return validated_options


def propose_smart_replan(
    *,
    user_id: str,
    trip: dict[str, Any],
    day_number: int,
    scenario: str,  # WEATHER_RAIN | RUNNING_LATE | LIGHTEN_DAY | SWAP_PLACE | NEARBY_ESSENTIAL | FREEFORM_AI
    delay_minutes: int = 60,
    target_item_id: str | None = None,
    essential_kind: str = "PHARMACY",  # HOSPITAL | PHARMACY | ATM | FUEL | PARKING
    user_lat: float | None = None,
    user_lng: float | None = None,
    user_note: str = "",
    desired_category: str | None = None,
) -> dict[str, Any]:
    """Produce 1–3 concrete, validated schedule adjustment options with before/after diff."""
    day = next((d for d in trip["days"] if d["day_number"] == day_number), None)
    if not day:
        raise ValueError("Không tìm thấy ngày cần điều chỉnh.")

    items = copy.deepcopy(day.get("items") or [])
    planned = [it for it in items if it.get("status") == "PLANNED" and not it.get("time_locked")]
    if not planned:
        raise ValueError("Ngày này đã hoàn tất hoặc chưa có điểm dừng để điều chỉnh.")

    stay = trip.get("stay")
    mode = trip.get("transport_mode", "LOCAL_ONLY")
    dest_id = trip["destination_id"]
    used_place_ids = tstore.visited_place_ids(user_id) | {
        it["place_id"]
        for d in trip["days"]
        for it in d.get("items", [])
        if it.get("place_id") and it.get("status") != "SKIPPED"
    }

    # Anchor coordinates: explicit GPS -> last VISITED -> first PLANNED -> stay -> destination center
    anchor_lat = user_lat
    anchor_lng = user_lng
    if anchor_lat is None or anchor_lng is None:
        visited_geo = [it for it in items if it.get("status") == "VISITED" and it.get("lat") is not None]
        if visited_geo:
            anchor_lat, anchor_lng = float(visited_geo[-1]["lat"]), float(visited_geo[-1]["lng"])
        elif planned[0].get("lat") is not None:
            anchor_lat, anchor_lng = float(planned[0]["lat"]), float(planned[0]["lng"])
        elif stay and stay.get("lat") is not None:
            anchor_lat, anchor_lng = float(stay["lat"]), float(stay["lng"])
        else:
            anchor_lat, anchor_lng = float(trip["destination_lat"]), float(trip["destination_lng"])

    raw_scenario = scenario.upper()
    eff_scenario = raw_scenario
    note_low = (user_note or "").lower()
    is_essential_note = any(
        k in note_low
        for k in (
            "bệnh viện", "y tế", "cấp cứu", "nhà thuốc", "atm", "rút tiền",
            "xăng", "bãi xe", "trạm sạc", "sạc xe", "vinfast", "sửa xe", "vá vỏ", "trạm dừng", "dừng chân",
        )
    )
    if eff_scenario == "FREEFORM_AI" and note_low:
        if is_essential_note:
            eff_scenario = "NEARBY_ESSENTIAL"
            if any(k in note_low for k in ("bệnh viện", "y tế", "cấp cứu")):
                essential_kind = "HOSPITAL"
            elif any(k in note_low for k in ("trạm sạc", "sạc xe", "vinfast")):
                essential_kind = "EV_CHARGING"
            elif any(k in note_low for k in ("sửa xe", "vá vỏ", "hư xe", "thủng lốp")):
                essential_kind = "REPAIR"
            elif any(k in note_low for k in ("trạm dừng", "dừng chân")):
                essential_kind = "REST_STOP"
            elif "atm" in note_low or "rút tiền" in note_low:
                essential_kind = "ATM"
            elif "xăng" in note_low:
                essential_kind = "FUEL"
            elif "bãi xe" in note_low:
                essential_kind = "PARKING"
            else:
                essential_kind = "PHARMACY"
        elif any(k in note_low for k in ("mưa", "trú mưa", "trong nhà", "indoor")):
            eff_scenario = "WEATHER_RAIN"
        elif any(k in note_low for k in ("trễ", "muộn", "mệt", "nghỉ", "dời giờ")):
            eff_scenario = "RUNNING_LATE"
        elif any(k in note_low for k in ("nhẹ bớt", "bỏ bớt", "dày quá", "rút gọn")):
            eff_scenario = "LIGHTEN_DAY"
        else:
            eff_scenario = "SWAP_PLACE"

    options: list[dict[str, Any]] = []
    headline = "Phương án điều chỉnh lịch trình phù hợp"
    advice = "Các điểm bạn đã check-in (Đã đến) luôn được giữ nguyên tuyệt đối."

    def _day_end(seq: list[dict[str, Any]]) -> str:
        active = [x for x in seq if x.get("status") != "SKIPPED"]
        return max((x["end_time"] for x in active), default="18:00")

    required_cats, required_env = detect_replan_preferences(user_note, desired_category)

    # === AI-POWERED ADAPT (`gpt-6.2-sol` -> Gemini -> deterministic fallback) ===
    # Keep NEARBY_ESSENTIAL (especially HOSPITAL/SOS) 100% deterministic for safety & speed.
    if eff_scenario != "NEARBY_ESSENTIAL":
        ai_cands: list[dict[str, Any]] = []
        seen_ids: set[str] = set()
        if required_cats:
            for radius in (16.0, 32.0):
                for req_cat in sorted(required_cats):
                    for p in tstore.query_places(
                        user_id=user_id,
                        destination_id=dest_id,
                        category=req_cat,
                        lat=anchor_lat,
                        lng=anchor_lng,
                        radius_km=radius,
                        sort="distance",
                        limit=120,
                    ):
                        if p["place_id"] not in used_place_ids and p["place_id"] not in seen_ids:
                            ai_cands.append(p)
                            seen_ids.add(p["place_id"])
                if ai_cands:
                    break
        if not ai_cands and not required_cats:
            for p in tstore.query_places(
                user_id=user_id,
                destination_id=dest_id,
                lat=anchor_lat,
                lng=anchor_lng,
                radius_km=14.0,
                sort="distance",
                limit=160,
            ):
                if (
                    p["category"] in ("SIGHTSEEING", "FOOD", "CAFE", "EXPERIENCE")
                    and p["place_id"] not in used_place_ids
                    and p["place_id"] not in seen_ids
                ):
                    ai_cands.append(p)
                    seen_ids.add(p["place_id"])
        if eff_scenario == "WEATHER_RAIN" or required_env == "INDOOR":
            indoor_cats: list[str | None] = sorted(required_cats) if required_cats else ["CAFE", "SIGHTSEEING", "FOOD"]
            for radius in (14.0, 28.0):
                added_indoor = 0
                for ic in indoor_cats:
                    for p in tstore.query_places(
                        user_id=user_id,
                        destination_id=dest_id,
                        category=ic,
                        environment="INDOOR",
                        lat=anchor_lat,
                        lng=anchor_lng,
                        radius_km=radius,
                        sort="distance",
                        limit=60,
                    ):
                        if (
                            p["category"] in ("SIGHTSEEING", "FOOD", "CAFE", "EXPERIENCE")
                            and p["place_id"] not in used_place_ids
                            and p["place_id"] not in seen_ids
                        ):
                            ai_cands.append(p)
                            seen_ids.add(p["place_id"])
                            added_indoor += 1
                if added_indoor >= 8:
                    break

        target_obj = (
            next((it for it in planned if it["item_id"] == target_item_id), None)
            if target_item_id
            else None
        )
        editable_windows = (
            [(to_min(target_obj["start_time"]), to_min(target_obj["end_time"]))]
            if target_obj
            else [
                (to_min(it["start_time"]), to_min(it["end_time"]))
                for it in planned
                if it["item_type"] not in ("STAY", "TRANSPORT", "NOTE")
            ]
        )

        def _is_open_for_any_slot(place: dict[str, Any]) -> bool:
            if not editable_windows:
                return True
            return any(is_open_for_window(place, ws, min(we, ws + 45)) for ws, we in editable_windows)

        note_tokens = [
            tok for tok in ext._norm_ascii(user_note or "").split()
            if len(tok) >= 3 and tok not in ("ngay", "muon", "sang", "diem", "lich", "trinh", "giup", "minh", "nha", "cho", "voi", "cua", "bang", "mot", "thay", "doi", "dia")
        ]

        def _note_match_score(place: dict[str, Any]) -> int:
            if not note_tokens:
                return 0
            blob = ext._norm_ascii(
                f"{place.get('name', '')} {place.get('category', '')} {' '.join(place.get('interests') or [])} {' '.join(place.get('highlights') or [])} {place.get('tips', '')}"
            )
            return sum(1 for tok in note_tokens if tok in blob)

        prefer_indoor = eff_scenario == "WEATHER_RAIN" or required_env == "INDOOR"
        if prefer_indoor:
            ai_cands.sort(
                key=lambda p: (
                    0 if (p.get("environment") == "INDOOR" and _is_open_for_any_slot(p))
                    else (1 if p.get("environment") == "INDOOR" else (2 if _is_open_for_any_slot(p) else 3)),
                    -_note_match_score(p),
                    p.get("distance_km") or 99.0,
                )
            )
        else:
            ai_cands.sort(
                key=lambda p: (
                    0 if _is_open_for_any_slot(p) else 1,
                    0 if (required_env and p.get("environment") == required_env) else 1,
                    -_note_match_score(p),
                    p.get("distance_km") or 99.0,
                )
            )

        ai_proposal, ai_meta = ai_planner.propose_replan_with_ai(
            destination_name=trip.get("destination_name") or dest_id,
            travel_group=trip.get("travel_group") or "SOLO",
            scenario=raw_scenario,
            delay_minutes=delay_minutes,
            target_item_id=target_item_id,
            user_note=user_note,
            day_items=items,
            candidates=ai_cands,
            required_categories=sorted(required_cats) if required_cats else None,
            required_environment=required_env or ("INDOOR" if eff_scenario == "WEATHER_RAIN" else ""),
        )
        if ai_proposal and isinstance(ai_proposal.get("options"), list):
            ai_options = _materialize_ai_replan_options(
                ai_proposal=ai_proposal,
                items=items,
                cand_map={p["place_id"]: p for p in ai_cands},
                stay=stay,
                transport_mode=mode,
                required_categories=required_cats,
            )
            if ai_options:
                return {
                    "scenario": eff_scenario,
                    "day_number": day_number,
                    "headline": str(ai_proposal.get("headline") or headline).strip() or headline,
                    "advice": str(ai_proposal.get("advice") or advice).strip() or advice,
                    "options": ai_options,
                    "ai_engine": f"{ai_meta.get('provider', 'openai')}:{ai_meta.get('model', 'gpt-6.2-sol')}",
                }

    if eff_scenario == "WEATHER_RAIN":
        headline = "Điều chỉnh khi trời mưa — Ưu tiên điểm trong nhà gần bạn"
        advice = "Đổi các điểm ngoài trời sắp tới sang quán cà phê, bảo tàng hoặc nhà hàng có mái che cùng khu vực."
        outdoor_target = next(
            (it for it in planned if it["item_type"] in ("SIGHTSEEING", "ACTIVITY", "CAFE") and it.get("environment") != "INDOOR"),
            next((it for it in planned if it["item_type"] not in ("STAY", "TRANSPORT")), None),
        )
        if not outdoor_target:
            raise ValueError("Các điểm còn lại trong ngày đều là điểm trong nhà.")

        t_start = to_min(outdoor_target["start_time"])
        t_end = to_min(outdoor_target["end_time"])
        allowed_rain_cats = required_cats or {"CAFE", "SIGHTSEEING", "FOOD", "EXPERIENCE"}
        rain_candidates = [
            p for p in tstore.query_places(
                user_id=user_id, destination_id=dest_id,
                lat=anchor_lat, lng=anchor_lng, radius_km=14.0, sort="distance", limit=120
            )
            if p["category"] in allowed_rain_cats
            and p["place_id"] not in used_place_ids
            and ai_planner.is_rain_friendly(p)
            and is_open_for_window(p, t_start, t_end)
        ]
        rain_candidates.sort(
            key=lambda p: (
                0 if p.get("venue_type") == "indoor" else 1,
                -ai_planner.rain_tolerance(p),
                p.get("distance_km") or 99.0,
            )
        )
        indoor_pool = rain_candidates[:40]
        if not indoor_pool:
            fallback_kind = (
                "SIGHTSEEING"
                if (required_cats and "SIGHTSEEING" in required_cats)
                else ("FOOD" if (required_cats and "FOOD" in required_cats) else "CAFE")
            )
            indoor_pool = ext.fetch_overpass_pois(anchor_lat, anchor_lng, kind=fallback_kind, destination_id=dest_id, radius_m=4000, limit=6)
            if indoor_pool:
                tstore.cache_discovered_places(indoor_pool)

        for idx, rep in enumerate(indoor_pool[:3]):
            cand_items = copy.deepcopy(items)
            pos = next(i for i, x in enumerate(cand_items) if x["item_id"] == outdoor_target["item_id"])
            cand_items[pos] = _place_to_item(rep, start_m=t_start, duration_min=outdoor_target["duration_minutes"])
            cand_items[pos]["item_id"] = outdoor_target["item_id"]
            cand_items = reflow_day_items(cand_items, stay=stay, transport_mode=mode, from_index=pos)
            options.append({
                "option_id": str(uuid4()),
                "badge": "GẦN NHẤT · TRONG NHÀ" if idx == 0 else "THAY THẾ PHÙ HỢP",
                "title": f"Đổi sang {rep['name']}",
                "summary": f"Thay '{outdoor_target['title']}' bằng không gian trong nhà cách ~{rep.get('distance_km', 2.0)} km.",
                "tradeoff": f"Giữ nhịp lịch trình ổn định, kết thúc ngày khoảng {_day_end(cand_items)}.",
                "estimated_end_time": _day_end(cand_items),
                "diff_items": [
                    {"label": "Thay đổi", "detail": f"{outdoor_target['title']} → {rep['name']}"},
                    {"label": "Khung giờ", "detail": f"{cand_items[pos]['start_time']}–{cand_items[pos]['end_time']}"},
                ],
                "highlight_place": {
                    "place_id": rep["place_id"], "name": rep["name"], "lat": rep["lat"], "lng": rep["lng"],
                },
                "proposed_items": cand_items,
            })

    elif eff_scenario == "RUNNING_LATE":
        delay = max(15, min(180, int(delay_minutes)))
        headline = f"Dời lịch +{delay} phút mà không làm rối cả ngày"
        advice = "Bạn có thể giữ đủ mọi điểm (về muộn hơn) hoặc rút gọn 1 điểm ít ưu tiên để giữ giờ nghỉ tối."

        # Option A: Shift all PLANNED items later, dropping any that miss closing time
        opt_a = copy.deepcopy(items)
        dropped_closed: list[str] = []
        for it in opt_a:
            if it.get("status") != "PLANNED" or is_return_to_stay_item(it):
                continue
            ns = to_min(it["start_time"]) + delay
            ne = ns + int(it.get("duration_minutes") or 60)
            oh = it.get("opening_hours") or {}
            if oh.get("close") and ne > open_close_minutes({"opening_hours": oh})[1] and it["item_type"] not in ("STAY", "TRANSPORT"):
                it["status"] = "SKIPPED"
                dropped_closed.append(it["title"])
            else:
                it["start_time"] = to_clock(min(to_min("22:30"), ns))
                it["end_time"] = to_clock(min(to_min("23:30"), ne))
        opt_a = reflow_day_items(opt_a, stay=stay, transport_mode=mode)
        options.append({
            "option_id": str(uuid4()),
            "badge": "GIỮ ĐẦY ĐỦ ĐIỂM",
            "title": f"Lùi các điểm sắp tới +{delay} phút",
            "summary": f"Toàn bộ lịch trình còn lại được dời thêm {delay} phút; dự kiến kết thúc lúc {_day_end(opt_a)}.",
            "tradeoff": (
                f"Tự động bỏ qua điểm đóng cửa sớm: {', '.join(dropped_closed)}."
                if dropped_closed
                else "Kết thúc ngày muộn hơn một chút nhưng vẫn giữ đủ các điểm đã chọn."
            ),
            "estimated_end_time": _day_end(opt_a),
            "diff_items": [
                {"label": "Dời giờ", "detail": f"+{delay} phút cho các điểm chưa đi"},
                {"label": "Kết thúc mới", "detail": f"{_day_end(items)} → {_day_end(opt_a)}"},
            ],
            "highlight_place": None,
            "proposed_items": opt_a,
        })

        # Option B: Drop 1 flexible optional stop so evening timing stays intact
        droppable = [it for it in planned if it["item_type"] not in ("STAY", "TRANSPORT")]
        if len(droppable) >= 2:
            victim = droppable[-1] if droppable[-1]["item_type"] != "FOOD" else droppable[-2]
            opt_b = [copy.deepcopy(it) for it in items if it["item_id"] != victim["item_id"]]
            for it in opt_b:
                if it.get("status") == "PLANNED":
                    ns = to_min(it["start_time"]) + min(delay, 45)
                    it["start_time"] = to_clock(ns)
                    it["end_time"] = to_clock(ns + int(it.get("duration_minutes") or 60))
                    break
            opt_b = reflow_day_items(opt_b, stay=stay, transport_mode=mode)
            options.append({
                "option_id": str(uuid4()),
                "badge": "KHUYẾN NGHỊ · ĐÚNG GIỜ",
                "title": f"Rút gọn '{victim['title']}' để giữ nhịp thong thả",
                "summary": f"Bỏ bớt 1 điểm linh hoạt để không phải chạy vội sau khi trễ {delay} phút.",
                "tradeoff": f"Bỏ '{victim['title']}'; giữ giờ kết thúc đẹp khoảng {_day_end(opt_b)}.",
                "estimated_end_time": _day_end(opt_b),
                "diff_items": [
                    {"label": "Rút gọn", "detail": victim["title"]},
                    {"label": "Kết thúc mới", "detail": _day_end(opt_b)},
                ],
                "highlight_place": None,
                "proposed_items": opt_b,
            })

    elif eff_scenario == "LIGHTEN_DAY":
        headline = "Tối ưu cho ngày thảnh thơi hơn"
        advice = "Cắt gọn điểm xa nhất hoặc ít khớp gu nhất và sắp xếp lại tuyến đường ngắn nhất."
        droppable = [it for it in planned if it["item_type"] not in ("STAY", "TRANSPORT")]
        if len(droppable) < 2:
            raise ValueError("Ngày này đã rất gọn, không cần rút bớt thêm.")
        ref_lat = float(stay["lat"]) if stay and stay.get("lat") is not None else float(trip["destination_lat"])
        ref_lng = float(stay["lng"]) if stay and stay.get("lng") is not None else float(trip["destination_lng"])
        farthest = max(
            droppable,
            key=lambda x: tstore.haversine_km(ref_lat, ref_lng, float(x["lat"]), float(x["lng"])) if x.get("lat") is not None else 0.0,
        )
        opt_a = [copy.deepcopy(it) for it in items if it["item_id"] != farthest["item_id"]]
        opt_a = optimize_day_route(opt_a, stay=stay, transport_mode=mode)
        options.append({
            "option_id": str(uuid4()),
            "badge": "GỌN NHẤT",
            "title": f"Bỏ điểm xa nhất ({farthest['title']}) & tối ưu đường đi",
            "summary": "Giảm thời gian di chuyển và tăng thời gian trải nghiệm tại các điểm còn lại.",
            "tradeoff": f"Bỏ '{farthest['title']}'; kết thúc ngày khoảng {_day_end(opt_a)}.",
            "estimated_end_time": _day_end(opt_a),
            "diff_items": [
                {"label": "Bỏ điểm xa", "detail": farthest["title"]},
                {"label": "Tối ưu tuyến", "detail": "Sắp lại thứ tự đường đi ngắn nhất"},
            ],
            "highlight_place": None,
            "proposed_items": opt_a,
        })

    elif eff_scenario == "NEARBY_ESSENTIAL":
        kind_labels = {
            "HOSPITAL": "Bệnh viện / Cơ sở y tế",
            "PHARMACY": "Nhà thuốc",
            "ATM": "ATM / Ngân hàng",
            "FUEL": "Trạm xăng",
            "EV_CHARGING": "Trạm sạc xe điện",
            "REPAIR": "Tiệm sửa xe / Vá vỏ",
            "REST_STOP": "Trạm dừng chân",
            "PARKING": "Bãi đậu xe",
        }
        norm_kind = essential_kind.upper() if essential_kind.upper() in kind_labels else "PHARMACY"
        headline = f"{kind_labels[norm_kind]} gần vị trí hiện tại nhất"
        advice = (
            "Trường hợp khẩn cấp y tế, hãy gọi ngay 115 (Cấp cứu) hoặc 113."
            if norm_kind == "HOSPITAL"
            else "Chèn điểm tiện ích ngay trước hoạt động tiếp theo mà không làm xáo trộn các điểm đã đi."
        )

        # Combine curated utility/corridor places + live Overpass API
        pool = []
        if norm_kind in ("HOSPITAL", "FUEL", "EV_CHARGING", "REPAIR", "REST_STOP"):
            cat_filter = "EN_ROUTE_REST" if norm_kind == "REST_STOP" else "UTILITY"
            search_radius = 25.0 if norm_kind in ("EV_CHARGING", "FUEL", "REPAIR", "REST_STOP") else 15.0
            for p in tstore.query_places(
                user_id=user_id,
                destination_id=dest_id,
                category=cat_filter,
                lat=anchor_lat,
                lng=anchor_lng,
                radius_km=search_radius,
                sort="distance",
                include_en_route=True,
                limit=30,
            ):
                pid = p["place_id"]
                tags = {str(x).lower() for x in (p.get("interests") or [])}
                is_med = p.get("subcategory") == "MEDICAL"
                is_ev = (not is_med) and ("ev_charging" in tags or pid.startswith("UT-EV"))
                is_fix = (not is_med) and ("rescue" in tags or pid.startswith("UT-FIX"))
                is_fuel = (not is_med) and ("fuel" in tags or pid.startswith("UT-FUEL"))
                if (
                    (norm_kind == "HOSPITAL" and is_med)
                    or (norm_kind == "EV_CHARGING" and is_ev)
                    or (norm_kind == "REPAIR" and is_fix)
                    or (norm_kind == "FUEL" and is_fuel)
                    or (norm_kind == "REST_STOP" and p["category"] == "EN_ROUTE_REST")
                ):
                    pool.append(p)
        if len(pool) < 3 and norm_kind in ("HOSPITAL", "PHARMACY", "ATM", "FUEL", "PARKING"):
            live = ext.fetch_overpass_pois(anchor_lat, anchor_lng, kind=norm_kind, destination_id=dest_id, radius_m=5000, limit=5)
            if live:
                tstore.cache_discovered_places(live)
            existing_names = {x["name"].lower() for x in pool}
            pool.extend([p for p in live if p["name"].lower() not in existing_names])
        if not pool:
            raise ValueError(f"Hiện chưa tìm thấy {kind_labels[norm_kind].lower()} trong khu vực gần bạn. Hãy mở Google Maps để tìm trực tiếp.")

        first_planned_pos = next(i for i, x in enumerate(items) if x.get("status") == "PLANNED")
        insert_start = to_min(items[first_planned_pos]["start_time"])
        for idx, ess in enumerate(pool[:2]):
            cand_items = copy.deepcopy(items)
            new_stop = _place_to_item(ess, start_m=insert_start, duration_min=25, item_type_override="ACTIVITY")
            cand_items.insert(first_planned_pos, new_stop)
            cand_items = reflow_day_items(cand_items, stay=stay, transport_mode=mode)
            options.append({
                "option_id": str(uuid4()),
                "badge": "GẦN NHẤT" if idx == 0 else "DỰ PHÒNG",
                "title": f"Ghé {ess['name']}",
                "summary": f"Cách vị trí hiện tại khoảng {ess.get('distance_km', 1.5)} km · {ess.get('address', '')}.",
                "tradeoff": f"Thêm điểm dừng ~25 phút, kết thúc ngày khoảng {_day_end(cand_items)}.",
                "estimated_end_time": _day_end(cand_items),
                "diff_items": [
                    {"label": "Chèn điểm tiện ích", "detail": f"{ess['name']} ({new_stop['start_time']}–{new_stop['end_time']})"},
                ],
                "highlight_place": {
                    "place_id": ess["place_id"], "name": ess["name"], "lat": ess["lat"], "lng": ess["lng"],
                },
                "proposed_items": cand_items,
            })

    else:  # SWAP_PLACE
        target = (
            next((it for it in planned if it["item_id"] == target_item_id), None)
            if target_item_id
            else next((it for it in planned if it["item_type"] not in ("STAY", "TRANSPORT")), planned[0])
        )
        if not target or target["item_type"] in ("STAY", "TRANSPORT", "NOTE"):
            raise ValueError("Không tìm thấy điểm dừng phù hợp để đổi.")
        headline = f"Đổi điểm thay thế gần '{target['title']}'"
        advice = "Các gợi ý đều đang mở cửa trong khung giờ này và nằm gần tuyến đi của bạn."

        if required_cats:
            want_cats = sorted(required_cats)
            primary_kind = (
                "SIGHTSEEING" if "SIGHTSEEING" in required_cats
                else ("EXPERIENCE" if "EXPERIENCE" in required_cats else ("CAFE" if "CAFE" in required_cats else "FOOD"))
            )
        else:
            primary_kind = "CAFE" if target["item_type"] == "CAFE" else ("FOOD" if target["item_type"] == "FOOD" else "SIGHTSEEING")
            want_cats = ["SIGHTSEEING", "EXPERIENCE"] if primary_kind == "SIGHTSEEING" else [primary_kind]

        t_start = to_min(target["start_time"])
        t_end = to_min(target["end_time"])
        t_lat = float(target["lat"]) if target.get("lat") is not None else anchor_lat
        t_lng = float(target["lng"]) if target.get("lng") is not None else anchor_lng

        alts: list[dict[str, Any]] = []
        seen_alt_ids: set[str] = set()
        for wc in want_cats:
            for p in tstore.query_places(
                user_id=user_id, destination_id=dest_id, category=wc,
                lat=t_lat, lng=t_lng, radius_km=18.0, sort="distance", limit=30
            ):
                if (
                    p["place_id"] not in used_place_ids
                    and p["place_id"] not in seen_alt_ids
                    and is_open_for_window(p, t_start, t_end)
                    and not (ai_planner.is_nightlife_bar(p) and t_start < to_min("20:30"))
                ):
                    seen_alt_ids.add(p["place_id"])
                    alts.append(p)
        alts.sort(key=lambda p: p.get("distance_km") or 99.0)
        if not alts:
            alts = ext.fetch_overpass_pois(t_lat, t_lng, kind=primary_kind, destination_id=dest_id, radius_m=5000, limit=5)
            if alts:
                tstore.cache_discovered_places(alts)
        if not alts:
            raise ValueError("Chưa tìm thấy điểm thay thế mở cửa gần khung giờ này.")

        for idx, rep in enumerate(alts[:3]):
            cand_items = copy.deepcopy(items)
            pos = next(i for i, x in enumerate(cand_items) if x["item_id"] == target["item_id"])
            cand_items[pos] = _place_to_item(rep, start_m=t_start, duration_min=target["duration_minutes"])
            cand_items[pos]["item_id"] = target["item_id"]
            try:
                cand_items = reflow_day_items(cand_items, stay=stay, transport_mode=mode, from_index=pos)
            except ScheduleConflict:
                continue
            options.append({
                "option_id": str(uuid4()),
                "badge": "ĐỀ XUẤT HÀNG ĐẦU" if idx == 0 else "LỰA CHỌN KHÁC",
                "title": f"Đổi sang {rep['name']}",
                "summary": f"★ {rep['rating']} · Cách điểm cũ ~{rep.get('distance_km', 1.8)} km · {rep.get('address', '')}.",
                "tradeoff": f"Giữ nguyên khung giờ {cand_items[pos]['start_time']}–{cand_items[pos]['end_time']}.",
                "estimated_end_time": _day_end(cand_items),
                "diff_items": [
                    {"label": "Đổi địa điểm", "detail": f"{target['title']} → {rep['name']}"},
                    {"label": "Khung giờ", "detail": f"{cand_items[pos]['start_time']}–{cand_items[pos]['end_time']}"},
                ],
                "highlight_place": {
                    "place_id": rep["place_id"], "name": rep["name"], "lat": rep["lat"], "lng": rep["lng"],
                },
                "proposed_items": cand_items,
            })

    return {
        "scenario": eff_scenario,
        "day_number": day_number,
        "headline": headline,
        "advice": advice,
        "options": options,
    }
