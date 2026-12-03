"""F01 contract: GET recommendations, repeated interests, authenticated, max 3."""

from functools import lru_cache
from importlib import import_module
from typing import Annotated

from fastapi import APIRouter, Depends, Query
from fastapi.responses import JSONResponse
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import BaseModel

from place_catalog import PlaceCatalog
from place_models import INTEREST_LABELS
import upgrade_store as ustore

router = APIRouter(prefix="/api/v1/places", tags=["Gợi ý địa điểm F01"])
bearer = HTTPBearer(auto_error=False)


def authenticate(credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer)]):
    if credentials is None:
        return JSONResponse(status_code=401, content={
            "code": "AUTH_REQUIRED", "message": "Vui lòng đăng nhập.",
        })
    try:
        auth = import_module("auth")
    except ModuleNotFoundError as error:
        if error.name != "auth":
            raise
        # PR #12 owns authentication. Fail closed until it is available.
        return JSONResponse(status_code=503, content={
            "code": "AUTH_NOT_READY", "message": "Dịch vụ tài khoản chưa được ghép.",
        })
    return auth.session_response(credentials)


@lru_cache(maxsize=1)
def get_catalog():
    return PlaceCatalog.load()


class Recommendation(BaseModel):
    place_id: str
    name: str
    image_url: str | None
    reason: str


class Recommendations(BaseModel):
    places: list[Recommendation]


@router.get("/recommendations", response_model=Recommendations, responses={
    401: {"description": "Phiên đăng nhập không hợp lệ hoặc thiếu Bearer token"},
    422: {"description": "VALIDATION_ERROR, field interests"},
    503: {"description": "Dịch vụ tài khoản chưa được ghép"},
})
def recommendations(
    interests: Annotated[list[str] | None, Query(description=(
        "Mã sở thích; lặp interests cho nhiều lựa chọn: nature, coffee, culture, food"
    ))] = None,
    account=Depends(authenticate),
    catalog: PlaceCatalog = Depends(get_catalog),
):
    if isinstance(account, JSONResponse):
        return account
    if not interests or any(value not in INTEREST_LABELS for value in interests):
        return JSONResponse(status_code=422, content={
            "code": "VALIDATION_ERROR",
            "message": "Chọn ít nhất một sở thích hợp lệ: nature, coffee, culture, food.",
            "field": "interests",
        })
    return catalog.recommend(interests)


@router.get("")
def list_rich_places(
    category: str | None = Query(default=None, description="STAY, COFFEE, FOOD, SIGHTSEEING, EN_ROUTE_REST, UTILITY"),
    interest: str | None = Query(default=None),
    environment: str | None = Query(default=None, description="INDOOR, OUTDOOR, MIXED"),
    road_difficulty: str | None = Query(default=None, description="EASY, MODERATE, STEEP_PASS"),
    max_price: int | None = Query(default=None, ge=0),
    solo_friendly: bool | None = Query(default=None),
    q: str | None = Query(default=None),
    lat: float | None = Query(default=None),
    lng: float | None = Query(default=None),
    radius_km: float | None = Query(default=None, gt=0),
    limit: int = Query(default=100, ge=1, le=200),
    account=Depends(authenticate),
):
    if isinstance(account, JSONResponse):
        return account
    places = ustore.query_rich_places(
        user_id=account["user_id"],
        category=category,
        interest=interest,
        environment=environment,
        road_difficulty=road_difficulty,
        max_price=max_price,
        solo_friendly=solo_friendly,
        q=q,
        lat=lat,
        lng=lng,
        radius_km=radius_km,
        limit=limit,
    )
    return {"total": len(places), "places": places}


@router.get("/categories/summary")
def place_categories_summary(account=Depends(authenticate)):
    if isinstance(account, JSONResponse):
        return account
    all_places = ustore.query_rich_places(user_id=account["user_id"], limit=200)
    counts: dict[str, int] = {}
    for item in all_places:
        cat = item["category"]
        counts[cat] = counts.get(cat, 0) + 1
    return {"total": len(all_places), "counts": counts}


@router.get("/{place_id}")
def get_rich_place(place_id: str, account=Depends(authenticate)):
    if isinstance(account, JSONResponse):
        return account
    catalog_map = ustore.rich_catalog_by_id(account["user_id"])
    place = catalog_map.get(place_id)
    if place is None:
        return JSONResponse(status_code=404, content={"code": "NOT_FOUND", "message": "Không tìm thấy địa điểm."})
    # Also suggest 3 nearby complementary places
    nearby = [
        item for item in ustore.query_rich_places(
            user_id=account["user_id"], lat=place["lat"], lng=place["lng"], radius_km=6.0, limit=10
        )
        if item["place_id"] != place_id
    ][:3]
    return {"place": place, "nearby": nearby}

