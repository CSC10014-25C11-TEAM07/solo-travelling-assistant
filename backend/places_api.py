"""F01 contract: GET recommendations, repeated interests, authenticated, max 3."""

from functools import lru_cache
from importlib import import_module
from pathlib import Path
import re
from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request
from fastapi.responses import FileResponse, JSONResponse
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import BaseModel

from place_catalog import PlaceCatalog
from place_models import INTEREST_LABELS
import upgrade_store as ustore

router = APIRouter(prefix="/api/v1/places", tags=["Gợi ý địa điểm F01"])
bearer = HTTPBearer(auto_error=False)
PLACES_PHOTOS_DIR = (Path(__file__).resolve().parent / "static" / "places").resolve()


def _is_local_host(host: str) -> bool:
    bare = host.split(":")[0].strip("[]").lower()
    if bare in ("localhost", "127.0.0.1", "0.0.0.0", "testserver", "::1"):
        return True
    return bool(re.match(r"^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)", bare))


def _request_origin(request: Request) -> str:
    base = str(request.base_url).rstrip("/")
    if not base.startswith("http://"):
        return base
    proto = (request.headers.get("x-forwarded-proto") or "").split(",")[0].strip().lower()
    forwarded = (request.headers.get("forwarded") or "").lower()
    ssl = (request.headers.get("x-forwarded-ssl") or "").strip().lower()
    host = request.headers.get("host") or (request.url.netloc if request.url else "")
    if proto == "https" or "proto=https" in forwarded or ssl == "on" or (host and not _is_local_host(host)):
        return "https://" + base[len("http://"):]
    return base


def _with_resolved_photo(place: dict, origin: str) -> dict:
    img = place.get("image_url")
    if isinstance(img, str) and img.startswith("/"):
        return {**place, "image_url": f"{origin}{img}"}
    return place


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
    request: Request,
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
    origin = _request_origin(request)
    resolved = [_with_resolved_photo(item, origin) for item in places]
    return {"total": len(resolved), "places": resolved}


@router.get("/photos/{filename}")
def get_place_photo(filename: str):
    if not re.fullmatch(r"[a-z0-9_-]+\.(jpg|jpeg|png|webp)", filename):
        return JSONResponse(status_code=404, content={"code": "NOT_FOUND", "message": "Không tìm thấy ảnh."})
    path = (PLACES_PHOTOS_DIR / filename).resolve()
    if not path.is_relative_to(PLACES_PHOTOS_DIR) or not path.is_file():
        return JSONResponse(status_code=404, content={"code": "NOT_FOUND", "message": "Không tìm thấy ảnh."})
    return FileResponse(path, media_type="image/jpeg", headers={"Cache-Control": "public, max-age=2592000"})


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
def get_rich_place(place_id: str, request: Request, account=Depends(authenticate)):
    if isinstance(account, JSONResponse):
        return account
    catalog_map = ustore.rich_catalog_by_id(account["user_id"])
    place = catalog_map.get(place_id)
    if place is None:
        return JSONResponse(status_code=404, content={"code": "NOT_FOUND", "message": "Không tìm thấy địa điểm."})
    origin = _request_origin(request)
    # Suggest up to 8 nearby complementary places so mobile "Làm mới" can cycle smoothly
    nearby = [
        _with_resolved_photo(item, origin)
        for item in ustore.query_rich_places(
            user_id=account["user_id"], lat=place["lat"], lng=place["lng"], radius_km=8.0, limit=14
        )
        if item["place_id"] != place_id
    ][:8]
    return {"place": _with_resolved_photo(place, origin), "nearby": nearby}

