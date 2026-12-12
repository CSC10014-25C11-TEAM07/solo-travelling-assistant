"""Live Journey Tracking, Demo Ride Simulator, Solo Safety Check-in Timer & Trip Recap."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Annotated, Any, Literal

from fastapi import APIRouter, Depends
from pydantic import BaseModel, ConfigDict, Field

import external_services as ext
import itinerary_store as store
from itinerary_api import APIError, current_user, owned
from plan_v2 import _enrich_itinerary_response, build_day_route_stops
import upgrade_store as ustore

router = APIRouter(prefix="/api/v2/tracking", tags=["Live Tracking & Safety Companion"])


class LocationUpdateInput(BaseModel):
    model_config = ConfigDict(extra="ignore")
    lat: float = Field(ge=-90, le=90)
    lng: float = Field(ge=-180, le=180)
    day_number: int = Field(default=1, ge=1, le=5)


class SimulateInput(BaseModel):
    model_config = ConfigDict(extra="ignore")
    enabled: bool = True
    progress: float = Field(default=0.0, ge=0.0, le=1.0)
    day_number: int = Field(default=1, ge=1, le=5)
    inject_event: Literal["NONE", "RAIN_BAOLOC", "TRAFFIC_PRENN", "FATIGUE", "RAIN_DALAT"] = "NONE"


class SafetyTimerInput(BaseModel):
    model_config = ConfigDict(extra="ignore")
    action: Literal["START", "CHECK_IN", "CANCEL"]
    duration_minutes: int = Field(default=45, ge=5, le=240)
    checkpoint_note: str = Field(default="Đang vượt Đèo Bảo Lộc — sẽ check-in khi tới Bảo Lộc", max_length=200)


class CheckinInput(BaseModel):
    model_config = ConfigDict(extra="ignore")
    activity_id: str = Field(min_length=1, max_length=128)
    base_version: int = Field(ge=1)


class JournalInput(BaseModel):
    model_config = ConfigDict(extra="ignore")
    activity_id: str | None = None
    place_name: str = Field(default="", max_length=120)
    note: str = Field(default="", max_length=1000)
    mood: Literal["AMAZING", "GREAT", "TIRED", "RAINY"] = "GREAT"
    actual_cost_vnd: int = Field(default=0, ge=0)
    expense_category: Literal["FUEL", "STAY", "FOOD", "COFFEE_TICKET", "REPAIR_OTHER", "OTHER"] = "OTHER"


def _infer_phase(
    itinerary: dict[str, Any],
    day_number: int,
    lat: float,
    lng: float,
    origin_point: dict[str, Any] | None = None,
) -> str:
    total_days = len(itinerary["days"])
    all_done = all(
        a["status"] != "PENDING"
        for d in itinerary["days"]
        for a in d["activities"]
    )
    if all_done:
        return "COMPLETED"
    origin_lat = float((origin_point or {}).get("lat", 10.7798))
    origin_lng = float((origin_point or {}).get("lng", 106.6990))
    dist_dalat = ustore.haversine_km(lat, lng, 11.9408, 108.4451)
    dist_hcmc = ustore.haversine_km(lat, lng, origin_lat, origin_lng)
    if day_number == 1:
        if dist_hcmc < 15 and all(a["status"] == "PENDING" for a in itinerary["days"][0]["activities"]):
            return "PREP"
        return "IN_DALAT" if dist_dalat < 20 else "EN_ROUTE_TO_DALAT"
    if day_number == total_days:
        return "COMPLETED" if dist_hcmc < 15 else "EN_ROUTE_HOME"
    return "IN_DALAT"


def _day_waypoints(
    day: dict[str, Any],
    day_number: int,
    total_days: int,
    stay_place: dict[str, Any],
    catalog: dict[str, dict[str, Any]],
    origin_point: dict[str, Any] | None = None,
) -> list[dict[str, Any]]:
    """Collect ordered map markers with coordinates using the unified route builder."""
    return build_day_route_stops(day, day_number, total_days, origin_point, stay_place, catalog)


def _interpolate_polyline(coords: list[list[float]], progress: float) -> tuple[float, float]:
    if not coords:
        return 11.9408, 108.4451
    if len(coords) == 1 or progress <= 0.0:
        return float(coords[0][0]), float(coords[0][1])
    if progress >= 1.0:
        return float(coords[-1][0]), float(coords[-1][1])
    seg_lengths = [
        ustore.haversine_km(a[0], a[1], b[0], b[1])
        for a, b in zip(coords, coords[1:])
    ]
    total = sum(seg_lengths) or 1.0
    target = progress * total
    walked = 0.0
    for (a, b), seg in zip(zip(coords, coords[1:]), seg_lengths):
        if walked + seg >= target and seg > 0:
            ratio = (target - walked) / seg
            return (
                round(a[0] + (b[0] - a[0]) * ratio, 5),
                round(a[1] + (b[1] - a[1]) * ratio, 5),
            )
        walked += seg
    return float(coords[-1][0]), float(coords[-1][1])


def _next_pending_context(
    day: dict[str, Any],
    lat: float,
    lng: float,
    catalog: dict[str, dict[str, Any]],
) -> dict[str, Any] | None:
    for a in sorted(day["activities"], key=lambda x: (x["start_time"], x["activity_id"])):
        if a["status"] != "PENDING":
            continue
        pid = a.get("place_id")
        if pid and pid in catalog:
            p = catalog[pid]
            dist = round(ustore.haversine_km(lat, lng, p["lat"], p["lng"]), 2)
            eta = ustore.estimate_motorbike_minutes(lat, lng, p["lat"], p["lng"])
            stop_dict = {
                "lat": p["lat"],
                "lng": p["lng"],
                "name": p["name"],
                "canonical_name": p["name"],
                "address": p.get("address", ""),
                "use_coords": pid == "EN-MADAGUI",
            }
            return {
                "activity_id": a["activity_id"],
                "name": a["name"],
                "type": a["type"],
                "time": f"{a['start_time']}–{a['end_time']}",
                "distance_km": dist,
                "eta_minutes": eta,
                "auto_checkin_ready": dist <= 0.45,
                "place_id": pid,
                "lat": p["lat"],
                "lng": p["lng"],
                "google_maps_nav_url": ext.build_google_maps_single_leg_url(lat, lng, stop_dict),
            }
    return None


@router.get("/{itinerary_id}/map-data")
def get_map_data(
    itinerary_id: str,
    day_number: int = 1,
    user_id: Annotated[str, Depends(current_user)] = "",
):
    with store.connect() as db:
        itinerary = owned(db, itinerary_id, user_id)
    total_days = len(itinerary["days"])
    day_number = max(1, min(total_days, day_number))
    day = next(d for d in itinerary["days"] if d["day_number"] == day_number)
    meta = ustore.get_itinerary_metadata(itinerary_id)
    catalog = ustore.rich_catalog_by_id(user_id)
    stay_place = catalog.get(meta.get("stay_place_id") or "") or catalog["DL-STAY-001"]
    origin_point = meta.get("origin")

    markers = _day_waypoints(day, day_number, total_days, stay_place, catalog, origin_point=origin_point)
    wp_coords = [(m["lat"], m["lng"]) for m in markers]
    route = ext.fetch_osrm_route(wp_coords, alternatives=(day_number in (1, total_days)))
    google_maps_dir_url = ext.build_google_maps_dir_url(markers)
    tracking = ustore.get_tracking_state(itinerary_id)
    weather = ext.fetch_corridor_weather(day["date"])

    # Resolve accurate rider position: simulation > fresh GPS > latest checked-in DONE stop > anchor
    if tracking["simulation_enabled"]:
        rider_lat, rider_lng = _interpolate_polyline(route["coordinates"], tracking["simulation_progress"])
        pos_source = "SIMULATION"
    else:
        rider_lat, rider_lng, pos_source = ustore.infer_active_rider_position(
            itinerary,
            tracking,
            catalog,
            metadata=meta,
            day_number=day_number,
        )

    # Attach direct turn-by-turn Google Maps navigation link to each marker
    for m in markers:
        m["google_maps_nav_url"] = ext.build_google_maps_single_leg_url(rider_lat, rider_lng, m)

    next_stop = _next_pending_context(day, rider_lat, rider_lng, catalog)
    nearby_utilities = [
        p for p in ustore.query_rich_places(
            user_id=user_id, category="UTILITY", lat=rider_lat, lng=rider_lng, radius_km=40.0, limit=6
        )
        if not p["place_id"].startswith("UT-MED")
    ][:4]
    is_corridor_day = day_number == 1 or day_number == total_days

    return {
        "itinerary_id": itinerary_id,
        "day_number": day_number,
        "date": day["date"],
        "theme": meta["day_themes"].get(str(day_number), f"Ngày {day_number}"),
        "origin": origin_point,
        "google_maps_dir_url": google_maps_dir_url,
        "next_stop_maps_url": next_stop["google_maps_nav_url"] if next_stop else google_maps_dir_url,
        "motorbike_route_notice": (
            "Tuyến liên tỉnh mở bằng chế độ đường bộ tiêu chuẩn để tránh lỗi giới hạn mô tô trên Google Maps. "
            "Xe máy lưu ý bật 'Tránh đường cao tốc' và đi theo trục QL1A → Ngã tư Dầu Giây → QL20."
            if is_corridor_day
            else "Tuyến nội/ngoại thành Đà Lạt hỗ trợ trực tiếp chế độ xe máy 2 bánh trên Google Maps."
        ),
        "markers": markers,
        "route": route,
        "rider_position": {"lat": rider_lat, "lng": rider_lng, "source": pos_source},
        "tracking": tracking,
        "next_stop": next_stop,
        "nearby_utilities": nearby_utilities,
        "weather": weather,
    }


@router.post("/{itinerary_id}/checkin")
def checkin_stop_and_sync(
    itinerary_id: str,
    payload: CheckinInput,
    user_id: Annotated[str, Depends(current_user)],
):
    """Atomically check in a stop (DONE), auto-complete its preceding PENDING TRAVEL legs,
    and update rider tracking coordinates so Live Map, Timeline, and ADAPT stay 100% synced.
    """
    now = store.utc_now()
    catalog = ustore.rich_catalog_by_id(user_id)
    meta = ustore.get_itinerary_metadata(itinerary_id)
    target_place_id: str | None = None
    target_day_number = 1

    with store.connect() as db:
        db.execute("BEGIN IMMEDIATE")
        try:
            itinerary = owned(db, itinerary_id, user_id)
            if store.current_id(db, user_id) != itinerary_id:
                raise APIError(409, "NOT_CURRENT_ITINERARY", "Chỉ có thể check-in trên lịch trình hiện hành.")
            if itinerary["version"] != payload.base_version:
                raise APIError(409, "STALE_ITINERARY", "Lịch trình đã được cập nhật. Vui lòng tải lại.")

            target_day = None
            target_act = None
            for d in itinerary["days"]:
                for a in d["activities"]:
                    if a["activity_id"] == payload.activity_id:
                        target_day = d
                        target_act = a
                        break
                if target_act:
                    break
            if not target_act or not target_day:
                raise APIError(404, "ACTIVITY_NOT_FOUND", "Không tìm thấy hoạt động cần check-in.")
            if target_act["status"] in ("DROPPED", "REPLACED"):
                raise APIError(409, "INVALID_ACTIVITY_STATUS", "Hoạt động này đã bị thay thế hoặc hủy bỏ.")

            target_place_id = target_act.get("place_id")
            target_day_number = int(target_day["day_number"])

            if target_act["status"] != "DONE":
                # Auto-complete preceding PENDING TRAVEL legs on the same day so Timeline never desyncs!
                ordered_acts = sorted(target_day["activities"], key=lambda x: (x["start_time"], x["activity_id"]))
                to_complete: list[str] = [target_act["activity_id"]]
                for act in ordered_acts:
                    if act["activity_id"] == target_act["activity_id"]:
                        break
                    if act["status"] == "PENDING" and act["type"] == "TRAVEL":
                        to_complete.append(act["activity_id"])

                for aid in to_complete:
                    db.execute(
                        "UPDATE activities SET status = 'DONE', completed_at = COALESCE(completed_at, ?) WHERE activity_id = ?",
                        (now, aid),
                    )
                db.execute(
                    "UPDATE itineraries SET version = version + 1 WHERE itinerary_id = ?",
                    (itinerary_id,),
                )
            db.commit()
            updated_itinerary = owned(db, itinerary_id, user_id)
        except Exception:
            db.rollback()
            raise

    # Sync rider tracking coordinates to checked-in stop so Live Map & ADAPT never stay stuck at HCMC!
    if target_place_id and target_place_id in catalog:
        pl = catalog[target_place_id]
        lat, lng = float(pl["lat"]), float(pl["lng"])
        phase = _infer_phase(updated_itinerary, target_day_number, lat, lng, origin_point=meta.get("origin"))
        tracking = ustore.upsert_tracking_state(
            itinerary_id,
            {
                "current_phase": phase,
                "current_lat": lat,
                "current_lng": lng,
                "active_day_number": target_day_number,
                "active_activity_id": None,
                "simulation_enabled": False,
            },
        )
    else:
        tracking = ustore.get_tracking_state(itinerary_id)

    enriched = _enrich_itinerary_response(user_id, updated_itinerary)
    return {**enriched, "tracking": tracking}


@router.post("/{itinerary_id}/location")
def update_live_location(
    itinerary_id: str,
    payload: LocationUpdateInput,
    user_id: Annotated[str, Depends(current_user)],
):
    with store.connect() as db:
        itinerary = owned(db, itinerary_id, user_id)
    day = next((d for d in itinerary["days"] if d["day_number"] == payload.day_number), itinerary["days"][0])
    meta = ustore.get_itinerary_metadata(itinerary_id)
    catalog = ustore.rich_catalog_by_id(user_id)
    phase = _infer_phase(itinerary, payload.day_number, payload.lat, payload.lng, origin_point=meta.get("origin"))
    next_stop = _next_pending_context(day, payload.lat, payload.lng, catalog)

    tracking = ustore.upsert_tracking_state(
        itinerary_id,
        {
            "current_phase": phase,
            "current_lat": payload.lat,
            "current_lng": payload.lng,
            "active_day_number": payload.day_number,
            "active_activity_id": next_stop["activity_id"] if next_stop else None,
            "simulation_enabled": False,
        },
    )
    return {"tracking": tracking, "next_stop": next_stop}


@router.post("/{itinerary_id}/simulate")
def simulate_ride(
    itinerary_id: str,
    payload: SimulateInput,
    user_id: Annotated[str, Depends(current_user)],
):
    """Demo Ride Simulator for classroom/presentation testing without physically riding to Da Lat."""
    with store.connect() as db:
        itinerary = owned(db, itinerary_id, user_id)
    total_days = len(itinerary["days"])
    dnum = max(1, min(total_days, payload.day_number))
    day = next(d for d in itinerary["days"] if d["day_number"] == dnum)
    meta = ustore.get_itinerary_metadata(itinerary_id)
    catalog = ustore.rich_catalog_by_id(user_id)
    stay_place = catalog.get(meta.get("stay_place_id") or "") or catalog["DL-STAY-001"]
    origin_point = meta.get("origin")

    markers = _day_waypoints(day, dnum, total_days, stay_place, catalog, origin_point=origin_point)
    route = ext.fetch_osrm_route([(m["lat"], m["lng"]) for m in markers])
    sim_lat, sim_lng = _interpolate_polyline(route["coordinates"], payload.progress)

    # Event presets automatically jump to dramatic realistic spots & return proactive AI alert!
    proactive_alert = None
    if payload.inject_event == "RAIN_BAOLOC":
        sim_lat, sim_lng = 11.4250, 107.6450  # Chân Đèo Bảo Lộc
        proactive_alert = {
            "scenario": "RAIN",
            "severity": "HIGH",
            "title": "🌧️ Cảnh báo mưa lớn tại Đèo Bảo Lộc!",
            "message": "Radar thời tiết phát hiện mưa lớn trên đèo. Bấm 1-Tap ADAPT để tìm trạm trú mưa gần nhất và tính lại giờ an toàn.",
        }
    elif payload.inject_event == "TRAFFIC_PRENN":
        sim_lat, sim_lng = 11.7950, 108.4150  # Chân Đèo Prenn
        proactive_alert = {
            "scenario": "TRAFFIC_INCIDENT",
            "severity": "MEDIUM",
            "title": "🚧 Kẹt xe kéo dài trên Đèo Prenn!",
            "message": "Tuyến Đèo Prenn đang ùn tắc (+35p). Bấm 1-Tap ADAPT để chuyển hướng sang Đèo Mimosa ngay.",
        }
    elif payload.inject_event == "RAIN_DALAT":
        sim_lat, sim_lng = 11.9408, 108.4451  # Hồ Xuân Hương
        proactive_alert = {
            "scenario": "RAIN",
            "severity": "MEDIUM",
            "title": "🌧️ Đà Lạt bất ngờ đổ mưa rào!",
            "message": "Hoạt động ngoài trời tiếp theo bị ảnh hưởng. Bấm 1-Tap ADAPT để đổi sang quán cafe/bảo tàng trong nhà gần bạn nhất.",
        }
    elif payload.inject_event == "FATIGUE":
        proactive_alert = {
            "scenario": "FATIGUE",
            "severity": "MEDIUM",
            "title": "😴 Bạn đã chạy liên tục gần ngưỡng nghỉ!",
            "message": "Theo Hồ sơ Tay lái, bạn nên dừng nghỉ hồi sức. Bấm 1-Tap ADAPT để chèn nghỉ +60p mà không rối lịch.",
        }

    phase = _infer_phase(itinerary, dnum, sim_lat, sim_lng, origin_point=origin_point)
    next_stop = _next_pending_context(day, sim_lat, sim_lng, catalog)
    tracking = ustore.upsert_tracking_state(
        itinerary_id,
        {
            "current_phase": phase,
            "current_lat": sim_lat,
            "current_lng": sim_lng,
            "active_day_number": dnum,
            "active_activity_id": next_stop["activity_id"] if next_stop else None,
            "simulation_enabled": payload.enabled,
            "simulation_progress": payload.progress,
            "last_weather_alert": proactive_alert["title"] if proactive_alert else "",
        },
    )
    return {
        "tracking": tracking,
        "rider_position": {"lat": sim_lat, "lng": sim_lng},
        "next_stop": next_stop,
        "proactive_alert": proactive_alert,
    }


@router.post("/{itinerary_id}/safety-timer")
def manage_safety_timer(
    itinerary_id: str,
    payload: SafetyTimerInput,
    user_id: Annotated[str, Depends(current_user)],
):
    with store.connect() as db:
        owned(db, itinerary_id, user_id)
    profile = ustore.get_rider_profile(user_id)
    current = ustore.get_tracking_state(itinerary_id)
    lat = current["current_lat"] or 11.4488
    lng = current["current_lng"] or 107.7022

    if payload.action == "START":
        due = (datetime.now(timezone.utc) + timedelta(minutes=payload.duration_minutes)).isoformat()
        tracking = ustore.upsert_tracking_state(
            itinerary_id,
            {
                "safety_checkin_active": True,
                "safety_checkin_due_at": due,
                "safety_checkin_note": payload.checkpoint_note,
                "safety_status": "ACTIVE",
            },
        )
    elif payload.action == "CHECK_IN":
        tracking = ustore.upsert_tracking_state(
            itinerary_id,
            {
                "safety_checkin_active": False,
                "safety_status": "CHECKED_IN",
            },
        )
    else:
        tracking = ustore.upsert_tracking_state(
            itinerary_id,
            {
                "safety_checkin_active": False,
                "safety_checkin_due_at": None,
                "safety_status": "IDLE",
            },
        )

    contact_name = profile.get("emergency_contact_name") or "Người thân"
    contact_phone = profile.get("emergency_contact_phone") or ""
    share_message = (
        f"[Solo Travelling Assistant · Safety Check-in]\n"
        f"Gửi {contact_name}: Mình đang đi tuyến TP.HCM ⇄ Đà Lạt.\n"
        f"Trạng thái: {tracking['safety_checkin_note'] or 'An toàn'}.\n"
        f"Vị trí hiện tại: https://maps.google.com/?q={lat:.5f},{lng:.5f}"
    )
    return {
        "tracking": tracking,
        "emergency_contact": {"name": contact_name, "phone": contact_phone},
        "share_message": share_message,
    }


@router.post("/{itinerary_id}/journal", status_code=201)
def create_journal_entry(
    itinerary_id: str,
    payload: JournalInput,
    user_id: Annotated[str, Depends(current_user)],
):
    with store.connect() as db:
        owned(db, itinerary_id, user_id)
    clean_note = payload.note.strip()
    clean_place = payload.place_name.strip()
    if not clean_note and payload.actual_cost_vnd <= 0:
        raise APIError(422, "EMPTY_JOURNAL_ENTRY", "Vui lòng nhập số tiền chi tiêu hoặc ghi chú cảm nhận.")
    if not clean_note and payload.actual_cost_vnd > 0:
        cat_labels = {
            "FUEL": "Đổ xăng",
            "STAY": "Lưu trú / Homestay",
            "FOOD": "Ăn uống",
            "COFFEE_TICKET": "Cà phê / Vé tham quan",
            "REPAIR_OTHER": "Sửa xe / Bảo dưỡng",
            "OTHER": "Chi phí chuyến đi",
        }
        clean_note = f"Ghi chi tiêu: {clean_place or cat_labels.get(payload.expense_category, 'Chi phí chuyến đi')}"
    entry = ustore.add_journal_entry(
        itinerary_id,
        clean_note,
        activity_id=payload.activity_id,
        place_name=clean_place,
        mood=payload.mood,
        actual_cost_vnd=payload.actual_cost_vnd,
        expense_category=payload.expense_category,
    )
    return {"entry": entry}


@router.delete("/{itinerary_id}/journal/{entry_id}")
def remove_journal_entry(
    itinerary_id: str,
    entry_id: str,
    user_id: Annotated[str, Depends(current_user)],
):
    with store.connect() as db:
        owned(db, itinerary_id, user_id)
    deleted = ustore.delete_journal_entry(itinerary_id, entry_id)
    if not deleted:
        raise APIError(404, "NOT_FOUND", "Không tìm thấy khoản chi tiêu / nhật ký cần xóa.")
    return {"deleted": True, "entry_id": entry_id}


@router.get("/{itinerary_id}/recap")
def get_trip_recap(
    itinerary_id: str,
    user_id: Annotated[str, Depends(current_user)],
):
    with store.connect() as db:
        itinerary = owned(db, itinerary_id, user_id)
    meta = ustore.get_itinerary_metadata(itinerary_id)
    journal = ustore.list_journal_entries(itinerary_id)
    checklist = ustore.list_checklist_items(itinerary_id)

    # Progress counts meaningful stops (VISIT / REST) so travel legs don't skew completion
    stop_acts = [
        a for d in itinerary["days"] for a in d["activities"]
        if a["status"] in ("PENDING", "DONE") and a["type"] != "TRAVEL"
    ]
    done_stops = [a for a in stop_acts if a["status"] == "DONE"]
    visited_places = [a["name"] for a in done_stops if a["type"] == "VISIT"]
    actual_spent = sum(e.get("actual_cost_vnd", 0) for e in journal)
    estimated_total = int(meta.get("estimated_budget", {}).get("total_vnd") or 0)
    budget_cap_vnd = meta.get("budget_vnd") or estimated_total or 0
    remaining_budget_vnd = budget_cap_vnd - actual_spent if budget_cap_vnd > 0 else 0
    budget_usage_pct = round((actual_spent / budget_cap_vnd) * 100) if budget_cap_vnd > 0 else 0
    progress_pct = round((len(done_stops) / len(stop_acts)) * 100) if stop_acts else 0

    expense_by_category: dict[str, int] = {
        "FUEL": 0,
        "STAY": 0,
        "FOOD": 0,
        "COFFEE_TICKET": 0,
        "REPAIR_OTHER": 0,
        "OTHER": 0,
    }
    for e in journal:
        cost = int(e.get("actual_cost_vnd") or 0)
        if cost <= 0:
            continue
        cat = str(e.get("expense_category") or "OTHER").upper()
        if cat not in expense_by_category:
            cat = "OTHER"
        expense_by_category[cat] += cost

    return {
        "itinerary_id": itinerary_id,
        "title": meta["title"],
        "dates": f"{itinerary['departure_date']} → {itinerary['return_date']}",
        "days_count": len(itinerary["days"]),
        "stay_place_name": meta.get("stay_place_name"),
        "progress_pct": progress_pct,
        "completed_activities": len(done_stops),
        "total_activities": len(stop_acts),
        "estimated_distance_km": 610 + max(0, len(itinerary["days"]) - 2) * 35,
        "passes_conquered": ["Đèo Bảo Lộc (10km)", "Đèo Prenn / Mimosa"],
        "visited_places": visited_places,
        "estimated_budget_vnd": estimated_total,
        "budget_cap_vnd": budget_cap_vnd,
        "actual_spent_vnd": actual_spent,
        "remaining_budget_vnd": remaining_budget_vnd,
        "budget_usage_pct": budget_usage_pct,
        "expense_by_category": expense_by_category,
        "checklist_done": sum(1 for c in checklist if c["is_checked"]),
        "checklist_total": len(checklist),
        "journal_entries": journal,
    }
