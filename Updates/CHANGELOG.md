# Solo Travelling — Features & Changes Log

Reverse-chronological log of product features, UI/UX improvements, backend APIs, and technical fixes, starting with the newest updates.

---

## [Unreleased · 2026-12-08] — AI Assistant Composer

- Open a dedicated, focused message composer over a blurred chat when tapping the AI Assistant input. The multiline field and send button remain above the Android keyboard. Closing the composer keeps the draft; sending returns to the conversation.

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
