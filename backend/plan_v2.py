"""PLAN v2 — Dynamic Personalized AI Trip Planner, Custom Origin, Exact VND Budget,
Geo-Clustering, Smart Warnings & Interactive Draft Studio.

Features:
- Custom TP.HCM departure origin (GPS, Nominatim address search, or 10 HCMC hubs)
- Explicit numeric VND budget with live cost breakdown & over-budget warnings
- User-controlled verified Da Lat stays (with real Maps/Website/Fanpage) or custom booked stay
- Curated Da Lat motorbike guide presets & pace/cloud-hunting options
- Nearest-Neighbor geographic clustering to eliminate cross-city zig-zagging
- Full interactive draft editing (REMOVE / SWAP / ADD / CHANGE_STAY / AUTO_OPTIMIZE)
"""

from __future__ import annotations

from datetime import date, timedelta
import itertools
import random
from typing import Annotated, Any, Literal

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

import ai_service
import external_services as ext
import itinerary_store as store
from itinerary_api import APIError, current_user, owned
import upgrade_store as ustore

router = APIRouter(prefix="/api/v2/plans", tags=["PLAN v2 — Lập lịch AI Cá nhân hóa"])

DALAT_GUIDE_PRESETS: list[dict[str, Any]] = [
    {
        "id": "CLOUD_CAFE",
        "title": "☁️ Săn mây Cầu Đất & Cafe Chill",
        "subtitle": "Chuẩn gu Đà Lạt: dậy sớm săn mây, ngắm rừng thông, cafe view thung lũng & lẩu gà nóng.",
        "recommended_pace": "BALANCED",
        "hunt_clouds": True,
        "interests": ["nature", "coffee", "food", "photo"],
        "place_ids": ["DL-CF-002", "DL-SG-008", "DL-SG-013", "DL-CF-001", "DL-CF-004", "DL-FD-005", "DL-FD-013"],
    },
    {
        "id": "FOOD_CENTER_EASY",
        "title": "🍜 Food Tour & Trung Tâm (Đường dễ)",
        "subtitle": "Tối ưu cho tay lái mới hoặc đi xe ga: cung đường bằng phẳng, gần trung tâm, ăn sập đặc sản.",
        "recommended_pace": "RELAXED",
        "hunt_clouds": False,
        "interests": ["food", "coffee", "culture"],
        "place_ids": ["P001", "P010", "DL-FD-001", "P003", "DL-SG-009", "DL-FD-006", "DL-FD-010", "DL-FD-012"],
    },
    {
        "id": "NATURE_TUYENLAM",
        "title": "🌲 Hồ Tuyền Lâm & Đồi Thông Chữa Lành",
        "subtitle": "Cụm cung đường phía Nam Đà Lạt cực đẹp, không khí trong lành, ít kẹt xe giờ cao điểm.",
        "recommended_pace": "BALANCED",
        "hunt_clouds": False,
        "interests": ["nature", "healing", "coffee", "food"],
        "place_ids": ["DL-SG-011", "P002", "DL-SG-012", "P008", "DL-CF-003", "DL-FD-007", "P006"],
    },
]

DALAT_PREP_TIPS: list[dict[str, str]] = [
    {
        "icon": "⏰",
        "title": "Giờ xuất phát vàng từ TP.HCM",
        "detail": "Nên đi 05:00–06:00 để thoát cửa ngõ Đồng Nai/Dầu Giây mát mẻ, qua Đèo Bảo Lộc trước 14:30 tránh mưa chiều.",
    },
    {
        "icon": "🛵",
        "title": "Cấm đi Cao tốc Long Thành – Dầu Giây",
        "detail": "Xe máy đi QL1A → Ngã tư Dầu Giây rẽ trái vào QL20. Nút Google Maps trong app đã bật sẵn chế độ xe máy.",
    },
    {
        "icon": "🧥",
        "title": "Đồ lạnh & Áo mưa bộ",
        "detail": "Đêm và sáng sớm Đà Lạt thường 13–16°C, chiều hay mưa rào. Chuẩn bị áo khoác cản gió, găng tay và áo mưa bộ rời.",
    },
    {
        "icon": "⛰️",
        "title": "Kỹ năng đổ Đèo Bảo Lộc & Prenn",
        "detail": "Xe số về số 2–3 hãm động cơ; xe tay ga không tắt máy thả trôi, nhấp nhả đều cả hai phanh để tránh cháy bố thắng.",
    },
]

BUDGET_CHIPS_VND = [1500000, 2500000, 3500000, 5000000]


def _to_min(hhmm: str) -> int:
    h, m = map(int, hhmm.split(":"))
    return h * 60 + m


def _to_clock(total_min: int) -> str:
    clamped = max(0, min(23 * 60 + 55, int(total_min)))
    return f"{clamped // 60:02d}:{clamped % 60:02d}"


def _budget_vnd_to_tier(budget_vnd: int | None, days_count: int, fallback: str = "MODERATE") -> str:
    if not budget_vnd:
        return fallback
    per_day = budget_vnd / max(1, days_count)
    if per_day < 650000:
        return "BUDGET"
    if per_day <= 1350000:
        return "MODERATE"
    return "COMFORT"


def _resolve_origin(
    origin_name: str | None,
    origin_lat: float | None,
    origin_lng: float | None,
    origin_exit_tip: str | None = None,
) -> dict[str, Any]:
    if origin_lat is not None and origin_lng is not None:
        nearest_hub = min(
            ext.HCMC_ORIGINS,
            key=lambda h: ustore.haversine_km(origin_lat, origin_lng, h["lat"], h["lng"]),
        )
        return {
            "name": (origin_name or nearest_hub["name"]).strip(),
            "lat": round(float(origin_lat), 5),
            "lng": round(float(origin_lng), 5),
            "exit_tip": (origin_exit_tip or nearest_hub["exit_tip"]).strip(),
        }
    default_hub = ext.HCMC_ORIGINS[1]  # Quận 1 · Trung tâm TP.HCM
    return {
        "name": (origin_name or default_hub["name"]).strip(),
        "lat": default_hub["lat"],
        "lng": default_hub["lng"],
        "exit_tip": (origin_exit_tip or default_hub["exit_tip"]).strip(),
    }


class CustomStayInput(BaseModel):
    model_config = ConfigDict(extra="ignore")
    name: str = Field(min_length=2, max_length=120)
    address: str = Field(default="Đà Lạt, Lâm Đồng", max_length=220)
    lat: float = Field(default=11.9408, ge=11.7, le=12.15)
    lng: float = Field(default=108.4451, ge=108.2, le=108.7)
    price_per_night_vnd: int = Field(default=500000, ge=100000, le=20000000)


class CustomPlaceAddInput(BaseModel):
    model_config = ConfigDict(extra="ignore")
    name: str = Field(min_length=2, max_length=120)
    address: str = Field(default="Đà Lạt, Lâm Đồng", max_length=220)
    lat: float = Field(ge=10.2, le=12.3)
    lng: float = Field(ge=106.2, le=108.8)
    category: Literal["COFFEE", "FOOD", "SIGHTSEEING"] = "SIGHTSEEING"
    price_vnd: int = Field(default=60000, ge=0, le=5000000)


class PlanV2Request(BaseModel):
    model_config = ConfigDict(extra="ignore")
    departure_date: date
    return_date: date
    departure_time: str = Field(default="06:00", pattern=r"^([01][0-9]|2[0-3]):[0-5][0-9]$")
    interests: list[str] = Field(default_factory=lambda: ["nature", "coffee", "food"], min_length=1)
    min_rest_minutes: int = Field(default=60, ge=30, le=240)
    stay_place_id: str | None = None
    custom_stay: CustomStayInput | None = None
    must_include_place_ids: list[str] = Field(default_factory=list, max_length=12)
    budget_tier: Literal["BUDGET", "MODERATE", "COMFORT"] | None = None
    budget_vnd: int | None = Field(default=None, ge=500000, le=50000000)
    origin_name: str | None = None
    origin_lat: float | None = Field(default=None, ge=9.5, le=12.5)
    origin_lng: float | None = Field(default=None, ge=105.5, le=109.0)
    origin_exit_tip: str | None = None
    trip_pace: Literal["RELAXED", "BALANCED", "PACKED"] = "BALANCED"
    hunt_clouds: bool = False
    guide_preset_id: str | None = None
    use_rider_profile: bool = True

    @field_validator("departure_date", "return_date", mode="before")
    @classmethod
    def parse_iso_date(cls, value):
        if isinstance(value, date):
            return value
        return date.fromisoformat(str(value))

    @model_validator(mode="after")
    def validate_range(self):
        span = (self.return_date - self.departure_date).days + 1
        if not 2 <= span <= 5:
            raise ValueError("Chuyến đi PLAN v2 hỗ trợ linh hoạt từ 2 đến 5 ngày.")
        return self


class ChecklistToggleInput(BaseModel):
    is_checked: bool


class AddPlaceToTripInput(BaseModel):
    place_id: str
    day_number: int = Field(ge=1, le=5)


class EditActivityInput(BaseModel):
    model_config = ConfigDict(extra="ignore")
    action: Literal["REMOVE", "SWAP", "ADD", "AUTO_OPTIMIZE", "CHANGE_STAY"]
    day_number: int | None = Field(default=None, ge=1, le=5)
    activity_id: str | None = None
    new_place_id: str | None = None
    custom_place: CustomPlaceAddInput | None = None
    custom_stay: CustomStayInput | None = None


def _place_avg_price(place: dict[str, Any]) -> int:
    pmin = int(place.get("price_min_vnd") or 0)
    pmax = int(place.get("price_max_vnd") or pmin)
    return int((pmin + pmax) / 2)


def _recent_user_history(user_id: str, limit_trips: int = 4) -> dict[str, set[str]]:
    """Collect recently suggested stays, visits, and Day-1 dinners for this user so AI rotates fresh spots."""
    recent_stays: set[str] = set()
    recent_visits: set[str] = set()
    last_day1_dinners: set[str] = set()
    try:
        with store.connect() as db:
            rows = db.execute(
                "SELECT itinerary_id FROM itineraries WHERE user_id = ? ORDER BY created_at DESC LIMIT ?",
                (user_id, limit_trips),
            ).fetchall()
            trip_ids = [r["itinerary_id"] for r in rows]
            if not trip_ids:
                return {
                    "recent_stays": recent_stays,
                    "recent_visits": recent_visits,
                    "last_day1_dinners": last_day1_dinners,
                }
            placeholders = ",".join("?" for _ in trip_ids)
            meta_rows = db.execute(
                f"SELECT stay_place_id FROM itinerary_metadata WHERE itinerary_id IN ({placeholders})",
                tuple(trip_ids),
            ).fetchall()
            for mr in meta_rows:
                if mr["stay_place_id"]:
                    recent_stays.add(str(mr["stay_place_id"]))

            act_rows = db.execute(
                f"""
                SELECT d.itinerary_id, d.day_number, a.place_id
                FROM activities a
                JOIN itinerary_days d ON d.day_id = a.day_id
                WHERE d.itinerary_id IN ({placeholders})
                  AND a.type = 'VISIT'
                  AND a.place_id IS NOT NULL
                  AND a.status IN ('PENDING', 'DONE')
                """,
                tuple(trip_ids),
            ).fetchall()
            for ar in act_rows:
                pid = str(ar["place_id"])
                recent_visits.add(pid)
                if ar["day_number"] == 1:
                    last_day1_dinners.add(pid)
    except Exception:
        pass
    return {
        "recent_stays": recent_stays,
        "recent_visits": recent_visits,
        "last_day1_dinners": last_day1_dinners,
    }


def _select_stay_anchor(
    user_id: str,
    requested_stay_id: str | None,
    custom_stay: CustomStayInput | None,
    profile: dict[str, Any],
    budget_tier: str,
    budget_vnd: int | None,
    nights: int,
    *,
    days_count: int | None = None,
    recent_stays: set[str] | None = None,
    rng: random.Random | None = None,
) -> dict[str, Any]:
    if custom_stay is not None:
        return ustore.save_custom_place(
            user_id,
            {
                "name": custom_stay.name.strip(),
                "category": "STAY",
                "area": "DALAT_CENTER",
                "address": custom_stay.address.strip() or "Đà Lạt, Lâm Đồng",
                "lat": custom_stay.lat,
                "lng": custom_stay.lng,
                "environment": "INDOOR",
                "road_difficulty": "EASY",
                "solo_friendly": True,
                "price_min_vnd": custom_stay.price_per_night_vnd,
                "price_max_vnd": custom_stay.price_per_night_vnd,
                "interests": ["healing"],
                "solo_tips": "Điểm lưu trú do bạn tự nhập/đã đặt trước.",
                "source_platform": "USER_BOOKED_STAY",
            },
        )

    catalog = ustore.rich_catalog_by_id(user_id)
    if requested_stay_id and requested_stay_id in catalog:
        return catalog[requested_stay_id]

    stays = ustore.query_rich_places(user_id=user_id, category="STAY", limit=40)
    effective_days = days_count or (nights + 1)
    if budget_vnd:
        # Reserve realistic corridor fuel (~340k) + modest daily meals/coffee before allocating lodging
        est_non_stay = 340000 + effective_days * 180000
        cap_by_ratio = int((budget_vnd * 0.42) / max(1, nights))
        cap_by_remainder = int(max(220000, budget_vnd - est_non_stay) / max(1, nights))
        cap = max(200000, min(cap_by_ratio, cap_by_remainder))
    else:
        price_caps = {"BUDGET": 450000, "MODERATE": 750000, "COMFORT": 3500000}
        cap = price_caps.get(budget_tier, 750000)

    # Filter strictly by average nightly price (exact same metric used in _estimate_budget_exact!)
    filtered = [s for s in stays if _place_avg_price(s) <= cap]
    if not filtered:
        # Tight budget: pick from the most affordable stays in catalog
        cheapest = sorted(stays, key=_place_avg_price)
        filtered = cheapest[:4]

    if profile.get("experience_level") == "BEGINNER":
        easy = [s for s in filtered if s.get("road_difficulty") == "EASY"]
        if easy:
            filtered = easy

    recent = recent_stays or set()
    pref = (profile.get("preferred_stay_style") or "HOMESTAY").lower()
    filtered.sort(
        key=lambda s: (
            s["place_id"] not in recent,
            pref in s["name"].lower(),
            s.get("solo_friendly", True),
            round(float(s.get("rating", 4.5)), 1),
            -_place_avg_price(s),
        ),
        reverse=True,
    )
    if rng is not None and len(filtered) > 1:
        top_fresh = [s for s in filtered if s["place_id"] not in recent][:3] or filtered[:3]
        return rng.choice(top_fresh)
    return filtered[0]


def _pick_day1_dinner(
    candidates: list[dict[str, Any]],
    stay_place: dict[str, Any],
    *,
    profile: dict[str, Any],
    interests: set[str],
    recent_visits: set[str],
    last_day1_dinners: set[str],
    max_dinner_budget: int | None = None,
    rng: random.Random | None = None,
) -> dict[str, Any] | None:
    """Pick a fresh, budget-compatible, well-located Day 1 evening food spot instead of always the same place."""
    pool = [
        c for c in candidates
        if c["category"] == "FOOD"
        and (
            "EVENING" in c.get("best_time_of_day", [])
            or _to_min(c.get("opening_hours", {}).get("close", "21:00")) >= _to_min("20:00")
        )
    ]
    if not pool:
        return None

    if profile.get("experience_level") == "BEGINNER":
        safe = [c for c in pool if c.get("road_difficulty") != "STEEP_PASS"]
        if safe:
            pool = safe

    def _score(c: dict[str, Any]) -> tuple[int, int, int, int, float, float]:
        avg = _place_avg_price(c)
        fits_budget = 1 if (max_dinner_budget is None or avg <= max_dinner_budget) else 0
        not_last_d1 = 1 if c["place_id"] not in last_day1_dinners else 0
        not_recent = 1 if c["place_id"] not in recent_visits else 0
        dist_km = ustore.haversine_km(stay_place["lat"], stay_place["lng"], c["lat"], c["lng"])
        near_stay = 1 if dist_km <= 4.5 else 0
        interest_hits = len(interests.intersection(c.get("interests", [])))
        return (
            fits_budget,
            not_last_d1,
            not_recent,
            near_stay,
            interest_hits * 0.6 + float(c.get("rating", 4.5)) - dist_km * 0.08,
            -float(avg),
        )

    pool.sort(key=_score, reverse=True)
    if rng is not None and len(pool) > 1:
        best_tier = _score(pool[0])[:3]
        same_tier = [c for c in pool if _score(c)[:3] == best_tier][:4]
        return rng.choice(same_tier or pool[:3])
    return pool[0]


def _path_distance_km(
    start: tuple[float, float],
    seq: list[dict[str, Any]],
    end: tuple[float, float],
) -> float:
    if not seq:
        return 0.0
    total = ustore.haversine_km(start[0], start[1], seq[0]["lat"], seq[0]["lng"])
    for a, b in zip(seq, seq[1:]):
        total += ustore.haversine_km(a["lat"], a["lng"], b["lat"], b["lng"])
    total += ustore.haversine_km(seq[-1]["lat"], seq[-1]["lng"], end[0], end[1])
    return total


def _two_opt_sequence(
    start: tuple[float, float],
    seq: list[dict[str, Any]],
    end: tuple[float, float],
) -> list[dict[str, Any]]:
    """Eliminate crossing edges / zig-zags (A -> C -> B) with exact search (<=6) or 2-opt."""
    if len(seq) <= 1:
        return list(seq)
    if len(seq) <= 6:
        best_perm = min(
            itertools.permutations(seq),
            key=lambda perm: _path_distance_km(start, list(perm), end),
        )
        return list(best_perm)

    # Greedy nearest-neighbor seed then 2-opt swap refinement
    pool = list(seq)
    ordered: list[dict[str, Any]] = []
    cur = start
    while pool:
        nxt = min(pool, key=lambda c: ustore.haversine_km(cur[0], cur[1], c["lat"], c["lng"]))
        ordered.append(nxt)
        pool.remove(nxt)
        cur = (nxt["lat"], nxt["lng"])

    improved = True
    while improved:
        improved = False
        best_dist = _path_distance_km(start, ordered, end)
        for i in range(len(ordered) - 1):
            for j in range(i + 1, len(ordered)):
                candidate = ordered[:i] + list(reversed(ordered[i : j + 1])) + ordered[j + 1 :]
                cand_dist = _path_distance_km(start, candidate, end)
                if cand_dist + 0.05 < best_dist:
                    ordered = candidate
                    best_dist = cand_dist
                    improved = True
                    break
            if improved:
                break
    return ordered


def _is_afternoon_only_snack(place: dict[str, Any]) -> bool:
    best = set(place.get("best_time_of_day", []))
    name_low = (place.get("name") or "").lower()
    if any(k in name_low for k in ("kem bơ", "bánh tráng nướng", "sữa đậu nành", "chè hé")):
        return True
    return "MORNING" not in best and "AFTERNOON" in best and place.get("category") == "FOOD"


def _is_evening_anchor(place: dict[str, Any]) -> bool:
    open_m = _to_min(place.get("opening_hours", {}).get("open", "07:00"))
    best = set(place.get("best_time_of_day", []))
    if open_m >= _to_min("15:00") or best == {"EVENING"}:
        return True
    name_low = (place.get("name") or "").lower()
    if place.get("category") == "FOOD" and "MORNING" not in best and "EVENING" in best:
        if any(k in name_low for k in ("lẩu", "nướng", "ốc nhồi", "chợ đêm")):
            return True
    return False


def _order_places_nearest_neighbor(
    stay_place: dict[str, Any],
    places: list[dict[str, Any]],
    *,
    hunt_clouds: bool = False,
) -> list[dict[str, Any]]:
    """Order Da Lat stops along the shortest non-zig-zag geographic arc from stay_place
    while strictly respecting circadian rhythm:
    Early cloud-hunt/breakfast -> Morning core -> Afternoon/snack core -> Evening dinner/night market.
    """
    if len(places) <= 1:
        return list(places)

    early_anchors: list[dict[str, Any]] = []
    morning_core: list[dict[str, Any]] = []
    afternoon_core: list[dict[str, Any]] = []
    late_anchors: list[dict[str, Any]] = []

    for p in places:
        open_m = _to_min(p.get("opening_hours", {}).get("open", "07:00"))
        best = set(p.get("best_time_of_day", []))
        if hunt_clouds and (open_m <= _to_min("05:30") or p.get("area") == "DALAT_CAUDAT") and not early_anchors:
            early_anchors.append(p)
        elif _is_evening_anchor(p):
            late_anchors.append(p)
        elif _is_afternoon_only_snack(p) or ("MORNING" not in best and "AFTERNOON" in best):
            afternoon_core.append(p)
        elif p.get("category") == "FOOD" and "MORNING" in best and "EVENING" not in best and not early_anchors:
            # Savory breakfast food goes first in the morning
            early_anchors.append(p)
        else:
            morning_core.append(p)

    stay_pt = (float(stay_place["lat"]), float(stay_place["lng"]))
    m_start = (float(early_anchors[-1]["lat"]), float(early_anchors[-1]["lng"])) if early_anchors else stay_pt
    m_end = (
        (float(afternoon_core[0]["lat"]), float(afternoon_core[0]["lng"]))
        if afternoon_core
        else ((float(late_anchors[0]["lat"]), float(late_anchors[0]["lng"])) if late_anchors else stay_pt)
    )
    ordered_morning = _two_opt_sequence(m_start, morning_core, m_end)

    a_start = (
        (float(ordered_morning[-1]["lat"]), float(ordered_morning[-1]["lng"]))
        if ordered_morning
        else m_start
    )
    a_end = (float(late_anchors[0]["lat"]), float(late_anchors[0]["lng"])) if late_anchors else stay_pt
    ordered_afternoon = _two_opt_sequence(a_start, afternoon_core, a_end)

    late_start = (
        (float(ordered_afternoon[-1]["lat"]), float(ordered_afternoon[-1]["lng"]))
        if ordered_afternoon
        else a_start
    )
    ordered_late = _two_opt_sequence(late_start, late_anchors, stay_pt)
    return [*early_anchors, *ordered_morning, *ordered_afternoon, *ordered_late]


def _select_origin_aware_corridor_stops(
    origin_point: dict[str, Any],
    *,
    direction: Literal["UP", "DOWN"],
    beginner: bool,
    catalog: dict[str, dict[str, Any]],
) -> list[str]:
    """Choose realistic QL20 corridor rest stops adapted to the rider's actual origin distance from Dau Giay."""
    dg = catalog.get("EN-DAUGIAY") or {"lat": 10.9455, "lng": 107.1452}
    dist_to_dg_road_km = ustore.haversine_km(
        float(origin_point["lat"]), float(origin_point["lng"]), float(dg["lat"]), float(dg["lng"])
    ) * 1.32

    if dist_to_dg_road_km >= 62.0:
        # Central/South/West HCMC (Q1, Q7, Binh Tan, Tan Binh): ~85-110 min to exit -> anchor Dau Giay / La Nga early
        up_stops = (
            ["EN-DAUGIAY", "EN-MADAGUI", "BAOLOC-294A", "EN-DILINH", "CALI-417"]
            if beginner
            else ["CTHAO-LANGA", "BAOLOC-294A", "CALI-417"]
        )
    elif dist_to_dg_road_km >= 38.0:
        # East gateway (Thu Duc, Di An, Q9, Binh Thanh): exit faster via QL1K/XLHN -> first break further along QL20 at Dinh Quan
        up_stops = (
            ["EN-DINHQUAN", "EN-MADAGUI", "BAOLOC-294A", "EN-DILINH", "CALI-417"]
            if beginner
            else ["EN-DINHQUAN", "BAOLOC-294A", "CALI-417"]
        )
    else:
        # Already near Bien Hoa / Dong Nai -> push straight to Madagui foot of Bao Loc Pass
        up_stops = (
            ["EN-MADAGUI", "BAOLOC-294A", "EN-DILINH", "CALI-417"]
            if beginner
            else ["BAOLOC-294A", "CALI-417"]
        )

    up_stops = [sid for sid in up_stops if sid in catalog]
    return up_stops if direction == "UP" else list(reversed(up_stops))


def _build_corridor_day(
    *,
    day_date: str,
    direction: Literal["UP", "DOWN"],
    start_time_str: str,
    origin_point: dict[str, Any],
    stay_place: dict[str, Any],
    profile: dict[str, Any],
    min_rest_minutes: int,
    catalog: dict[str, dict[str, Any]],
    dinner_place: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Build outbound (Custom TP.HCM Origin -> Da Lat) or return (Da Lat -> Custom TP.HCM Origin)
    riding day with origin-aware and rider-aware rest injection along QL20.
    """
    beginner = profile.get("experience_level") == "BEGINNER" or profile.get("max_continuous_ride_minutes", 90) <= 90
    stops_ids = _select_origin_aware_corridor_stops(
        origin_point, direction=direction, beginner=beginner, catalog=catalog
    )
    if direction == "UP":
        origin = origin_point
        destination = stay_place
    else:
        origin = stay_place
        destination = origin_point

    cursor = _to_min(start_time_str)
    prev = origin
    activities: list[dict[str, Any]] = []
    rest_total = 0

    for sid in stops_ids:
        stop = catalog[sid]
        travel_min = ustore.estimate_motorbike_minutes(prev["lat"], prev["lng"], stop["lat"], stop["lng"])
        activities.append({
            "type": "TRAVEL",
            "name": f"Di chuyển {prev['name'].split('·')[0].strip()} → {stop['name'].split('·')[0].strip()}",
            "place_id": None,
            "start_time": _to_clock(cursor),
            "end_time": _to_clock(cursor + travel_min),
            "is_optional": False,
        })
        cursor += travel_min

        dur = 55 if sid == "BAOLOC-294A" else (20 if beginner else 15)
        if sid == "BAOLOC-294A":
            dur = max(dur, min_rest_minutes - rest_total)
        activities.append({
            "type": "REST",
            "name": stop["name"],
            "place_id": sid,
            "start_time": _to_clock(cursor),
            "end_time": _to_clock(cursor + dur),
            "is_optional": False,
        })
        cursor += dur
        rest_total += dur
        prev = stop

    final_min = ustore.estimate_motorbike_minutes(prev["lat"], prev["lng"], destination["lat"], destination["lng"])
    activities.append({
        "type": "TRAVEL",
        "name": f"Di chuyển {prev['name'].split('·')[0].strip()} → {destination['name'].split('·')[0].strip()}",
        "place_id": None,
        "start_time": _to_clock(cursor),
        "end_time": _to_clock(cursor + final_min),
        "is_optional": False,
    })
    cursor += final_min

    if direction == "UP":
        checkin_dur = max(45, max(0, min_rest_minutes - rest_total))
        activities.append({
            "type": "REST",
            "name": f"Nhận phòng & nghỉ ngơi · {stay_place['name']}",
            "place_id": stay_place["place_id"],
            "start_time": _to_clock(cursor),
            "end_time": _to_clock(cursor + checkin_dur),
            "is_optional": False,
        })
        cursor += checkin_dur

        if dinner_place and cursor <= _to_min("19:45"):
            d_travel = ustore.estimate_motorbike_minutes(
                stay_place["lat"], stay_place["lng"], dinner_place["lat"], dinner_place["lng"]
            )
            dinner_start = max(cursor + d_travel, _to_min("18:00"))
            if dinner_start + 60 <= _to_min("21:45"):
                activities.append({
                    "type": "TRAVEL",
                    "name": f"Di chuyển {stay_place['name'].split('·')[0].strip()} → {dinner_place['name']}",
                    "place_id": None,
                    "start_time": _to_clock(dinner_start - d_travel),
                    "end_time": _to_clock(dinner_start),
                    "is_optional": False,
                })
                activities.append({
                    "type": "VISIT",
                    "name": dinner_place["name"],
                    "place_id": dinner_place["place_id"],
                    "start_time": _to_clock(dinner_start),
                    "end_time": _to_clock(dinner_start + 60),
                    "is_optional": True,
                })

    return {
        "date": day_date,
        "end_deadline": "21:45" if direction == "UP" else "20:30",
        "enforce_end_deadline": False,
        "activities": activities,
    }


def _build_dalat_exploration_day(
    *,
    day_date: str,
    stay_place: dict[str, Any],
    selected_places: list[dict[str, Any]],
    min_rest_minutes: int,
    avoid_night_riding: bool,
    hunt_clouds: bool = False,
    force_include_all: bool = False,
) -> dict[str, Any]:
    """Deterministic circadian & constraint-checked schedule for a full exploration day in Da Lat.

    Invariants enforced:
    - Midday rest ('Nghỉ trưa') is ONLY scheduled at realistic midday (>= 11:30), NEVER at 09:15 AM!
    - Afternoon snacks/desserts (e.g. Kem Bơ) NEVER start before 13:45.
    - Evening dinner/night-market stops NEVER start before 17:30 so Day 2 doesn't end at 14:00.
    """
    ordered = _order_places_nearest_neighbor(stay_place, selected_places, hunt_clouds=hunt_clouds)
    cursor = _to_min("05:15" if hunt_clouds else "07:45")
    deadline = _to_min("20:45" if avoid_night_riding else "21:45")
    prev = stay_place
    activities: list[dict[str, Any]] = []
    rest_inserted = False

    def _insert_midday_rest(anchor_prev: dict[str, Any], start_clock: int, label: str) -> tuple[int, dict[str, Any]]:
        rest_dur = max(60, min_rest_minutes)
        dist_prev_stay = ustore.haversine_km(anchor_prev["lat"], anchor_prev["lng"], stay_place["lat"], stay_place["lng"])
        rest_place = stay_place if dist_prev_stay <= 4.5 else anchor_prev
        c = start_clock
        if rest_place["place_id"] != anchor_prev["place_id"]:
            r_travel = ustore.estimate_motorbike_minutes(anchor_prev["lat"], anchor_prev["lng"], rest_place["lat"], rest_place["lng"])
            activities.append({
                "type": "TRAVEL",
                "name": f"Di chuyển {anchor_prev['name'].split('·')[0].strip()} → {rest_place['name'].split('·')[0].strip()}",
                "place_id": None,
                "start_time": _to_clock(c),
                "end_time": _to_clock(c + r_travel),
                "is_optional": False,
            })
            c += r_travel
        activities.append({
            "type": "REST",
            "name": f"{label} · {rest_place['name']}",
            "place_id": rest_place["place_id"],
            "start_time": _to_clock(c),
            "end_time": _to_clock(c + rest_dur),
            "is_optional": False,
        })
        return c + rest_dur, rest_place

    for idx, place in enumerate(ordered):
        travel_min = ustore.estimate_motorbike_minutes(prev["lat"], prev["lng"], place["lat"], place["lng"])
        open_m = _to_min(place.get("opening_hours", {}).get("open", "07:00"))
        close_m = _to_min(place.get("opening_hours", {}).get("close", "21:30"))
        dur = int(place.get("visit_duration_minutes") or 60)
        is_evening = _is_evening_anchor(place)
        is_afternoon_snack = _is_afternoon_only_snack(place)

        # Determine realistic earliest start for circadian fit
        is_last_evening_eligible = (
            idx == len(ordered) - 1
            and len(ordered) >= 3
            and close_m >= _to_min("20:00")
            and (
                place["category"] == "FOOD"
                or "EVENING" in place.get("best_time_of_day", [])
            )
        )
        target_earliest = open_m
        if is_evening or is_last_evening_eligible:
            target_earliest = max(open_m, _to_min("17:30"))
        elif is_afternoon_snack:
            target_earliest = max(open_m, _to_min("14:00"))

        # Insert realistic midday rest around 11:30–14:00 (NEVER before 11:15!)
        if not rest_inserted and (
            (cursor + travel_min >= _to_min("11:45") and not (place["category"] == "FOOD" and not is_afternoon_snack and not is_evening and cursor + travel_min <= _to_min("12:30")))
            or (is_afternoon_snack and cursor >= _to_min("11:15"))
            or (is_evening and cursor < _to_min("16:30"))
        ):
            rest_start = max(cursor, _to_min("12:00")) if cursor >= _to_min("11:15") else _to_min("12:15")
            cursor, prev = _insert_midday_rest(prev, rest_start, "Nghỉ trưa & hồi sức")
            rest_inserted = True

        travel_min = ustore.estimate_motorbike_minutes(prev["lat"], prev["lng"], place["lat"], place["lng"])
        arrival = cursor + travel_min
        start_visit = max(arrival, target_earliest)
        # If there is a natural gap before an afternoon/evening slot, depart right before start_visit
        depart_time = max(cursor, start_visit - travel_min) if travel_min > 0 else start_visit
        end_visit = start_visit + dur
        back_home_min = ustore.estimate_motorbike_minutes(place["lat"], place["lng"], stay_place["lat"], stay_place["lng"])

        if not force_include_all and (end_visit > close_m or end_visit + back_home_min > deadline):
            continue
        if force_include_all and end_visit > _to_min("22:30"):
            dur = max(35, _to_min("22:30") - start_visit)
            end_visit = start_visit + dur

        if travel_min > 0 and prev["place_id"] != place["place_id"]:
            activities.append({
                "type": "TRAVEL",
                "name": f"Di chuyển {prev['name'].split('·')[0].strip()} → {place['name'].split('·')[0].strip()}",
                "place_id": None,
                "start_time": _to_clock(depart_time),
                "end_time": _to_clock(depart_time + travel_min),
                "is_optional": False,
            })
        activities.append({
            "type": "VISIT",
            "name": place["name"],
            "place_id": place["place_id"],
            "start_time": _to_clock(start_visit),
            "end_time": _to_clock(end_visit),
            "is_optional": True,
        })
        cursor = end_visit
        prev = place

        # If we just finished a savory midday lunch (11:15–13:30), immediately follow with midday rest!
        if not rest_inserted and place["category"] == "FOOD" and not is_evening and _to_min("11:30") <= cursor <= _to_min("14:00"):
            cursor, prev = _insert_midday_rest(prev, cursor, "Nghỉ trưa & hồi sức")
            rest_inserted = True

    if not rest_inserted:
        rest_start = max(cursor, _to_min("12:30")) if cursor < _to_min("12:00") else cursor
        cursor, prev = _insert_midday_rest(prev, rest_start, "Nghỉ ngơi thư giãn")

    if prev["place_id"] != stay_place["place_id"]:
        home_min = ustore.estimate_motorbike_minutes(prev["lat"], prev["lng"], stay_place["lat"], stay_place["lng"])
        activities.append({
            "type": "TRAVEL",
            "name": f"Về chỗ nghỉ · {stay_place['name']}",
            "place_id": None,
            "start_time": _to_clock(cursor),
            "end_time": _to_clock(cursor + home_min),
            "is_optional": False,
        })

    return {
        "date": day_date,
        "end_deadline": _to_clock(deadline),
        "enforce_end_deadline": True,
        "activities": activities,
    }


def _heuristic_dalat_day_picks(
    dalat_day_numbers: list[int],
    candidates: list[dict[str, Any]],
    must_include_ids: list[str],
    has_rain_risk: bool,
    *,
    max_stops_per_day: int = 5,
    hunt_clouds: bool = False,
    interests: list[str] | None = None,
    recent_visit_ids: set[str] | None = None,
    activity_budget_vnd: int | None = None,
    rng: random.Random | None = None,
) -> tuple[dict[int, list[dict[str, Any]]], dict[str, str]]:
    used: set[str] = set()
    by_id = {c["place_id"]: c for c in candidates}
    day_picks: dict[int, list[dict[str, Any]]] = {}
    day_themes: dict[str, str] = {}
    interest_set = set(interests or [])
    recent = recent_visit_ids or set()
    remaining_budget = activity_budget_vnd

    zone_themes = {
        "DALAT_CAUDAT": "Săn mây Cầu Đất, Đồi chè & Cafe thung lũng",
        "DALAT_SOUTH": "Hồ Tuyền Lâm thơ mộng, Rừng thông & Cafe chill",
        "DALAT_CENTER": "Kiến trúc cổ điển, Phố cafe & Ẩm thực nóng trung tâm",
        "DALAT_TANUNG": "Cung đèo Tà Nung, Cafe rừng & Góc yên bình",
        "DALAT_NORTH": "Langbiang, Rừng thông phía Bắc & Đặc sản cao nguyên",
    }
    available_zones = ["DALAT_SOUTH", "DALAT_CENTER", "DALAT_CAUDAT", "DALAT_TANUNG", "DALAT_NORTH"]
    if rng is not None:
        rng.shuffle(available_zones)
    if hunt_clouds and "DALAT_CAUDAT" in available_zones:
        available_zones.remove("DALAT_CAUDAT")
        available_zones.insert(0, "DALAT_CAUDAT")
    elif "food" in interest_set and "culture" in interest_set and "DALAT_CENTER" in available_zones:
        available_zones.remove("DALAT_CENTER")
        available_zones.insert(0, "DALAT_CENTER")

    # Distribute must-includes evenly across Da Lat days
    valid_must = [by_id[pid] for pid in must_include_ids if pid in by_id and by_id[pid]["category"] != "STAY"]
    for dnum in dalat_day_numbers:
        day_picks[dnum] = []
    for idx, p in enumerate(valid_must):
        if p["place_id"] in used or not dalat_day_numbers:
            continue
        target_d = dalat_day_numbers[idx % len(dalat_day_numbers)]
        if len(day_picks[target_d]) < max_stops_per_day:
            day_picks[target_d].append(p)
            used.add(p["place_id"])
            if remaining_budget is not None:
                remaining_budget = max(0, remaining_budget - _place_avg_price(p))

    total_slots_remaining = max(
        1,
        sum(max(0, max_stops_per_day - len(day_picks[d])) for d in dalat_day_numbers),
    )

    def take(
        category: str | None = None,
        *,
        prefer_indoor: bool = False,
        evening: bool = False,
        anchor: dict[str, Any] | None = None,
        prefer_early: bool = False,
        preferred_zone: str | None = None,
        slot_time: Literal["ANY", "MORNING", "LUNCH", "AFTERNOON", "EVENING"] = "ANY",
    ) -> dict[str, Any] | None:
        nonlocal remaining_budget, total_slots_remaining
        pool = [c for c in candidates if c["place_id"] not in used and (category is None or c["category"] == category)]
        if not pool:
            return None
        # Enforce circadian meal/activity appropriateness so desserts never appear at 08:35 AM
        if slot_time == "MORNING":
            morning_pool = [
                c for c in pool
                if "MORNING" in c.get("best_time_of_day", [])
                and not _is_afternoon_only_snack(c)
                and not _is_evening_anchor(c)
            ]
            pool = morning_pool or pool
        elif slot_time == "LUNCH":
            lunch_pool = [
                c for c in pool
                if not _is_afternoon_only_snack(c)
                and not _is_evening_anchor(c)
                and _to_min(c.get("opening_hours", {}).get("open", "07:00")) <= _to_min("11:30")
            ]
            pool = lunch_pool or pool
        elif slot_time == "AFTERNOON":
            afternoon_pool = [
                c for c in pool
                if "AFTERNOON" in c.get("best_time_of_day", [])
                and not _is_evening_anchor(c)
            ]
            pool = afternoon_pool or pool
        elif slot_time == "EVENING":
            strict_ev = [
                c for c in pool
                if _is_evening_anchor(c)
                and _to_min(c.get("opening_hours", {}).get("close", "21:00")) >= _to_min("20:00")
            ]
            ev_pool = strict_ev or [
                c for c in pool
                if "EVENING" in c.get("best_time_of_day", [])
                and _to_min(c.get("opening_hours", {}).get("close", "21:00")) >= _to_min("20:00")
            ]
            pool = ev_pool or pool
        # Avoid mixing opposite East (CAUDAT) & West (TANUNG) zones on the same day
        if anchor:
            a_area = anchor.get("area")
            if a_area == "DALAT_CAUDAT":
                pool = [c for c in pool if c.get("area") != "DALAT_TANUNG"] or pool
            elif a_area == "DALAT_TANUNG":
                pool = [c for c in pool if c.get("area") != "DALAT_CAUDAT"] or pool

        per_slot_cap = (
            max(45000, int((remaining_budget / max(1, total_slots_remaining)) * 1.45))
            if remaining_budget is not None
            else None
        )

        def _score(c: dict[str, Any]) -> tuple[int, int, int, int, int, float, float]:
            avg = _place_avg_price(c)
            fits_budget = 1 if (per_slot_cap is None or avg <= per_slot_cap) else 0
            not_recent = 1 if c["place_id"] not in recent else 0
            zone_match = 1 if (preferred_zone and c.get("area") == preferred_zone) else 0
            early_ok = 1 if (prefer_early and (_to_min(c.get("opening_hours", {}).get("open", "07:00")) <= _to_min("05:30") or c.get("area") == "DALAT_CAUDAT")) else 0
            indoor_ok = 1 if (prefer_indoor and c["environment"] == "INDOOR") else 0
            ev_ok = 1 if ((evening or slot_time == "EVENING") and "EVENING" in c.get("best_time_of_day", [])) else 0
            interest_hits = len(interest_set.intersection(c.get("interests", [])))
            dist_pen = -(ustore.haversine_km(anchor["lat"], anchor["lng"], c["lat"], c["lng"]) / 14.0) if anchor else 0.0
            return (
                fits_budget,
                early_ok,
                not_recent,
                zone_match + indoor_ok + ev_ok,
                interest_hits,
                dist_pen + float(c.get("rating", 4.5)),
                -float(avg) / 100000.0,
            )

        pool.sort(key=_score, reverse=True)
        if rng is not None and len(pool) > 1:
            top_tier = _score(pool[0])[:3]
            contenders = [c for c in pool if _score(c)[:3] == top_tier][:3]
            pick = rng.choice(contenders or pool[:2])
        else:
            pick = pool[0]
        used.add(pick["place_id"])
        total_slots_remaining = max(1, total_slots_remaining - 1)
        if remaining_budget is not None:
            remaining_budget = max(0, remaining_budget - _place_avg_price(pick))
        return pick

    for i, dnum in enumerate(dalat_day_numbers):
        picks = day_picks[dnum]
        day_zone = available_zones[i % len(available_zones)]
        # Circadian slot rhythm: Morning -> Sightseeing -> Savory Lunch -> Afternoon Cafe/Activity -> Evening Dinner
        if "food" in interest_set and "coffee" not in interest_set:
            slots = [
                ("FOOD", True, False, False, "MORNING"),
                ("SIGHTSEEING", False, False, hunt_clouds and i == 0, "MORNING"),
                ("FOOD", True, False, False, "LUNCH"),
                ("SIGHTSEEING", has_rain_risk, False, False, "AFTERNOON"),
                ("FOOD", True, True, False, "EVENING"),
                ("COFFEE", True, True, False, "AFTERNOON"),
            ]
        elif "coffee" in interest_set and "chill" in interest_set:
            slots = [
                ("COFFEE", False, False, hunt_clouds and i == 0, "MORNING"),
                ("SIGHTSEEING", False, False, False, "MORNING"),
                ("FOOD", True, False, False, "LUNCH"),
                ("COFFEE", has_rain_risk, False, False, "AFTERNOON"),
                ("FOOD", True, True, False, "EVENING"),
                ("SIGHTSEEING", has_rain_risk, False, False, "AFTERNOON"),
            ]
        else:
            slots = [
                ("COFFEE" if (hunt_clouds and i == 0) else "SIGHTSEEING", False, False, hunt_clouds and i == 0, "MORNING"),
                ("SIGHTSEEING" if (hunt_clouds and i == 0) else "COFFEE", has_rain_risk, False, False, "MORNING"),
                ("FOOD", True, False, False, "LUNCH"),
                ("SIGHTSEEING", has_rain_risk, False, False, "AFTERNOON"),
                ("FOOD", True, True, False, "EVENING"),
                ("COFFEE", True, True, False, "AFTERNOON"),
            ]
        for cat, indoor, ev, early, slot_t in slots:
            if len(picks) >= max_stops_per_day:
                break
            anchor = picks[-1] if picks else None
            chosen = take(
                cat,
                prefer_indoor=indoor,
                evening=ev,
                anchor=anchor,
                prefer_early=early,
                preferred_zone=day_zone if not anchor else None,
                slot_time=slot_t,
            )
            if chosen:
                picks.append(chosen)
        day_themes[str(dnum)] = zone_themes.get(day_zone, f"Ngày {dnum} · Khám phá Đà Lạt")
    return day_picks, day_themes


def _generate_checklist(
    profile: dict[str, Any],
    stay_place: dict[str, Any],
    origin_point: dict[str, Any],
    weather: dict[str, Any],
    days_count: int,
    hunt_clouds: bool = False,
) -> list[dict[str, Any]]:
    vehicle = profile.get("vehicle_type", "SCOOTER")
    items = [
        {
            "category": "VEHICLE",
            "title": "Kiểm tra phanh trước/sau & áp suất lốp đi đèo",
            "reason": "Đổ Đèo Bảo Lộc & Đèo Prenn dài ~20km cần phanh bám tốt và lốp không quá căng.",
        },
        {
            "category": "VEHICLE",
            "title": (
                "Kiểm tra dây curoa, bố nồi & thay nhớt máy mới (Xe tay ga)"
                if vehicle == "SCOOTER"
                else "Tăng sên, tra dầu nhông sên dĩa & thay nhớt mới"
            ),
            "reason": "Đảm bảo xe không bị lì máy khi leo dốc liên tục trên QL20.",
        },
        {
            "category": "VEHICLE",
            "title": f"Lộ trình thoát cửa ngõ từ {origin_point['name'].split('·')[0].strip()}",
            "reason": origin_point.get("exit_tip") or "Đổ đầy bình xăng trước khi rẽ vào QL20 tại Ngã tư Dầu Giây.",
        },
        {
            "category": "GEAR",
            "title": "Áo mưa bộ rời (quần + áo) & bọc giày chống nước",
            "reason": (
                f"Dự báo có nguy cơ mưa ({weather.get('dalat_rain_prob_pct', 45)}%) khu vực Bảo Lộc / Đà Lạt."
                if weather.get("has_rain_risk")
                else "Thời tiết cao nguyên hay có mưa rào bất chợt buổi chiều."
            ),
        },
        {
            "category": "GEAR",
            "title": (
                f"Áo giữ nhiệt dày, găng tay kín & khăn cổ (săn mây 05:00 · {weather.get('dalat_temp_min_c', 14)}°C)"
                if hunt_clouds
                else f"Áo khoác giữ nhiệt, găng tay kín & khăn cổ (đêm {weather.get('dalat_temp_min_c', 14)}°C)"
            ),
            "reason": "Nhiệt độ giảm mạnh ngay khi lên khỏi Đức Trọng, đặc biệt lạnh buốt vào sáng sớm.",
        },
        {
            "category": "GEAR",
            "title": "Mũ bảo hiểm 3/4 hoặc Fullface có kính chắn gió + sạc dự phòng",
            "reason": "Chống bụi QL20, chống lạnh mặt và giữ pin GPS/Live Tracking suốt chặng ~305km.",
        },
        {
            "category": "STAY_DOCS",
            "title": f"Xác nhận giữ phòng & bãi xe máy tại {stay_place['name']}",
            "reason": f"Điểm lưu trú dự kiến cho {days_count - 1} đêm · {stay_place.get('address', 'Đà Lạt')}.",
        },
        {
            "category": "STAY_DOCS",
            "title": "CCCD, GPLX, Cavet xe & Bảo hiểm xe máy bắt buộc",
            "reason": "Tuyến QL20 Đồng Nai – Lâm Đồng thường xuyên kiểm tra hành chính.",
        },
        {
            "category": "STAY_DOCS",
            "title": "Tiền mặt lẻ 300k–500k (đổ xăng, gửi xe, ăn vặt chợ đêm)",
            "reason": "Một số quán bánh căn, sữa đậu nành và bãi xe ở Đà Lạt chỉ nhận tiền mặt.",
        },
        {
            "category": "SAFETY",
            "title": "Cài Người liên hệ khẩn cấp (SOS) & hẹn Safety Check-in trước khi lên đèo",
            "reason": "Đảm bảo người thân luôn nắm được hành trình khi bạn đi phượt một mình.",
        },
        {
            "category": "SAFETY",
            "title": "Thuốc đau đầu, dầu gió, băng cá nhân & 1 chai nước điện giải",
            "reason": "Phòng thay đổi áp suất/nhiệt độ đột ngột khi lên độ cao 1.500m.",
        },
    ]
    return items


def build_day_route_stops(
    day: dict[str, Any],
    day_number: int,
    total_days: int,
    origin_point: dict[str, Any] | None,
    stay_place: dict[str, Any],
    catalog: dict[str, dict[str, Any]],
) -> list[dict[str, Any]]:
    """Single source of truth for ordered route stops, map markers, OSRM polyline,
    and Google Maps directions URL for a day — stays 100% synced before & after ADAPT.
    """
    origin = origin_point or {
        "name": catalog["SAIGON-PARIS"]["name"],
        "lat": catalog["SAIGON-PARIS"]["lat"],
        "lng": catalog["SAIGON-PARIS"]["lng"],
    }
    sorted_acts = sorted(day["activities"], key=lambda x: (x["start_time"], x.get("activity_id", "")))
    first_time = sorted_acts[0]["start_time"] if sorted_acts else ("06:00" if day_number == 1 else "08:00")
    last_time = sorted_acts[-1]["end_time"] if sorted_acts else "17:30"

    stops: list[dict[str, Any]] = []
    if day_number == 1:
        stops.append({
            "marker_id": "start",
            "activity_id": None,
            "place_id": None,
            "name": origin["name"],
            "canonical_name": origin["name"],
            "address": "",
            "lat": float(origin["lat"]),
            "lng": float(origin["lng"]),
            "type": "ORIGIN",
            "category": "EN_ROUTE_REST",
            "status": "DONE",
            "time": first_time,
            "use_coords": True,
        })
    else:
        stops.append({
            "marker_id": "stay-start",
            "activity_id": None,
            "place_id": stay_place.get("place_id"),
            "name": f"Xuất phát · {stay_place['name']}",
            "canonical_name": stay_place["name"],
            "address": stay_place.get("address", ""),
            "lat": float(stay_place["lat"]),
            "lng": float(stay_place["lng"]),
            "type": "STAY",
            "category": "STAY",
            "status": "DONE",
            "time": first_time,
            "use_coords": False,
        })

    mimosa_added = False
    for a in sorted_acts:
        if a.get("status", "PENDING") not in ("PENDING", "DONE"):
            continue
        pid = a.get("place_id")
        if pid and pid in catalog:
            p = catalog[pid]
            stop = {
                "marker_id": a.get("activity_id") or pid,
                "activity_id": a.get("activity_id"),
                "place_id": pid,
                "name": a["name"],
                "canonical_name": p["name"],
                "address": p.get("address", ""),
                "lat": float(p["lat"]),
                "lng": float(p["lng"]),
                "type": a["type"],
                "category": p["category"],
                "environment": p.get("environment", "MIXED"),
                "status": a.get("status", "PENDING"),
                "time": f"{a['start_time']}–{a['end_time']}",
                "solo_tips": p.get("solo_tips", ""),
                "use_coords": pid in ("EN-MADAGUI", "EN-DAUGIAY", "EN-DINHQUAN"),
            }
            if stops:
                prev = stops[-1]
                same_spot = (
                    (prev.get("place_id") and prev.get("place_id") == pid)
                    or ustore.haversine_km(prev["lat"], prev["lng"], stop["lat"], stop["lng"]) <= 0.08
                )
                if same_spot:
                    # Upgrade synthetic stay-start placeholder with the real activity if identical location
                    if prev.get("activity_id") is None and stop["activity_id"] is not None:
                        stops[-1] = stop
                    continue
            stops.append(stop)
        elif (
            not mimosa_added
            and a.get("type") == "TRAVEL"
            and "mimosa" in str(a.get("name", "")).lower()
        ):
            mimosa_added = True
            stops.append({
                "marker_id": a.get("activity_id") or "mimosa-detour",
                "activity_id": a.get("activity_id"),
                "place_id": None,
                "name": "Đèo Mimosa · Tuyến tránh kẹt",
                "canonical_name": "Đèo Mimosa",
                "address": "Đèo Mimosa, Phường 10, Đà Lạt, Lâm Đồng",
                "lat": 11.9080,
                "lng": 108.4720,
                "type": "TRAVEL",
                "category": "EN_ROUTE_REST",
                "status": a.get("status", "PENDING"),
                "time": f"{a['start_time']}–{a['end_time']}",
                "solo_tips": "Tuyến tránh kẹt thay thế Đèo Prenn.",
                "use_coords": True,
            })

    if day_number == total_days:
        stops.append({
            "marker_id": "end-hcmc",
            "activity_id": None,
            "place_id": None,
            "name": f"Về đích · {origin['name']}",
            "canonical_name": origin["name"],
            "address": "",
            "lat": float(origin["lat"]),
            "lng": float(origin["lng"]),
            "type": "DESTINATION",
            "category": "EN_ROUTE_REST",
            "status": "PENDING",
            "time": last_time,
            "use_coords": True,
        })
    elif day_number > 1 and stops:
        stay_lat, stay_lng = float(stay_place["lat"]), float(stay_place["lng"])
        if ustore.haversine_km(stops[-1]["lat"], stops[-1]["lng"], stay_lat, stay_lng) > 0.15:
            stops.append({
                "marker_id": "stay-end",
                "activity_id": None,
                "place_id": stay_place.get("place_id"),
                "name": f"Về chỗ nghỉ · {stay_place['name']}",
                "canonical_name": stay_place["name"],
                "address": stay_place.get("address", ""),
                "lat": stay_lat,
                "lng": stay_lng,
                "type": "STAY",
                "category": "STAY",
                "status": "PENDING",
                "time": last_time,
                "use_coords": False,
            })
    return stops


def _compute_day_metrics(
    day: dict[str, Any],
    day_number: int,
    total_days: int,
    origin_point: dict[str, Any],
    stay_place: dict[str, Any],
    catalog: dict[str, dict[str, Any]],
) -> dict[str, Any]:
    """Compute realistic road km, riding minutes, and Google Maps motorbike route URL for a day."""
    stops = build_day_route_stops(day, day_number, total_days, origin_point, stay_place, catalog)
    total_km = 0.0
    total_min = 0
    for a, b in zip(stops, stops[1:]):
        total_km += ustore.haversine_km(a["lat"], a["lng"], b["lat"], b["lng"]) * 1.32
        total_min += ustore.estimate_motorbike_minutes(a["lat"], a["lng"], b["lat"], b["lng"])

    return {
        "distance_km": round(total_km, 1),
        "travel_minutes": total_min,
        "google_maps_dir_url": ext.build_google_maps_dir_url(stops),
    }


def _estimate_budget_exact(
    itinerary_days: list[dict[str, Any]],
    stay_place: dict[str, Any],
    origin_point: dict[str, Any],
    catalog: dict[str, dict[str, Any]],
    budget_tier: str,
    budget_vnd: int | None = None,
) -> dict[str, Any]:
    days_count = len(itinerary_days)
    nights = max(1, days_count - 1)
    stay_nightly = _place_avg_price(stay_place) or 450000
    stay_vnd = nights * stay_nightly

    total_km = 0.0
    planned_food_vnd = 0
    planned_tickets_coffee_vnd = 0

    for idx, day in enumerate(itinerary_days, start=1):
        metrics = _compute_day_metrics(day, idx, days_count, origin_point, stay_place, catalog)
        total_km += metrics["distance_km"]
        for a in day["activities"]:
            if a.get("status", "PENDING") not in ("PENDING", "DONE"):
                continue
            p = catalog.get(a.get("place_id") or "")
            if not p:
                continue
            if a["type"] == "VISIT":
                avg_price = _place_avg_price(p)
                if p["category"] == "FOOD":
                    planned_food_vnd += max(35000, avg_price)
                else:
                    planned_tickets_coffee_vnd += avg_price
            elif a["type"] == "REST" and p["category"] == "FOOD":
                # Lunch rest held at an actual restaurant counts toward real food spend
                planned_food_vnd += max(35000, _place_avg_price(p))

    # Realistic motorbike fuel: ~42km/L * 24,000 VND/L, rounded to 10k
    fuel_vnd = max(180000, int(round((total_km / 42.0) * 24000 / 10000.0)) * 10000)
    # Light unlisted breakfast/water buffer only (no high artificial floor so REMOVE visibly reduces cost!)
    corridor_days = min(2, days_count)
    dalat_days = max(0, days_count - corridor_days)
    road_water_buffer = corridor_days * 50000 + dalat_days * 40000
    food_vnd = planned_food_vnd + road_water_buffer
    tickets_coffee_vnd = planned_tickets_coffee_vnd
    total = stay_vnd + fuel_vnd + food_vnd + tickets_coffee_vnd

    result: dict[str, Any] = {
        "nights": nights,
        "stay_nightly_vnd": stay_nightly,
        "stay_vnd": stay_vnd,
        "fuel_vnd": fuel_vnd,
        "food_vnd": food_vnd,
        "tickets_coffee_vnd": tickets_coffee_vnd,
        "total_vnd": total,
        "total_distance_km": round(total_km, 1),
        "budget_vnd": budget_vnd,
        "remaining_vnd": (budget_vnd - total) if budget_vnd else None,
        "utilization_pct": round((total / budget_vnd) * 100) if budget_vnd else None,
        "budget_status": "OK",
    }
    if budget_vnd:
        if total > budget_vnd:
            result["budget_status"] = "OVER_BUDGET"
        elif total >= budget_vnd * 0.88:
            result["budget_status"] = "NEAR_LIMIT"
    return result


def analyze_itinerary_warnings(
    itinerary_days: list[dict[str, Any]],
    *,
    origin_point: dict[str, Any],
    stay_place: dict[str, Any],
    catalog: dict[str, dict[str, Any]],
    profile: dict[str, Any],
    budget_info: dict[str, Any],
    trip_pace: str = "BALANCED",
) -> list[dict[str, Any]]:
    """Detect realistic travel constraints: budget overrun, opposite-zone zig-zag,
    excessive daily riding, steep passes for beginners, or packed schedules.
    """
    warnings: list[dict[str, Any]] = []
    total_days = len(itinerary_days)

    budget_vnd = budget_info.get("budget_vnd")
    total_vnd = budget_info.get("total_vnd", 0)
    if budget_vnd and total_vnd > budget_vnd:
        diff = total_vnd - budget_vnd
        warnings.append({
            "code": "OVER_BUDGET",
            "severity": "HIGH",
            "day_number": None,
            "title": f"Vượt ngân sách {diff:,.0f} đ".replace(",", "."),
            "detail": (
                f"Dự kiến tổng {total_vnd:,.0f} đ so với ngân sách {budget_vnd:,.0f} đ. "
                "Bạn có thể đổi nơi lưu trú giá mềm hơn hoặc bấm Tự động tối ưu để cắt bớt điểm tốn phí."
            ).replace(",", "."),
            "can_auto_fix": True,
        })

    is_beginner = profile.get("experience_level") == "BEGINNER"
    avoid_night = bool(profile.get("avoid_night_riding", True))
    pace_max = {"RELAXED": 4, "BALANCED": 5, "PACKED": 7}.get(trip_pace, 5)

    for idx, day in enumerate(itinerary_days, start=1):
        if idx in (1, total_days):
            continue
        metrics = _compute_day_metrics(day, idx, total_days, origin_point, stay_place, catalog)
        visits = [
            a for a in day["activities"]
            if a.get("status", "PENDING") in ("PENDING", "DONE") and a["type"] == "VISIT"
        ]
        visit_places = [catalog[a["place_id"]] for a in visits if a.get("place_id") in catalog]
        areas = {p.get("area") for p in visit_places}

        if "DALAT_CAUDAT" in areas and "DALAT_TANUNG" in areas:
            warnings.append({
                "code": "OPPOSITE_ZONES",
                "severity": "HIGH",
                "day_number": idx,
                "title": f"Ngày {idx}: Trái tuyến Đông – Tây (Cầu Đất & Tà Nung)",
                "detail": "Cầu Đất (phía Đông) và Tà Nung (phía Tây) cách nhau hơn 45km xuyên thành phố, dễ mất sức và kẹt giờ cao điểm.",
                "can_auto_fix": True,
            })

        if metrics["distance_km"] > 55 or metrics["travel_minutes"] > 110:
            warnings.append({
                "code": "EXCESSIVE_TRAVEL",
                "severity": "MEDIUM",
                "day_number": idx,
                "title": f"Ngày {idx}: Quãng đường hơi xa ({metrics['distance_km']} km · ~{metrics['travel_minutes']}p chạy xe)",
                "detail": "Di chuyển nhiều trong Đà Lạt sẽ giảm thời gian chill. Hãy bỏ bớt điểm xa nhất hoặc bấm Tự động tối ưu.",
                "can_auto_fix": True,
            })

        if is_beginner:
            steep = [p["name"] for p in visit_places if p.get("road_difficulty") == "STEEP_PASS"]
            if steep:
                warnings.append({
                    "code": "DIFFICULT_ROAD_FOR_BEGINNER",
                    "severity": "HIGH",
                    "day_number": idx,
                    "title": f"Ngày {idx}: Có đoạn đường dốc/đèo khó ({', '.join(steep[:2])})",
                    "detail": "Hồ sơ tay lái của bạn đang là Tay lái mới — nên đổi sang điểm đường dễ hoặc đi ban ngày khi trời khô ráo.",
                    "can_auto_fix": True,
                })

        last_end = max((_to_min(a["end_time"]) for a in day["activities"] if a.get("status", "PENDING") in ("PENDING", "DONE")), default=0)
        if len(visits) > pace_max or (avoid_night and last_end > _to_min("21:15")):
            warnings.append({
                "code": "PACKED_DAY",
                "severity": "MEDIUM",
                "day_number": idx,
                "title": f"Ngày {idx}: Lịch hơi dày ({len(visits)} điểm · kết thúc {_to_clock(last_end)})",
                "detail": "Nên giữ nhịp vừa phải để còn thời gian nghỉ và về chỗ nghỉ trước khi trời Đà Lạt xuống lạnh sâu.",
                "can_auto_fix": True,
            })

    return warnings


def _enrich_itinerary_response(user_id: str, itinerary: dict[str, Any]) -> dict[str, Any]:
    iid = itinerary["itinerary_id"]
    meta = ustore.get_itinerary_metadata(iid)
    checklist = ustore.list_checklist_items(iid)
    tracking = ustore.get_tracking_state(iid)
    journal = ustore.list_journal_entries(iid)
    catalog = ustore.rich_catalog_by_id(user_id)
    weather = ext.fetch_corridor_weather(itinerary["departure_date"])

    origin_point = meta.get("origin") or _resolve_origin(None, None, None)
    stay_place = catalog.get(meta.get("stay_place_id") or "") or catalog["DL-STAY-001"]
    total_days = len(itinerary["days"])

    enriched_days = []
    for day in itinerary["days"]:
        d_copy = dict(day)
        d_copy["theme"] = meta["day_themes"].get(str(day["day_number"]), f"Ngày {day['day_number']} · Khám phá")
        metrics = _compute_day_metrics(day, day["day_number"], total_days, origin_point, stay_place, catalog)
        d_copy["distance_km"] = metrics["distance_km"]
        d_copy["travel_minutes"] = metrics["travel_minutes"]
        d_copy["google_maps_dir_url"] = metrics["google_maps_dir_url"]

        acts = []
        for a in day["activities"]:
            a_copy = dict(a)
            place = catalog.get(a["place_id"]) if a.get("place_id") else None
            if place:
                a_copy["place"] = {
                    "place_id": place["place_id"],
                    "category": place["category"],
                    "area": place.get("area", "DALAT_CENTER"),
                    "address": place.get("address", ""),
                    "lat": place["lat"],
                    "lng": place["lng"],
                    "dist_to_center_km": place.get("dist_to_center_km"),
                    "environment": place["environment"],
                    "road_difficulty": place["road_difficulty"],
                    "image_url": place.get("image_url", ""),
                    "solo_tips": place.get("solo_tips", ""),
                    "warnings": place.get("warnings", []),
                    "price_min_vnd": place.get("price_min_vnd", 0),
                    "price_max_vnd": place.get("price_max_vnd", 0),
                    "google_maps_url": place.get("google_maps_url", ""),
                    "website_url": place.get("website_url", ""),
                    "fanpage_url": place.get("fanpage_url", ""),
                    "phone": place.get("phone", ""),
                }
            acts.append(a_copy)
        d_copy["activities"] = acts
        enriched_days.append(d_copy)

    enriched_itinerary = {**itinerary, "days": enriched_days}
    return {
        "itinerary": enriched_itinerary,
        "metadata": meta,
        "checklist": checklist,
        "tracking": tracking,
        "weather": weather,
        "journal": journal,
    }


def _persist_rebuilt_day(
    db,
    itinerary_id: str,
    day_id: str,
    new_activities: list[dict[str, Any]],
) -> None:
    db.execute("DELETE FROM activities WHERE day_id = ?", (day_id,))
    for act in new_activities:
        db.execute(
            """
            INSERT INTO activities (
                activity_id, day_id, type, name, place_id,
                start_time, end_time, status, is_optional
            ) VALUES (?, ?, ?, ?, ?, ?, ?, 'PENDING', ?)
            """,
            (
                store.new_id(),
                day_id,
                act["type"],
                act["name"],
                act.get("place_id"),
                act["start_time"],
                act["end_time"],
                1 if act.get("is_optional", True) else 0,
            ),
        )
    db.execute(
        "UPDATE itineraries SET version = version + 1 WHERE itinerary_id = ?",
        (itinerary_id,),
    )


@router.get("/presets")
def get_planning_presets(user_id: Annotated[str, Depends(current_user)] = ""):
    """Return TP.HCM departure hubs, curated Da Lat guide presets, budget chips, and prep tips."""
    return {
        "hcmc_origins": ext.HCMC_ORIGINS,
        "guide_presets": DALAT_GUIDE_PRESETS,
        "budget_chips_vnd": BUDGET_CHIPS_VND,
        "dalat_prep_tips": DALAT_PREP_TIPS,
    }


@router.get("/geocode")
def geocode_place(
    q: str = Query(min_length=1, max_length=160),
    area: Literal["HCMC", "DALAT", "ANY"] = "ANY",
    user_id: Annotated[str, Depends(current_user)] = "",
):
    return {"results": ext.geocode_vietnam_place(q, area_hint=area)}


@router.get("/weather/corridor")
def get_corridor_weather(
    target_date: str | None = None,
    user_id: Annotated[str, Depends(current_user)] = "",
):
    return ext.fetch_corridor_weather(target_date)


@router.post("/generate", status_code=201)
def generate_plan_v2(payload: PlanV2Request, user_id: Annotated[str, Depends(current_user)]):
    profile = ustore.get_rider_profile(user_id)
    days_count = (payload.return_date - payload.departure_date).days + 1
    nights = max(1, days_count - 1)
    origin_point = _resolve_origin(
        payload.origin_name, payload.origin_lat, payload.origin_lng, payload.origin_exit_tip
    )

    # Apply curated Da Lat guide preset if requested
    preset = next((p for p in DALAT_GUIDE_PRESETS if p["id"] == payload.guide_preset_id), None)
    hunt_clouds = payload.hunt_clouds or bool(preset and preset["hunt_clouds"])
    must_ids = list(dict.fromkeys([
        *payload.must_include_place_ids,
        *(preset["place_ids"] if preset else []),
    ]))
    merged_interests = list(dict.fromkeys([
        *payload.interests,
        *(preset["interests"] if preset else []),
        *(profile.get("travel_styles", []) if payload.use_rider_profile else []),
    ]))

    budget_tier = payload.budget_tier or _budget_vnd_to_tier(
        payload.budget_vnd, days_count, profile.get("budget_tier", "MODERATE")
    )
    history = _recent_user_history(user_id)
    rng = random.SystemRandom()
    user_locked_stay = bool(payload.stay_place_id or payload.custom_stay is not None)
    stay_place = _select_stay_anchor(
        user_id,
        payload.stay_place_id,
        payload.custom_stay,
        profile,
        budget_tier,
        payload.budget_vnd,
        nights,
        days_count=days_count,
        recent_stays=history["recent_stays"],
        rng=rng,
    )
    catalog = ustore.rich_catalog_by_id(user_id)
    weather = ext.fetch_corridor_weather(payload.departure_date.isoformat())

    all_dalat = [
        item for item in catalog.values()
        if item["category"] in ("COFFEE", "FOOD", "SIGHTSEEING")
        and item.get("area") not in ("EN_ROUTE", "HCMC")
    ]
    if profile.get("experience_level") == "BEGINNER":
        safe_dalat = [c for c in all_dalat if c.get("road_difficulty") != "STEEP_PASS" or c["place_id"] in must_ids]
        if len(safe_dalat) >= 15:
            all_dalat = safe_dalat

    # Compute exact activity budget left after lodging, corridor fuel, and light snack buffer
    stay_total_est = nights * (_place_avg_price(stay_place) or 450000)
    est_fuel_and_snacks = 350000 + min(2, days_count) * 50000 + max(0, days_count - 2) * 40000
    remaining_activity_budget: int | None = (
        max(120000, payload.budget_vnd - stay_total_est - est_fuel_and_snacks)
        if payload.budget_vnd
        else None
    )

    interest_set = set(merged_interests)
    all_dalat.sort(
        key=lambda c: (
            c["place_id"] in must_ids,
            c["place_id"] not in history["recent_visits"],
            len(interest_set.intersection(c.get("interests", []))),
            float(c.get("rating", 4.5)),
            -_place_avg_price(c),
        ),
        reverse=True,
    )

    max_dinner_budget = (
        max(70000, int(remaining_activity_budget * 0.35))
        if remaining_activity_budget is not None
        else None
    )
    day1_dinner = _pick_day1_dinner(
        all_dalat,
        stay_place,
        profile=profile,
        interests=interest_set,
        recent_visits=history["recent_visits"],
        last_day1_dinners=history["last_day1_dinners"],
        max_dinner_budget=max_dinner_budget,
        rng=rng,
    )
    if remaining_activity_budget is not None and day1_dinner:
        remaining_activity_budget = max(60000, remaining_activity_budget - _place_avg_price(day1_dinner))

    dalat_day_numbers = list(range(2, days_count))
    remaining_candidates = [c for c in all_dalat if not day1_dinner or c["place_id"] != day1_dinner["place_id"]]
    max_stops_per_day = {"RELAXED": 3, "BALANCED": 5, "PACKED": 6}.get(payload.trip_pace, 5)

    ai_design, ai_mode = (None, "SMART_FALLBACK")
    # If user picked a curated preset or many explicit must-include places, honor them deterministically with geo-clustering
    if dalat_day_numbers and not preset and len(payload.must_include_place_ids) < 3:
        ai_design, ai_mode = ai_service.design_dalat_days_with_ai(
            profile=profile,
            dalat_day_numbers=dalat_day_numbers,
            interests=merged_interests,
            stay_place=stay_place,
            candidates=remaining_candidates,
            weather_brief=weather["summary"],
            budget_vnd=payload.budget_vnd,
            remaining_activity_budget_vnd=remaining_activity_budget,
            avoid_recent_place_ids=sorted(history["recent_visits"]),
        )

    origin_short = origin_point["name"].split("·")[0].strip()
    day_picks: dict[int, list[dict[str, Any]]] = {}
    day_themes: dict[str, str] = {
        "1": f"Khởi hành {origin_short} → QL20 → Đèo Bảo Lộc → {stay_place['name']}",
        str(days_count): f"Đà Lạt → Đèo Prenn → Bảo Lộc → {origin_short} an toàn",
    }

    if ai_design and ai_design.get("days"):
        used_ids: set[str] = {day1_dinner["place_id"]} if day1_dinner else set()
        for d in ai_design["days"]:
            dnum = int(d["day_number"])
            if dnum not in dalat_day_numbers:
                continue
            valid_list = []
            # Guarantee user must-include spots appear first on Day 2
            if dnum == 2:
                for mpid in payload.must_include_place_ids:
                    if mpid in catalog and mpid not in used_ids and catalog[mpid]["category"] in ("COFFEE", "FOOD", "SIGHTSEEING"):
                        valid_list.append(catalog[mpid])
                        used_ids.add(mpid)
            for pid in d.get("place_ids", []):
                if len(valid_list) >= max_stops_per_day:
                    break
                if pid in catalog and pid not in used_ids and catalog[pid]["category"] in ("COFFEE", "FOOD", "SIGHTSEEING"):
                    valid_list.append(catalog[pid])
                    used_ids.add(pid)
            if len(valid_list) >= 3:
                day_picks[dnum] = valid_list[:max_stops_per_day]
                day_themes[str(dnum)] = d.get("theme") or f"Ngày {dnum} · Khám phá Đà Lạt"

    missing_days = [d for d in dalat_day_numbers if d not in day_picks]
    if missing_days:
        already_used = {p["place_id"] for plist in day_picks.values() for p in plist}
        if day1_dinner:
            already_used.add(day1_dinner["place_id"])
        fresh_pool = [c for c in remaining_candidates if c["place_id"] not in already_used]
        fb_picks, fb_themes = _heuristic_dalat_day_picks(
            missing_days,
            fresh_pool,
            must_ids,
            weather["has_rain_risk"],
            max_stops_per_day=max_stops_per_day,
            hunt_clouds=hunt_clouds,
            interests=merged_interests,
            recent_visit_ids=history["recent_visits"],
            activity_budget_vnd=remaining_activity_budget,
            rng=rng,
        )
        day_picks.update(fb_picks)
        day_themes.update(fb_themes)
        if preset:
            ai_mode = "GUIDE_PRESET"

    def _assemble_days(
        anchor_stay: dict[str, Any],
        d1_dinner: dict[str, Any] | None,
        picks_by_day: dict[int, list[dict[str, Any]]],
    ) -> list[dict[str, Any]]:
        built: list[dict[str, Any]] = [
            _build_corridor_day(
                day_date=payload.departure_date.isoformat(),
                direction="UP",
                start_time_str=payload.departure_time,
                origin_point=origin_point,
                stay_place=anchor_stay,
                profile=profile,
                min_rest_minutes=payload.min_rest_minutes,
                catalog=catalog,
                dinner_place=d1_dinner,
            )
        ]
        for dnum in dalat_day_numbers:
            d_date = (payload.departure_date + timedelta(days=dnum - 1)).isoformat()
            built.append(
                _build_dalat_exploration_day(
                    day_date=d_date,
                    stay_place=anchor_stay,
                    selected_places=picks_by_day[dnum],
                    min_rest_minutes=payload.min_rest_minutes,
                    avoid_night_riding=bool(profile.get("avoid_night_riding", True)),
                    hunt_clouds=hunt_clouds and dnum == 2,
                )
            )
        ret_start = "07:00" if profile.get("experience_level") == "BEGINNER" else "08:00"
        built.append(
            _build_corridor_day(
                day_date=payload.return_date.isoformat(),
                direction="DOWN",
                start_time_str=ret_start,
                origin_point=origin_point,
                stay_place=anchor_stay,
                profile=profile,
                min_rest_minutes=payload.min_rest_minutes,
                catalog=catalog,
            )
        )
        return built

    planned_days = _assemble_days(stay_place, day1_dinner, day_picks)

    # Pre-save strict budget guard: when user did NOT lock an expensive stay, ensure AI draft fits budget_vnd!
    if payload.budget_vnd and not user_locked_stay:
        pre_budget = _estimate_budget_exact(
            planned_days, stay_place, origin_point, catalog, budget_tier, payload.budget_vnd
        )
        if pre_budget["total_vnd"] > payload.budget_vnd:
            # 1. Step down stay to a cheaper verified stay if lodging is pushing over budget
            stays_all = ustore.query_rich_places(user_id=user_id, category="STAY", limit=40)
            if profile.get("experience_level") == "BEGINNER":
                stays_all = [s for s in stays_all if s.get("road_difficulty") == "EASY"] or stays_all
            cheaper_stays = sorted(
                [s for s in stays_all if _place_avg_price(s) < _place_avg_price(stay_place)],
                key=lambda s: (_place_avg_price(s), -float(s.get("rating", 4.5))),
            )
            for cand_stay in cheaper_stays:
                stay_place = cand_stay
                day_themes["1"] = f"Khởi hành {origin_short} → QL20 → Đèo Bảo Lộc → {stay_place['name']}"
                planned_days = _assemble_days(stay_place, day1_dinner, day_picks)
                pre_budget = _estimate_budget_exact(
                    planned_days, stay_place, origin_point, catalog, budget_tier, payload.budget_vnd
                )
                if pre_budget["total_vnd"] <= payload.budget_vnd:
                    break

        # 2. Swap expensive non-must visits to cheaper same-category spots or trim until within budget
        must_set = set(must_ids)
        for _ in range(10):
            if pre_budget["total_vnd"] <= payload.budget_vnd:
                break
            used_now = {p["place_id"] for plist in day_picks.values() for p in plist}
            if day1_dinner:
                used_now.add(day1_dinner["place_id"])
            best_target: tuple[int, int, dict[str, Any]] | None = None
            for dnum in dalat_day_numbers:
                for p in day_picks[dnum]:
                    if p["place_id"] in must_set:
                        continue
                    avg = _place_avg_price(p)
                    if avg >= 40000 and (best_target is None or avg > best_target[0]):
                        best_target = (avg, dnum, p)
            if day1_dinner and day1_dinner["place_id"] not in must_set:
                d1_avg = _place_avg_price(day1_dinner)
                if d1_avg >= 60000 and (best_target is None or d1_avg > best_target[0]):
                    best_target = (d1_avg, 1, day1_dinner)
            if best_target is None:
                break
            t_avg, t_day, t_place = best_target
            cheaper_same_cat = sorted(
                [
                    c for c in all_dalat
                    if c["category"] == t_place["category"]
                    and c["place_id"] not in used_now
                    and _place_avg_price(c) + 25000 <= t_avg
                ],
                key=lambda c: (_place_avg_price(c), -float(c.get("rating", 4.5))),
            )
            if cheaper_same_cat:
                replacement = cheaper_same_cat[0]
                if t_day == 1:
                    day1_dinner = replacement
                else:
                    idx_p = day_picks[t_day].index(t_place)
                    day_picks[t_day][idx_p] = replacement
            elif t_day == 1:
                day1_dinner = None
            elif len(day_picks[t_day]) > 2:
                day_picks[t_day].remove(t_place)
            else:
                break
            planned_days = _assemble_days(stay_place, day1_dinner, day_picks)
            pre_budget = _estimate_budget_exact(
                planned_days, stay_place, origin_point, catalog, budget_tier, payload.budget_vnd
            )

    class _SaveProxy:
        departure_date = payload.departure_date
        return_date = payload.return_date
        departure_time = payload.departure_time
        interests = [i for i in payload.interests if i in ("nature", "coffee", "culture", "food")] or ["nature"]
        min_rest_minutes = payload.min_rest_minutes

    with store.connect() as db, db:
        itinerary = store.save_draft(db, user_id, _SaveProxy, planned_days)

    budget = _estimate_budget_exact(
        itinerary["days"], stay_place, origin_point, catalog, budget_tier, payload.budget_vnd
    )
    warnings = analyze_itinerary_warnings(
        itinerary["days"],
        origin_point=origin_point,
        stay_place=stay_place,
        catalog=catalog,
        profile=profile,
        budget_info=budget,
        trip_pace=payload.trip_pace,
    )

    trip_title = (
        (preset["title"].split(" ", 1)[-1] + f" ({days_count}N{nights}Đ)")
        if preset
        else (ai_design or {}).get("trip_title") or f"Đà Lạt {days_count}N{nights}Đ · từ {origin_short}"
    )
    ai_summary = (ai_design or {}).get("ai_summary") or (
        f"Xuất phát từ {origin_point['name']} ({payload.departure_time}), lưu trú tại {stay_place['name']}. "
        f"Các điểm Đà Lạt đã được gom cụm gần nhau theo Nearest-Neighbor và kiểm tra ngân sách thực tế."
    )
    ustore.save_itinerary_metadata(
        itinerary["itinerary_id"],
        {
            "title": trip_title,
            "stay_place_id": stay_place["place_id"],
            "stay_place_name": stay_place["name"],
            "budget_tier": budget_tier,
            "estimated_budget": budget,
            "day_themes": day_themes,
            "ai_summary": ai_summary,
            "ai_mode": ai_mode,
            "origin": origin_point,
            "budget_vnd": payload.budget_vnd,
            "trip_pace": payload.trip_pace,
            "hunt_clouds": hunt_clouds,
            "custom_stay": payload.custom_stay.model_dump() if payload.custom_stay else None,
            "warnings": warnings,
        },
    )
    checklist_items = _generate_checklist(
        profile, stay_place, origin_point, weather, days_count, hunt_clouds=hunt_clouds
    )
    ustore.save_checklist_items(itinerary["itinerary_id"], checklist_items)
    ustore.upsert_tracking_state(
        itinerary["itinerary_id"],
        {
            "current_phase": "PREP",
            "current_lat": origin_point["lat"],
            "current_lng": origin_point["lng"],
            "active_day_number": 1,
        },
    )

    enriched = _enrich_itinerary_response(user_id, itinerary)
    return {"draft_id": itinerary["itinerary_id"], **enriched}


@router.get("/{itinerary_id}/alternatives")
def get_activity_alternatives(
    itinerary_id: str,
    activity_id: str,
    day_number: int = 2,
    user_id: Annotated[str, Depends(current_user)] = "",
):
    """Suggest up to 18 real, unvisited, nearby & budget-compatible alternatives to swap into a slot."""
    with store.connect() as db:
        itinerary = owned(db, itinerary_id, user_id)

    catalog = ustore.rich_catalog_by_id(user_id)
    meta = ustore.get_itinerary_metadata(itinerary_id)
    profile = ustore.get_rider_profile(user_id)
    stay_place = catalog.get(meta.get("stay_place_id") or "") or catalog["DL-STAY-001"]

    used_ids: set[str] = set()
    target_place = None
    for d in itinerary["days"]:
        for a in d["activities"]:
            if a.get("place_id") and a["status"] in ("PENDING", "DONE"):
                used_ids.add(a["place_id"])
            if a["activity_id"] == activity_id and a.get("place_id") in catalog:
                target_place = catalog[a["place_id"]]

    anchor = target_place or stay_place
    target_cat = target_place["category"] if target_place else None
    is_beginner = profile.get("experience_level") == "BEGINNER"

    pool = [
        item for item in catalog.values()
        if item["category"] in ("COFFEE", "FOOD", "SIGHTSEEING")
        and item.get("area") not in ("EN_ROUTE", "HCMC")
        and item["place_id"] not in used_ids
    ]
    if is_beginner:
        safe = [c for c in pool if c.get("road_difficulty") != "STEEP_PASS"]
        if len(safe) >= 6:
            pool = safe

    scored = []
    for item in pool:
        dist = round(ustore.haversine_km(anchor["lat"], anchor["lng"], item["lat"], item["lng"]), 1)
        same_cat = 1 if (target_cat and item["category"] == target_cat) else 0
        same_area = 1 if (target_place and item.get("area") == target_place.get("area")) else 0
        scored.append((
            same_cat,
            same_area,
            -dist,
            item.get("rating", 4.5),
            {
                **item,
                "distance_km": dist,
                "eta_minutes": ustore.estimate_motorbike_minutes(anchor["lat"], anchor["lng"], item["lat"], item["lng"]),
            },
        ))

    scored.sort(key=lambda x: (x[0], x[1], x[2], x[3]), reverse=True)
    return {
        "activity_id": activity_id,
        "day_number": day_number,
        "alternatives": [row[4] for row in scored[:18]],
    }


@router.post("/{itinerary_id}/edit-activity")
def edit_plan_activity(
    itinerary_id: str,
    payload: EditActivityInput,
    user_id: Annotated[str, Depends(current_user)],
):
    """Interactive Draft Studio mutation endpoint:
    REMOVE / SWAP / ADD / CHANGE_STAY / AUTO_OPTIMIZE with instant geographic re-ordering,
    travel leg recalculation, exact VND budget update, and smart constraint warnings.
    """
    with store.connect() as db:
        itinerary = owned(db, itinerary_id, user_id)

    meta = ustore.get_itinerary_metadata(itinerary_id)
    profile = ustore.get_rider_profile(user_id)
    catalog = ustore.rich_catalog_by_id(user_id)
    origin_point = meta.get("origin") or _resolve_origin(None, None, None)
    stay_place = catalog.get(meta.get("stay_place_id") or "") or catalog["DL-STAY-001"]
    total_days = len(itinerary["days"])
    hunt_clouds = bool(meta.get("hunt_clouds", False))
    trip_pace = meta.get("trip_pace", "BALANCED")
    budget_vnd = meta.get("budget_vnd")
    budget_tier = meta.get("budget_tier", "MODERATE")
    avoid_night = bool(profile.get("avoid_night_riding", True))
    min_rest = int(itinerary.get("min_rest_minutes", 60))

    change_summary = "Đã cập nhật lịch trình."

    # Persist any new custom_stay or custom_place BEFORE acquiring BEGIN IMMEDIATE lock
    # to avoid nested SQLite write connections.
    precreated_custom_stay: dict[str, Any] | None = None
    precreated_custom_place: dict[str, Any] | None = None
    if payload.action == "CHANGE_STAY" and payload.custom_stay is not None:
        precreated_custom_stay = _select_stay_anchor(
            user_id, None, payload.custom_stay, profile, budget_tier, budget_vnd, max(1, total_days - 1)
        )
        catalog = ustore.rich_catalog_by_id(user_id)
    elif payload.action == "ADD" and payload.custom_place is not None:
        cp = payload.custom_place
        precreated_custom_place = ustore.save_custom_place(
            user_id,
            {
                "name": cp.name.strip(),
                "category": cp.category,
                "area": "DALAT_CENTER",
                "address": cp.address.strip() or "Đà Lạt, Lâm Đồng",
                "lat": cp.lat,
                "lng": cp.lng,
                "environment": "MIXED",
                "road_difficulty": "EASY",
                "solo_friendly": True,
                "price_min_vnd": cp.price_vnd,
                "price_max_vnd": cp.price_vnd,
                "interests": ["coffee" if cp.category == "COFFEE" else "food" if cp.category == "FOOD" else "nature"],
                "solo_tips": "Địa điểm thực tế do bạn tự tìm kiếm & thêm vào lịch trình.",
                "source_platform": "USER_GEOCODED",
            },
        )
        catalog = ustore.rich_catalog_by_id(user_id)

    with store.connect() as db, db:
        db.execute("BEGIN IMMEDIATE")
        itinerary = owned(db, itinerary_id, user_id)

        if payload.action == "CHANGE_STAY":
            if precreated_custom_stay is not None:
                stay_place = precreated_custom_stay
            elif payload.new_place_id and payload.new_place_id in catalog:
                stay_place = catalog[payload.new_place_id]
            else:
                raise APIError(422, "INVALID_STAY", "Vui lòng chọn nơi lưu trú hợp lệ.")
            # Re-anchor Day 1, Da Lat days, and Return day to the new stay
            day1_visits = [
                catalog[a["place_id"]]
                for a in itinerary["days"][0]["activities"]
                if a["type"] == "VISIT" and a.get("place_id") in catalog
            ]
            new_day1 = _build_corridor_day(
                day_date=itinerary["days"][0]["date"],
                direction="UP",
                start_time_str=itinerary["departure_time"],
                origin_point=origin_point,
                stay_place=stay_place,
                profile=profile,
                min_rest_minutes=min_rest,
                catalog=catalog,
                dinner_place=day1_visits[0] if day1_visits else None,
            )
            _persist_rebuilt_day(db, itinerary_id, itinerary["days"][0]["day_id"], new_day1["activities"])
            for d in itinerary["days"][1:-1]:
                d_places = [
                    catalog[a["place_id"]]
                    for a in d["activities"]
                    if a["type"] == "VISIT" and a["status"] in ("PENDING", "DONE") and a.get("place_id") in catalog
                ]
                rebuilt = _build_dalat_exploration_day(
                    day_date=d["date"],
                    stay_place=stay_place,
                    selected_places=d_places,
                    min_rest_minutes=min_rest,
                    avoid_night_riding=avoid_night,
                    hunt_clouds=hunt_clouds and d["day_number"] == 2,
                    force_include_all=True,
                )
                _persist_rebuilt_day(db, itinerary_id, d["day_id"], rebuilt["activities"])
            return_start = "07:00" if profile.get("experience_level") == "BEGINNER" else "08:00"
            new_last = _build_corridor_day(
                day_date=itinerary["days"][-1]["date"],
                direction="DOWN",
                start_time_str=return_start,
                origin_point=origin_point,
                stay_place=stay_place,
                profile=profile,
                min_rest_minutes=min_rest,
                catalog=catalog,
            )
            _persist_rebuilt_day(db, itinerary_id, itinerary["days"][-1]["day_id"], new_last["activities"])
            change_summary = f"Đã đổi nơi lưu trú sang {stay_place['name']} và tính lại toàn bộ quãng đường."

        elif payload.action == "AUTO_OPTIMIZE":
            trimmed: list[str] = []
            is_beginner = profile.get("experience_level") == "BEGINNER"
            pace_max = {"RELAXED": 4, "BALANCED": 5, "PACKED": 6}.get(trip_pace, 5)

            for d in itinerary["days"][1:-1]:
                d_places = [
                    catalog[a["place_id"]]
                    for a in d["activities"]
                    if a["type"] == "VISIT" and a["status"] in ("PENDING", "DONE") and a.get("place_id") in catalog
                ]
                # 1. Remove steep pass stops if beginner
                if is_beginner:
                    kept = []
                    for p in d_places:
                        if p.get("road_difficulty") == "STEEP_PASS" and len(d_places) - len(trimmed) > 2:
                            trimmed.append(p["name"])
                        else:
                            kept.append(p)
                    d_places = kept

                # 2. Resolve East (CAUDAT) vs West (TANUNG) conflict by dropping the farther minority zone
                areas = [p.get("area") for p in d_places]
                if "DALAT_CAUDAT" in areas and "DALAT_TANUNG" in areas:
                    drop_zone = "DALAT_TANUNG" if areas.count("DALAT_CAUDAT") >= areas.count("DALAT_TANUNG") else "DALAT_CAUDAT"
                    kept = []
                    for p in d_places:
                        if p.get("area") == drop_zone:
                            trimmed.append(p["name"])
                        else:
                            kept.append(p)
                    d_places = kept

                # 3. Trim farthest outlier if > pace_max or total distance > 52km
                while len(d_places) > pace_max:
                    farthest = max(d_places, key=lambda p: ustore.haversine_km(stay_place["lat"], stay_place["lng"], p["lat"], p["lng"]))
                    d_places.remove(farthest)
                    trimmed.append(farthest["name"])

                while len(d_places) > 2:
                    ordered = _order_places_nearest_neighbor(stay_place, d_places, hunt_clouds=hunt_clouds and d["day_number"] == 2)
                    pts = [(stay_place["lat"], stay_place["lng"]), *[(p["lat"], p["lng"]) for p in ordered], (stay_place["lat"], stay_place["lng"])]
                    dist_km = sum(ustore.haversine_km(a[0], a[1], b[0], b[1]) * 1.32 for a, b in zip(pts, pts[1:]))
                    if dist_km <= 52.0:
                        break
                    farthest = max(d_places, key=lambda p: ustore.haversine_km(stay_place["lat"], stay_place["lng"], p["lat"], p["lng"]))
                    d_places.remove(farthest)
                    trimmed.append(farthest["name"])

                rebuilt = _build_dalat_exploration_day(
                    day_date=d["date"],
                    stay_place=stay_place,
                    selected_places=d_places,
                    min_rest_minutes=min_rest,
                    avoid_night_riding=avoid_night,
                    hunt_clouds=hunt_clouds and d["day_number"] == 2,
                )
                _persist_rebuilt_day(db, itinerary_id, d["day_id"], rebuilt["activities"])

            # 4. If still over budget_vnd, actually rebalance stay + expensive paid visits until within budget!
            temp_it = owned(db, itinerary_id, user_id)
            temp_budget = _estimate_budget_exact(temp_it["days"], stay_place, origin_point, catalog, budget_tier, budget_vnd)
            stay_changed_name: str | None = None
            swapped_cheaper: list[str] = []

            if budget_vnd and temp_budget["total_vnd"] > budget_vnd:
                nights_opt = max(1, total_days - 1)
                is_custom_stay = bool(meta.get("custom_stay")) or stay_place.get("source_platform") == "USER_BOOKED_STAY"
                if not is_custom_stay and temp_budget["stay_vnd"] > int(budget_vnd * 0.42):
                    stays_pool = [
                        p for p in catalog.values()
                        if p.get("category") == "STAY"
                        and p.get("source_platform") != "USER_BOOKED_STAY"
                        and _place_avg_price(p) < _place_avg_price(stay_place)
                    ]
                    if is_beginner:
                        stays_pool = [s for s in stays_pool if s.get("road_difficulty") == "EASY"] or stays_pool
                    target_nightly = max(200000, int((budget_vnd * 0.42) / nights_opt))
                    fitting_stays = [s for s in stays_pool if _place_avg_price(s) <= target_nightly]
                    cand_list = (
                        sorted(fitting_stays, key=lambda s: (float(s.get("rating", 4.5)), -_place_avg_price(s)), reverse=True)
                        if fitting_stays
                        else sorted(stays_pool, key=_place_avg_price)
                    )
                    if cand_list:
                        stay_place = cand_list[0]
                        stay_changed_name = stay_place["name"]
                        d1_visits = [
                            catalog[a["place_id"]]
                            for a in temp_it["days"][0]["activities"]
                            if a["type"] == "VISIT" and a["status"] in ("PENDING", "DONE") and a.get("place_id") in catalog
                        ]
                        rebuilt_d1 = _build_corridor_day(
                            day_date=temp_it["days"][0]["date"],
                            direction="UP",
                            start_time_str=temp_it["departure_time"],
                            origin_point=origin_point,
                            stay_place=stay_place,
                            profile=profile,
                            min_rest_minutes=min_rest,
                            catalog=catalog,
                            dinner_place=d1_visits[0] if d1_visits else None,
                        )
                        _persist_rebuilt_day(db, itinerary_id, temp_it["days"][0]["day_id"], rebuilt_d1["activities"])
                        for d in temp_it["days"][1:-1]:
                            d_places = [
                                catalog[a["place_id"]]
                                for a in d["activities"]
                                if a["type"] == "VISIT" and a["status"] in ("PENDING", "DONE") and a.get("place_id") in catalog
                            ]
                            rebuilt_mid = _build_dalat_exploration_day(
                                day_date=d["date"],
                                stay_place=stay_place,
                                selected_places=d_places,
                                min_rest_minutes=min_rest,
                                avoid_night_riding=avoid_night,
                                hunt_clouds=hunt_clouds and d["day_number"] == 2,
                                force_include_all=True,
                            )
                            _persist_rebuilt_day(db, itinerary_id, d["day_id"], rebuilt_mid["activities"])
                        ret_start = "07:00" if is_beginner else "08:00"
                        rebuilt_last = _build_corridor_day(
                            day_date=temp_it["days"][-1]["date"],
                            direction="DOWN",
                            start_time_str=ret_start,
                            origin_point=origin_point,
                            stay_place=stay_place,
                            profile=profile,
                            min_rest_minutes=min_rest,
                            catalog=catalog,
                        )
                        _persist_rebuilt_day(db, itinerary_id, temp_it["days"][-1]["day_id"], rebuilt_last["activities"])
                        temp_it = owned(db, itinerary_id, user_id)
                        temp_budget = _estimate_budget_exact(temp_it["days"], stay_place, origin_point, catalog, budget_tier, budget_vnd)

                # Iteratively swap expensive visits to cheaper same-category alternatives or trim optional stops
                all_dalat_pool = [
                    p for p in catalog.values()
                    if p.get("category") in ("COFFEE", "FOOD", "SIGHTSEEING")
                    and p.get("area") not in ("EN_ROUTE", "HCMC")
                    and (not is_beginner or p.get("road_difficulty") != "STEEP_PASS")
                ]
                for _ in range(10):
                    if temp_budget["total_vnd"] <= budget_vnd:
                        break
                    used_ids_opt = {
                        a["place_id"]
                        for d in temp_it["days"]
                        for a in d["activities"]
                        if a["status"] in ("PENDING", "DONE") and a.get("place_id")
                    }
                    # Find priciest visit across exploration days & Day 1 dinner
                    priciest_entry: tuple[int, dict[str, Any], list[dict[str, Any]], dict[str, Any]] | None = None
                    for d in temp_it["days"][:-1]:
                        d_places = [
                            catalog[a["place_id"]]
                            for a in d["activities"]
                            if a["type"] == "VISIT" and a["status"] in ("PENDING", "DONE") and a.get("place_id") in catalog
                        ]
                        for p in d_places:
                            avg = _place_avg_price(p)
                            if avg >= 40000 and (priciest_entry is None or avg > priciest_entry[0]):
                                priciest_entry = (avg, d, d_places, p)
                    if priciest_entry is None:
                        break
                    p_avg, p_day, p_list, p_obj = priciest_entry
                    cheaper_alts = sorted(
                        [
                            c for c in all_dalat_pool
                            if c["category"] == p_obj["category"]
                            and c["place_id"] not in used_ids_opt
                            and _place_avg_price(c) + 25000 <= p_avg
                        ],
                        key=lambda c: (_place_avg_price(c), -float(c.get("rating", 4.5))),
                    )
                    if cheaper_alts:
                        rep = cheaper_alts[0]
                        new_list = [rep if x["place_id"] == p_obj["place_id"] else x for x in p_list]
                        swapped_cheaper.append(f"{p_obj['name']} → {rep['name']}")
                    elif p_day["day_number"] == 1:
                        new_list = []
                        trimmed.append(p_obj["name"])
                    elif len(p_list) > 2:
                        new_list = [x for x in p_list if x["place_id"] != p_obj["place_id"]]
                        trimmed.append(p_obj["name"])
                    else:
                        break

                    if p_day["day_number"] == 1:
                        rebuilt_d = _build_corridor_day(
                            day_date=p_day["date"],
                            direction="UP",
                            start_time_str=temp_it["departure_time"],
                            origin_point=origin_point,
                            stay_place=stay_place,
                            profile=profile,
                            min_rest_minutes=min_rest,
                            catalog=catalog,
                            dinner_place=new_list[0] if new_list else None,
                        )
                    else:
                        rebuilt_d = _build_dalat_exploration_day(
                            day_date=p_day["date"],
                            stay_place=stay_place,
                            selected_places=new_list,
                            min_rest_minutes=min_rest,
                            avoid_night_riding=avoid_night,
                            hunt_clouds=hunt_clouds and p_day["day_number"] == 2,
                            force_include_all=True,
                        )
                    _persist_rebuilt_day(db, itinerary_id, p_day["day_id"], rebuilt_d["activities"])
                    temp_it = owned(db, itinerary_id, user_id)
                    temp_budget = _estimate_budget_exact(temp_it["days"], stay_place, origin_point, catalog, budget_tier, budget_vnd)

            summary_parts: list[str] = []
            if stay_changed_name:
                summary_parts.append(f"đổi nơi ở hợp ngân sách ({stay_changed_name})")
            if swapped_cheaper:
                summary_parts.append(f"đổi {len(swapped_cheaper)} điểm giá mềm hơn")
            if trimmed:
                summary_parts.append(f"cắt gọn {len(trimmed)} điểm lệch tuyến/tốn phí ({', '.join(trimmed[:2])})")
            change_summary = (
                "Đã tối ưu lộ trình: " + ", ".join(summary_parts) + "."
                if summary_parts
                else "Đã sắp xếp lại thứ tự các điểm theo tuyến đường ngắn nhất (Nearest-Neighbor)."
            )

        else:
            # REMOVE, SWAP, or ADD on a specific day
            target_day = None
            if payload.day_number is not None:
                target_day = next((d for d in itinerary["days"] if d["day_number"] == payload.day_number), None)
            elif payload.activity_id:
                target_day = next(
                    (d for d in itinerary["days"] if any(a["activity_id"] == payload.activity_id for a in d["activities"])),
                    None,
                )
            if not target_day:
                raise APIError(422, "INVALID_DAY", "Không tìm thấy ngày cần chỉnh sửa.")

            dnum = target_day["day_number"]
            current_visits = [
                a for a in target_day["activities"]
                if a["type"] == "VISIT" and a["status"] in ("PENDING", "DONE")
            ]

            if payload.action == "REMOVE":
                if not payload.activity_id:
                    raise APIError(422, "MISSING_ACTIVITY", "Thiếu mã hoạt động cần xóa.")
                removed_act = next((a for a in current_visits if a["activity_id"] == payload.activity_id), None)
                if not removed_act:
                    raise APIError(404, "NOT_FOUND", "Không tìm thấy điểm tham quan cần xóa.")
                new_places = [
                    catalog[a["place_id"]]
                    for a in current_visits
                    if a["activity_id"] != payload.activity_id and a.get("place_id") in catalog
                ]
                change_summary = f"Đã bỏ {removed_act['name']} khỏi Ngày {dnum} và tối ưu lại giờ di chuyển."

            elif payload.action == "SWAP":
                if not payload.activity_id or not payload.new_place_id or payload.new_place_id not in catalog:
                    raise APIError(422, "INVALID_SWAP", "Thiếu thông tin điểm thay thế hợp lệ.")
                new_place = catalog[payload.new_place_id]
                old_act = next((a for a in current_visits if a["activity_id"] == payload.activity_id), None)
                if not old_act:
                    raise APIError(404, "NOT_FOUND", "Không tìm thấy điểm cần thay thế.")
                new_places = []
                for a in current_visits:
                    if a["activity_id"] == payload.activity_id:
                        new_places.append(new_place)
                    elif a.get("place_id") in catalog:
                        new_places.append(catalog[a["place_id"]])
                change_summary = f"Đã đổi {old_act['name']} → {new_place['name']} (Ngày {dnum}) và sắp lại lộ trình gần nhất."

            else:  # ADD
                if precreated_custom_place is not None:
                    added_place = precreated_custom_place
                elif payload.new_place_id and payload.new_place_id in catalog:
                    added_place = catalog[payload.new_place_id]
                else:
                    raise APIError(422, "INVALID_ADD", "Vui lòng chọn địa điểm hợp lệ để thêm.")

                existing_ids = {a.get("place_id") for a in current_visits}
                new_places = [catalog[a["place_id"]] for a in current_visits if a.get("place_id") in catalog]
                if added_place["place_id"] not in existing_ids:
                    new_places.append(added_place)
                change_summary = f"Đã thêm {added_place['name']} vào Ngày {dnum} và tối ưu lại thứ tự đường đi."

            # Rebuild either Day 1 corridor (updating evening dinner) or Da Lat exploration day
            if dnum == 1:
                rebuilt_day = _build_corridor_day(
                    day_date=target_day["date"],
                    direction="UP",
                    start_time_str=itinerary["departure_time"],
                    origin_point=origin_point,
                    stay_place=stay_place,
                    profile=profile,
                    min_rest_minutes=min_rest,
                    catalog=catalog,
                    dinner_place=new_places[0] if new_places else None,
                )
            elif dnum == total_days:
                return_start = "07:00" if profile.get("experience_level") == "BEGINNER" else "08:00"
                rebuilt_day = _build_corridor_day(
                    day_date=target_day["date"],
                    direction="DOWN",
                    start_time_str=return_start,
                    origin_point=origin_point,
                    stay_place=stay_place,
                    profile=profile,
                    min_rest_minutes=min_rest,
                    catalog=catalog,
                )
            else:
                rebuilt_day = _build_dalat_exploration_day(
                    day_date=target_day["date"],
                    stay_place=stay_place,
                    selected_places=new_places,
                    min_rest_minutes=min_rest,
                    avoid_night_riding=avoid_night,
                    hunt_clouds=hunt_clouds and dnum == 2,
                    force_include_all=True,
                )
            _persist_rebuilt_day(db, itinerary_id, target_day["day_id"], rebuilt_day["activities"])

        updated = owned(db, itinerary_id, user_id)

    # Recalculate exact VND budget and constraint warnings cleanly
    new_budget = _estimate_budget_exact(
        updated["days"], stay_place, origin_point, catalog, budget_tier, budget_vnd
    )
    new_warnings = analyze_itinerary_warnings(
        updated["days"],
        origin_point=origin_point,
        stay_place=stay_place,
        catalog=catalog,
        profile=profile,
        budget_info=new_budget,
        trip_pace=trip_pace,
    )
    ustore.save_itinerary_metadata(
        itinerary_id,
        {
            "stay_place_id": stay_place["place_id"],
            "stay_place_name": stay_place["name"],
            "estimated_budget": new_budget,
            "warnings": new_warnings,
        },
    )
    return {
        "change_summary": change_summary,
        **_enrich_itinerary_response(user_id, updated),
    }


@router.post("/{itinerary_id}/confirm")
def confirm_plan_v2(itinerary_id: str, user_id: Annotated[str, Depends(current_user)]):
    with store.connect() as db, db:
        db.execute("BEGIN IMMEDIATE")
        itinerary = owned(db, itinerary_id, user_id)
        if itinerary["status"] == "DRAFT":
            store.confirm(db, itinerary)
        itinerary = owned(db, itinerary_id, user_id)
    return _enrich_itinerary_response(user_id, itinerary)


@router.get("/current/enriched")
def get_current_enriched(user_id: Annotated[str, Depends(current_user)]):
    with store.connect() as db:
        cid = store.current_id(db, user_id)
        itinerary = store.load_itinerary(db, cid, user_id) if cid else None
    if itinerary is None:
        return {"itinerary": None, "weather": ext.fetch_corridor_weather()}
    return _enrich_itinerary_response(user_id, itinerary)


@router.get("/{itinerary_id}/checklist")
def get_checklist(itinerary_id: str, user_id: Annotated[str, Depends(current_user)]):
    with store.connect() as db:
        owned(db, itinerary_id, user_id)
    return {"items": ustore.list_checklist_items(itinerary_id)}


@router.patch("/{itinerary_id}/checklist/{item_id}")
def patch_checklist_item(
    itinerary_id: str,
    item_id: str,
    payload: ChecklistToggleInput,
    user_id: Annotated[str, Depends(current_user)],
):
    with store.connect() as db:
        owned(db, itinerary_id, user_id)
    updated = ustore.toggle_checklist_item(itinerary_id, item_id, payload.is_checked)
    if updated is None:
        raise APIError(404, "NOT_FOUND", "Không tìm thấy mục chuẩn bị.")
    return {"item": updated}


@router.post("/{itinerary_id}/add-place")
def add_place_to_itinerary(
    itinerary_id: str,
    payload: AddPlaceToTripInput,
    user_id: Annotated[str, Depends(current_user)],
):
    """Insert a chosen place (from Explore or Social Import) into a specific day cleanly."""
    catalog = ustore.rich_catalog_by_id(user_id)
    place = catalog.get(payload.place_id)
    if not place:
        raise APIError(404, "NOT_FOUND", "Không tìm thấy địa điểm để thêm.")

    if place["category"] == "STAY":
        return edit_plan_activity(
            itinerary_id,
            EditActivityInput(action="CHANGE_STAY", new_place_id=place["place_id"]),
            user_id=user_id,
        )
    return edit_plan_activity(
        itinerary_id,
        EditActivityInput(action="ADD", day_number=payload.day_number, new_place_id=place["place_id"]),
        user_id=user_id,
    )
