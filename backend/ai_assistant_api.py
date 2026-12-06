"""AI Co-Pilot Chat, Onboarding Greeting & Social Review Extractor endpoints."""

from __future__ import annotations

from typing import Annotated, Literal

from fastapi import APIRouter, Depends
from pydantic import BaseModel, ConfigDict, Field

import ai_service
import itinerary_store as store
from itinerary_api import current_user
import upgrade_store as ustore

router = APIRouter(prefix="/api/v1/ai", tags=["Trợ lý AI Co-Pilot"])


class ChatInput(BaseModel):
    model_config = ConfigDict(extra="ignore")
    message: str = Field(min_length=1, max_length=2000)
    session_id: str = Field(default="default", max_length=64)
    current_lat: float | None = Field(default=None, ge=-90, le=90)
    current_lng: float | None = Field(default=None, ge=-180, le=180)


class SocialImportInput(BaseModel):
    model_config = ConfigDict(extra="ignore")
    raw_text: str = Field(min_length=5, max_length=4000)
    platform: Literal["FACEBOOK", "THREADS", "TIKTOK", "OTHER"] = "THREADS"


@router.get("/chat/history")
def get_chat_history(
    session_id: str = "default",
    user_id: Annotated[str, Depends(current_user)] = "",
):
    profile = ustore.get_rider_profile(user_id)
    messages = ustore.list_chat_messages(user_id, session_id=session_id, limit=50)
    if not messages:
        # Seed a warm, interactive AI Onboarding welcome message!
        welcome = ustore.save_chat_message(
            user_id,
            "assistant",
            (
                "Chào bạn! Mình là **AI Co-Pilot Đà Lạt** đồng hành cùng chuyến đi một mình của bạn 🌲🏍️\n\n"
                "Để mình lên lịch trình chuẩn gu và **an toàn đổ đèo** nhất, bạn chia sẻ nhanh nhé: "
                "**bạn đi xe gì (tay ga/xe số/côn tay), đã quen chạy đường dài qua đèo chưa và thích phong cách nào?**\n\n"
                "*(Chạm nhanh nút bên dưới hoặc nhắn tự do như ChatGPT/Gemini!)*"
            ),
            session_id=session_id,
            quick_replies=[
                "Mình đi xe tay ga, mới đi xa lần đầu, thích cafe săn mây, ngân sách 3 triệu",
                "Mình đi xe số, đã đi vài lần, thích thiên nhiên & ẩm thực địa phương",
                "Mình đi xe côn tay, tay lái cứng, muốn khám phá cung đèo & cắm trại",
                "🏡 Gợi ý homestay Đà Lạt dễ chạy xe trước",
            ],
        )
        messages = [welcome]
    return {"messages": messages, "profile": profile}


@router.get("/status")
def get_ai_status(user_id: Annotated[str, Depends(current_user)]):
    _ = user_id
    return ai_service.get_ai_runtime_status()


@router.post("/chat")
def send_chat(payload: ChatInput, user_id: Annotated[str, Depends(current_user)]):
    with store.connect() as db:
        cid = store.current_id(db, user_id)
        current_trip = store.load_itinerary(db, cid, user_id) if cid else None
    result = ai_service.chat_with_copilot(
        user_id,
        payload.message.strip(),
        session_id=payload.session_id,
        current_itinerary=current_trip,
        current_lat=payload.current_lat,
        current_lng=payload.current_lng,
    )
    return result


@router.delete("/chat/history")
def reset_chat(
    session_id: str = "default",
    user_id: Annotated[str, Depends(current_user)] = "",
):
    ustore.clear_chat_messages(user_id, session_id=session_id)
    return {"status": "cleared"}


@router.post("/import-social", status_code=201)
def import_social_review(payload: SocialImportInput, user_id: Annotated[str, Depends(current_user)]):
    result = ai_service.extract_place_from_social_review(
        user_id,
        payload.raw_text,
        platform=payload.platform,
    )
    # Also log a helpful rich card into chat history so user sees it inside AI Co-Pilot
    place = result["place"]
    ustore.save_chat_message(
        user_id,
        "assistant",
        result["summary"],
        rich_cards=[{
            "type": "PLACE_LIST",
            "title": f"Trích xuất từ {payload.platform}",
            "places": [{
                "place_id": place["place_id"],
                "name": place["name"],
                "category": place["category"],
                "address": place.get("address", ""),
                "price_min_vnd": place.get("price_min_vnd", 0),
                "price_max_vnd": place.get("price_max_vnd", 0),
                "road_difficulty": place.get("road_difficulty", "EASY"),
                "environment": place.get("environment", "MIXED"),
                "rating": place.get("rating", 4.6),
                "solo_tips": place.get("solo_tips", ""),
                "image_url": place.get("image_url", ""),
            }],
        }],
        quick_replies=["✨ Lập lịch có kèm địa điểm này", "🏡 Xem thêm homestay khác"],
    )
    return result
