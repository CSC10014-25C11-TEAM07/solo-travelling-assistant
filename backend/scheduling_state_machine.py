"""5-Rule Biological Scheduling State Machine for Solo Travelers.

Enforces the exact 5 biological & psychological scheduling rules:
1. Stamina Bar: starts at 100/day, adjusts by signed `energy_cost`; break condition `< 30` forces
   an `energy_cost > 0` recovery stop; hard constraint forbids 2 consecutive heavy-drain (`<= -30`) stops.
2. Hunger Guard: tracks elapsed minutes since last meal or day start; if `> 270 min` (4.5 hours),
   interrupts and auto-inserts a same-`zone_id` `venue_purpose == "food"` stop.
3. Post-Lunch Dip (13:00–15:00): prioritizes `is_post_lunch_friendly == True` stops and swaps
   unpinned non-friendly outdoor/high-drain venues inside 13:00–15:00.
4. Sleep Debt Guard (Day N -> Day N+1): if Day N's final activity is `nightlife` / `alcohol_served`
   or ends after 22:30, blocks all `early_morning` spots on Day N+1 and pushes Day N+1 start post-09:30.
5. Social Battery Balance (Night N -> Morning N+1): if Day N night includes a `vibe_tag == "crowded"`
   stop (e.g., bustling night market), boosts `vibe_tag in ("peaceful", "nature")` stops next morning.
"""

from __future__ import annotations

from typing import Any

import location_metadata as loc_meta
import travel_store as tstore

STAMINA_START = 100
STAMINA_MIN = 0
STAMINA_MAX = 100
STAMINA_BREAK_THRESHOLD = 30
HEAVY_DRAIN_ENERGY_THRESHOLD = -30
HUNGER_MAX_ELAPSED_MINS = 270  # 4.5 hours
POST_LUNCH_DIP_START_M = 13 * 60  # 13:00
POST_LUNCH_DIP_END_M = 15 * 60    # 15:00
SLEEP_DEBT_LATE_END_M = 22 * 60 + 30  # 22:30
SLEEP_DEBT_NEXT_DAY_START_M = 9 * 60 + 35  # post-09:30 AM (09:35)


def _to_min(hhmm: str) -> int:
    try:
        h, m = map(int, str(hhmm).strip().split(":")[:2])
        return h * 60 + m
    except Exception:
        return 0


def _open_close_m(place: dict[str, Any]) -> tuple[int, int]:
    open_s = str(place.get("open_time") or (place.get("operating_hours") or place.get("opening_hours") or {}).get("open") or "07:00")
    close_s = str(place.get("close_time") or (place.get("operating_hours") or place.get("opening_hours") or {}).get("close") or "21:30")
    if open_s == "00:00" and close_s in ("23:59", "24:00"):
        return 0, 23 * 60 + 59
    om = _to_min(open_s)
    cm = _to_min(close_s)
    if cm <= om:
        cm = min(23 * 60 + 59, cm + 24 * 60)
    return om, cm


def _ensure_meta(place: dict[str, Any]) -> dict[str, Any]:
    if (
        "energy_cost" in place
        and "venue_purpose" in place
        and "vibe_tag" in place
        and "is_post_lunch_friendly" in place
        and "best_time_tags" in place
    ):
        return place
    meta = loc_meta.derive_location_metadata(place, destination_id=str(place.get("destination_id") or "dalat"))
    return {**place, **meta}


def place_energy_cost(place: dict[str, Any]) -> int:
    if place.get("energy_cost") is not None:
        return int(place["energy_cost"])
    return int(_ensure_meta(place)["energy_cost"])


def place_venue_purpose(place: dict[str, Any]) -> str:
    val = str(place.get("venue_purpose") or "").strip().lower()
    if val in loc_meta.VALID_VENUE_PURPOSES:
        return val
    return str(_ensure_meta(place)["venue_purpose"])


def place_vibe_tag(place: dict[str, Any]) -> str:
    val = str(place.get("vibe_tag") or "").strip().lower()
    if val in loc_meta.VALID_VIBE_TAGS:
        return val
    return str(_ensure_meta(place)["vibe_tag"])


def place_is_post_lunch_friendly(place: dict[str, Any]) -> bool:
    if place.get("is_post_lunch_friendly") is not None:
        return bool(place["is_post_lunch_friendly"])
    return bool(_ensure_meta(place)["is_post_lunch_friendly"])


def place_serves_alcohol(place: dict[str, Any]) -> bool:
    if place.get("alcohol_served") is not None:
        return bool(place["alcohol_served"])
    return bool(_ensure_meta(place)["alcohol_served"])


def place_has_early_morning_tag(place: dict[str, Any]) -> bool:
    tags = {str(t).strip().lower() for t in (place.get("best_time_tags") or place.get("time_of_day_tags") or [])}
    if "early_morning" in tags:
        return True
    if not tags:
        return "early_morning" in set(_ensure_meta(place)["best_time_tags"])
    return False


def place_zone_id(place: dict[str, Any]) -> str:
    z = str(place.get("zone_id") or "").strip().lower()
    if z:
        return z
    return str(_ensure_meta(place)["zone_id"])


def is_heavy_energy_drain(place: dict[str, Any]) -> bool:
    """True for stamina-draining activities (`energy_cost <= -30`, e.g., trekking -50, night market -30)."""
    return place_energy_cost(place) <= HEAVY_DRAIN_ENERGY_THRESHOLD


def _is_return_to_stay_title(title: str) -> bool:
    low = (title or "").strip().lower()
    return low.startswith("về nơi lưu trú") or low.startswith("return to stay")


def _is_non_bar_cafe(place: dict[str, Any]) -> bool:
    """True for daytime/relaxing cafes (excluding nightlife cocktail bars/pubs)."""
    purpose = place_venue_purpose(place)
    if purpose == "nightlife":
        return False
    cat = str(place.get("category") or "").upper()
    return purpose == "cafe" or cat in ("CAFE", "COFFEE")


def evaluate_day_carryover(
    day_items: list[dict[str, Any]],
    place_lookup: dict[str, dict[str, Any]] | None = None,
) -> dict[str, Any]:
    """Evaluate cross-day State Machine Rules 4 & 5 at the end of Day N to configure Day N+1.

    - Rule 4 (Sleep Debt Guard): Final activity is `nightlife` / `alcohol_served` or ends after 22:30
      -> blocks `early_morning` activities and pushes Day N+1 start post-09:30 AM (`09:35`).
    - Rule 5 (Social Battery Balance): Evening/night included a `vibe_tag == "crowded"` activity
      -> boosts `vibe_tag in ("peaceful", "nature")` stops on Day N+1 morning.
    """
    lookup = place_lookup or {}
    real_items = [
        it for it in (day_items or [])
        if it.get("status") != "SKIPPED"
        and it.get("item_type") not in ("STAY", "TRANSPORT", "NOTE")
        and not _is_return_to_stay_title(str(it.get("title") or ""))
    ]
    if not real_items:
        return {
            "sleep_debt_triggered": False,
            "sleep_debt_reason": None,
            "next_day_min_start_m": 0,
            "block_early_morning": False,
            "had_crowded_prev_night": False,
            "prefer_peaceful_nature_morning": False,
        }

    real_items.sort(key=lambda it: (_to_min(it["start_time"]), _to_min(it["end_time"])))
    last_item = real_items[-1]
    last_pid = str(last_item.get("place_id") or "")
    last_place = lookup.get(last_pid) or {
        "name": last_item.get("title") or "",
        "category": last_item.get("item_type") or "SIGHTSEEING",
        "lat": last_item.get("lat") or 11.9422,
        "lng": last_item.get("lng") or 108.4369,
        "venue_purpose": last_item.get("venue_purpose"),
        "alcohol_served": last_item.get("alcohol_served"),
        "vibe_tag": last_item.get("vibe_tag"),
    }
    last_purpose = place_venue_purpose(last_place)
    last_alcohol = place_serves_alcohol(last_place)
    last_end_m = _to_min(last_item["end_time"])

    sleep_debt_triggered = False
    sleep_debt_reason: str | None = None
    if last_purpose == "nightlife" or last_alcohol:
        sleep_debt_triggered = True
        sleep_debt_reason = f"Hoạt động cuối ngày trước là nightlife ({last_item.get('title')})."
    elif last_end_m > SLEEP_DEBT_LATE_END_M:
        sleep_debt_triggered = True
        sleep_debt_reason = f"Ngày trước kết thúc muộn sau 22:30 ({last_item.get('end_time')})."

    # Rule 5: Check whether any evening/night stop on Day N had vibe_tag == "crowded"
    had_crowded_prev_night = False
    for it in real_items:
        sm = _to_min(it["start_time"])
        pid = str(it.get("place_id") or "")
        pl = lookup.get(pid) or {
            "name": it.get("title") or "",
            "category": it.get("item_type") or "SIGHTSEEING",
            "lat": it.get("lat") or 11.9422,
            "lng": it.get("lng") or 108.4369,
            "venue_purpose": it.get("venue_purpose"),
            "vibe_tag": it.get("vibe_tag"),
        }
        purpose = place_venue_purpose(pl)
        vibe = place_vibe_tag(pl)
        if (sm >= 17 * 60 + 30 or purpose in ("night_market", "nightlife")) and vibe == "crowded":
            had_crowded_prev_night = True
            break

    return {
        "sleep_debt_triggered": sleep_debt_triggered,
        "sleep_debt_reason": sleep_debt_reason,
        "next_day_min_start_m": SLEEP_DEBT_NEXT_DAY_START_M if sleep_debt_triggered else 0,
        "block_early_morning": sleep_debt_triggered,
        "had_crowded_prev_night": had_crowded_prev_night,
        "prefer_peaceful_nature_morning": had_crowded_prev_night,
    }


def apply_carryover_to_day_frame(
    day_frame: dict[str, Any],
    carryover: dict[str, Any] | None,
) -> dict[str, Any]:
    """Apply Day N carryover state (Rules 4 & 5) onto Day N+1's mutable `day_frame`."""
    if not carryover:
        return day_frame
    if carryover.get("sleep_debt_triggered"):
        day_frame["sleep_debt_guard"] = True
        day_frame["block_early_morning"] = True
        # Push start post-09:30 AM (unless an early departure leaves before 11:00 and needs >= 60m window)
        min_start = int(carryover.get("next_day_min_start_m") or SLEEP_DEBT_NEXT_DAY_START_M)
        if day_frame.get("day_kind") != "DEPARTURE" or int(day_frame.get("day_end_m") or 0) >= min_start + 60:
            day_frame["day_start_m"] = max(int(day_frame.get("day_start_m") or 0), min_start)
    if carryover.get("prefer_peaceful_nature_morning"):
        day_frame["prefer_peaceful_nature_morning"] = True
    return day_frame


def _pick_recovery_candidate(
    *,
    all_candidates: list[dict[str, Any]],
    used_ids: set[str],
    target_zone_id: str,
    anchor_pt: tuple[float, float],
    target_time_m: int,
    required_purpose: str | None = None,  # e.g. "food" for Hunger Guard, or None for recovery/post-lunch
    post_lunch_only: bool = False,
    rain_risk: bool = False,
    block_early_morning: bool = False,
    avoid_cafe: bool = False,
    avoid_food: bool = False,
    allow_gentle_attraction: bool = False,
    travel_group: str = "SOLO",
    profile_ctx: dict[str, Any] | None = None,
) -> dict[str, Any] | None:
    """Select the best unused, open, same-`zone_id`-preferred recovery or dining stop."""
    cands: list[dict[str, Any]] = []
    no_alcohol = bool(profile_ctx and (profile_ctx.get("dietary_flags") or {}).get("no_alcohol"))
    for c in all_candidates:
        cid = str(c.get("place_id") or "")
        if not cid or cid in used_ids:
            continue
        cat = str(c.get("category") or "").upper()
        if cat in ("STAY", "UTILITY", "EN_ROUTE_REST"):
            continue
        purpose = place_venue_purpose(c)
        if purpose == "nightlife":
            continue
        if avoid_cafe and _is_non_bar_cafe(c):
            continue
        if avoid_food and required_purpose != "food" and purpose == "food":
            continue
        if no_alcohol and place_serves_alcohol(c):
            continue
        if required_purpose is not None:
            if purpose != required_purpose:
                continue
        else:
            ec = place_energy_cost(c)
            if ec <= 0:
                if not (
                    allow_gentle_attraction
                    and purpose == "attraction"
                    and ec > HEAVY_DRAIN_ENERGY_THRESHOLD
                ):
                    continue
        if post_lunch_only and not place_is_post_lunch_friendly(c):
            continue
        if block_early_morning and place_has_early_morning_tag(c):
            continue
        if rain_risk and not bool(c.get("rain_friendly", True)):
            continue
        if travel_group == "SOLO" and target_time_m >= 17 * 60 + 30 and not bool(c.get("is_night_safe", True)):
            continue
        om, cm = _open_close_m(c)
        est_dur = max(35, min(65, int(c.get("min_duration_mins") or c.get("typical_duration_min") or 45)))
        if om <= target_time_m + 15 and cm >= max(target_time_m, om) + est_dur:
            cands.append(c)

    if not cands:
        return None

    def _rank(p: dict[str, Any]) -> tuple[int, int, float]:
        same_zone = 1 if (target_zone_id and place_zone_id(p) == target_zone_id) else 0
        # For stamina recovery (not hunger guard), prefer cafe/rest (and gentle indoor attractions for post-lunch) before extra full meals
        purpose = place_venue_purpose(p)
        if required_purpose is not None:
            purpose_pref = 1
        elif post_lunch_only and avoid_cafe:
            purpose_pref = 2 if purpose == "rest" else (1 if purpose == "attraction" else 0)
        else:
            purpose_pref = 1 if purpose in ("cafe", "rest") else 0
        dist = tstore.haversine_km(anchor_pt[0], anchor_pt[1], float(p["lat"]), float(p["lng"]))
        solo_r = float(p.get("solo_rating") or 4) if travel_group == "SOLO" else 4.0
        return (
            same_zone,
            purpose_pref,
            float(p.get("rating") or 4.5)
            + solo_r * 0.25
            + (place_energy_cost(p) / 40.0)
            - dist * 0.12,
        )

    cands.sort(key=_rank, reverse=True)
    return cands[0]


def enforce_day_state_machine(
    *,
    ordered_places: list[dict[str, Any]],
    slot_roles: dict[str, str],
    day_frame: dict[str, Any],
    all_candidates: list[dict[str, Any]],
    used_ids: set[str],
    pinned_ids: set[str],
    stay_coords: tuple[float, float],
    transport_mode: str = "LOCAL_ONLY",
    travel_group: str = "SOLO",
    profile_ctx: dict[str, Any] | None = None,
) -> tuple[list[dict[str, Any]], dict[str, str], dict[str, Any]]:
    """Run Rules 1 (Stamina Bar), 2 (Hunger Guard), 3 (Post-Lunch Dip), and 4 (early_morning block)
    over a single day's ordered stop list before final slot materialization.

    Returns `(updated_places, updated_roles, trace)` without ever dropping pinned user locations.
    """
    if not ordered_places:
        return [], dict(slot_roles), {"interventions": [], "stamina_trace": [], "min_stamina": STAMINA_START}

    roles = dict(slot_roles)
    day_start_m = int(day_frame.get("day_start_m") or 8 * 60 + 30)
    day_end_m = int(day_frame.get("day_end_m") or 21 * 60 + 30)
    block_early = bool(day_frame.get("block_early_morning", False))
    af_rain_risk = int(day_frame.get("afternoon_rain_prob_pct") or day_frame.get("rain_prob_pct") or 20) >= 55
    local_used = set(used_ids) | {str(p.get("place_id") or "") for p in ordered_places}

    # Rule 4 guard: strip any unpinned `early_morning` stop if previous night triggered sleep debt
    working: list[dict[str, Any]] = []
    interventions: list[dict[str, Any]] = []
    for p in ordered_places:
        pid = str(p.get("place_id") or "")
        if block_early and pid not in pinned_ids and place_has_early_morning_tag(p):
            interventions.append({
                "rule": "SLEEP_DEBT_GUARD",
                "action": "BLOCKED_EARLY_MORNING",
                "place_id": pid,
                "title": p.get("name", ""),
            })
            roles.pop(pid, None)
            continue
        working.append(p)

    effective_start_m = day_start_m
    if working and not block_early and day_start_m <= 9 * 60 + 30:
        first_p = working[0]
        first_pid = str(first_p.get("place_id") or "")
        first_role = roles.get(first_pid, "")
        first_open, _ = _open_close_m(first_p)
        if first_open <= 6 * 60 + 30 and (first_role == "SUNRISE" or place_has_early_morning_tag(first_p)):
            effective_start_m = min(day_start_m, max(first_open, 5 * 60 + 30))

    out_places: list[dict[str, Any]] = []
    stamina = STAMINA_START
    min_stamina = STAMINA_START
    last_meal_end_m = effective_start_m
    cursor_m = effective_start_m
    prev_pt = stay_coords
    prev_heavy = False
    stamina_trace: list[dict[str, Any]] = []

    def _est_dur(pl: dict[str, Any]) -> int:
        lo = int(pl.get("min_duration_mins") or pl.get("typical_duration_min") or 45)
        hi = int(pl.get("max_duration_mins") or pl.get("typical_duration_max") or 90)
        raw = int(pl.get("visit_duration_minutes") or 0)
        if lo <= raw <= hi:
            return raw
        return int(round(((lo + hi) / 2.0) / 5.0) * 5)

    def _prospective_start(pl: dict[str, Any], role_name: str, cur_m: int, prev_coords: tuple[float, float]) -> int:
        _, t_min = tstore.estimate_travel_minutes(
            prev_coords[0], prev_coords[1], float(pl["lat"]), float(pl["lng"]), transport_mode
        )
        t_min = max(5, min(75, t_min))
        om, _ = _open_close_m(pl)
        floor = om
        if role_name == "LUNCH":
            floor = max(om, 11 * 60 + 30)
        elif role_name == "DINNER":
            floor = max(om, 18 * 60)
        elif role_name == "EVENING":
            floor = max(om, 18 * 60 + 30)
        elif role_name == "LATE_NIGHT":
            floor = max(om, 22 * 60)
        return max(cur_m + t_min + 10, floor)

    for idx, p in enumerate(working):
        pid = str(p.get("place_id") or "")
        role = roles.get(pid, "")
        ec = place_energy_cost(p)
        purpose = place_venue_purpose(p)
        zone = place_zone_id(p)
        heavy_now = is_heavy_energy_drain(p)
        start_m = _prospective_start(p, role, cursor_m, prev_pt)
        prev_is_cafe = bool(out_places) and _is_non_bar_cafe(out_places[-1])
        curr_is_cafe = _is_non_bar_cafe(p)
        next_p = working[idx + 1] if idx + 1 < len(working) else None
        next_is_cafe = bool(next_p) and _is_non_bar_cafe(next_p)
        prev_is_food = bool(out_places) and place_venue_purpose(out_places[-1]) == "food"
        next_is_food = bool(next_p) and place_venue_purpose(next_p) == "food"

        # ---- RULE 1: STAMINA BAR (< 30 forced recovery OR no 2 consecutive heavy-drain stops) ----
        need_stamina_recovery = (stamina < STAMINA_BREAK_THRESHOLD and ec <= 0) or (prev_heavy and heavy_now)
        if need_stamina_recovery and all_candidates and (day_end_m - cursor_m >= 95):
            r1_adjacent_cafe = prev_is_cafe or curr_is_cafe
            r1_cafe_count = sum(1 for x in out_places if _is_non_bar_cafe(x)) + sum(
                1 for x in working[idx:] if _is_non_bar_cafe(x)
            )
            r1_prefer_non_cafe = r1_adjacent_cafe or r1_cafe_count >= 1
            rec = _pick_recovery_candidate(
                all_candidates=all_candidates,
                used_ids=local_used,
                target_zone_id=zone,
                anchor_pt=prev_pt,
                target_time_m=cursor_m + 15,
                required_purpose=None,
                post_lunch_only=(POST_LUNCH_DIP_START_M <= cursor_m + 15 < POST_LUNCH_DIP_END_M),
                rain_risk=af_rain_risk and (cursor_m + 15 >= 12 * 60 + 30),
                block_early_morning=block_early,
                avoid_cafe=r1_prefer_non_cafe,
                travel_group=travel_group,
                profile_ctx=profile_ctx,
            )
            if rec is None and r1_prefer_non_cafe and not r1_adjacent_cafe and r1_cafe_count < 2:
                rec = _pick_recovery_candidate(
                    all_candidates=all_candidates,
                    used_ids=local_used,
                    target_zone_id=zone,
                    anchor_pt=prev_pt,
                    target_time_m=cursor_m + 15,
                    required_purpose=None,
                    post_lunch_only=(POST_LUNCH_DIP_START_M <= cursor_m + 15 < POST_LUNCH_DIP_END_M),
                    rain_risk=af_rain_risk and (cursor_m + 15 >= 12 * 60 + 30),
                    block_early_morning=block_early,
                    avoid_cafe=False,
                    travel_group=travel_group,
                    profile_ctx=profile_ctx,
                )
            if rec is not None:
                rpid = str(rec["place_id"])
                r_purpose = place_venue_purpose(rec)
                r_role = "LUNCH" if (r_purpose == "food" and 11 * 60 <= cursor_m + 15 <= 13 * 60 + 30) else (
                    "DINNER" if (r_purpose == "food" and cursor_m + 15 >= 17 * 60) else "CAFE"
                )
                r_start = _prospective_start(rec, r_role, cursor_m, prev_pt)
                r_dur = min(60, _est_dur(rec))
                if r_start + r_dur <= day_end_m - 40:
                    local_used.add(rpid)
                    used_ids.add(rpid)
                    roles[rpid] = r_role
                    out_places.append(rec)
                    r_ec = place_energy_cost(rec)
                    stamina = max(STAMINA_MIN, min(STAMINA_MAX, stamina + r_ec))
                    min_stamina = min(min_stamina, stamina)
                    cursor_m = r_start + r_dur
                    prev_pt = (float(rec["lat"]), float(rec["lng"]))
                    prev_heavy = False
                    if r_purpose == "food":
                        last_meal_end_m = cursor_m
                    stamina_trace.append({"place_id": rpid, "energy_cost": r_ec, "stamina_after": stamina})
                    interventions.append({
                        "rule": "STAMINA_BAR",
                        "action": "INSERTED_RECOVERY",
                        "place_id": rpid,
                        "title": rec.get("name", ""),
                        "zone_id": place_zone_id(rec),
                    })
                    start_m = _prospective_start(p, role, cursor_m, prev_pt)
                    prev_is_cafe = _is_non_bar_cafe(out_places[-1])
                    prev_is_food = place_venue_purpose(out_places[-1]) == "food"

        # ---- RULE 2: HUNGER GUARD (> 4.5h / 270 min elapsed since last meal or day start) ----
        if (
            purpose != "food"
            and (start_m - last_meal_end_m) > HUNGER_MAX_ELAPSED_MINS
            and all_candidates
            and (day_end_m - cursor_m >= 90)
        ):
            target_meal_m = min(start_m - 15, last_meal_end_m + HUNGER_MAX_ELAPSED_MINS - 15)
            target_meal_m = max(cursor_m + 10, target_meal_m)
            food_stop = _pick_recovery_candidate(
                all_candidates=all_candidates,
                used_ids=local_used,
                target_zone_id=zone,
                anchor_pt=prev_pt,
                target_time_m=target_meal_m,
                required_purpose="food",
                post_lunch_only=False,
                rain_risk=af_rain_risk and (target_meal_m >= 12 * 60 + 30),
                block_early_morning=block_early,
                travel_group=travel_group,
                profile_ctx=profile_ctx,
            )
            if food_stop is not None:
                fpid = str(food_stop["place_id"])
                f_role = (
                    "BREAKFAST" if target_meal_m < 10 * 60
                    else ("LUNCH" if target_meal_m < 14 * 60 + 30 else "DINNER")
                )
                f_start = max(target_meal_m, _open_close_m(food_stop)[0])
                f_dur = min(60, _est_dur(food_stop))
                if f_start + f_dur <= min(_open_close_m(food_stop)[1], day_end_m - 35):
                    local_used.add(fpid)
                    used_ids.add(fpid)
                    roles[fpid] = f_role
                    out_places.append(food_stop)
                    f_ec = place_energy_cost(food_stop)
                    stamina = max(STAMINA_MIN, min(STAMINA_MAX, stamina + f_ec))
                    min_stamina = min(min_stamina, stamina)
                    cursor_m = f_start + f_dur
                    last_meal_end_m = cursor_m
                    prev_pt = (float(food_stop["lat"]), float(food_stop["lng"]))
                    prev_heavy = False
                    stamina_trace.append({"place_id": fpid, "energy_cost": f_ec, "stamina_after": stamina})
                    interventions.append({
                        "rule": "HUNGER_GUARD",
                        "action": "INSERTED_SAME_ZONE_FOOD",
                        "place_id": fpid,
                        "title": food_stop.get("name", ""),
                        "zone_id": place_zone_id(food_stop),
                    })
                    start_m = _prospective_start(p, role, cursor_m, prev_pt)
                    prev_is_cafe = False
                    prev_is_food = True

        # ---- RULE 3: POST-LUNCH DIP (13:00–15:00 prioritize is_post_lunch_friendly == True) ----
        chosen_p = p
        chosen_pid = pid
        if (
            POST_LUNCH_DIP_START_M <= start_m < POST_LUNCH_DIP_END_M
            and purpose != "food"
            and not place_is_post_lunch_friendly(p)
            and pid not in pinned_ids
            and all_candidates
        ):
            r3_adjacent_cafe = prev_is_cafe or next_is_cafe
            r3_other_cafes = sum(1 for x in out_places if _is_non_bar_cafe(x)) + sum(
                1 for x in working[idx + 1:] if _is_non_bar_cafe(x)
            )
            r3_avoid_cafe = r3_adjacent_cafe or r3_other_cafes >= 1
            r3_avoid_food = prev_is_food or next_is_food
            r3_allow_gentle = (stamina >= STAMINA_BREAK_THRESHOLD) and (not prev_heavy)
            dip_rep = _pick_recovery_candidate(
                all_candidates=all_candidates,
                used_ids=local_used,
                target_zone_id=zone,
                anchor_pt=prev_pt,
                target_time_m=start_m,
                required_purpose=None,
                post_lunch_only=True,
                rain_risk=af_rain_risk,
                block_early_morning=block_early,
                avoid_cafe=r3_avoid_cafe,
                avoid_food=r3_avoid_food,
                allow_gentle_attraction=r3_allow_gentle,
                travel_group=travel_group,
                profile_ctx=profile_ctx,
            )
            if dip_rep is not None:
                dpid = str(dip_rep["place_id"])
                local_used.add(dpid)
                used_ids.add(dpid)
                roles.pop(pid, None)
                roles[dpid] = "CAFE" if place_venue_purpose(dip_rep) == "cafe" else "MIDDAY_INDOOR"
                chosen_p = dip_rep
                chosen_pid = dpid
                interventions.append({
                    "rule": "POST_LUNCH_DIP",
                    "action": "SWAPPED_TO_POST_LUNCH_FRIENDLY",
                    "replaced_place_id": pid,
                    "place_id": dpid,
                    "title": dip_rep.get("name", ""),
                })

        # Commit chosen stop & update biological state registers
        c_ec = place_energy_cost(chosen_p)
        c_purpose = place_venue_purpose(chosen_p)
        c_dur = _est_dur(chosen_p)
        c_start = _prospective_start(chosen_p, roles.get(chosen_pid, ""), cursor_m, prev_pt)
        out_places.append(chosen_p)
        stamina = max(STAMINA_MIN, min(STAMINA_MAX, stamina + c_ec))
        min_stamina = min(min_stamina, stamina)
        cursor_m = c_start + c_dur
        prev_pt = (float(chosen_p["lat"]), float(chosen_p["lng"]))
        prev_heavy = is_heavy_energy_drain(chosen_p)
        if c_purpose == "food":
            last_meal_end_m = cursor_m
        stamina_trace.append({"place_id": chosen_pid, "energy_cost": c_ec, "stamina_after": stamina})

    return out_places, roles, {
        "interventions": interventions,
        "stamina_trace": stamina_trace,
        "min_stamina": min_stamina,
        "ending_stamina": stamina,
    }


def audit_scheduled_day(
    scheduled_items: list[dict[str, Any]],
    place_lookup: dict[str, dict[str, Any]],
    *,
    day_start_m: int = 8 * 60 + 30,
) -> dict[str, Any]:
    """Audit a finalized scheduled day's items against Rules 1–5 for diagnostics & verification."""
    real_items = [
        it for it in scheduled_items
        if it.get("status") != "SKIPPED"
        and it.get("item_type") not in ("STAY", "TRANSPORT", "NOTE")
        and not _is_return_to_stay_title(str(it.get("title") or ""))
    ]
    stamina = STAMINA_START
    min_stamina = STAMINA_START
    stamina_break_violations = 0
    consecutive_heavy_drains = 0
    max_hunger_gap = 0
    last_meal_end = day_start_m
    prev_heavy = False
    trace: list[dict[str, Any]] = []

    for it in real_items:
        pid = str(it.get("place_id") or "")
        pl = place_lookup.get(pid) or {
            "name": it.get("title") or "",
            "category": it.get("item_type") or "SIGHTSEEING",
            "lat": it.get("lat") or 11.9422,
            "lng": it.get("lng") or 108.4369,
        }
        ec = place_energy_cost(pl)
        purpose = place_venue_purpose(pl)
        heavy = is_heavy_energy_drain(pl)
        sm = _to_min(it["start_time"])
        em = _to_min(it["end_time"])

        if stamina < STAMINA_BREAK_THRESHOLD and ec <= 0:
            stamina_break_violations += 1
        if prev_heavy and heavy:
            consecutive_heavy_drains += 1
        if purpose != "food":
            max_hunger_gap = max(max_hunger_gap, max(0, sm - last_meal_end))
        else:
            last_meal_end = em

        stamina = max(STAMINA_MIN, min(STAMINA_MAX, stamina + ec))
        min_stamina = min(min_stamina, stamina)
        prev_heavy = heavy
        trace.append({
            "place_id": pid,
            "title": it.get("title"),
            "start_time": it.get("start_time"),
            "energy_cost": ec,
            "stamina_after": stamina,
        })

    carryover = evaluate_day_carryover(scheduled_items, place_lookup)
    return {
        "stamina_trace": trace,
        "min_stamina": min_stamina,
        "ending_stamina": stamina,
        "stamina_break_violations": stamina_break_violations,
        "consecutive_heavy_drains": consecutive_heavy_drains,
        "max_hunger_gap_mins": max_hunger_gap,
        **carryover,
    }
