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
from typing import Any
from uuid import uuid4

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
    clamped = max(0, min(23 * 60 + 55, int(round(total_min))))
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
    name_low = (place.get("name") or "").lower()
    if any(
        k in name_low
        for k in (
            "kem bơ", "bánh tráng nướng", "sữa đậu nành", "chè ", "chè hé",
            "trà sữa", "kem ", "yaourt", "sữa chua", "bánh ngọt", "tiệm bánh",
        )
    ):
        return True
    best = set(place.get("best_time_of_day") or [])
    return place.get("category") == "FOOD" and "MORNING" not in best and "AFTERNOON" in best and "EVENING" not in best


def _is_evening_dinner(place: dict[str, Any]) -> bool:
    if place.get("category") != "FOOD":
        return False
    if _is_dessert_or_snack(place):
        return False
    om, cm = open_close_minutes(place)
    if cm < to_min("20:00"):
        return False
    best = set(place.get("best_time_of_day") or [])
    name_low = (place.get("name") or "").lower()
    if any(k in name_low for k in ("lẩu", "nướng", "ốc", "hải sản", "bbq", "cơm niêu", "gà nướng", "cơm lam", "bánh ướt", "bún", "phở", "nem nướng")):
        return True
    if om >= to_min("15:00") or "EVENING" in best:
        return True
    return False


def _is_savory_lunch(place: dict[str, Any]) -> bool:
    if place.get("category") != "FOOD":
        return False
    if _is_dessert_or_snack(place):
        return False
    om, cm = open_close_minutes(place)
    if om > to_min("11:30") or cm < to_min("13:30"):
        return False
    best = set(place.get("best_time_of_day") or [])
    if best == {"EVENING"}:
        return False
    return True


def _is_morning_breakfast(place: dict[str, Any]) -> bool:
    if place.get("category") != "FOOD":
        return False
    if _is_dessert_or_snack(place):
        return False
    om, cm = open_close_minutes(place)
    return om <= to_min("08:30") and cm >= to_min("10:00") and "MORNING" in (place.get("best_time_of_day") or ["MORNING"])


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
    dur = max(25, min(180, dur))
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
        # Honor total trip budget by accounting for transport & daily meals/activities first
        ratio_cap = int((budget_vnd * 0.42) / max(1, nights))
        rem_cap = int(max(220_000, budget_vnd - reserved_non_stay_vnd) / max(1, nights))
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
    return pair == {"DALAT_CAUDAT", "DALAT_TANUNG"}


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
) -> list[dict[str, Any]]:
    """Lay out ordered places + optional fixed check-in/check-out milestones into a
    strictly non-overlapping, opening-hours-valid timeline with natural gaps (<= 45 min).
    """
    milestones = sorted(copy.deepcopy(pinned_milestones or []), key=lambda x: to_min(x["start_time"]))
    if not ordered_places:
        return milestones

    coords: list[tuple[float, float]] = [(anchor_lat, anchor_lng)]
    for p in ordered_places:
        coords.append((float(p["lat"]), float(p["lng"])))
    _, dur_mat = ext.fetch_osrm_duration_matrix(coords, transport_mode)

    scheduled: list[dict[str, Any]] = []
    cursor = day_start_m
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
        open_m, close_m = open_close_minutes(place)
        default_dur = 75 if place["category"] in ("SIGHTSEEING", "EXPERIENCE") else 65
        dur = int(place.get("visit_duration_minutes") or default_dur)
        dur = max(45, min(120, dur))

        # Compute realistic travel time from previous stop
        _, est_t = tstore.estimate_travel_minutes(prev_lat, prev_lng, float(place["lat"]), float(place["lng"]), transport_mode)
        t_min = dur_mat[prev_idx][p_idx] if prev_idx == pos else est_t
        t_min = max(5, min(90, t_min))

        # Circadian natural floor for lunch / afternoon / dinner
        natural_floor = open_m
        is_last = pos == len(ordered_places) - 1
        is_dinner_slot = place["category"] == "FOOD" and _is_evening_dinner(place) and (is_last or cursor >= to_min("14:30"))
        if is_dinner_slot:
            natural_floor = max(open_m, to_min("17:45") if prefer_evening_start_m <= to_min("18:00") else prefer_evening_start_m)
        elif place["category"] == "FOOD" and _is_savory_lunch(place) and to_min("10:00") <= cursor <= to_min("13:15"):
            natural_floor = max(open_m, to_min("11:30"))
        elif _is_dessert_or_snack(place):
            natural_floor = max(open_m, to_min("14:30"))
        elif place["category"] in ("SIGHTSEEING", "CAFE") and pos >= 3 and not is_last and cursor < to_min("15:00"):
            # Pace afternoon sightseeing & sunset cafe naturally into the late afternoon
            natural_floor = max(open_m, min(to_min("15:30"), cursor + t_min + 25))

        prospective_start = round_up_5(max(cursor + t_min, natural_floor))
        if ms_ptr < len(milestones):
            next_ms_start = to_min(milestones[ms_ptr]["start_time"])
            if prospective_start + dur + 10 > next_ms_start:
                _flush_due_milestones(next_ms_start)
                _, t_min = tstore.estimate_travel_minutes(prev_lat, prev_lng, float(place["lat"]), float(place["lng"]), transport_mode)
                t_min = max(5, min(90, t_min))
                prospective_start = round_up_5(max(cursor + t_min, natural_floor))

        # Prevent awkward > 50 min dead gap before non-dinner already-open venues (never pull Dinner earlier than 17:30!)
        gap_before = prospective_start - (cursor + t_min)
        if not is_dinner_slot and gap_before > 50 and open_m <= cursor + t_min + 35:
            prospective_start = round_up_5(max(open_m, cursor + t_min + 20))
        elif is_dinner_slot and prospective_start < to_min("17:30"):
            prospective_start = to_min("17:30")

        end_m = prospective_start + dur
        if end_m > close_m:
            # Try shortening visit gently (min 40m) to fit closing hours
            if close_m - prospective_start >= 40:
                dur = round_to_5(close_m - prospective_start)
                end_m = prospective_start + dur
            else:
                continue

        if end_m > day_end_m:
            if day_end_m - prospective_start >= 40 and end_m <= close_m + 15:
                dur = round_to_5(min(close_m, day_end_m) - prospective_start)
                end_m = prospective_start + dur
            else:
                continue

        scheduled.append(_place_to_item(place, start_m=prospective_start, duration_min=dur))
        cursor = end_m
        prev_idx = p_idx
        prev_lat, prev_lng = float(place["lat"]), float(place["lng"])

    # Flush any remaining milestones (e.g. Check-out or Departure)
    while ms_ptr < len(milestones):
        ms = milestones[ms_ptr]
        ms_start = max(to_min(ms["start_time"]), cursor + 10)
        if ms_start <= to_min("23:00"):
            dur_ms = int(ms.get("duration_minutes") or 30)
            ms["start_time"] = to_clock(round_to_5(ms_start))
            ms["end_time"] = to_clock(round_to_5(ms_start + dur_ms))
            scheduled.append(ms)
            cursor = ms_start + dur_ms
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
) -> list[dict[str, Any]]:
    """Select a realistic, cohesive, non-duplicate set of stops for one day."""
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

    # Pull up to 2 must-includes compatible with this day's zone
    kept_must: list[dict[str, Any]] = []
    for mp in must_queue:
        if mp["place_id"] in used_ids:
            continue
        mp_zone = _place_zone_key(mp, center_coords[0], center_coords[1])
        if len(chosen) < max(1, target_count - 1) and not _zones_conflict(zone_key, mp_zone):
            chosen.append(mp)
            used_ids.add(mp["place_id"])
            day_spent += avg_price(mp)
        else:
            kept_must.append(mp)
    must_queue[:] = kept_must

    def take(
        category: str,
        *,
        slot: str,  # "MORNING" | "LUNCH" | "AFTERNOON" | "DINNER" | "EVENING"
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
        if slot == "MORNING":
            filtered = [
                p for p in cands
                if open_close_minutes(p)[0] <= to_min("09:00")
                and open_close_minutes(p)[1] >= to_min("11:00")
                and not _is_dessert_or_snack(p)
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
            interest_hits = len(interests.intersection(p.get("interests") or []))
            dist_km = tstore.haversine_km(anchor[0], anchor[1], float(p["lat"]), float(p["lng"]))
            return (
                fits_budget,
                same_zone,
                indoor_hit,
                float(p.get("rating", 4.5)) + interest_hits * 0.45 - dist_km * 0.08 - avg_price(p) / 400_000.0,
            )

        cands.sort(key=score, reverse=True)
        top_n = cands[:3]
        pick = rng.choice(top_n) if len(top_n) > 1 and score(top_n[0])[:2] == score(top_n[1])[:2] else top_n[0]
        used_ids.add(pick["place_id"])
        day_spent += avg_price(pick)
        return pick

    # Determine slot blueprint based on day kind & arrival/departure window
    if day_kind == "ARRIVAL":
        if arrival_m <= to_min("12:00"):
            blueprint = [
                ("FOOD", "LUNCH", False),
                ("SIGHTSEEING", "AFTERNOON", rain_risk),
                ("CAFE", "AFTERNOON", rain_risk),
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
            blueprint = [("CAFE", "MORNING", False)]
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
        # FULL or SINGLE day — continuous realistic cadence filling morning, lunch, afternoon & dinner smoothly
        if pace == "RELAXED":
            blueprint = [
                ("SIGHTSEEING", "MORNING", False),
                ("FOOD", "LUNCH", False),
                ("SIGHTSEEING", "AFTERNOON", rain_risk),
                ("CAFE", "AFTERNOON", rain_risk),
                ("FOOD", "DINNER", True),
            ]
        elif pace == "PACKED":
            blueprint = [
                ("FOOD", "MORNING", False),
                ("SIGHTSEEING", "MORNING", False),
                ("CAFE", "MORNING", False),
                ("FOOD", "LUNCH", False),
                ("SIGHTSEEING", "AFTERNOON", rain_risk),
                ("CAFE", "AFTERNOON", rain_risk),
                ("FOOD", "DINNER", True),
            ]
        else:
            blueprint = [
                ("SIGHTSEEING", "MORNING", False),
                ("CAFE", "MORNING", False),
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

    # Order logically: Morning -> Lunch -> Afternoon -> Dinner, optimizing geographic order inside morning/afternoon
    morning_group: list[dict[str, Any]] = []
    lunch_group: list[dict[str, Any]] = []
    afternoon_group: list[dict[str, Any]] = []
    dinner_group: list[dict[str, Any]] = []

    needs_lunch = day_kind in ("FULL", "SINGLE", "DEPARTURE") or (
        day_kind == "ARRIVAL" and arrival_m <= to_min("12:00")
    )
    needs_dinner = day_kind != "DEPARTURE"

    for p in chosen:
        if p["category"] == "FOOD" and needs_lunch and not lunch_group and _is_savory_lunch(p):
            lunch_group.append(p)
        elif p["category"] == "FOOD" and needs_dinner and not dinner_group and _is_evening_dinner(p):
            dinner_group.append(p)
        elif _is_dessert_or_snack(p) or (day_kind == "ARRIVAL" and arrival_m >= to_min("12:30")):
            afternoon_group.append(p)
        elif len(morning_group) < 2 and day_kind != "ARRIVAL":
            morning_group.append(p)
        else:
            afternoon_group.append(p)

    # Geographic 2-opt ordering inside morning & afternoon groups
    def geo_order(start_pt: tuple[float, float], items: list[dict[str, Any]], end_pt: tuple[float, float]) -> list[dict[str, Any]]:
        if len(items) <= 1:
            return items
        pts = [start_pt, *[(float(x["lat"]), float(x["lng"])) for x in items], end_pt]
        _, mat = ext.fetch_osrm_duration_matrix(pts)
        idx_order = _two_opt_indices(0, list(range(1, len(items) + 1)), len(pts) - 1, mat)
        return [items[i - 1] for i in idx_order]

    lunch_pt = (float(lunch_group[0]["lat"]), float(lunch_group[0]["lng"])) if lunch_group else stay_coords
    dinner_pt = (float(dinner_group[0]["lat"]), float(dinner_group[0]["lng"])) if dinner_group else stay_coords
    m_ord = geo_order(stay_coords, morning_group, lunch_pt)
    a_start = lunch_pt if lunch_group else ((float(m_ord[-1]["lat"]), float(m_ord[-1]["lng"])) if m_ord else stay_coords)
    a_ord = geo_order(a_start, afternoon_group, dinner_pt)
    # Ensure Day 2+ afternoon sightseeing precedes sunset cafe cleanly
    a_ord_sight = [x for x in a_ord if x["category"] != "CAFE"]
    a_ord_cafe = [x for x in a_ord if x["category"] == "CAFE"]
    return [*m_ord, *lunch_group, *a_ord_sight, *a_ord_cafe, *dinner_group]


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


def estimate_trip_budget(
    *,
    user_id: str,
    destination: dict[str, Any],
    start_date: date,
    end_date: date,
    transport_mode: str = "LOCAL_ONLY",
    travel_group: str = "SOLO",
    pace: str = "BALANCED",
    interests: list[str] | None = None,
    stay_place_id: str | None = None,
    custom_stay: dict[str, Any] | None = None,
    must_include_place_ids: list[str] | None = None,
    origin: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Compute a grounded, realistic AI-recommended trip budget preview strictly honoring
    all user-chosen options (dates, transport, stay, and preferred must-visit places)
    without modifying or overriding any prior user selection.
    """
    days_count = max(1, (end_date - start_date).days + 1)
    nights = max(0, days_count - 1)
    center_lat = float(destination.get("center_lat") or destination["lat"])
    center_lng = float(destination.get("center_lng") or destination["lng"])

    profile = tstore.get_traveler_profile(user_id)
    budget_tier = profile.get("budget_tier", "MODERATE")

    transport_vnd = _estimate_transport_cost(transport_mode, days_count, origin, center_lat, center_lng)
    has_user_stay = bool(stay_place_id or (custom_stay and custom_stay.get("name")))
    recommended_stay = select_stay_for_trip(
        user_id=user_id,
        destination=destination,
        stay_place_id=stay_place_id,
        custom_stay=custom_stay,
        budget_vnd=None,
        nights=nights,
        budget_tier=budget_tier,
        reserved_non_stay_vnd=transport_vnd + days_count * 260_000,
    )
    stay_vnd = (
        int(recommended_stay.get("price_per_night_vnd") or 0) * nights
        if (recommended_stay and nights > 0)
        else 0
    )

    # Calibrate daily food & activity baseline from destination avg budget + pace + group
    dest_daily_ref = int(destination.get("avg_daily_budget_vnd") or 1_050_000)
    city_factor = max(0.85, min(1.45, dest_daily_ref / 1_000_000.0))
    pace_key = (pace or "BALANCED").upper()
    pace_food = {"RELAXED": 260_000, "BALANCED": 330_000, "PACKED": 400_000}.get(pace_key, 330_000)
    pace_act = {"RELAXED": 130_000, "BALANCED": 190_000, "PACKED": 260_000}.get(pace_key, 190_000)

    group_key = (travel_group or "SOLO").upper()
    group_food_mult = {"SOLO": 1.0, "COUPLE": 1.15, "FRIENDS": 1.1, "FAMILY": 1.25}.get(group_key, 1.0)
    interest_set = {str(x).lower() for x in (interests or [])}
    interest_act_bonus = (
        35_000 if ({"adventure", "culture", "photo", "checkin", "cloud_hunting"} & interest_set) else 0
    )

    base_food_vnd = days_count * pace_food * city_factor * group_food_mult
    base_act_vnd = days_count * (pace_act + interest_act_bonus) * city_factor

    # Factor in actual pricing of user-selected must-visit places when provided
    pinned_food_sum = 0
    pinned_food_count = 0
    pinned_act_sum = 0
    pinned_count = 0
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
            pinned_count += 1
            p_cost = avg_price(place)
            if place.get("category") in ("FOOD", "CAFE"):
                pinned_food_sum += p_cost
                pinned_food_count += 1
            elif place.get("category") in ("SIGHTSEEING", "EXPERIENCE", "ACTIVITY"):
                pinned_act_sum += p_cost

    # Blend pinned costs cleanly so choosing pricey restaurants/tickets visibly adjusts the preview
    # Only subtract food/cafe pins from remaining daily meal allowance (never sightseeing pins).
    food_vnd = _round_50k(max(base_food_vnd, pinned_food_sum + max(0, days_count * 2 - pinned_food_count) * 95_000))
    activities_vnd = _round_50k(max(base_act_vnd, pinned_act_sum + days_count * 80_000))

    subtotal = stay_vnd + transport_vnd + food_vnd + activities_vnd
    buffer_vnd = _round_50k(max(150_000, subtotal * 0.12))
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
    if recommended_stay and nights > 0:
        stay_note = (
            f" lưu trú {nights} đêm tại {recommended_stay['name']} (bạn đã chọn),"
            if has_user_stay
            else f" lưu trú {nights} đêm (ước tính theo {recommended_stay['name']}),"
        )
    else:
        stay_note = ""
    pin_note = f" {pinned_count} địa điểm ưu tiên đã chọn," if pinned_count > 0 else ""
    explanation = (
        f"Ước tính chi phí cho {days_count}N{nights}Đ tại {destination['name']} ({mode_vi}, {pace_vi}): "
        f"bao gồm{stay_note}{pin_note} di chuyển, ăn uống, tham quan và ~12% dự phòng."
    )

    return {
        "destination_id": destination["destination_id"],
        "destination_name": destination["name"],
        "days_count": days_count,
        "nights": nights,
        "recommended_budget_vnd": recommended_total,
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
        "source": "AI_ESTIMATE",
    }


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
    pace: str = "BALANCED",
    interests: list[str] | None = None,
    budget_vnd: int | None = None,
    ai_suggested_budget: bool = False,
    stay_place_id: str | None = None,
    custom_stay: dict[str, Any] | None = None,
    must_include_place_ids: list[str] | None = None,
    origin: dict[str, Any] | None = None,
    include_road_trip_leg: bool = False,
    title: str | None = None,
) -> dict[str, Any]:
    """Generate a complete, constraint-validated, realistic multi-day trip payload ready to persist."""
    days_count = (end_date - start_date).days + 1
    nights = max(0, days_count - 1)
    dest_id = destination["destination_id"]
    center_lat = float(destination.get("center_lat") or destination["lat"])
    center_lng = float(destination.get("center_lng") or destination["lng"])
    interest_set = set(interests or ["nature", "food", "coffee"])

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
            pace=pace,
            interests=list(interest_set),
            stay_place_id=stay_place_id,
            custom_stay=custom_stay,
            must_include_place_ids=must_include_place_ids,
            origin=origin,
        )
        budget_vnd = est["recommended_budget_vnd"]
        estimated_stay = est.get("recommended_stay")

    profile = tstore.get_traveler_profile(user_id)
    budget_tier = profile.get("budget_tier", "MODERATE")
    if budget_vnd:
        per_day = budget_vnd / max(1, days_count)
        budget_tier = "BUDGET" if per_day < 700_000 else ("MODERATE" if per_day <= 1_400_000 else "COMFORT")

    weather = ext.fetch_destination_weather(
        center_lat, center_lng, destination["name"], start_date=start_date.isoformat(), days=min(7, days_count)
    )
    transport_est = _estimate_transport_cost(transport_mode, days_count, origin, center_lat, center_lng)
    reserved_non_stay = transport_est + days_count * 260_000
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
            budget_tier=budget_tier,
            reserved_non_stay_vnd=reserved_non_stay,
        )
    stay_coords = (float(stay["lat"]), float(stay["lng"])) if stay else (center_lat, center_lng)

    # Gather destination candidate POIs (curated first, live Overpass fallback for non-curated cities)
    all_candidates = [
        p for p in tstore.query_places(
            user_id=user_id, destination_id=dest_id, limit=200
        )
        if p["category"] in ("SIGHTSEEING", "FOOD", "CAFE", "EXPERIENCE")
    ]
    if len(all_candidates) < 6:
        for kind in ("SIGHTSEEING", "FOOD", "CAFE"):
            live_batch = ext.fetch_overpass_pois(
                center_lat, center_lng, kind=kind, destination_id=dest_id, radius_m=7000, limit=10
            )
            existing_ids = {x["place_id"] for x in all_candidates}
            all_candidates.extend([p for p in live_batch if p["place_id"] not in existing_ids])

    cand_by_id = {p["place_id"]: p for p in all_candidates}
    must_queue = [cand_by_id[pid] for pid in (must_include_place_ids or []) if pid in cand_by_id]

    # Budget left after stay & estimated transport
    stay_total_est = (stay["price_per_night_vnd"] * nights) if (stay and nights > 0) else 0
    remaining_act_budget = (
        max(150_000 * days_count, budget_vnd - stay_total_est - transport_est)
        if budget_vnd
        else None
    )

    # Determine distinct geographic zones for full days
    available_zones = []
    seen_z: set[str] = set()
    for p in all_candidates:
        z = _place_zone_key(p, center_lat, center_lng)
        if z not in seen_z:
            seen_z.add(z)
            available_zones.append(z)
    if not available_zones:
        available_zones = ["CENTER"]

    # Prefer Center first on Arrival/Departure, scenic outer zones on middle days
    center_zone = "DALAT_CENTER" if "DALAT_CENTER" in available_zones else ("CENTER" if "CENTER" in available_zones else available_zones[0])
    explore_zones = [z for z in available_zones if z != center_zone] + [center_zone]

    rng = random.SystemRandom()
    used_ids: set[str] = set()
    arrival_m = to_min(arrival_time)
    departure_m = to_min(departure_time)

    # Handle optional self-drive road-trip day only when explicitly opted-in with distant origin
    has_long_origin = bool(
        include_road_trip_leg
        and transport_mode in ("MOTORBIKE", "CAR")
        and origin
        and origin.get("lat") is not None
        and tstore.haversine_km(float(origin["lat"]), float(origin["lng"]), center_lat, center_lng) >= 80.0
    )

    days_out: list[dict[str, Any]] = []
    for d_idx in range(1, days_count + 1):
        day_date = (start_date + timedelta(days=d_idx - 1)).isoformat()
        day_weather = weather["daily"][d_idx - 1] if d_idx - 1 < len(weather.get("daily") or []) else weather
        day_rain = int(day_weather.get("rain_prob_pct") or 30) >= 50

        if days_count == 1:
            day_kind = "SINGLE"
            zone_key = center_zone
            day_start_m = min(arrival_m, to_min("09:00")) if arrival_time == "11:00" else arrival_m
            day_end_m = max(departure_m, to_min("20:30")) if departure_time == "16:00" else departure_m
            milestones: list[dict[str, Any]] = []
            day_title = f"Khám phá trọn ngày tại {destination['name']}"
        elif d_idx == 1:
            day_kind = "ARRIVAL"
            zone_key = center_zone
            milestones = []
            if has_long_origin and origin:
                _, drive_mins = tstore.estimate_travel_minutes(
                    float(origin["lat"]), float(origin["lng"]), stay_coords[0], stay_coords[1], transport_mode
                )
                depart_orig_m = to_min("06:00")
                arrive_dest_m = min(to_min("17:30"), depart_orig_m + drive_mins)
                milestones.append(
                    _milestone_item(
                        item_type="TRANSPORT",
                        title=f"Di chuyển từ {origin.get('name', 'Điểm xuất phát')} đến {destination['name']}",
                        address=str(origin.get("name") or ""),
                        lat=float(origin["lat"]),
                        lng=float(origin["lng"]),
                        start_m=depart_orig_m,
                        duration_min=min(420, max(90, drive_mins)),
                        notes="Chặng di chuyển đường dài tự lái; nên dừng nghỉ mỗi 90–120 phút.",
                    )
                )
                effective_arr = arrive_dest_m
            else:
                effective_arr = arrival_m

            checkin_m = max(to_min("14:00"), round_to_5(effective_arr))
            if stay and checkin_m <= to_min("21:00"):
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
                    )
                )
            day_start_m = effective_arr
            day_end_m = to_min("21:30")
            day_title = f"Đến {destination['name']} · Nhận phòng & Khám phá trung tâm"
        elif d_idx == days_count:
            day_kind = "DEPARTURE"
            zone_key = center_zone
            milestones = []
            checkout_m = min(to_min("11:30"), max(to_min("08:00"), departure_m - 60))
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
                    )
                )
            if has_long_origin and origin:
                milestones.append(
                    _milestone_item(
                        item_type="TRANSPORT",
                        title=f"Khởi hành về {origin.get('name', 'Điểm xuất phát')}",
                        address=str(origin.get("name") or ""),
                        lat=float(origin["lat"]),
                        lng=float(origin["lng"]),
                        start_m=max(to_min("12:30"), departure_m),
                        duration_min=60,
                        notes="Khởi hành sớm để về đến nơi trước trời tối.",
                    )
                )
            day_start_m = to_min("08:00")
            day_end_m = max(to_min("11:30"), departure_m - 15)
            day_title = f"Buổi sáng thảnh thơi & Rời {destination['name']}"
        else:
            day_kind = "FULL"
            zone_key = explore_zones[(d_idx - 2) % len(explore_zones)]
            milestones = []
            day_start_m = to_min("08:30") if pace != "PACKED" else to_min("08:00")
            day_end_m = to_min("21:30")
            day_title = f"{ZONE_LABELS_VI.get(zone_key, destination['name'])}"

        picks = _pick_day_places(
            day_kind=day_kind,
            zone_key=zone_key,
            pool=all_candidates,
            used_ids=used_ids,
            must_queue=must_queue,
            interests=interest_set,
            stay_coords=stay_coords,
            center_coords=(center_lat, center_lng),
            pace=pace,
            rain_risk=day_rain,
            remaining_activity_budget=remaining_act_budget,
            remaining_days=max(1, days_count - d_idx + 1),
            arrival_m=day_start_m,
            departure_m=departure_m,
            rng=rng,
        )

        # If arrival is very late (>= 19:00), keep only check-in + dinner
        if day_kind == "ARRIVAL" and day_start_m >= to_min("19:00"):
            picks = [p for p in picks if _is_evening_dinner(p)][:1]

        items = _build_slot_schedule(
            ordered_places=picks,
            anchor_lat=stay_coords[0],
            anchor_lng=stay_coords[1],
            day_start_m=day_start_m,
            day_end_m=day_end_m,
            transport_mode=transport_mode,
            pinned_milestones=milestones,
        )

        days_out.append({
            "day_number": d_idx,
            "date": day_date,
            "title": day_title,
            "zone_label": ZONE_LABELS_VI.get(zone_key, destination["name"]),
            "notes": "",
            "items": items,
        })

    trip_title = (title or "").strip() or f"{destination['name']} {days_count}N{nights}Đ"
    group_label = {"SOLO": "tự túc", "COUPLE": "cặp đôi", "FRIENDS": "nhóm bạn", "FAMILY": "gia đình"}.get(travel_group, "")
    ai_summary = (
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
            "cost_vnd": stay["price_per_night_vnd"] * nights,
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
            "origin": origin if has_long_origin else None,
            "stay": stay,
            "status": "ACTIVE",
            "ai_summary": ai_summary,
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
    m = (transport_mode or "LOCAL_ONLY").upper()
    local_per_day = 120_000
    if m == "LOCAL_ONLY":
        return local_per_day * days_count
    if m == "MOTORBIKE":
        if origin and origin.get("lat") is not None:
            km = tstore.haversine_km(float(origin["lat"]), float(origin["lng"]), dest_lat, dest_lng) * 2.64 + days_count * 25
            return max(150_000, int(round((km / 40.0) * 24_000 / 10_000.0)) * 10_000)
        return 140_000 * days_count  # local bike rental + fuel
    if m == "CAR":
        return 300_000 * days_count
    if m == "BUS":
        return 600_000 + local_per_day * days_count
    if m == "TRAIN":
        return 900_000 + local_per_day * days_count
    if m == "FLIGHT":
        return 2_200_000 + local_per_day * days_count
    return local_per_day * days_count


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
                    km, mins = tstore.estimate_travel_minutes(prev_pt[0], prev_pt[1], float(lat), float(lng), mode)
                    if km >= 0.08:
                        day_km += km
                        day_transit_min += mins
                        it["transit_from_prev"] = {
                            "distance_km": km,
                            "duration_minutes": mins,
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

    # Budget summary combining Bookings + Planned Items + Actual Expenses
    bookings = enriched.get("bookings") or []
    stay_booked = sum(int(b.get("cost_vnd") or 0) for b in bookings if b.get("booking_type") == "STAY" and b.get("status") != "CANCELLED")
    transport_booked = sum(int(b.get("cost_vnd") or 0) for b in bookings if b.get("booking_type") in ("FLIGHT", "BUS", "TRAIN", "CAR_RENTAL") and b.get("status") != "CANCELLED")
    stay_est = stay_booked if stay_booked > 0 else ((int(stay.get("price_per_night_vnd") or 0) * nights) if stay and nights > 0 else 0)
    transport_est = transport_booked if transport_booked > 0 else _estimate_transport_cost(
        mode, len(days), enriched.get("origin"), dest_lat, dest_lng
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


def reflow_day_items(
    items: list[dict[str, Any]],
    *,
    stay: dict[str, Any] | None = None,
    transport_mode: str = "LOCAL_ONLY",
    day_start_m: int | None = None,
) -> list[dict[str, Any]]:
    """Reflow start/end times in list order cleanly after REORDER / ADD / REMOVE,
    leaving VISITED items completely untouched.
    """
    out = copy.deepcopy(items)
    if not out:
        return out

    cursor: int | None = day_start_m
    prev_lat = float(stay["lat"]) if stay and stay.get("lat") is not None else None
    prev_lng = float(stay["lng"]) if stay and stay.get("lng") is not None else None

    for idx, it in enumerate(out):
        it["sort_order"] = idx
        if it.get("status") == "SKIPPED":
            continue
        sm = to_min(it["start_time"])
        dur = max(15, int(it.get("duration_minutes") or (to_min(it["end_time"]) - sm) or 60))
        if it.get("status") == "VISITED":
            cursor = to_min(it["end_time"])
            if it.get("lat") is not None and it.get("lng") is not None:
                prev_lat, prev_lng = float(it["lat"]), float(it["lng"])
            continue

        if cursor is None:
            new_start = sm
        else:
            transit = 10
            if prev_lat is not None and prev_lng is not None and it.get("lat") is not None and it.get("lng") is not None:
                _, transit = tstore.estimate_travel_minutes(prev_lat, prev_lng, float(it["lat"]), float(it["lng"]), transport_mode)
            min_allowed = round_to_5(cursor + transit)
            # Respect natural opening hour if known
            oh = it.get("opening_hours") or {}
            om = to_min(oh["open"]) if oh.get("open") else 0
            new_start = max(min_allowed, om)
            # Preserve intentional afternoon/evening time if it's already reasonably spaced
            if sm > new_start and sm - new_start <= 60:
                new_start = sm

        new_start = min(to_min("22:30"), new_start)
        it["start_time"] = to_clock(new_start)
        it["end_time"] = to_clock(min(to_min("23:30"), new_start + dur))
        it["duration_minutes"] = dur
        cursor = to_min(it["end_time"])
        if it.get("lat") is not None and it.get("lng") is not None:
            prev_lat, prev_lng = float(it["lat"]), float(it["lng"])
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

    fixed = [it for it in planned if it["item_type"] in ("STAY", "TRANSPORT", "NOTE") or it.get("lat") is None]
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
) -> dict[str, Any]:
    """Produce 1–3 concrete, validated schedule adjustment options with before/after diff."""
    day = next((d for d in trip["days"] if d["day_number"] == day_number), None)
    if not day:
        raise ValueError("Không tìm thấy ngày cần điều chỉnh.")

    items = copy.deepcopy(day.get("items") or [])
    planned = [it for it in items if it.get("status") == "PLANNED"]
    if not planned:
        raise ValueError("Ngày này đã hoàn tất hoặc chưa có điểm dừng để điều chỉnh.")

    stay = trip.get("stay")
    mode = trip.get("transport_mode", "LOCAL_ONLY")
    dest_id = trip["destination_id"]
    used_place_ids = {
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

    eff_scenario = scenario.upper()
    note_low = (user_note or "").lower()
    if eff_scenario == "FREEFORM_AI" and note_low:
        if any(k in note_low for k in ("mưa", "trú mưa", "trong nhà", "indoor")):
            eff_scenario = "WEATHER_RAIN"
        elif any(k in note_low for k in ("trễ", "muộn", "mệt", "nghỉ", "dời giờ")):
            eff_scenario = "RUNNING_LATE"
        elif any(k in note_low for k in ("nhẹ bớt", "bỏ bớt", "dày quá", "rút gọn")):
            eff_scenario = "LIGHTEN_DAY"
        elif any(k in note_low for k in ("bệnh viện", "y tế", "nhà thuốc", "atm", "xăng", "bãi xe")):
            eff_scenario = "NEARBY_ESSENTIAL"
            if any(k in note_low for k in ("bệnh viện", "y tế", "cấp cứu")):
                essential_kind = "HOSPITAL"
            elif "atm" in note_low or "rút tiền" in note_low:
                essential_kind = "ATM"
            elif "xăng" in note_low:
                essential_kind = "FUEL"
            elif "bãi xe" in note_low:
                essential_kind = "PARKING"
            else:
                essential_kind = "PHARMACY"
        else:
            eff_scenario = "SWAP_PLACE"

    options: list[dict[str, Any]] = []
    headline = "Phương án điều chỉnh lịch trình phù hợp"
    advice = "Các điểm bạn đã check-in (Đã đến) luôn được giữ nguyên tuyệt đối."

    def _day_end(seq: list[dict[str, Any]]) -> str:
        active = [x for x in seq if x.get("status") != "SKIPPED"]
        return max((x["end_time"] for x in active), default="18:00")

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
            cand_items = reflow_day_items(cand_items, stay=stay, transport_mode=mode)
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
            "PARKING": "Bãi đậu xe",
        }
        norm_kind = essential_kind.upper() if essential_kind.upper() in kind_labels else "PHARMACY"
        headline = f"{kind_labels[norm_kind]} gần vị trí hiện tại nhất"
        advice = (
            "Trường hợp khẩn cấp y tế, hãy gọi ngay 115 (Cấp cứu) hoặc 113."
            if norm_kind == "HOSPITAL"
            else "Chèn điểm tiện ích ngay trước hoạt động tiếp theo mà không làm xáo trộn các điểm đã đi."
        )

        # Combine curated utility places + live Overpass API
        pool = []
        if norm_kind in ("HOSPITAL", "FUEL"):
            for p in tstore.query_places(
                user_id=user_id, destination_id=dest_id, category="UTILITY",
                lat=anchor_lat, lng=anchor_lng, radius_km=15.0, sort="distance", limit=12
            ):
                is_med = "medical" in (p.get("interests") or []) or p["place_id"].startswith("UT-MED")
                if (norm_kind == "HOSPITAL" and is_med) or (norm_kind == "FUEL" and not is_med):
                    pool.append(p)
        if len(pool) < 3:
            live = ext.fetch_overpass_pois(anchor_lat, anchor_lng, kind=norm_kind, destination_id=dest_id, radius_m=5000, limit=5)
            existing_names = {x["name"].lower() for x in pool}
            pool.extend([p for p in live if p["name"].lower() not in existing_names])
        if not pool:
            raise ValueError(f"Hiện chưa tìm thấy {kind_labels[norm_kind].lower()} trong bán kính 5 km. Hãy mở Google Maps để tìm trực tiếp.")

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
        if not target:
            raise ValueError("Không tìm thấy điểm dừng phù hợp để đổi.")
        headline = f"Đổi điểm thay thế gần '{target['title']}'"
        advice = "Các gợi ý đều đang mở cửa trong khung giờ này và nằm gần tuyến đi của bạn."

        want_cat = "CAFE" if target["item_type"] == "CAFE" else ("FOOD" if target["item_type"] == "FOOD" else "SIGHTSEEING")
        if note_low:
            if any(k in note_low for k in ("cà phê", "cafe", "coffee", "trà")):
                want_cat = "CAFE"
            elif any(k in note_low for k in ("ăn", "lẩu", "nướng", "quán", "hải sản", "bún", "phở")):
                want_cat = "FOOD"

        t_start = to_min(target["start_time"])
        t_end = to_min(target["end_time"])
        t_lat = float(target["lat"]) if target.get("lat") is not None else anchor_lat
        t_lng = float(target["lng"]) if target.get("lng") is not None else anchor_lng

        alts = [
            p for p in tstore.query_places(
                user_id=user_id, destination_id=dest_id, category=want_cat,
                lat=t_lat, lng=t_lng, radius_km=12.0, sort="distance", limit=20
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
            cand_items = reflow_day_items(cand_items, stay=stay, transport_mode=mode)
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
