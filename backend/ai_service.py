"""Centralized Gemini AI Co-Pilot service (google-genai Interactions API)
with transparent Smart Heuristic Fallback so the app never crashes during demos.
"""

from __future__ import annotations

import json
import os
import re
import time
from pathlib import Path
from typing import Any

from dotenv import load_dotenv

import upgrade_store as ustore

# Load backend/.env or workspace .env if present
_ROOT = Path(__file__).resolve().parent
load_dotenv(_ROOT / ".env", override=False)
load_dotenv(_ROOT.parent / ".env", override=False)

DEFAULT_MODEL = "gemini-3.5-flash-lite"
FALLBACK_MODELS = ["gemini-3.5-flash-lite", "gemini-4-hydrogen", "gemini-3.1-flash-lite"]
# In-memory cooldown for rate-limited (429) models so we skip them in 0ms
_MODEL_COOLDOWN_UNTIL: dict[str, float] = {}


def _active_model() -> str:
    return (os.environ.get("GEMINI_MODEL") or DEFAULT_MODEL).strip() or DEFAULT_MODEL


def _candidate_models() -> list[str]:
    primary = _active_model()
    ordered = [primary] + [m for m in FALLBACK_MODELS if m != primary]
    now = time.monotonic()
    return [m for m in ordered if _MODEL_COOLDOWN_UNTIL.get(m, 0.0) <= now]


def _thinking_level_for(model_name: str) -> str:
    lower = model_name.lower()
    if "flash-lite" in lower or "3.6-flash" in lower:
        return "minimal"
    return "low"


def _api_key() -> str | None:
    key = (os.environ.get("GEMINI_API_KEY") or os.environ.get("GOOGLE_API_KEY") or "").strip()
    return key or None


def _call_gemini_json(
    *,
    system_instruction: str,
    prompt: str,
    schema: dict[str, Any],
    timeout: float = 16.0,
) -> tuple[dict[str, Any] | None, str]:
    """Call Gemini Interactions API with structured JSON output, fail-fast retries,
    low/minimal thinking latency, automatic model cascade, and strict wall-clock budget.
    Returns (parsed_json_or_none, mode_label).
    """
    api_key = _api_key()
    if not api_key:
        return None, "SMART_FALLBACK"

    models = _candidate_models()
    if not models:
        return None, "SMART_FALLBACK"

    try:
        from google import genai
        from google.genai import types
    except Exception:
        return None, "SMART_FALLBACK"

    deadline = time.monotonic() + max(8.0, min(timeout + 6.0, 24.0))

    for model_name in models:
        remaining = deadline - time.monotonic()
        if remaining < 3.0:
            break
        per_call_ms = int(min(timeout, remaining) * 1000)
        try:
            client = genai.Client(
                api_key=api_key,
                http_options=types.HttpOptions(
                    timeout=per_call_ms,
                    retry_options=types.HttpRetryOptions(attempts=1),
                ),
            )
            interaction = client.interactions.create(
                model=model_name,
                system_instruction=system_instruction,
                input=prompt,
                store=False,
                generation_config={
                    "thinking_level": _thinking_level_for(model_name),
                    "temperature": 0.4,
                },
                response_format={
                    "type": "text",
                    "mime_type": "application/json",
                    "schema": schema,
                },
            )
            text = (interaction.output_text or "").strip()
            if not text:
                continue
            return json.loads(text), "GEMINI"
        except Exception as exc:
            status = getattr(exc, "status_code", None)
            msg = str(exc).lower()
            if status == 429 or "429" in msg or "rate limit" in msg or "too_many_requests" in msg:
                # Cool down rate-limited model for 5 minutes so next requests stay instant
                _MODEL_COOLDOWN_UNTIL[model_name] = time.monotonic() + 300.0
            elif status == 404 or "404" in msg:
                _MODEL_COOLDOWN_UNTIL[model_name] = time.monotonic() + 3600.0
            continue

    return None, "SMART_FALLBACK"


# ==================== VIETNAMESE PROFILE EXTRACTION HEURISTICS ====================

def extract_profile_from_text_heuristic(text: str) -> dict[str, Any]:
    """Extract rider profile attributes from natural Vietnamese chat text."""
    t = text.lower()
    updates: dict[str, Any] = {}

    # Vehicle type
    if any(k in t for k in ("tay ga", "vision", "lead", "air blade", "ab ", "sh ", "vario", "grande", "janus", "vespa", "nvx", "scooter")):
        updates["vehicle_type"] = "SCOOTER"
    elif any(k in t for k in ("côn tay", "con tay", "winner", "exciter", "pkl", "phân khối lớn", "cb150", "mt15", "r15", "adv")):
        updates["vehicle_type"] = "MANUAL_CLUTCH"
    elif any(k in t for k in ("xe số", "xe so", "wave", "sirius", "future", "jupiter", "dream", "cub", "blade")):
        updates["vehicle_type"] = "UNDERBONE"

    # Experience & mountain pass comfort
    if any(k in t for k in ("lần đầu", "lan dau", "mới đi", "moi di", "chưa đi xa", "tay lái yếu", "tay lai yeu", "tay lái mới", "sợ đèo", "ngại đèo", "mới lái", "chưa quen đèo")):
        updates["experience_level"] = "BEGINNER"
        updates["mountain_pass_comfort"] = "LOW"
        updates["max_continuous_ride_minutes"] = 75
    elif any(k in t for k in ("tay lái cứng", "tay lai cung", "đi nhiều lần", "quen đèo", "dân phượt", "chạy khỏe", "kinh nghiệm nhiều")):
        updates["experience_level"] = "EXPERIENCED"
        updates["mountain_pass_comfort"] = "HIGH"
        updates["max_continuous_ride_minutes"] = 120
    elif any(k in t for k in ("vài lần", "vai lan", "trung bình", "ổn", "cũng quen", "đã từng đi")):
        updates["experience_level"] = "INTERMEDIATE"
        updates["mountain_pass_comfort"] = "MEDIUM"
        updates["max_continuous_ride_minutes"] = 90

    # Explicit max continuous ride minutes
    m_min = re.search(r"(\d{2,3})\s*(phút|phut|p\b)", t)
    m_hr = re.search(r"(\d(?:[.,]5)?)\s*(tiếng|tieng|giờ|gio|h\b)", t)
    if m_min:
        val = int(m_min.group(1))
        if 30 <= val <= 210:
            updates["max_continuous_ride_minutes"] = val
    elif m_hr and any(w in t for w in ("chạy", "nghỉ", "mệt", "liên tục", "mỗi")):
        hrs = float(m_hr.group(1).replace(",", "."))
        if 0.5 <= hrs <= 3.5:
            updates["max_continuous_ride_minutes"] = int(round(hrs * 60))

    # Night riding safety
    if any(k in t for k in ("tránh đêm", "không đi tối", "ngại tối", "sợ đèo tối", "trước khi tối", "không chạy tối", "tránh đèo tối")):
        updates["avoid_night_riding"] = True

    # Budget tier
    if any(k in t for k in ("tiết kiệm", "sinh viên", "giá rẻ", "bình dân", "dưới 2 triệu", "2 triệu", "1.5 triệu", "1,5 triệu")):
        updates["budget_tier"] = "BUDGET"
    elif any(k in t for k in ("thoải mái", "nghỉ dưỡng", "resort", "cao cấp", "5 triệu", "6 triệu", "4 sao", "không lo giá")):
        updates["budget_tier"] = "COMFORT"
    elif any(k in t for k in ("vừa phải", "tầm trung", "3 triệu", "2.5 triệu", "3.5 triệu", "4 triệu")):
        updates["budget_tier"] = "MODERATE"

    # Stay style
    if "hostel" in t or "dorm" in t:
        updates["preferred_stay_style"] = "HOSTEL"
    elif "resort" in t or "villa" in t:
        updates["preferred_stay_style"] = "RESORT"
    elif "khách sạn" in t or "khach san" in t or "hotel" in t:
        updates["preferred_stay_style"] = "HOTEL"
    elif "homestay" in t:
        updates["preferred_stay_style"] = "HOMESTAY"

    # Travel styles
    styles = []
    style_keywords = {
        "coffee": ("cafe", "cà phê", "ca phe", "quán nước"),
        "sunrise": ("săn mây", "san may", "bình minh", "cầu đất"),
        "nature": ("thiên nhiên", "rừng thông", "hồ", "thác", "đồi", "cảnh đẹp"),
        "food": ("ăn", "ẩm thực", "lẩu", "bánh căn", "chợ đêm", "đặc sản", "nướng"),
        "culture": ("văn hóa", "lịch sử", "nhà thờ", "bảo tàng", "ga đà lạt", "kiến trúc", "chùa"),
        "chill": ("chill", "chữa lành", "thư giãn", "yên tĩnh", "nghỉ ngơi", "đọc sách"),
        "photo": ("chụp ảnh", "sống ảo", "check-in", "checkin", "view đẹp"),
        "nightlife": ("chợ đêm", "acoustic", "buổi tối", "đêm"),
    }
    for key, kws in style_keywords.items():
        if any(kw in t for kw in kws):
            styles.append(key)
    if styles:
        updates["travel_styles"] = styles

    return updates


# ==================== 1. AI CO-PILOT CHAT ====================

COPILOT_SCHEMA: dict[str, Any] = {
    "type": "object",
    "properties": {
        "reply_text": {"type": "string"},
        "quick_replies": {
            "type": "array",
            "items": {"type": "string"},
            "minItems": 2,
            "maxItems": 4,
        },
        "suggested_place_ids": {
            "type": "array",
            "items": {"type": "string"},
            "maxItems": 4,
        },
        "suggested_action": {
            "type": ["string", "null"],
            "enum": ["GENERATE_PLAN", "OPEN_EXPLORE_STAY", "OPEN_LIVE_ADAPT", "COMPLETE_ONBOARDING", None],
        },
        "profile_updates": {
            "type": ["object", "null"],
            "properties": {
                "vehicle_type": {"type": ["string", "null"], "enum": ["SCOOTER", "UNDERBONE", "MANUAL_CLUTCH", None]},
                "experience_level": {"type": ["string", "null"], "enum": ["BEGINNER", "INTERMEDIATE", "EXPERIENCED", None]},
                "mountain_pass_comfort": {"type": ["string", "null"], "enum": ["LOW", "MEDIUM", "HIGH", None]},
                "max_continuous_ride_minutes": {"type": ["integer", "null"]},
                "avoid_night_riding": {"type": ["boolean", "null"]},
                "budget_tier": {"type": ["string", "null"], "enum": ["BUDGET", "MODERATE", "COMFORT", None]},
                "preferred_stay_style": {"type": ["string", "null"], "enum": ["HOSTEL", "HOMESTAY", "HOTEL", "RESORT", None]},
                "travel_styles": {"type": ["array", "null"], "items": {"type": "string"}},
                "dietary_or_notes": {"type": ["string", "null"]},
            },
        },
    },
    "required": ["reply_text", "quick_replies", "suggested_place_ids", "suggested_action", "profile_updates"],
}


def _pick_relevant_places_for_query(
    user_id: str,
    message: str,
    profile: dict[str, Any],
    limit: int = 4,
) -> list[dict[str, Any]]:
    t = message.lower()
    category = None
    if any(k in t for k in ("homestay", "khách sạn", "khach san", "chỗ ở", "cho o", "lưu trú", "ngủ", "phòng", "hostel", "resort")):
        category = "STAY"
    elif any(k in t for k in ("cafe", "cà phê", "ca phe", "săn mây", "trú mưa")):
        category = "COFFEE"
    elif any(k in t for k in ("ăn", "quán ngon", "lẩu", "bánh căn", "chợ đêm", "nướng", "đặc sản")):
        category = "FOOD"
    elif any(k in t for k in ("xăng", "sửa xe", "hư xe", "lủng bánh", "vá vỏ")):
        category = "UTILITY"
    elif any(k in t for k in ("đèo", "trạm dừng", "nghỉ chân", "bảo lộc", "ql20")):
        category = "EN_ROUTE_REST"
    elif any(k in t for k in ("tham quan", "chơi", "nhà thờ", "thác", "hồ", "đồi chè", "vườn hoa")):
        category = "SIGHTSEEING"

    env = "INDOOR" if any(k in t for k in ("mưa", "trong nhà", "trú mưa")) else None
    max_price = None
    if category == "STAY":
        if profile.get("budget_tier") == "BUDGET" or "rẻ" in t or "sinh viên" in t:
            max_price = 450000
        elif profile.get("budget_tier") == "MODERATE":
            max_price = 950000

    places = ustore.query_rich_places(
        user_id=user_id,
        category=category,
        environment=env,
        max_price=max_price,
        limit=20,
    )
    # Beginner safety filter: avoid STEEP_PASS unless explicitly asked
    if profile.get("experience_level") == "BEGINNER" and "tà nung" not in t and "thiên phúc đức" not in t:
        safe = [p for p in places if p.get("road_difficulty") != "STEEP_PASS"]
        if safe:
            places = safe

    # Rank by overlap with user styles & message keywords
    user_styles = set(profile.get("travel_styles", []))
    def score(item: dict[str, Any]) -> tuple[int, float]:
        hits = len(user_styles.intersection(item.get("interests", [])))
        if any(w in item["name"].lower() for w in t.split() if len(w) > 3):
            hits += 3
        if "săn mây" in t and "sunrise" in item.get("interests", []):
            hits += 4
        if "ít dốc" in t or "dễ đi" in t:
            if item.get("road_difficulty") == "EASY":
                hits += 3
        return (hits, item.get("rating", 4.5))

    places.sort(key=score, reverse=True)
    return places[:limit]


def _onboarding_step_reply(profile: dict[str, Any], message: str, extracted: dict[str, Any]) -> dict[str, Any]:
    """Smart conversational fallback tailored to onboarding & normal co-pilot queries."""
    t = message.lower()
    vehicle_labels = {"SCOOTER": "xe tay ga", "UNDERBONE": "xe số", "MANUAL_CLUTCH": "xe côn tay"}
    exp_labels = {"BEGINNER": "tay lái mới (ưu tiên an toàn, tránh đèo tối & dốc gắt)", "INTERMEDIATE": "đã có kinh nghiệm vừa", "EXPERIENCED": "tay lái cứng"}
    budget_labels = {"BUDGET": "tiết kiệm", "MODERATE": "vừa phải", "COMFORT": "nghỉ dưỡng thoải mái"}

    # Check if user explicitly asks to create an itinerary
    if any(k in t for k in ("lập lịch", "tạo lịch", "lên kế hoạch", "lịch trình 3 ngày", "lịch trình 4 ngày", "lịch trình 2 ngày", "đi đà lạt")):
        return {
            "reply_text": (
                f"Mình đã nắm rõ hồ sơ của bạn ({vehicle_labels[profile['vehicle_type']]}, {exp_labels[profile['experience_level']]}, "
                f"nghỉ mỗi {profile['max_continuous_ride_minutes']} phút, ngân sách {budget_labels[profile['budget_tier']]}).\n\n"
                "Bấm ngay nút bên dưới để AI dựng lịch trình chi tiết kèm **Homestay phù hợp**, **trạm nghỉ QL20 chống mệt**, "
                "**dự báo thời tiết đèo** và **Checklist chuẩn bị trước khi đi** nhé!"
            ),
            "quick_replies": [
                "Gợi ý homestay dễ chạy xe",
                "Quán cafe săn mây ít dốc",
                "Kinh nghiệm đổ Đèo Bảo Lộc",
            ],
            "suggested_action": "GENERATE_PLAN",
            "show_places": True,
        }

    # Check if user asks for rain / adapt help
    if any(k in t for k in ("mưa", "kẹt xe", "tai nạn", "mệt", "đổi lịch", "đổi tuyến", "đông quá")):
        return {
            "reply_text": (
                "Đừng lo! Với tình huống bất ngờ trên đường hay tại Đà Lạt, mình gợi ý mấy điểm trong nhà/dừng chân an toàn ngay bên dưới, "
                "hoặc bạn có thể bấm **Mở 1-Tap ADAPT** để mình tính lại toàn bộ giờ giấc và tuyến đường chỉ với 1 chạm mà không làm mất phần đã đi."
            ),
            "quick_replies": [
                "Tìm quán cafe trong nhà trú mưa",
                "Tìm cây xăng / sửa xe gần đây",
                "Đổi sang Đèo Mimosa có dễ hơn không?",
            ],
            "suggested_action": "OPEN_LIVE_ADAPT",
            "show_places": True,
        }

    # Check if user asks for stay / homestay
    if any(k in t for k in ("homestay", "khách sạn", "chỗ ở", "lưu trú", "ngủ", "hostel")):
        return {
            "reply_text": (
                f"Dựa trên ngân sách **{budget_labels[profile['budget_tier']]}** và việc bạn đi **{vehicle_labels[profile['vehicle_type']]}** một mình, "
                "mình lọc ra các chỗ ở có **bãi xe máy an toàn, đường dễ vào và review solo tốt nhất** dưới đây. Bạn có thể chọn 1 nơi làm **Điểm lưu trú** để AI neo toàn bộ lịch trình quanh đó!"
            ),
            "quick_replies": [
                "Lập lịch 3 ngày từ homestay này",
                "Gợi ý quán ăn tối ấm nóng gần chợ",
                "Gợi ý quán cafe săn mây",
            ],
            "suggested_action": "OPEN_EXPLORE_STAY",
            "show_places": True,
        }

    # Check if user asks about mountain pass safety
    if any(k in t for k in ("đèo", "bảo lộc", "prenn", "mimosa", "tà nung", "an toàn")):
        return {
            "reply_text": (
                f"Lưu ý vàng cho **{vehicle_labels[profile['vehicle_type']]}** trên tuyến TP.HCM ⇄ Đà Lạt:\n"
                "• **Đèo Bảo Lộc (10km):** Dừng nghỉ 15p ở Madagui trước khi leo và đổ đầy xăng ở Petrolimex chân đèo. Tuyệt đối tránh vượt xe tải ở khúc cua khuất.\n"
                "• **Đèo Prenn vs Đèo Mimosa:** Đèo Prenn mới mở rộng 4 làn rất êm và dễ đi cho tay lái mới; nếu Prenn kẹt xe hoặc sự cố, dùng **1-Tap ADAPT** chuyển sang Đèo Mimosa.\n"
                "• **Khung giờ vàng:** Nên qua Đèo Bảo Lộc trước 14:00 và lên tới Đà Lạt trước 17:00 để tránh sương mù và chạy đèo đêm."
            ),
            "quick_replies": [
                "Lập lịch 3 ngày an toàn cho tay lái mới",
                "Xem trạm dừng & cứu hộ dọc QL20",
                "Gợi ý homestay gần đầu Đèo Prenn",
            ],
            "suggested_action": "GENERATE_PLAN",
            "show_places": True,
        }

    # If user just provided profile details during onboarding / chat
    if extracted:
        summary_lines = [
            f"Mình đã ghi nhớ hồ sơ của bạn rồi nhé! 🧠",
            f"• Phương tiện & Tay lái: **{vehicle_labels[profile['vehicle_type']]}** · **{exp_labels[profile['experience_level']]}**",
            f"• Nhịp nghỉ an toàn: tối đa **{profile['max_continuous_ride_minutes']} phút** chạy liên tục · Ngân sách **{budget_labels[profile['budget_tier']]}**",
        ]
        if not profile.get("onboarding_completed"):
            summary_lines.append("\nBạn muốn mình gợi ý **Homestay Đà Lạt**, **quán cafe/ăn ngon** hay **tạo ngay lịch trình cá nhân hóa** luôn không?")
        return {
            "reply_text": "\n".join(summary_lines),
            "quick_replies": [
                "✨ Lập lịch Đà Lạt 3 ngày cho mình",
                "🏡 Gợi ý homestay chill dễ chạy xe",
                "☕ Quán cafe săn mây ít dốc",
                "🍲 Quán ăn đặc sản cho người đi 1 mình",
            ],
            "suggested_action": "GENERATE_PLAN",
            "show_places": True,
        }

    # General helpful travel assistant answer
    return {
        "reply_text": (
            "Mình là **Trợ lý AI Solo Đà Lạt** của bạn! Mình đã có sẵn kho **87 địa điểm thật** tại Đà Lạt & dọc QL20 "
            "(Homestay, Cafe săn mây, Lẩu/Đặc sản, Tham quan, Cây xăng & Sửa xe).\n\n"
            "Bạn có thể hỏi mình bất cứ điều gì — hoặc kể về **xe máy, kinh nghiệm đổ đèo, ngân sách** để mình nhớ và lên lịch chuẩn nhất cho bạn!"
        ),
        "quick_replies": [
            "Mình đi xe tay ga, mới đi xa lần đầu, ngân sách 3 triệu",
            "✨ Lập lịch Đà Lạt 3 ngày ngay",
            "🏡 Tìm homestay chill dưới 700k",
            "☕ Quán cafe trong nhà trú mưa",
        ],
        "suggested_action": None,
        "show_places": True,
    }


def chat_with_copilot(
    user_id: str,
    message: str,
    *,
    session_id: str = "default",
    current_itinerary: dict[str, Any] | None = None,
    weather_summary: str = "",
) -> dict[str, Any]:
    profile = ustore.get_rider_profile(user_id)
    history = ustore.list_chat_messages(user_id, session_id=session_id, limit=10)
    candidate_places = _pick_relevant_places_for_query(user_id, message, profile, limit=6)
    catalog_map = ustore.rich_catalog_by_id(user_id)

    # Always save the user message first
    ustore.save_chat_message(user_id, "user", message, session_id=session_id)

    # Heuristic extraction runs immediately so even if Gemini doesn't return all fields, we catch obvious info
    heuristic_updates = extract_profile_from_text_heuristic(message)

    # Prepare grounded context for Gemini
    compact_candidates = [
        {
            "place_id": item["place_id"],
            "name": item["name"],
            "category": item["category"],
            "environment": item["environment"],
            "road_difficulty": item["road_difficulty"],
            "price_vnd": f"{item['price_min_vnd']}–{item['price_max_vnd']}",
            "highlights": item["social_highlights"][:2],
            "solo_tips": item["solo_tips"],
        }
        for item in candidate_places
    ]
    trip_context = None
    if current_itinerary:
        trip_context = {
            "itinerary_id": current_itinerary["itinerary_id"],
            "dates": f"{current_itinerary['departure_date']} → {current_itinerary['return_date']}",
            "days_count": len(current_itinerary.get("days", [])),
            "version": current_itinerary.get("version", 1),
        }

    system_instruction = (
        "Bạn là Trợ lý AI đồng hành chuyên biệt cho người đi phượt xe máy một mình tuyến TP.HCM ⇄ Đà Lạt. "
        "Trả lời bằng tiếng Việt tự nhiên, ấm áp, ngắn gọn, thực tế (dùng gạch đầu dòng khi hữu ích). "
        "LUÔN cá nhân hóa theo Hồ sơ Tay lái (loại xe, kinh nghiệm đổ đèo, tránh chạy đèo đêm, ngân sách). "
        "CHỈ chọn suggested_place_ids từ danh sách grounded_places được cung cấp, KHÔNG bịa place_id. "
        "Nếu người dùng tiết lộ thông tin cá nhân mới (xe gì, kinh nghiệm chạy đèo, ngưỡng nghỉ, ngân sách, thích ăn/chơi gì, kiểu lưu trú), "
        "hãy trích xuất vào profile_updates để lưu vào bộ nhớ AI. "
        "Nếu người dùng muốn tạo lịch trình ngay, đặt suggested_action='GENERATE_PLAN'. "
        "Nếu gặp sự cố mưa/mệt/kẹt xe khi đang có chuyến đi, đặt suggested_action='OPEN_LIVE_ADAPT'."
    )
    prompt_payload = {
        "rider_profile": profile,
        "current_trip": trip_context,
        "weather_note": weather_summary,
        "recent_history": [{"role": m["role"], "content": m["content"]} for m in history[-6:]],
        "user_message": message,
        "grounded_places": compact_candidates,
    }
    ai_json, ai_mode = _call_gemini_json(
        system_instruction=system_instruction,
        prompt=json.dumps(prompt_payload, ensure_ascii=False),
        schema=COPILOT_SCHEMA,
    )

    # Merge profile updates (Gemini + heuristic)
    merged_updates = dict(heuristic_updates)
    if ai_json and isinstance(ai_json.get("profile_updates"), dict):
        for k, v in ai_json["profile_updates"].items():
            if v is not None:
                merged_updates[k] = v

    profile_updated = False
    if merged_updates:
        # Mark onboarding complete once rider shares meaningful profile info
        if any(k in merged_updates for k in ("vehicle_type", "experience_level", "budget_tier", "travel_styles")):
            merged_updates["onboarding_completed"] = True
        profile = ustore.upsert_rider_profile(user_id, merged_updates)
        profile_updated = True

    rich_cards: list[dict[str, Any]] = []
    if profile_updated:
        rich_cards.append({
            "type": "PROFILE_MEMORY",
            "title": "AI đã ghi nhớ Hồ sơ Tay lái của bạn",
            "summary": profile["ai_memory_summary"],
            "profile": profile,
        })

    if ai_json:
        reply_text = ai_json["reply_text"]
        quick_replies = ai_json.get("quick_replies") or ["Lập lịch 3 ngày ngay", "Tìm homestay Đà Lạt"]
        suggested_ids = [pid for pid in ai_json.get("suggested_place_ids", []) if pid in catalog_map]
        suggested_places = [catalog_map[pid] for pid in suggested_ids[:4]]
        suggested_action = ai_json.get("suggested_action")
    else:
        fb = _onboarding_step_reply(profile, message, merged_updates)
        reply_text = fb["reply_text"]
        quick_replies = fb["quick_replies"]
        suggested_action = fb.get("suggested_action")
        suggested_places = candidate_places[:3] if fb.get("show_places") else []

    if suggested_places:
        rich_cards.append({
            "type": "PLACE_LIST",
            "title": "Gợi ý thực tế từ kho Đà Lạt",
            "places": [
                {
                    "place_id": item["place_id"],
                    "name": item["name"],
                    "category": item["category"],
                    "address": item.get("address", ""),
                    "price_min_vnd": item.get("price_min_vnd", 0),
                    "price_max_vnd": item.get("price_max_vnd", 0),
                    "road_difficulty": item.get("road_difficulty", "EASY"),
                    "environment": item.get("environment", "MIXED"),
                    "rating": item.get("rating", 4.5),
                    "solo_tips": item.get("solo_tips", ""),
                    "image_url": item.get("image_url", ""),
                }
                for item in suggested_places
            ],
        })

    if suggested_action == "GENERATE_PLAN":
        rich_cards.append({
            "type": "PLAN_ACTION",
            "title": "Sẵn sàng dựng lịch trình cá nhân hóa",
            "subtitle": f"Áp dụng hồ sơ: {profile['ai_memory_summary'] or 'Mặc định an toàn'}",
            "cta_label": "✨ Tạo lịch trình AI ngay",
        })
    elif suggested_action == "OPEN_LIVE_ADAPT":
        rich_cards.append({
            "type": "ADAPT_ACTION",
            "title": "Điều chỉnh nhanh 1 chạm (1-Tap ADAPT)",
            "subtitle": "Tính lại tuyến đường & lịch trình theo vị trí hiện tại mà giữ nguyên phần đã đi.",
            "cta_label": "⚡ Mở 1-Tap ADAPT",
        })

    assistant_msg = ustore.save_chat_message(
        user_id,
        "assistant",
        reply_text,
        session_id=session_id,
        rich_cards=rich_cards,
        quick_replies=quick_replies[:4],
    )
    return {
        "message": assistant_msg,
        "profile": profile,
        "profile_updated": profile_updated,
        "ai_mode": ai_mode,
    }


# ==================== 2. SMART SOCIAL REVIEW EXTRACTOR ====================

SOCIAL_EXTRACT_SCHEMA: dict[str, Any] = {
    "type": "object",
    "properties": {
        "name": {"type": "string"},
        "category": {"type": "string", "enum": ["STAY", "COFFEE", "FOOD", "SIGHTSEEING"]},
        "address": {"type": "string"},
        "environment": {"type": "string", "enum": ["INDOOR", "OUTDOOR", "MIXED"]},
        "road_difficulty": {"type": "string", "enum": ["EASY", "MODERATE", "STEEP_PASS"]},
        "price_min_vnd": {"type": "integer"},
        "price_max_vnd": {"type": "integer"},
        "interests": {"type": "array", "items": {"type": "string"}},
        "social_highlights": {"type": "array", "items": {"type": "string"}, "maxItems": 3},
        "solo_tips": {"type": "string"},
        "warnings": {"type": "array", "items": {"type": "string"}, "maxItems": 2},
        "recommended_time_slot": {"type": "string"},
    },
    "required": [
        "name", "category", "address", "environment", "road_difficulty",
        "price_min_vnd", "price_max_vnd", "interests", "social_highlights",
        "solo_tips", "warnings", "recommended_time_slot",
    ],
}


def extract_place_from_social_review(
    user_id: str,
    raw_text: str,
    platform: str = "THREADS",
) -> dict[str, Any]:
    """Parse a pasted Facebook/Threads/TikTok review into a structured Da Lat place card."""
    text_clean = raw_text.strip()
    lower = text_clean.lower()

    # Step 1: Check if it already matches an existing place in our 87-place catalog!
    for existing in ustore.load_rich_catalog():
        short_name = existing["name"].split("·")[0].split("—")[0].strip().lower()
        if len(short_name) >= 5 and short_name in lower:
            return {
                "matched_existing": True,
                "place": existing,
                "recommended_time_slot": "Buổi sáng hoặc chiều (khớp sẵn trong kho dữ liệu Đà Lạt)",
                "ai_mode": "CATALOG_MATCH",
                "summary": f"Đã nhận diện địa điểm có sẵn trong kho Đà Lạt: **{existing['name']}** ({existing['address']}).",
            }

    # Step 2: Use Gemini to extract structured place metadata
    system_instruction = (
        "Bạn là chuyên gia bóc tách thông tin du lịch Đà Lạt từ bài review mạng xã hội (Facebook/Threads/TikTok). "
        "Hãy trích xuất chính xác tên quán/homestay/điểm chơi, phân loại, mức giá ước lượng (VND), "
        "môi trường (INDOOR/OUTDOOR/MIXED), độ khó đường xe máy (EASY/MODERATE/STEEP_PASS), "
        "điểm nổi bật, mẹo cho người đi một mình và cảnh báo (nếu bài nhắc dốc, đông, cần đặt trước...)."
    )
    ai_json, ai_mode = _call_gemini_json(
        system_instruction=system_instruction,
        prompt=f"Nền tảng: {platform}\nNội dung bài review:\n{text_clean}",
        schema=SOCIAL_EXTRACT_SCHEMA,
    )

    if ai_json:
        extracted = ai_json
    else:
        # Smart local heuristic extraction
        first_line = next((ln.strip(" -#•*\"") for ln in text_clean.splitlines() if ln.strip()), "Địa điểm Đà Lạt mới")
        name = first_line[:60]
        if any(k in lower for k in ("homestay", "khách sạn", "hotel", "phòng nghỉ", "resort", "villa", "hostel")):
            cat, pmin, pmax, interests, slot = "STAY", 450000, 850000, ["stay", "chill"], "Check-in 14:00"
        elif any(k in lower for k in ("cà phê", "ca phe", "cafe", "coffee", "trà sữa", "tiệm trà")):
            cat, pmin, pmax, interests, slot = "COFFEE", 50000, 85000, ["coffee", "photo"], "Buổi sáng hoặc hoàng hôn 16:00"
        elif any(k in lower for k in ("lẩu", "bánh căn", "quán ăn", "nướng", "phở", "bún", "cơm", "ăn vặt", "bánh ướt")):
            cat, pmin, pmax, interests, slot = "FOOD", 45000, 150000, ["food"], "Bữa trưa hoặc tối"
        elif any(k in lower for k in ("thác", "đồi", "hồ", "nhà thờ", "bảo tàng", "vườn hoa", "chùa")):
            cat, pmin, pmax, interests, slot = "SIGHTSEEING", 0, 100000, ["nature", "photo"], "Buổi sáng 08:00–11:00"
        else:
            cat, pmin, pmax, interests, slot = "COFFEE", 50000, 85000, ["coffee", "photo"], "Buổi sáng hoặc hoàng hôn 16:00"

        # Price regex e.g. 55k, 600k, 500.000
        k_prices = [int(m) * 1000 for m in re.findall(r"(\d{2,4})\s*k\b", lower)]
        if k_prices:
            pmin, pmax = min(k_prices), max(max(k_prices), min(k_prices) + 30000)

        env = "INDOOR" if any(k in lower for k in ("trong nhà", "ấm cúng", "trú mưa", "phòng kín")) else (
            "OUTDOOR" if any(k in lower for k in ("ngoài trời", "săn mây", "đồi", "sân vườn")) else "MIXED"
        )
        diff = "STEEP_PASS" if any(k in lower for k in ("dốc gắt", "dốc đứng", "đèo", "đường đất")) else (
            "MODERATE" if any(k in lower for k in ("hẻm dốc", "hơi dốc", "trại mát", "cầu đất")) else "EASY"
        )
        warnings = []
        if diff != "EASY":
            warnings.append("Bài review nhắc đường có dốc/hẻm — nên đi ban ngày và giữ ga đều.")
        if "đông" in lower or "chờ" in lower:
            warnings.append("Quán hay đông khách cuối tuần, nên đi sớm.")

        extracted = {
            "name": name,
            "category": cat,
            "address": "Đà Lạt, Lâm Đồng (trích xuất từ review)",
            "environment": env,
            "road_difficulty": diff,
            "price_min_vnd": pmin,
            "price_max_vnd": pmax,
            "interests": interests,
            "social_highlights": [text_clean[:120] + ("…" if len(text_clean) > 120 else "")],
            "solo_tips": f"Địa điểm được lưu từ review {platform}; nhớ kiểm tra giờ mở cửa trước khi đi.",
            "warnings": warnings,
            "recommended_time_slot": slot,
        }

    # Pick plausible Da Lat coordinates slightly offset near center/suburb based on text
    lat, lng = 11.9408, 108.4452
    if "cầu đất" in lower or "xuân trường" in lower:
        lat, lng = 11.8760, 108.5500
    elif "tuyền lâm" in lower:
        lat, lng = 11.8980, 108.4310
    elif "trại mát" in lower or "phường 11" in lower:
        lat, lng = 11.9440, 108.4850
    elif "hoàng hoa thám" in lower or "phường 10" in lower:
        lat, lng = 11.9330, 108.4620

    saved_place = ustore.save_custom_place(
        user_id,
        {
            **extracted,
            "lat": lat,
            "lng": lng,
            "source_platform": platform.upper(),
            "raw_review_excerpt": text_clean[:300],
        },
    )
    return {
        "matched_existing": False,
        "place": saved_place,
        "recommended_time_slot": extracted["recommended_time_slot"],
        "ai_mode": ai_mode,
        "summary": f"AI đã trích xuất và lưu **{saved_place['name']}** từ review {platform} vào kho địa điểm cá nhân của bạn!",
    }


# ==================== 3. DYNAMIC PLAN SELECTION (FOR PLAN v2) ====================

PLAN_DESIGN_SCHEMA: dict[str, Any] = {
    "type": "object",
    "properties": {
        "trip_title": {"type": "string"},
        "ai_summary": {"type": "string"},
        "days": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "day_number": {"type": "integer"},
                    "theme": {"type": "string"},
                    "place_ids": {"type": "array", "items": {"type": "string"}},
                    "notes": {"type": "string"},
                },
                "required": ["day_number", "theme", "place_ids", "notes"],
            },
        },
    },
    "required": ["trip_title", "ai_summary", "days"],
}


def design_dalat_days_with_ai(
    *,
    profile: dict[str, Any],
    dalat_day_numbers: list[int],
    interests: list[str],
    stay_place: dict[str, Any],
    candidates: list[dict[str, Any]],
    weather_brief: str,
    budget_vnd: int | None = None,
    remaining_activity_budget_vnd: int | None = None,
    avoid_recent_place_ids: list[str] | None = None,
) -> tuple[dict[str, Any] | None, str]:
    """Ask Gemini to craft diverse, budget-aware, non-repeating Da Lat exploration days from grounded POIs."""
    compact_pois = [
        {
            "place_id": item["place_id"],
            "name": item["name"],
            "category": item["category"],
            "area": item.get("area"),
            "environment": item["environment"],
            "road_difficulty": item["road_difficulty"],
            "price_avg_vnd": int(((item.get("price_min_vnd") or 0) + (item.get("price_max_vnd") or item.get("price_min_vnd") or 0)) / 2),
            "interests": item["interests"],
            "best_time": item["best_time_of_day"],
            "open": item["opening_hours"]["open"],
            "close": item["opening_hours"]["close"],
        }
        for item in candidates[:36]
    ]
    system_instruction = (
        "Bạn là AI kiến trúc sư lịch trình du lịch Đà Lạt cho người đi xe máy một mình. "
        "Hãy chọn cho MỖI NGÀY tại Đà Lạt đúng 4-5 địa điểm (gồm: 1 điểm sáng, 1 quán ăn trưa FOOD, "
        "1-2 điểm tham quan/cafe chiều, 1 quán ăn tối/chợ đêm FOOD) từ danh sách candidates. "
        "QUY TẮC BẮT BUỘC: Không lặp lại cùng một place_id giữa các ngày. "
        "ƯU TIÊN ĐA DẠNG: Tránh tối đa các địa điểm nằm trong avoid_recent_place_ids để mỗi lần tạo lịch là trải nghiệm mới mẻ. "
        "KIỂM SOÁT NGÂN SÁCH: Tổng price_avg_vnd của toàn bộ điểm chọn phải nhỏ hơn hoặc bằng remaining_activity_budget_vnd (nếu có). "
        "GOM CỤM ĐỊA LÝ: Không trộn khu vực DALAT_CAUDAT và DALAT_TANUNG trong cùng một ngày. "
        "Nếu tay lái là BEGINNER, tránh địa điểm STEEP_PASS. "
        "Nếu dự báo có mưa chiều, ưu tiên địa điểm INDOOR vào chiều/tối. "
        "Viết trip_title, ai_summary và theme từng ngày bằng tiếng Việt hấp dẫn, súc tích."
    )
    payload = {
        "rider_profile": profile,
        "stay_anchor": {"name": stay_place["name"], "area": stay_place["area"]},
        "dalat_day_numbers": dalat_day_numbers,
        "requested_interests": interests,
        "weather_brief": weather_brief,
        "budget_vnd": budget_vnd,
        "remaining_activity_budget_vnd": remaining_activity_budget_vnd,
        "avoid_recent_place_ids": (avoid_recent_place_ids or [])[:25],
        "candidates": compact_pois,
    }
    return _call_gemini_json(
        system_instruction=system_instruction,
        prompt=json.dumps(payload, ensure_ascii=False),
        schema=PLAN_DESIGN_SCHEMA,
        timeout=14.0,
    )


# ==================== 4. QUICK-ADAPT EXPLANATION (FOR ADAPT v2) ====================

ADAPT_ADVICE_SCHEMA: dict[str, Any] = {
    "type": "object",
    "properties": {
        "headline": {"type": "string"},
        "rider_safety_tip": {"type": "string"},
        "option_explanations": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "option_id": {"type": "string"},
                    "reason": {"type": "string"},
                    "tradeoff": {"type": "string"},
                },
                "required": ["option_id", "reason", "tradeoff"],
            },
        },
    },
    "required": ["headline", "rider_safety_tip", "option_explanations"],
}


def enrich_adapt_options_with_ai(
    *,
    scenario: str,
    profile: dict[str, Any],
    options: list[dict[str, Any]],
    weather_note: str,
    user_note: str = "",
) -> tuple[dict[str, Any] | None, str]:
    """Generate rider-tailored, empathetic explanations for validated 1-Tap ADAPT options."""
    system_instruction = (
        "Bạn là AI Co-Pilot an toàn cho người phượt xe máy một mình tại Đà Lạt. "
        "Dựa trên các phương án ĐÃ ĐƯỢC PYTHON KIỂM CHỨNG, hãy viết headline, lời khuyên an toàn ngắn gọn "
        "và giải thích lý do / đánh đổi rõ ràng bằng tiếng Việt cho từng option_id. "
        "KHÔNG bịa thêm giờ hay địa điểm mới ngoài dữ liệu đã cung cấp."
    )
    payload = {
        "scenario": scenario,
        "user_note": user_note,
        "rider_profile": {
            "vehicle_type": profile["vehicle_type"],
            "experience_level": profile["experience_level"],
            "avoid_night_riding": profile["avoid_night_riding"],
        },
        "weather_note": weather_note,
        "validated_options": [
            {
                "option_id": opt["option_id"],
                "title": opt["title"],
                "summary": opt["summary"],
                "estimated_end_time": opt["estimated_end_time"],
                "safety_first": opt.get("safety_first", False),
            }
            for opt in options
        ],
    }
    return _call_gemini_json(
        system_instruction=system_instruction,
        prompt=json.dumps(payload, ensure_ascii=False),
        schema=ADAPT_ADVICE_SCHEMA,
        timeout=10.0,
    )
