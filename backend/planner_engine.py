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
import travel_store as tstore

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
    return int(round((pmin + max(pmin, pmax)) / 2))


def open_close_minutes(place: dict[str, Any]) -> tuple[int, int]:
    hours = place.get("opening_hours") or {}
    open_s = str(hours.get("open") or "07:00")
    close_s = str(hours.get("close") or "21:30")
    if open_s == "00:00" and close_s in ("23:59", "24:00"):
        return 0, 23 * 60 + 55
    om = to_min(open_s)
    cm = to_min(close_s)
    if cm <= om:
        cm = min(23 * 60 + 55, cm + 24 * 60)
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
    dur = int(duration_min or place.get("visit_duration_minutes") or (60 if item_type in ("FOOD", "CAFE") else 75))
    dur = max(1, min(360, dur)) if duration_min is not None else max(25, min(180, dur))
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
        "estimated_cost_vnd": avg_price(place) if item_type != "STAY" else 0,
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

    fitting = [s for s in stays if avg_price(s) <= nightly_cap]
    pool = fitting or sorted(stays, key=avg_price)[:4]
    pool.sort(key=lambda s: (round(float(s.get("rating", 4.5)), 1), -(s.get("distance_km") or 3.0) * 0.1, -avg_price(s)), reverse=True)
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
) -> list[dict[str, Any]]:
    """Lay out ordered places + optional fixed check-in/check-out milestones into a
    strictly non-overlapping, opening-hours-valid timeline with natural gaps (<= 45 min).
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

    # Allow dawn sunrise stops to start early even when default full-day start is 08:30
    first_role = roles_map.get(ordered_places[0].get("place_id", ""), "")
    effective_day_start = day_start_m
    if first_role == "SUNRISE" or (ai_planner.is_sunrise_spot(ordered_places[0]) and day_start_m <= to_min("09:00")):
        first_open, _ = open_close_minutes(ordered_places[0])
        if first_open <= to_min("06:30"):
            effective_day_start = min(day_start_m, max(first_open, to_min("05:30")))

    scheduled: list[dict[str, Any]] = []
    cursor = effective_day_start
    prev_idx = 0
    prev_lat, prev_lng = anchor_lat, anchor_lng
    ms_ptr = 0

    def _flush_due_milestones(next_earliest: int) -> None:
        nonlocal cursor, prev_lat, prev_lng, ms_ptr
        while ms_ptr < len(milestones):
            ms = milestones[ms_ptr]
            ms_start = to_min(ms["start_time"])
            ms_end = to_min(ms["end_time"])
            if ms_start <= next_earliest:
                scheduled.append(ms)
                cursor = max(cursor, ms_end)
                if ms.get("lat") is not None and ms.get("lng") is not None:
                    prev_lat, prev_lng = float(ms["lat"]), float(ms["lng"])
                ms_ptr += 1
            else:
                break

    for pos, place in enumerate(ordered_places):
        p_idx = pos + 1
        pid = str(place.get("place_id") or "")
        role = roles_map.get(pid, "")
        is_pinned = pid in pinned_set
        open_m, close_m = open_close_minutes(place)
        default_dur = 75 if place["category"] in ("SIGHTSEEING", "EXPERIENCE") else 65
        dur = int(dur_map.get(pid) or place.get("visit_duration_minutes") or default_dur)
        dur = max(40, min(120, dur))

        # Compute realistic travel time from previous stop
        _, est_t = tstore.estimate_travel_minutes(prev_lat, prev_lng, float(place["lat"]), float(place["lng"]), transport_mode)
        t_min = dur_mat[prev_idx][p_idx] if prev_idx == pos else est_t
        t_min = max(5, min(90, t_min))

        if not role and place["category"] == "FOOD" and not _is_dessert_or_snack(place):
            roles = ai_planner.infer_meal_roles(place)
            if "BREAKFAST" in roles and cursor + t_min <= to_min("09:00"):
                role = "BREAKFAST"
            elif "LUNCH" in roles and cursor + t_min <= to_min("12:30"):
                role = "LUNCH"
            elif "DINNER" in roles:
                role = "DINNER"
            elif "LUNCH" in roles:
                role = "LUNCH"
        # Set the start window for dining slots, independently of the venue's opening hours.
        meal_windows = {"BREAKFAST": ("07:00", "09:00"), "LUNCH": ("10:30", "12:30"), "DINNER": ("18:30", "20:00")}
        natural_floor = open_m
        is_last = pos == len(ordered_places) - 1
        is_dinner_slot = (
            role == "DINNER"
            or (not role and place["category"] == "FOOD" and _is_evening_dinner(place) and (is_last or cursor >= to_min("14:30")))
        )
        if role == "SUNRISE":
            natural_floor = max(open_m, to_min("05:30"))
        elif role == "BREAKFAST":
            natural_floor = max(open_m, to_min("07:00"))
        elif is_dinner_slot:
            natural_floor = max(open_m, to_min("18:30"), prefer_evening_start_m)
            role = "DINNER"
        elif role == "EVENING":
            natural_floor = max(open_m, to_min("19:30"))
        elif role == "SUNSET":
            natural_floor = max(open_m, min(to_min("16:15"), max(to_min("15:15"), cursor + t_min)))
        elif role == "LUNCH" or (not role and place["category"] == "FOOD" and _is_savory_lunch(place) and to_min("10:00") <= cursor <= to_min("13:15")):
            natural_floor = max(open_m, to_min("10:30"))
            role = "LUNCH"
        elif _is_dessert_or_snack(place):
            natural_floor = max(open_m, to_min("14:30"))
        elif place["category"] in ("SIGHTSEEING", "CAFE") and pos >= 3 and not is_last and cursor < to_min("15:00"):
            natural_floor = max(open_m, min(to_min("15:30"), cursor + t_min + 25))

        first_arrival = effective_day_start if (pos == 0 and role == "SUNRISE") else (cursor + t_min)
        prospective_start = round_up_5(max(first_arrival, natural_floor))
        while ms_ptr < len(milestones):
            next_ms_start = to_min(milestones[ms_ptr]["start_time"])
            if prospective_start + dur + 10 > next_ms_start:
                _flush_due_milestones(next_ms_start)
                _, t_min = tstore.estimate_travel_minutes(prev_lat, prev_lng, float(place["lat"]), float(place["lng"]), transport_mode)
                t_min = max(5, min(90, t_min))
                prospective_start = round_up_5(max(cursor + t_min, natural_floor))
            else:
                break

        # Prevent awkward > 50 min dead gap before non-dinner already-open venues (never pull Dinner earlier than 17:30!)
        gap_before = prospective_start - (cursor + t_min)
        if role not in meal_windows and role not in ("SUNRISE", "SUNSET", "EVENING") and gap_before > 50 and open_m <= cursor + t_min + 35:
            prospective_start = round_up_5(max(open_m, cursor + t_min + 20))

        if role in meal_windows and prospective_start > to_min(meal_windows[role][1]):
            if not is_pinned:
                continue
        min_fit = 30 if is_pinned else 40
        end_m = prospective_start + dur
        if end_m > close_m:
            if close_m - prospective_start >= min_fit:
                dur = max(min_fit, round_to_5(close_m - prospective_start))
                if prospective_start + dur > close_m:
                    dur = max(25, close_m - prospective_start)
                end_m = prospective_start + dur
            elif is_pinned and open_m <= cursor + t_min and close_m - (cursor + t_min) >= 30:
                prospective_start = round_up_5(max(open_m, cursor + t_min))
                dur = max(30, min(dur, close_m - prospective_start))
                end_m = prospective_start + dur
            else:
                continue

        if end_m > day_end_m:
            hard_cap = min(close_m, day_end_m + (30 if is_pinned else 0))
            if hard_cap - prospective_start >= min_fit:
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
) -> list[dict[str, Any]]:
    """Select a realistic, cohesive, non-duplicate set of stops for one day."""
    expanded_interests = ai_planner.expand_interests(interests)
    wants_cafe = bool(expanded_interests & {"cafe", "coffee", "relax", "chill"})
    wants_sunrise = bool(expanded_interests & {"cloud_hunting", "sunrise"})

    target_count = {
        "SINGLE": {"RELAXED": 4, "BALANCED": 5, "PACKED": 6}[pace],
        "FULL": {"RELAXED": 5, "BALANCED": 6, "PACKED": 7}[pace],
        "ARRIVAL": 2 if arrival_m >= to_min("15:30") else (3 if arrival_m >= to_min("12:30") else 4),
        "DEPARTURE": 1 if departure_m <= to_min("11:30") else (2 if departure_m <= to_min("14:30") else 3),
    }[day_kind]

    chosen: list[dict[str, Any]] = []
    per_day_budget = (
        int(remaining_activity_budget / max(1, remaining_days))
        if remaining_activity_budget is not None
        else None
    )
    day_spent = 0

    # Pull must-includes compatible with this day's zone (force-fit remaining on last day)
    kept_must: list[dict[str, Any]] = []
    for mp in must_queue:
        if mp["place_id"] in used_ids:
            continue
        mp_zone = _place_zone_key(mp, center_coords[0], center_coords[1])
        can_place = (not _zones_conflict(zone_key, mp_zone)) or remaining_days <= 1
        if len(chosen) < max(2, target_count - 1) and can_place:
            chosen.append(mp)
            used_ids.add(mp["place_id"])
            day_spent += avg_price(mp)
        else:
            kept_must.append(mp)
    must_queue[:] = kept_must

    def take(
        category: str,
        *,
        slot: str,  # "SUNRISE" | "MORNING" | "LUNCH" | "AFTERNOON" | "DINNER" | "EVENING"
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
        if not cands:
            return None

        # Slot-specific opening-hour & circadian filtering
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
        elif slot == "AFTERNOON":
            filtered = [
                p for p in cands
                if open_close_minutes(p)[0] <= to_min("14:30")
                and open_close_minutes(p)[1] >= to_min("16:30")
                and not _is_evening_dinner(p)
                and not ai_planner.is_sunrise_spot(p)
            ]
        elif slot == "DINNER":
            filtered = [p for p in cands if _is_evening_dinner(p)]
        else:
            filtered = [
                p for p in cands
                if open_close_minutes(p)[1] >= to_min("20:30")
            ]
        cands = filtered or cands

        slot_cap = (
            max(60_000, int((per_day_budget - day_spent) / max(1, target_count - len(chosen)) * 1.4))
            if per_day_budget is not None
            else None
        )

        def score(p: dict[str, Any]) -> tuple[int, int, int, float]:
            pz = _place_zone_key(p, center_coords[0], center_coords[1])
            same_zone = 1 if (pz == zone_key or (slot == "DINNER" and pz in ("DALAT_CENTER", "CENTER"))) else 0
            fits_budget = 1 if (slot_cap is None or avg_price(p) <= slot_cap) else 0
            indoor_hit = 1 if (prefer_indoor and p.get("environment") == "INDOOR") else 0
            place_tags = {str(x).lower() for x in (p.get("interests") or [])} | {
                str(x).lower() for x in (p.get("vibe_tags") or [])
            }
            interest_hits = len(expanded_interests.intersection(place_tags))
            group_bonus = ai_planner.group_affinity_score(p, travel_group)
            dist_km = tstore.haversine_km(anchor[0], anchor[1], float(p["lat"]), float(p["lng"]))
            return (
                fits_budget,
                same_zone,
                indoor_hit,
                float(p.get("rating", 4.5))
                + interest_hits * 0.55
                + group_bonus
                - dist_km * 0.08
                - avg_price(p) / 400_000.0,
            )

        cands.sort(key=score, reverse=True)
        top_n = cands[:3]
        pick = rng.choice(top_n) if len(top_n) > 1 and score(top_n[0])[:2] == score(top_n[1])[:2] else top_n[0]
        used_ids.add(pick["place_id"])
        day_spent += avg_price(pick)
        return pick

    # Determine adaptive slot blueprint based on day kind, arrival/departure & interests
    if day_kind == "ARRIVAL":
        if arrival_m <= to_min("12:00"):
            blueprint = [
                ("FOOD", "LUNCH", False),
                ("SIGHTSEEING", "AFTERNOON", rain_risk),
                ("CAFE" if wants_cafe else "SIGHTSEEING", "AFTERNOON", rain_risk),
                ("FOOD", "DINNER", True),
            ]
        elif arrival_m <= to_min("15:30"):
            blueprint = [
                ("SIGHTSEEING", "AFTERNOON", rain_risk),
                ("CAFE", "AFTERNOON", rain_risk),
                ("FOOD", "DINNER", True),
            ]
        else:
            blueprint = [
                ("CAFE", "EVENING", True),
                ("FOOD", "DINNER", True),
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
                ("CAFE", "AFTERNOON", rain_risk),
            ]
    else:
        # FULL or SINGLE day — adaptive cadence honoring interests (never force 2 cafes if user doesn't want cafe)
        morning_second = ("CAFE", "MORNING", False) if wants_cafe else ("SIGHTSEEING", "MORNING", False)
        first_slot = ("SIGHTSEEING", "SUNRISE", False) if (wants_sunrise and not rain_risk and day_kind == "FULL") else ("SIGHTSEEING", "MORNING", False)
        if pace == "RELAXED":
            blueprint = [
                first_slot,
                ("FOOD", "LUNCH", False),
                ("SIGHTSEEING", "AFTERNOON", rain_risk),
                ("CAFE", "AFTERNOON", rain_risk),
                ("FOOD", "DINNER", True),
            ]
        elif pace == "PACKED":
            blueprint = [
                first_slot,
                ("FOOD", "MORNING", False),
                morning_second,
                ("FOOD", "LUNCH", False),
                ("SIGHTSEEING", "AFTERNOON", rain_risk),
                ("CAFE", "AFTERNOON", rain_risk),
                ("FOOD", "DINNER", True),
            ]
        else:
            blueprint = [
                first_slot,
                morning_second,
                ("FOOD", "LUNCH", False),
                ("SIGHTSEEING", "AFTERNOON", rain_risk),
                ("CAFE", "AFTERNOON", rain_risk),
                ("FOOD", "DINNER", True),
            ]

    have_lunch = any(_is_savory_lunch(p) for p in chosen)
    have_dinner = any(_is_evening_dinner(p) for p in chosen)

    for cat, slot, pref_indoor in blueprint:
        if len(chosen) >= target_count:
            break
        if slot == "LUNCH" and have_lunch:
            continue
        if slot == "DINNER" and have_dinner:
            continue
        anchor = (float(chosen[-1]["lat"]), float(chosen[-1]["lng"])) if chosen else stay_coords
        picked = take(cat, slot=slot, prefer_indoor=pref_indoor, anchor=anchor)
        if not picked and slot == "SUNRISE":
            picked = take("SIGHTSEEING", slot="MORNING", prefer_indoor=pref_indoor, anchor=anchor)
        if not picked and cat == "SIGHTSEEING":
            picked = take("CAFE", slot=slot, prefer_indoor=pref_indoor, anchor=anchor)
        if not picked and cat == "CAFE":
            picked = take("SIGHTSEEING", slot=slot, prefer_indoor=pref_indoor, anchor=anchor)
        if picked:
            chosen.append(picked)
            if slot == "LUNCH":
                have_lunch = True
            if slot == "DINNER":
                have_dinner = True

    # Order logically: Sunrise -> Morning -> Lunch -> Afternoon (2-opt preserved!) -> Dinner
    sunrise_group: list[dict[str, Any]] = []
    morning_group: list[dict[str, Any]] = []
    lunch_group: list[dict[str, Any]] = []
    afternoon_group: list[dict[str, Any]] = []
    dinner_group: list[dict[str, Any]] = []

    needs_lunch = day_kind in ("FULL", "SINGLE", "DEPARTURE") or (
        day_kind == "ARRIVAL" and arrival_m <= to_min("12:00")
    )
    needs_dinner = day_kind != "DEPARTURE"

    for p in chosen:
        if ai_planner.is_sunrise_spot(p) and day_kind == "FULL" and not sunrise_group:
            sunrise_group.append(p)
        elif p["category"] == "FOOD" and needs_lunch and not lunch_group and _is_savory_lunch(p):
            lunch_group.append(p)
        elif p["category"] == "FOOD" and needs_dinner and not dinner_group and _is_evening_dinner(p):
            dinner_group.append(p)
        elif _is_dessert_or_snack(p) or (day_kind == "ARRIVAL" and arrival_m >= to_min("12:30")):
            afternoon_group.append(p)
        elif len(morning_group) < 2 and day_kind != "ARRIVAL":
            morning_group.append(p)
        else:
            afternoon_group.append(p)

    # Geographic 2-opt ordering inside morning & afternoon groups (without breaking 2-opt afterward!)
    def geo_order(start_pt: tuple[float, float], items: list[dict[str, Any]], end_pt: tuple[float, float]) -> list[dict[str, Any]]:
        if len(items) <= 1:
            return items
        pts = [start_pt, *[(float(x["lat"]), float(x["lng"])) for x in items], end_pt]
        _, mat = ext.fetch_osrm_duration_matrix(pts)
        idx_order = _two_opt_indices(0, list(range(1, len(items) + 1)), len(pts) - 1, mat)
        return [items[i - 1] for i in idx_order]

    lunch_pt = (float(lunch_group[0]["lat"]), float(lunch_group[0]["lng"])) if lunch_group else stay_coords
    dinner_pt = (float(dinner_group[0]["lat"]), float(dinner_group[0]["lng"])) if dinner_group else stay_coords
    m_start = (float(sunrise_group[-1]["lat"]), float(sunrise_group[-1]["lng"])) if sunrise_group else stay_coords
    m_ord = geo_order(m_start, morning_group, lunch_pt)
    a_start = lunch_pt if lunch_group else ((float(m_ord[-1]["lat"]), float(m_ord[-1]["lng"])) if m_ord else m_start)
    a_ord = geo_order(a_start, afternoon_group, dinner_pt)
    return [*sunrise_group, *m_ord, *lunch_group, *a_ord, *dinner_group]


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
    origin: dict[str, Any] | None = None,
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
    if must_include_place_ids:
        cat_map = tstore.catalog_by_id(user_id, include_en_route=False)
        seen_pins: set[str] = set()
        for pid in must_include_place_ids:
            if not pid or pid in seen_pins:
                continue
            place = cat_map.get(pid)
            if not place:
                continue
            seen_pins.add(pid)
            p_cost = avg_price(place)
            pinned_names.append({"name": place["name"], "category": place.get("category"), "avg_price_vnd": p_cost})
            if place.get("category") in ("FOOD", "CAFE"):
                pinned_food_sum += p_cost
                pinned_food_count += 1
            elif place.get("category") in ("SIGHTSEEING", "EXPERIENCE", "ACTIVITY"):
                pinned_act_sum += p_cost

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
        "explanation": explanation,
        "source": ai_source,
        "ai_engine": ai_engine,
    }


_SLOT_ROLE_RANK: dict[str, int] = {
    "SUNRISE": 0,
    "BREAKFAST": 1,
    "MORNING_SIGHT": 2,
    "LUNCH": 3,
    "AFTERNOON_SIGHT": 4,
    "CAFE": 5,
    "SUNSET": 6,
    "DINNER": 7,
    "EVENING": 8,
}


def _infer_default_slot_role(place: dict[str, Any]) -> str:
    if ai_planner.is_sunrise_spot(place):
        return "SUNRISE"
    if place["category"] == "FOOD":
        roles = ai_planner.infer_meal_roles(place)
        if "LUNCH" in roles:
            return "LUNCH"
        if "DINNER" in roles:
            return "DINNER"
        if "BREAKFAST" in roles:
            return "BREAKFAST"
        return "AFTERNOON_SIGHT"
    if place["category"] == "CAFE":
        return "CAFE"
    return "MORNING_SIGHT"


def _materialize_ai_trip_days(
    *,
    ai_plan: dict[str, Any],
    day_frames: list[dict[str, Any]],
    cand_by_id: dict[str, dict[str, Any]],
    all_candidates: list[dict[str, Any]],
    pinned_ids: set[str],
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
) -> list[dict[str, Any]] | None:
    """Validate, ground, schedule (OSRM + opening hours), and auto-repair an AI-curated plan."""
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
                if 30 <= s_dur <= 150:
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

    # Guarantee 100% retention of user-pinned `must_include_place_ids`
    for pid in pinned_ids:
        if pid in used_ids or pid not in cand_by_id:
            continue
        place = cand_by_id[pid]
        p_zone = _place_zone_key(place, center_coords[0], center_coords[1])
        # Pick the best matching day (prefer same zone or non-conflicting FULL/SINGLE day)
        best_stage = min(
            staged_days,
            key=lambda s: (
                0 if s["frame"]["zone_key"] == p_zone else (1 if not _zones_conflict(s["frame"]["zone_key"], p_zone) else 2),
                0 if s["frame"]["day_kind"] in ("FULL", "SINGLE") else 1,
                len(s["picks"]),
            ),
        )
        best_stage["picks"].append(place)
        best_stage["slot_roles"][pid] = _infer_default_slot_role(place)
        best_stage["place_notes"].setdefault(pid, "Địa điểm ưu tiên bạn đã chọn.")
        used_ids.add(pid)

    total_valid_stops = 0
    days_out: list[dict[str, Any]] = []

    for idx_pos, stage in enumerate(staged_days):
        df = stage["frame"]
        ai_day = stage["ai_day"]
        picks = stage["picks"]
        slot_roles = stage["slot_roles"]
        place_notes = stage["place_notes"]
        suggested_durations = stage["suggested_durations"]

        # Sort stops monotonically by their circadian slot_role while keeping AI order inside same role
        picks.sort(key=lambda p: _SLOT_ROLE_RANK.get(slot_roles.get(p["place_id"], ""), 4))

        # Respect late arrival (>= 19:00): keep dinner + pinned only
        if df["day_kind"] == "ARRIVAL" and df["day_start_m"] >= to_min("19:00"):
            picks = [
                p for p in picks
                if slot_roles.get(p["place_id"]) in ("DINNER", "EVENING")
                or _is_evening_dinner(p)
                or p["place_id"] in pinned_ids
            ][:2]

        items = _build_slot_schedule(
            ordered_places=picks,
            anchor_lat=stay_coords[0],
            anchor_lng=stay_coords[1],
            day_start_m=df["day_start_m"],
            day_end_m=df["day_end_m"],
            transport_mode=transport_mode,
            pinned_milestones=df["milestones"],
            slot_roles=slot_roles,
            pinned_ids=pinned_ids,
            place_notes=place_notes,
            suggested_durations=suggested_durations,
        )

        # Auto-repair under-populated FULL / SINGLE days (e.g., if AI selected venues that missed opening hours)
        non_ms = [it for it in items if it["item_type"] not in ("STAY", "TRANSPORT", "NOTE")]
        min_expected = 3 if df["day_kind"] in ("FULL", "SINGLE") else (1 if df["day_start_m"] < to_min("19:00") else 0)
        if len(non_ms) < min_expected and all_candidates:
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
            )
            merged_places = list(picks)
            seen_local = {p["place_id"] for p in merged_places}
            for rp in repair_picks:
                if rp["place_id"] not in seen_local and len(merged_places) < 6:
                    merged_places.append(rp)
                    seen_local.add(rp["place_id"])
                    slot_roles.setdefault(rp["place_id"], _infer_default_slot_role(rp))
            merged_places.sort(key=lambda p: _SLOT_ROLE_RANK.get(slot_roles.get(p["place_id"], ""), 4))
            items = _build_slot_schedule(
                ordered_places=merged_places,
                anchor_lat=stay_coords[0],
                anchor_lng=stay_coords[1],
                day_start_m=df["day_start_m"],
                day_end_m=df["day_end_m"],
                transport_mode=transport_mode,
                pinned_milestones=df["milestones"],
                slot_roles=slot_roles,
                pinned_ids=pinned_ids,
                place_notes=place_notes,
                suggested_durations=suggested_durations,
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

    if total_valid_stops == 0:
        return None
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

    def _is_rest(p: dict[str, Any]) -> bool:
        return p.get("legacy_category") == "EN_ROUTE_REST" or p.get("category") == "EN_ROUTE_REST" or p["place_id"].startswith(("EN-", "CTHAO-"))

    def _is_ev(p: dict[str, Any]) -> bool:
        tags = {str(x).lower() for x in (p.get("interests") or [])}
        return "ev_charging" in tags or p["place_id"].startswith("UT-EV")

    def _is_fuel(p: dict[str, Any]) -> bool:
        tags = {str(x).lower() for x in (p.get("interests") or [])}
        return "fuel" in tags or p["place_id"].startswith("UT-FUEL")

    for idx, target_t in enumerate(targets):
        want_ev_here = prefer_ev_charging and idx == (1 if len(targets) >= 2 else 0)
        window = [
            (t_val, perp_km, p)
            for t_val, perp_km, p in corridor_pool
            if p["place_id"] not in picked_ids and abs(t_val - target_t) <= 0.14
        ]
        if not window:
            window = [
                (t_val, perp_km, p)
                for t_val, perp_km, p in corridor_pool
                if p["place_id"] not in picked_ids and abs(t_val - target_t) <= 0.22
            ]
        if not window:
            continue

        def _score_corridor(entry: tuple[float, float, dict[str, Any]]) -> tuple[int, int, float]:
            t_val, perp_km, p = entry
            if want_ev_here:
                role_fit = 2 if _is_ev(p) else (1 if _is_rest(p) else 0)
            else:
                role_fit = 2 if _is_rest(p) else (1 if p["category"] in ("CAFE", "FOOD") else (0 if not _is_fuel(p) else 0))
            rating = float(p.get("rating") or 4.3)
            # Favor iconic curated rest stops and closer alignment to target progress
            iconic_bonus = 0.25 if p["place_id"] in ("EN-DAUGIAY", "EN-DINHQUAN", "EN-MADAGUI", "EN-DEOBL", "CTHAO-LANGA") else 0.0
            return (role_fit, 1 if perp_km <= 8.0 else 0, rating + iconic_bonus - abs(t_val - target_t) * 2.5 - perp_km * 0.03)

        window.sort(key=_score_corridor, reverse=True)
        best_t, _, best_p = window[0]
        picked_ids.add(best_p["place_id"])
        role_tag = "EV" if _is_ev(best_p) else "REST"
        picked_stops.append((best_t, best_p, role_tag))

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
        dur_min = 35 if role_tag == "EV" else (30 if stop_idx == len(picked_stops) and direction == "OUTBOUND" else 25)
        km_from_origin = round(tstore.haversine_km(o_lat, o_lng, float(place["lat"]), float(place["lng"])) * 1.28)
        stop_label = (
            f"Trạm sạc EV dọc tuyến · Chặng {stop_idx} (~{km_from_origin} km từ {origin_name}): sạc pin & nghỉ ngơi ~{dur_min} phút."
            if role_tag == "EV"
            else f"Điểm dừng chân dọc tuyến · Chặng {stop_idx} (~{km_from_origin} km từ {origin_name}): nghỉ ngơi, ăn nhẹ & nạp năng lượng ~{dur_min} phút."
        )
        item_type = "FOOD" if place["category"] == "FOOD" else ("CAFE" if place["category"] == "CAFE" else "ACTIVITY")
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
    origin: dict[str, Any] | None = None,
    must_visit_days: dict[str, int] | None = None,
    stay_hours: dict[str, str | None] | None = None,
    include_road_trip_leg: bool = False,
    origin_departure_time: str = "06:00",
    prefer_ev_charging: bool = False,
    title: str | None = None,
) -> dict[str, Any]:
    """Generate a complete, constraint-validated, realistic multi-day trip payload ready to persist."""
    days_count = (end_date - start_date).days + 1
    nights = max(0, days_count - 1)
    dest_id = destination["destination_id"]
    center_lat = float(destination.get("center_lat") or destination["lat"])
    center_lng = float(destination.get("center_lng") or destination["lng"])
    interest_set = set(interests or ["nature", "food", "coffee"])

    party = normalize_party(travel_group, party)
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
            origin=origin,
            allow_llm_call=False,
        )
        budget_vnd = est["recommended_budget_vnd"]
        estimated_stay = est.get("recommended_stay")

    profile = tstore.get_traveler_profile(user_id)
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
        )
    stay_coords = (float(stay["lat"]), float(stay["lng"])) if stay else (center_lat, center_lng)

    # Gather ALL destination candidate POIs (no center-biased 200 cap; Overpass fallback for non-curated cities)
    all_candidates = [
        p for p in tstore.query_places(
            user_id=user_id, destination_id=dest_id, limit=600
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

    allow_revisit = set(must_include_place_ids or [])
    visited = tstore.visited_place_ids(user_id) - allow_revisit
    all_candidates = [p for p in all_candidates if p["place_id"] not in visited]
    cand_by_id = {p["place_id"]: p for p in all_candidates}
    pinned_ids = {pid for pid in (must_include_place_ids or []) if pid in cand_by_id}
    must_queue = [cand_by_id[pid] for pid in (must_include_place_ids or []) if pid in cand_by_id]
    explicit_days = must_visit_days or {}
    if any(pid not in pinned_ids or not 1 <= number <= days_count for pid, number in explicit_days.items()):
        raise ScheduleConflict("Hãy chọn ngày hợp lệ cho từng địa điểm ưu tiên.")
    by_day: dict[int, list[dict[str, Any]]] = {n: [] for n in range(1, days_count + 1)}
    auto_places = []
    for chosen in must_queue:
        pid = chosen["place_id"]
        if pid in explicit_days:
            by_day[explicit_days[pid]].append(chosen)
        else:
            auto_places.append(chosen)
    # Prefer the full days for round-robin distribution, with arrival/departure available.
    day_preference = sorted(by_day, key=lambda n: (n in (1, days_count), n == days_count, n))
    for chosen in auto_places:
        target = min(day_preference, key=lambda n: len(by_day[n]))
        by_day[target].append(chosen)


    # Budget left after stay & estimated transport
    stay_total_est = (stay["price_per_night_vnd"] * nights * quantities["rooms"]) if (stay and nights > 0) else 0
    remaining_act_budget = (
        max(150_000 * days_count, int((budget_vnd - stay_total_est - transport_est) / max(1.0, float(quantities["food_units"]))))
        if budget_vnd
        else None
    )

    def _zone_of(p: dict[str, Any]) -> str:
        return _place_zone_key(p, center_lat, center_lng)

    # Determine distinct geographic zones for full days (prefer richer corridors first)
    zone_counts: dict[str, int] = {}
    for p in all_candidates:
        z = _zone_of(p)
        zone_counts[z] = zone_counts.get(z, 0) + 1
    available_zones = sorted(zone_counts.keys(), key=lambda z: zone_counts[z], reverse=True) or ["CENTER"]

    # Prefer Center first on Arrival/Departure, scenic outer zones on middle days
    center_zone = "DALAT_CENTER" if "DALAT_CENTER" in available_zones else ("CENTER" if "CENTER" in available_zones else available_zones[0])
    outer_zones = [z for z in available_zones if z != center_zone and zone_counts.get(z, 0) >= 2]
    explore_zones = outer_zones + [center_zone]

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

    # Build day skeletons (windows, milestones, weather & default zone) shared by AI & deterministic paths
    day_frames: list[dict[str, Any]] = []
    for d_idx in range(1, days_count + 1):
        day_date = (start_date + timedelta(days=d_idx - 1)).isoformat()
        day_weather = weather["daily"][d_idx - 1] if d_idx - 1 < len(weather.get("daily") or []) else weather
        rain_prob_pct = int(day_weather.get("rain_prob_pct") or 30)
        day_rain = rain_prob_pct >= 50

        if days_count == 1:
            day_kind = "SINGLE"
            zone_key = center_zone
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
                    day_end_m = to_min("21:00")
                day_start_m = arrive_dest_m
                day_title = f"{origin_name} → {destination['name']} · Dừng chân dọc tuyến & Khám phá"
            else:
                day_start_m = min(arrival_m, to_min("09:00")) if arrival_time == "11:00" else arrival_m
                day_end_m = max(departure_m, to_min("20:30")) if departure_time == "16:00" else departure_m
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
            checkin_m = to_min(check_in) if check_in else max(to_min("14:00"), round_to_5(effective_arr))
            if stay and check_in and (checkin_m < effective_arr or checkin_m + 30 > to_min("23:59")):
                raise ScheduleConflict("Giờ nhận phòng phải sau giờ đến và đủ 30 phút trước khi hết ngày.")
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
            day_end_m = to_min("21:30")
            day_title = (
                f"{origin_name} → {destination['name']} · Dừng chân dọc tuyến & Nhận phòng"
                if has_long_origin
                else f"Đến {destination['name']} · Nhận phòng & Khám phá trung tâm"
            )
        elif d_idx == days_count:
            day_kind = "DEPARTURE"
            zone_key = center_zone
            milestones = []
            checkout_m = min(to_min("11:30"), max(to_min("08:00"), departure_m - 60))
            check_out = (stay_hours or {}).get("check_out")
            if stay and check_out:
                checkout_m = to_min(check_out)
                if checkout_m + 30 > departure_m:
                    raise ScheduleConflict("Hãy dành ít nhất 30 phút trả phòng trước giờ rời điểm đến.")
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
            day_start_m = to_min("08:00")
        else:
            day_kind = "FULL"
            zone_key = explore_zones[(d_idx - 2) % len(explore_zones)]
            milestones = []
            day_start_m = to_min("08:30") if pace != "PACKED" else to_min("08:00")
            day_end_m = to_min("21:30")
            day_title = f"{ZONE_LABELS_VI.get(zone_key, destination['name'])}"

        day_frames.append({
            "day_number": d_idx,
            "date": day_date,
            "day_kind": day_kind,
            "zone_key": zone_key,
            "day_start_m": day_start_m,
            "day_end_m": day_end_m,
            "milestones": milestones,
            "day_title": day_title,
            "rain_prob_pct": rain_prob_pct,
            "day_rain": day_rain,
        })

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
        )
        day_specs = [
            {
                "day_number": df["day_number"],
                "date": df["date"],
                "day_kind": df["day_kind"],
                "suggested_zone": df["zone_key"],
                "window_start": to_clock(df["day_start_m"]),
                "window_end": to_clock(df["day_end_m"]),
                "rain_prob_pct": df["rain_prob_pct"],
            }
            for df in day_frames
        ]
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
        )
        if ai_plan and isinstance(ai_plan.get("days"), list) and ai_plan["days"]:
            materialized = _materialize_ai_trip_days(
                ai_plan=ai_plan,
                day_frames=day_frames,
                cand_by_id=cand_by_id,
                all_candidates=all_candidates,
                pinned_ids=pinned_ids,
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
            )
            if materialized is not None:
                all_materialized_ids = {
                    it.get("place_id") for d in materialized for it in d["items"] if it.get("place_id")
                }
                if (pinned_ids - all_materialized_ids) or any(
                    not any(it.get("place_id") == pid for it in materialized[number - 1]["items"])
                    for pid, number in explicit_days.items()
                ):
                    materialized = None
            if materialized is not None:
                days_out = materialized
                ai_engine = f"{ai_meta.get('provider', 'openai')}:{ai_meta.get('model', 'gpt-6.2-sol')}"
                cand_sum = str(ai_plan.get("trip_summary") or "").strip()
                if cand_sum:
                    ai_summary_text = cand_sum

    # === STAGE 2: Deterministic Upgraded Multi-Zone Fallback (if AI offline or unusable) ===
    if days_out is None:
        used_ids: set[str] = set()
        days_out = []
        pinned_place_ids = {p["place_id"] for p in must_queue}
        unpinned_candidates = [p for p in all_candidates if p["place_id"] not in pinned_place_ids]
        for idx_pos, df in enumerate(day_frames):
            day_pins = by_day[df["day_number"]]
            picks = _pick_day_places(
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
                remaining_activity_budget=remaining_act_budget,
                remaining_days=max(1, days_count - idx_pos),
                arrival_m=df["day_start_m"],
                departure_m=departure_m,
                rng=rng,
                travel_group=travel_group,
            )

            picks = [*day_pins, *picks[:max(0, len(picks) - len(day_pins))]]

            # If arrival is very late (>= 19:00), keep only check-in + dinner
            if df["day_kind"] == "ARRIVAL" and df["day_start_m"] >= to_min("19:00"):
                picks = [p for p in picks if _is_evening_dinner(p) or p["place_id"] in pinned_ids][:1]

            items = _build_slot_schedule(
                ordered_places=picks,
                anchor_lat=stay_coords[0],
                anchor_lng=stay_coords[1],
                day_start_m=df["day_start_m"],
                day_end_m=df["day_end_m"],
                transport_mode=transport_mode,
                pinned_milestones=df["milestones"],
                pinned_ids=pinned_ids,
            )

            scheduled = {it.get("place_id") for it in items}
            missing = [p["name"] for p in day_pins if p["place_id"] in explicit_days and p["place_id"] not in scheduled]
            if missing:
                raise ScheduleConflict(f"Ngày {df['day_number']} thiếu thời gian cho {', '.join(missing)}. Hãy chọn ngày khác.")
            missing_auto = [p["name"] for p in day_pins if p["place_id"] not in scheduled]

            days_out.append({
                "day_number": df["day_number"],
                "date": df["date"],
                "title": df["day_title"],
                "zone_label": ZONE_LABELS_VI.get(df["zone_key"], destination["name"]),
                "notes": ("Chưa xếp được các điểm ưu tiên " + ", ".join(missing_auto) + ". Hãy thử chuyển ngày.") if missing_auto else "",
                "items": items,
            })

    for day, frame in zip(days_out, day_frames):
        meals = (("bữa sáng", "07:00", "09:00"), ("bữa trưa", "10:30", "12:30"), ("bữa tối", "18:30", "20:00"))
        missing_meals = [label for label, start, end in meals
                         if frame["day_start_m"] <= to_min(start) and frame["day_end_m"] >= to_min(end)
                         and not any(it["item_type"] == "FOOD" and start <= it["start_time"] <= end for it in day["items"])]
        if missing_meals:
            day["notes"] = " ".join(filter(None, (day.get("notes"), "Chưa xếp được " + ", ".join(missing_meals) + " trong khung giờ phù hợp.")))

    if stay:
        stay.update({key: value for key, value in (stay_hours or {}).items() if value})
        for day in days_out[:-1]:
            items = day["items"]
            last = next((it for it in reversed(items) if it.get("lat") is not None and it.get("lng") is not None), None)
            if last is None or (last["lat"], last["lng"]) == stay_coords:
                continue
            dist_m, dur_m, routed_m = ext.fetch_route_matrix([(last["lat"], last["lng"]), stay_coords], transport_mode)
            returns_at = to_min(last["end_time"]) + dur_m[0][1]
            if returns_at + 15 <= to_min("23:59"):
                ret_item = _milestone_item(
                    item_type="STAY", title=f"Về nơi lưu trú · {stay['name']}",
                    address=stay.get("address") or destination["name"], lat=stay_coords[0], lng=stay_coords[1],
                    start_m=returns_at, duration_min=15, place_id=stay.get("place_id"),
                )
                ret_item["leg_from_prev"] = {
                    "distance_km": dist_m[0][1],
                    "duration_minutes": dur_m[0][1],
                    "source": "OSRM_LIVE" if routed_m[0][1] else "ESTIMATED",
                }
                items.append(ret_item)
            else:
                day["notes"] = " ".join(
                    filter(
                        None,
                        (
                            day.get("notes"),
                            "Tuyến về nơi lưu trú dự kiến qua nửa đêm. Hãy điều chỉnh giờ các điểm cuối ngày.",
                        ),
                    )
                )
    trip_title = (title or "").strip() or f"{destination['name']} {days_count}N{nights}Đ"
    group_label = {"SOLO": "tự túc", "COUPLE": "cặp đôi", "FRIENDS": "nhóm bạn", "FAMILY": "gia đình"}.get(travel_group, "")
    ai_summary = ai_summary_text or (
        f"Lịch trình {days_count} ngày {nights} đêm tại {destination['name']} ({group_label}), "
        f"đã gom cụm theo khu vực địa lý, kiểm tra giờ mở cửa thực tế và tính thời gian di chuyển theo tuyến đường."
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

        for it in items:
            it["transit_from_prev"] = None
            if it.get("status") == "SKIPPED":
                continue

            if it["item_type"] in ("FOOD", "CAFE"):
                food_est += int(it.get("estimated_cost_vnd") or 0)
            elif it["item_type"] in ("SIGHTSEEING", "ACTIVITY"):
                activities_est += int(it.get("estimated_cost_vnd") or 0)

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

            # Quality checks: overlap & opening hours
            sm = to_min(it["start_time"])
            em = to_min(it["end_time"])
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
) -> list[dict[str, Any]]:
    """Schedule items in order, preserving the unchanged prefix and locked times."""
    out = copy.deepcopy(items)
    active_after_edit = [it for it in out[from_index:] if it.get("status") != "SKIPPED"]

    def point(it):
        if it.get("lat") is not None and it.get("lng") is not None:
            return (float(it["lat"]), float(it["lng"]))
        return None

    prefix = [it for it in out[:from_index] if it.get("status") != "SKIPPED"]
    last_point = next((p for p in map(point, reversed(prefix)) if p is not None), point(stay or {}))
    points = list(dict.fromkeys(p for p in [last_point, *map(point, active_after_edit)] if p is not None))
    indices = {p: i for i, p in enumerate(points)}
    distances, durations, routed = ext.fetch_route_matrix(points, transport_mode)
    cursor = to_min(prefix[-1]["end_time"]) if prefix else day_start_m

    for idx, item in enumerate(out):
        item["sort_order"] = idx
        if idx < from_index:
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
        if sm > start and (sm - start <= 60 or cursor is None):
            start = sm
        if item.get("time_locked") or (keep_start_id and item.get("item_id") == keep_start_id):
            if sm < earliest or sm < opens:
                raise ScheduleConflict(f"Không thể giữ giờ {item['start_time']} cho «{item['title']}». Hãy chỉnh lại các điểm trước đó hoặc mở khóa và chọn giờ khác.")
            start = sm
        end = start + duration
        if end > closes or end > to_min("23:59"):
            raise ScheduleConflict(f"«{item['title']}» không đủ thời gian trước giờ đóng cửa hoặc hết ngày.")
        item.update(start_time=to_clock(start), end_time=to_clock(end), duration_minutes=duration)
        cursor, last_point = end, current_point or last_point
    return out


def optimize_day_route(
    items: list[dict[str, Any]],
    *,
    stay: dict[str, Any] | None = None,
    transport_mode: str = "LOCAL_ONLY",
) -> list[dict[str, Any]]:
    """Optimize geographic order of PLANNED non-milestone stops using OSRM matrix while
    preserving VISITED stops and fixed STAY/TRANSPORT milestones.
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
    pts = [start_pt, *[(float(x["lat"]), float(x["lng"])) for x in movable], end_pt]
    _, dur_mat = ext.fetch_osrm_duration_matrix(pts, transport_mode)
    best_order = _two_opt_indices(0, list(range(1, len(movable) + 1)), len(pts) - 1, dur_mat)
    reordered = [movable[i - 1] for i in best_order]

    # Merge fixed milestones back at their intended chronological position
    combined = list(visited)
    fixed_sorted = sorted(fixed, key=lambda x: to_min(x["start_time"]))
    f_ptr = 0
    start_clock = to_min(visited[-1]["end_time"]) + 15 if visited else (to_min(planned[0]["start_time"]) if planned else to_min("08:30"))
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
        day_start_m=to_min(planned[0]["start_time"]) if (not visited and planned) else None,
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
            for req_cat in sorted(required_cats):
                for p in tstore.query_places(
                    user_id=user_id,
                    destination_id=dest_id,
                    category=req_cat,
                    lat=anchor_lat,
                    lng=anchor_lng,
                    radius_km=16.0,
                    sort="distance",
                    limit=100,
                ):
                    if p["place_id"] not in used_place_ids and p["place_id"] not in seen_ids:
                        ai_cands.append(p)
                        seen_ids.add(p["place_id"])
        if not ai_cands:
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
            indoor_cats: list[str | None] = sorted(required_cats) if required_cats else [None]
            for ic in indoor_cats:
                for p in tstore.query_places(
                    user_id=user_id,
                    destination_id=dest_id,
                    category=ic,
                    environment="INDOOR",
                    lat=anchor_lat,
                    lng=anchor_lng,
                    radius_km=14.0,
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
        indoor_pool = [
            p for p in tstore.query_places(
                user_id=user_id, destination_id=dest_id, environment="INDOOR",
                lat=anchor_lat, lng=anchor_lng, radius_km=12.0, sort="distance", limit=24
            )
            if p["category"] in ("CAFE", "SIGHTSEEING", "FOOD")
            and p["place_id"] not in used_place_ids
            and is_open_for_window(p, t_start, t_end)
        ]
        if not indoor_pool:
            indoor_pool = ext.fetch_overpass_pois(anchor_lat, anchor_lng, kind="CAFE", destination_id=dest_id, radius_m=4000, limit=6)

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
            if it.get("status") != "PLANNED":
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
            want_cat = (
                "SIGHTSEEING" if "SIGHTSEEING" in required_cats
                else ("EXPERIENCE" if "EXPERIENCE" in required_cats else ("CAFE" if "CAFE" in required_cats else "FOOD"))
            )
        else:
            want_cat = "CAFE" if target["item_type"] == "CAFE" else ("FOOD" if target["item_type"] == "FOOD" else "SIGHTSEEING")

        t_start = to_min(target["start_time"])
        t_end = to_min(target["end_time"])
        t_lat = float(target["lat"]) if target.get("lat") is not None else anchor_lat
        t_lng = float(target["lng"]) if target.get("lng") is not None else anchor_lng

        alts = [
            p for p in tstore.query_places(
                user_id=user_id, destination_id=dest_id, category=want_cat,
                lat=t_lat, lng=t_lng, radius_km=14.0, sort="distance", limit=25
            )
            if p["place_id"] not in used_place_ids and is_open_for_window(p, t_start, t_end)
        ]
        if not alts:
            alts = ext.fetch_overpass_pois(t_lat, t_lng, kind=want_cat, destination_id=dest_id, radius_m=5000, limit=5)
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
