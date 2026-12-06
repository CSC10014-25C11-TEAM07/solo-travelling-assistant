"""Rider Profile & AI Memory endpoints."""

from __future__ import annotations

from typing import Annotated, Literal

from fastapi import APIRouter, Depends
from pydantic import BaseModel, ConfigDict, Field

from itinerary_api import current_user
import upgrade_store as ustore

router = APIRouter(prefix="/api/v1/profile", tags=["Hồ sơ Tay lái & Bộ nhớ AI"])


class ProfileUpdateInput(BaseModel):
    model_config = ConfigDict(extra="ignore")
    display_name: str | None = Field(default=None, max_length=80)
    vehicle_type: Literal["SCOOTER", "UNDERBONE", "MANUAL_CLUTCH"] | None = None
    experience_level: Literal["BEGINNER", "INTERMEDIATE", "EXPERIENCED"] | None = None
    mountain_pass_comfort: Literal["LOW", "MEDIUM", "HIGH"] | None = None
    max_continuous_ride_minutes: int | None = Field(default=None, ge=30, le=240)
    avoid_night_riding: bool | None = None
    budget_tier: Literal["BUDGET", "MODERATE", "COMFORT"] | None = None
    travel_styles: list[str] | None = None
    preferred_stay_style: Literal["HOSTEL", "HOMESTAY", "HOTEL", "RESORT"] | None = None
    dietary_or_notes: str | None = Field(default=None, max_length=500)
    emergency_contact_name: str | None = Field(default=None, max_length=80)
    emergency_contact_phone: str | None = Field(default=None, max_length=30)
    onboarding_completed: bool | None = None


@router.get("")
def read_profile(user_id: Annotated[str, Depends(current_user)]):
    profile = ustore.get_rider_profile(user_id)
    return {"profile": profile}


@router.put("")
def update_profile(payload: ProfileUpdateInput, user_id: Annotated[str, Depends(current_user)]):
    updates = payload.model_dump(exclude_none=True)
    profile = ustore.upsert_rider_profile(user_id, updates)
    return {"profile": profile}


@router.post("/complete-onboarding")
def complete_onboarding(user_id: Annotated[str, Depends(current_user)]):
    profile = ustore.upsert_rider_profile(user_id, {"onboarding_completed": True})
    return {"profile": profile}
