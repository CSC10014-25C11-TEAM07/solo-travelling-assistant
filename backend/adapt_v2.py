"""1-Tap ADAPT v2 — Real-time 5-scenario adaptive replanning with strict safety invariants.

Scenarios supported in 1 tap:
1. RAIN              — Shelter on mountain pass OR swap outdoor Da Lat visit to nearest INDOOR venue
2. FATIGUE           — Extend/insert rest while protecting return deadline & night-pass safety
3. TRAFFIC_INCIDENT  — Detour Prenn <-> Mimosa pass or avoid urban jam with updated ETA
4. VEHICLE_FUEL      — Insert nearest Petrolimex / motorbike repair stop immediately
5. CUSTOM_AI         — Free-text rider request ("đông quá đổi quán vắng gần đây")
"""

from __future__ import annotations

import copy
import json
from typing import Annotated, Any, Literal
from uuid import uuid4

from fastapi import APIRouter, Depends
from pydantic import BaseModel, ConfigDict, Field

from adapt_store import apply_days
import ai_service
import external_services as ext
import itinerary_store as store
from itinerary_api import APIError, current_user, owned
from plan_v2 import (
    _enrich_itinerary_response,
    _estimate_budget_exact,
    _resolve_origin,
    _to_clock,
    _to_min,
    analyze_itinerary_warnings,
)
import upgrade_store as ustore

router = APIRouter(prefix="/api/v2/adapt", tags=["1-Tap ADAPT v2"])


class QuickAdaptInput(BaseModel):
    model_config = ConfigDict(extra="ignore")
    scenario: Literal["RAIN", "FATIGUE", "TRAFFIC_INCIDENT", "VEHICLE_FUEL", "MEDICAL_SOS", "CUSTOM_AI"]
    day_number: int = Field(default=1, ge=1, le=5)
    base_version: int = Field(ge=1)
    current_lat: float | None = None
    current_lng: float | None = None
    extra_rest_minutes: int = Field(default=60, ge=15, le=180)
    user_note: str = Field(default="", max_length=400)


def _is_medical_place(place: dict[str, Any]) -> bool:
    tags = set(place.get("interests") or [])
    return not ({"motorbike_rental", "car_rental"} & tags) and (place.get("place_id", "").startswith("UT-MED") or "medical" in tags)


def _filter_corridor_ahead(
    candidates: list[dict[str, Any]],
    *,
    cur_lat: float,
    cur_lng: float,
    dest_lat: float,
    dest_lng: float,
    is_corridor_day: bool,
) -> list[dict[str, Any]]:
    """On corridor riding days, prevent absurd backtracking behind the rider's current/checked-in position."""
    if not candidates:
        return []
    enriched = []
    for p in candidates:
        item = dict(p)
        d_cur = round(ustore.haversine_km(cur_lat, cur_lng, float(item["lat"]), float(item["lng"])), 2)
        item["distance_km"] = d_cur
        item["eta_minutes"] = ustore.estimate_motorbike_minutes(cur_lat, cur_lng, float(item["lat"]), float(item["lng"]))
        enriched.append(item)
    if not is_corridor_day:
        enriched.sort(key=lambda x: x["distance_km"])
        return enriched

    dist_cur_to_dest = ustore.haversine_km(cur_lat, cur_lng, dest_lat, dest_lng)
    ahead_or_near = []
    for item in enriched:
        if item.get("area") == "HCMC" and dist_cur_to_dest < 240.0:
            continue
        dist_p_to_dest = ustore.haversine_km(float(item["lat"]), float(item["lng"]), dest_lat, dest_lng)
        # Accept if within 12km nearby OR strictly ahead toward destination (with 12km slack)
        if item["distance_km"] <= 12.0 or dist_p_to_dest <= dist_cur_to_dest + 12.0:
            ahead_or_near.append(item)
    pool = ahead_or_near or enriched
    pool.sort(key=lambda x: x["distance_km"])
    return pool


def _corridor_rest_candidates(
    user_id: str,
    *,
    cur_lat: float,
    cur_lng: float,
    dest_lat: float,
    dest_lng: float,
    indoor_only: bool = False,
) -> list[dict[str, Any]]:
    """Query genuine QL20 en-route stops (EN_ROUTE_REST + corridor COFFEE/FOOD like Bao Loc, Di Linh, Duc Trong)."""
    all_places = list(ustore.rich_catalog_by_id(user_id).values())
    cands = [
        p for p in all_places
        if p.get("area") == "EN_ROUTE"
        and p.get("category") in ("EN_ROUTE_REST", "COFFEE", "FOOD")
        and (not indoor_only or p.get("environment") == "INDOOR")
    ]
    return _filter_corridor_ahead(
        cands, cur_lat=cur_lat, cur_lng=cur_lng, dest_lat=dest_lat, dest_lng=dest_lng, is_corridor_day=True
    )


def _place_open_for_slot(place: dict[str, Any], start_clock: str, end_clock: str) -> bool:
    hours = place.get("opening_hours") or {}
    open_m = _to_min(hours.get("open", "00:00"))
    close_m = _to_min(hours.get("close", "23:59"))
    s_m = _to_min(start_clock)
    e_m = _to_min(end_clock)
    return open_m <= s_m and e_m <= close_m


class QuickDecisionInput(BaseModel):
    model_config = ConfigDict(extra="ignore")
    decision: Literal["ACCEPT", "REJECT"]
    option_id: str | None = None


def _shift_pending_after(activities: list[dict[str, Any]], start_idx: int, delta_minutes: int) -> list[dict[str, Any]]:
    """Shift all PENDING activities at or after start_idx by delta_minutes, preserving DONE intact."""
    out = copy.deepcopy(activities)
    for i in range(start_idx, len(out)):
        a = out[i]
        if a["status"] != "PENDING":
            continue
        s = _to_min(a["start_time"]) + delta_minutes
        e = _to_min(a["end_time"]) + delta_minutes
        a["start_time"] = _to_clock(s)
        a["end_time"] = _to_clock(e)
    return out


def _estimate_day_end(activities: list[dict[str, Any]]) -> str:
    active = [a for a in activities if a["status"] in ("PENDING", "DONE")]
    return max((a["end_time"] for a in active), default="17:00")


def _used_place_ids(itinerary: dict[str, Any]) -> set[str]:
    return {
        a["place_id"]
        for d in itinerary["days"]
        for a in d["activities"]
        if a.get("place_id") and a["status"] in ("PENDING", "DONE")
    }


def _sync_travel_legs(
    activities: list[dict[str, Any]],
    day_id: str,
    day_number: int,
    total_days: int,
    origin_point: dict[str, Any],
    stay_place: dict[str, Any],
    catalog: dict[str, dict[str, Any]],
) -> list[dict[str, Any]]:
    """Synchronize PENDING TRAVEL legs with the updated active stops without ever modifying DONE rows.

    Preserves explicit Mimosa/detour TRAVEL entries, marks stale PENDING TRAVEL rows REPLACED,
    and ensures clean leg names between consecutive active stops.
    """
    out = copy.deepcopy(activities)
    active_stops = sorted(
        [a for a in out if a["status"] in ("PENDING", "DONE") and a["type"] != "TRAVEL"],
        key=lambda a: (a["start_time"], a["activity_id"]),
    )
    if not active_stops:
        return out

    # Mark outdated PENDING non-detour TRAVEL rows as REPLACED (never touch DONE!)
    for a in out:
        if a["status"] == "PENDING" and a["type"] == "TRAVEL":
            low = str(a.get("name", "")).lower()
            if "mimosa" in low or "tránh kẹt" in low:
                continue
            a["status"] = "REPLACED"

    # Build fresh PENDING TRAVEL legs before each PENDING stop (leaving DONE prefix untouched)
    prev_place: dict[str, Any] = origin_point if day_number == 1 else stay_place
    new_legs: list[dict[str, Any]] = []
    for stop in active_stops:
        cur_place = catalog.get(stop.get("place_id") or "")
        if stop["status"] == "PENDING" and cur_place and prev_place:
            same = prev_place.get("place_id") and prev_place.get("place_id") == cur_place.get("place_id")
            if not same:
                t_min = ustore.estimate_motorbike_minutes(
                    float(prev_place["lat"]), float(prev_place["lng"]),
                    float(cur_place["lat"]), float(cur_place["lng"]),
                )
                s_min = _to_min(stop["start_time"])
                leg_start = max(0, s_min - max(5, t_min))
                prev_label = str(prev_place.get("name", "Điểm trước")).split("·")[0].strip()
                cur_label = str(cur_place.get("name", stop["name"])).split("·")[0].strip()
                new_legs.append({
                    "activity_id": str(uuid4()),
                    "day_id": day_id,
                    "type": "TRAVEL",
                    "name": f"Di chuyển {prev_label} → {cur_label}",
                    "place_id": None,
                    "start_time": _to_clock(leg_start),
                    "end_time": _to_clock(s_min),
                    "status": "PENDING",
                    "is_optional": False,
                    "replaces_activity_id": None,
                    "completed_at": None,
                })
        if cur_place:
            prev_place = cur_place

    return sorted(out + new_legs, key=lambda a: (a["start_time"], a["activity_id"]))


def _build_option(
    *,
    title: str,
    badge: str,
    summary: str,
    reason: str,
    tradeoff: str,
    proposed_days: list[dict[str, Any]],
    changed_day_number: int,
    diff_items: list[dict[str, str]],
    highlight_place: dict[str, Any] | None = None,
    alternate_polyline: list[list[float]] | None = None,
    safety_first: bool = False,
) -> dict[str, Any]:
    day = next(d for d in proposed_days if d["day_number"] == changed_day_number)
    return {
        "option_id": str(uuid4()),
        "title": title,
        "badge": badge,
        "summary": summary,
        "reason": reason,
        "tradeoff": tradeoff,
        "estimated_end_time": _estimate_day_end(day["activities"]),
        "diff_items": diff_items,
        "highlight_place": (
            {
                "place_id": highlight_place["place_id"],
                "name": highlight_place["name"],
                "lat": highlight_place["lat"],
                "lng": highlight_place["lng"],
                "category": highlight_place["category"],
                "address": highlight_place.get("address", ""),
            }
            if highlight_place
            else None
        ),
        "alternate_polyline": alternate_polyline,
        "safety_first": safety_first,
        "proposed_days": proposed_days,
    }


def _find_anchor_coords(
    day: dict[str, Any],
    catalog: dict[str, dict[str, Any]],
    lat: float | None,
    lng: float | None,
) -> tuple[float, float]:
    if lat is not None and lng is not None:
        return lat, lng
    for a in day["activities"]:
        if a["status"] == "PENDING" and a.get("place_id") in catalog:
            p = catalog[a["place_id"]]
            return p["lat"], p["lng"]
    return 11.9408, 108.4451


@router.post("/{itinerary_id}/quick-propose", status_code=201)
def quick_propose(
    itinerary_id: str,
    payload: QuickAdaptInput,
    user_id: Annotated[str, Depends(current_user)],
):
    with store.connect() as db:
        itinerary = owned(db, itinerary_id, user_id)
        if store.current_id(db, user_id) != itinerary_id:
            raise APIError(409, "NOT_CURRENT_ITINERARY", "Hãy tải lại lịch trình hiện hành.")
    if itinerary["version"] != payload.base_version:
        raise APIError(409, "STALE_ITINERARY", "Lịch trình đã thay đổi. Vui lòng tải lại trước khi điều chỉnh.")

    target_day = next((d for d in itinerary["days"] if d["day_number"] == payload.day_number), None)
    if not target_day:
        raise APIError(404, "NOT_FOUND", "Không tìm thấy ngày cần điều chỉnh.")

    profile = ustore.get_rider_profile(user_id)
    meta = ustore.get_itinerary_metadata(itinerary_id)
    tracking = ustore.get_tracking_state(itinerary_id)
    catalog = ustore.rich_catalog_by_id(user_id)
    origin_point = meta.get("origin") or _resolve_origin(None, None, None)
    stay_place = catalog.get(meta.get("stay_place_id") or "") or catalog["DL-STAY-001"]
    total_days = len(itinerary["days"])
    weather = ext.fetch_corridor_weather(target_day["date"])
    used_ids = _used_place_ids(itinerary)
    is_corridor_day = payload.day_number == 1 or payload.day_number == len(itinerary["days"])
    dest_anchor = stay_place if payload.day_number == 1 else origin_point
    dest_lat, dest_lng = float(dest_anchor["lat"]), float(dest_anchor["lng"])

    cur_lat, cur_lng, rider_pos_source = ustore.infer_active_rider_position(
        itinerary,
        tracking,
        catalog,
        metadata=meta,
        day_number=payload.day_number,
        explicit_lat=payload.current_lat,
        explicit_lng=payload.current_lng,
    )

    day_activities = sorted(target_day["activities"], key=lambda a: (a["start_time"], a["activity_id"]))
    pending_indices = [i for i, a in enumerate(day_activities) if a["status"] == "PENDING"]
    if not pending_indices:
        raise APIError(409, "NO_PENDING_ACTIVITIES", "Ngày này đã hoàn thành toàn bộ hoạt động nên không cần điều chỉnh.")

    # Route CUSTOM_AI intelligently before running scenario builders so "sửa xe" / "bị thương" / "mưa" work accurately!
    effective_scenario = payload.scenario
    custom_intent: dict[str, Any] = {}
    if payload.scenario == "CUSTOM_AI" and payload.user_note.strip():
        custom_intent = ai_service.interpret_custom_adapt_intent(payload.user_note)
        routed = custom_intent.get("routed_scenario")
        if routed in ("MEDICAL_SOS", "VEHICLE_FUEL", "RAIN", "FATIGUE", "TRAFFIC_INCIDENT"):
            effective_scenario = routed

    options: list[dict[str, Any]] = []
    headline = "AI đã tính toán phương án thích ứng an toàn cho bạn"
    safety_tip = "Toàn bộ hoạt động đã hoàn thành (DONE) được giữ nguyên tuyệt đối."

    # ==================== SCENARIO 1: RAIN ====================
    if effective_scenario == "RAIN":
        if is_corridor_day:
            headline = "🌧️ Trời mưa dọc tuyến QL20 — Ưu tiên trú mưa an toàn"
            safety_tip = "Đường đèo trơn trượt khi mưa; không cố vượt xe tải và tránh leo đèo sau 18:00."
            shelters = _corridor_rest_candidates(
                user_id, cur_lat=cur_lat, cur_lng=cur_lng, dest_lat=dest_lat, dest_lng=dest_lng, indoor_only=True
            )
            shelter = shelters[0] if shelters else catalog["CALI-417"]

            # Option A: Stop 45 min at nearest covered shelter + shift remaining stops
            days_a = copy.deepcopy(itinerary["days"])
            d_a = next(d for d in days_a if d["day_number"] == payload.day_number)
            acts_a = sorted(d_a["activities"], key=lambda a: (a["start_time"], a["activity_id"]))
            first_p = next(i for i, a in enumerate(acts_a) if a["status"] == "PENDING")
            start_m = _to_min(acts_a[first_p]["start_time"])
            shelter_row = {
                "activity_id": str(uuid4()),
                "day_id": d_a["day_id"],
                "type": "REST",
                "name": f"🌧️ Trú mưa 45p · {shelter['name']}",
                "place_id": shelter["place_id"],
                "start_time": _to_clock(start_m),
                "end_time": _to_clock(start_m + 45),
                "status": "PENDING",
                "is_optional": False,
                "replaces_activity_id": None,
                "completed_at": None,
            }
            shifted_a = _shift_pending_after(acts_a, first_p, 45)
            d_a["activities"] = sorted(shifted_a + [shelter_row], key=lambda a: (a["start_time"], a["activity_id"]))
            eta_a = _estimate_day_end(d_a["activities"])
            late_night_risk = _to_min(eta_a) > _to_min("18:30") and profile.get("avoid_night_riding", True)
            options.append(
                _build_option(
                    title=f"Trú mưa 45p tại {shelter['name'].split('·')[0].strip()}",
                    badge="KHUYẾN NGHỊ" if not late_night_risk else "CẢNH BÁO ĐÈO TỐI",
                    summary=f"Chèn điểm trú mưa có mái che gần vị trí bạn nhất (+45p), dự kiến về lúc {eta_a}.",
                    reason=f"Cách vị trí hiện tại ~{shelter.get('distance_km', 5)}km, có mái che rộng và đồ uống nóng.",
                    tradeoff=(
                        f"⚠️ Giờ đến dự kiến {eta_a} có thể chạm trời tối trên đèo — cân nhắc Phương án B an toàn hơn!"
                        if late_night_risk
                        else "Dời các chặng sau chậm hơn 45 phút nhưng vẫn bảo toàn giờ nghỉ và an toàn."
                    ),
                    proposed_days=days_a,
                    changed_day_number=payload.day_number,
                    diff_items=[
                        {"label": "Thêm điểm trú mưa", "detail": f"{shelter['name']} ({shelter_row['start_time']}–{shelter_row['end_time']})"},
                        {"label": "Giờ đến mới", "detail": f"{_estimate_day_end(day_activities)} → {eta_a}"},
                    ],
                    highlight_place=shelter,
                    safety_first=late_night_risk,
                )
            )

            # Option B: Safety-First Mode (pause optional evening visits & extend safe shelter 75m)
            days_b = copy.deepcopy(itinerary["days"])
            d_b = next(d for d in days_b if d["day_number"] == payload.day_number)
            acts_b = sorted(d_b["activities"], key=lambda a: (a["start_time"], a["activity_id"]))
            dropped_names = []
            for a in acts_b:
                if a["status"] == "PENDING" and a["type"] == "VISIT" and a["is_optional"]:
                    a["status"] = "DROPPED"
                    dropped_names.append(a["name"])
            first_pb = next((i for i, a in enumerate(acts_b) if a["status"] == "PENDING"), 0)
            start_mb = _to_min(acts_b[first_pb]["start_time"])
            safe_row = {
                "activity_id": str(uuid4()),
                "day_id": d_b["day_id"],
                "type": "REST",
                "name": f"🛡️ Safety-First · Nghỉ chờ tạnh mưa 75p tại {shelter['name']}",
                "place_id": shelter["place_id"],
                "start_time": _to_clock(start_mb),
                "end_time": _to_clock(start_mb + 75),
                "status": "PENDING",
                "is_optional": False,
                "replaces_activity_id": None,
                "completed_at": None,
            }
            shifted_b = _shift_pending_after(acts_b, first_pb, 75)
            d_b["activities"] = sorted(shifted_b + [safe_row], key=lambda a: (a["start_time"], a["activity_id"]))
            options.append(
                _build_option(
                    title="Chế độ An toàn (Safety-First · Chờ tạnh mưa)",
                    badge="AN TOÀN TỐI ĐA",
                    summary="Ưu tiên an toàn tuyệt đối: trú mưa kỹ 75 phút và bỏ các hoạt động tối không bắt buộc.",
                    reason="Tránh chạy xe dưới mưa lớn trên đèo và giảm áp lực tiến độ khi tới Đà Lạt.",
                    tradeoff=(
                        f"Bỏ hoạt động tối: {', '.join(dropped_names)}."
                        if dropped_names
                        else "Dời lịch 75 phút để chờ mưa ngớt hoàn toàn, bật Safety Check-in báo người thân."
                    ),
                    proposed_days=days_b,
                    changed_day_number=payload.day_number,
                    diff_items=[
                        {"label": "Trú ẩn an toàn", "detail": f"{shelter['name']} (+75 phút)"},
                        {"label": "Cắt gọn", "detail": ", ".join(dropped_names) if dropped_names else "Tạm dừng áp lực tiến độ"},
                    ],
                    highlight_place=shelter,
                    safety_first=True,
                )
            )
        else:
            # In Da Lat: find next PENDING outdoor/mixed VISIT and replace with 2 closest INDOOR gems
            headline = "🌧️ Trời mưa tại Đà Lạt — Đổi sang điểm trong nhà gần bạn"
            safety_tip = "Mưa Đà Lạt thường kéo dài 45–90 phút kèm lạnh nhanh; chọn quán gỗ/bảo tàng trong nhà là lý tưởng nhất."
            target_idx = next(
                (
                    i for i, a in enumerate(day_activities)
                    if a["status"] == "PENDING"
                    and a["type"] == "VISIT"
                    and (catalog.get(a.get("place_id") or "", {}).get("environment") != "INDOOR")
                ),
                next((i for i, a in enumerate(day_activities) if a["status"] == "PENDING" and a["type"] == "VISIT"), None),
            )
            if target_idx is None:
                raise APIError(409, "NO_OUTDOOR_VISIT", "Không còn điểm tham quan nào chưa đi trong ngày này để đổi.")
            old_act = day_activities[target_idx]
            indoor_pool = [
                p for p in ustore.query_rich_places(
                    user_id=user_id, environment="INDOOR", lat=cur_lat, lng=cur_lng, radius_km=12.0, limit=25
                )
                if p["category"] in ("COFFEE", "SIGHTSEEING", "FOOD")
                and p["place_id"] not in used_ids
                and p["place_id"] != old_act.get("place_id")
            ]
            if not indoor_pool:
                # Outlying highland zones (e.g. Cau Dat / Ta Nung) >12km from downtown: expand radius cleanly
                indoor_pool = [
                    p for p in ustore.query_rich_places(
                        user_id=user_id, environment="INDOOR", lat=cur_lat, lng=cur_lng, radius_km=35.0, limit=25
                    )
                    if p["category"] in ("COFFEE", "SIGHTSEEING", "FOOD")
                    and p.get("area") not in ("EN_ROUTE", "HCMC")
                    and p["place_id"] not in used_ids
                    and p["place_id"] != old_act.get("place_id")
                ]
            for idx_opt, replacement in enumerate(indoor_pool[:2]):
                days_copy = copy.deepcopy(itinerary["days"])
                d_copy = next(d for d in days_copy if d["day_number"] == payload.day_number)
                acts_copy = sorted(d_copy["activities"], key=lambda a: (a["start_time"], a["activity_id"]))
                t_act = next(a for a in acts_copy if a["activity_id"] == old_act["activity_id"])
                t_act["status"] = "REPLACED"
                new_act = {
                    "activity_id": str(uuid4()),
                    "day_id": d_copy["day_id"],
                    "type": "VISIT",
                    "name": replacement["name"],
                    "place_id": replacement["place_id"],
                    "start_time": old_act["start_time"],
                    "end_time": old_act["end_time"],
                    "status": "PENDING",
                    "is_optional": True,
                    "replaces_activity_id": old_act["activity_id"],
                    "completed_at": None,
                }
                acts_copy.append(new_act)
                d_copy["activities"] = sorted(acts_copy, key=lambda a: (a["start_time"], a["activity_id"]))
                options.append(
                    _build_option(
                        title=f"Đổi sang {replacement['name']}",
                        badge="GẦN NHẤT · TRONG NHÀ" if idx_opt == 0 else "LỰA CHỌN THAY THẾ",
                        summary=f"Thay '{old_act['name']}' bằng điểm 100% trong nhà cách bạn {replacement.get('distance_km', 2.0)}km.",
                        reason=f"{replacement['social_highlights'][0] if replacement.get('social_highlights') else 'Không gian trong nhà ấm áp, tránh mưa tuyệt đối.'}",
                        tradeoff="Thay trải nghiệm ngoài trời bằng không gian trong nhà; giữ nguyên khung giờ các điểm sau.",
                        proposed_days=days_copy,
                        changed_day_number=payload.day_number,
                        diff_items=[
                            {"label": "Đổi địa điểm", "detail": f"{old_act['name']} → {replacement['name']}"},
                            {"label": "Khung giờ", "detail": f"Giữ nguyên {old_act['start_time']}–{old_act['end_time']}"},
                        ],
                        highlight_place=replacement,
                    )
                )

    # ==================== SCENARIO 2: FATIGUE ====================
    elif effective_scenario == "FATIGUE":
        extra = payload.extra_rest_minutes
        headline = f"😴 Nghỉ thêm +{extra} phút — Hồi phục thể lực an toàn"
        safety_tip = "Chạy xe khi buồn ngủ hoặc mỏi tay rất nguy hiểm ở đường dốc Đà Lạt. Hệ thống ưu tiên bảo toàn giờ nghỉ của bạn."

        rest_idx = next((i for i, a in enumerate(day_activities) if a["status"] == "PENDING" and a["type"] == "REST"), None)
        optional_visits = [a for a in day_activities if a["status"] == "PENDING" and a["type"] == "VISIT" and a["is_optional"]]

        # Option A: Extend rest + drop 1 optional visit to stay on schedule
        days_a = copy.deepcopy(itinerary["days"])
        d_a = next(d for d in days_a if d["day_number"] == payload.day_number)
        acts_a = sorted(d_a["activities"], key=lambda a: (a["start_time"], a["activity_id"]))
        dropped_label = None
        if rest_idx is not None:
            r_act = next(a for a in acts_a if a["activity_id"] == day_activities[rest_idx]["activity_id"])
            old_end = r_act["end_time"]
            r_act["end_time"] = _to_clock(_to_min(r_act["end_time"]) + extra)
            r_pos = acts_a.index(r_act)
            # Drop the last optional visit after rest if exists
            after_opts = [a for a in acts_a[r_pos + 1:] if a["status"] == "PENDING" and a["type"] == "VISIT" and a["is_optional"]]
            if after_opts:
                to_drop = after_opts[-1]
                to_drop["status"] = "DROPPED"
                dropped_label = to_drop["name"]
            acts_a = _shift_pending_after(acts_a, r_pos + 1, extra)
            diff_a = [{"label": "Kéo dài nghỉ", "detail": f"{r_act['name']}: {old_end} → {r_act['end_time']}"}]
        else:
            first_p = pending_indices[0]
            s_m = _to_min(acts_a[first_p]["start_time"])
            new_rest = {
                "activity_id": str(uuid4()), "day_id": d_a["day_id"], "type": "REST",
                "name": f"😴 Nghỉ hồi sức +{extra}p", "place_id": None,
                "start_time": _to_clock(s_m), "end_time": _to_clock(s_m + extra),
                "status": "PENDING", "is_optional": False, "replaces_activity_id": None, "completed_at": None,
            }
            if optional_visits:
                target_drop = next(a for a in acts_a if a["activity_id"] == optional_visits[-1]["activity_id"])
                target_drop["status"] = "DROPPED"
                dropped_label = target_drop["name"]
            acts_a = _shift_pending_after(acts_a, first_p, extra) + [new_rest]
            diff_a = [{"label": "Thêm khoảng nghỉ", "detail": f"Nghỉ ngay {new_rest['start_time']}–{new_rest['end_time']}"}]

        if dropped_label:
            diff_a.append({"label": "Bỏ điểm ít ưu tiên", "detail": dropped_label})
        d_a["activities"] = sorted(acts_a, key=lambda a: (a["start_time"], a["activity_id"]))
        options.append(
            _build_option(
                title="Nghỉ đủ sức & rút gọn 1 điểm" if dropped_label else f"Nghỉ thêm +{extra} phút gọn lịch",
                badge="KHUYẾN NGHỊ",
                summary=f"Thêm {extra} phút nghỉ ngơi mà vẫn đảm bảo về chỗ nghỉ sớm, không bị gấp rút.",
                reason="Ưu tiên thể lực người lái một mình và giữ giờ kết thúc an toàn trước tối.",
                tradeoff=f"Bỏ điểm tùy chọn '{dropped_label}'." if dropped_label else "Các điểm phía sau dời nhẹ theo thời gian nghỉ.",
                proposed_days=days_a,
                changed_day_number=payload.day_number,
                diff_items=diff_a,
            )
        )

        # Option B: Extend rest & KEEP all visits (push schedule later)
        if dropped_label:
            days_b = copy.deepcopy(itinerary["days"])
            d_b = next(d for d in days_b if d["day_number"] == payload.day_number)
            acts_b = sorted(d_b["activities"], key=lambda a: (a["start_time"], a["activity_id"]))
            if rest_idx is not None:
                r_act_b = next(a for a in acts_b if a["activity_id"] == day_activities[rest_idx]["activity_id"])
                r_act_b["end_time"] = _to_clock(_to_min(r_act_b["end_time"]) + extra)
                acts_b = _shift_pending_after(acts_b, acts_b.index(r_act_b) + 1, extra)
            else:
                first_p = pending_indices[0]
                s_m = _to_min(acts_b[first_p]["start_time"])
                acts_b = _shift_pending_after(acts_b, first_p, extra) + [{
                    "activity_id": str(uuid4()), "day_id": d_b["day_id"], "type": "REST",
                    "name": f"😴 Nghỉ hồi sức +{extra}p", "place_id": None,
                    "start_time": _to_clock(s_m), "end_time": _to_clock(s_m + extra),
                    "status": "PENDING", "is_optional": False, "replaces_activity_id": None, "completed_at": None,
                }]
            d_b["activities"] = sorted(acts_b, key=lambda a: (a["start_time"], a["activity_id"]))
            eta_b = _estimate_day_end(d_b["activities"])
            options.append(
                _build_option(
                    title="Nghỉ thêm & giữ nguyên tất cả điểm",
                    badge="GIỮ ĐỦ ĐIỂM",
                    summary=f"Kéo dài nghỉ +{extra}p và giữ lại '{dropped_label}', đẩy toàn bộ lịch về muộn hơn.",
                    reason="Phù hợp nếu bạn vẫn rất muốn ghé đủ các điểm đã chọn trong ngày.",
                    tradeoff=f"Giờ kết thúc ngày dời sang {eta_b}; lưu ý mặc áo ấm nếu về sau 18:00.",
                    proposed_days=days_b,
                    changed_day_number=payload.day_number,
                    diff_items=[
                        {"label": "Giữ toàn bộ điểm", "detail": f"Không bỏ '{dropped_label}'"},
                        {"label": "Giờ kết thúc mới", "detail": f"{_estimate_day_end(day_activities)} → {eta_b}"},
                    ],
                )
            )

    # ==================== SCENARIO 3: TRAFFIC_INCIDENT ====================
    elif effective_scenario == "TRAFFIC_INCIDENT":
        headline = "🚧 Kẹt xe / Sự cố tuyến đường — Đổi hướng tránh ùn tắc"
        safety_tip = "Không chen lấn vào làn ngược chiều trên đèo hay đường trung tâm; chuyển tuyến vòng an toàn giúp tiết kiệm sức."
        detour_min = 25

        # Option A: Alternate pass (Mimosa Pass) / Detour route +25m
        days_a = copy.deepcopy(itinerary["days"])
        d_a = next(d for d in days_a if d["day_number"] == payload.day_number)
        acts_a = sorted(d_a["activities"], key=lambda a: (a["start_time"], a["activity_id"]))
        first_p = pending_indices[0]
        s_m = _to_min(acts_a[first_p]["start_time"])
        route_label = "Đổi hướng tránh kẹt qua Đèo Mimosa (+25p)" if is_corridor_day else "Chuyển tuyến đường vòng tránh kẹt trung tâm (+20p)"
        detour_row = {
            "activity_id": str(uuid4()), "day_id": d_a["day_id"], "type": "TRAVEL",
            "name": f"🔀 {route_label}", "place_id": None,
            "start_time": _to_clock(s_m), "end_time": _to_clock(s_m + detour_min),
            "status": "PENDING", "is_optional": False, "replaces_activity_id": None, "completed_at": None,
        }
        acts_a = _shift_pending_after(acts_a, first_p, detour_min) + [detour_row]
        d_a["activities"] = sorted(acts_a, key=lambda a: (a["start_time"], a["activity_id"]))
        eta_a = _estimate_day_end(d_a["activities"])
        options.append(
            _build_option(
                title="Chuyển sang Đèo Mimosa tránh kẹt" if is_corridor_day else "Đi tuyến vòng tránh khu trung tâm",
                badge="TUYẾN THAY THẾ",
                summary=f"Vẽ lại lộ trình vòng tránh điểm tắc nghẽn (+{detour_min}p) và tự cập nhật giờ các chặng sau.",
                reason="Đèo Mimosa thông thoáng hơn khi Đèo Prenn kẹt xe hoặc có sự cố giao thông.",
                tradeoff=f"Quãng đường tăng nhẹ ~6km, giờ kết thúc mới là {eta_a}.",
                proposed_days=days_a,
                changed_day_number=payload.day_number,
                diff_items=[
                    {"label": "Tuyến mới", "detail": route_label},
                    {"label": "Cập nhật ETA", "detail": f"{_estimate_day_end(day_activities)} → {eta_a}"},
                ],
                alternate_polyline=ext.MIMOSA_DETOUR_POINTS if is_corridor_day else None,
            )
        )

        # Option B: Stop at nearby cafe/rest stop ahead (NEVER backtracking to HCMC!)
        if is_corridor_day:
            nearby_rest = _corridor_rest_candidates(
                user_id, cur_lat=cur_lat, cur_lng=cur_lng, dest_lat=dest_lat, dest_lng=dest_lng, indoor_only=False
            )
        else:
            nearby_rest = [
                p for p in ustore.query_rich_places(
                    user_id=user_id, category="COFFEE", lat=cur_lat, lng=cur_lng, radius_km=12.0, limit=6
                )
                if p.get("area") not in ("EN_ROUTE", "HCMC")
            ]
        wait_spot = nearby_rest[0] if nearby_rest else catalog["CALI-417"]
        days_b = copy.deepcopy(itinerary["days"])
        d_b = next(d for d in days_b if d["day_number"] == payload.day_number)
        acts_b = sorted(d_b["activities"], key=lambda a: (a["start_time"], a["activity_id"]))
        s_mb = _to_min(acts_b[first_p]["start_time"])
        wait_row = {
            "activity_id": str(uuid4()), "day_id": d_b["day_id"], "type": "REST",
            "name": f"☕ Nghỉ chờ thông đường 40p · {wait_spot['name']}", "place_id": wait_spot["place_id"],
            "start_time": _to_clock(s_mb), "end_time": _to_clock(s_mb + 40),
            "status": "PENDING", "is_optional": False, "replaces_activity_id": None, "completed_at": None,
        }
        acts_b = _shift_pending_after(acts_b, first_p, 40) + [wait_row]
        d_b["activities"] = sorted(acts_b, key=lambda a: (a["start_time"], a["activity_id"]))
        options.append(
            _build_option(
                title=f"Tấp vào {wait_spot['name'].split('·')[0].strip()} chờ thông xe",
                badge="THẢNH THƠI",
                summary="Thay vì nhích từng mét trong khói bụi, nghỉ uống nước 40p chờ đường thông thoáng.",
                reason=f"Cách vị trí hiện tại chỉ khoảng {wait_spot.get('distance_km', 2.5)} km phía trước, giữ tinh thần thoải mái.",
                tradeoff=f"Dời lịch sau 40 phút (kết thúc lúc {_estimate_day_end(d_b['activities'])}).",
                proposed_days=days_b,
                changed_day_number=payload.day_number,
                diff_items=[
                    {"label": "Nghỉ chờ kẹt xe", "detail": f"{wait_spot['name']} (+40p)"},
                ],
                highlight_place=wait_spot,
            )
        )

    # ==================== SCENARIO 4: VEHICLE_FUEL ====================
    elif effective_scenario == "VEHICLE_FUEL":
        sub_type = custom_intent.get("sub_type", "ANY")
        headline = (
            "🔧 Tiệm sửa xe & cứu hộ gần vị trí bạn nhất"
            if sub_type == "FIX"
            else "⛽ Cây xăng & Tiệm sửa xe gần vị trí bạn nhất"
        )
        safety_tip = "Tuyệt đối không để kim xăng dưới vạch đỏ trước khi leo đèo; kiểm tra ngay nếu phanh có tiếng kêu lạ."
        raw_utilities = [
            p for p in catalog.values()
            if p.get("category") == "UTILITY" and not _is_medical_place(p)
        ]
        if sub_type == "FIX":
            fix_only = [p for p in raw_utilities if p["place_id"].startswith("UT-FIX") or "sửa xe" in p["name"].lower()]
            raw_utilities = fix_only or raw_utilities
        elif sub_type == "FUEL":
            fuel_only = [p for p in raw_utilities if p["place_id"].startswith("UT-FUEL") or "xăng" in p["name"].lower()]
            raw_utilities = fuel_only or raw_utilities

        utilities = _filter_corridor_ahead(
            raw_utilities, cur_lat=cur_lat, cur_lng=cur_lng, dest_lat=dest_lat, dest_lng=dest_lng, is_corridor_day=is_corridor_day
        )
        for idx_u, station in enumerate(utilities[:2]):
            days_u = copy.deepcopy(itinerary["days"])
            d_u = next(d for d in days_u if d["day_number"] == payload.day_number)
            acts_u = sorted(d_u["activities"], key=lambda a: (a["start_time"], a["activity_id"]))
            first_p = pending_indices[0]
            s_m = _to_min(acts_u[first_p]["start_time"])
            dur = int(station.get("visit_duration_minutes") or 20)
            icon_lbl = "🔧" if station["place_id"].startswith("UT-FIX") else "⛽"
            stop_row = {
                "activity_id": str(uuid4()), "day_id": d_u["day_id"], "type": "REST",
                "name": f"{icon_lbl} {station['name']}", "place_id": station["place_id"],
                "start_time": _to_clock(s_m), "end_time": _to_clock(s_m + dur),
                "status": "PENDING", "is_optional": False, "replaces_activity_id": None, "completed_at": None,
            }
            acts_u = _shift_pending_after(acts_u, first_p, dur) + [stop_row]
            d_u["activities"] = sorted(acts_u, key=lambda a: (a["start_time"], a["activity_id"]))
            options.append(
                _build_option(
                    title=f"Ghé {station['name']}",
                    badge="GẦN NHẤT PHÍA TRƯỚC" if idx_u == 0 else "DỰ PHÒNG",
                    summary=f"Chèn điểm dừng kỹ thuật {dur}p cách vị trí hiện tại {station.get('distance_km', 3)} km ({station.get('eta_minutes', 8)}p chạy xe).",
                    reason=station["solo_tips"] or "Trạm uy tín nằm thuận đường cho xe máy.",
                    tradeoff=f"Dời các hoạt động sau {dur} phút để đảm bảo xe vận hành an toàn 100%.",
                    proposed_days=days_u,
                    changed_day_number=payload.day_number,
                    diff_items=[
                        {"label": "Chèn trạm kỹ thuật", "detail": f"{station['name']} ({stop_row['start_time']}–{stop_row['end_time']})"},
                        {"label": "Khoảng cách", "detail": f"Khoảng {station.get('distance_km', 3)} km từ vị trí hiện tại"},
                    ],
                    highlight_place=station,
                )
            )

    # ==================== SCENARIO 5: MEDICAL_SOS ====================
    elif effective_scenario == "MEDICAL_SOS":
        headline = "🚨 Khẩn cấp Y tế — Gọi ngay 115 & cơ sở y tế 24/7 gần bạn nhất"
        safety_tip = (
            "Nếu bị thương nặng hoặc không thể tự điều khiển xe, GỌI NGAY 115 (Cấp cứu) hoặc 113. "
            "Trợ lý AI không thay thế bác sĩ hay chẩn đoán y khoa."
        )
        med_places = [p for p in catalog.values() if _is_medical_place(p)]
        for mp in med_places:
            mp_copy = dict(mp)
            mp_copy["distance_km"] = round(ustore.haversine_km(cur_lat, cur_lng, float(mp["lat"]), float(mp["lng"])), 2)
            mp_copy["eta_minutes"] = ustore.estimate_motorbike_minutes(cur_lat, cur_lng, float(mp["lat"]), float(mp["lng"]))
        med_sorted = sorted(
            [
                {
                    **mp,
                    "distance_km": round(ustore.haversine_km(cur_lat, cur_lng, float(mp["lat"]), float(mp["lng"])), 2),
                    "eta_minutes": ustore.estimate_motorbike_minutes(cur_lat, cur_lng, float(mp["lat"]), float(mp["lng"])),
                }
                for mp in med_places
            ],
            key=lambda x: x["distance_km"],
        )
        for idx_m, hospital in enumerate(med_sorted[:2]):
            days_m = copy.deepcopy(itinerary["days"])
            d_m = next(d for d in days_m if d["day_number"] == payload.day_number)
            acts_m = sorted(d_m["activities"], key=lambda a: (a["start_time"], a["activity_id"]))
            # Pause optional pending visits so rider prioritizes health & safety
            for a in acts_m:
                if a["status"] == "PENDING" and a["type"] == "VISIT" and a["is_optional"]:
                    a["status"] = "DROPPED"
            first_p = next((i for i, a in enumerate(acts_m) if a["status"] == "PENDING"), 0)
            s_m = _to_min(acts_m[first_p]["start_time"]) if acts_m else _to_min("09:00")
            med_row = {
                "activity_id": str(uuid4()), "day_id": d_m["day_id"], "type": "REST",
                "name": f"🏥 Hỗ trợ y tế · {hospital['name']}", "place_id": hospital["place_id"],
                "start_time": _to_clock(s_m), "end_time": _to_clock(s_m + 60),
                "status": "PENDING", "is_optional": False, "replaces_activity_id": None, "completed_at": None,
            }
            acts_m = _shift_pending_after(acts_m, first_p, 60) + [med_row]
            d_m["activities"] = sorted(acts_m, key=lambda a: (a["start_time"], a["activity_id"]))
            phone_txt = f" · ĐT: {hospital['phone']}" if hospital.get("phone") else ""
            options.append(
                _build_option(
                    title=f"Đến {hospital['name']}",
                    badge="CẤP CỨU GẦN NHẤT" if idx_m == 0 else "CƠ SỞ DỰ PHÒNG",
                    summary=f"Cơ sở y tế trực 24/7 cách bạn {hospital['distance_km']} km (~{hospital['eta_minutes']}p){phone_txt}.",
                    reason=f"Địa chỉ: {hospital['address']}. Gọi 115 nếu cần xe cấp cứu.",
                    tradeoff="Tạm dừng các hoạt động tham quan tùy chọn còn lại trong ngày để ưu tiên an toàn sức khỏe.",
                    proposed_days=days_m,
                    changed_day_number=payload.day_number,
                    diff_items=[
                        {"label": "Đường dây nóng", "detail": "Cấp cứu 115 · Công an 113"},
                        {"label": "Cơ sở y tế", "detail": f"{hospital['name']} ({hospital['distance_km']} km){phone_txt}"},
                    ],
                    highlight_place=hospital,
                    safety_first=True,
                )
            )

    # ==================== SCENARIO 6: CUSTOM_AI (GROUNDED SWAP WITH HOURS + RADIUS GUARD) ====================
    else:
        headline = "💬 AI đề xuất thay đổi theo yêu cầu riêng của bạn"
        safety_tip = "Mọi địa điểm thay thế đều được kiểm tra giờ mở cửa, khu vực và khoảng cách thực tế."
        want_cat = custom_intent.get("want_category")
        indoor_only = bool(custom_intent.get("indoor_only"))
        keywords = set(custom_intent.get("keywords") or [])

        target_idx = next((i for i, a in enumerate(day_activities) if a["status"] == "PENDING" and a["type"] == "VISIT"), pending_indices[0])
        old_act = day_activities[target_idx]
        slot_start = old_act["start_time"] if old_act["type"] == "VISIT" else old_act["end_time"]
        slot_end = old_act["end_time"] if old_act["type"] == "VISIT" else _to_clock(_to_min(old_act["end_time"]) + 60)

        # Strict grounding: exclude EN_ROUTE (e.g. Pongour 182km away!) & HCMC & medical on Da Lat days
        raw_pool = [
            p for p in ustore.query_rich_places(
                user_id=user_id,
                category=want_cat,
                environment="INDOOR" if indoor_only else None,
                lat=cur_lat,
                lng=cur_lng,
                radius_km=22.0 if not is_corridor_day else 35.0,
                limit=40,
            )
            if p["category"] in ("COFFEE", "FOOD", "SIGHTSEEING")
            and (is_corridor_day or p.get("area") not in ("EN_ROUTE", "HCMC"))
            and not _is_medical_place(p)
            and p["place_id"] not in used_ids
            and p["place_id"] != old_act.get("place_id")
            and _place_open_for_slot(p, slot_start, slot_end)
        ]

        # Score by keyword relevance + proximity so requests like "trượt cỏ" or "quán cafe vắng" hit exact venues!
        def _custom_rank(p: dict[str, Any]) -> tuple[int, float, float]:
            blob = ai_service._norm(
                f"{p.get('name', '')} {' '.join(p.get('interests') or [])} {' '.join(p.get('social_highlights') or [])} {p.get('solo_tips', '')}"
            )
            kw_hits = sum(1 for kw in keywords if len(kw) >= 3 and kw in blob)
            return (kw_hits, -float(p.get("distance_km", 99.0)), float(p.get("rating", 4.5)))

        raw_pool.sort(key=_custom_rank, reverse=True)
        if not raw_pool:
            raise APIError(
                409,
                "NO_MATCHING_CANDIDATE",
                f"Không tìm thấy địa điểm mở cửa trong khung {slot_start}–{slot_end} quanh vị trí hiện tại khớp với '{payload.user_note}'. "
                "Bạn hãy thử hỏi AI Co-Pilot hoặc chọn khung giờ/ngày khác nhé.",
            )

        for idx_c, alt in enumerate(raw_pool[:2]):
            days_c = copy.deepcopy(itinerary["days"])
            d_c = next(d for d in days_c if d["day_number"] == payload.day_number)
            acts_c = sorted(d_c["activities"], key=lambda a: (a["start_time"], a["activity_id"]))
            if old_act["type"] == "VISIT":
                t_a = next(a for a in acts_c if a["activity_id"] == old_act["activity_id"])
                t_a["status"] = "REPLACED"
                acts_c.append({
                    "activity_id": str(uuid4()), "day_id": d_c["day_id"], "type": "VISIT",
                    "name": alt["name"], "place_id": alt["place_id"],
                    "start_time": old_act["start_time"], "end_time": old_act["end_time"],
                    "status": "PENDING", "is_optional": True,
                    "replaces_activity_id": old_act["activity_id"], "completed_at": None,
                })
                diff_c = [{"label": "Thay đổi điểm", "detail": f"{old_act['name']} → {alt['name']} ({old_act['start_time']}–{old_act['end_time']})"}]
            else:
                s_m = _to_min(old_act["end_time"])
                acts_c.append({
                    "activity_id": str(uuid4()), "day_id": d_c["day_id"], "type": "VISIT",
                    "name": alt["name"], "place_id": alt["place_id"],
                    "start_time": _to_clock(s_m), "end_time": _to_clock(s_m + 60),
                    "status": "PENDING", "is_optional": True,
                    "replaces_activity_id": None, "completed_at": None,
                })
                diff_c = [{"label": "Thêm điểm mới", "detail": f"{alt['name']} ({_to_clock(s_m)}–{_to_clock(s_m + 60)})"}]
            d_c["activities"] = sorted(acts_c, key=lambda a: (a["start_time"], a["activity_id"]))
            options.append(
                _build_option(
                    title=f"Đổi sang {alt['name']}",
                    badge="AI CHỌN TỐT NHẤT" if idx_c == 0 else "GỢI Ý KHÁC",
                    summary=f"Phù hợp yêu cầu '{payload.user_note or 'đổi trải nghiệm mới'}' · mở cửa {alt['opening_hours']['open']}–{alt['opening_hours']['close']} · cách bạn {alt.get('distance_km', 2)} km.",
                    reason=alt["solo_tips"] or (alt["social_highlights"][0] if alt.get("social_highlights") else "Được cộng đồng đánh giá cao."),
                    tradeoff="Giữ nguyên nhịp lịch trình và toàn bộ phần đã hoàn thành.",
                    proposed_days=days_c,
                    changed_day_number=payload.day_number,
                    diff_items=diff_c,
                    highlight_place=alt,
                )
            )

    # Synchronize PENDING TRAVEL legs on every proposed option so timeline & map stay 100% consistent
    for opt in options:
        for d in opt["proposed_days"]:
            if d["day_number"] == payload.day_number:
                d["activities"] = _sync_travel_legs(
                    d["activities"],
                    d["day_id"],
                    payload.day_number,
                    total_days,
                    origin_point,
                    stay_place,
                    catalog,
                )
                opt["estimated_end_time"] = _estimate_day_end(d["activities"])

    # Enrich options with Gemini rider-aware explanations (never overwrite deterministic MEDICAL_SOS safety copy)
    if effective_scenario == "MEDICAL_SOS":
        ai_advice, ai_mode = (None, "EMERGENCY_DETERMINISTIC")
    else:
        ai_advice, ai_mode = ai_service.enrich_adapt_options_with_ai(
            scenario=effective_scenario,
            profile=profile,
            options=options,
            weather_note=weather["summary"],
            user_note=payload.user_note,
        )
    if ai_advice:
        headline = ai_advice.get("headline") or headline
        safety_tip = ai_advice.get("rider_safety_tip") or safety_tip
        exp_map = {e["option_id"]: e for e in ai_advice.get("option_explanations", [])}
        for opt in options:
            if opt["option_id"] in exp_map:
                opt["reason"] = exp_map[opt["option_id"]]["reason"]
                opt["tradeoff"] = exp_map[opt["option_id"]]["tradeoff"]

    proposal_id = str(uuid4())
    stored_payload = {
        "proposal_id": proposal_id,
        "itinerary_id": itinerary_id,
        "scenario": effective_scenario,
        "requested_scenario": payload.scenario,
        "day_number": payload.day_number,
        "base_version": itinerary["version"],
        "rider_position": {"lat": cur_lat, "lng": cur_lng, "source": rider_pos_source},
        "headline": headline,
        "rider_safety_tip": safety_tip,
        "ai_mode": ai_mode,
        "options": options,
    }
    with store.connect() as db, db:
        db.execute(
            """
            INSERT INTO quick_adapt_proposals (
                proposal_id, itinerary_id, user_id, scenario, base_version, payload_json, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (
                proposal_id,
                itinerary_id,
                user_id,
                effective_scenario,
                itinerary["version"],
                json.dumps(stored_payload, ensure_ascii=False),
                store.utc_now(),
            ),
        )

    # Return public view (strip raw proposed_days bulk from options to keep mobile fast)
    public_options = [{k: v for k, v in opt.items() if k != "proposed_days"} for opt in options]
    return {
        "proposal_id": proposal_id,
        "itinerary_id": itinerary_id,
        "scenario": effective_scenario,
        "requested_scenario": payload.scenario,
        "day_number": payload.day_number,
        "base_version": itinerary["version"],
        "headline": headline,
        "rider_safety_tip": safety_tip,
        "ai_mode": ai_mode,
        "options": public_options,
    }


@router.post("/proposals/{proposal_id}/decision")
def decide_quick_adapt(
    proposal_id: str,
    payload: QuickDecisionInput,
    user_id: Annotated[str, Depends(current_user)],
):
    with store.connect() as db, db:
        db.execute("BEGIN IMMEDIATE")
        row = db.execute(
            "SELECT * FROM quick_adapt_proposals WHERE proposal_id = ? AND user_id = ?",
            (proposal_id, user_id),
        ).fetchone()
        if row is None:
            raise APIError(404, "NOT_FOUND", "Không tìm thấy đề xuất điều chỉnh.")
        itinerary = owned(db, row["itinerary_id"], user_id)

        if row["decision"] is not None:
            return {
                "proposal_id": proposal_id,
                "decision": row["decision"],
                "option_id": row["selected_option_id"],
                **_enrich_itinerary_response(user_id, itinerary),
            }

        if payload.decision == "ACCEPT":
            if itinerary["version"] != row["base_version"]:
                raise APIError(409, "STALE_PROPOSAL", "Lịch trình đã đổi; vui lòng bấm 1-Tap ADAPT lại.")
            stored = json.loads(row["payload_json"])
            selected = next((o for o in stored["options"] if o["option_id"] == payload.option_id), None)
            if selected is None:
                raise APIError(422, "INVALID_OPTION", "Phương án không thuộc đề xuất này.")
            apply_days(db, itinerary["itinerary_id"], selected["proposed_days"])
            itinerary = owned(db, itinerary["itinerary_id"], user_id)

        db.execute(
            """
            UPDATE quick_adapt_proposals
            SET decision = ?, selected_option_id = ?, decided_at = ?
            WHERE proposal_id = ?
            """,
            (payload.decision, payload.option_id, store.utc_now(), proposal_id),
        )

    if payload.decision == "ACCEPT":
        # Recalculate and persist budget & warnings so metadata stays 100% synced after ADAPT
        meta = ustore.get_itinerary_metadata(itinerary["itinerary_id"])
        profile = ustore.get_rider_profile(user_id)
        catalog = ustore.rich_catalog_by_id(user_id)
        origin_point = meta.get("origin") or _resolve_origin(None, None, None)
        stay_place = catalog.get(meta.get("stay_place_id") or "") or catalog["DL-STAY-001"]
        updated_budget = _estimate_budget_exact(
            itinerary["days"],
            stay_place,
            origin_point,
            catalog,
            meta.get("budget_tier", "MODERATE"),
            meta.get("budget_vnd"),
        )
        updated_warnings = analyze_itinerary_warnings(
            itinerary["days"],
            origin_point=origin_point,
            stay_place=stay_place,
            catalog=catalog,
            profile=profile,
            budget_info=updated_budget,
            trip_pace=meta.get("trip_pace", "BALANCED"),
        )
        ustore.save_itinerary_metadata(
            itinerary["itinerary_id"],
            {
                **meta,
                "estimated_budget": updated_budget,
                "warnings": updated_warnings,
            },
        )

    return {
        "proposal_id": proposal_id,
        "decision": payload.decision,
        "option_id": payload.option_id,
        **_enrich_itinerary_response(user_id, itinerary),
    }
