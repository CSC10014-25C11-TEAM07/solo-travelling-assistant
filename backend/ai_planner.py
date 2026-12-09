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


def is_sunrise_spot(place: dict[str, Any]) -> bool:
    slots = {str(x).upper() for x in (place.get("ideal_time_slots") or [])}
    if "SUNRISE" in slots:
        return True
    toks = _place_tokens(place)
    if toks & {"sunrise", "cloud_hunting", "dawn"}:
        return True
    name_low = (place.get("name") or "").lower()
    return any(k in name_low for k in ("săn mây", "đồi chè cầu đất", "cầu đất", "đồi đa phú", "thiên phúc đức", "bình minh"))


def is_night_spot(place: dict[str, Any]) -> bool:
    slots = {str(x).upper() for x in (place.get("ideal_time_slots") or [])}
    if "NIGHT" in slots:
        return True
    toks = _place_tokens(place)
    if "nightlife" in toks or "bar" in toks:
        return True
    name_low = (place.get("name") or "").lower()
    return any(k in name_low for k in ("chợ đêm", "phố đi bộ", "pub", "bar ", "cocktail", "beer", "lounge"))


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


def _open_close_hm(place: dict[str, Any]) -> tuple[int, int, bool]:
    hours = place.get("opening_hours") or {}
    open_s = str(hours.get("open") or "07:00")
    close_s = str(hours.get("close") or "21:30")
    is_24h = open_s == "00:00" and close_s in ("23:59", "24:00")
    if is_24h:
        return 0, 23 * 60 + 55, True
    try:
        oh, om = map(int, open_s.split(":")[:2])
        ch, cm = map(int, close_s.split(":")[:2])
        o_min = oh * 60 + om
        c_min = ch * 60 + cm
        if c_min <= o_min:
            c_min = min(23 * 60 + 55, c_min + 24 * 60)
        return o_min, c_min, False
    except Exception:
        return 7 * 60, 21 * 60 + 30, False


def infer_meal_roles(place: dict[str, Any]) -> list[str]:
    """Infer realistic meal roles (`BREAKFAST`, `LUNCH`, `DINNER`, `SNACK`, `COFFEE`)."""
    explicit = [str(x).upper() for x in (place.get("meal_roles") or []) if x]
    if explicit:
        return explicit

    cat = place.get("category", "SIGHTSEEING")
    if cat == "CAFE":
        return ["COFFEE"]
    if cat != "FOOD":
        return []

    name_low = (place.get("name") or "").lower()
    best = {str(x).upper() for x in (place.get("best_time_of_day") or [])}
    om, cm, is_24h = _open_close_hm(place)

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

    if (not is_24h and cm >= 20 * 60 and (any(k in name_low for k in dinner_cues) or om >= 15 * 60 or "EVENING" in best)) or (
        is_24h and (any(k in name_low for k in dinner_cues) or "EVENING" in best)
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
    return score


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
) -> list[dict[str, Any]]:
    """Build a diverse, multi-zone, multi-meal-role shortlist (~48-60 places) for LLM curation.

    Guarantees:
    - 100% of `must_include_ids` are always included.
    - Every available geographic cluster gets balanced representation (never starved by center POIs).
    - Every key role (breakfast, lunch, dinner, cafe, sightseeing/sunrise) is represented.
    """
    expanded = expand_interests(interests)
    target_size = max(32, min(max_items, max(44, days_count * 12)))

    def _rank(p: dict[str, Any]) -> float:
        toks = _place_tokens(p)
        ihits = len(expanded & toks)
        dist = tstore.haversine_km(stay_coords[0], stay_coords[1], float(p["lat"]), float(p["lng"]))
        g_bonus = group_affinity_score(p, travel_group)
        rating = float(p.get("rating") or 4.5)
        sunrise_bonus = 0.8 if ("cloud_hunting" in expanded and is_sunrise_spot(p)) else 0.0
        # Slight penalty for suspicious 24h default hours on food venues unless clearly named
        _, _, is_24h = _open_close_hm(p)
        h_pen = -0.25 if (is_24h and p.get("category") == "FOOD") else 0.0
        return rating + ihits * 0.55 + g_bonus + sunrise_bonus + h_pen - min(dist, 25.0) * 0.025

    chosen: list[dict[str, Any]] = []
    chosen_ids: set[str] = set()

    def _add(p: dict[str, Any]) -> bool:
        pid = p["place_id"]
        if pid in chosen_ids:
            return False
        chosen_ids.add(pid)
        chosen.append(p)
        return True

    # 1. Always include every user-pinned must-visit stop first
    for p in candidates:
        if p["place_id"] in must_include_ids:
            _add(p)

    # 2. Group remaining by zone so outer scenic corridors (Cau Dat, Ta Nung, Tuyen Lam, North/South) get seats
    by_zone: dict[str, list[dict[str, Any]]] = {}
    for p in candidates:
        if p["place_id"] in chosen_ids:
            continue
        z = zone_fn(p)
        by_zone.setdefault(z, []).append(p)
    for z_list in by_zone.values():
        z_list.sort(key=_rank, reverse=True)

    # Round-robin pick top sightseeing + cafe + food per zone
    for z, z_list in sorted(by_zone.items(), key=lambda kv: len(kv[1])):
        quota_per_cat = 3 if len(z_list) <= 12 else 5
        for cat in ("SIGHTSEEING", "CAFE", "FOOD"):
            taken = 0
            for p in z_list:
                if p["category"] == cat and _add(p):
                    taken += 1
                    if taken >= quota_per_cat or len(chosen) >= target_size:
                        break
            if len(chosen) >= target_size:
                break

    # 3. Guarantee meal-role & sunrise diversity across the full pool
    ranked_all = sorted([p for p in candidates if p["place_id"] not in chosen_ids], key=_rank, reverse=True)

    role_buckets: list[tuple[str, Any, int]] = [
        ("SUNRISE", lambda p: is_sunrise_spot(p), 3),
        ("BREAKFAST", lambda p: p["category"] == "FOOD" and "BREAKFAST" in infer_meal_roles(p), max(4, days_count + 1)),
        ("LUNCH", lambda p: p["category"] == "FOOD" and "LUNCH" in infer_meal_roles(p), max(5, days_count + 2)),
        ("DINNER", lambda p: p["category"] == "FOOD" and "DINNER" in infer_meal_roles(p), max(5, days_count + 2)),
        ("INDOOR_BACKUP", lambda p: p.get("environment") == "INDOOR" and p["category"] in ("SIGHTSEEING", "CAFE"), 6),
    ]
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
Nhiệm vụ: từ danh sách ứng viên `shortlist` đã xác thực và hồ sơ chuyến đi, hãy tuyển chọn và sắp xếp lịch trình từng ngày THỰC TẾ, HỢP LÝ, CÓ GU, đúng địa lý và đúng khung giờ sinh học.

NGUYÊN TẮC BẮT BUỘC (TUYỆT ĐỐI TUÂN THỦ):
1. CHỈ được dùng `place_id` tồn tại chính xác trong `shortlist`. TUYỆT ĐỐI KHÔNG tự bịa địa điểm hay đổi mã `place_id`.
2. Mỗi `place_id` chỉ xuất hiện TỐI ĐA 1 LẦN trong toàn bộ chuyến đi (không lặp lại giữa các ngày).
3. Mọi điểm có `"pinned": true` (người dùng đã ghim) BẮT BUỘC phải xuất hiện trong lịch trình, xếp vào ngày cùng `zone` hoặc gần nhất.
4. GOM CỤM ĐỊA LÝ THEO NGÀY:
   - Mỗi ngày trọn vẹn (`FULL`) tập trung tối đa 1 khu vực/hướng chính (`zone`), tuyệt đối không chạy ngược qua 2 đầu thành phố trong cùng 1 ngày (ví dụ không ghép Cầu Đất với Tà Nung trong cùng ngày).
   - Ngày đến (`ARRIVAL`) và Ngày về (`DEPARTURE`) ưu tiên các điểm gần trung tâm (`CENTER` / `DALAT_CENTER`) hoặc gần nơi lưu trú (`km_from_stay` nhỏ).
5. MẠCH THỜI GIAN SINH HỌC & ẨM THỰC TỰ NHIÊN:
   - Nếu sở thích có săn mây/bình minh (`cloud_hunting`/`sunrise`) và ngày trọn vẹn không mưa lớn: có thể mở đầu bằng 1 điểm `SUNRISE` rồi `BREAKFAST`.
   - Thứ tự chuẩn 1 ngày trọn vẹn: (`SUNRISE` tuỳ chọn) -> (`BREAKFAST` hoặc `MORNING_SIGHT`) -> `LUNCH` (món mặn no bụng, mở 11:30-13:30) -> `AFTERNOON_SIGHT` / `CAFE` hoặc `SUNSET` (15:30-17:30) -> `DINNER` (18:00-20:30, lẩu/nướng/nhà hàng/đặc sản tối) -> (`EVENING` tuỳ chọn).
   - Không xếp 2 quán ăn cùng kiểu món trong cùng 1 ngày (VD: không ăn 2 bữa lẩu hay 2 bữa bánh căn cùng ngày).
   - Không ép 2 quán cà phê trong 1 ngày nếu sở thích người dùng KHÔNG có `cafe`/`coffee`/`relax`.
   - Không xếp quán ăn tối/chợ đêm vào buổi sáng, không xếp đồ ngọt/ăn vặt làm bữa trưa hoặc bữa tối chính.
6. GIỜ MỞ CỬA & THỜI GIAN ĐẾN/VỀ:
   - Kiểm tra trường `open` và `close` của từng điểm để xếp đúng khung buổi (`slot_role`).
   - Ngày đến (`ARRIVAL`): chỉ xếp các điểm phù hợp sau `arrival_time` (nếu đến sau 15:30 chỉ xếp 2 điểm chiều/tối; sau 19:00 chỉ xếp 1 bữa tối).
   - Ngày về (`DEPARTURE`): chỉ xếp các điểm buổi sáng/trưa kết thúc trước `departure_time` (nếu về trước 11:30 chỉ xếp 1 điểm sáng gần nơi ở).
7. CÁ NHÂN HÓA THEO NHÓM ĐI (`travel_group`):
   - `FAMILY`: ưu tiên điểm `EASY`, rộng rãi, tránh quán bar/nhậu khuya và đường đèo dốc.
   - `COUPLE`: ưu tiên view đẹp, cafe lãng mạn, ngắm hoàng hôn, ăn tối ấm cúng.
   - `FRIENDS`: ưu tiên lẩu/nướng, điểm vui chơi trải nghiệm, check-in, chợ đêm.
   - `SOLO`: ưu tiên quán đặc sản địa phương tiện đi 1 mình, cafe chill, di chuyển gọn gàng.
8. THÍCH ỨNG THỜI TIẾT: Ngày nào có `rain_prob_pct >= 50` hãy ưu tiên điểm `env: "INDOOR"` hoặc `"MIXED"` có mái che (đặc biệt buổi chiều).
9. TÔN TRỌNG NGÂN SÁCH: tổng `avg_vnd` các điểm ăn chơi nên nằm gọn trong `remaining_activity_budget_vnd`.
10. SỐ ĐIỂM MỖI NGÀY ĐÚNG NHỊP ĐỘ (`pace`):
    - `RELAXED`: 4-5 điểm/ngày trọn; `BALANCED`: 5-6 điểm/ngày trọn; `PACKED`: 6-7 điểm/ngày trọn.
11. VIẾT TIẾNG VIỆT TỰ NHIÊN, GỌN ĐẸP:
    - `day_theme`: ngắn gọn, truyền cảm hứng (6-12 từ, nêu rõ khu vực & trải nghiệm chính).
    - `reason_vi` cho từng điểm: đúng 1 câu ngắn (tối đa 18 từ) giải thích vì sao điểm này hợp thời điểm/sở thích/nhóm đi.
12. Xuất JSON tuân thủ tuyệt đối schema được chỉ định."""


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
                                        "AFTERNOON_SIGHT",
                                        "CAFE",
                                        "SUNSET",
                                        "DINNER",
                                        "EVENING",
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
) -> tuple[dict[str, Any] | None, dict[str, Any]]:
    """Invoke `gpt-6.2-sol` (or Gemini fallback) to curate a multi-day itinerary over `shortlist`."""
    compact_places: list[dict[str, Any]] = []
    for p in shortlist:
        oh = p.get("opening_hours") or {}
        dist_km = round(
            tstore.haversine_km(stay_coords[0], stay_coords[1], float(p["lat"]), float(p["lng"])), 1
        )
        pmin = int(p.get("price_min_vnd") or 0)
        pmax = int(p.get("price_max_vnd") or pmin)
        avg_vnd = int(round((pmin + max(pmin, pmax)) / 2))
        compact_places.append({
            "id": p["place_id"],
            "name": p["name"],
            "cat": p["category"],
            "zone": zone_fn(p),
            "km": dist_km,
            "open": str(oh.get("open") or "07:00"),
            "close": str(oh.get("close") or "21:30"),
            "vnd": avg_vnd,
            "dur": int(p.get("visit_duration_minutes") or 60),
            "env": p.get("environment") or "MIXED",
            "road": p.get("road_difficulty") or "EASY",
            "rating": float(p.get("rating") or 4.5),
            "roles": infer_meal_roles(p) if p["category"] == "FOOD" else infer_ideal_slots(p),
            "tags": sorted(_place_tokens(p))[:6],
            "pinned": p["place_id"] in must_include_ids,
        })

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
