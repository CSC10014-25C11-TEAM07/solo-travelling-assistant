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

import copy
from datetime import date, timedelta
import json
import logging
import os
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
    """Strict deterministic parser ONLY for explicit past-tense expense logging commands.
    Questions like 'đi 3 ngày tốn 3 triệu có đủ không?' or 'quán nào dưới 200k?' MUST NOT match here.
    """
    n = _norm(message)
    if "?" in message or any(
        q in n
        for q in (
            "ngan sach", "du toan", "budget", "lap lich", "tao lich", "bao nhieu",
            "co du", "du khong", "khoang", "uoc tinh", "duoi ", "re hon", "tam ",
            "goi y", "tu van", "nen ", "co nen", "gia ve", "gia phong",
        )
    ):
        return None
    cues = (
        "vua an", "vua chi", "vua mua", "vua uong", "vua tra", "vua do xang", "vua di",
        "moi an", "moi chi", "moi mua", "moi uong", "moi tra", "moi do xang",
        "ghi chi tieu", "luu chi tieu", "them chi tieu", "ghi khoan chi",
        "da tra ", "da chi ", "hom nay tieu",
    )
    if not any(c in n for c in cues):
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


def _detect_category_hints(message: str) -> list[str]:
    """Return all relevant place categories mentioned in the query (strict intent matching)."""
    n = f" {_norm(message)} "
    cats: list[str] = []
    if any(k in n for k in ("tram sac", "sac xe", "vinfast", "cay xang", "do xang", "petrolimex", "sua xe", "va vo", "cuu ho")):
        cats.append("UTILITY")
    if any(k in n for k in ("tram dung", "dung chan", "nghi chan")):
        cats.append("EN_ROUTE_REST")
    if any(k in n for k in ("khach san", "homestay", "resort", "hotel", "luu tru", "cho o", "hostel", "villa")):
        cats.append("STAY")
    if any(k in n for k in ("ca phe", "cafe", "coffee", "tiem tra", "tra chieu", "tra sua", "quan tra", "uong nuoc", "ngoi chill")):
        cats.append("CAFE")
    if any(k in n for k in (
        "an gi", "quan an", "nha hang", "an sang", "an trua", "an toi", "an vat",
        "lau ", "nuong", "bbq", "hai san", "dac san", "am thuc", "do an", "mon an",
        "banh can", "banh uot", "banh mi", "chay", " pho ", " bun ", "com lam", "com nieu",
    )):
        cats.append("FOOD")
    if any(k in n for k in (
        "tham quan", "diem tham quan", "dia diem tham quan", "cho tham quan", "noi tham quan",
        "di choi", "khu du lich", "danh lam", "thang canh", "sightseeing", "attraction",
        "check in", "checkin", "chup anh", "ngam canh", "san may", "bai bien", "bien ",
        "thac ", "ho ", "chua ", "nha tho", "bao tang", "dinh ", "vuon hoa", "doi thong",
        "di tich", "cong vien", "lang hoa", "diem dep", "canh dep", "truot", "trai nghiem", "kham pha",
    )):
        cats.extend(["SIGHTSEEING", "EXPERIENCE"])
    return list(dict.fromkeys(cats))


def _detect_explicit_destination(message: str) -> dict[str, Any] | None:
    n = _norm(message)
    for dest in tstore.load_destinations():
        d_norm = _norm(dest["name"])
        if d_norm in n or dest["destination_id"] in n:
            return dict(dest)
    return None


def _parse_trip_generation_intent(
    message: str,
    default_dest_id: str | None,
    profile: dict[str, Any],
) -> dict[str, Any] | None:
    """Parse natural-language trip creation requests (e.g. 'Lập lịch trình Đà Lạt 4N3Đ, đi 1 mình, ngân sách 4 triệu').

    Returns None when the message is NOT a new-trip creation request (e.g. editing an existing trip or asking Q&A).
    """
    n = f" {_norm(message)} "

    # Never confuse existing-trip editing/Q&A with creating a brand new itinerary
    if any(
        k in n
        for k in (
            "lich trinh cua", "lich trinh hien", "tom tat lich", "doi lich", "doi diem",
            "doi dia diem", "dieu chinh lich", "chinh sua lich", "rut gon lich", "xoa lich",
            "hom nay di dau", "ngay mai di dau", "co du khong", "bao nhieu tien",
        )
    ):
        return None

    has_create_verb = any(
        k in n
        for k in (
            "lap lich", "tao lich", "len lich", "len ke hoach", "tao chuyen",
            "xep lich", "lap ke hoach", "goi y lich trinh", "build itinerary",
            "plan a trip", "plan trip", "create itinerary", "create trip",
        )
    )

    # Duration parsing: "4N3Đ", "4 ngày 3 đêm", "3 ngày", "cuối tuần", "trong ngày"
    days_count: int | None = None
    m_nd = re.search(r"\b(\d{1,2})\s*n\s*(\d{1,2})\s*d\b", n)
    m_days = re.search(r"\b(\d{1,2})\s*(?:ngay|days?)\b", n)
    if m_nd:
        days_count = max(1, min(14, int(m_nd.group(1))))
    elif m_days:
        days_count = max(1, min(14, int(m_days.group(1))))
    elif any(k in n for k in ("cuoi tuan", "weekend")):
        days_count = 2
    elif any(k in n for k in ("trong ngay", "di ve trong ngay", "1 ngay")):
        days_count = 1

    explicit_dest = _detect_explicit_destination(message)

    # Allow shorthand like "Lịch trình Đà Lạt 4N3Đ..." even without an explicit verb
    if not has_create_verb:
        if not ("lich trinh" in n and (days_count is not None or explicit_dest is not None)):
            return None

    # Travel group parsing
    explicit_group: str | None = None
    if any(k in n for k in ("1 minh", "mot minh", "solo", "di le")):
        explicit_group = "SOLO"
    elif any(k in n for k in ("cap doi", "2 nguoi", "hai nguoi", "nguoi yeu", "vo chong", "couple", "honeymoon")):
        explicit_group = "COUPLE"
    elif any(k in n for k in ("gia dinh", "bo me", "tre em", "con nho", "family", "ba me")):
        explicit_group = "FAMILY"
    elif any(k in n for k in ("nhom ban", "ban be", "hoi ban", "friends", "team")) or re.search(r"\b([3-9]|1[0-5])\s*nguoi\b", n):
        explicit_group = "FRIENDS"

    # Budget parsing: "4 triệu", "4.5tr", "4tr5", "4.000.000đ", "4000k"
    budget_vnd: int | None = None
    m_tr_split = re.search(r"\b(\d{1,2})\s*(?:trieu|tr)\s*(\d)\b", n)
    m_tr = re.search(r"\b(\d+(?:[.,]\d+)?)\s*(?:trieu|tr|cu)\b", n)
    m_k = re.search(r"\b(\d{3,5})\s*(?:k|nghin|ngan)\b", n)
    m_full = re.search(r"\b(\d{1,3}(?:[.,]\d{3}){2,})\s*(?:d|vnd|dong)?\b", n)
    if m_tr_split:
        cand_b = int(m_tr_split.group(1)) * 1_000_000 + int(m_tr_split.group(2)) * 100_000
    elif m_tr:
        cand_b = int(round(float(m_tr.group(1).replace(",", ".")) * 1_000_000))
    elif m_k:
        cand_b = int(m_k.group(1)) * 1_000
    elif m_full:
        cand_b = int(re.sub(r"[.,]", "", m_full.group(1)))
    else:
        cand_b = 0
    if 200_000 <= cand_b <= 500_000_000:
        budget_vnd = cand_b

    # Transport mode parsing
    explicit_transport: str | None = None
    if any(k in n for k in ("may bay", "flight", "di bay", "ve may bay")):
        explicit_transport = "FLIGHT"
    elif any(k in n for k in ("o to", "oto", "xe hoi", "tu lai", " car ")):
        explicit_transport = "CAR"
    elif any(k in n for k in ("xe may", "phuot", "motorbike")):
        explicit_transport = "MOTORBIKE"
    elif any(k in n for k in ("xe khach", "xe giuong nam", "limousine", " bus ")):
        explicit_transport = "BUS"
    elif any(k in n for k in ("tau hoa", "tau lua", " train ")):
        explicit_transport = "TRAIN"

    # Pace parsing
    explicit_pace: str | None = None
    if any(k in n for k in ("thong tha", "nhe nhang", "thu gian", "chill", "relaxed", "nghi duong")):
        explicit_pace = "RELAXED"
    elif any(k in n for k in ("day dac", "nhieu diem", "kham pha nhieu", "packed", "toi da")):
        explicit_pace = "PACKED"

    # Interests parsing
    parsed_interests: list[str] = []
    interest_cues = (
        ("cloud_hunting", ("san may", "binh minh")),
        ("nature", ("thien nhien", "rung thong", "thac", "ho ", "nui", "bien")),
        ("cafe", ("ca phe", "cafe", "coffee", "tiem tra")),
        ("food", ("am thuc", "an uong", "dac san", "quan ngon", "food tour")),
        ("checkin", ("chup anh", "check in", "checkin", "song ao")),
        ("culture", ("van hoa", "lich su", "kien truc", "bao tang", "chua", "di tich")),
        ("relax", ("thu gian", "nghi duong", "chill", "yen tinh")),
        ("nightlife", ("cho dem", "pho toi", "ve dem", "bar", "pub")),
    )
    for iid, cues in interest_cues:
        if any(c in n for c in cues):
            parsed_interests.append(iid)

    # Start date parsing (optional explicit YYYY-MM-DD or DD/MM)
    start_dt = date.today() + timedelta(days=1)
    m_iso = re.search(r"\b(20\d{2}-\d{2}-\d{2})\b", n)
    m_dm = re.search(r"\b(\d{1,2})/(\d{1,2})(?:/(20\d{2}))?\b", n)
    if m_iso:
        try:
            start_dt = date.fromisoformat(m_iso.group(1))
        except ValueError:
            pass
    elif m_dm:
        try:
            yr = int(m_dm.group(3)) if m_dm.group(3) else date.today().year
            cand_dt = date(yr, int(m_dm.group(2)), int(m_dm.group(1)))
            if cand_dt < date.today() and not m_dm.group(3):
                cand_dt = date(yr + 1, int(m_dm.group(2)), int(m_dm.group(1)))
            start_dt = cand_dt
        except ValueError:
            pass

    dest = explicit_dest or _detect_mentioned_destination(message, default_dest_id)
    eff_days = days_count if days_count is not None else 3
    end_dt = start_dt + timedelta(days=eff_days - 1)

    prof_styles = [
        ("cafe" if s == "coffee" else s)
        for s in (profile.get("travel_styles") or ["nature", "food", "cafe"])
    ]
    eff_interests = parsed_interests if parsed_interests else list(dict.fromkeys(prof_styles))[:5]
    eff_group = explicit_group or str(profile.get("default_group") or "SOLO")
    eff_transport = explicit_transport or str(profile.get("default_transport") or "LOCAL_ONLY")
    eff_pace = explicit_pace or str(profile.get("preferred_pace") or "BALANCED")

    # Auto-generate directly whenever the prompt gives concrete details (days, budget, group, or named destination)
    should_auto_generate = bool(
        days_count is not None
        or budget_vnd is not None
        or explicit_group is not None
        or explicit_dest is not None
    )

    return {
        "destination": dest,
        "days_count": eff_days,
        "nights": max(0, eff_days - 1),
        "start_date": start_dt,
        "end_date": end_dt,
        "travel_group": eff_group,
        "transport_mode": eff_transport,
        "pace": eff_pace,
        "budget_vnd": budget_vnd,
        "interests": eff_interests,
        "should_auto_generate": should_auto_generate,
        "prefill": {
            "destination_id": dest["destination_id"],
            "destination_name": dest["name"],
            "days_count": eff_days,
            "start_date": start_dt.isoformat(),
            "end_date": end_dt.isoformat(),
            "transport_mode": eff_transport,
            "travel_group": eff_group,
            "pace": eff_pace,
            "budget_vnd": budget_vnd,
            "interests": eff_interests,
        },
    }


def _detect_category_hint(message: str) -> str | None:
    cats = _detect_category_hints(message)
    return cats[0] if cats else None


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
        "action": {
            "type": "string",
            "enum": ["ANSWER", "PROPOSE_REPLAN", "LOG_EXPENSE", "SHOW_WEATHER", "SUGGEST_TRIP_WIZARD"],
        },
        "reply": {"type": "string"},
        "quick_replies": {"type": "array", "items": {"type": "string"}},
        "suggested_place_ids": {"type": "array", "items": {"type": "string"}},
        "suggest_trip_wizard": {"type": "boolean"},
        "include_weather_card": {"type": "boolean"},
        "replan": {
            "type": "object",
            "properties": {
                "day_number": {"type": "integer"},
                "scenario": {
                    "type": "string",
                    "enum": ["WEATHER_RAIN", "RUNNING_LATE", "LIGHTEN_DAY", "SWAP_PLACE", "NEARBY_ESSENTIAL", "FREEFORM_AI"],
                },
                "delay_minutes": {"type": "integer"},
                "target_item_hint": {"type": "string"},
                "replacement_place_name": {"type": "string"},
                "desired_category": {
                    "type": "string",
                    "enum": ["ANY", "SIGHTSEEING", "FOOD", "CAFE", "EXPERIENCE"],
                },
                "user_note": {"type": "string"},
            },
            "required": [
                "day_number",
                "scenario",
                "delay_minutes",
                "target_item_hint",
                "replacement_place_name",
                "desired_category",
                "user_note",
            ],
        },
        "expense": {
            "type": "object",
            "properties": {
                "amount_vnd": {"type": "integer"},
                "category": {
                    "type": "string",
                    "enum": ["FOOD", "STAY", "TRANSPORT", "ACTIVITIES", "SHOPPING", "OTHER"],
                },
                "title": {"type": "string"},
            },
            "required": ["amount_vnd", "category", "title"],
        },
    },
    "required": [
        "action",
        "reply",
        "quick_replies",
        "suggested_place_ids",
        "suggest_trip_wizard",
        "include_weather_card",
        "replan",
        "expense",
    ],
}


def _compact_active_trip_context(active_trip: dict[str, Any] | None) -> dict[str, Any] | None:
    if not active_trip:
        return None
    enriched = planner.enrich_trip(active_trip, include_weather=False)
    bsum = enriched.get("budget_summary") or {}
    stay = enriched.get("stay")
    return {
        "trip_id": enriched["trip_id"],
        "title": enriched["title"],
        "destination_name": enriched["destination_name"],
        "start_date": enriched["start_date"],
        "end_date": enriched["end_date"],
        "days_count": len(enriched.get("days") or []),
        "transport_mode": enriched.get("transport_mode"),
        "travel_group": enriched.get("travel_group"),
        "stay": {"name": stay["name"], "address": stay.get("address", "")} if stay else None,
        "budget": {
            "budget_vnd": bsum.get("budget_vnd"),
            "total_estimated_vnd": bsum.get("total_estimated_vnd"),
            "actual_spent_vnd": bsum.get("actual_spent_vnd"),
            "remaining_budget_vnd": bsum.get("remaining_budget_vnd"),
            "status": bsum.get("status"),
        },
        "days": [
            {
                "day_number": d["day_number"],
                "date": d["date"],
                "title": d["title"],
                "items": [
                    {
                        "order": idx + 1,
                        "time": f"{it['start_time']}–{it['end_time']}",
                        "title": it["title"],
                        "type": it["item_type"],
                        "status": it["status"],
                        "time_locked": bool(it.get("time_locked")),
                        "env": it.get("environment", "MIXED"),
                    }
                    for idx, it in enumerate(d.get("items") or [])
                    if it.get("status") != "SKIPPED"
                ],
            }
            for d in enriched.get("days") or []
        ],
    }


def _is_explicit_replan_command(normed: str, has_question_mark: bool) -> bool:
    """Fast-path ONLY for unmistakable direct schedule-editing commands (saves a duplicate LLM call)."""
    if has_question_mark and not any(k in normed for k in ("doi diem", "doi dia diem", "doi lich", "troi mua, doi")):
        return False
    return bool(
        re.search(r"\bdoi (?:dia )?diem\b", normed)
        or any(
            k in normed
            for k in (
                "troi mua, doi sang diem trong nha",
                "troi mua, doi lich",
                "doi sang diem trong nha",
                "doi lich ngay ",
                "dieu chinh lich ngay ",
                "rut gon lich ngay ",
                "ap dung phuong an",
                "ap dung vao lich",
            )
        )
    )


def _execute_replan_from_llm(
    *,
    user_id: str,
    trip: dict[str, Any],
    replan_spec: dict[str, Any],
    raw_message: str,
    recent_messages: list[dict[str, Any]],
) -> tuple[str, dict[str, Any] | None, list[str]]:
    days = trip.get("days") or []
    req_day = int(replan_spec.get("day_number") or 0)
    if not any(d["day_number"] == req_day for d in days):
        req_day = _default_replan_day_number(trip, _norm(raw_message), recent_messages) or 1
    day = next((d for d in days if d["day_number"] == req_day), None)
    if day is None:
        return "Chuyến đi hiện chưa có ngày lịch trình để điều chỉnh.", None, []

    scenario = str(replan_spec.get("scenario") or "FREEFORM_AI").upper()
    if scenario not in ("WEATHER_RAIN", "RUNNING_LATE", "LIGHTEN_DAY", "SWAP_PLACE", "NEARBY_ESSENTIAL", "FREEFORM_AI"):
        scenario = "FREEFORM_AI"
    delay_min = int(replan_spec.get("delay_minutes") or 0)
    target_hint = str(replan_spec.get("target_item_hint") or "").strip()
    rep_name = str(replan_spec.get("replacement_place_name") or "").strip()
    desired_cat = str(replan_spec.get("desired_category") or "ANY").upper()
    if desired_cat not in ("SIGHTSEEING", "FOOD", "CAFE", "EXPERIENCE"):
        desired_cat = ""
    note = str(replan_spec.get("user_note") or raw_message).strip()[:360]

    # If the user asked to swap a specific target to a specific named place, try exact/near catalog match first
    target_item = None
    if target_hint:
        hint_norm = _norm(target_hint)
        stops = [
            it for it in day["items"]
            if it["item_type"] not in ("TRANSPORT", "STAY", "NOTE")
            and it["status"] == "PLANNED"
            and not it.get("time_locked")
        ]
        m_ord = re.search(r"\b(\d+)\b", hint_norm)
        for st in stops:
            if hint_norm and (hint_norm in _norm(st["title"]) or _norm(st["title"]) in hint_norm):
                target_item = st
                break
        if target_item is None and m_ord:
            idx_num = int(m_ord.group(1))
            if 1 <= idx_num <= len(stops):
                target_item = stops[idx_num - 1]

    if target_item and rep_name and not _is_generic_category_phrase(_norm(rep_name)):
        return _chat_replan_preview(
            user_id,
            trip,
            _norm(f"doi diem {target_item['title']} sang {rep_name} ngay {req_day}"),
            raw_message=raw_message,
            recent_messages=recent_messages,
        )

    try:
        result = planner.propose_smart_replan(
            user_id=user_id,
            trip=trip,
            day_number=req_day,
            scenario=scenario,
            target_item_id=target_item["item_id"] if target_item else None,
            delay_minutes=min(180, max(15, delay_min)) if delay_min > 0 else 45,
            user_note=note,
            desired_category=desired_cat or None,
        )
    except ValueError as error:
        return str(error), None, []

    options = result.get("options") or []
    if not options:
        return "Mình chưa tìm được phương án phù hợp với giờ mở cửa và các điểm đã khóa.", None, []

    before = [
        it for it in day["items"]
        if it["status"] != "SKIPPED" and not planner.is_return_to_stay_item(it)
    ]
    before_rows = {it["item_id"]: (it["title"], it["start_time"], it["end_time"]) for it in before}

    def describe(entry):
        return f"{entry[1]}–{entry[2]} · {entry[0]}" if entry else "—"

    preview_options: list[dict[str, Any]] = []
    for opt in options[:3]:
        after = [
            it for it in opt["proposed_items"]
            if it["status"] != "SKIPPED" and not planner.is_return_to_stay_item(it)
        ]
        after_rows = {it["item_id"]: (it["title"], it["start_time"], it["end_time"]) for it in after}
        diffs = [
            (before_rows.get(iid), after_rows.get(iid))
            for iid in dict.fromkeys([*before_rows, *after_rows])
            if before_rows.get(iid) != after_rows.get(iid)
        ]
        if diffs:
            preview_options.append({
                "option_id": opt["option_id"],
                "badge": opt.get("badge") or "",
                "title": opt["title"],
                "summary": opt.get("summary") or "",
                "tradeoff": opt.get("tradeoff") or "",
                "changes": [{"before": describe(old), "after": describe(new)} for old, new in diffs],
            })
    if not preview_options:
        return "Phương án tính được giữ nguyên lịch ngày này. Bạn có thể nêu rõ hơn điểm muốn đổi nhé.", None, []

    proposal_id = tstore.save_replan_proposal(
        trip_id=trip["trip_id"], user_id=user_id, day_number=req_day,
        scenario=scenario, base_version=trip["version"], payload=result,
    )
    primary = preview_options[0]
    headline = str(result.get("headline") or f"Phương án điều chỉnh Ngày {req_day}").strip()
    advice = str(result.get("advice") or "").strip()
    parts = [f"**{headline}**"]
    if advice:
        parts.append(advice)
    if primary.get("summary"):
        parts.append(f"• {primary['summary']}")
    parts.append("Chọn phương án bên dưới và chạm **«Áp dụng phương án này»** để lưu vào lịch trình.")

    other_days = [d["day_number"] for d in days if d["day_number"] != req_day]
    q_replies = [f"Điều chỉnh lịch ngày {d}" for d in other_days[:2]] + ["Tóm tắt lịch trình hiện tại"]
    return "\n".join(parts), {
        "type": "REPLAN_PREVIEW",
        "title": primary["title"],
        "summary": primary.get("summary") or "",
        "tradeoff": primary.get("tradeoff") or "",
        "ai_engine": result.get("ai_engine"),
        "trip_id": trip["trip_id"],
        "proposal_id": proposal_id,
        "option_id": primary["option_id"],
        "day_number": req_day,
        "changes": primary["changes"],
        "options": preview_options,
    }, q_replies[:3]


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


def _is_generic_category_phrase(norm_phrase: str) -> bool:
    """Return True when a replacement phrase describes a category/attribute (e.g. 'mot dia diem tham quan',
    'quan ca phe view dep', 'cho trong nha') rather than a specific proper venue name.
    """
    cleaned = re.sub(r"\bngay\s+\d+\b", "", norm_phrase).strip(" .!?")
    if not cleaned:
        return True
    generic_prefixes = (
        "mot ", "1 ", "bat ky", "dia diem ", "diem ", "cho ", "noi ",
        "quan an ", "quan ca phe", "quan cafe", "tiem tra", "nha hang ",
    )
    req_cats, req_env = planner.detect_replan_preferences(cleaned)
    if cleaned in (
        "tham quan", "dia diem tham quan", "diem tham quan", "mot dia diem tham quan",
        "mot diem tham quan", "cho tham quan", "noi tham quan", "di choi",
        "quan an", "mot quan an", "nha hang", "quan ca phe", "mot quan ca phe",
        "quan cafe", "mot quan cafe", "ca phe", "cafe", "diem trong nha",
        "cho trong nha", "mot diem trong nha", "trong nha", "diem khac", "cho khac",
    ):
        return True
    if any(cleaned.startswith(p) for p in generic_prefixes) and (req_cats is not None or req_env is not None):
        return True
    return False


def _chat_replan_preview(
    user_id: str,
    trip: dict[str, Any],
    text: str,
    *,
    raw_message: str = "",
    recent_messages: list[dict[str, Any]] | None = None,
) -> tuple[str, dict[str, Any] | None, list[str]]:
    swap = re.search(r"\b(?:thay\s+)?doi\s+(?:dia\s+)?diem\b", text) is not None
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

    # Support all natural Vietnamese ordinal phrasings: "địa điểm số 2", "điểm thứ 2", "điểm 2", "số 2", "vị trí 2"
    ordinal = re.search(
        r"\b(?:dia\s+diem|diem|muc|vi\s+tri|hoat\s+dong)\s+(?:thu|so|#)?\s*(\d+)\b|\b(?:thu|so)\s+(\d+)\b",
        text,
    )
    ordinal_num = int(ordinal.group(1) or ordinal.group(2)) if ordinal else None
    delay = re.search(r"\b(\d+)\s*phut\b", text)
    target = None
    if swap:
        stops = [it for it in day["items"] if it["item_type"] not in ("TRANSPORT", "STAY", "NOTE") and it["status"] != "SKIPPED"]
        if ordinal_num is not None and 1 <= ordinal_num <= len(stops):
            target = stops[ordinal_num - 1]
        elif ordinal_num is None:
            old_name = re.split(r"\b(?:sang|thanh|bang)\b", text, maxsplit=1)[0]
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
        elif (
            len(recent_messages) >= 2
            and recent_messages[-1].get("role") == "assistant"
            and "Bạn muốn đổi điểm nào" in (recent_messages[-1].get("content") or "")
            and recent_messages[-2].get("role") == "user"
        ):
            # Preserve the category/attribute intent from the previous user message before clarification!
            recent_context = (recent_messages[-2].get("content") or "")[:240]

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
        replacement = re.search(r"\b(?:sang|thanh|bang)\s+(.+)$", text) if target else None
        rep_phrase = (
            re.sub(r"\bngay\s+\d+\b", "", replacement.group(1)).strip(" .!?")
            if replacement
            else ""
        )
        # Only attempt direct catalog swap when user named a specific venue (NOT a generic category like 'một địa điểm tham quan')
        if rep_phrase and not _is_generic_category_phrase(rep_phrase):
            name = rep_phrase
            candidates = tstore.query_places(
                user_id=user_id, destination_id=trip["destination_id"], q=name, limit=15
            )
            exact = [p for p in candidates if _norm(p["name"]) == name]
            matches = exact or [p for p in candidates if name in _norm(p["name"])]
            if not matches and name:
                tokens = [tok for tok in name.split() if len(tok) >= 2]
                if tokens:
                    matches = [p for p in candidates if all(tok in _norm(p["name"]) for tok in tokens)]
            if len(matches) == 1:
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
            elif len(matches) > 1:
                suggestions = ", ".join(p["name"] for p in matches[:3])
                return f"Có nhiều địa điểm khớp gần giống ({suggestions}). Bạn chọn tên cụ thể hơn nhé.", None, []
            else:
                # If no literal catalog venue matched (e.g. descriptive wish like 'sang quán view rừng thông'), let LLM ADAPT propose best options!
                result = planner.propose_smart_replan(
                    user_id=user_id, trip=trip, day_number=day_number, scenario=scenario,
                    target_item_id=target["item_id"] if target else None,
                    delay_minutes=min(180, max(15, int(delay.group(1)))) if delay else 45,
                    user_note=combined_note,
                )
        else:
            result = planner.propose_smart_replan(
                user_id=user_id, trip=trip, day_number=day_number, scenario=scenario,
                target_item_id=target["item_id"] if target else None,
                delay_minutes=min(180, max(15, int(delay.group(1)))) if delay else 45,
                user_note=combined_note,
            )
    except ValueError as error:
        return str(error), None, []
    options = result["options"]
    if not options:
        return "Mình chưa tìm được phương án phù hợp với giờ mở cửa và các điểm đã khóa.", None, []

    before = [
        it for it in day["items"]
        if it["status"] != "SKIPPED" and not planner.is_return_to_stay_item(it)
    ]
    before_rows = {it["item_id"]: (it["title"], it["start_time"], it["end_time"]) for it in before}

    def describe(entry):
        return f"{entry[1]}–{entry[2]} · {entry[0]}" if entry else "—"

    def compute_changes(opt_items: list[dict[str, Any]]) -> list[dict[str, str]]:
        after = [
            it for it in opt_items
            if it["status"] != "SKIPPED" and not planner.is_return_to_stay_item(it)
        ]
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
            live_hosp = ext.fetch_overpass_pois(ref_lat, ref_lng, kind="HOSPITAL", destination_id=dest["destination_id"], radius_m=8000, limit=3)
            if live_hosp:
                tstore.cache_discovered_places(live_hosp)
            hospitals.extend(live_hosp)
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

    # 3. Unmistakable direct replan commands (single LLM ADAPT call, avoids wasted router call)
    elif active_trip and (follow_up or _is_explicit_replan_command(n, "?" in message)):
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

    # 4. Unmistakable past-tense expense logging commands (fast DB write, zero wasted LLM tokens)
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

    # 4b. Direct AI Itinerary Generation from specific natural-language prompts
    elif (trip_spec := _parse_trip_generation_intent(message, default_dest, profile)) is not None:
        dest = trip_spec["destination"]
        if trip_spec["should_auto_generate"]:
            intent = "TRIP_GENERATED"
            generated = planner.generate_realistic_trip(
                user_id=user_id,
                destination=dest,
                start_date=trip_spec["start_date"],
                end_date=trip_spec["end_date"],
                transport_mode=trip_spec["transport_mode"],
                travel_group=trip_spec["travel_group"],
                pace=trip_spec["pace"],
                interests=trip_spec["interests"],
                budget_vnd=trip_spec["budget_vnd"],
                ai_suggested_budget=(trip_spec["budget_vnd"] is None),
            )
            saved_trip = tstore.create_trip(
                user_id,
                trip_meta=generated["trip_meta"],
                days=generated["days"],
                bookings=generated["bookings"],
                checklist=generated["checklist"],
                set_active=True,
            )
            enriched_trip = planner.enrich_trip(saved_trip, include_weather=False)
            bsum = enriched_trip.get("budget_summary") or {}
            total_est = int(bsum.get("total_estimated_vnd") or 0)
            total_stops = sum(
                1
                for d in enriched_trip.get("days") or []
                for it in d.get("items") or []
                if it.get("status") != "SKIPPED" and not planner.is_return_to_stay_item(it)
            )
            group_vi = {
                "SOLO": "Đi 1 mình",
                "COUPLE": "Cặp đôi",
                "FRIENDS": "Nhóm bạn",
                "FAMILY": "Gia đình",
            }.get(trip_spec["travel_group"], "Tự túc")
            duration_label = (
                f"{trip_spec['days_count']}N{trip_spec['nights']}Đ"
                if trip_spec["nights"] > 0
                else "Trong ngày"
            )
            budget_line = (
                f"Ngân sách mục tiêu: **{trip_spec['budget_vnd']:,}đ** · Dự toán: **{total_est:,}đ**".replace(",", ".")
                if trip_spec["budget_vnd"]
                else f"Dự toán AI tối ưu: **{total_est:,}đ**".replace(",", ".")
            )
            day_lines: list[str] = []
            for d in (enriched_trip.get("days") or [])[:5]:
                highlights = [
                    it["title"]
                    for it in d.get("items") or []
                    if it.get("item_type") not in ("STAY", "TRANSPORT", "NOTE") and it.get("status") != "SKIPPED"
                ][:3]
                if highlights:
                    day_lines.append(f"• **Ngày {d['day_number']}**: {', '.join(highlights)}")
                else:
                    day_lines.append(f"• **Ngày {d['day_number']}**: {d.get('title') or dest['name']}")

            reply_text = "\n".join([
                f"Mình đã lập xong lịch trình **{enriched_trip['title']}** ({duration_label} · {group_vi}) và lưu sẵn vào mục **Lịch trình** của bạn!",
                budget_line,
                "",
                *day_lines,
                "",
                "Chạm **«Xem lịch trình ngay»** bên dưới để mở chi tiết từng khung giờ hoặc bấm **«Tùy chỉnh thông số»** nếu bạn muốn đổi ngày, nơi ở hay điểm mong muốn.",
            ])
            rich_cards.append({
                "type": "TRIP_GENERATED",
                "trip_id": enriched_trip["trip_id"],
                "title": enriched_trip["title"],
                "destination_id": dest["destination_id"],
                "destination_name": dest["name"],
                "days_count": trip_spec["days_count"],
                "nights": trip_spec["nights"],
                "start_date": trip_spec["start_date"].isoformat(),
                "end_date": trip_spec["end_date"].isoformat(),
                "travel_group": trip_spec["travel_group"],
                "transport_mode": trip_spec["transport_mode"],
                "budget_vnd": trip_spec["budget_vnd"],
                "estimated_total_vnd": total_est,
                "stops_count": total_stops,
                "summary": enriched_trip.get("ai_summary") or "",
                "prefill": trip_spec["prefill"],
            })
            quick_replies = [
                f"Thời tiết {dest['name']} tuần này",
                "Trời mưa, đổi lịch ngày 1 sang điểm trong nhà",
                f"Quán ăn ngon ở {dest['name']}",
            ]
        else:
            intent = "TRIP_WIZARD_PREFILL"
            reply_text = (
                f"Mình đã chuẩn bị sẵn trình tạo lịch trình cho **{dest['name']}** với thói quen từ hồ sơ của bạn. "
                "Chạm nút bên dưới để chọn ngày đi, ngân sách và điểm yêu thích nhé!"
            )
            rich_cards.append({
                "type": "TRIP_WIZARD_CTA",
                "title": f"Lập lịch trình {dest['name']} thông minh",
                "subtitle": "Đã điền sẵn phương tiện, nhóm đi & phong cách từ hồ sơ của bạn",
                "destination_id": dest["destination_id"],
                "prefill": trip_spec["prefill"],
            })
            quick_replies = [
                f"Lập lịch trình {dest['name']} 3N2Đ, đi 1 mình, ngân sách 3 triệu",
                f"Lập lịch trình {dest['name']} 4N3Đ, cặp đôi, ngân sách 6 triệu",
            ]

    # 5. Unified LLM-First Concierge (sees full active trip, live weather, multi-category places & history;
    #    decides intelligently between answering, proposing schedule replan, logging expenses, showing weather,
    #    or opening trip wizard. Deterministic synthesis runs ONLY if LLM is offline/unavailable.)
    else:
        cat_hints = _detect_category_hints(message)
        cat_hint = cat_hints[0] if len(cat_hints) == 1 else None
        corridor_q = _is_corridor_query(n)
        indoor_only = "INDOOR" if any(k in n for k in ("trong nha", "tru mua", "co mai che")) else None
        wants_weather = any(
            k in n
            for k in ("thoi tiet", "nhiet do", "co mua", "du bao", "lanh", "nang", "mac gi", "ao am", "troi mua", "mua khong")
        )
        weather_data = (
            ext.fetch_destination_weather(float(dest["center_lat"]), float(dest["center_lng"]), dest["name"], days=4)
            if wants_weather
            else None
        )

        # Gather grounded places across ALL detected categories (multi-category queries never drop FOOD for CAFE!)
        candidates: list[dict[str, Any]] = []
        seen_cids: set[str] = set()
        query_cats: list[str | None] = list(cat_hints[:3]) if cat_hints else [None]
        for qc in query_cats:
            batch = tstore.query_places(
                user_id=user_id,
                destination_id=dest["destination_id"],
                category=qc,
                environment=indoor_only,
                lat=current_lat,
                lng=current_lng,
                sort="distance" if (corridor_q and current_lat is not None and current_lng is not None) else "recommended",
                include_en_route=corridor_q,
                limit=1000 if corridor_q else (16 if len(query_cats) > 1 else 28),
            )
            for p in batch:
                if p["place_id"] not in seen_cids:
                    seen_cids.add(p["place_id"])
                    candidates.append(p)

        # Keep corridor queries focused on EN_ROUTE stops when available
        if corridor_q and candidates:
            corridor_only = [p for p in candidates if p.get("area") == "EN_ROUTE"]
            if corridor_only:
                candidates = corridor_only
        # Filter utility subtype precisely when user asks for EV charging, petrol, or vehicle repair
        if corridor_q and "UTILITY" in cat_hints and candidates:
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
        # Enforce strict category alignment whenever the user's intent specifies explicit categories
        allowed_cats = set(cat_hints) if cat_hints else None
        if allowed_cats:
            candidates = [p for p in candidates if p.get("category") in allowed_cats]

        # If non-curated city (e.g. Đà Nẵng, Phú Quốc, Hà Nội), enrich with live OSM POIs
        if not candidates:
            candidates = ext.fetch_overpass_pois(
                float(dest["center_lat"]),
                float(dest["center_lng"]),
                kind=cat_hint or ("SIGHTSEEING" if (allowed_cats and "SIGHTSEEING" in allowed_cats) else "SIGHTSEEING"),
                destination_id=dest["destination_id"],
                radius_m=6000,
                limit=8,
            )
            if candidates:
                tstore.cache_discovered_places(candidates)
            if allowed_cats:
                candidates = [p for p in candidates if p.get("category") in allowed_cats]

        # Rank candidates by keyword overlap + rating
        tokens = [t for t in re.findall(r"[a-z0-9]+", n) if len(t) >= 3]
        if tokens and candidates:
            def _kw_score(p: dict[str, Any]) -> tuple[int, float]:
                blob = _norm(f"{p['name']} {p['address']} {' '.join(p.get('interests') or [])} {' '.join(p.get('highlights') or [])} {p.get('tips', '')}")
                hits = sum(1 for tok in tokens if tok in blob)
                return hits, float(p.get("rating", 4.5))
            candidates.sort(key=_kw_score, reverse=True)

        top_cands = candidates[:10]
        history = tstore.list_assistant_messages(user_id, session_id=session_id, limit=8)
        compact_history = [{"role": m["role"], "content": m["content"][:320]} for m in history[:-1]]
        trip_snapshot = _compact_active_trip_context(active_trip)

        ai_json = _call_gemini_json(
            system_instruction=(
                "Bạn là Trợ lý Du lịch AI toàn năng của ứng dụng Solo Travelling, chuyên tư vấn du lịch tự túc, đánh giá & chỉnh sửa lịch trình, theo dõi chi tiêu và giải đáp mọi thắc mắc thực tế.\n\n"
                "NGUYÊN TẮC BẮT BUỘC:\n"
                "1. Đọc kỹ `user_message`, `recent_history`, `active_trip` (toàn bộ lịch từng ngày + khách sạn + ngân sách), `live_weather` (nếu có) và `available_places` để trả lời ĐÚNG TRỌNG TÂM câu hỏi người dùng bằng tiếng Việt tự nhiên, súc tích, không sáo rỗng.\n"
                "2. KHÔNG bao giờ từ chối điểm đến ngoài Đà Lạt. Chỉ dùng dữ liệu thật từ `active_trip`, `live_weather` và `available_places`; không bịa tên điểm hoặc số liệu không có căn cứ. KHÔNG dùng từ kỹ thuật như 'trong danh sách', 'available_places', 'JSON', 'schema'.\n"
                "3. TUÂN THỦ CHẶT DANH MỤC ĐỊA ĐIỂM: `SIGHTSEEING`/`EXPERIENCE` = tham quan, đi chơi, check-in, ngắm cảnh, thác, hồ, bảo tàng; `CAFE` = cà phê, tiệm trà; `FOOD` = quán ăn, nhà hàng, đặc sản; `STAY` = khách sạn, homestay. Nếu người dùng muốn đi **tham quan**, TUYỆT ĐỐI chỉ gợi ý `SIGHTSEEING`/`EXPERIENCE`, KHÔNG gợi ý quán ăn hay cà phê (và ngược lại cho các danh mục khác).\n"
                "4. Chọn `action` chính xác theo ý định thật của người dùng:\n"
                "   - `PROPOSE_REPLAN`: CHỈ khi `active_trip != null` VÀ người dùng thực sự muốn thay đổi/điều chỉnh/bỏ bớt/đổi giờ/đổi địa điểm/tránh mưa trong lịch trình hiện tại. Điền đúng `replan` (`day_number`, `scenario`, `delay_minutes`, `target_item_hint`, `replacement_place_name`, `desired_category`, `user_note`). Nếu người dùng muốn đổi sang 1 loại hình cụ thể (VD: tham quan -> `SIGHTSEEING`, cà phê -> `CAFE`, ăn uống -> `FOOD`), BẮT BUỘC điền đúng `desired_category`!\n"
                "   - `LOG_EXPENSE`: CHỈ khi người dùng báo một khoản chi ĐÃ CHI thực tế (VD: 'sáng nay ăn phở 70k'). TUYỆT ĐỐI KHÔNG chọn `LOG_EXPENSE` cho câu hỏi dự toán/ngân sách/giá cả ('đi 3 ngày tốn 3 triệu có đủ không?').\n"
                "   - `SHOW_WEATHER`: khi câu hỏi liên quan thời tiết/mưa nắng/trang phục và `live_weather != null` (kèm bật `include_weather_card: true` và trả lời trực tiếp câu hỏi phụ như nên mặc gì, ăn gì).\n"
                "   - `SUGGEST_TRIP_WIZARD`: khi người dùng muốn tạo lịch trình mới (bật `suggest_trip_wizard: true`).\n"
                "   - `ANSWER`: cho tất cả câu hỏi tư vấn, nhận xét lịch trình, hỏi đáp ngày 1/2/3, tìm địa điểm, ăn uống, ngân sách.\n"
                "5. Khi không dùng `replan`, để `day_number: 0, scenario: 'FREEFORM_AI', delay_minutes: 0, target_item_hint: '', replacement_place_name: '', desired_category: 'ANY', user_note: ''`. Khi không dùng `expense`, để `amount_vnd: 0, category: 'OTHER', title: ''`.\n"
                "6. Nếu gợi ý địa điểm từ `available_places`, đưa đúng `place_id` vào `suggested_place_ids` (tối đa 4) đúng danh mục người dùng yêu cầu. Chỉ đề xuất `quick_replies` (2–3 câu) bám sát ngữ cảnh hiện tại và thực thi được ngay; không gợi ý 'Ngày 2' nếu chuyến đi chỉ có 1 ngày."
            ),
            prompt=json.dumps(
                {
                    "traveler_profile": {
                        "default_transport": profile.get("default_transport"),
                        "default_group": profile.get("default_group"),
                        "budget_tier": profile.get("budget_tier"),
                        "travel_styles": profile.get("travel_styles"),
                        "dietary_notes": profile.get("dietary_notes") or "",
                    },
                    "destination": {"id": dest["destination_id"], "name": dest["name"], "tagline": dest.get("tagline", "")},
                    "active_trip": trip_snapshot,
                    "live_weather": weather_data,
                    "recent_history": compact_history,
                    "user_message": message,
                    "available_places": [
                        {
                            "place_id": p["place_id"],
                            "name": p["name"],
                            "category": p["category"],
                            "env": p.get("environment", "MIXED"),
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
        suggest_wizard = any(k in n for k in ("lap lich", "tao lich", "len ke hoach", "itinerary"))

        if ai_json and ai_json.get("reply"):
            action = str(ai_json.get("action") or "ANSWER").upper()
            reply_text = str(ai_json["reply"]).strip()
            quick_replies = [str(q).strip() for q in (ai_json.get("quick_replies") or []) if str(q).strip()][:4]
            suggest_wizard = suggest_wizard or bool(ai_json.get("suggest_trip_wizard")) or action == "SUGGEST_TRIP_WIZARD"

            if action == "PROPOSE_REPLAN" and active_trip:
                intent = "SMART_REPLAN"
                replan_reply, replan_card, replan_q = _execute_replan_from_llm(
                    user_id=user_id,
                    trip=active_trip,
                    replan_spec=ai_json.get("replan") or {},
                    raw_message=message,
                    recent_messages=recent_msgs[:-1],
                )
                if replan_card:
                    reply_text = replan_reply
                    rich_cards.append(replan_card)
                    if not quick_replies:
                        quick_replies = replan_q
                elif replan_reply and not reply_text:
                    reply_text = replan_reply
            elif action == "LOG_EXPENSE":
                exp_spec = ai_json.get("expense") or {}
                exp_amount = int(exp_spec.get("amount_vnd") or 0)
                if 1_000 <= exp_amount <= 100_000_000:
                    intent = "EXPENSE_LOG"
                    exp_cat = str(exp_spec.get("category") or "OTHER").upper()
                    if exp_cat not in ("FOOD", "STAY", "TRANSPORT", "ACTIVITIES", "SHOPPING", "OTHER"):
                        exp_cat = "OTHER"
                    exp_title = str(exp_spec.get("title") or "Chi tiêu").strip()[:120]
                    if active_trip:
                        entry = tstore.add_expense(
                            active_trip["trip_id"],
                            user_id,
                            {"amount_vnd": exp_amount, "category": exp_cat, "title": exp_title, "note": message.strip()[:240]},
                        )
                        reloaded = tstore.load_trip(active_trip["trip_id"], user_id)
                        enriched = planner.enrich_trip(reloaded, include_weather=False) if reloaded else None
                        bsum = (enriched or {}).get("budget_summary") or {}
                        spent = int(bsum.get("actual_spent_vnd") or exp_amount)
                        cap = bsum.get("budget_vnd")
                        rich_cards.append({
                            "type": "EXPENSE_LOGGED",
                            "title": f"Đã ghi {exp_amount:,}đ · {exp_title}".replace(",", "."),
                            "total_spent_vnd": spent,
                            "budget_vnd": cap,
                            "entry": entry,
                        })
                    else:
                        suggest_wizard = True
            elif action == "SHOW_WEATHER" or ai_json.get("include_weather_card"):
                intent = "WEATHER"
                if weather_data is None:
                    weather_data = ext.fetch_destination_weather(
                        float(dest["center_lat"]), float(dest["center_lng"]), dest["name"], days=4
                    )
                rich_cards.append({"type": "WEATHER_CARD", "weather": weather_data})

            cand_map = {p["place_id"]: p for p in top_cands}
            valid_ids = [
                pid
                for pid in (ai_json.get("suggested_place_ids") or [])
                if pid in cand_map and (not allowed_cats or cand_map[pid].get("category") in allowed_cats)
            ]
            suggested = [cand_map[pid] for pid in valid_ids[:4]]
            if not suggested and allowed_cats and top_cands and action == "ANSWER":
                suggested = [p for p in top_cands if p.get("category") in allowed_cats][:4]
        else:
            # Grounded deterministic fallback ONLY when LLM is offline or unreachable
            if wants_weather:
                intent = "WEATHER"
                if weather_data is None:
                    weather_data = ext.fetch_destination_weather(
                        float(dest["center_lat"]), float(dest["center_lng"]), dest["name"], days=4
                    )
                lines = [
                    f"**Thời tiết tại {dest['name']}**",
                    f"- Hiện tại: **{weather_data['current_temp_c']}°C** · {weather_data['condition']} (khả năng mưa {weather_data['rain_prob_pct']}%)",
                    f"- Lời khuyên: {weather_data['advisory']}",
                ]
                for d in weather_data.get("daily", [])[:3]:
                    lines.append(f"- `{d['date']}`: {d['temp_min_c']}–{d['temp_max_c']}°C · {d['condition']} (mưa {d['rain_prob_pct']}%)")
                reply_text = "\n".join(lines)
                rich_cards.append({"type": "WEATHER_CARD", "weather": weather_data})
                quick_replies = [f"Quán cà phê trong nhà ở {dest['name']}", f"Lập lịch trình {dest['name']}"]
            elif active_trip and any(
                k in n for k in ("lich trinh cua", "lich trinh hien", "chuyen di cua", "tong chi tieu", "da chi bao nhieu", "hom nay di dau", "diem tiep theo")
            ):
                intent = "TRIP_QA"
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
                    lines = [
                        f"**{enriched['title']}** ({enriched['start_date']} → {enriched['end_date']})",
                        f"- Điểm đến: **{enriched['destination_name']}** · {len(enriched['days'])} ngày",
                        f"- Đã chi: **{bsum['actual_spent_vnd']:,}đ** / Dự toán **{bsum['total_estimated_vnd']:,}đ**".replace(",", "."),
                    ]
                    reply_text = "\n".join(lines)
                quick_replies = ["Trời mưa, đổi sang điểm trong nhà", "Tổng chi tiêu hiện tại"]
            elif top_cands and (cat_hints or any(k in n for k in ("goi y", "tim", "o dau", "quan", "diem", "top"))):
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
                "prefill": {
                    "destination_id": dest["destination_id"],
                    "destination_name": dest["name"],
                    "transport_mode": str(profile.get("default_transport") or "LOCAL_ONLY"),
                    "travel_group": str(profile.get("default_group") or "SOLO"),
                    "pace": str(profile.get("preferred_pace") or "BALANCED"),
                    "interests": [
                        ("cafe" if s == "coffee" else s)
                        for s in (profile.get("travel_styles") or ["nature", "food", "cafe"])
                    ][:5],
                },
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

    # 1. Run LLM extraction first so a review saying "quán mới gần Chợ Đà Lạt" extracts the reviewed place, not the landmark
    dest = _detect_mentioned_destination(text_clean, destination_id or "dalat")
    ai_json = _call_gemini_json(
        system_instruction=(
            "Bạn là chuyên gia bóc tách thông tin địa điểm du lịch từ bài review mạng xã hội (Threads, TikTok, Facebook, Blog). "
            "Trích xuất đúng TÊN ĐỊA ĐIỂM ĐƯỢC REVIEW (không lấy nhầm địa danh chỉ mốc đường kiểu 'gần Chợ Đà Lạt'), thành phố/điểm đến, loại hình (STAY/CAFE/FOOD/SIGHTSEEING), địa chỉ, mức giá VND, không gian, điểm nổi bật và mẹo trải nghiệm."
        ),
        prompt=f"Nền tảng: {platform}\nGợi ý điểm đến hiện tại: {dest['name']}\nNội dung bài viết:\n{text_clean}",
        schema=SOCIAL_EXTRACT_SCHEMA,
    )

    curated_places = tstore.load_curated_places(None, include_en_route=False)
    if ai_json and ai_json.get("name"):
        ext_name_norm = _norm(str(ai_json["name"]))
        for existing in curated_places:
            short = _norm(existing["name"].split("·")[0].split("—")[0])
            if len(short) >= 4 and (short == ext_name_norm or (len(ext_name_norm) >= 5 and (short in ext_name_norm or ext_name_norm in short))):
                tstore.save_place_bookmark(user_id, existing["place_id"], destination_id=existing["destination_id"], place_snapshot=existing)
                return {
                    "matched_existing": True,
                    "place": existing,
                    "recommended_time_slot": "Đã nhận diện trong danh mục và lưu vào mục Đã lưu",
                    "summary": f"Đã nhận diện **{existing['name']}** ({existing['address']}) và lưu vào danh sách Yêu thích của bạn.",
                }
        extracted = ai_json
        detected_dest = _detect_mentioned_destination(extracted.get("destination_name") or "", dest["destination_id"])
    else:
        for existing in curated_places:
            short = existing["name"].split("·")[0].split("—")[0].strip().lower()
            if len(short) >= 5 and short in lower:
                tstore.save_place_bookmark(user_id, existing["place_id"], destination_id=existing["destination_id"], place_snapshot=existing)
                return {
                    "matched_existing": True,
                    "place": existing,
                    "recommended_time_slot": "Đã nhận diện trong danh mục và lưu vào mục Đã lưu",
                    "summary": f"Đã nhận diện **{existing['name']}** ({existing['address']}) và lưu vào danh sách Yêu thích của bạn.",
                }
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


def _deterministic_trip_memoir_vi(
    trip: dict[str, Any],
    visited_items: list[dict[str, Any]],
    verification: dict[str, Any],
    *,
    highlight_title: str = "",
    reflection_note: str = "",
) -> str:
    dest_name = str(trip.get("destination_name") or "điểm đến").strip()
    days_count = max(1, len(trip.get("days") or []))
    visited_count = len(visited_items)
    gps_count = int(verification.get("gps_verified_stops_count") or 0)
    dist_km = float(verification.get("verified_distance_km") or 0.0)
    persona = str(verification.get("persona_title_vi") or "").strip()
    spent = int(verification.get("actual_spent_vnd") or 0)

    if visited_count == 0:
        return (
            f"Chuyến đi {days_count} ngày tại {dest_name} ({trip.get('start_date')} – {trip.get('end_date')}) "
            f"đã được lưu vào Kho Kỷ niệm cá nhân của bạn."
        )

    sample_names = [str(it.get("title") or "").strip() for it in visited_items[:3] if it.get("title")]
    if highlight_title and highlight_title not in sample_names:
        sample_names = [highlight_title, *sample_names[:2]]
    places_phrase = ", ".join(sample_names)

    sentences: list[str] = [
        f"Khép lại hành trình {days_count} ngày tại {dest_name}, bạn đã trực tiếp ghé thăm {visited_count} điểm dừng đáng nhớ như {places_phrase}."
    ]
    if gps_count > 0:
        km_clause = f" qua khoảng {dist_km:.1f} km di chuyển" if dist_km >= 0.5 else ""
        sentences.append(
            f"Hành trình{km_clause} mang đậm dấu ấn của «{persona or 'Nhà Lữ Hành'}»."
        )
    elif persona:
        sentences.append(f"Nhịp đi lần này ghi dấu phong cách «{persona}» đầy tự do và chủ động.")

    if highlight_title:
        sentences.append(f"Khoảnh khắc đọng lại sâu sắc nhất là điểm dừng tại {highlight_title}.")
    elif spent > 0:
        sentences.append(f"Tổng chi tiêu thực tế được ghi nhận gọn gàng ở mức {spent:,}đ.".replace(",", "."))

    if reflection_note.strip():
        clean_note = " ".join(reflection_note.strip().split())[:140]
        sentences.append(f"Ghi chú khép lại chuyến đi: “{clean_note}”.")

    return " ".join(sentences[:4])


def generate_trip_memoir_vi(
    trip: dict[str, Any],
    verification: dict[str, Any],
    checkins: list[dict[str, Any]],
    *,
    highlight_item_id: str | None = None,
    reflection_note: str = "",
    use_llm: bool = True,
) -> str:
    """Generate a grounded 3-4 sentence Vietnamese editorial trip memoir strictly from VISITED stops."""
    visited_items: list[dict[str, Any]] = []
    skipped_or_unvisited_titles: list[str] = []
    highlight_title = ""

    for day in trip.get("days") or []:
        for it in day.get("items") or []:
            if it.get("item_id") == highlight_item_id:
                highlight_title = str(it.get("title") or "").strip()
            if str(it.get("status") or "").upper() == "VISITED":
                visited_items.append({
                    "day_number": day.get("day_number"),
                    "title": it.get("title"),
                    "item_type": it.get("item_type"),
                    "start_time": it.get("start_time"),
                })
            elif it.get("title"):
                skipped_or_unvisited_titles.append(str(it["title"]).strip())

    fallback = _deterministic_trip_memoir_vi(
        trip,
        visited_items,
        verification,
        highlight_title=highlight_title,
        reflection_note=reflection_note,
    )

    if not use_llm or not visited_items or llm_client.active_ai_config_summary().get("primary") == "fallback":
        return fallback

    checkin_notes = [
        {"item_id": c.get("item_id"), "mood": c.get("mood"), "note": c.get("note")}
        for c in checkins
        if c.get("note") or c.get("mood")
    ][:8]

    prompt_payload = {
        "destination_name": trip.get("destination_name"),
        "title": trip.get("title"),
        "start_date": trip.get("start_date"),
        "end_date": trip.get("end_date"),
        "travel_group": trip.get("travel_group"),
        "persona_title_vi": verification.get("persona_title_vi"),
        "verification_tier": verification.get("verification_tier"),
        "verified_distance_km": verification.get("verified_distance_km"),
        "actual_spent_vnd": verification.get("actual_spent_vnd"),
        "estimated_total_vnd": verification.get("estimated_total_vnd"),
        "highlight_stop": highlight_title,
        "reflection_note": reflection_note.strip()[:260],
        "visited_stops_only": visited_items[:20],
        "checkin_notes": checkin_notes,
    }

    schema = {
        "type": "object",
        "properties": {
            "memoir_vi": {"type": "string"},
        },
        "required": ["memoir_vi"],
        "additionalProperties": False,
    }

    system_instruction = (
        "Bạn là biên tập viên du lịch cao cấp viết đoạn tóm tắt kỷ niệm hành trình bằng tiếng Việt tự nhiên, tinh tế, ấm áp. "
        "QUY TẮC TUYỆT ĐỐI: "
        "1) Viết đúng 3–4 câu ngắn gọn (tối đa 480 ký tự), không dùng markdown hay gạch đầu dòng. "
        "2) CHỈ ĐƯỢC nhắc tên các địa điểm nằm trong danh sách `visited_stops_only`. TUYỆT ĐỐI KHÔNG bịa thêm địa điểm khác. "
        "3) Trung thực với số liệu chi tiêu và cảm nhận của người dùng."
    )

    try:
        parsed, _ = llm_client.call_structured_json(
            schema_name="trip_memoir_vi",
            developer_prompt=system_instruction,
            user_prompt=json.dumps(prompt_payload, ensure_ascii=False),
            schema=schema,
            reasoning_effort="low",
            timeout=8.0,
            max_output_tokens=420,
        )
        memoir = str((parsed or {}).get("memoir_vi") or "").strip()
        if not memoir or len(memoir) < 30:
            return fallback
        # Grounding guard: reject if LLM accidentally mentioned a skipped/unvisited stop not in visited list
        visited_norms = {_norm(str(it.get("title") or "")) for it in visited_items if it.get("title")}
        memoir_norm = _norm(memoir)
        for bad_title in skipped_or_unvisited_titles:
            bn = _norm(bad_title)
            if len(bn) >= 6 and bn not in visited_norms and bn in memoir_norm:
                logger.warning("Trip memoir hallucinated unvisited stop '%s'; falling back.", bad_title)
                return fallback
        return memoir[:700]
    except Exception as exc:
        logger.debug("Trip memoir LLM fallback: %s", exc)
        return fallback

