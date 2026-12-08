# Solo Travelling — Features & Changes Log

Reverse-chronological log of product features, UI/UX improvements, backend APIs, and technical fixes, starting with the newest updates.

---

## [2026-12-08 · Batch 2] — Curated Đà Lạt Catalog Expansion (228 → 483 Places) & UI/API Limit Sync

### Added
- **255 Cleaned Verified Đà Lạt Places + Real Google Maps Photos** (`backend/data/dalat_rich_catalog.json`, `backend/static/places/`):
  - Cleaned & deduplicated 472 Apify Google Maps JSON items (`rating >= 4.2`, `reviewsCount >= 25` or `>= 15` for niche sightseeing/motorbike rentals; excluded spam/karaoke/charity/duplicate pins), adding **255 verified places** (`+121 FOOD`, `+65 COFFEE`, `+30 STAY`, `+20 UTILITY` motorbike rentals, `+19 SIGHTSEEING`).
  - Expanded total verified catalog from **`228 → 483`** records (**`463` curated in-city Đà Lạt places**, `STAY: 87`, `COFFEE: 116`, `FOOD: 177`, `SIGHTSEEING: 64`, `UTILITY: 34`, `EN_ROUTE_REST: 5`).
  - Downloaded and compressed **255/255** real Google Maps photos locally into 560px progressive JPEGs (`+8.84 MB` total; all 483 entries verified with valid local images).

### Changed
- **Cross-Layer UI & API Limit Sync** (per `.agent/rules/project-rules.md` Section 5):
  - Raised `mobile/src/app/(tabs)/explore.tsx` (`limit: 500 → 1000`), `mobile/src/components/travel/PreferredLocationPickerModal.tsx` (`100/180 → 150/450`), `mobile/src/components/v2/PlanBuilderModal.tsx` (`100/500 → 150/1000`), and backend default limits (`backend/travel_api.py`, `backend/places_api.py`: default `500`, max `1000`) so Explore & pickers display all `463` curated Đà Lạt places without truncation.

---

## [2026-12-08] — Curated Catalog Expansion (228 Places), Dynamic Import Toolkit & UI Count Sync

### Added
- **Dynamic Catalog Import Toolkit** (`backend/catalog_import_utils.py`, `backend/scripts/import_places.py`, `backend/data/places_import_template.csv`, `backend/data/IMPORT_TEMPLATE_GUIDE.md`, `backend/tests/test_catalog_import.py`):
  - Added SQLite `catalog_places_overrides` table and persistent `place_photos/` storage in `backend/upgrade_store.py` so newly imported places & photos appear live without redeploying code.
  - Added fail-closed `X-Admin-Token` endpoints `POST /api/v1/places/admin/import` and `GET /api/v1/places/admin/export` in `backend/places_api.py`.
  - Built zero-dependency CSV/XLSX/JSON CLI importer with strict coordinate/hours/price validation, `< 150m` smart duplicate upsert, local/URL photo caching, `--dry-run`, and `--export-snapshot`.
- **120 Cleaned Verified Đà Lạt Places + Real Photos** (`backend/data/dalat_rich_catalog.json`, `backend/static/places/`):
  - Cleaned & deduplicated 200 Apify Google Maps rows into 120 verified additions (`+41 STAY`, `+35 FOOD`, `+27 COFFEE`, `+17 SIGHTSEEING`), expanding the catalog from `108 → 228` total records (`208` in-city curated Đà Lạt places).
  - Downloaded all 120 Google Maps photos locally and optimized all 219 static place photos (`49.18 MB → 11.26 MB`, 640px progressive JPEG).

### Changed & Fixed
- **Cross-Layer UI & API Place Count Sync**:
  - Updated `GET /api/v3/explore/places` (`backend/travel_api.py`) to compute and return true `total` matched records before applying `limit` (raised `limit <= 1000`, default `250`) and added `places_count` to `GET /api/v3/destinations/search`.
  - Updated `mobile/src/app/(tabs)/explore.tsx` (`limit: 500`, rendering API `res.total` on both Map pill & List header) so Explore displays all `208` curated Đà Lạt places instead of truncating at `120`.
  - Raised picker limits in `mobile/src/components/travel/PreferredLocationPickerModal.tsx` (`100` stays / `180` places) and `mobile/src/components/v2/PlanBuilderModal.tsx` (`100` stays / `500` places), and made `backend/ai_service.py` catalog count copy & citations dynamic.
- **Mobile Route Type Fix & PythonAnywhere Deploy Reliability**:
  - Fixed stale `router.replace('/plan') → '/(tabs)/trip'` in `mobile/src/components/glass/travel-ui.tsx`.
  - Added automatic stale release archive pruning and non-secret HTTP error logging in `backend/scripts/deploy_pythonanywhere.py`.

---

## [Unreleased · 2026-12-08] — Create Trip Module Overhaul (`vndt4-personal-dev`)

> Detailed breakdown: [2026-12-08-create-trip-overhaul.md](./2026-12-08-create-trip-overhaul.md)

### Added
- **Traveloka-Style Date Range Calendar Modal** (`mobile/src/components/travel/TravelDateRangeModal.tsx`):
  - Full-sheet vertically scrollable 12-month calendar with sky-blue header (`Ngày Ở · Thời gian đi`), sticky active month header with month-jump chevrons (`∧` / `∨`), and Monday–Sunday weekday grid (`Cn` and fixed Vietnamese holidays highlighted in red).
  - Connected blue range selection strip with ringed white start/end date circles, disabled past dates, and 1–14 day trip-span enforcement.
  - Sticky bottom summary bar showing **Ngày đi**, **Ngày về**, trip duration badge (`XN(X-1)Đ` / `1 ngày`), and orange **`Tiếp tục`** CTA.
- **Searchable Preferred Location Selector Modal** (`mobile/src/components/travel/PreferredLocationPickerModal.tsx`):
  - **Nơi lưu trú / Khu vực** tab: live search across curated stays and OpenStreetMap geocoding (`/api/v3/geocode`), AI auto-selection option, and custom stay entry (name, address, nightly price).
  - **Điểm muốn ghé** tab: searchable multi-select (up to 10 places, including Saved Places) wired into `must_include_place_ids`.
- **Backend AI Budget Estimation Endpoint** (`POST /api/v3/trips/estimate-budget`):
  - Implemented `estimate_trip_budget(...)` in `backend/planner_engine.py` and exposed it via `backend/travel_api.py` (with typed client `estimateTripBudgetV3` in `mobile/src/services/travel-api.ts`).
  - Returns `recommended_budget_vnd`, min/max range, itemized breakdown (`stay_vnd`, `transport_vnd`, `food_vnd`, `activities_vnd`, `buffer_vnd`), `recommended_stay`, and Vietnamese explanation.
- **Automated Regression Coverage** (`backend/tests/test_travel_v3.py`):
  - Added `test_ai_budget_estimation_and_ai_handover_trip_generation` verifying budget estimation across 1-day, 3-day, curated, and non-curated cities, 14-day validation, full AI hand-off, and must-visit place pinning.

### Changed
- **Step 1 — Time / Duration (`Thời gian`)** (`mobile/src/components/travel/TripWizardModal.tsx`):
  - Replaced duration preset chips, day stepper, and manual `YYYY-MM-DD` text input with a Traveloka-style date range card launching `TravelDateRangeModal`, keeping arrival/departure time inputs underneath.
- **Step 2 — Budget (`Ngân sách`)** (`mobile/src/components/travel/TripWizardModal.tsx`):
  - Removed all preset budget chips (`BUDGET_PRESETS`) and enforced **mandatory** custom VND input (`>= 200.000 đ`) with live thousand-separator formatting and inline validation.
  - Added **"Gợi ý từ AI (AI Suggestion)"** directly beneath the budget input: activating it fetches and renders the AI-estimated budget & category breakdown inline on screen and hands accommodation and itinerary selection completely over to AI (`ai_suggested_budget: true`).
- **Step 2 — Accommodation → Preferred Location Selector** (`mobile/src/components/travel/TripWizardModal.tsx`):
  - Replaced the basic 3-chip stay selector with a combined stay/area & must-visit place card connected to `PreferredLocationPickerModal`, plus a clear AI-managed state card when Budget AI Suggestion mode is active.

---

## [2026-12-07] — Multi-Destination Commercial Platform v3 (`92c571a`)

- Rebuilt Solo Travelling into a multi-destination, transport-agnostic, multi-trip commercial platform (`/api/v3`, `travel_schema.sql`, `travel_store.py`, `planner_engine.py`, `travel_ai.py`, `external_services.py`).
- Added 8 built-in Vietnamese destinations (`destinations.json`) with deeply curated Đà Lạt data plus live OSM Overpass/Nominatim discovery, Open-Meteo weather, and OSRM road routing.
- Launched 5-tab commercial mobile UI (`Khám phá`, `Bản đồ`, `Chuyến đi`, `Trợ lý AI`, `Đã lưu`) with direct timeline editing, route optimization, preview-before-apply smart replanning, bookings, expenses, checklists, and wishlist.

---

## [2026-12-06] — AI Assistant CSC10014 Upgrade & Review Fixes (`3891897`)

- Upgraded AI assistant grounding, safety guardrails, intent routing, and offline deterministic evaluation suite (`eval/run_eval.py`, 60/60 cases passing in `eval/EVAL_REPORT.md`).
- Resolved user review defects across AI tool actions and schedule invariants.

---

## [2026-12-05] — Planning Studio, UI Redesign & Media/Map Fixes (`236d5ef`, `cd9db28`, `f7fccf0`, `b789313`)

- Redesigned `PlanBuilderModal` with progressive disclosure, AI budget compliance, and place diversity improvements.
- Enforced HTTPS photo URLs, fixed Home bento flex layout, improved Leaflet OSM map gestures, and stabilized Demo Ride ADAPT.
- Introduced Sylvan Liquid Glass / Highland Editorial Bento UI with Light/Dark/System theme switching and verified Đà Lạt place photos.

---

## [2026-12-03 – 2026-12-04] — AI Co-Pilot, ADAPT v2 & Deployment Fixes (`48e1f5c` – `51625b7`)

- Added AI Co-Pilot, 3-step Planning Studio, live journey map, and 1-tap ADAPT v2 flows.
- Fixed PythonAnywhere ASGI reload endpoint and optimized GitHub Actions APK preview workflow triggers.
