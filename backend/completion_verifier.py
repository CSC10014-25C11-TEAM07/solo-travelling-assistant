"""Multi-Signal Proof-of-Completion & Anti-Cheat Verification Engine (v3).

Verifies real-world completion of any trip across any destination using 5 signals:
1. Adaptive geofence (250m urban / 500m outdoor parks & lakes) + GPS accuracy guard (<= 300m).
2. Kinematic anti-teleportation check (implied speed <= 120 km/h & rapid-burst guard).
3. Calendar window coherence ([start_date - 1d, end_date + 1d] & no future-trip verification).
4. Optional photo-assisted highland tolerance (PHOTO_ASSISTED = 0.6 credit when noisy signal 300-1500m).
5. Offline chronological batch verification.

Thresholds (locked):
- VERIFIED: >= 70% meaningful stops visited, >= 60% of visited stops GPS_VERIFIED (min 2 stops, or 1 if 1-stop trip),
  verification_score >= 70, 0 IMPOSSIBLE_SPEED flags, today >= start_date.
- PARTIALLY_VERIFIED: >= 50% meaningful stops visited, >= 1 GPS_VERIFIED stop (or 30 <= score < 70),
  0 IMPOSSIBLE_SPEED flags, today >= start_date.
- SELF_LOGGED: personal memory journal only (no verified passport seal, no achievement credit).
"""

from __future__ import annotations

from datetime import date, datetime, timedelta, timezone
import hashlib
import os
import re
from typing import Any
import unicodedata

import travel_store as tstore

VN_TZ = timezone(timedelta(hours=7))

MEANINGFUL_ITEM_TYPES = frozenset({"SIGHTSEEING", "FOOD", "CAFE", "ACTIVITY"})

# Confirmed production thresholds
VERIFIED_MIN_VISITED_RATIO = 0.70
VERIFIED_MIN_GPS_RATIO = 0.60
VERIFIED_MIN_SCORE = 70
PARTIAL_MIN_VISITED_RATIO = 0.50
PARTIAL_MIN_SCORE = 30

URBAN_BASE_RADIUS_M = 250.0
WIDE_AREA_BASE_RADIUS_M = 500.0
MAX_ACCURACY_BUFFER_M = 250.0
MAX_EFFECTIVE_RADIUS_M = 800.0
MAX_GPS_ACCURACY_M = 300.0
MAX_PHOTO_ASSISTED_ACCURACY_M = 1500.0

TELEPORT_MIN_DISTANCE_KM = 1.5
TELEPORT_MAX_SPEED_KMH = 120.0
RAPID_BURST_MIN_DISTANCE_KM = 1.0
RAPID_BURST_MIN_SECONDS = 300.0

WIDE_AREA_KEYWORDS = (
    "ho ", "thac ", "doi ", "nui ", "vuon ", "bien ", "bai ", "dao ",
    "rung ", "cong vien", "thung lung", "lang hoa", "khu du lich",
    "cho dem", "ban dao", "deo ", "suoi ", "dinh ", "quang truong",
    "san bay", "ben tau", "lake", "park", "beach", "mountain", "valley",
    "waterfall", "hill", "garden", "island", "forest", "trail",
)


def _norm(text: str) -> str:
    raw = (text or "").strip().lower().replace("đ", "d")
    decomposed = unicodedata.normalize("NFD", raw)
    stripped = "".join(ch for ch in decomposed if unicodedata.category(ch) != "Mn")
    return re.sub(r"\s+", " ", stripped).strip()


def is_simulated_checkin_enabled() -> bool:
    """Strictly OFF in production; only enabled in automated/internal test environments."""
    return (os.environ.get("STA_ALLOW_SIMULATED_CHECKIN") or "").strip() == "1"


def parse_iso_timestamp(ts: str | None) -> datetime:
    if not ts:
        return datetime.now(timezone.utc)
    s = str(ts).strip()
    if s.endswith("Z"):
        s = s[:-1] + "+00:00"
    try:
        dt = datetime.fromisoformat(s)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt.astimezone(timezone.utc)
    except Exception:
        return datetime.now(timezone.utc)


def local_date_vn(dt: datetime | None = None) -> date:
    base = dt if dt is not None else datetime.now(timezone.utc)
    if base.tzinfo is None:
        base = base.replace(tzinfo=timezone.utc)
    return base.astimezone(VN_TZ).date()


def is_wide_area_item(item: dict[str, Any]) -> bool:
    env = str(item.get("environment") or "").upper()
    if env == "OUTDOOR":
        return True
    norm_title = f" {_norm(str(item.get('title') or ''))} "
    return any(kw in norm_title for kw in WIDE_AREA_KEYWORDS)


def base_geofence_radius_m(item: dict[str, Any]) -> float:
    return WIDE_AREA_BASE_RADIUS_M if is_wide_area_item(item) else URBAN_BASE_RADIUS_M


def is_meaningful_stop(item: dict[str, Any]) -> bool:
    if str(item.get("status") or "").upper() == "SKIPPED":
        return False
    itype = str(item.get("item_type") or "").upper()
    if itype not in MEANINGFUL_ITEM_TYPES:
        return False
    title_norm = _norm(str(item.get("title") or ""))
    if any(k in title_norm for k in ("ve noi luu tru", "ve khach san", "nhan phong", "tra phong", "check-in khach san", "check-out")):
        return False
    return True


def evaluate_stop_checkin(
    *,
    trip: dict[str, Any],
    item: dict[str, Any],
    existing_checkins: list[dict[str, Any]],
    user_lat: float | None,
    user_lng: float | None,
    accuracy_m: float | None,
    captured_at: str | None = None,
    has_photo: bool = False,
    now_dt: datetime | None = None,
) -> dict[str, Any]:
    """Evaluate a single stop check-in against all 5 anti-cheat & verification signals."""
    event_dt = parse_iso_timestamp(captured_at) if captured_at else (now_dt or datetime.now(timezone.utc))
    event_local_date = local_date_vn(event_dt)

    start_d = date.fromisoformat(str(trip["start_date"])[:10])
    end_d = date.fromisoformat(str(trip["end_date"])[:10])
    window_start = start_d - timedelta(days=1)
    window_end = end_d + timedelta(days=1)

    flags: list[str] = []
    in_calendar_window = window_start <= event_local_date <= window_end
    if not in_calendar_window:
        flags.append("OUTSIDE_TRIP_WINDOW")

    item_lat = item.get("lat")
    item_lng = item.get("lng")
    distance_m: float | None = None
    implied_speed_kmh: float | None = None
    base_radius = base_geofence_radius_m(item)
    eff_radius = base_radius

    if user_lat is None or user_lng is None:
        flags.append("NO_GPS_SIGNAL")
        return {
            "method": "SELF_LOGGED",
            "trust_weight": 0.0,
            "distance_m": None,
            "effective_radius_m": round(base_radius, 1),
            "implied_speed_kmh": None,
            "flags": flags,
            "checked_in_at": event_dt.strftime("%Y-%m-%dT%H:%M:%SZ"),
            "feedback_vi": "Đã lưu điểm dừng vào Nhật ký chuyến đi.",
        }

    if item_lat is None or item_lng is None:
        flags.append("STOP_MISSING_COORDS")
    else:
        distance_m = round(tstore.haversine_km(float(user_lat), float(user_lng), float(item_lat), float(item_lng)) * 1000.0, 1)

    acc_val = float(accuracy_m) if accuracy_m is not None else None
    if acc_val is None or acc_val > MAX_GPS_ACCURACY_M:
        flags.append("LOW_GPS_ACCURACY")
    eff_radius = min(MAX_EFFECTIVE_RADIUS_M, base_radius + min(max(0.0, acc_val or 0.0), MAX_ACCURACY_BUFFER_M))

    if distance_m is not None and distance_m > eff_radius:
        flags.append("OUT_OF_GEOFENCE")

    # Signal 2: Kinematic Anti-Teleportation against the closest prior GPS check-in in this trip
    other_gps = [
        c for c in existing_checkins
        if c.get("item_id") != item.get("item_id")
        and c.get("user_lat") is not None
        and c.get("user_lng") is not None
    ]
    if other_gps:
        # Compare against the nearest chronological check-in (before event_dt if possible, else nearest overall)
        prior = [c for c in other_gps if parse_iso_timestamp(c.get("checked_in_at")) <= event_dt]
        ref_pool = prior if prior else other_gps
        ref = min(ref_pool, key=lambda c: abs((event_dt - parse_iso_timestamp(c.get("checked_in_at"))).total_seconds()))
        ref_dt = parse_iso_timestamp(ref.get("checked_in_at"))
        delta_sec = abs((event_dt - ref_dt).total_seconds())
        jump_km = tstore.haversine_km(float(ref["user_lat"]), float(ref["user_lng"]), float(user_lat), float(user_lng))
        if jump_km > 0.05:
            hours = max(delta_sec / 3600.0, 1.0 / 3600.0)
            implied_speed_kmh = round(jump_km / hours, 1)
        else:
            implied_speed_kmh = 0.0

        if jump_km >= TELEPORT_MIN_DISTANCE_KM and (implied_speed_kmh or 0.0) > TELEPORT_MAX_SPEED_KMH:
            flags.append("IMPOSSIBLE_SPEED")
        if jump_km > RAPID_BURST_MIN_DISTANCE_KM and delta_sec < RAPID_BURST_MIN_SECONDS:
            flags.append("RAPID_BURST")

    has_anti_cheat_flag = ("IMPOSSIBLE_SPEED" in flags) or ("RAPID_BURST" in flags)
    method = "SELF_LOGGED"
    trust_weight = 0.0

    if (
        not has_anti_cheat_flag
        and in_calendar_window
        and distance_m is not None
        and acc_val is not None
        and acc_val <= MAX_GPS_ACCURACY_M
        and distance_m <= eff_radius
    ):
        method = "GPS_VERIFIED"
        trust_weight = 1.0
        feedback_vi = "Đã check-in tại điểm dừng!"
    elif (
        not has_anti_cheat_flag
        and in_calendar_window
        and has_photo
        and distance_m is not None
        and acc_val is not None
        and MAX_GPS_ACCURACY_M < acc_val <= MAX_PHOTO_ASSISTED_ACCURACY_M
        and distance_m <= max(1500.0, base_radius + acc_val)
    ):
        method = "PHOTO_ASSISTED"
        trust_weight = 0.6
        feedback_vi = "Đã lưu check-in kèm ảnh kỷ niệm của bạn."
    else:
        feedback_vi = "Đã lưu điểm dừng vào Nhật ký chuyến đi."

    return {
        "method": method,
        "trust_weight": trust_weight,
        "distance_m": distance_m,
        "effective_radius_m": round(eff_radius, 1),
        "implied_speed_kmh": implied_speed_kmh,
        "flags": flags,
        "checked_in_at": event_dt.strftime("%Y-%m-%dT%H:%M:%SZ"),
        "feedback_vi": feedback_vi,
    }


def _compute_verified_distance_km(
    checkins: list[dict[str, Any]],
    items_by_id: dict[str, dict[str, Any]],
) -> float:
    verified = [
        c for c in checkins
        if c.get("method") in ("GPS_VERIFIED", "PHOTO_ASSISTED")
        and "IMPOSSIBLE_SPEED" not in (c.get("flags") or [])
    ]
    verified.sort(key=lambda c: parse_iso_timestamp(c.get("checked_in_at")))
    total = 0.0
    prev_pt: tuple[float, float] | None = None
    for c in verified:
        lat = c.get("user_lat")
        lng = c.get("user_lng")
        if lat is None or lng is None:
            it = items_by_id.get(str(c.get("item_id") or ""))
            if it and it.get("lat") is not None and it.get("lng") is not None:
                lat, lng = float(it["lat"]), float(it["lng"])
        if lat is None or lng is None:
            continue
        if prev_pt is not None:
            leg = tstore.haversine_km(prev_pt[0], prev_pt[1], float(lat), float(lng))
            if 0.05 <= leg <= 80.0:
                total += leg * 1.25
        prev_pt = (float(lat), float(lng))
    return round(total, 1)


def _build_verification_hash(trip: dict[str, Any], tier: str, gps_count: int) -> str:
    dest_code = re.sub(r"[^A-Z0-9]", "", _norm(str(trip.get("destination_id") or "TR")).upper())[:3] or "TRV"
    raw = f"{trip.get('trip_id')}|{trip.get('user_id')}|{tier}|{gps_count}|{trip.get('start_date')}"
    digest = hashlib.sha256(raw.encode("utf-8")).hexdigest()[:6].upper()
    return f"ST-{dest_code}-{digest}"


def derive_trip_persona(trip: dict[str, Any], visited_items: list[dict[str, Any]], checkins_by_item: dict[str, dict[str, Any]]) -> dict[str, str]:
    """Generate a destination-neutral Vietnamese traveler persona based on actual visited stops."""
    dest_name = str(trip.get("destination_name") or "hành trình").strip()
    group = str(trip.get("travel_group") or "SOLO").upper()
    if not visited_items:
        return {
            "title_vi": "Người Lên Hành Trình Chu Đáo",
            "subtitle_vi": f"Đã lưu giữ kỷ niệm tại {dest_name}.",
        }

    food_count = 0
    cafe_count = 0
    nature_count = 0
    culture_count = 0
    early_bird_count = 0

    for it in visited_items:
        itype = str(it.get("item_type") or "").upper()
        norm_t = f" {_norm(str(it.get('title') or ''))} "
        if itype == "FOOD":
            food_count += 1
        elif itype == "CAFE":
            cafe_count += 1
        if str(it.get("environment") or "").upper() == "OUTDOOR" or any(
            k in norm_t for k in ("thac ", "ho ", "doi ", "nui ", "bien ", "vuon ", "rung ", "dao ", "suoi ", "san may")
        ):
            nature_count += 1
        if any(
            k in norm_t for k in ("bao tang", "chua ", "nha tho", "di tich", "dinh ", "lang ", "pho co", "thap ", "van mieu", "kien truc")
        ):
            culture_count += 1
        chk = checkins_by_item.get(str(it.get("item_id") or ""))
        st_time = str(it.get("start_time") or "")
        if st_time and st_time <= "06:30":
            early_bird_count += 1
        elif chk and chk.get("checked_in_at"):
            dt_vn = parse_iso_timestamp(chk["checked_in_at"]).astimezone(VN_TZ)
            if dt_vn.hour < 6 or (dt_vn.hour == 6 and dt_vn.minute <= 30):
                early_bird_count += 1

    total = len(visited_items)
    if early_bird_count >= 1:
        return {
            "title_vi": "Người Săn Bình Minh",
            "subtitle_vi": f"Chào ngày mới thật sớm giữa nhịp sống {dest_name}.",
        }
    if food_count >= max(3, int(round(total * 0.4))):
        return {
            "title_vi": "Tín Đồ Ẩm Thực Bản Địa",
            "subtitle_vi": f"Khám phá trọn vẹn hương vị đặc trưng của {dest_name}.",
        }
    if cafe_count >= max(2, int(round(total * 0.35))):
        return {
            "title_vi": "Người Thưởng Thức Chậm Rãi",
            "subtitle_vi": f"Tận hưởng những khoảng lặng đầy cảm hứng tại {dest_name}.",
        }
    if culture_count >= 2:
        return {
            "title_vi": "Nhà Khám Phá Văn Hóa & Di Sản",
            "subtitle_vi": f"Lắng nghe câu chuyện kiến trúc và lịch sử tại {dest_name}.",
        }
    if nature_count >= max(2, int(round(total * 0.4))):
        return {
            "title_vi": "Tâm Hồn Chạm Thiên Nhiên",
            "subtitle_vi": f"Hòa mình vào cảnh sắc nguyên bản của {dest_name}.",
        }
    if group == "SOLO":
        return {
            "title_vi": "Lữ Khách Độc Hành Bản Lĩnh",
            "subtitle_vi": f"Tự do làm chủ từng khoảnh khắc trên hành trình {dest_name}.",
        }
    return {
        "title_vi": "Nhà Lữ Hành Cân Bằng",
        "subtitle_vi": f"Kết hợp hài hòa giữa trải nghiệm, ẩm thực và thư giãn tại {dest_name}.",
    }


def evaluate_trip_completion(
    trip: dict[str, Any],
    checkins: list[dict[str, Any]] | None = None,
    *,
    now_dt: datetime | None = None,
) -> dict[str, Any]:
    """Compute the full verification verdict, score (0..100), transparent criteria & distances."""
    now_ref = now_dt or datetime.now(timezone.utc)
    today_vn = local_date_vn(now_ref)
    start_d = date.fromisoformat(str(trip["start_date"])[:10])
    is_future_trip = today_vn < start_d

    all_items: list[dict[str, Any]] = []
    for day in trip.get("days") or []:
        for it in day.get("items") or []:
            all_items.append(it)
    items_by_id = {str(it["item_id"]): it for it in all_items}

    chk_list = checkins if checkins is not None else (trip.get("checkins") or [])
    checkins_by_item = {str(c["item_id"]): c for c in chk_list}

    meaningful_items = [it for it in all_items if is_meaningful_stop(it)]
    if not meaningful_items:
        meaningful_items = [it for it in all_items if str(it.get("status") or "").upper() != "SKIPPED"]

    total_meaningful = len(meaningful_items)
    visited_items = [it for it in meaningful_items if str(it.get("status") or "").upper() == "VISITED"]
    visited_count = len(visited_items)
    visited_ratio = (visited_count / total_meaningful) if total_meaningful > 0 else 0.0

    gps_verified_count = 0
    photo_assisted_count = 0
    effective_verified_credits = 0.0
    missing_gps_items: list[dict[str, Any]] = []

    for it in visited_items:
        c = checkins_by_item.get(str(it["item_id"]))
        if c and c.get("method") == "GPS_VERIFIED":
            gps_verified_count += 1
            effective_verified_credits += float(c.get("trust_weight") or 1.0)
        elif c and c.get("method") == "PHOTO_ASSISTED":
            photo_assisted_count += 1
            effective_verified_credits += float(c.get("trust_weight") or 0.6)
        else:
            missing_gps_items.append({
                "item_id": it["item_id"],
                "title": it["title"],
                "start_time": it["start_time"],
                "reason": (c.get("flags") or ["SELF_LOGGED"])[0] if c else "NO_CHECKIN",
            })

    unvisited_items = [
        {"item_id": it["item_id"], "title": it["title"], "start_time": it["start_time"]}
        for it in meaningful_items
        if str(it.get("status") or "").upper() != "VISITED"
    ]

    gps_ratio = (gps_verified_count / visited_count) if visited_count > 0 else 0.0
    effective_ratio = (effective_verified_credits / visited_count) if visited_count > 0 else 0.0
    min_gps_required = 1 if total_meaningful <= 1 else 2

    teleport_flags_count = sum(
        1 for c in chk_list if "IMPOSSIBLE_SPEED" in (c.get("flags") or [])
    )
    rapid_burst_count = sum(
        1 for c in chk_list if "RAPID_BURST" in (c.get("flags") or [])
    )

    # Calibrated 0..100 verification score matching 70% visited / 60% GPS rules
    if effective_verified_credits <= 0.0:
        score = min(25, int(round(visited_ratio * 25.0)))
    else:
        completion_pts = min(
            40.0,
            min(1.0, visited_ratio / VERIFIED_MIN_VISITED_RATIO) * 30.0
            + max(0.0, visited_ratio - VERIFIED_MIN_VISITED_RATIO) / (1.0 - VERIFIED_MIN_VISITED_RATIO) * 10.0,
        )
        proof_pts = min(
            50.0,
            min(1.0, effective_ratio / VERIFIED_MIN_GPS_RATIO) * 35.0
            + max(0.0, effective_ratio - VERIFIED_MIN_GPS_RATIO) / (1.0 - VERIFIED_MIN_GPS_RATIO) * 15.0,
        )
        integrity_pts = 10.0 if (teleport_flags_count == 0 and not is_future_trip) else 0.0
        score = int(round(completion_pts + proof_pts + integrity_pts))

    if teleport_flags_count > 0 or is_future_trip:
        score = min(score, 25)
    score = max(0, min(100, score))

    # Tier determination
    meets_visited_verified = total_meaningful > 0 and visited_ratio >= VERIFIED_MIN_VISITED_RATIO
    meets_gps_verified = (
        visited_count > 0
        and gps_verified_count >= min_gps_required
        and gps_ratio >= VERIFIED_MIN_GPS_RATIO
    )
    meets_integrity = (teleport_flags_count == 0) and (not is_future_trip)

    if meets_integrity and meets_visited_verified and meets_gps_verified and score >= VERIFIED_MIN_SCORE:
        tier = "VERIFIED"
    elif (
        meets_integrity
        and total_meaningful > 0
        and visited_ratio >= PARTIAL_MIN_VISITED_RATIO
        and (gps_verified_count >= 1 or (photo_assisted_count >= 1 and score >= PARTIAL_MIN_SCORE))
    ):
        tier = "PARTIALLY_VERIFIED"
    else:
        tier = "SELF_LOGGED"

    verified_distance_km = _compute_verified_distance_km(chk_list, items_by_id)
    persona = derive_trip_persona(trip, visited_items, checkins_by_item)
    verification_hash = _build_verification_hash(trip, tier, gps_verified_count)

    # Actual vs estimated totals
    expenses = trip.get("expenses") or []
    actual_spent_vnd = sum(int(e.get("amount_vnd") or 0) for e in expenses)
    estimated_total_vnd = int(
        (trip.get("budget_breakdown") or {}).get("total_estimated_vnd")
        or trip.get("budget_vnd")
        or sum(int(it.get("estimated_cost_vnd") or 0) for it in meaningful_items)
    )

    # Transparent human-readable verification criteria checklist
    visited_pct = int(round(visited_ratio * 100))
    gps_pct = int(round(gps_ratio * 100))
    criteria = [
        {
            "key": "visited_ratio",
            "label_vi": "Hoàn thành điểm dừng (cần ≥ 70%)",
            "passed": meets_visited_verified,
            "detail_vi": f"{visited_count}/{total_meaningful} điểm ({visited_pct}%)",
        },
        {
            "key": "gps_ratio",
            "label_vi": f"Xác thực GPS thực tế (cần ≥ 60% & tối thiểu {min_gps_required} điểm)",
            "passed": meets_gps_verified,
            "detail_vi": (
                f"{gps_verified_count}/{visited_count} điểm đã ghé ({gps_pct}%)"
                + (f" · +{photo_assisted_count} hỗ trợ ảnh" if photo_assisted_count > 0 else "")
            ),
        },
        {
            "key": "anti_cheat",
            "label_vi": "Kiểm tra vật lý chống dịch chuyển tức thời",
            "passed": teleport_flags_count == 0,
            "detail_vi": (
                "Hợp lệ (0 cảnh báo bất thường)"
                if teleport_flags_count == 0
                else f"Phát hiện {teleport_flags_count} lượt di chuyển bất khả thi (> 120 km/h)"
            ),
        },
        {
            "key": "calendar_window",
            "label_vi": "Thời điểm hoàn thành hợp lệ (≥ ngày khởi hành)",
            "passed": not is_future_trip,
            "detail_vi": (
                f"Khởi hành {trip.get('start_date')} · Hợp lệ"
                if not is_future_trip
                else f"Chuyến đi chưa bắt đầu (khởi hành {trip.get('start_date')})"
            ),
        },
    ]

    reasons_vi: list[str] = []
    if tier == "VERIFIED":
        reasons_vi.append("Đạt đầy đủ tiêu chuẩn xác thực thực tế — đủ điều kiện nhận con dấu và mở khóa Thành tựu.")
    elif tier == "PARTIALLY_VERIFIED":
        if not meets_visited_verified:
            reasons_vi.append(f"Cần ghé ít nhất 70% điểm dừng (hiện tại {visited_pct}%) để đạt dấu Xác thực đầy đủ.")
        if not meets_gps_verified:
            reasons_vi.append(f"Cần ít nhất 60% điểm đã ghé có GPS xác thực và tối thiểu {min_gps_required} điểm (hiện tại {gps_verified_count}/{visited_count} · {gps_pct}%).")
    else:
        if is_future_trip:
            reasons_vi.append("Không thể xác thực GPS cho chuyến đi chưa tới ngày khởi hành.")
        if teleport_flags_count > 0:
            reasons_vi.append("Phát hiện dấu hiệu di chuyển bất thường (teleport > 120 km/h) nên chuyến đi bị khóa ở mức Tự ghi nhận.")
        if gps_verified_count == 0 and photo_assisted_count == 0:
            reasons_vi.append("Chưa có lượt check-in GPS tại điểm đến. Chuyến đi vẫn được lưu trọn vẹn trong Nhật ký Kỷ niệm cá nhân.")
        elif not meets_visited_verified and visited_ratio < PARTIAL_MIN_VISITED_RATIO:
            reasons_vi.append(f"Tỷ lệ điểm đã ghé ({visited_pct}%) chưa đạt tối thiểu 50%.")

    return {
        "verification_tier": tier,
        "verification_score": score,
        "visited_stops_count": visited_count,
        "total_meaningful_stops": total_meaningful,
        "visited_ratio": round(visited_ratio, 3),
        "gps_verified_stops_count": gps_verified_count,
        "photo_assisted_stops_count": photo_assisted_count,
        "gps_ratio": round(gps_ratio, 3),
        "verified_distance_km": verified_distance_km,
        "teleport_flags_count": teleport_flags_count,
        "rapid_burst_count": rapid_burst_count,
        "is_future_trip": is_future_trip,
        "actual_spent_vnd": actual_spent_vnd,
        "estimated_total_vnd": estimated_total_vnd,
        "persona_title_vi": persona["title_vi"],
        "persona_subtitle_vi": persona["subtitle_vi"],
        "verification_hash": verification_hash,
        "criteria": criteria,
        "reasons_vi": reasons_vi,
        "missing_gps_items": missing_gps_items,
        "unvisited_items": unvisited_items,
        "thresholds": {
            "verified_visited_pct": int(VERIFIED_MIN_VISITED_RATIO * 100),
            "verified_gps_pct": int(VERIFIED_MIN_GPS_RATIO * 100),
            "verified_min_stops": min_gps_required,
            "partial_visited_pct": int(PARTIAL_MIN_VISITED_RATIO * 100),
        },
    }
