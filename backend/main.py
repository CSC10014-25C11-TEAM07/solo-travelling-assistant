import json
import os
import sqlite3
from pathlib import Path
from contextlib import asynccontextmanager

try:
    from dotenv import load_dotenv

    load_dotenv(Path(__file__).resolve().parent / ".env", override=False)
except Exception:
    pass

from fastapi import FastAPI, HTTPException, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse

import auth
import itinerary_store as store
import travel_store as tstore
import planner_engine
import upgrade_store as ustore
from itinerary_api import APIError, mock_plan, router as itinerary_router
from places_api import router as places_router
from adapt_api import router as adapt_router
from profile_api import router as profile_router
from ai_assistant_api import router as ai_router
from plan_v2 import router as plan_v2_router
from adapt_v2 import router as adapt_v2_router
from tracking_api import router as tracking_router
from travel_api import router as travel_v3_router


@asynccontextmanager
async def lifespan(app):
    auth.init_auth_db()
    auth.init_sessions_db()
    store.initialize()
    from adapt_store import initialize
    initialize()
    ustore.initialize_upgrade_db()
    tstore.initialize_travel_db()
    yield


def create_app(plan_provider=mock_plan, option_validator=None, *, catalog_provider=None, gemini_adapt=False):
    app = FastAPI(title="Solo Travelling Assistant", lifespan=lifespan)
    web_origins = os.environ.get(
        "EXPO_WEB_ORIGINS", "http://localhost:8081,http://127.0.0.1:8081,http://localhost:8082,http://127.0.0.1:8082"
    )
    app.add_middleware(
        CORSMiddleware,
        allow_origins=[origin.strip() for origin in web_origins.split(",") if origin.strip()],
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE"],
        allow_headers=["Content-Type", "Authorization"],
    )
    app.state.plan_provider = plan_provider
    app.state.option_validator = option_validator
    app.state.catalog_provider = catalog_provider
    app.state.gemini_adapt = gemini_adapt
    app.include_router(auth.router)
    app.include_router(places_router)
    app.include_router(itinerary_router)
    app.include_router(adapt_router)
    app.include_router(profile_router)
    app.include_router(ai_router)
    app.include_router(plan_v2_router)
    app.include_router(adapt_v2_router)
    app.include_router(tracking_router)
    app.include_router(travel_v3_router)

    @app.exception_handler(APIError)
    async def api_error(request: Request, error: APIError):
        return JSONResponse(
            status_code=error.status,
            content={"code": error.code, "message": error.message},
        )

    @app.exception_handler(planner_engine.ScheduleConflict)
    @app.exception_handler(tstore.TripWriteConflict)
    async def trip_conflict(request: Request, error: ValueError | tstore.TripWriteConflict):
        return JSONResponse(status_code=409, content={"code": "SCHEDULE_CONFLICT", "message": str(error)})

    app.add_exception_handler(RequestValidationError, auth.handle_validation_error)

    @app.exception_handler(sqlite3.Error)
    async def storage_error(request: Request, error: sqlite3.Error):
        return JSONResponse(
            status_code=500,
            content={"code": "SERVER_ERROR", "message": "Không thể lưu hoặc đọc dữ liệu."},
        )

    @app.get("/health")
    def health(response: Response):
        release = os.environ.get("STA_RELEASE_SHA") or os.environ.get("RAILWAY_GIT_COMMIT_SHA")
        if release:
            response.headers["X-STA-Release"] = release
            response.headers["Cache-Control"] = "no-store"
        return {"status": "ok"}

    @app.get("/health/ai")
    def health_ai(response: Response):
        import llm_client

        release = os.environ.get("STA_RELEASE_SHA") or os.environ.get("RAILWAY_GIT_COMMIT_SHA")
        if release:
            response.headers["X-STA-Release"] = release
            response.headers["Cache-Control"] = "no-store"
        return {"status": "ok", "ai": llm_client.active_ai_config_summary()}

    def _resolve_login_videos_dir() -> Path | None:
        env_dir = (os.environ.get("LOGIN_VIDEOS_DIR") or "").strip()
        candidates: list[Path] = []
        if env_dir:
            candidates.append(Path(env_dir))
        repo_root = Path(__file__).resolve().parent.parent
        candidates.append(repo_root / "mobile" / "public" / "videos")
        for candidate in candidates:
            if candidate.is_dir():
                return candidate
        return None

    @app.get("/api/v1/media/login-videos")
    def list_login_videos():
        videos_dir = _resolve_login_videos_dir()
        if not videos_dir:
            return {"videos": []}
        files = sorted(
            [p.name for p in videos_dir.iterdir() if p.is_file() and p.suffix.lower() == ".mp4"]
        )
        return {
            "videos": [
                {"filename": name, "url": f"/media/login-videos/{name}"}
                for name in files
            ]
        }

    @app.get("/media/login-videos/{filename}")
    @app.head("/media/login-videos/{filename}")
    def serve_login_video(filename: str):
        videos_dir = _resolve_login_videos_dir()
        if not videos_dir:
            raise HTTPException(status_code=404, detail="Login videos directory not found.")
        safe_name = Path(filename).name
        if safe_name != filename or not safe_name.lower().endswith(".mp4"):
            raise HTTPException(status_code=400, detail="Invalid video filename.")
        target = (videos_dir / safe_name).resolve()
        try:
            target.relative_to(videos_dir.resolve())
        except ValueError:
            raise HTTPException(status_code=400, detail="Invalid video path.")
        if not target.is_file():
            raise HTTPException(status_code=404, detail="Video not found.")
        return FileResponse(
            path=str(target),
            media_type="video/mp4",
            headers={"Cache-Control": "public, max-age=86400"},
        )

    return app


def configured_app():
    if os.environ.get("ADAPT_MODE") == "VERIFIED":
        from adapt_f05.catalog import Catalog
        from f05_provider import make_catalog_provider, make_option_validator
        from plan_f02 import PlanProvider

        from place_catalog import PlaceCatalog
        from places_api import get_catalog
        from android_demo import router as demo_router
        data = Path(__file__).with_name("data") / "android"
        routes = json.loads((data / "routes.json").read_text(encoding="utf-8-sig"))
        templates = {len(route["days"]): route for route in routes}
        if len(routes) != 2 or set(templates) != {3, 4}:
            raise ValueError("Cần một tuyến nguồn 3 ngày và một tuyến nguồn 4 ngày.")
        catalog = Catalog.load(data, [], mode="VERIFIED")
        provider = make_catalog_provider(data, templates, mode="VERIFIED")
        app = create_app(
            plan_provider=PlanProvider(catalog, templates),
            catalog_provider=provider,
            option_validator=make_option_validator(provider),
            gemini_adapt=True,
        )
        recommendations = PlaceCatalog.load(data)
        app.dependency_overrides[get_catalog] = lambda: recommendations
        app.state.release_catalog = recommendations
        app.include_router(demo_router)
        return app
    if os.environ.get("ADAPT_MODE") != "MOCK":
        return create_app()

    from demo_reset import DATA_DIR, DEFAULT_DATABASE, checked_database, load_bundle
    from adapt_f05.catalog import Catalog
    from adapt_f05.ranking import RuleRanker
    from f05_provider import make_catalog_provider, make_option_validator
    from plan_f02 import PlanProvider, mock_templates

    database = Path(os.environ.get("ADAPT_MOCK_DB", str(DEFAULT_DATABASE)))
    days = int(os.environ.get("ADAPT_MOCK_DAYS", "4"))
    scenario = os.environ.get("ADAPT_MOCK_SCENARIO", "T06")
    bundle = load_bundle(days, scenario)
    auth.DB_PATH = checked_database(database)
    routes = json.loads((DATA_DIR / "handoff/routes_mock.json").read_text(encoding="utf-8-sig"))
    snapshots = {
        route["route_id"]: json.loads((DATA_DIR / route["snapshot"]).read_text(encoding="utf-8-sig"))
        for route in routes
    }
    catalog_path = DATA_DIR / bundle.catalog_path
    provider = make_catalog_provider(
        catalog_path, {len(route["days"]): route for route in routes}, mode="MOCK"
    )
    ranker = os.environ.get("STA_RANKER", "RULES")
    if ranker not in ("RULES", "GEMINI"):
        raise ValueError("STA_RANKER must be RULES or GEMINI")
    gemini = ranker == "GEMINI"
    plan = PlanProvider(
        Catalog.load(catalog_path, [], mode="MOCK"),
        mock_templates(routes, snapshots),
        ranker=None if gemini else RuleRanker(),
    )
    return create_app(
        plan_provider=plan, catalog_provider=provider,
        option_validator=make_option_validator(provider), gemini_adapt=gemini,
    )


app = configured_app()
