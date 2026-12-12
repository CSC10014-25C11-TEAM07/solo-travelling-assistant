"""F01 contract: GET recommendations, repeated interests, authenticated, max 3."""

import base64
from functools import lru_cache
import hmac
from importlib import import_module
import os
from pathlib import Path
import re
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Header, Query, Request
from fastapi.responses import FileResponse, JSONResponse
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import BaseModel, ConfigDict, Field

import catalog_import_utils as ciu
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
    limit: int = Query(default=1000, ge=1, le=2000),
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

    # Prefer persistent uploaded photos directory (survives PythonAnywhere release swaps), then bundled static dir
    uploaded_dir = ustore.get_uploaded_photos_dir()
    for base_dir in (uploaded_dir, PLACES_PHOTOS_DIR):
        if not base_dir.is_dir():
            continue
        candidate = base_dir / filename
        if candidate.is_symlink():
            continue
        resolved = candidate.resolve()
        if resolved.is_relative_to(base_dir) and resolved.is_file():
            return FileResponse(
                resolved,
                media_type=ciu.media_type_for_filename(filename),
                headers={"Cache-Control": "public, max-age=86400"},
            )
    return JSONResponse(status_code=404, content={"code": "NOT_FOUND", "message": "Không tìm thấy ảnh."})


def _verify_admin_import_token(x_admin_token: str | None) -> JSONResponse | None:
    expected = (os.environ.get("STA_ADMIN_IMPORT_TOKEN") or "").strip()
    if not expected:
        return JSONResponse(
            status_code=503,
            content={
                "code": "ADMIN_IMPORT_DISABLED",
                "message": "Tính năng nạp danh mục quản trị chưa được bật (thiếu STA_ADMIN_IMPORT_TOKEN trên backend).",
            },
        )
    provided = (x_admin_token or "").strip()
    if not provided or not hmac.compare_digest(provided, expected):
        return JSONResponse(
            status_code=401,
            content={
                "code": "INVALID_ADMIN_TOKEN",
                "message": "Admin token không hợp lệ.",
            },
        )
    return None


class AdminImportRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    places: list[dict[str, Any]] = Field(min_length=1, max_length=250)
    photos_base64: dict[str, str] = Field(default_factory=dict)
    dry_run: bool = False
    skip_invalid: bool = False


@router.post("/admin/import")
def admin_import_places(
    payload: AdminImportRequest,
    x_admin_token: Annotated[str | None, Header(alias="X-Admin-Token")] = None,
):
    auth_err = _verify_admin_import_token(x_admin_token)
    if auth_err is not None:
        return auth_err

    # Validate uploaded photos first
    decoded_photos: dict[str, bytes] = {}
    photo_errors: list[str] = []
    for raw_name, b64_data in payload.photos_base64.items():
        try:
            raw_bytes = base64.b64decode(b64_data, validate=True)
        except Exception:
            photo_errors.append(f"Ảnh '{raw_name}': nội dung base64 không hợp lệ.")
            continue
        ok, info, safe_name = ciu.validate_photo_bytes(raw_name, raw_bytes)
        if not ok:
            photo_errors.append(info)
            continue
        decoded_photos[safe_name] = raw_bytes

    if photo_errors:
        return JSONResponse(
            status_code=422,
            content={
                "code": "INVALID_PHOTO_PAYLOAD",
                "message": "Có ảnh không hợp lệ trong gói import.",
                "errors": photo_errors,
            },
        )

    existing_by_id = {item["place_id"]: dict(item) for item in ustore.load_rich_catalog()}
    accepted: list[dict[str, Any]] = []
    inserted_ids: list[str] = []
    updated_ids: list[str] = []
    row_errors: list[str] = []

    for idx, raw_row in enumerate(payload.places, start=1):
        row_label = str(raw_row.get("_row_label") or f"Dòng {idx}")
        normalized, err, action = ciu.normalize_and_validate_place(
            raw_row, existing_by_id, row_label=row_label
        )
        if err or normalized is None:
            row_errors.append(err or f"{row_label}: lỗi không xác định.")
            continue
        accepted.append(normalized)
        existing_by_id[normalized["place_id"]] = normalized
        if action == "UPDATE":
            updated_ids.append(normalized["place_id"])
        else:
            inserted_ids.append(normalized["place_id"])

    if row_errors and not payload.skip_invalid:
        return JSONResponse(
            status_code=422,
            content={
                "code": "VALIDATION_ERROR",
                "message": f"Phát hiện {len(row_errors)} dòng lỗi; chưa ghi dữ liệu nào.",
                "dry_run": payload.dry_run,
                "errors": row_errors,
                "valid_count": len(accepted),
            },
        )

    saved_photos: list[str] = []
    if not payload.dry_run and accepted:
        if decoded_photos:
            photos_dir = ustore.get_uploaded_photos_dir()
            photos_dir.mkdir(parents=True, exist_ok=True)
            for fname, data in decoded_photos.items():
                dest = (photos_dir / fname).resolve()
                if dest.is_relative_to(photos_dir):
                    dest.write_bytes(data)
                    saved_photos.append(fname)
        ustore.upsert_catalog_overrides(accepted)

    return {
        "dry_run": payload.dry_run,
        "inserted_count": len(inserted_ids),
        "updated_count": len(updated_ids),
        "skipped_count": len(row_errors),
        "inserted_ids": inserted_ids,
        "updated_ids": updated_ids,
        "saved_photos": saved_photos,
        "errors": row_errors,
        "total_catalog_count": len(existing_by_id),
    }


@router.get("/admin/export")
def admin_export_overrides(
    x_admin_token: Annotated[str | None, Header(alias="X-Admin-Token")] = None,
):
    auth_err = _verify_admin_import_token(x_admin_token)
    if auth_err is not None:
        return auth_err
    overrides = ustore.list_catalog_overrides()
    merged = ustore.load_rich_catalog()
    return {
        "overrides_count": len(overrides),
        "total_catalog_count": len(merged),
        "overrides": overrides,
    }


@router.get("/categories/summary")
def place_categories_summary(account=Depends(authenticate)):
    if isinstance(account, JSONResponse):
        return account
    all_places = ustore.query_rich_places(user_id=account["user_id"], limit=2000)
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

