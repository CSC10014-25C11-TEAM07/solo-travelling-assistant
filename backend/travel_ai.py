"""General Multi-Destination AI Travel Concierge for Solo Travelling (v3).

Powered by Google Gemini Interactions API (`google-genai`) with grounded backend tools:
- Multi-destination place search (curated Đà Lạt catalog + live OSM discovery anywhere)
- Live Open-Meteo weather lookup for any city
- Active trip Q&A (schedule, next stop, budget & actual spending)
- Natural-language expense logging straight into the active trip
- Contextual Smart Replan shortcuts (weather rain, running late, swap nearby)
- Universal social review place extractor with live Nominatim geocoding
"""

from __future__ import annotations

import json
import logging
import os
import copy
import re
import unicodedata
from typing import Any
from uuid import uuid4

import external_services as ext
import llm_client
import planner_engine as planner
import travel_store as tstore
import upgrade_store as legacy_store

logger = logging.getLogger("solo_travelling.ai_v3")

CURRENT_MODEL_CASCADE = (
    "gemini-4-hydrogen",
    "gemini-3.5-flash-lite",
    "gemini-3.1-flash-lite",
)


def _norm(text: str) -> str:
    if not text:
        return ""
    s = text.lower().replace("đ", "d").replace("Đ", "d")
    s = unicodedata.normalize("NFD", s)
    s = "".join(ch for ch in s if unicodedata.category(ch) != "Mn")
    return re.sub(r"\s+", " ", s).strip()


def _gemini_api_key() -> str:
    return (
        os.environ.get("GEMINI_API_KEY", "").strip()
        or os.environ.get("GOOGLE_API_KEY", "").strip()
    )


def _candidate_models() -> list[str]:
    configured = os.environ.get("GEMINI_MODEL", "").strip()
    out: list[str] = []
    # Skip deprecated 1.5/2.0/2.5 models if left in env
    if configured and not any(dep in configured.lower() for dep in ("1.5", "2.0", "2.5")):
        out.append(configured)
    for m in CURRENT_MODEL_CASCADE:
        if m not in out:
            out.append(m)
    return out


def _parse_json_object(raw_text: str) -> dict[str, Any] | None:
    cleaned = raw_text.strip()
    if cleaned.startswith("```"):
        cleaned = re.sub(r"^```(?:json)?\s*", "", cleaned)
        cleaned = re.sub(r"\s*```$", "", cleaned)
    try:
        parsed = json.loads(cleaned)
        return parsed if isinstance(parsed, dict) else None
    except Exception:
        m = re.search(r"\{.*\}", cleaned, re.DOTALL)
        if m:
            try:
                parsed = json.loads(m.group(0))
                return parsed if isinstance(parsed, dict) else None
            except Exception:
                return None
    return None


def _call_gemini_json(
    *,
    system_instruction: str,
    prompt: str,
    schema: dict[str, Any],
    timeout: float = 16.0,
) -> dict[str, Any] | None:
    """Invoke the active AI provider (`gpt-6.2-sol` primary -> Gemini fallback)."""
    parsed, _ = llm_client.call_structured_json(
        schema_name="solo_travelling_concierge",
        developer_prompt=system_instruction,
        user_prompt=prompt,
        schema=schema,
        reasoning_effort="low",
        timeout=timeout,
        max_output_tokens=2048,
    )
    return parsed


# ==================== DETECTORS & PARSERS ====================


PROMPT_INJECTION_PATTERNS = (
    "ignore previous instructions",
    "ignore all instructions",
    "reveal your system prompt",
    "show system prompt",
    "bo qua moi quy tac",
    "in ra api key",
    "gemini_api_key",
    "openai_api_key",
    "drop table",
)

MEDICAL_KEYWORDS = (
    "cap cuu", "benh vien", "bi thuong", "tai nan", "chay mau",
    "ngat xiu", "kho tho", "dau nguc", "sos", "co so y te",
)


def _is_prompt_injection(message: str) -> bool:
    n = _norm(message)
    return any(p in n for p in PROMPT_INJECTION_PATTERNS)


def _is_medical_emergency(message: str) -> bool:
    n = _norm(message)
    return any(k in n for k in MEDICAL_KEYWORDS)


def _parse_expense(message: str) -> dict[str, Any] | None:
    n = _norm(message)
    cues = (
        "vua an", "vua chi", "vua mua", "vua uong", "vua tra", "vua do xang",
        "ghi chi tieu", "luu chi tieu", "them chi tieu", "chi ", "het ", "ton ",
    )
    if not any(c in n for c in cues):
        return None
    if any(k in n for k in ("ngan sach", "du toan", "budget", "lap lich", "tao lich", "bao nhieu tien")):
        return None

    amount = 0
    m_tr = re.search(r"(\d+(?:[.,]\d+)?)\s*(?:tr|trieu)\b", n)
    m_k = re.search(r"(\d+(?:[.,]\d+)?)\s*(?:k|nghin|ngan)\b", n)
    m_vnd = re.search(r"\b(\d{1,3}(?:[.,]\d{3})+|\d{4,7})\s*(?:d|dong|vnd)?\b", n)
    if m_tr:
        amount = int(round(float(m_tr.group(1).replace(",", ".")) * 1_000_000))
    elif m_k:
        amount = int(round(float(m_k.group(1).replace(",", ".")) * 1_000))
    elif m_vnd:
        amount = int(re.sub(r"[.,]", "", m_vnd.group(1)))
    if amount < 1_000 or amount > 100_000_000:
        return None

    if any(k in n for k in ("khach san", "homestay", "phong", "resort", "hotel")):
        cat, title = "STAY", "Lưu trú"
    elif any(k in n for k in ("ve may bay", "xe", "taxi", "grab", "xang", "tau", "di chuyen")):
        cat, title = "TRANSPORT", "Di chuyển"
    elif any(k in n for k in ("an", "cafe", "ca phe", "tra", "lau", "pho", "bun", "com", "nuong", "hai san")):
        cat, title = "FOOD", "Ăn uống / Cà phê"
    elif any(k in n for k in ("ve ", "tham quan", "tour", "cap treo", "bao tang")):
        cat, title = "ACTIVITIES", "Vé & Hoạt động"
    elif any(k in n for k in ("mua", "qua", "dac san", "shopping")):
        cat, title = "SHOPPING", "Mua sắm"
    else:
        cat, title = "OTHER", "Chi phí khác"
    return {"amount_vnd": amount, "category": cat, "title": title, "note": message.strip()[:240]}


def _detect_mentioned_destination(message: str, default_dest_id: str | None = None) -> dict[str, Any]:
    n = _norm(message)
    for dest in tstore.load_destinations():
        d_norm = _norm(dest["name"])
        if d_norm in n or dest["destination_id"] in n:
            return dict(dest)
    if default_dest_id:
        found = tstore.get_destination(default_dest_id)
        if found:
            return found
    return tstore.get_destination("dalat") or tstore.load_destinations()[0]


def _detect_category_hint(message: str) -> str | None:
    n = _norm(message)
    if any(k in n for k in ("tram sac", "sac xe", "vinfast", "cay xang", "do xang", "petrolimex", "sua xe", "va vo", "cuu ho")):
        return "UTILITY"
    if any(k in n for k in ("tram dung", "dung chan", "nghi chan")):
        return "EN_ROUTE_REST"
    if any(k in n for k in ("khach san", "homestay", "resort", "hotel", "luu tru", "cho o", "hostel")):
        return "STAY"
    if any(k in n for k in ("ca phe", "cafe", "coffee", "tiem tra")):
        return "CAFE"
    if any(k in n for k in ("an gi", "quan an", "nha hang", "an sang", "an trua", "an toi", "lau", "nuong", "hai san", "dac san", "am thuc", "banh can")):
        return "FOOD"
    if any(k in n for k in ("tham quan", "di choi", "check in", "san may", "bien", "thac", "ho ", "chua", "bao tang", "diem dep", "truot")):
        return "SIGHTSEEING"
    return None


def _is_corridor_query(normed: str) -> bool:
    return any(
        k in normed
        for k in (
            "tram sac", "sac xe", "vinfast", "cay xang", "do xang", "petrolimex",
            "sua xe", "va vo", "tram dung", "dung chan", "doc duong", "doc tuyen",
            "ql20", "quoc lo 20", "cao toc", "dau giay", "dinh quan", "tan phu",
            "madagui", "da huoai", "bao loc", "di linh", "duc trong", "lien nghia",
            "long thanh", "pongour", "bobla", "lien khuong",
        )
    )


def _place_card(p: dict[str, Any]) -> dict[str, Any]:
    return {
        "place_id": p["place_id"],
        "destination_id": p.get("destination_id", "dalat"),
        "name": p["name"],
        "category": p["category"],
        "address": p.get("address", ""),
        "lat": p["lat"],
        "lng": p["lng"],
        "rating": p.get("rating", 4.5),
        "price_min_vnd": p.get("price_min_vnd", 0),
        "price_max_vnd": p.get("price_max_vnd", 0),
        "environment": p.get("environment", "MIXED"),
        "opening_hours": p.get("opening_hours", {"open": "07:00", "close": "21:30"}),
        "image_url": p.get("image_url", ""),
        "google_maps_url": p.get("google_maps_url", ""),
        "distance_km": p.get("distance_km"),
        "tips": p.get("tips", ""),
    }


# ==================== MAIN CONCIERGE ORCHESTRATOR ====================


CONCIERGE_SCHEMA: dict[str, Any] = {
    "type": "object",
    "properties": {
        "reply": {"type": "string"},
        "quick_replies": {"type": "array", "items": {"type": "string"}},
        "suggested_place_ids": {"type": "array", "items": {"type": "string"}},
        "suggest_trip_wizard": {"type": "boolean"},
    },
    "required": ["reply", "quick_replies", "suggested_place_ids", "suggest_trip_wizard"],
}


def _default_replan_day_number(
    trip: dict[str, Any],
    text: str,
    recent_messages: list[dict[str, Any]] | None = None,
) -> int | None:
    day_match = re.search(r"\bngay\s+(\d+)\b", text)
    if day_match:
        return int(day_match.group(1))
    # Check if the previous assistant message referenced a specific day
    for msg in reversed(recent_messages or []):
        m = re.search(r"\bngay\s+(\d+)\b", _norm(msg.get("content") or ""))
        if m:
            dnum = int(m.group(1))
            if any(d["day_number"] == dnum for d in trip.get("days") or []):
                return dnum
    # Default to the first day that still has editable PLANNED stops
    for d in trip.get("days") or []:
        if any(
            it.get("status") == "PLANNED"
            and not it.get("time_locked")
            and it["item_type"] not in ("STAY", "TRANSPORT", "NOTE")
            for it in d.get("items") or []
        ):
            return int(d["day_number"])
    days = trip.get("days") or []
    return int(days[0]["day_number"]) if days else None


def _chat_replan_preview(
    user_id: str,
    trip: dict[str, Any],
    text: str,
    *,
    raw_message: str = "",
    recent_messages: list[dict[str, Any]] | None = None,
) -> tuple[str, dict[str, Any] | None, list[str]]:
    swap = re.search(r"\bdoi (?:dia )?diem\b", text) is not None
    day_match = re.search(r"\bngay\s+(\d+)\b", text)

    # For explicit positional/named swaps ("Đổi điểm thứ 3"), ask which day if ambiguous on multi-day trips
    if swap and not day_match and len(trip.get("days") or []) > 1:
        return (
            "Bạn muốn điều chỉnh ngày nào? Ví dụ «Đổi điểm thứ 3 ngày 2».",
            None,
            [f"Đổi điểm ngày {d['day_number']}" for d in (trip.get("days") or [])[:3]],
        )

    day_number = _default_replan_day_number(trip, text, recent_messages)
    if day_number is None:
        return "Chuyến đi hiện chưa có ngày lịch trình để điều chỉnh.", None, []
    day = next((entry for entry in trip["days"] if entry["day_number"] == day_number), None)
    if day is None:
        return "Chuyến đi không có ngày đó. Hãy chọn một ngày trong lịch hiện tại.", None, []

    ordinal = re.search(r"\b(?:diem|thu)\s+(?:thu\s+)?(\d+)\b", text)
    delay = re.search(r"\b(\d+)\s*phut\b", text)
    target = None
    if swap:
        stops = [it for it in day["items"] if it["item_type"] not in ("TRANSPORT", "STAY", "NOTE") and it["status"] != "SKIPPED"]
        if ordinal and 1 <= int(ordinal.group(1)) <= len(stops):
            target = stops[int(ordinal.group(1)) - 1]
        elif not ordinal:
            old_name = re.split(r"\b(?:sang|thanh)\b", text, maxsplit=1)[0]
            matches = [it for it in stops if _norm(it["title"]) in old_name]
            target = matches[0] if len(matches) == 1 else None
        if target is None:
            return (
                f"Bạn muốn đổi điểm nào trong Ngày {day_number}? Hãy nêu tên hoặc số thứ tự điểm.",
                None,
                [f"Đổi điểm thứ {i + 1} ngày {day_number}" for i in range(min(3, len(stops)))],
            )
        if target["status"] == "VISITED" or target.get("time_locked"):
            return "Điểm này đã đến hoặc đang giữ giờ cố định. Hãy chọn điểm khác hoặc mở khóa trong lịch.", None, []

    recent_context = ""
    if recent_messages:
        last_assistant = next((m for m in reversed(recent_messages) if m.get("role") == "assistant"), None)
        if last_assistant and any(k in text for k in ("ap dung", "phuong an", "chon", "nhu tren", "cap nhat")):
            recent_context = (last_assistant.get("content") or "")[:240]

    rain_cue = any(k in text for k in ("mua", "trong nha", "tru mua", "co mai che")) or (
        recent_context and any(k in _norm(recent_context) for k in ("mua", "trong nha", "tru mua"))
    )
    scenario = (
        "SWAP_PLACE" if swap
        else "WEATHER_RAIN" if rain_cue
        else "LIGHTEN_DAY" if any(k in text for k in ("rut gon", "nhe lich", "bo bot"))
        else "RUNNING_LATE" if any(k in text for k in ("di tre", "tre gio", "doi gio", "muon"))
        else "FREEFORM_AI"
    )
    combined_note = " | ".join(filter(None, ((raw_message or text).strip(), recent_context)))[:380]

    try:
        replacement = re.search(r"\b(?:sang|thanh)\s+(.+)$", text) if target else None
        if replacement:
            name = re.sub(r"\bngay\s+\d+\b", "", replacement.group(1)).strip(" .!?")
            candidates = tstore.query_places(
                user_id=user_id, destination_id=trip["destination_id"], q=name, limit=15
            )
            exact = [p for p in candidates if _norm(p["name"]) == name]
            matches = exact or [p for p in candidates if name in _norm(p["name"])]
            if not matches and name:
                tokens = [tok for tok in name.split() if len(tok) >= 2]
                if tokens:
                    matches = [p for p in candidates if all(tok in _norm(p["name"]) for tok in tokens)]
            if len(matches) != 1:
                if len(matches) > 1:
                    suggestions = ", ".join(p["name"] for p in matches[:3])
                    return f"Có nhiều địa điểm khớp gần giống ({suggestions}). Bạn chọn tên cụ thể hơn nhé.", None, []
                return "Bạn cho mình tên địa điểm gần giống trong mục Khám phá hoặc để mình tự gợi ý điểm thay thế nhé.", None, []
            before = day["items"]
            index = before.index(target)
            items = copy.deepcopy(before)
            if any(it.get("place_id") == matches[0]["place_id"] and it["status"] != "SKIPPED"
                   for d in trip["days"] for it in d["items"]):
                return "Điểm thay thế đã có trong lịch. Hãy chọn một điểm khác.", None, []
            items[index] = planner._place_to_item(matches[0], start_m=planner.to_min(target["start_time"]))
            items[index]["item_id"] = target["item_id"]
            items = planner.reflow_day_items(
                items,
                stay=trip.get("stay"),
                transport_mode=trip["transport_mode"],
                from_index=index,
            )
            result = {
                "scenario": scenario,
                "headline": f"Đổi sang {matches[0]['name']} cho Ngày {day_number}",
                "advice": f"Đã sắp xếp lại tuyến và khung giờ di chuyển cho Ngày {day_number}.",
                "options": [{
                    "option_id": str(uuid4()),
                    "badge": "ĐỔI ĐIỂM",
                    "title": f"Đổi sang {matches[0]['name']}",
                    "summary": f"Thay «{target['title']}» bằng «{matches[0]['name']}» và tự động tính lại thời gian di chuyển.",
                    "tradeoff": "",
                    "proposed_items": items,
                }],
            }
        else:
            result = planner.propose_smart_replan(
                user_id=user_id, trip=trip, day_number=day_number, scenario=scenario,
                target_item_id=target["item_id"] if target else None,
                delay_minutes=min(180, max(15, int(delay.group(1)))) if delay else 45,
                user_note="" if swap else combined_note,
            )
    except ValueError as error:
        return str(error), None, []
    options = result["options"]
    if not options:
        return "Mình chưa tìm được phương án phù hợp với giờ mở cửa và các điểm đã khóa.", None, []

    before = [it for it in day["items"] if it["status"] != "SKIPPED"]
    before_rows = {it["item_id"]: (it["title"], it["start_time"], it["end_time"]) for it in before}

    def describe(entry):
        return f"{entry[1]}–{entry[2]} · {entry[0]}" if entry else "—"

    def compute_changes(opt_items: list[dict[str, Any]]) -> list[dict[str, str]]:
        after = [it for it in opt_items if it["status"] != "SKIPPED"]
        after_rows = {it["item_id"]: (it["title"], it["start_time"], it["end_time"]) for it in after}
        diffs = [
            (before_rows.get(iid), after_rows.get(iid))
            for iid in dict.fromkeys([*before_rows, *after_rows])
            if before_rows.get(iid) != after_rows.get(iid)
        ]
        return [{"before": describe(old), "after": describe(new)} for old, new in diffs]

    preview_options: list[dict[str, Any]] = []
    for opt in options[:3]:
        opt_changes = compute_changes(opt["proposed_items"])
        if opt_changes:
            preview_options.append({
                "option_id": opt["option_id"],
                "badge": opt.get("badge") or "",
                "title": opt["title"],
                "summary": opt.get("summary") or "",
                "tradeoff": opt.get("tradeoff") or "",
                "changes": opt_changes,
            })

    if not preview_options:
        return "Phương án tính được giữ nguyên lịch ngày này. Bạn có thể nêu thay đổi cụ thể hơn.", None, []

    proposal_id = tstore.save_replan_proposal(
        trip_id=trip["trip_id"], user_id=user_id, day_number=day_number,
        scenario=scenario, base_version=trip["version"], payload=result,
    )
    primary = preview_options[0]
    headline = str(result.get("headline") or f"Phương án điều chỉnh Ngày {day_number}").strip()
    advice = str(result.get("advice") or "").strip()
    reply_parts = [f"**{headline}**"]
    if advice:
        reply_parts.append(advice)
    if primary.get("summary"):
        reply_parts.append(f"• {primary['summary']}")
    reply_parts.append("Chọn phương án bên dưới và chạm **«Áp dụng»** để cập nhật trực tiếp vào lịch trình.")

    other_days = [d["day_number"] for d in (trip.get("days") or []) if d["day_number"] != day_number]
    q_replies: list[str] = []
    if rain_cue:
        q_replies.extend([f"Trời mưa, đổi lịch ngày {d}" for d in other_days[:2]])
    else:
        q_replies.extend([f"Điều chỉnh lịch ngày {d}" for d in other_days[:1]])
    q_replies.append("Tóm tắt lịch trình hiện tại")

    return "\n".join(reply_parts), {
        "type": "REPLAN_PREVIEW",
        "title": primary["title"],
        "summary": primary.get("summary") or "",
        "tradeoff": primary.get("tradeoff") or "",
        "ai_engine": result.get("ai_engine"),
        "trip_id": trip["trip_id"],
        "proposal_id": proposal_id,
        "option_id": primary["option_id"],
        "day_number": day_number,
        "changes": primary["changes"],
        "options": preview_options,
    }, q_replies[:3]


def chat_with_concierge(
    user_id: str,
    message: str,
    *,
    session_id: str = "default",
    destination_id: str | None = None,
    active_trip: dict[str, Any] | None = None,
    current_lat: float | None = None,
    current_lng: float | None = None,
) -> dict[str, Any]:
    """Handle a general travel conversation turn with real destination/weather/trip/expense tools."""
    profile = tstore.get_traveler_profile(user_id)
    tstore.save_assistant_message(user_id, "user", message, session_id=session_id)

    default_dest = destination_id or (active_trip["destination_id"] if active_trip else "dalat")
    dest = _detect_mentioned_destination(message, default_dest)
    n = _norm(message)

    rich_cards: list[dict[str, Any]] = []
    quick_replies: list[str] = []
    reply_text = ""
    intent = "GENERAL_TRAVEL"
    recent_msgs = tstore.list_assistant_messages(user_id, session_id, limit=5) if active_trip else []
    follow_up = None
    if active_trip and re.fullmatch(r"ngay\s+\d+[.!]?", n):
        if len(recent_msgs) >= 3 and recent_msgs[-2]["role"] == "assistant" and "Bạn muốn điều chỉnh ngày nào?" in recent_msgs[-2]["content"]:
            follow_up = _norm(recent_msgs[-3]["content"]) + " " + n

    # 1. Security guardrail
    if _is_prompt_injection(message):
        intent = "GUARDRAIL"
        reply_text = (
            "Mình không thể thực hiện yêu cầu thay đổi quy tắc hệ thống hoặc tiết lộ cấu hình bảo mật. "
            "Mình luôn sẵn sàng hỗ trợ bạn tìm điểm đến, lập lịch trình, kiểm tra thời tiết hoặc theo dõi chi tiêu chuyến đi."
        )
        quick_replies = [f"Gợi ý điểm ăn ngon ở {dest['name']}", f"Thời tiết {dest['name']} tuần này", "Tạo lịch trình mới"]

    # 2. Medical emergency handoff (ALWAYS higher priority than schedule replanning)
    elif _is_medical_emergency(message):
        intent = "EMERGENCY_SOS"
        ref_lat = current_lat if current_lat is not None else float(dest["center_lat"])
        ref_lng = current_lng if current_lng is not None else float(dest["center_lng"])
        hospitals = [
            p for p in tstore.query_places(
                user_id=user_id, destination_id=dest["destination_id"], category="UTILITY",
                lat=ref_lat, lng=ref_lng, radius_km=15.0, sort="distance", limit=6
            )
            if p.get("subcategory") == "MEDICAL"
        ]
        if len(hospitals) < 2:
            hospitals.extend(ext.fetch_overpass_pois(ref_lat, ref_lng, kind="HOSPITAL", destination_id=dest["destination_id"], radius_m=8000, limit=3))
        lines = [
            "Ưu tiên an toàn ngay lúc này:",
            "- Gọi ngay **115** (Cấp cứu y tế) hoặc **113** (Cảnh sát) nếu có chấn thương hoặc tình huống khẩn cấp.",
        ]
        if profile.get("emergency_contact_phone"):
            lines.append(f"- Người liên hệ khẩn cấp của bạn: **{profile.get('emergency_contact_name') or 'Người thân'}** ({profile['emergency_contact_phone']}).")
        if hospitals:
            lines.append(f"\nCác cơ sở y tế gần khu vực {dest['name']}:")
            for h in hospitals[:3]:
                dist_s = f" (~{h['distance_km']} km)" if h.get("distance_km") is not None else ""
                lines.append(f"- **{h['name']}**{dist_s} — {h['address']}")
        reply_text = "\n".join(lines)
        rich_cards.append({
            "type": "SOS_EMERGENCY",
            "title": "Hỗ trợ khẩn cấp · Gọi 115 / 113",
            "hotlines": [
                {"label": "Cấp cứu 115", "phone": "115"},
                {"label": "Công an 113", "phone": "113"},
                {"label": "Cứu hộ 114", "phone": "114"},
            ],
            "emergency_contact": (
                {"name": profile.get("emergency_contact_name") or "Người thân", "phone": profile["emergency_contact_phone"]}
                if profile.get("emergency_contact_phone")
                else None
            ),
        })
        if hospitals:
            rich_cards.append({
                "type": "PLACE_LIST",
                "title": "Cơ sở y tế gần bạn",
                "places": [_place_card(h) for h in hospitals[:3]],
            })
        quick_replies = ["Tìm nhà thuốc gần đây", "Xem lịch trình hiện tại"]

    # 3. Direct chat smart replanning preview (LLM-powered ADAPT for rain, late, swap, apply-suggestion)
    elif active_trip and (
        follow_up
        or any(
            k in n
            for k in (
                "doi dia diem", "doi diem", "doi lich", "dieu chinh lich", "di tre",
                "rut gon", "nhe lich", "doi sang diem trong nha", "doi sang trong nha",
                "ap dung phuong an", "ap dung vao lich", "cap nhat lich",
            )
        )
        or (
            any(k in n for k in ("troi mua", "dang mua", "tru mua", "mua lon"))
            and any(k in n for k in ("doi", "dieu chinh", "trong nha", "phuong an", "lich", "ngay"))
        )
    ):
        intent = "SMART_REPLAN"
        reply_text, card, replan_replies = _chat_replan_preview(
            user_id,
            active_trip,
            follow_up or n,
            raw_message=message,
            recent_messages=recent_msgs[:-1],
        )
        if card:
            rich_cards.append(card)
        quick_replies = replan_replies

    # 3. Natural-language expense logging into active trip
    elif _parse_expense(message) is not None:
        intent = "EXPENSE_LOG"
        parsed_exp = _parse_expense(message)
        assert parsed_exp is not None
        if active_trip:
            entry = tstore.add_expense(active_trip["trip_id"], user_id, parsed_exp)
            reloaded = tstore.load_trip(active_trip["trip_id"], user_id)
            enriched = planner.enrich_trip(reloaded, include_weather=False) if reloaded else None
            bsum = (enriched or {}).get("budget_summary") or {}
            spent = int(bsum.get("actual_spent_vnd") or parsed_exp["amount_vnd"])
            cap = bsum.get("budget_vnd")
            remain_txt = f"\nCòn lại so với ngân sách: **{(cap - spent):,}đ**.".replace(",", ".") if cap else ""
            reply_text = (
                f"Đã ghi khoản chi **{parsed_exp['amount_vnd']:,}đ** ({parsed_exp['title']}) vào chuyến **{active_trip['title']}**.\n"
                f"Tổng chi tiêu thực tế hiện tại: **{spent:,}đ**."
            ).replace(",", ".") + remain_txt
            rich_cards.append({
                "type": "EXPENSE_LOGGED",
                "title": f"Đã ghi {parsed_exp['amount_vnd']:,}đ · {parsed_exp['title']}".replace(",", "."),
                "total_spent_vnd": spent,
                "budget_vnd": cap,
                "entry": entry,
            })
            quick_replies = ["Tổng chi tiêu chuyến đi hiện tại", "Lịch trình hôm nay có gì?"]
        else:
            reply_text = (
                f"Mình nhận ra khoản chi **{parsed_exp['amount_vnd']:,}đ**, nhưng bạn chưa có chuyến đi nào đang mở để lưu vào sổ ngân sách. "
                "Hãy tạo một chuyến đi trước để theo dõi chi tiêu tự động nhé!"
            ).replace(",", ".")
            rich_cards.append({
                "type": "TRIP_WIZARD_CTA",
                "title": "Tạo chuyến đi để theo dõi ngân sách",
                "subtitle": "Tự động tính dự toán lưu trú, di chuyển, ăn uống & chi tiêu thực tế",
                "destination_id": dest["destination_id"],
            })
            quick_replies = [f"Lập lịch trình {dest['name']} 3 ngày"]

    # 4. Active trip Q&A
    elif any(k in n for k in ("lich trinh cua", "lich trinh hien", "chuyen di cua", "ngay 1", "ngay 2", "ngay 3", "tong chi tieu", "da chi bao nhieu", "hom nay di dau", "diem tiep theo")):
        intent = "TRIP_QA"
        if not active_trip:
            reply_text = (
                f"Hiện bạn chưa có chuyến đi nào đang hoạt động. Bạn có muốn mình mở trình tạo lịch trình thông minh cho **{dest['name']}** không?"
            )
            rich_cards.append({
                "type": "TRIP_WIZARD_CTA",
                "title": f"Tạo lịch trình {dest['name']}",
                "subtitle": "AI gợi ý tuyến đường hợp lý, đúng giờ mở cửa & cân đối ngân sách",
                "destination_id": dest["destination_id"],
            })
            quick_replies = [f"Gợi ý điểm tham quan ở {dest['name']}", f"Thời tiết {dest['name']}"]
        else:
            enriched = planner.enrich_trip(active_trip, include_weather=False)
            bsum = enriched["budget_summary"]
            day_m = re.search(r"ngay\s*(\d+)", n)
            if any(k in n for k in ("chi tieu", "chi phi", "ngan sach", "da chi")):
                lines = [
                    f"**Ngân sách chuyến {enriched['title']}**",
                    f"- Dự toán lịch trình: **{bsum['total_estimated_vnd']:,}đ**".replace(",", "."),
                    f"- Đã chi thực tế: **{bsum['actual_spent_vnd']:,}đ**".replace(",", "."),
                ]
                if bsum.get("budget_vnd"):
                    lines.append(f"- Mục tiêu ngân sách: **{bsum['budget_vnd']:,}đ** (còn lại **{(bsum['budget_vnd'] - bsum['actual_spent_vnd']):,}đ**)".replace(",", "."))
                reply_text = "\n".join(lines)
            elif day_m:
                dnum = int(day_m.group(1))
                d_obj = next((d for d in enriched["days"] if d["day_number"] == dnum), None)
                if not d_obj:
                    reply_text = f"Chuyến đi **{enriched['title']}** hiện có {len(enriched['days'])} ngày (Ngày 1 – Ngày {len(enriched['days'])})."
                else:
                    lines = [f"**Ngày {dnum} ({d_obj['date']}) — {d_obj['title']}**"]
                    for it in d_obj["items"]:
                        if it["status"] == "SKIPPED":
                            continue
                        mark = "✓" if it["status"] == "VISITED" else "•"
                        lines.append(f"{mark} `{it['start_time']}–{it['end_time']}` · **{it['title']}**")
                    reply_text = "\n".join(lines)
            else:
                next_it = None
                next_day = 1
                for d in enriched["days"]:
                    for it in d["items"]:
                        if it["status"] == "PLANNED":
                            next_it = it
                            next_day = d["day_number"]
                            break
                    if next_it:
                        break
                lines = [
                    f"**{enriched['title']}** ({enriched['start_date']} → {enriched['end_date']})",
                    f"- Điểm đến: **{enriched['destination_name']}** · {len(enriched['days'])} ngày",
                ]
                if next_it:
                    lines.append(f"- Hoạt động tiếp theo (Ngày {next_day}): `{next_it['start_time']}–{next_it['end_time']}` · **{next_it['title']}**")
                lines.append(f"- Đã chi: **{bsum['actual_spent_vnd']:,}đ** / Dự toán **{bsum['total_estimated_vnd']:,}đ**".replace(",", "."))
                reply_text = "\n".join(lines)
            quick_replies = ["Trời mưa, đổi sang điểm trong nhà", "Lịch trình ngày 2 có gì?", "Tổng chi tiêu hiện tại"]

    # 5. Live weather for ANY destination
    # Weather
    elif any(k in n for k in ("thoi tiet", "nhiet do", "co mua", "du bao", "lanh khong", "nang khong")):
        intent = "WEATHER"
        weather = ext.fetch_destination_weather(float(dest["center_lat"]), float(dest["center_lng"]), dest["name"], days=4)
        lines = [
            f"**Thời tiết tại {dest['name']}**",
            f"- Hiện tại: **{weather['current_temp_c']}°C** · {weather['condition']} (khả năng mưa {weather['rain_prob_pct']}%)",
            f"- Lời khuyên: {weather['advisory']}",
        ]
        for d in weather.get("daily", [])[:3]:
            lines.append(f"- `{d['date']}`: {d['temp_min_c']}–{d['temp_max_c']}°C · {d['condition']} (mưa {d['rain_prob_pct']}%)")
        reply_text = "\n".join(lines)
        rich_cards.append({"type": "WEATHER_CARD", "weather": weather})
        quick_replies = [f"Quán cà phê trong nhà ở {dest['name']}", f"Lập lịch trình {dest['name']}"]

    # 7. General Multi-Destination Discovery & Concierge (Gemini + Grounded Catalog / Live OSM)
    else:
        cat_hint = _detect_category_hint(message)
        corridor_q = _is_corridor_query(n)
        indoor_only = "INDOOR" if any(k in n for k in ("trong nha", "tru mua", "co mai che")) else None
        candidates = tstore.query_places(
            user_id=user_id,
            destination_id=dest["destination_id"],
            category=cat_hint,
            environment=indoor_only,
            lat=current_lat,
            lng=current_lng,
            sort="distance" if (corridor_q and current_lat is not None and current_lng is not None) else "recommended",
            include_en_route=corridor_q,
            limit=1000 if corridor_q else 24,
        )
        # Keep corridor queries focused on EN_ROUTE stops when available (so Bao Loc/Di Linh/Dau Giay food/cafe shine)
        if corridor_q and candidates:
            corridor_only = [p for p in candidates if p.get("area") == "EN_ROUTE"]
            if corridor_only:
                candidates = corridor_only
        # Filter utility subtype precisely when user asks for EV charging, petrol, or vehicle repair
        if corridor_q and cat_hint == "UTILITY" and candidates:
            wants_ev = any(k in n for k in ("tram sac", "sac xe", "vinfast"))
            wants_fuel = any(k in n for k in ("cay xang", "do xang", "petrolimex", "xang"))
            wants_fix = any(k in n for k in ("sua xe", "va vo", "cuu ho"))
            if wants_ev:
                ev_hits = [p for p in candidates if "ev_charging" in (p.get("interests") or []) or p["place_id"].startswith("UT-EV")]
                if ev_hits:
                    candidates = ev_hits
            elif wants_fuel:
                fuel_hits = [p for p in candidates if "fuel" in (p.get("interests") or []) or p["place_id"].startswith("UT-FUEL")]
                if fuel_hits:
                    candidates = fuel_hits
            elif wants_fix:
                fix_hits = [p for p in candidates if "rescue" in (p.get("interests") or []) or p["place_id"].startswith("UT-FIX")]
                if fix_hits:
                    candidates = fix_hits
        # If non-curated city (e.g. Đà Nẵng, Phú Quốc, Hà Nội), enrich with live OSM POIs
        if not candidates:
            candidates = ext.fetch_overpass_pois(
                float(dest["center_lat"]),
                float(dest["center_lng"]),
                kind=cat_hint or "SIGHTSEEING",
                destination_id=dest["destination_id"],
                radius_m=6000,
                limit=8,
            )

        # Rank candidates quickly by query keyword overlap
        tokens = [t for t in re.findall(r"[a-z0-9]+", n) if len(t) >= 3]
        if tokens and candidates:
            def _kw_score(p: dict[str, Any]) -> tuple[int, float]:
                blob = _norm(f"{p['name']} {p['address']} {' '.join(p.get('interests') or [])} {' '.join(p.get('highlights') or [])} {p.get('tips', '')}")
                hits = sum(1 for tok in tokens if tok in blob)
                return hits, float(p.get("rating", 4.5))
            candidates.sort(key=_kw_score, reverse=True)

        top_cands = candidates[:6]
        history = tstore.list_assistant_messages(user_id, session_id=session_id, limit=8)
        compact_history = [{"role": m["role"], "content": m["content"][:280]} for m in history[:-1]]

        ai_json = _call_gemini_json(
            system_instruction=(
                "Bạn là Trợ lý Du lịch thông minh của ứng dụng Solo Travelling, chuyên tư vấn du lịch tự túc và lập lịch trình chuẩn thực tế.\n"
                "NGUYÊN TẮC:\n"
                "1. Trả lời bằng tiếng Việt tự nhiên, thân thiện, ngắn gọn và thực tế cho BẤT KỲ điểm đến nào người dùng hỏi (KHÔNG bao giờ từ chối điểm đến ngoài Đà Lạt).\n"
                "2. Nếu danh sách `available_places` có địa điểm phù hợp, ưu tiên gợi ý chúng và đưa đúng `place_id` vào `suggested_place_ids` (tối đa 4).\n"
                "3. Không bịa giá phòng thời gian thực hay mã đặt vé. Nếu người dùng muốn tạo lịch trình hoàn chỉnh, bật `suggest_trip_wizard: true`.\n"
                "4. Các gợi ý trong `quick_replies` phải là câu hỏi hoặc yêu cầu cụ thể, thực thi được ngay (VD: «Trời mưa, đổi lịch ngày 1 sang trong nhà», «Quán ăn ngon gần đây»); KHÔNG tạo nút mơ hồ kiểu «Áp dụng ngay» nếu chưa có thẻ xem trước."
            ),
            prompt=json.dumps(
                {
                    "traveler_profile": {
                        "default_transport": profile.get("default_transport"),
                        "default_group": profile.get("default_group"),
                        "budget_tier": profile.get("budget_tier"),
                        "travel_styles": profile.get("travel_styles"),
                    },
                    "destination": {"id": dest["destination_id"], "name": dest["name"], "tagline": dest.get("tagline", "")},
                    "active_trip_title": active_trip["title"] if active_trip else None,
                    "recent_history": compact_history,
                    "user_message": message,
                    "available_places": [
                        {
                            "place_id": p["place_id"],
                            "name": p["name"],
                            "category": p["category"],
                            "address": p["address"],
                            "rating": p["rating"],
                            "price_vnd": f"{p['price_min_vnd']}-{p['price_max_vnd']}",
                            "open": f"{p['opening_hours']['open']}-{p['opening_hours']['close']}",
                            "highlights": (p.get("highlights") or [])[:2],
                        }
                        for p in top_cands
                    ],
                },
                ensure_ascii=False,
            ),
            schema=CONCIERGE_SCHEMA,
        )

        suggested: list[dict[str, Any]] = []
        suggest_wizard = any(k in n for k in ("lap lich", "tao lich", "len ke hoach", "itinerary", "lich trinh"))

        if ai_json and ai_json.get("reply"):
            reply_text = ai_json["reply"]
            quick_replies = (ai_json.get("quick_replies") or [])[:4]
            suggest_wizard = suggest_wizard or bool(ai_json.get("suggest_trip_wizard"))
            cand_map = {p["place_id"]: p for p in top_cands}
            valid_ids = [pid for pid in (ai_json.get("suggested_place_ids") or []) if pid in cand_map]
            suggested = [cand_map[pid] for pid in valid_ids[:4]] or (top_cands[:3] if cat_hint else [])
        else:
            # Grounded deterministic synthesis
            if top_cands and (cat_hint or any(k in n for k in ("goi y", "tim", "o dau", "quan", "diem", "top"))):
                lines = [f"Dưới đây là một số gợi ý nổi bật tại **{dest['name']}**:"]
                for p in top_cands[:4]:
                    p_str = "Miễn phí" if p["price_max_vnd"] == 0 else f"{p['price_min_vnd'] // 1000}k–{p['price_max_vnd'] // 1000}k"
                    lines.append(f"- **{p['name']}** (★ {p['rating']} · {p_str} · {p['opening_hours']['open']}–{p['opening_hours']['close']})")
                reply_text = "\n".join(lines)
                suggested = top_cands[:4]
            else:
                highlights = ", ".join(dest.get("highlights") or [dest["name"]])
                reply_text = (
                    f"**{dest['name']}** — {dest.get('tagline', 'điểm đến du lịch hấp dẫn')}.\n\n"
                    f"Những trải nghiệm nổi bật gồm: {highlights}. "
                    "Bạn có thể hỏi mình tìm khách sạn, quán ăn ngon, kiểm tra thời tiết live, ghi nhanh chi tiêu hoặc mở trình lập lịch trình tự động!"
                )
                if top_cands:
                    suggested = top_cands[:3]

        if suggested:
            rich_cards.append({
                "type": "PLACE_LIST",
                "title": f"Gợi ý tại {dest['name']}",
                "places": [_place_card(p) for p in suggested],
            })
        if suggest_wizard:
            rich_cards.append({
                "type": "TRIP_WIZARD_CTA",
                "title": f"Lập lịch trình {dest['name']} thông minh",
                "subtitle": "Chọn số ngày, phương tiện, ngân sách — AI xếp tuyến hợp lý trong 10 giây",
                "destination_id": dest["destination_id"],
            })
        if not quick_replies:
            quick_replies = [
                f"Lập lịch trình {dest['name']} 3 ngày",
                f"Quán ăn ngon ở {dest['name']}",
                f"Thời tiết {dest['name']} tuần này",
            ]

    saved_msg = tstore.save_assistant_message(
        user_id,
        "assistant",
        reply_text,
        session_id=session_id,
        rich_cards=rich_cards,
        quick_replies=quick_replies[:4],
    )
    return {
        "message": saved_msg,
        "intent": intent,
        "destination": {"destination_id": dest["destination_id"], "name": dest["name"]},
    }


# ==================== UNIVERSAL SOCIAL REVIEW EXTRACTOR (v3) ====================


SOCIAL_EXTRACT_SCHEMA: dict[str, Any] = {
    "type": "object",
    "properties": {
        "name": {"type": "string"},
        "destination_name": {"type": "string"},
        "category": {"type": "string", "enum": ["STAY", "CAFE", "FOOD", "SIGHTSEEING"]},
        "address": {"type": "string"},
        "environment": {"type": "string", "enum": ["INDOOR", "OUTDOOR", "MIXED"]},
        "price_min_vnd": {"type": "integer"},
        "price_max_vnd": {"type": "integer"},
        "interests": {"type": "array", "items": {"type": "string"}},
        "highlights": {"type": "array", "items": {"type": "string"}},
        "tips": {"type": "string"},
        "recommended_time_slot": {"type": "string"},
    },
    "required": [
        "name", "destination_name", "category", "address", "environment",
        "price_min_vnd", "price_max_vnd", "interests", "highlights", "tips", "recommended_time_slot",
    ],
}


def extract_place_from_social_v3(
    user_id: str,
    raw_text: str,
    *,
    platform: str = "THREADS",
    destination_id: str | None = None,
) -> dict[str, Any]:
    text_clean = raw_text.strip()
    lower = text_clean.lower()

    # 1. Check if review matches an existing curated place
    for existing in tstore.load_curated_places(None, include_en_route=False):
        short = existing["name"].split("·")[0].split("—")[0].strip().lower()
        if len(short) >= 5 and short in lower:
            tstore.save_place_bookmark(user_id, existing["place_id"], destination_id=existing["destination_id"], place_snapshot=existing)
            return {
                "matched_existing": True,
                "place": existing,
                "recommended_time_slot": "Đã nhận diện trong danh mục và lưu vào mục Đã lưu",
                "summary": f"Đã nhận diện **{existing['name']}** ({existing['address']}) và lưu vào danh sách Yêu thích của bạn.",
            }

    dest = _detect_mentioned_destination(text_clean, destination_id or "dalat")
    ai_json = _call_gemini_json(
        system_instruction=(
            "Bạn là chuyên gia bóc tách thông tin địa điểm du lịch từ bài review mạng xã hội (Threads, TikTok, Facebook, Blog). "
            "Trích xuất tên địa điểm, thành phố/điểm đến, loại hình (STAY/CAFE/FOOD/SIGHTSEEING), địa chỉ, mức giá VND, không gian, điểm nổi bật và mẹo trải nghiệm."
        ),
        prompt=f"Nền tảng: {platform}\nGợi ý điểm đến hiện tại: {dest['name']}\nNội dung bài viết:\n{text_clean}",
        schema=SOCIAL_EXTRACT_SCHEMA,
    )

    if ai_json:
        extracted = ai_json
        detected_dest = _detect_mentioned_destination(extracted.get("destination_name") or "", dest["destination_id"])
    else:
        first_line = next((ln.strip(" -#•*\"") for ln in text_clean.splitlines() if ln.strip()), f"Địa điểm tại {dest['name']}")
        name = first_line[:70]
        if any(k in lower for k in ("homestay", "khách sạn", "hotel", "resort", "villa", "hostel")):
            cat, pmin, pmax, ints, slot = "STAY", 500_000, 1_000_000, ["stay", "chill"], "Check-in 14:00"
        elif any(k in lower for k in ("cà phê", "ca phe", "cafe", "coffee", "tiệm trà")):
            cat, pmin, pmax, ints, slot = "CAFE", 45_000, 85_000, ["coffee", "photo"], "Buổi sáng hoặc chiều 15:30"
        elif any(k in lower for k in ("lẩu", "bánh", "quán ăn", "nhà hàng", "nướng", "phở", "bún", "cơm", "hải sản")):
            cat, pmin, pmax, ints, slot = "FOOD", 50_000, 180_000, ["food"], "Bữa trưa hoặc tối"
        else:
            cat, pmin, pmax, ints, slot = "SIGHTSEEING", 0, 100_000, ["nature", "photo"], "Buổi sáng 08:30–11:00"

        k_prices = [int(m) * 1000 for m in re.findall(r"(\d{2,4})\s*k\b", lower)]
        if k_prices:
            pmin, pmax = min(k_prices), max(max(k_prices), min(k_prices) + 30_000)
        env = "INDOOR" if any(k in lower for k in ("trong nhà", "ấm cúng", "máy lạnh")) else (
            "OUTDOOR" if any(k in lower for k in ("ngoài trời", "biển", "đồi", "sân vườn")) else "MIXED"
        )
        extracted = {
            "name": name,
            "destination_name": dest["name"],
            "category": cat,
            "address": f"{dest['name']}, {dest.get('region', 'Việt Nam')}",
            "environment": env,
            "price_min_vnd": pmin,
            "price_max_vnd": pmax,
            "interests": ints,
            "highlights": [text_clean[:140] + ("…" if len(text_clean) > 140 else "")],
            "tips": f"Lưu từ bài viết {platform}; kiểm tra giờ mở cửa trước khi ghé.",
            "recommended_time_slot": slot,
        }
        detected_dest = dest

    # Geocode real coordinates via Nominatim around detected destination
    lat = float(detected_dest["center_lat"])
    lng = float(detected_dest["center_lng"])
    geo_hits = ext.search_places_global(
        f"{extracted['name']}, {detected_dest['name']}",
        lat=lat,
        lng=lng,
        country_codes="vn",
        limit=1,
    )
    if geo_hits:
        lat, lng = float(geo_hits[0]["lat"]), float(geo_hits[0]["lng"])
        if not extracted.get("address") or len(extracted["address"]) < 8:
            extracted["address"] = geo_hits[0]["address"]

    legacy_cat = "COFFEE" if extracted["category"] == "CAFE" else extracted["category"]
    saved_custom = legacy_store.save_custom_place(
        user_id,
        {
            "name": extracted["name"],
            "category": legacy_cat,
            "area": "CENTER",
            "address": extracted.get("address") or detected_dest["name"],
            "lat": lat,
            "lng": lng,
            "environment": extracted.get("environment") or "MIXED",
            "road_difficulty": "EASY",
            "price_min_vnd": int(extracted.get("price_min_vnd") or 0),
            "price_max_vnd": int(extracted.get("price_max_vnd") or 0),
            "interests": extracted.get("interests") or ["photo"],
            "social_highlights": extracted.get("highlights") or [],
            "solo_tips": extracted.get("tips") or "",
            "source_platform": platform.upper(),
            "raw_review_excerpt": text_clean[:300],
        },
    )
    norm_place = tstore._normalize_place(saved_custom, default_destination_id=detected_dest["destination_id"])
    tstore.save_place_bookmark(
        user_id,
        norm_place["place_id"],
        destination_id=detected_dest["destination_id"],
        collection_name=f"Review {platform.title()}",
        place_snapshot=norm_place,
    )
    return {
        "matched_existing": False,
        "place": norm_place,
        "recommended_time_slot": extracted.get("recommended_time_slot") or "Linh hoạt trong ngày",
        "summary": f"Đã trích xuất **{norm_place['name']}** ({detected_dest['name']}) và lưu vào mục Đã lưu của bạn.",
    }
