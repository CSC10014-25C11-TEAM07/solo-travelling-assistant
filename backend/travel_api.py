"""Unified Commercial Travel REST API (/api/v3) for Solo Travelling.

Covers:
- Multi-destination Registry & Live Search
- Explore Discovery & Nearby Essentials (curated Đà Lạt + live OSM for any city)
- Wishlist / Saved Places
- Multi-Trip CRUD, AI Trip Generator & Blank Manual Trip Creator
- Direct Timeline Editing (add, patch time/duration/day/status, delete, reorder, optimize route, alternatives, day map)
- Smart Schedule Adjustment (preview-before-apply)
- Bookings, Expenses & Packing Checklists
- General Multi-Destination AI Travel Concierge & Social Review Importer
- General Traveler Profile
"""

from __future__ import annotations

import copy
from datetime import date, timedelta
from typing import Annotated, Any, Literal
from uuid import uuid4

from fastapi import APIRouter, Depends, Query, Request
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

import external_services as ext
from itinerary_api import APIError, current_user
from places_api import _request_origin, _with_resolved_photo
import planner_engine as planner
import travel_ai
import travel_store as tstore

router = APIRouter(prefix="/api/v3", tags=["Solo Travelling API v3"])


def _resolve_place_photos(place: dict[str, Any], origin: str) -> dict[str, Any]:
    return _with_resolved_photo(place, origin)


def _resolve_trip_photos(trip: dict[str, Any], origin: str) -> dict[str, Any]:
    out = copy.deepcopy(trip)
    cover = out.get("cover_image_url")
    if isinstance(cover, str) and cover.startswith("/"):
        out["cover_image_url"] = f"{origin}{cover}"
    stay = out.get("stay")
    if isinstance(stay, dict) and isinstance(stay.get("image_url"), str) and stay["image_url"].startswith("/"):
        stay["image_url"] = f"{origin}{stay['image_url']}"
    for d in out.get("days") or []:
        for it in d.get("items") or []:
            img = it.get("image_url")
            if isinstance(img, str) and img.startswith("/"):
                it["image_url"] = f"{origin}{img}"
    return out


# ==================== SCHEMAS ====================


class CustomStayPayload(BaseModel):
    model_config = ConfigDict(extra="ignore")
    name: str = Field(min_length=2, max_length=120)
    address: str = Field(default="", max_length=220)
    lat: float | None = Field(default=None, ge=-90, le=90)
    lng: float | None = Field(default=None, ge=-180, le=180)
    price_per_night_vnd: int = Field(default=550_000, ge=0, le=50_000_000)


class PartyPayload(BaseModel):
    adults: int = Field(ge=1, le=30)
    children: int = Field(default=0, ge=0, le=20)


class StayHoursPayload(BaseModel):
    check_in: str | None = Field(default=None, pattern=r"^([01][0-9]|2[0-3]):[0-5][0-9]$")
    check_out: str | None = Field(default=None, pattern=r"^([01][0-9]|2[0-3]):[0-5][0-9]$")


class OriginPayload(BaseModel):
    model_config = ConfigDict(extra="ignore")
    name: str = Field(min_length=2, max_length=120)
    address: str = Field(default="", max_length=240)
    lat: float = Field(ge=-90, le=90)
    lng: float = Field(ge=-180, le=180)


class GenerateTripInput(BaseModel):
    model_config = ConfigDict(extra="ignore")
    destination_id: str = Field(default="dalat", min_length=2, max_length=64)
    destination_name: str | None = Field(default=None, max_length=120)
    destination_lat: float | None = Field(default=None, ge=-90, le=90)
    destination_lng: float | None = Field(default=None, ge=-180, le=180)
    title: str | None = Field(default=None, max_length=140)
    start_date: date
    end_date: date
    arrival_time: str = Field(default="11:00", pattern=r"^([01][0-9]|2[0-3]):[0-5][0-9]$")
    departure_time: str = Field(default="16:00", pattern=r"^([01][0-9]|2[0-3]):[0-5][0-9]$")
    transport_mode: Literal["FLIGHT", "CAR", "BUS", "TRAIN", "MOTORBIKE", "LOCAL_ONLY"] = "LOCAL_ONLY"
    travel_group: Literal["SOLO", "COUPLE", "FRIENDS", "FAMILY"] = "SOLO"
    party: PartyPayload | None = None
    pace: Literal["RELAXED", "BALANCED", "PACKED"] = "BALANCED"
    interests: list[str] = Field(default_factory=lambda: ["nature", "food", "coffee"])
    budget_vnd: int | None = Field(default=None, ge=200_000, le=500_000_000)
    ai_suggested_budget: bool = False
    stay_place_id: str | None = None
    custom_stay: CustomStayPayload | None = None
    must_include_place_ids: list[str] = Field(default_factory=list, max_length=15)
    must_include_places: list[dict[str, Any]] = Field(default_factory=list, max_length=15)
    must_visit_days: dict[str, int] = Field(default_factory=dict, max_length=15)
    stay_hours: StayHoursPayload | None = None
    origin: OriginPayload | None = None
    include_road_trip_leg: bool = False
    origin_departure_time: str = Field(default="06:00", pattern=r"^([01][0-9]|2[0-3]):[0-5][0-9]$")
    prefer_ev_charging: bool = False
    set_active: bool = True

    @field_validator("start_date", "end_date", mode="before")
    @classmethod
    def parse_iso_date(cls, v):
        return v if isinstance(v, date) else date.fromisoformat(str(v))

    @model_validator(mode="after")
    def validate_span(self):
        span = (self.end_date - self.start_date).days + 1
        if not 1 <= span <= 14:
            raise ValueError("Chuyến đi hỗ trợ linh hoạt từ 1 đến 14 ngày.")
        return self


class EstimateBudgetInput(BaseModel):
    model_config = ConfigDict(extra="ignore")
    destination_id: str = Field(default="dalat", min_length=2, max_length=64)
    destination_name: str | None = Field(default=None, max_length=120)
    destination_lat: float | None = Field(default=None, ge=-90, le=90)
    destination_lng: float | None = Field(default=None, ge=-180, le=180)
    start_date: date
    end_date: date
    transport_mode: Literal["FLIGHT", "CAR", "BUS", "TRAIN", "MOTORBIKE", "LOCAL_ONLY"] = "LOCAL_ONLY"
    travel_group: Literal["SOLO", "COUPLE", "FRIENDS", "FAMILY"] = "SOLO"
    party: PartyPayload | None = None
    pace: Literal["RELAXED", "BALANCED", "PACKED"] = "BALANCED"
    interests: list[str] = Field(default_factory=lambda: ["nature", "food", "coffee"])
    stay_place_id: str | None = None
    custom_stay: CustomStayPayload | None = None
    must_include_place_ids: list[str] = Field(default_factory=list, max_length=15)
    must_include_places: list[dict[str, Any]] = Field(default_factory=list, max_length=15)
    must_visit_days: dict[str, int] = Field(default_factory=dict, max_length=15)
    origin: OriginPayload | None = None
    origin_departure_time: str | None = Field(default=None, pattern=r"^([01][0-9]|2[0-3]):[0-5][0-9]$")
    return_departure_time: str | None = Field(default=None, pattern=r"^([01][0-9]|2[0-3]):[0-5][0-9]$")
    include_road_trip_leg: bool = False
    prefer_ev_charging: bool = False
    stay_hours: StayHoursPayload | None = None

    @field_validator("start_date", "end_date", mode="before")
    @classmethod
    def parse_iso_date(cls, v):
        return v if isinstance(v, date) else date.fromisoformat(str(v))

    @model_validator(mode="after")
    def validate_span(self):
        span = (self.end_date - self.start_date).days + 1
        if not 1 <= span <= 14:
            raise ValueError("Chuyến đi hỗ trợ linh hoạt từ 1 đến 14 ngày.")
        return self


class CreateManualTripInput(BaseModel):
    model_config = ConfigDict(extra="ignore")
    destination_id: str = Field(default="dalat", min_length=2, max_length=64)
    destination_name: str | None = None
    destination_lat: float | None = None
    destination_lng: float | None = None
    title: str | None = Field(default=None, max_length=140)
    start_date: date
    end_date: date
    arrival_time: str = Field(default="11:00", pattern=r"^([01][0-9]|2[0-3]):[0-5][0-9]$")
    departure_time: str = Field(default="16:00", pattern=r"^([01][0-9]|2[0-3]):[0-5][0-9]$")
    transport_mode: Literal["FLIGHT", "CAR", "BUS", "TRAIN", "MOTORBIKE", "LOCAL_ONLY"] = "LOCAL_ONLY"
    travel_group: Literal["SOLO", "COUPLE", "FRIENDS", "FAMILY"] = "SOLO"
    party: PartyPayload | None = None
    budget_vnd: int | None = Field(default=None, ge=0, le=500_000_000)
    stay_place_id: str | None = None
    custom_stay: CustomStayPayload | None = None

    origin: OriginPayload | None = None
    stay_hours: StayHoursPayload | None = None

    @field_validator("start_date", "end_date", mode="before")
    @classmethod
    def parse_iso_date(cls, v):
        return v if isinstance(v, date) else date.fromisoformat(str(v))

    @model_validator(mode="after")
    def validate_span(self):
        span = (self.end_date - self.start_date).days + 1
        if not 1 <= span <= 14:
            raise ValueError("Chuyến đi hỗ trợ từ 1 đến 14 ngày.")
        return self


class UpdateTripInput(BaseModel):
    model_config = ConfigDict(extra="ignore")
    title: str | None = None
    status: Literal["PLANNING", "ACTIVE", "COMPLETED", "ARCHIVED"] | None = None
    is_active: bool | None = None
    budget_vnd: int | None = Field(default=None, ge=0, le=500_000_000)
    pace: Literal["RELAXED", "BALANCED", "PACKED"] | None = None
    transport_mode: Literal["FLIGHT", "CAR", "BUS", "TRAIN", "MOTORBIKE", "LOCAL_ONLY"] | None = None
    travel_group: Literal["SOLO", "COUPLE", "FRIENDS", "FAMILY"] | None = None
    stay: dict[str, Any] | None = None


class AddTripItemInput(BaseModel):
    model_config = ConfigDict(extra="ignore")
    place_id: str | None = None
    place_snapshot: dict[str, Any] | None = None
    item_type: Literal["SIGHTSEEING", "FOOD", "CAFE", "STAY", "TRANSPORT", "ACTIVITY", "NOTE"] | None = None
    title: str | None = Field(default=None, max_length=160)
    address: str = Field(default="", max_length=240)
    lat: float | None = Field(default=None, ge=-90, le=90)
    lng: float | None = Field(default=None, ge=-180, le=180)
    start_time: str | None = Field(default=None, pattern=r"^([01][0-9]|2[0-3]):[0-5][0-9]$")
    duration_minutes: int | None = Field(default=None, ge=1, le=360)
    estimated_cost_vnd: int | None = Field(default=None, ge=0, le=100_000_000)
    booking_code: str = Field(default="", max_length=80)
    notes: str = Field(default="", max_length=600)


class PatchTripItemInput(BaseModel):
    model_config = ConfigDict(extra="ignore")
    day_number: int | None = Field(default=None, ge=1, le=14)
    title: str | None = Field(default=None, min_length=1, max_length=160)
    start_time: str | None = Field(default=None, pattern=r"^([01][0-9]|2[0-3]):[0-5][0-9]$")
    duration_minutes: int | None = Field(default=None, ge=1, le=360)
    estimated_cost_vnd: int | None = Field(default=None, ge=0, le=100_000_000)
    booking_code: str | None = Field(default=None, max_length=80)
    notes: str | None = Field(default=None, max_length=600)
    status: Literal["PLANNED", "VISITED", "SKIPPED"] | None = None
    swap_place_id: str | None = None
    time_locked: bool | None = None


class ReorderDayInput(BaseModel):
    item_ids: list[str] = Field(min_length=1)


class ReplanProposeInput(BaseModel):
    model_config = ConfigDict(extra="ignore")
    day_number: int = Field(ge=1, le=14)
    scenario: Literal["WEATHER_RAIN", "RUNNING_LATE", "LIGHTEN_DAY", "SWAP_PLACE", "NEARBY_ESSENTIAL", "FREEFORM_AI"]
    delay_minutes: int = Field(default=60, ge=15, le=180)
    target_item_id: str | None = None
    essential_kind: Literal["HOSPITAL", "PHARMACY", "ATM", "FUEL", "EV_CHARGING", "REPAIR", "REST_STOP", "PARKING"] = "PHARMACY"
    user_lat: float | None = Field(default=None, ge=-90, le=90)
    user_lng: float | None = Field(default=None, ge=-180, le=180)
    user_note: str = Field(default="", max_length=400)


class ReplanApplyInput(BaseModel):
    decision: Literal["ACCEPT", "REJECT"]
    option_id: str | None = None


class SaveBookmarkInput(BaseModel):
    model_config = ConfigDict(extra="ignore")
    destination_id: str = Field(default="dalat", max_length=64)
    collection_name: str = Field(default="Yêu thích", max_length=60)
    place_snapshot: dict[str, Any] | None = None


class BookingInput(BaseModel):
    model_config = ConfigDict(extra="ignore")
    booking_type: Literal["STAY", "FLIGHT", "BUS", "TRAIN", "CAR_RENTAL", "TICKET", "OTHER"] = "STAY"
    provider_name: str = Field(default="", max_length=100)
    title: str = Field(min_length=2, max_length=140)
    confirmation_code: str = Field(default="", max_length=60)
    check_in_date: str = Field(default="", max_length=20)
    check_out_date: str = Field(default="", max_length=20)
    cost_vnd: int = Field(default=0, ge=0, le=500_000_000)
    address: str = Field(default="", max_length=220)
    lat: float | None = None
    lng: float | None = None
    place_id: str | None = None
    notes: str = Field(default="", max_length=400)
    status: Literal["PLANNED", "CONFIRMED", "CANCELLED"] = "CONFIRMED"


class ExpenseInput(BaseModel):
    model_config = ConfigDict(extra="ignore")
    day_number: int | None = Field(default=None, ge=1, le=14)
    item_id: str | None = None
    category: Literal["STAY", "TRANSPORT", "FOOD", "ACTIVITIES", "SHOPPING", "OTHER"] = "FOOD"
    title: str = Field(min_length=1, max_length=120)
    amount_vnd: int = Field(ge=1_000, le=500_000_000)
    note: str = Field(default="", max_length=400)
    spent_at: str | None = Field(default=None, max_length=20)


class ChecklistAddInput(BaseModel):
    title: str = Field(min_length=1, max_length=160)
    category: Literal["DOCUMENTS", "CLOTHING", "TECH", "HEALTH", "TRANSPORT", "OTHER"] = "OTHER"
    reason: str = Field(default="", max_length=240)


class ChecklistToggleInput(BaseModel):
    is_checked: bool


class ConciergeChatInput(BaseModel):
    model_config = ConfigDict(extra="ignore")
    message: str = Field(min_length=1, max_length=2000)
    session_id: str = Field(default="default", max_length=64)
    destination_id: str | None = None
    trip_id: str | None = None
    current_lat: float | None = Field(default=None, ge=-90, le=90)
    current_lng: float | None = Field(default=None, ge=-180, le=180)


class SocialImportV3Input(BaseModel):
    model_config = ConfigDict(extra="ignore")
    raw_text: str = Field(min_length=5, max_length=4000)
    platform: Literal["FACEBOOK", "THREADS", "TIKTOK", "INSTAGRAM", "OTHER"] = "THREADS"
    destination_id: str | None = None


class TravelerProfileInput(BaseModel):
    model_config = ConfigDict(extra="ignore")
    display_name: str | None = Field(default=None, max_length=80)
    home_city: str | None = Field(default=None, max_length=80)
    default_transport: Literal["FLIGHT", "CAR", "BUS", "TRAIN", "MOTORBIKE", "LOCAL_ONLY"] | None = None
    default_group: Literal["SOLO", "COUPLE", "FRIENDS", "FAMILY"] | None = None
    budget_tier: Literal["BUDGET", "MODERATE", "COMFORT", "LUXURY"] | None = None
    travel_styles: list[str] | None = None
    preferred_stay_style: str | None = Field(default=None, max_length=40)
    fitness_level: Literal["LIGHT", "MODERATE", "ACTIVE"] | None = None
    daily_rhythm: Literal["EARLY_BIRD", "BALANCED", "LATE_RISER"] | None = None
    preferred_pace: Literal["RELAXED", "BALANCED", "PACKED"] | None = None
    dietary_notes: str | None = Field(default=None, max_length=400)
    emergency_contact_name: str | None = Field(default=None, max_length=80)
    emergency_contact_phone: str | None = Field(default=None, max_length=30)
    onboarding_completed: bool | None = None


def _resolve_destination_input(
    destination_id: str,
    destination_name: str | None,
    destination_lat: float | None,
    destination_lng: float | None,
) -> dict[str, Any]:
    known = tstore.get_destination(destination_id)
    if known:
        return known
    if destination_name and destination_lat is not None and destination_lng is not None:
        return {
            "destination_id": destination_id.lower(),
            "slug": destination_id.lower(),
            "name": destination_name.strip(),
            "region": "Việt Nam",
            "country": "Việt Nam",
            "lat": float(destination_lat),
            "lng": float(destination_lng),
            "center_lat": float(destination_lat),
            "center_lng": float(destination_lng),
            "hero_image_url": "https://images.unsplash.com/photo-1469474968028-56623f02e42e?auto=format&fit=crop&w=1080&q=80",
            "catalog_status": "LIVE_DISCOVERY",
        }
    # Try geocoding by destination_id/name
    hits = ext.search_places_global(destination_name or destination_id, country_codes="vn", limit=1)
    if hits:
        h = hits[0]
        return {
            "destination_id": destination_id.lower(),
            "slug": destination_id.lower(),
            "name": destination_name or h["name"],
            "region": "",
            "country": "Việt Nam",
            "lat": h["lat"],
            "lng": h["lng"],
            "center_lat": h["lat"],
            "center_lng": h["lng"],
            "hero_image_url": "https://images.unsplash.com/photo-1469474968028-56623f02e42e?auto=format&fit=crop&w=1080&q=80",
            "catalog_status": "LIVE_DISCOVERY",
        }
    raise APIError(404, "DESTINATION_NOT_FOUND", "Không tìm thấy điểm đến này. Vui lòng chọn từ danh sách hoặc tìm kiếm lại.")


# ==================== DESTINATIONS & EXPLORE ====================


@router.get("/destinations")
def list_destinations(request: Request, user_id: Annotated[str, Depends(current_user)]):
    _ = user_id
    origin = _request_origin(request)
    destinations = []
    for d in tstore.load_destinations():
        item = dict(d)
        img = item.get("hero_image_url") or ""
        if img.startswith("/"):
            item["hero_image_url"] = f"{origin}{img}"
        curated_places = tstore.load_curated_places(item["destination_id"], include_en_route=True)
        item["places_count"] = len(curated_places)
        destinations.append(item)
    return {"destinations": destinations}


@router.get("/destinations/search")
def search_destinations(
    request: Request,
    q: str = Query(min_length=1, max_length=120),
    user_id: Annotated[str, Depends(current_user)] = "",
):
    _ = user_id
    origin = _request_origin(request)
    q_low = q.strip().lower()
    matches = []
    for d in tstore.load_destinations():
        if q_low in f"{d['destination_id']} {d['name']} {d['region']} {d['tagline']}".lower():
            item = dict(d)
            if str(item.get("hero_image_url") or "").startswith("/"):
                item["hero_image_url"] = f"{origin}{item['hero_image_url']}"
            curated_places = tstore.load_curated_places(item["destination_id"], include_en_route=False)
            item["places_count"] = len(curated_places)
            matches.append(item)
    if len(matches) < 5:
        for h in ext.search_places_global(q, country_codes="vn", limit=5):
            if any(m["name"].lower() == h["name"].lower() for m in matches):
                continue
            matches.append({
                "destination_id": h["place_id"].lower(),
                "slug": h["place_id"].lower(),
                "name": h["name"],
                "region": h["address"],
                "country": "Việt Nam",
                "tagline": "Khám phá với bản đồ & dữ liệu thời gian thực",
                "lat": h["lat"],
                "lng": h["lng"],
                "center_lat": h["lat"],
                "center_lng": h["lng"],
                "hero_image_url": "https://images.unsplash.com/photo-1469474968028-56623f02e42e?auto=format&fit=crop&w=1080&q=80",
                "catalog_status": "LIVE_DISCOVERY",
                "places_count": 0,
            })
    return {"destinations": matches[:8]}


@router.get("/explore/places")
def explore_places(
    request: Request,
    destination_id: str = Query(default="dalat"),
    category: str | None = Query(default=None),
    q: str | None = Query(default=None),
    min_price: int | None = Query(default=None, ge=0),
    max_price: int | None = Query(default=None, ge=0),
    min_rating: float | None = Query(default=None, ge=0, le=5),
    environment: str | None = Query(default=None),
    open_now: bool = Query(default=False),
    sort: Literal["recommended", "rating", "price_asc", "price_desc", "distance"] = "recommended",
    lat: float | None = Query(default=None),
    lng: float | None = Query(default=None),
    radius_km: float | None = Query(default=None, gt=0),
    include_live_osm: bool = Query(default=True),
    include_en_route: bool = Query(default=True),
    limit: int = Query(default=1000, ge=1, le=2000),
    user_id: Annotated[str, Depends(current_user)] = "",
):
    origin = _request_origin(request)
    saved_ids = tstore.list_saved_place_ids(user_id)
    all_matched = tstore.query_places(
        user_id=user_id,
        destination_id=destination_id,
        category=category,
        q=q,
        min_price=min_price,
        max_price=max_price,
        min_rating=min_rating,
        environment=environment,
        open_now=open_now,
        lat=lat,
        lng=lng,
        radius_km=radius_km,
        sort=sort,
        include_en_route=include_en_route,
        limit=10000,
    )
    total_matched = len(all_matched)
    places = all_matched[:limit]

    # Live OSM discovery fallback for expandable cities (e.g. Đà Nẵng, Phú Quốc, Hà Nội)
    source_mode = "CURATED"
    if not places and include_live_osm:
        dest = tstore.get_destination(destination_id)
        ref_lat = lat if lat is not None else (float(dest["center_lat"]) if dest else None)
        ref_lng = lng if lng is not None else (float(dest["center_lng"]) if dest else None)
        if q and ref_lat is not None and ref_lng is not None:
            geo_hits = ext.search_places_global(f"{q}, {dest['name'] if dest else ''}", lat=ref_lat, lng=ref_lng, limit=8)
            places = [
                ext.build_nominatim_place(
                    g,
                    destination_id=destination_id,
                    category_hint=category,
                )
                for g in geo_hits
            ]
            source_mode = "LIVE_OSM"
        elif ref_lat is not None and ref_lng is not None:
            places = ext.fetch_overpass_pois(
                ref_lat, ref_lng, kind=category or "SIGHTSEEING", destination_id=destination_id, radius_m=5500, limit=min(20, limit)
            )
            source_mode = "LIVE_OSM"
        if places:
            tstore.cache_discovered_places(places)

    out = []
    for p in places:
        resolved = _resolve_place_photos(p, origin)
        resolved["is_saved"] = resolved["place_id"] in saved_ids
        out.append(resolved)
    true_total = total_matched if source_mode == "CURATED" else len(out)
    return {"total": true_total, "returned": len(out), "source_mode": source_mode, "places": out}


@router.get("/explore/places/{place_id}")
def get_place_detail_v3(
    place_id: str,
    request: Request,
    user_id: Annotated[str, Depends(current_user)] = "",
):
    origin = _request_origin(request)
    saved_ids = tstore.list_saved_place_ids(user_id)
    cat = tstore.catalog_by_id(user_id, include_en_route=True)
    place = cat.get(place_id) or tstore.get_discovered_place(place_id)
    if place is None:
        live_lookup = ext.lookup_osm_place_by_id(place_id)
        if live_lookup is not None:
            tstore.cache_discovered_places([live_lookup])
            place = tstore.get_discovered_place(place_id) or live_lookup
    if place is None:
        raise APIError(404, "NOT_FOUND", "Không tìm thấy địa điểm này.")

    resolved = _resolve_place_photos(place, origin)
    resolved["is_saved"] = place_id in saved_ids
    resolved["is_open_now"] = tstore.is_place_open_at(resolved)

    dest_for_nearby = resolved.get("destination_id") or "dalat"
    nearby = [
        {**_resolve_place_photos(p, origin), "is_saved": p["place_id"] in saved_ids}
        for p in tstore.query_places(
            user_id=user_id,
            destination_id=dest_for_nearby,
            lat=resolved["lat"],
            lng=resolved["lng"],
            radius_km=6.0,
            sort="distance",
            limit=12,
        )
        if p["place_id"] != place_id and p["category"] != "UTILITY"
    ][:6]
    if not nearby:
        cached_siblings = tstore.list_discovered_places(dest_for_nearby, limit=12)
        nearby = [
            {**_resolve_place_photos(p, origin), "is_saved": p["place_id"] in saved_ids}
            for p in cached_siblings
            if p["place_id"] != place_id and p.get("category") != "UTILITY"
        ][:6]
    return {"place": resolved, "nearby": nearby}


@router.get("/explore/nearby-essentials")
def nearby_essentials(
    request: Request,
    lat: float = Query(ge=-90, le=90),
    lng: float = Query(ge=-180, le=180),
    kind: Literal["HOSPITAL", "PHARMACY", "ATM", "FUEL", "EV_CHARGING", "REPAIR", "REST_STOP", "PARKING"] = "PHARMACY",
    destination_id: str = Query(default="dalat"),
    road_distance: bool = False,
    curated_only: bool = False,
    user_id: Annotated[str, Depends(current_user)] = "",
):
    origin = _request_origin(request)
    results: list[dict[str, Any]] = []
    if kind in ("HOSPITAL", "FUEL", "EV_CHARGING", "REPAIR", "REST_STOP"):
        cat_filter = "EN_ROUTE_REST" if kind == "REST_STOP" else "UTILITY"
        search_radius = 25.0 if kind in ("EV_CHARGING", "FUEL", "REPAIR", "REST_STOP") else 15.0
        for p in tstore.query_places(
            user_id=user_id,
            destination_id=destination_id,
            category=cat_filter,
            lat=lat,
            lng=lng,
            radius_km=search_radius,
            sort="distance",
            include_en_route=True,
            limit=40,
        ):
            category = p.get("subcategory")
            is_med = category == "MEDICAL"
            is_ev = category == "EV_CHARGING"
            is_fix = category == "REPAIR"
            is_fuel = category == "FUEL"
            if (
                (kind == "HOSPITAL" and is_med)
                or (kind == "EV_CHARGING" and is_ev)
                or (kind == "REPAIR" and is_fix)
                or (kind == "FUEL" and is_fuel)
                or (kind == "REST_STOP" and p["category"] == "EN_ROUTE_REST")
            ):
                results.append(_resolve_place_photos(p, origin))
    if len(results) < 5 and not curated_only:
        live = ext.fetch_overpass_pois(lat, lng, kind=kind, destination_id=destination_id, radius_m=5000, limit=8)
        if live:
            tstore.cache_discovered_places(live)
        seen = {x["name"].lower() for x in results}
        results.extend([dict(p) for p in live if p["name"].lower() not in seen])
    for p in results:
        p["distance_km"] = round(tstore.haversine_km(lat, lng, float(p["lat"]), float(p["lng"])), 2)
        p["distance_source"] = "STRAIGHT_LINE"
    results.sort(key=lambda x: x["distance_km"])
    if road_distance and results:
        shortlist = results[:20]
        points = [(lat, lng), *((float(p["lat"]), float(p["lng"])) for p in shortlist)]
        distances, _, routed = ext.fetch_route_matrix(points)
        for idx, place in enumerate(shortlist, start=1):
            place["distance_source"] = "ROAD" if routed[0][idx] else "STRAIGHT_LINE"
            place["distance_km"] = distances[0][idx] if routed[0][idx] else round(tstore.haversine_km(lat, lng, *points[idx]), 2)
        results = sorted(shortlist, key=lambda p: (p["distance_source"] != "ROAD", p["distance_km"]))
    return {"kind": kind, "places": results[:10]}


@router.get("/weather")
def get_weather_v3(
    destination_id: str | None = Query(default=None),
    lat: float | None = Query(default=None),
    lng: float | None = Query(default=None),
    city_name: str | None = Query(default=None),
    start_date: str | None = Query(default=None),
    days: int = Query(default=5, ge=1, le=7),
    user_id: Annotated[str, Depends(current_user)] = "",
):
    _ = user_id
    if lat is not None and lng is not None:
        return ext.fetch_destination_weather(lat, lng, city_name or "Điểm đến", start_date=start_date, days=days)
    dest = tstore.get_destination(destination_id or "dalat") or tstore.load_destinations()[0]
    return ext.fetch_destination_weather(
        float(dest["center_lat"]), float(dest["center_lng"]), dest["name"], start_date=start_date, days=days
    )


@router.get("/geocode")
def geocode_v3(
    q: str = Query(min_length=2, max_length=160),
    lat: float | None = Query(default=None, ge=-90, le=90),
    lng: float | None = Query(default=None, ge=-180, le=180),
    city: str | None = Query(default=None, max_length=100),
    bounded: bool = Query(default=False),
    user_id: Annotated[str, Depends(current_user)] = "",
):
    _ = user_id
    return {
        "results": ext.search_places_global(
            q, lat=lat, lng=lng, city=city, bounded=bounded, country_codes="vn", limit=8
        )
    }


@router.get("/reverse-geocode")
def reverse_geocode_v3(
    lat: float = Query(ge=-90, le=90),
    lng: float = Query(ge=-180, le=180),
    user_id: Annotated[str, Depends(current_user)] = "",
):
    _ = user_id
    return {"result": ext.reverse_geocode(lat, lng)}


# ==================== SAVED PLACES (WISHLIST) ====================


@router.get("/saved")
def get_saved_places(
    request: Request,
    destination_id: str | None = Query(default=None),
    user_id: Annotated[str, Depends(current_user)] = "",
):
    origin = _request_origin(request)
    rows = tstore.list_saved_places(user_id, destination_id=destination_id)
    for r in rows:
        if r.get("place"):
            r["place"] = {**_resolve_place_photos(r["place"], origin), "is_saved": True}
    return {"total": len(rows), "saved": rows}


@router.post("/saved/{place_id}", status_code=201)
def save_bookmark(
    place_id: str,
    payload: SaveBookmarkInput | None = None,
    user_id: Annotated[str, Depends(current_user)] = "",
):
    body = payload or SaveBookmarkInput()
    return tstore.save_place_bookmark(
        user_id,
        place_id,
        destination_id=body.destination_id,
        collection_name=body.collection_name,
        place_snapshot=body.place_snapshot,
    )


@router.delete("/saved/{place_id}")
def unsave_bookmark(place_id: str, user_id: Annotated[str, Depends(current_user)] = ""):
    removed = tstore.remove_place_bookmark(user_id, place_id)
    return {"place_id": place_id, "saved": False, "removed": removed}


# ==================== MULTI-TRIP CRUD & REALISTIC PLANNER ====================


@router.get("/trips")
def list_user_trips(request: Request, user_id: Annotated[str, Depends(current_user)] = ""):
    origin = _request_origin(request)
    trips = [_resolve_trip_photos(t, origin) for t in tstore.list_trips(user_id)]
    return {"total": len(trips), "trips": trips}


@router.post("/trips/estimate-budget")
def estimate_trip_budget_v3(
    payload: EstimateBudgetInput,
    request: Request,
    user_id: Annotated[str, Depends(current_user)] = "",
):
    origin_url = _request_origin(request)
    dest = _resolve_destination_input(
        payload.destination_id, payload.destination_name, payload.destination_lat, payload.destination_lng
    )
    estimate = planner.estimate_trip_budget(
        user_id=user_id,
        destination=dest,
        start_date=payload.start_date,
        end_date=payload.end_date,
        transport_mode=payload.transport_mode,
        travel_group=payload.travel_group,
        party=payload.party.model_dump() if payload.party else None,
        pace=payload.pace,
        interests=payload.interests,
        stay_place_id=payload.stay_place_id,
        custom_stay=payload.custom_stay.model_dump() if payload.custom_stay else None,
        must_include_place_ids=payload.must_include_place_ids,
        must_include_places=payload.must_include_places,
        must_visit_days=payload.must_visit_days,
        origin=payload.origin.model_dump() if payload.origin else None,
        origin_departure_time=payload.origin_departure_time,
        return_departure_time=payload.return_departure_time,
        include_road_trip_leg=payload.include_road_trip_leg,
        prefer_ev_charging=payload.prefer_ev_charging,
        stay_hours=payload.stay_hours.model_dump() if payload.stay_hours else None,
    )
    stay = estimate.get("recommended_stay")
    if isinstance(stay, dict) and isinstance(stay.get("image_url"), str) and stay["image_url"].startswith("/"):
        stay["image_url"] = f"{origin_url}{stay['image_url']}"
    return {"estimate": estimate}


@router.post("/trips/generate", status_code=201)
def generate_trip_v3(
    payload: GenerateTripInput,
    request: Request,
    user_id: Annotated[str, Depends(current_user)] = "",
):
    origin_url = _request_origin(request)
    dest = _resolve_destination_input(
        payload.destination_id, payload.destination_name, payload.destination_lat, payload.destination_lng
    )
    generated = planner.generate_realistic_trip(
        user_id=user_id,
        destination=dest,
        start_date=payload.start_date,
        end_date=payload.end_date,
        arrival_time=payload.arrival_time,
        departure_time=payload.departure_time,
        transport_mode=payload.transport_mode,
        travel_group=payload.travel_group,
        party=payload.party.model_dump() if payload.party else None,
        pace=payload.pace,
        interests=payload.interests,
        budget_vnd=payload.budget_vnd,
        ai_suggested_budget=payload.ai_suggested_budget,
        stay_place_id=payload.stay_place_id,
        custom_stay=payload.custom_stay.model_dump() if payload.custom_stay else None,
        must_include_place_ids=payload.must_include_place_ids,
        must_include_places=payload.must_include_places,
        origin=payload.origin.model_dump() if payload.origin else None,
        must_visit_days=payload.must_visit_days,
        stay_hours=payload.stay_hours.model_dump() if payload.stay_hours else None,
        include_road_trip_leg=payload.include_road_trip_leg,
        origin_departure_time=payload.origin_departure_time,
        prefer_ev_charging=payload.prefer_ev_charging,
        title=payload.title,
    )
    saved = tstore.create_trip(
        user_id,
        trip_meta=generated["trip_meta"],
        days=generated["days"],
        bookings=generated["bookings"],
        checklist=generated["checklist"],
        set_active=payload.set_active,
    )
    enriched = planner.enrich_trip(saved, include_weather=True)
    enriched["ai_engine"] = generated["trip_meta"].get("ai_engine", "heuristic")
    return {"trip": _resolve_trip_photos(enriched, origin_url)}


@router.post("/trips", status_code=201)
def create_manual_trip(
    payload: CreateManualTripInput,
    request: Request,
    user_id: Annotated[str, Depends(current_user)] = "",
):
    origin_url = _request_origin(request)
    dest = _resolve_destination_input(
        payload.destination_id, payload.destination_name, payload.destination_lat, payload.destination_lng
    )
    days_count = (payload.end_date - payload.start_date).days + 1
    nights = max(0, days_count - 1)
    weather = ext.fetch_destination_weather(
        float(dest["center_lat"]), float(dest["center_lng"]), dest["name"], start_date=payload.start_date.isoformat(), days=min(7, days_count)
    )
    stay = None
    if payload.stay_place_id or payload.custom_stay:
        stay = planner.select_stay_for_trip(
            user_id=user_id,
            destination=dest,
            stay_place_id=payload.stay_place_id,
            custom_stay=payload.custom_stay.model_dump() if payload.custom_stay else None,
            budget_vnd=payload.budget_vnd,
            nights=nights,
        )

    if stay and payload.stay_hours:
        stay.update(payload.stay_hours.model_dump(exclude_none=True))

    days = [
        {
            "day_number": i,
            "date": (payload.start_date + timedelta(days=i - 1)).isoformat(),
            "title": f"Ngày {i} · {dest['name']}",
            "zone_label": dest["name"],
            "notes": "",
            "items": [],
        }
        for i in range(1, days_count + 1)
    ]
    checklist = planner.generate_packing_checklist(
        destination_name=dest["name"],
        weather=weather,
        transport_mode=payload.transport_mode,
        travel_group=payload.travel_group,
        stay=stay,
        nights=nights,
    )
    effective_budget = payload.budget_vnd
    if effective_budget is None:
        est = planner.estimate_trip_budget(
            user_id=user_id,
            destination=dest,
            start_date=payload.start_date,
            end_date=payload.end_date,
            transport_mode=payload.transport_mode,
            travel_group=payload.travel_group,
            party=payload.party.model_dump() if payload.party else None,
            origin=payload.origin.model_dump() if payload.origin else None,
            stay_place_id=payload.stay_place_id,
            custom_stay=payload.custom_stay.model_dump() if payload.custom_stay else None,
        )
        effective_budget = est["recommended_budget_vnd"]

    saved = tstore.create_trip(
        user_id,
        trip_meta={
            "destination_id": dest["destination_id"],
            "destination_name": dest["name"],
            "destination_lat": float(dest["center_lat"]),
            "destination_lng": float(dest["center_lng"]),
            "title": (payload.title or "").strip() or f"{dest['name']} {days_count}N{nights}Đ",
            "cover_image_url": dest.get("hero_image_url") or "",
            "start_date": payload.start_date.isoformat(),
            "end_date": payload.end_date.isoformat(),
            "arrival_time": payload.arrival_time,
            "departure_time": payload.departure_time,
            "transport_mode": payload.transport_mode,
            "travel_group": payload.travel_group,
            "party": planner.normalize_party(payload.travel_group, payload.party.model_dump() if payload.party else None),
            "pace": "BALANCED",
            "budget_vnd": effective_budget,
            "interests": [],
            "origin": payload.origin.model_dump() if payload.origin else None,
            "stay": stay,
            "status": "PLANNING",
            "ai_summary": "Lịch trình tự tạo — thêm điểm dừng bất kỳ từ Khám phá, Bản đồ hoặc mục Đã lưu.",
        },
        days=days,
        bookings=[],
        checklist=checklist,
        set_active=True,
    )
    enriched = planner.enrich_trip(saved, include_weather=True)
    return {"trip": _resolve_trip_photos(enriched, origin_url)}


@router.get("/trips/{trip_id}")
def get_trip_detail(
    trip_id: str,
    request: Request,
    user_id: Annotated[str, Depends(current_user)] = "",
):
    origin_url = _request_origin(request)
    trip = tstore.load_trip(trip_id, user_id)
    if trip is None:
        raise APIError(404, "TRIP_NOT_FOUND", "Không tìm thấy chuyến đi.")
    enriched = planner.enrich_trip(trip, include_weather=True)
    return {"trip": _resolve_trip_photos(enriched, origin_url)}


@router.patch("/trips/{trip_id}")
def patch_trip(
    trip_id: str,
    payload: UpdateTripInput,
    request: Request,
    user_id: Annotated[str, Depends(current_user)] = "",
):
    origin_url = _request_origin(request)
    updates = payload.model_dump(exclude_unset=True)
    if "title" in updates:
        raw_title = updates["title"]
        if raw_title is None:
            del updates["title"]
        else:
            cleaned_title = " ".join(str(raw_title).split())
            if len(cleaned_title) < 2 or len(cleaned_title) > 140:
                raise APIError(400, "INVALID_TRIP_TITLE", "Tên chuyến đi cần từ 2 đến 140 ký tự.")
            updates["title"] = cleaned_title
    updated = tstore.update_trip_meta(trip_id, user_id, updates)
    if updated is None:
        raise APIError(404, "TRIP_NOT_FOUND", "Không tìm thấy chuyến đi.")
    enriched = planner.enrich_trip(updated, include_weather=True)
    return {"trip": _resolve_trip_photos(enriched, origin_url)}


@router.delete("/trips/{trip_id}")
def remove_trip(trip_id: str, user_id: Annotated[str, Depends(current_user)] = ""):
    deleted = tstore.delete_trip(trip_id, user_id)
    if not deleted:
        raise APIError(404, "TRIP_NOT_FOUND", "Không tìm thấy chuyến đi cần xóa.")
    return {"deleted": True, "trip_id": trip_id}


# ==================== DIRECT TIMELINE EDITING ====================


@router.post("/trips/{trip_id}/days/{day_number}/items", status_code=201)
def add_item_to_day(
    trip_id: str,
    day_number: int,
    payload: AddTripItemInput,
    request: Request,
    user_id: Annotated[str, Depends(current_user)] = "",
):
    origin_url = _request_origin(request)
    trip = tstore.load_trip(trip_id, user_id)
    if trip is None:
        raise APIError(404, "TRIP_NOT_FOUND", "Không tìm thấy chuyến đi.")
    day = next((d for d in trip["days"] if d["day_number"] == day_number), None)
    if day is None:
        raise APIError(404, "DAY_NOT_FOUND", "Không tìm thấy ngày tương ứng trong chuyến đi.")

    cat = tstore.catalog_by_id(user_id, include_en_route=True)
    place = (
        (cat.get(payload.place_id) or tstore.get_discovered_place(payload.place_id) or payload.place_snapshot)
        if payload.place_id
        else payload.place_snapshot
    )
    if place and place.get("place_id") and place["place_id"] not in cat:
        tstore.cache_discovered_places([place])

    if place and place.get("category") == "STAY":
        # Anchor stay cleanly on the trip instead of duplicating as sightseeing
        nights = max(1, len(trip["days"]) - 1)
        nightly = planner.avg_price(place) or 550_000
        stay_obj = {
            "place_id": place.get("place_id"),
            "name": place["name"],
            "address": place.get("address") or trip["destination_name"],
            "lat": float(place["lat"]),
            "lng": float(place["lng"]),
            "price_per_night_vnd": nightly,
            "image_url": place.get("image_url") or "",
            "rating": place.get("rating", 4.6),
        }
        updated = tstore.update_trip_meta(trip_id, user_id, {"stay": stay_obj})
        assert updated is not None
        enriched = planner.enrich_trip(updated, include_weather=True)
        return {"trip": _resolve_trip_photos(enriched, origin_url), "stay_updated": True}

    existing_items = copy.deepcopy(day["items"])
    if payload.start_time:
        start_m = planner.to_min(payload.start_time)
    else:
        start_m, _ = planner.find_best_insertion_time(
            existing_items,
            place=place,
            duration_minutes=payload.duration_minutes,
            stay=trip.get("stay"),
            transport_mode=trip["transport_mode"],
        )

    if place:
        new_item = planner._place_to_item(
            place,
            start_m=start_m,
            duration_min=payload.duration_minutes,
            item_type_override=payload.item_type,
            notes=payload.notes,
        )
        if payload.estimated_cost_vnd is not None:
            new_item["estimated_cost_vnd"] = payload.estimated_cost_vnd
        new_item["booking_code"] = payload.booking_code
    else:
        if not payload.title:
            raise APIError(422, "MISSING_TITLE", "Vui lòng chọn địa điểm hoặc nhập tên hoạt động.")
        dur = payload.duration_minutes or 60
        new_item = {
            "item_id": str(uuid4()),
            "item_type": payload.item_type or "NOTE",
            "place_id": None,
            "title": payload.title.strip(),
            "address": payload.address.strip(),
            "lat": payload.lat,
            "lng": payload.lng,
            "start_time": planner.to_clock(start_m),
            "end_time": planner.to_clock(min(planner.to_min("23:59"), start_m + dur)),
            "duration_minutes": dur,
            "estimated_cost_vnd": payload.estimated_cost_vnd or 0,
            "booking_code": payload.booking_code,
            "notes": payload.notes,
            "status": "PLANNED",
            "image_url": "",
            "environment": "MIXED",
            "opening_hours": {},
        }

    existing_items.append(new_item)
    existing_items.sort(
        key=lambda x: (1 if planner.is_return_to_stay_item(x) else 0, planner.to_min(x["start_time"]), x["title"])
    )
    reflowed = planner.reflow_day_items(
        existing_items,
        stay=trip.get("stay"),
        transport_mode=trip["transport_mode"],
        from_index=existing_items.index(new_item),
        keep_start_id=new_item["item_id"] if payload.start_time else None,
        preserve_existing_starts=True,
    )
    reflowed = planner.ensure_return_to_stay_pinned(
        reflowed,
        stay=trip.get("stay"),
        is_final_day=(day_number == len(trip["days"])),
        transport_mode=trip["transport_mode"],
        destination_name=trip.get("destination_name") or "",
    )
    updated = tstore.replace_day_items(trip_id, user_id, day_number, reflowed, expected_version=trip["version"])
    assert updated is not None
    enriched = planner.enrich_trip(updated, include_weather=True)
    return {
        "trip": _resolve_trip_photos(enriched, origin_url),
        "added_item_id": new_item["item_id"],
        "added_estimated_cost_vnd": int(new_item.get("estimated_cost_vnd") or 0),
    }


@router.post("/trips/{trip_id}/days/{day_number}/items/preview")
def preview_add_item_to_day(
    trip_id: str,
    day_number: int,
    payload: AddTripItemInput,
    user_id: Annotated[str, Depends(current_user)] = "",
):
    trip = tstore.load_trip(trip_id, user_id)
    if trip is None:
        raise APIError(404, "TRIP_NOT_FOUND", "Không tìm thấy chuyến đi.")
    if not any(d["day_number"] == day_number for d in trip["days"]):
        raise APIError(404, "DAY_NOT_FOUND", "Không tìm thấy ngày tương ứng trong chuyến đi.")

    cat = tstore.catalog_by_id(user_id, include_en_route=True)
    place = (
        (cat.get(payload.place_id) or tstore.get_discovered_place(payload.place_id) or payload.place_snapshot)
        if payload.place_id
        else payload.place_snapshot
    )
    enriched_trip = planner.enrich_trip(trip, include_weather=True)
    preview = planner.preview_add_item_to_day(
        trip=enriched_trip,
        day_number=day_number,
        place=place,
        title=payload.title,
        item_type=payload.item_type,
        address=payload.address,
        lat=payload.lat,
        lng=payload.lng,
        start_time=payload.start_time,
        duration_minutes=payload.duration_minutes,
        estimated_cost_vnd=payload.estimated_cost_vnd,
        notes=payload.notes,
        user_id=user_id,
    )
    return {"preview": preview}


@router.patch("/trips/{trip_id}/items/{item_id}")
def patch_trip_item(
    trip_id: str,
    item_id: str,
    payload: PatchTripItemInput,
    request: Request,
    user_id: Annotated[str, Depends(current_user)] = "",
):
    origin_url = _request_origin(request)
    trip = tstore.load_trip(trip_id, user_id)
    if trip is None:
        raise APIError(404, "TRIP_NOT_FOUND", "Không tìm thấy chuyến đi.")

    src_day = None
    target_idx = -1
    for d in trip["days"]:
        for i, it in enumerate(d["items"]):
            if it["item_id"] == item_id:
                src_day = d
                target_idx = i
                break
        if src_day is not None:
            break
    if src_day is None:
        raise APIError(404, "ITEM_NOT_FOUND", "Không tìm thấy hoạt động cần chỉnh sửa.")

    src_items = copy.deepcopy(src_day["items"])
    item = src_items[target_idx]
    if planner.is_return_to_stay_item(item):
        raise APIError(
            409,
            "RETURN_TO_STAY_LOCKED",
            "Mục «Về nơi lưu trú» là mốc linh hoạt tự động ghim cuối ngày và không thể chỉnh sửa.",
        )

    if payload.swap_place_id:
        cat = tstore.catalog_by_id(user_id, include_en_route=True)
        rep = cat.get(payload.swap_place_id) or tstore.get_discovered_place(payload.swap_place_id)
        if not rep:
            raise APIError(404, "PLACE_NOT_FOUND", "Không tìm thấy địa điểm thay thế.")
        sm = planner.to_min(payload.start_time or item["start_time"])
        dur = payload.duration_minutes or item["duration_minutes"]
        swapped = planner._place_to_item(rep, start_m=sm, duration_min=dur)
        swapped["item_id"] = item["item_id"]
        swapped["time_locked"] = item.get("time_locked", False)
        swapped["status"] = item["status"]
        src_items[target_idx] = swapped
        item = swapped
    else:
        if payload.title is not None:
            item["title"] = payload.title.strip()
        if payload.notes is not None:
            item["notes"] = payload.notes
        if payload.booking_code is not None:
            item["booking_code"] = payload.booking_code
        if payload.estimated_cost_vnd is not None:
            item["estimated_cost_vnd"] = payload.estimated_cost_vnd
        if payload.start_time is not None or payload.duration_minutes is not None:
            sm = planner.to_min(payload.start_time or item["start_time"])
            dur = int(payload.duration_minutes or item["duration_minutes"])
            item["start_time"] = planner.to_clock(sm)
            item["end_time"] = planner.to_clock(min(planner.to_min("23:59"), sm + dur))
            item["duration_minutes"] = dur

    if payload.time_locked is not None:
        item["time_locked"] = payload.time_locked
    if payload.status is not None:
        item["status"] = payload.status
    original = src_day["items"][target_idx]
    start_changed = item["start_time"] != original["start_time"]
    duration_changed = item["duration_minutes"] != original["duration_minutes"]
    route_changed = (item["status"] == "SKIPPED") != (original["status"] == "SKIPPED")
    changes: dict[int, list[dict[str, Any]]] = {}

    # Move both days as a single versioned write.
    if payload.day_number is not None and payload.day_number != src_day["day_number"]:
        dst_day = next((d for d in trip["days"] if d["day_number"] == payload.day_number), None)
        if dst_day is None:
            raise APIError(404, "DAY_NOT_FOUND", "Ngày đích không tồn tại trong chuyến đi.")
        moved = src_items.pop(target_idx)
        changes[src_day["day_number"]] = planner.ensure_return_to_stay_pinned(
            planner.reflow_day_items(
                src_items,
                stay=trip.get("stay"),
                transport_mode=trip["transport_mode"],
                from_index=target_idx,
            ),
            stay=trip.get("stay"),
            is_final_day=(src_day["day_number"] == len(trip["days"])),
            transport_mode=trip["transport_mode"],
            destination_name=trip.get("destination_name") or "",
        )
        dst_items = copy.deepcopy(dst_day["items"])
        dst_items.append(moved)
        dst_items.sort(key=lambda x: (1 if planner.is_return_to_stay_item(x) else 0, planner.to_min(x["start_time"])))
        changes[dst_day["day_number"]] = planner.ensure_return_to_stay_pinned(
            planner.reflow_day_items(
                dst_items,
                stay=trip.get("stay"),
                transport_mode=trip["transport_mode"],
                from_index=dst_items.index(moved),
                keep_start_id=item_id if start_changed else None,
            ),
            stay=trip.get("stay"),
            is_final_day=(dst_day["day_number"] == len(trip["days"])),
            transport_mode=trip["transport_mode"],
            destination_name=trip.get("destination_name") or "",
        )
    else:
        if start_changed:
            src_items.sort(key=lambda x: (1 if planner.is_return_to_stay_item(x) else 0, planner.to_min(x["start_time"])))
        if start_changed or duration_changed or route_changed or payload.swap_place_id:
            src_items = planner.reflow_day_items(
                src_items,
                stay=trip.get("stay"),
                transport_mode=trip["transport_mode"],
                from_index=min(target_idx, src_items.index(item)),
                keep_start_id=item_id if start_changed else None,
            )
        changes[src_day["day_number"]] = planner.ensure_return_to_stay_pinned(
            src_items,
            stay=trip.get("stay"),
            is_final_day=(src_day["day_number"] == len(trip["days"])),
            transport_mode=trip["transport_mode"],
            destination_name=trip.get("destination_name") or "",
        )

    updated = tstore.replace_trip_days(trip_id, user_id, changes, expected_version=trip["version"])

    assert updated is not None
    enriched = planner.enrich_trip(updated, include_weather=True)
    return {"trip": _resolve_trip_photos(enriched, origin_url)}


@router.delete("/trips/{trip_id}/items/{item_id}")
def delete_trip_item(
    trip_id: str,
    item_id: str,
    request: Request,
    user_id: Annotated[str, Depends(current_user)] = "",
):
    origin_url = _request_origin(request)
    trip = tstore.load_trip(trip_id, user_id)
    if trip is None:
        raise APIError(404, "TRIP_NOT_FOUND", "Không tìm thấy chuyến đi.")
    for d in trip["days"]:
        target_item = next((it for it in d["items"] if it["item_id"] == item_id), None)
        if target_item is not None:
            if planner.is_return_to_stay_item(target_item):
                raise APIError(
                    409,
                    "RETURN_TO_STAY_LOCKED",
                    "Mục «Về nơi lưu trú» được tự động ghim cuối ngày và không thể xóa.",
                )
            remaining = [copy.deepcopy(it) for it in d["items"] if it["item_id"] != item_id]
            deleted_index = next(i for i, it in enumerate(d["items"]) if it["item_id"] == item_id)
            reflowed = planner.reflow_day_items(
                remaining,
                stay=trip.get("stay"),
                transport_mode=trip["transport_mode"],
                from_index=deleted_index,
            )
            reflowed = planner.ensure_return_to_stay_pinned(
                reflowed,
                stay=trip.get("stay"),
                is_final_day=(d["day_number"] == len(trip["days"])),
                transport_mode=trip["transport_mode"],
                destination_name=trip.get("destination_name") or "",
            )
            updated = tstore.replace_day_items(trip_id, user_id, d["day_number"], reflowed, expected_version=trip["version"])
            assert updated is not None
            enriched = planner.enrich_trip(updated, include_weather=True)
            return {"trip": _resolve_trip_photos(enriched, origin_url)}
    raise APIError(404, "ITEM_NOT_FOUND", "Không tìm thấy điểm dừng cần xóa.")


@router.post("/trips/{trip_id}/days/{day_number}/reorder")
def reorder_day(
    trip_id: str,
    day_number: int,
    payload: ReorderDayInput,
    request: Request,
    user_id: Annotated[str, Depends(current_user)] = "",
):
    origin_url = _request_origin(request)
    trip = tstore.load_trip(trip_id, user_id)
    if trip is None:
        raise APIError(404, "TRIP_NOT_FOUND", "Không tìm thấy chuyến đi.")
    day = next((d for d in trip["days"] if d["day_number"] == day_number), None)
    if day is None:
        raise APIError(404, "DAY_NOT_FOUND", "Không tìm thấy ngày cần sắp xếp.")

    by_id = {it["item_id"]: copy.deepcopy(it) for it in day["items"]}
    ordered = [by_id[iid] for iid in dict.fromkeys(payload.item_ids) if iid in by_id]
    seen = {it["item_id"] for it in ordered}
    for it in day["items"]:
        if it["item_id"] not in seen:
            ordered.append(copy.deepcopy(it))

    first_start = planner.to_min(day["items"][0]["start_time"]) if day["items"] else planner.to_min("08:30")
    reflowed = planner.reflow_day_items(
        ordered, stay=trip.get("stay"), transport_mode=trip["transport_mode"], day_start_m=first_start
    )
    reflowed = planner.ensure_return_to_stay_pinned(
        reflowed,
        stay=trip.get("stay"),
        is_final_day=(day_number == len(trip["days"])),
        transport_mode=trip["transport_mode"],
        destination_name=trip.get("destination_name") or "",
    )
    updated = tstore.replace_day_items(trip_id, user_id, day_number, reflowed, expected_version=trip["version"])
    assert updated is not None
    enriched = planner.enrich_trip(updated, include_weather=True)
    return {"trip": _resolve_trip_photos(enriched, origin_url)}


@router.post("/trips/{trip_id}/days/{day_number}/optimize-route")
def optimize_route_for_day(
    trip_id: str,
    day_number: int,
    request: Request,
    user_id: Annotated[str, Depends(current_user)] = "",
):
    origin_url = _request_origin(request)
    trip = tstore.load_trip(trip_id, user_id)
    if trip is None:
        raise APIError(404, "TRIP_NOT_FOUND", "Không tìm thấy chuyến đi.")
    day = next((d for d in trip["days"] if d["day_number"] == day_number), None)
    if day is None:
        raise APIError(404, "DAY_NOT_FOUND", "Không tìm thấy ngày cần tối ưu.")

    note = None
    movable_count = sum(
        1
        for it in day["items"]
        if it.get("status") == "PLANNED"
        and not it.get("time_locked")
        and it["item_type"] not in ("STAY", "TRANSPORT", "NOTE")
        and it.get("lat") is not None
    )
    if movable_count <= 1:
        note = "Ngày này có ít hơn 2 điểm linh hoạt (hoặc các điểm đã khóa giờ cố định) nên giữ nguyên thứ tự hiện tại."
        updated = trip
    else:
        try:
            weather_info = ext.fetch_destination_weather(
                float(trip["destination_lat"]),
                float(trip["destination_lng"]),
                trip["destination_name"],
                start_date=trip["start_date"],
                days=min(7, max(1, len(trip["days"]))),
            )
            day_weather = next(
                (w for w in (weather_info.get("daily") or []) if w.get("date") == day["date"]),
                weather_info,
            )
            prof = tstore.get_traveler_profile(user_id)
            profile_ctx = planner.ai_planner.analyze_traveler_profile_context(
                profile=prof,
                travel_group=trip.get("travel_group") or "SOLO",
                party=trip.get("party"),
                pace=trip.get("pace") or "BALANCED",
                transport_mode=trip.get("transport_mode") or "LOCAL_ONLY",
                trip_interests=trip.get("interests") or [],
            )
            optimized = planner.optimize_day_route(
                day["items"],
                stay=trip.get("stay"),
                transport_mode=trip["transport_mode"],
                day_weather=day_weather,
                profile_ctx=profile_ctx,
            )
        except planner.ScheduleConflict as exc:
            updated = tstore.load_trip(trip_id, user_id) or trip
            note = f"Đã giữ thứ tự hiện tại. {exc}"
        else:
            optimized = planner.ensure_return_to_stay_pinned(
                optimized,
                stay=trip.get("stay"),
                is_final_day=(day_number == len(trip["days"])),
                transport_mode=trip["transport_mode"],
                destination_name=trip.get("destination_name") or "",
            )
            before_ids = [it["item_id"] for it in day["items"]]
            after_ids = [it["item_id"] for it in optimized]
            if before_ids == after_ids:
                note = "Thứ tự hiện tại đã là tuyến hợp lý nhất theo khoảng cách và giờ mở cửa."
            updated = tstore.replace_day_items(trip_id, user_id, day_number, optimized, expected_version=trip["version"])
            assert updated is not None
    enriched = planner.enrich_trip(updated, include_weather=True)
    return {"trip": _resolve_trip_photos(enriched, origin_url), "optimization_note": note}


@router.get("/trips/{trip_id}/items/{item_id}/alternatives")
def get_item_alternatives(
    trip_id: str,
    item_id: str,
    request: Request,
    user_id: Annotated[str, Depends(current_user)] = "",
):
    origin_url = _request_origin(request)
    trip = tstore.load_trip(trip_id, user_id)
    if trip is None:
        raise APIError(404, "TRIP_NOT_FOUND", "Không tìm thấy chuyến đi.")
    used = {
        it["place_id"]
        for d in trip["days"]
        for it in d["items"]
        if it.get("place_id") and it["status"] != "SKIPPED"
    }
    target = None
    for d in trip["days"]:
        for it in d["items"]:
            if it["item_id"] == item_id:
                target = it
                break
        if target:
            break
    if not target:
        raise APIError(404, "ITEM_NOT_FOUND", "Không tìm thấy điểm dừng.")

    want_cat = "CAFE" if target["item_type"] == "CAFE" else ("FOOD" if target["item_type"] == "FOOD" else "SIGHTSEEING")
    t_lat = float(target["lat"]) if target.get("lat") is not None else float(trip["destination_lat"])
    t_lng = float(target["lng"]) if target.get("lng") is not None else float(trip["destination_lng"])
    sm = planner.to_min(target["start_time"])
    em = planner.to_min(target["end_time"])

    pool = [
        _resolve_place_photos(p, origin_url)
        for p in tstore.query_places(
            user_id=user_id,
            destination_id=trip["destination_id"],
            category=want_cat,
            lat=t_lat,
            lng=t_lng,
            radius_km=12.0,
            sort="distance",
            limit=24,
        )
        if p["place_id"] not in used and planner.is_open_for_window(p, sm, em)
    ]
    return {"item_id": item_id, "alternatives": pool[:12]}


@router.get("/trips/{trip_id}/days/{day_number}/map")
def get_day_route_map(
    trip_id: str,
    day_number: int,
    user_id: Annotated[str, Depends(current_user)] = "",
):
    trip = tstore.load_trip(trip_id, user_id)
    if trip is None:
        raise APIError(404, "TRIP_NOT_FOUND", "Không tìm thấy chuyến đi.")
    day = next((d for d in trip["days"] if d["day_number"] == day_number), None)
    if day is None:
        raise APIError(404, "DAY_NOT_FOUND", "Không tìm thấy ngày trong chuyến đi.")

    stay = trip.get("stay")
    mode = trip["transport_mode"]
    markers: list[dict[str, Any]] = []
    if stay and stay.get("lat") is not None and day_number > 1:
        markers.append({
            "id": stay.get("place_id") or "stay-anchor",
            "item_id": None,
            "order": 0,
            "name": stay["name"],
            "address": stay.get("address", ""),
            "lat": float(stay["lat"]),
            "lng": float(stay["lng"]),
            "category": "STAY",
            "status": "STAY",
            "time": "Nơi lưu trú",
        })

    order_num = 1
    for it in day["items"]:
        if it["status"] == "SKIPPED" or it.get("lat") is None or it.get("lng") is None:
            continue
        markers.append({
            "id": it["item_id"],
            "item_id": it["item_id"],
            "order": order_num,
            "name": it["title"],
            "address": it.get("address", ""),
            "lat": float(it["lat"]),
            "lng": float(it["lng"]),
            "category": it["item_type"],
            "status": it["status"],
            "time": f"{it['start_time']}–{it['end_time']}",
        })
        order_num += 1

    waypoints = [(m["lat"], m["lng"]) for m in markers]
    route = ext.fetch_osrm_route_v3(waypoints, transport_mode=mode, alternatives=False)
    # Mobile browsers support three intermediate waypoints. Adjacent links share the boundary stop.
    segments = (
        [ext.build_maps_directions_url(markers[i:i + 5], transport_mode=mode) for i in range(0, len(markers) - 1, 4)]
        if len(markers) > 1 else [ext.build_maps_directions_url(markers, transport_mode=mode)] if markers else []
    )
    gmaps_url = segments[0] if segments else ""

    return {
        "trip_id": trip_id,
        "day_number": day_number,
        "date": day["date"],
        "title": day["title"],
        "center": {"lat": float(trip["destination_lat"]), "lng": float(trip["destination_lng"])},
        "markers": markers,
        "route": route,
        "google_maps_dir_url": gmaps_url,
        "google_maps_segments": segments,
    }


# ==================== SMART SCHEDULE ADJUSTMENT ====================


@router.post("/trips/{trip_id}/replan/propose", status_code=201)
def propose_replan_v3(
    trip_id: str,
    payload: ReplanProposeInput,
    user_id: Annotated[str, Depends(current_user)] = "",
):
    trip = tstore.load_trip(trip_id, user_id)
    if trip is None:
        raise APIError(404, "TRIP_NOT_FOUND", "Không tìm thấy chuyến đi.")
    try:
        result = planner.propose_smart_replan(
            user_id=user_id,
            trip=trip,
            day_number=payload.day_number,
            scenario=payload.scenario,
            delay_minutes=payload.delay_minutes,
            target_item_id=payload.target_item_id,
            essential_kind=payload.essential_kind,
            user_lat=payload.user_lat,
            user_lng=payload.user_lng,
            user_note=payload.user_note,
        )
    except ValueError as exc:
        raise APIError(409, "REPLAN_UNAVAILABLE", str(exc)) from exc

    proposal_id = tstore.save_replan_proposal(
        trip_id=trip_id,
        user_id=user_id,
        day_number=payload.day_number,
        scenario=result["scenario"],
        base_version=trip["version"],
        payload=result,
    )
    public_options = [
        {k: v for k, v in opt.items() if k != "proposed_items"}
        for opt in result["options"]
    ]
    return {
        "proposal_id": proposal_id,
        "trip_id": trip_id,
        "day_number": payload.day_number,
        "scenario": result["scenario"],
        "headline": result["headline"],
        "advice": result["advice"],
        "options": public_options,
    }


@router.post("/trips/{trip_id}/replan/{proposal_id}/apply")
def apply_replan_v3(
    trip_id: str,
    proposal_id: str,
    payload: ReplanApplyInput,
    request: Request,
    user_id: Annotated[str, Depends(current_user)] = "",
):
    origin_url = _request_origin(request)
    prop = tstore.get_replan_proposal(proposal_id, user_id)
    if prop is None or prop["trip_id"] != trip_id:
        raise APIError(404, "PROPOSAL_NOT_FOUND", "Không tìm thấy đề xuất điều chỉnh.")
    if prop["decision"] is not None:
        raise APIError(409, "ALREADY_DECIDED", "Đề xuất này đã được xử lý trước đó.")

    if payload.decision == "REJECT":
        trip = tstore.replace_trip_days(trip_id, user_id, {}, proposal_id=proposal_id)
        assert trip is not None
        return {"decision": "REJECT", "trip": _resolve_trip_photos(planner.enrich_trip(trip), origin_url)}

    opts = prop["payload"].get("options") or []
    chosen = next((o for o in opts if o["option_id"] == payload.option_id), opts[0] if opts and payload.option_id is None else None)
    if not chosen:
        raise APIError(422, "OPTION_NOT_FOUND", "Không tìm thấy phương án được chọn.")

    updated = tstore.replace_trip_days(
        trip_id, user_id, {prop["day_number"]: chosen["proposed_items"]},
        proposal_id=proposal_id, option_id=chosen["option_id"],
    )
    if updated is None:
        raise APIError(404, "TRIP_NOT_FOUND", "Không tìm thấy chuyến đi.")
    enriched = planner.enrich_trip(updated, include_weather=True)
    return {"decision": "ACCEPT", "trip": _resolve_trip_photos(enriched, origin_url)}


# ==================== BOOKINGS, EXPENSES & CHECKLIST ====================


@router.post("/trips/{trip_id}/bookings", status_code=201)
def create_booking_v3(
    trip_id: str,
    payload: BookingInput,
    request: Request,
    user_id: Annotated[str, Depends(current_user)] = "",
):
    origin_url = _request_origin(request)
    updated = tstore.add_booking(trip_id, user_id, payload.model_dump())
    if updated is None:
        raise APIError(404, "TRIP_NOT_FOUND", "Không tìm thấy chuyến đi.")
    return {"trip": _resolve_trip_photos(planner.enrich_trip(updated), origin_url)}


@router.delete("/trips/{trip_id}/bookings/{booking_id}")
def delete_booking_v3(
    trip_id: str,
    booking_id: str,
    request: Request,
    user_id: Annotated[str, Depends(current_user)] = "",
):
    origin_url = _request_origin(request)
    if not tstore.delete_booking(trip_id, user_id, booking_id):
        raise APIError(404, "NOT_FOUND", "Không tìm thấy thông tin đặt chỗ.")
    trip = tstore.load_trip(trip_id, user_id)
    assert trip is not None
    return {"trip": _resolve_trip_photos(planner.enrich_trip(trip), origin_url)}


@router.post("/trips/{trip_id}/expenses", status_code=201)
def create_expense_v3(
    trip_id: str,
    payload: ExpenseInput,
    request: Request,
    user_id: Annotated[str, Depends(current_user)] = "",
):
    origin_url = _request_origin(request)
    entry = tstore.add_expense(trip_id, user_id, payload.model_dump())
    if entry is None:
        raise APIError(404, "TRIP_NOT_FOUND", "Không tìm thấy chuyến đi.")
    trip = tstore.load_trip(trip_id, user_id)
    assert trip is not None
    return {"expense": entry, "trip": _resolve_trip_photos(planner.enrich_trip(trip), origin_url)}


@router.delete("/trips/{trip_id}/expenses/{expense_id}")
def delete_expense_v3(
    trip_id: str,
    expense_id: str,
    request: Request,
    user_id: Annotated[str, Depends(current_user)] = "",
):
    origin_url = _request_origin(request)
    if not tstore.delete_expense(trip_id, user_id, expense_id):
        raise APIError(404, "NOT_FOUND", "Không tìm thấy khoản chi tiêu.")
    trip = tstore.load_trip(trip_id, user_id)
    assert trip is not None
    return {"trip": _resolve_trip_photos(planner.enrich_trip(trip), origin_url)}


@router.post("/trips/{trip_id}/checklist", status_code=201)
def create_checklist_v3(
    trip_id: str,
    payload: ChecklistAddInput,
    user_id: Annotated[str, Depends(current_user)] = "",
):
    item = tstore.add_checklist_item(trip_id, user_id, payload.title, payload.category, payload.reason)
    if item is None:
        raise APIError(404, "TRIP_NOT_FOUND", "Không tìm thấy chuyến đi.")
    return {"item": item}


@router.patch("/trips/{trip_id}/checklist/{item_id}")
def patch_checklist_v3(
    trip_id: str,
    item_id: str,
    payload: ChecklistToggleInput,
    user_id: Annotated[str, Depends(current_user)] = "",
):
    item = tstore.toggle_checklist_item(trip_id, user_id, item_id, payload.is_checked)
    if item is None:
        raise APIError(404, "NOT_FOUND", "Không tìm thấy mục chuẩn bị.")
    return {"item": item}


@router.delete("/trips/{trip_id}/checklist/{item_id}")
def delete_checklist_v3(
    trip_id: str,
    item_id: str,
    user_id: Annotated[str, Depends(current_user)] = "",
):
    if not tstore.delete_checklist_item(trip_id, user_id, item_id):
        raise APIError(404, "NOT_FOUND", "Không tìm thấy mục chuẩn bị.")
    return {"deleted": True}


# ==================== AI CONCIERGE & PROFILE ====================


@router.get("/assistant/history")
def get_assistant_history_v3(
    session_id: str = "default",
    user_id: Annotated[str, Depends(current_user)] = "",
):
    messages = tstore.list_assistant_messages(user_id, session_id=session_id, limit=50)
    if not messages:
        welcome = tstore.save_assistant_message(
            user_id,
            "assistant",
            (
                "Xin chào! Mình là **Trợ lý Du lịch Solo Travelling**.\n\n"
                "Mình có thể giúp bạn tìm điểm đến, gợi ý nơi lưu trú & quán ăn ngon, kiểm tra thời tiết thực tế, "
                "lập lịch trình khoa học, ghi nhanh chi tiêu hoặc điều chỉnh kế hoạch ngay khi thời tiết thay đổi."
            ),
            session_id=session_id,
            quick_replies=[
                "Lập lịch trình Đà Lạt 3 ngày",
                "Quán ăn ngon ở Đà Lạt buổi tối",
                "Thời tiết Đà Lạt tuần này thế nào?",
                "Gợi ý điểm đến ở Đà Nẵng",
            ],
        )
        messages = [welcome]
    return {"messages": messages}


@router.post("/assistant/chat")
def send_assistant_chat_v3(
    payload: ConciergeChatInput,
    request: Request,
    user_id: Annotated[str, Depends(current_user)] = "",
):
    origin_url = _request_origin(request)
    active_trip = None
    if payload.trip_id:
        active_trip = tstore.load_trip(payload.trip_id, user_id)
    else:
        trips = tstore.list_trips(user_id)
        if trips:
            active_trip = tstore.load_trip(trips[0]["trip_id"], user_id)

    res = travel_ai.chat_with_concierge(
        user_id,
        payload.message.strip(),
        session_id=payload.session_id,
        destination_id=payload.destination_id,
        active_trip=active_trip,
        current_lat=payload.current_lat,
        current_lng=payload.current_lng,
    )
    # Resolve relative photo URLs on inline PLACE_LIST cards
    for card in res["message"].get("rich_cards") or []:
        if card.get("type") == "PLACE_LIST":
            card["places"] = [_resolve_place_photos(p, origin_url) for p in card.get("places") or []]
    return res


@router.delete("/assistant/history")
def reset_assistant_history_v3(
    session_id: str = "default",
    user_id: Annotated[str, Depends(current_user)] = "",
):
    tstore.clear_assistant_messages(user_id, session_id=session_id)
    return {"status": "cleared"}


@router.post("/assistant/import-social", status_code=201)
def import_social_v3(
    payload: SocialImportV3Input,
    request: Request,
    user_id: Annotated[str, Depends(current_user)] = "",
):
    origin_url = _request_origin(request)
    res = travel_ai.extract_place_from_social_v3(
        user_id,
        payload.raw_text,
        platform=payload.platform,
        destination_id=payload.destination_id,
    )
    res["place"] = _resolve_place_photos(res["place"], origin_url)
    return res


@router.get("/profile")
def get_profile_v3(user_id: Annotated[str, Depends(current_user)] = ""):
    return {"profile": tstore.get_traveler_profile(user_id)}


@router.put("/profile")
def update_profile_v3(
    payload: TravelerProfileInput,
    user_id: Annotated[str, Depends(current_user)] = "",
):
    profile = tstore.upsert_traveler_profile(user_id, payload.model_dump(exclude_none=True))
    return {"profile": profile}
