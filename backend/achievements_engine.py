"""Travel Passport Stamps & 12 Tiered Achievements Engine (Multi-Destination v3).

Rules:
- Passport stamps work automatically for EVERY destination (curated cities + live OSM cities worldwide).
- All 12 Bronze / Silver / Gold achievements ONLY count progress from VERIFIED completed trips
  and their GPS_VERIFIED check-ins (SELF_LOGGED & PARTIALLY_VERIFIED trips never unlock awards).
- Post-trip AI memory loop updates traveler_profiles.ai_memory_summary from real visited experience.
"""

from __future__ import annotations

from datetime import timezone, timedelta
import hashlib
import re
from typing import Any
import unicodedata

import completion_verifier as verifier
import itinerary_store as store
import travel_store as tstore

VN_TZ = timezone(timedelta(hours=7))

TIER_RANK = {"LOCKED": 0, "BRONZE": 1, "SILVER": 2, "GOLD": 3}
VERIFICATION_RANK = {"SELF_LOGGED": 0, "PARTIALLY_VERIFIED": 1, "VERIFIED": 2}

# Curated multi-destination stamp styles (fallback automatically generates for ANY other destination)
DESTINATION_STAMP_STYLES: dict[str, dict[str, str]] = {
    "dalat": {"code": "DLI", "motif": "PINE", "shape": "CIRCLE", "accent": "#1F5E4B", "region": "Lâm Đồng", "country": "Việt Nam"},
    "danang": {"code": "DAD", "motif": "BRIDGE_SEA", "shape": "OVAL", "accent": "#0E6BA8", "region": "Miền Trung", "country": "Việt Nam"},
    "hoian": {"code": "HOI", "motif": "LANTERN", "shape": "HEXAGON", "accent": "#C86D2D", "region": "Quảng Nam", "country": "Việt Nam"},
    "phuquoc": {"code": "PQC", "motif": "ISLAND", "shape": "CIRCLE", "accent": "#0D7C86", "region": "Kiên Giang", "country": "Việt Nam"},
    "hanoi": {"code": "HAN", "motif": "HERITAGE", "shape": "HEXAGON", "accent": "#9E3B33", "region": "Miền Bắc", "country": "Việt Nam"},
    "hcmc": {"code": "SGN", "motif": "CITY", "shape": "OVAL", "accent": "#2E4F8F", "region": "Miền Nam", "country": "Việt Nam"},
    "nhatrang": {"code": "CXR", "motif": "BAY", "shape": "CIRCLE", "accent": "#0A7E8C", "region": "Khánh Hòa", "country": "Việt Nam"},
    "sapa": {"code": "SPA", "motif": "MOUNTAIN", "shape": "HEXAGON", "accent": "#2D5F5D", "region": "Lào Cai", "country": "Việt Nam"},
}

FALLBACK_SHAPES = ("CIRCLE", "OVAL", "HEXAGON")
FALLBACK_ACCENTS = ("#1F5E4B", "#0E6BA8", "#9E3B33", "#6B4E71", "#B86B2B", "#2D5F5D")

ACHIEVEMENT_CATALOG: list[dict[str, Any]] = [
    {
        "achievement_id": "first_footprints",
        "group": "EXPLORE",
        "group_label_vi": "Khám phá",
        "title_vi": "Dấu chân Khởi đầu",
        "description_vi": "Hoàn thành các chuyến đi thực tế và lưu vào Nhật ký.",
        "unit_vi": "chuyến",
        "icon": "footprints",
        "targets": {"BRONZE": 1, "SILVER": 3, "GOLD": 10},
    },
    {
        "achievement_id": "destination_collector",
        "group": "EXPLORE",
        "group_label_vi": "Khám phá",
        "title_vi": "Người Sưu tầm Điểm đến",
        "description_vi": "Thu thập con dấu xác thực tại nhiều điểm đến khác nhau.",
        "unit_vi": "điểm đến",
        "icon": "globe",
        "targets": {"BRONZE": 1, "SILVER": 3, "GOLD": 6},
    },
    {
        "achievement_id": "long_haul_explorer",
        "group": "EXPLORE",
        "group_label_vi": "Khám phá",
        "title_vi": "Bền bỉ Đường dài",
        "description_vi": "Tích lũy tổng quãng đường di chuyển qua các chuyến đi thực tế.",
        "unit_vi": "km",
        "icon": "route",
        "targets": {"BRONZE": 30, "SILVER": 150, "GOLD": 500},
    },
    {
        "achievement_id": "sunrise_chaser",
        "group": "EXPERIENCE",
        "group_label_vi": "Trải nghiệm",
        "title_vi": "Người Đón Bình minh",
        "description_vi": "Check-in đón bình minh hoặc săn mây trước 06:30 sáng.",
        "unit_vi": "lần",
        "icon": "sunrise",
        "targets": {"BRONZE": 1, "SILVER": 3, "GOLD": 5},
    },
    {
        "achievement_id": "local_foodie",
        "group": "EXPERIENCE",
        "group_label_vi": "Trải nghiệm",
        "title_vi": "Sành ăn Địa phương",
        "description_vi": "Khám phá nhiều quán ăn và đặc sản địa phương khác nhau.",
        "unit_vi": "quán",
        "icon": "utensils",
        "targets": {"BRONZE": 5, "SILVER": 15, "GOLD": 35},
    },
    {
        "achievement_id": "coffee_connoisseur",
        "group": "EXPERIENCE",
        "group_label_vi": "Trải nghiệm",
        "title_vi": "Thưởng thức Cà phê",
        "description_vi": "Thưởng thức nhiều quán cà phê và tiệm trà khác nhau.",
        "unit_vi": "quán",
        "icon": "coffee",
        "targets": {"BRONZE": 3, "SILVER": 10, "GOLD": 25},
    },
    {
        "achievement_id": "culture_heritage",
        "group": "EXPERIENCE",
        "group_label_vi": "Trải nghiệm",
        "title_vi": "Dấu ấn Văn hóa & Di sản",
        "description_vi": "Ghé thăm các bảo tàng, di tích, chùa và công trình kiến trúc.",
        "unit_vi": "điểm",
        "icon": "landmark",
        "targets": {"BRONZE": 3, "SILVER": 10, "GOLD": 20},
    },
    {
        "achievement_id": "nature_touch",
        "group": "EXPERIENCE",
        "group_label_vi": "Trải nghiệm",
        "title_vi": "Chạm vào Thiên nhiên",
        "description_vi": "Ghé thăm thác, hồ, đồi, biển đảo và không gian thiên nhiên.",
        "unit_vi": "điểm",
        "icon": "trees",
        "targets": {"BRONZE": 3, "SILVER": 10, "GOLD": 25},
    },
    {
        "achievement_id": "precision_planner",
        "group": "SMART",
        "group_label_vi": "Thông minh",
        "title_vi": "Lập kế hoạch Chuẩn xác",
        "description_vi": "Hoàn thành gần như trọn vẹn lịch trình đã lên kế hoạch.",
        "unit_vi": "chuyến",
        "icon": "target",
        "targets": {"BRONZE": 1, "SILVER": 3, "GOLD": 5},
    },
    {
        "achievement_id": "budget_master",
        "group": "SMART",
        "group_label_vi": "Thông minh",
        "title_vi": "Chuyên gia Ngân sách",
        "description_vi": "Hoàn thành chuyến đi gọn gàng trong mức ngân sách dự kiến.",
        "unit_vi": "chuyến",
        "icon": "wallet",
        "targets": {"BRONZE": 1, "SILVER": 3, "GOLD": 5},
    },
    {
        "achievement_id": "weather_adapter",
        "group": "SMART",
        "group_label_vi": "Thông minh",
        "title_vi": "Thích ứng Bất chấp Thời tiết",
        "description_vi": "Linh hoạt đổi kế hoạch khi gặp thời tiết xấu và tiếp tục hành trình.",
        "unit_vi": "lần",
        "icon": "cloud_sun",
        "targets": {"BRONZE": 1, "SILVER": 3, "GOLD": 5},
    },
    {
        "achievement_id": "solo_spirit",
        "group": "SMART",
        "group_label_vi": "Thông minh",
        "title_vi": "Độc hành Bản lĩnh",
        "description_vi": "Hoàn thành trọn vẹn các chuyến du lịch một mình.",
        "unit_vi": "chuyến",
        "icon": "compass",
        "targets": {"BRONZE": 1, "SILVER": 3, "GOLD": 5},
    },
]

CULTURE_KEYWORDS = (
    "bao tang", "chua ", "nha tho", "di tich", "dinh ", "dinh doc lap", "pho co",
    "thap ", "van mieu", "kien truc", "nha hat", "lang ", "tu vien", "thien vien",
    "museum", "temple", "pagoda", "church", "cathedral", "palace", "heritage", "historic",
)

NATURE_KEYWORDS = (
    "thac ", "ho ", "doi ", "nui ", "bien ", "bai ", "dao ", "vuon ", "rung ",
    "suoi ", "thung lung", "deo ", "dinh ", "ban dao", "san may", "cong vien",
    "lake", "waterfall", "hill", "mountain", "beach", "island", "forest", "garden", "park", "valley",
)


def _norm(text: str) -> str:
    raw = (text or "").strip().lower().replace("đ", "d")
    decomposed = unicodedata.normalize("NFD", raw)
    stripped = "".join(ch for ch in decomposed if unicodedata.category(ch) != "Mn")
    return re.sub(r"\s+", " ", stripped).strip()


def _derive_code(destination_id: str, destination_name: str) -> str:
    clean_words = [w for w in re.split(r"[^a-zA-Z0-9]+", _norm(destination_name)) if w and w not in ("tp", "thanh", "pho", "tinh", "city")]
    if len(clean_words) >= 3:
        code = "".join(w[0] for w in clean_words[:3])
    elif len(clean_words) == 2:
        code = clean_words[0][:1] + clean_words[1][:2]
    elif len(clean_words) == 1:
        code = clean_words[0][:3]
    else:
        code = re.sub(r"[^a-zA-Z0-9]", "", destination_id)[:3]
    return (code.upper() + "XXX")[:3]


def generate_destination_stamp_meta(
    destination_id: str,
    destination_name: str,
    region: str = "",
    country: str = "Việt Nam",
) -> dict[str, str]:
    key = (destination_id or "").strip().lower()
    if key in DESTINATION_STAMP_STYLES:
        preset = dict(DESTINATION_STAMP_STYLES[key])
        if region:
            preset["region"] = region
        if country:
            preset["country"] = country
        return preset
    dest = tstore.get_destination(key)
    h = int(hashlib.md5(f"{key}:{destination_name}".encode("utf-8")).hexdigest()[:8], 16)
    return {
        "code": _derive_code(key, destination_name),
        "motif": "COMPASS",
        "shape": FALLBACK_SHAPES[h % len(FALLBACK_SHAPES)],
        "accent": FALLBACK_ACCENTS[h % len(FALLBACK_ACCENTS)],
        "region": region or (dest.get("region") if dest else "") or "",
        "country": country or (dest.get("country") if dest else "") or "Việt Nam",
    }


def _evaluate_tier(progress: float, targets: dict[str, int]) -> tuple[str, float]:
    if progress >= targets["GOLD"]:
        return "GOLD", float(targets["GOLD"])
    if progress >= targets["SILVER"]:
        return "SILVER", float(targets["GOLD"])
    if progress >= targets["BRONZE"]:
        return "BRONZE", float(targets["SILVER"])
    return "LOCKED", float(targets["BRONZE"])


def _enrich_stamp(stamp: dict[str, Any]) -> dict[str, Any]:
    meta = generate_destination_stamp_meta(
        stamp["destination_id"],
        stamp["destination_name"],
        region=stamp.get("region") or "",
        country=stamp.get("country") or "Việt Nam",
    )
    return {
        **stamp,
        "motif": meta["motif"],
        "shape": meta["shape"],
        "accent": meta["accent"],
    }


def _enrich_achievement(defn: dict[str, Any], saved: dict[str, Any] | None) -> dict[str, Any]:
    tier = (saved or {}).get("tier") or "LOCKED"
    progress = float((saved or {}).get("progress_value") or 0.0)
    next_target = float((saved or {}).get("next_target_value") or defn["targets"]["BRONZE"])
    pct = 100 if tier == "GOLD" else max(0, min(100, int(round((progress / max(1.0, next_target)) * 100))))
    return {
        "achievement_id": defn["achievement_id"],
        "group": defn["group"],
        "group_label_vi": defn["group_label_vi"],
        "title_vi": defn["title_vi"],
        "description_vi": defn["description_vi"],
        "unit_vi": defn["unit_vi"],
        "icon": defn["icon"],
        "targets": defn["targets"],
        "tier": tier,
        "progress_value": round(progress, 1),
        "next_target_value": round(next_target, 1),
        "progress_percent": pct,
        "unlocked_at": (saved or {}).get("unlocked_at"),
    }


def recompute_user_passport_and_achievements(user_id: str) -> dict[str, Any]:
    """Recompute all passport stamps and 12 tiered achievements from persisted trip completions."""
    completions = tstore.list_user_completions(user_id)
    prev_achievements = tstore.list_user_achievements(user_id)
    now = store.utc_now()

    # 1. Rebuild multi-destination passport stamps across ALL completed trips
    grouped_stamps: dict[str, dict[str, Any]] = {}
    for c in completions:
        did = str(c["destination_id"]).strip().lower()
        dname = str(c["destination_name"]).strip()
        meta = generate_destination_stamp_meta(did, dname)
        tier = str(c["verification_tier"])
        comp_at = str(c["completed_at"])
        existing = grouped_stamps.get(did)
        if existing is None:
            grouped_stamps[did] = {
                "destination_id": did,
                "destination_name": dname,
                "destination_code": meta["code"],
                "region": meta["region"],
                "country": meta["country"],
                "best_verification_tier": tier,
                "completed_trips_count": 1,
                "verified_trips_count": 1 if tier == "VERIFIED" else 0,
                "first_completed_at": comp_at,
                "last_completed_at": comp_at,
                "latest_trip_id": c["trip_id"],
            }
        else:
            existing["completed_trips_count"] += 1
            if tier == "VERIFIED":
                existing["verified_trips_count"] += 1
            if VERIFICATION_RANK.get(tier, 0) > VERIFICATION_RANK.get(existing["best_verification_tier"], 0):
                existing["best_verification_tier"] = tier
            if comp_at < existing["first_completed_at"]:
                existing["first_completed_at"] = comp_at
            if comp_at > existing["last_completed_at"]:
                existing["last_completed_at"] = comp_at
                existing["latest_trip_id"] = c["trip_id"]

    saved_stamps = tstore.replace_user_passport_stamps(user_id, list(grouped_stamps.values()))

    # 2. Compute 12 achievements strictly from VERIFIED trips & their GPS_VERIFIED check-ins
    verified_completions = [c for c in completions if c.get("verification_tier") == "VERIFIED"]
    verified_checkins = tstore.list_user_verified_checkins(user_id)
    verified_replan_count = tstore.count_verified_replan_adaptations(user_id)

    verified_trips_count = len(verified_completions)
    verified_destinations = {str(c["destination_id"]).lower() for c in verified_completions}
    verified_total_km = round(sum(float(c.get("verified_distance_km") or 0.0) for c in verified_completions), 1)

    precision_trips = sum(
        1 for c in verified_completions
        if int(c.get("total_meaningful_stops") or 0) > 0
        and (int(c.get("visited_stops_count") or 0) / max(1, int(c["total_meaningful_stops"]))) >= 0.80
    )

    budget_trips = 0
    for c in verified_completions:
        spent = int(c.get("actual_spent_vnd") or 0)
        ref_budget = int(c.get("budget_vnd") or c.get("estimated_total_vnd") or 0)
        if spent > 0 and ref_budget > 0 and spent <= int(round(ref_budget * 1.05)):
            budget_trips += 1

    solo_verified_trips = sum(
        1 for c in verified_completions if str(c.get("travel_group") or "").upper() == "SOLO"
    )

    sunrise_count = 0
    food_keys: set[str] = set()
    cafe_keys: set[str] = set()
    culture_keys: set[str] = set()
    nature_keys: set[str] = set()

    for chk in verified_checkins:
        uniq_key = str(chk.get("place_id") or f"{chk.get('destination_id')}:{_norm(chk.get('item_title') or chk['item_id'])}")
        itype = str(chk.get("item_type") or "").upper()
        title_norm = f" {_norm(str(chk.get('item_title') or ''))} "
        env = str(chk.get("environment") or "").upper()

        # Sunrise: checked in before 06:30 VN time (or scheduled <= 06:30)
        dt_vn = verifier.parse_iso_timestamp(chk.get("checked_in_at")).astimezone(VN_TZ)
        st_time = str(chk.get("start_time") or "")
        if (dt_vn.hour < 6 or (dt_vn.hour == 6 and dt_vn.minute <= 30)) or (st_time and st_time <= "06:30"):
            sunrise_count += 1

        if itype == "FOOD":
            food_keys.add(uniq_key)
        elif itype == "CAFE":
            cafe_keys.add(uniq_key)

        if any(kw in title_norm for kw in CULTURE_KEYWORDS):
            culture_keys.add(uniq_key)
        if env == "OUTDOOR" or any(kw in title_norm for kw in NATURE_KEYWORDS):
            nature_keys.add(uniq_key)

    progress_map: dict[str, float] = {
        "first_footprints": float(verified_trips_count),
        "destination_collector": float(len(verified_destinations)),
        "long_haul_explorer": float(verified_total_km),
        "sunrise_chaser": float(sunrise_count),
        "local_foodie": float(len(food_keys)),
        "coffee_connoisseur": float(len(cafe_keys)),
        "culture_heritage": float(len(culture_keys)),
        "nature_touch": float(len(nature_keys)),
        "precision_planner": float(precision_trips),
        "budget_master": float(budget_trips),
        "weather_adapter": float(verified_replan_count),
        "solo_spirit": float(solo_verified_trips),
    }

    rows_to_save: list[dict[str, Any]] = []
    newly_unlocked: list[dict[str, Any]] = []
    tier_upgraded: list[dict[str, Any]] = []
    enriched_achievements: list[dict[str, Any]] = []

    for defn in ACHIEVEMENT_CATALOG:
        aid = defn["achievement_id"]
        val = progress_map.get(aid, 0.0)
        new_tier, next_target = _evaluate_tier(val, defn["targets"])
        prev = prev_achievements.get(aid)
        prev_tier = (prev or {}).get("tier") or "LOCKED"
        unlocked_at = (prev or {}).get("unlocked_at")
        if new_tier != "LOCKED" and not unlocked_at:
            unlocked_at = now

        rec = {
            "achievement_id": aid,
            "tier": new_tier,
            "progress_value": val,
            "next_target_value": next_target,
            "unlocked_at": unlocked_at,
        }
        rows_to_save.append(rec)
        enriched = _enrich_achievement(defn, rec)
        enriched_achievements.append(enriched)

        if TIER_RANK[new_tier] > TIER_RANK[prev_tier]:
            if prev_tier == "LOCKED":
                newly_unlocked.append(enriched)
            else:
                tier_upgraded.append({**enriched, "previous_tier": prev_tier})

    tstore.upsert_user_achievements(user_id, rows_to_save)

    return {
        "stamps": [_enrich_stamp(s) for s in saved_stamps],
        "achievements": enriched_achievements,
        "newly_unlocked": newly_unlocked,
        "tier_upgraded": tier_upgraded,
    }


def get_passport_summary(user_id: str) -> dict[str, Any]:
    """Build complete Travel Passport payload for /api/v3/passport."""
    completions = tstore.list_user_completions(user_id)
    saved_stamps = tstore.list_user_passport_stamps(user_id)
    saved_ach = tstore.list_user_achievements(user_id)

    # Keep stamps & achievements freshly synced if completions exist without saved records
    if completions and (not saved_stamps or not saved_ach):
        recomputed = recompute_user_passport_and_achievements(user_id)
        stamps = recomputed["stamps"]
        achievements = recomputed["achievements"]
    else:
        stamps = [_enrich_stamp(s) for s in saved_stamps]
        achievements = [_enrich_achievement(defn, saved_ach.get(defn["achievement_id"])) for defn in ACHIEVEMENT_CATALOG]

    verified_trips = [c for c in completions if c.get("verification_tier") == "VERIFIED"]
    unlocked_count = sum(1 for a in achievements if a["tier"] != "LOCKED")
    gold_count = sum(1 for a in achievements if a["tier"] == "GOLD")
    total_verified_km = round(sum(float(c.get("verified_distance_km") or 0.0) for c in verified_trips), 1)
    total_visited_stops = sum(int(c.get("visited_stops_count") or 0) for c in completions)

    return {
        "stats": {
            "completed_trips_count": len(completions),
            "verified_trips_count": len(verified_trips),
            "destinations_count": len(stamps),
            "verified_destinations_count": sum(1 for s in stamps if int(s.get("verified_trips_count") or 0) > 0),
            "verified_distance_km": total_verified_km,
            "total_visited_stops": total_visited_stops,
            "unlocked_achievements_count": unlocked_count,
            "gold_achievements_count": gold_count,
            "total_achievements_count": len(ACHIEVEMENT_CATALOG),
        },
        "stamps": stamps,
        "achievements": achievements,
        "completed_trips": completions,
    }


def update_ai_memory_from_completion(
    user_id: str,
    trip: dict[str, Any],
    completion: dict[str, Any],
) -> dict[str, Any]:
    """Close the AI feedback loop by distilling real trip behavior into traveler_profiles.ai_memory_summary."""
    visited_types: dict[str, int] = {}
    highlight_title = ""
    highlight_id = completion.get("highlight_item_id")
    for day in trip.get("days") or []:
        for it in day.get("items") or []:
            if it.get("item_id") == highlight_id:
                highlight_title = str(it.get("title") or "")
            if str(it.get("status") or "").upper() == "VISITED":
                itype = str(it.get("item_type") or "")
                if itype in verifier.MEANINGFUL_ITEM_TYPES:
                    visited_types[itype] = visited_types.get(itype, 0) + 1

    type_labels = {"SIGHTSEEING": "tham quan", "FOOD": "ẩm thực", "CAFE": "cà phê", "ACTIVITY": "trải nghiệm"}
    top_types = sorted(visited_types.items(), key=lambda x: x[1], reverse=True)[:2]
    top_str = ", ".join(type_labels.get(k, k.lower()) for k, _ in top_types)

    parts = [f"Đã hoàn thành chuyến {trip.get('destination_name')} ({completion.get('verification_tier')})"]
    if completion.get("persona_title_vi"):
        parts.append(f"phong cách {completion['persona_title_vi']}")
    if top_str:
        parts.append(f"ưa thích {top_str}")
    if highlight_title:
        parts.append(f"ấn tượng nhất: {highlight_title}")
    spent = int(completion.get("actual_spent_vnd") or 0)
    est = int(completion.get("estimated_total_vnd") or 0)
    if spent > 0 and est > 0:
        ratio = int(round((spent / est) * 100))
        parts.append(f"thực chi ~{ratio}% dự toán")
    if completion.get("overall_rating"):
        parts.append(f"đánh giá {completion['overall_rating']}/5★")

    return tstore.update_traveler_ai_memory(user_id, "; ".join(parts))
