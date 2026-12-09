# Solo Travelling — Features & Changes Log

Reverse-chronological log of product features, UI/UX improvements, backend APIs, and technical fixes, starting with the newest updates.

---

## [2026-12-09] — Phản hồi kiểm thử lịch trình, bản đồ và chat

- Tính lại giờ khi sửa lịch, giữ giờ đã ghim và xác nhận phương án ngay trong chat.
- Chọn điểm xuất phát theo địa chỉ, GPS hoặc bản đồ. Bổ sung giờ lưu trú, chọn ngày ghé và dự toán cả nhóm.
- Hiển thị chi tiết bản đồ theo thao tác người dùng, sửa phân loại thuê xe và hỗ trợ tìm tiện ích theo quãng đường.

## [2026-12-09] — Unified 700-Place Explore & Granular Service Tags (EV Charging, Fuel, Repair, Rest Stops, Medical)

### Changed
- **Unified Full-Catalog Explore & Destination Counts** (`backend/travel_store.py`, `backend/travel_api.py`, `backend/planner_engine.py`, `backend/tests/test_travel_v3.py`):
  - Included all `EN_ROUTE` corridor stops alongside in-city Đà Lạt places by default in `GET /api/v3/explore/places` (`include_en_route=True`) and `GET /api/v3/destinations` (`places_count = 700`, excluding only the HCMC origin anchor), while keeping in-city trip itinerary generation (`load_curated_places(..., include_en_route=False)`) and `PreferredLocationPickerModal` strictly scoped to Đà Lạt city stays/attractions.
  - Derived a granular `subcategory` field on every normalized place (`STAY`, `FOOD`, `CAFE`, `SIGHTSEEING`, `REST_STOP`, `EV_CHARGING`, `FUEL`, `REPAIR`, `MEDICAL`) and added dedicated subcategory filtering in `query_places`, fixing medical/rescue tag separation (`UT-MED-*` never overlaps `REPAIR`).
- **Granular Service Tags Across Explore, Search, Cards, Detail & Map Pins** (`mobile/src/theme/tokens.ts`, `mobile/src/services/travel-api.ts`, `mobile/src/app/(tabs)/explore.tsx`, `mobile/src/app/search.tsx`, `mobile/src/components/travel/PlaceCardV3.tsx`, `mobile/src/app/place/[id].tsx`, `mobile/src/components/map/leaflet-html.ts`, `mobile/src/components/travel/PreferredLocationPickerModal.tsx`):
  - Replaced the generic combined `Dọc tuyến` / `Tiện ích` bucket with clear, WCAG AA color-coded tags: **Trạm dừng chân**, **Trạm sạc EV**, **Cây xăng**, **Sửa xe**, and **Y tế** across Explore filter pills, Search categories, Place cards, Place detail headers, and Leaflet map pins.

---

## [2026-12-09] — Road-Trip En-Route Rest Stops (TP.HCM ⇄ Đà Lạt), Hybrid AI Planner (`gpt-6.2-sol`), AI ADAPT & Concierge Upgrade (`feat/road-trip-stops-and-gpt62-ai`)

> Detailed breakdown: [2026-12-09-pr49-review-fixes.md](./2026-12-09-pr49-review-fixes.md#5-hybrid-ai-planner-gpt-62-sol-ai-adapt--concierge-upgrade)

### Added
- **Restored & Upgraded Road-Trip En-Route Rest Stops (TP.HCM ⇄ Đà Lạt & Any Road Corridor ≥ 60 km)** (`backend/planner_engine.py`, `backend/travel_api.py`, `mobile/src/components/travel/TripWizardModal.tsx`, `mobile/src/services/travel-api.ts`, `backend/tests/test_ai_planner_v4.py`):
  - Added geometric corridor stop planning (`_build_corridor_leg_milestones`) automatically scheduling 2–3 geographically ordered, curated rest stops along QL20 / Cao tốc Long Thành–Dầu Giây (Dầu Giây/Định Quán → Madagui/Đèo Bảo Lộc → Bảo Lộc/Di Linh, plus optional VinFast EV charging stops `UT-EV-*`) on Day 1 outbound and distinct fresh stops on the Final Day return, complete with real photos, stop durations, per-leg `transit_from_prev`, and exact Google Maps `dir_action=navigate` links.
  - Restored full **Điểm xuất phát & Lập các điểm dừng chân dọc tuyến (Đi & Về)** controls in `TripWizardModal.tsx` Step 1 (origin city presets defaulting to `TP. Hồ Chí Minh`, customizable `origin_departure_time`, `Kèm trạm sạc EV` toggle, live route distance preview) and wired `origin`, `include_road_trip_leg`, `origin_departure_time`, and `prefer_ev_charging` to both `estimateTripBudgetV3` and `generateTripV3`.
- **Unified Multi-Provider Structured AI Client (`gpt-6.2-sol` Primary + Gemini Fallback)** (`backend/llm_client.py`, `backend/.env.example`, `backend/main.py`):
  - Integrated OpenAI **`gpt-6.2-sol`** via `/v1/responses` following GPT-6.2 best practices: static reusable rules in the initial `developer` message for OpenAI Prompt Caching, strict JSON Schema enforcement (`text.format.type = "json_schema"`, `strict: true`, recursive `additionalProperties: false`), valid `reasoning.effort` (`low`/`medium`, never `none`), and automatic fallback to `/v1/chat/completions` (for OpenAI-compatible gateways) → Google Gemini (`google-genai`) → deterministic Smart Heuristic.
  - Surfaced safe secret-free AI configuration diagnostics on `GET /health/ai` while keeping `GET /health` strictly `{"status": "ok"}` for backward compatibility.
- **Hybrid AI Travel Curator + Constraint Solver + Auto-Repair** (`backend/ai_planner.py`, `backend/planner_engine.py`, `backend/travel_api.py`):
  - Connected `POST /api/v3/trips/generate` to `gpt-6.2-sol` as a semantic travel curator over a balanced multi-zone shortlist (~48–60 POIs across all spatial clusters + 100% of user-pinned places), enforcing strict grounding (0% hallucinated IDs), zero cross-day duplicates, guaranteed retention of `must_include_place_ids`, OSRM routing + opening-hours scheduling, personalized Vietnamese `reason_vi` notes per stop, and automatic day auto-repair/fallback.
- **AI-Powered Smart ADAPT Replanning & Concierge Integration** (`backend/ai_planner.py`, `backend/planner_engine.py`, `backend/travel_ai.py`):
  - Upgraded `propose_smart_replan` (`FREEFORM_AI`, `WEATHER_RAIN`, `SWAP_PLACE`, `RUNNING_LATE`, `LIGHTEN_DAY`) to generate 2–3 preview-before-apply options via `gpt-6.2-sol` while strictly keeping `VISITED` items, `STAY`/`TRANSPORT` milestones, and `NEARBY_ESSENTIAL`/SOS safety flows deterministically protected.
  - Routed AI Travel Concierge (`backend/travel_ai.py`) through `llm_client.py` (`gpt-6.2-sol` primary → Gemini fallback) and extended prompt-injection protection to cover `OPENAI_API_KEY`.
- **Offline Catalog Enrichment CLI, Quality Benchmark & Regression Tests** (`backend/enrich_catalog_with_ai.py`, `backend/eval_planner_quality.py`, `backend/tests/test_ai_planner_v4.py`):
  - Added batched `gpt-6.2-sol` / heuristic catalog enrichment script (`meal_roles`, `ideal_time_slots`, `suitable_groups`, `vibe_tags`, and `00:00-23:59` opening-hour cleanup) and multi-scenario itinerary quality benchmark (`--offline` / `--live`).

### Fixed
- **Core Itinerary Logic & Data Bottlenecks** (`backend/planner_engine.py`, `backend/travel_store.py`, `backend/external_services.py`):
  - Bridged Mobile `INTEREST_OPTIONS` (`cafe`, `checkin`, `relax`, `cloud_hunting`) to Catalog tags (`coffee`, `photo`, `chill`, `sunrise`) via bidirectional `INTEREST_ALIASES`.
  - Incorporated `travel_group` (`SOLO`, `COUPLE`, `FRIENDS`, `FAMILY`) affinity scoring into both candidate shortlisting and deterministic fallback planning.
  - Removed the center-biased `limit=200` candidate cap (`limit=600`), added `DALAT_NORTH`/`DALAT_SOUTH` + opposite-sector conflict rules, removed post-2-opt order splitting that caused zig-zags, made daily cafe cadence adaptive to user interests, and tightened Google Maps navigation stop formatting to use exact `lat,lng` whenever a place lacks a specific street address.

---

## [2026-12-09] — TP.HCM ⇄ Đà Lạt Corridor Batch 1 & 2 (+218 Corridor Stops: Infrastructure, Food, Cafes & Waterfalls) & Cross-Layer Sync

### Added
- **TP.HCM ⇄ Đà Lạt Corridor Batch 1 — Infrastructure (+109 stops)** (`backend/data/dalat_rich_catalog.json`, `backend/static/places/`):
  - Filtered, deduplicated, and spatially balanced **109 verified corridor stops** (from 552 raw Apify Google Maps records) along Cao tốc Long Thành–Dầu Giây & QL20: **32 trạm sạc xe điện VinFast (`UT-EV-01..32`)**, **28 cây xăng (`UT-FUEL-*`)**, **21 tiệm sửa xe / vá vỏ (`UT-FIX-*`)**, and **28 trạm dừng chân (`EN-STOP-*`)**, with locality-disambiguated names.
- **TP.HCM ⇄ Đà Lạt Corridor Batch 2 — Food, Cafes & Scenic Waterfalls (+109 stops)** (`backend/data/dalat_rich_catalog.json`, `backend/static/places/`):
  - Filtered and deduplicated **109 verified roadside culinary & scenic stops** (from 235 raw Apify Google Maps records) across Long Thành, Dầu Giây, Madagui/Đạ Huoai, Bảo Lộc, Di Linh, and Đức Trọng: **70 quán ăn / cơm niêu / đặc sản (`EN-FD-01..70`)**, **36 quán cà phê sân vườn / view đẹp (`EN-CF-01..36`)**, and **3 thác nước dọc QL20 (`EN-SG-01..03`: Tea Bobla Waterfall, Khu Du Lịch Thác Pongour, Thác Liên Khương)**.
  - Total curated catalog expanded from **483 → 701** verified places (**463** in-city Đà Lạt + **237** corridor `EN_ROUTE` stops + **1** HCMC origin), with **218/218** new real Google Maps photos compressed inline to 560px progressive JPEG (`27.31 MB` total static folder).
- **Corridor Discovery in Mobile Explore & Smart Replan** (`mobile/src/app/(tabs)/explore.tsx`, `mobile/src/components/travel/SmartReplanSheet.tsx`, `mobile/src/services/travel-api.ts`):
  - Added `{ id: 'EN_ROUTE', label: 'Dọc tuyến' }` category tab in Explore (when Đà Lạt is active) displaying all **237 điểm dọc tuyến TP.HCM ⇄ Đà Lạt** on Map & List without altering the default in-city Đà Lạt count (**463**).
  - Expanded `SmartReplanSheet` (`NEARBY_ESSENTIAL`) and `EssentialKindV3` with **Trạm sạc EV (`EV_CHARGING`)**, **Sửa xe / Vá vỏ (`REPAIR`)**, and **Trạm dừng chân (`REST_STOP`)** chips.
- **Backend Corridor API, Replan & AI RAG Sync** (`backend/travel_store.py`, `backend/travel_api.py`, `backend/planner_engine.py`, `backend/ai_service.py`, `backend/travel_ai.py`, `backend/tests/test_travel_v3.py`):
  - Added `include_en_route` parameter and `category=EN_ROUTE` support to `GET /api/v3/explore/places`, plus automatic accent-insensitive corridor matching for EV charging, fuel, repair, rest stops, corridor towns, and roadside landmarks (`VinFast`, `trạm sạc`, `Petrolimex`, `Bảo Lộc`, `Di Linh`, `Định Quán`, `Pongour`, `Bobla`, `trạm dừng`).
  - Expanded `GET /api/v3/explore/nearby-essentials` and `propose_replan` to resolve `EV_CHARGING`, `REPAIR`, `REST_STOP`, and `FUEL` across `include_en_route=True` with subtype separation.
  - Updated AI Concierge (`travel_ai.py`) and RAG (`ai_service.py`) to prioritize `EN_ROUTE` stops for corridor queries (EV charging, Bảo Lộc/Di Linh/Đức Trọng/Dầu Giây food & cafes) while keeping generic in-city Đà Lạt recommendations strictly inside Đà Lạt; expanded `test_09_corridor_en_route_explore_essentials_and_ai`.

---

## [2026-12-09 · PR #48] — AI Assistant Keyboard-Safe Composer & Cross-Platform Polish (`fix/assistant-keyboard` / `a56c0b9`)

> Detailed breakdown: [2026-12-09-pr49-review-fixes.md](./2026-12-09-pr49-review-fixes.md#4-pr-48-integration--ai-assistant-composer-polish)

### Added
- **Dedicated AI Assistant Message Composer** (`mobile/src/components/travel/AssistantPromptComposer.tsx`, `mobile/src/components/travel/assistant-composer-utils.ts`, `mobile/src/app/(tabs)/assistant.tsx`, `mobile/tests/assistant-composer.test.mjs`):
  - Open a dedicated, focused message composer over a blurred chat when tapping the AI Assistant input. The multiline field and send button remain above the Android keyboard. Closing the composer keeps the draft; sending returns to the conversation.

### Fixed
- **iOS Full-Screen Blur & Synchronized Fade** (`AssistantPromptComposer.tsx`, `assistant-composer-utils.ts`):
  - Kept `BlurView` outside `<Modal>` strictly on Android (required for `dimezisBlurViewSdk31Plus` + `BlurTargetView`), while mounting `BlurView` inside `<Modal>` on iOS and Web so the bottom tab bar blurs seamlessly and fades in sync with the modal.
- **Sending Feedback & iOS Keyboard Safe-Area Inset** (`AssistantPromptComposer.tsx`):
  - Wired `loading={sending}` and `"Đang chờ phản hồi..."` label onto the Send `ActionButton` so users clearly see why sending is paused while AI replies.
  - Dropped the bottom safe-area inset on iOS while `keyboardWillShow` is active so the composer sits flush above the iOS keyboard without a redundant home-indicator gap.
- **Web/Desktop Keyboard Submit Shortcut with Vietnamese IME Protection** (`AssistantPromptComposer.tsx`, `assistant-composer-utils.ts`):
  - Restored `Enter` (without `Shift`) and `Ctrl/Cmd+Enter` submit on Web (`Shift+Enter` inserts a newline) while ignoring active IME compositions (`isComposing` / `keyCode === 229`), plus a subtle Web-only shortcut hint.

---

## [2026-12-09] — PR #49 Review Fixes: Stay & Cost Consistency, 2KB-Safe Search History, True Totals, Race Guard & Launcher Hardening (`fix/pr49-review-fixes`)

> Detailed breakdown: [2026-12-09-pr49-review-fixes.md](./2026-12-09-pr49-review-fixes.md)

### Fixed
- **Backend AI Estimator & Generator Consistency** (`backend/planner_engine.py`, `backend/tests/test_travel_v3.py`):
  - Enforced 1-to-1 stay parity between AI cost preview (`estimate_trip_budget`) and trip generation (`generate_realistic_trip`) when auto-selecting accommodation (`ai_suggested_budget=True`), preventing the generated trip from silently swapping to a different hotel than previewed.
  - Separated `pinned_food_count` from `pinned_count` in `estimate_trip_budget` so pinning sightseeing places never subtracts from the remaining daily meal budget, and aligned `interest_act_bonus` keywords with mobile `INTEREST_OPTIONS` (`checkin`, `cloud_hunting`).
  - Preserved explicit `0 VND` custom stays (e.g., staying with family/friends) across `select_stay_for_trip`, `TripWizardModal.tsx`, and `PreferredLocationPickerModal.tsx` instead of coercing `0` to `550.000đ` / `650.000đ`.
- **Search History SecureStore 2KB Safety & Destination Scoping** (`mobile/src/services/search-history-core.ts`, `mobile/src/services/search-history.ts`, `mobile/src/app/search.tsx`, `mobile/tests/search-history.test.mjs`):
  - Added `serializeHistoryWithinLimit` (`MAX_SECURE_STORE_BYTES = 1800`) stripping unused `imageUrl` and truncating long strings so Android/iOS `SecureStore` writes never overflow the 2048-byte limit and fail silently.
  - Scoped displayed `Tìm kiếm gần đây` chips to `activeDestination.destination_id` via `filterHistoryByDestination`.
- **Search Result True Count & Price Range Sync** (`mobile/src/app/search.tsx`):
  - Stored and displayed API `res.total` (`matchedTotal`) on result headers and `"Xem tất cả <N> kết quả trên Bản đồ"` instead of the `limit: 24` slice length, and switched cards to `formatPriceRangeV3`.
- **Home Feed Race Condition & Trip Wizard Debounce** (`mobile/src/app/(tabs)/index.tsx`, `mobile/src/components/travel/TripWizardModal.tsx`):
  - Guarded `loadDestinationFeed` with a monotonic request ID ref so rapid destination switching never overwrites newer data with stale responses, and added a 220ms debounce on `estimateTripBudgetV3`.
- **1-Click Windows Launcher Hardening** (`start-app.bat`):
  - Filtered virtual network adapters (`vEthernet`, `WSL`, `Docker`, `Tailscale`, `ZeroTier`, `VirtualBox`, `VMware`, `TAP`, `Loopback`) and picked a single IPv4 address explicitly so multi-IP/virtual NICs never corrupt `EXPO_PUBLIC_API_URL`.
  - Probed `http://127.0.0.1:8002/health` (`status == 'ok'`) before assuming port `8002` belongs to the FastAPI backend.
- **Restored Rules & Missing Catalog Expansion History** (`.agent/rules/project-rules.md`, `Updates/CHANGELOG.md`):
  - Restored Section 5 (`Mandatory Cross-Layer & UI Sync`) dropped during merge `26c6444` and restored the `2026-12-08` 483-place curated Đà Lạt catalog expansion entries below.

---

## [2026-12-09 · PR #49] — Dedicated Search Engine, White & Light Blue Theme, Dynamic Explore Backdrop, 1-Click Launcher & Create Trip Overhaul (`037e227`)

> Detailed breakdown: [2026-12-08-create-trip-overhaul.md](./2026-12-08-create-trip-overhaul.md)

### Added
- **Currency & Expense Formatter Utility + Tests** (`mobile/src/utils/currency.ts`, `mobile/tests/currency.test.mjs`):
  - Extracted dependency-free VND formatters (`formatCurrencyVnd`, `formatCompactVnd`, `formatExpenseVnd`, `formatPriceRangeV3`) with configurable `zeroLabel` (`ZERO_EXPENSE_LABEL = '0 VND'`) and re-exported them through `mobile/src/services/travel-api.ts`.
- **Dedicated Search Engine Screen (`Công cụ tìm kiếm`)** (`mobile/src/app/search.tsx`, `mobile/src/services/search-history.ts`, `mobile/src/services/search-history-core.ts`, `mobile/tests/search-history.test.mjs`):
  - Full-screen dedicated `/search` route launched from both `Khám phá` (`(tabs)/index.tsx`) and `Bản đồ` (`(tabs)/explore.tsx`) with auto-focused search input, category filters (`Tất cả`, `Lưu trú`, `Ẩm thực`, `Cà phê`, `Tham quan`), and smooth slide/fade transition in `_layout.tsx`.
  - **Persistent Search History (`Tìm kiếm gần đây`)**: saves up to 12 deduplicated recent queries, destinations, and places (`expo-secure-store` on native / `localStorage` on web), prominently displayed at the top with per-item remove (`✕`), `"Xóa tất cả"`, and quick-starter keyword chips when empty.
  - **Contextual 2-Column Visual Grid Suggestions & Results**: completely removed **Điểm đến thịnh hành** (Trending Destinations); displays active-location context badge (`Đang tìm tại <location>`), location-specific quick-starter keywords from `activeDestination.highlights`, and 2-column visual image grids strictly scoped to the user's currently selected location (`Gợi ý khám phá tại <location>` and live debounced search results) plus a `"Xem trên Bản đồ"` hand-off CTA.
- **Dynamic Destination Background & AEROFLY-Inspired `Khám phá` Redesign** (`mobile/src/components/travel/DynamicDestinationBackdrop.tsx`, `mobile/src/app/(tabs)/index.tsx`):
  - Added full-bleed `DynamicDestinationBackdrop` that dynamically switches to the currently selected destination's photography with a smooth 480ms Reanimated crossfade and SVG white/sky-blue atmospheric mist gradients.
  - Redesigned `Khám phá` (`Explore`) with an editorial destination header (`Region` / bold city switcher), frosted pill search bar + AI shortcut, floating destination badge, dual frosted weather & active-trip widgets, white pastel-tinted quick category cards, and visual photo-thumbnail destination switcher cards.
  - Set `FALLBACK_DALAT.hero_image_url` in `mobile/src/features/travel/context.tsx` so the initial Đà Lạt backdrop paints immediately.
- **2-Column Visual Accommodation Grid & Category Bar Fix** (`mobile/src/components/travel/PreferredLocationPickerModal.tsx`):
  - Upgraded **Gợi ý lưu trú** (Accommodation Suggestions) from plain text rows into a 2-column visual image grid using `expo-image` + `resolveAssetUrl`, with floating `★ rating` pills, top-right selection badges, 2-line stay titles, addresses, and nightly prices.
  - Added photo thumbnails to **Điểm muốn ghé** (Places to Visit) rows and fixed the top category filter bar rendering bug by wrapping horizontal strips in non-collapsing `flexShrink: 0` containers with fixed-height icon+label chips and explicit `flex: 1` on the main results scroll view.
- **1-Click Windows App Launcher** (`start-app.bat`):
  - Double-click root batch script launching both the **FastAPI backend** (`port 8002`, `--reload`) and **Expo Mobile & Web dev server** (`port 8081`, `--lan`) in dedicated titled terminal windows.
  - Auto-detects the machine's active LAN IPv4 address, syncs `mobile/.env` (`EXPO_PUBLIC_API_URL`, UTF-8 without BOM), and passes `--clear` to Expo automatically whenever the IP changes.
  - Validates Python (`backend/.venv` with fallback to Python 3.12 / PATH), loads `backend/.env` if present, installs `mobile/node_modules` via `npm ci` if missing, skips duplicate backend startup if port `8002` is already listening, and supports `--check` preflight dry-run mode.
- **Persistent Changelog Rule** (`.agent/rules/project-rules.md`):
  - Added Section 4 (`Mandatory Features & Changes Log`) requiring every feature, UI/UX update, API change, or bug fix to update `Updates/CHANGELOG.md` (newest first).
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
- **Expense Tracking Zero Display (`Thực tế đã chi`)** (`mobile/src/utils/currency.ts`, `mobile/src/services/travel-api.ts`, `mobile/src/app/(tabs)/trip.tsx`, `mobile/src/app/(tabs)/index.tsx`, `mobile/src/app/(tabs)/assistant.tsx`, `mobile/src/components/travel/TripWizardModal.tsx`):
  - Updated `Thực tế đã chi`, `Đã chi`, `Còn lại`, trip estimated totals/breakdowns, and expense cards to display **`0 VND`** whenever there are no logged expenses (`<= 0`) instead of `"Miễn phí"` ("Free"), while keeping `"Miễn phí"` strictly for free-admission attractions.
- **Itinerary Stop Card Interactions** (`mobile/src/app/(tabs)/trip.tsx`):
  - Decoupled stop card taps from edit mode: tapping an itinerary location box now navigates directly to the place detail view (`/place/[id]`, with a subtle right chevron cue when `place_id` is linked), while the edit sheet (`setEditingItem`) is strictly bound to the dedicated bottom-right pencil button (`Sửa điểm`).
  - Separated card controls (`Đánh dấu đến`, reorder arrows, edit button) into a dedicated sibling footer row so native/web press events never collide, and made the `PREP` tab Stay card open `/place/[id]` when linked.
- **Global Clean Sans-Serif Typography** (`mobile/src/theme/tokens.ts`, `mobile/src/app/_layout.tsx`, `mobile/src/constants/theme.ts`, `mobile/src/global.css`, `mobile/src/components/themed-text.tsx`, `mobile/tests/theme-contrast.test.mjs`):
  - Unified the entire app onto clean **`Be Vietnam Pro`** sans-serif (with system sans-serif fallback on web/native), removing `JetBrains Mono`, `Playfair Display`, `ui-serif`, and `ui-monospace` tokens and font imports across native and web CSS, and updated web `:focus-visible` outline to `#006EC7`.
- **Global White & Light Blue Theme + Dark Mode Removed** (`mobile/src/theme/tokens.ts`, `mobile/src/theme/ThemeProvider.tsx`, `mobile/src/hooks/use-color-scheme*.ts`, `mobile/app.json`, `mobile/src/components/ui/travel-primitives.tsx`, `mobile/src/app/login.tsx`, `mobile/src/app/register.tsx`, `mobile/src/app/(tabs)/profile.tsx`):
  - Shifted the entire app to a clean **white & light blue** palette (`#F2F8FF` cloud-blue canvas, `#FFFFFF` pure white surfaces, `#D6E8FB` sky borders, `#006EC7` azure primary, `#0270C4` sky-blue hero surfaces) verified against WCAG AA (≥ 4.5:1) contrast.
  - Permanently disabled dark mode across native and web (`userInterfaceStyle: "light"`, `resolveThemeScheme` / `getPalette` / `ThemeProvider` / `useColorScheme` locked to light) and removed all dark mode toggles and segmented appearance controls from every screen.
- **Step 1 — Time / Duration (`Thời gian`)** (`mobile/src/components/travel/TripWizardModal.tsx`):
  - Replaced duration preset chips, day stepper, and manual `YYYY-MM-DD` text input with a Traveloka-style date range card launching `TravelDateRangeModal`, keeping arrival/departure time inputs underneath.
- **Step 2 — Budget (`Ngân sách dự kiến`)** (`mobile/src/components/travel/TripWizardModal.tsx`, `backend/planner_engine.py`, `backend/travel_api.py`):
  - Positioned the entire Budget section at the **very bottom** of Step 2 (after `Địa điểm mong muốn`, directly above the action CTA buttons) and removed all preset budget chips (`BUDGET_PRESETS`).
  - Added an **always-live Dynamic AI Cost Preview** (`POST /api/v3/trips/estimate-budget`) that dynamically calculates optimal trip cost from all independent prior selections (dates, transport, group, pace, interests, chosen accommodation, and `must_include_place_ids`).
  - **Strict No-Overwriting Guarantee:** AI acts strictly as a cost calculator/estimator and **never** changes, overwrites, or resets the user's chosen dates, accommodation, or must-visit locations (enforced in both frontend and backend `generate_realistic_trip`).
  - **Default to AI + Conditional Manual Override:** Defaults automatically to the calculated AI-suggested budget if the user does not override it (including manual blank trip fallback in `POST /api/v3/trips`); manual VND entry (`>= 200.000 đ`) is required only when the user explicitly opts to override the AI estimate.
- **Step 2 — Accommodation → Preferred Location Selector** (`mobile/src/components/travel/TripWizardModal.tsx`):
  - Replaced the basic 3-chip stay selector with a combined stay/area & must-visit place card connected to `PreferredLocationPickerModal`, plus a clear AI-managed state card when Budget AI Suggestion mode is active.

---

## [2026-12-08 · Batch 2] — Curated Đà Lạt Catalog Expansion (228 → 483 Places) & UI/API Limit Sync (`1a4600b`)

### Added
- **255 Cleaned Verified Đà Lạt Places + Real Google Maps Photos** (`backend/data/dalat_rich_catalog.json`, `backend/static/places/`):
  - Expanded total verified catalog from **`228 → 483`** records (**`463` curated in-city Đà Lạt places**, `STAY: 87`, `COFFEE: 116`, `FOOD: 177`, `SIGHTSEEING: 64`, `UTILITY: 34`, `EN_ROUTE_REST: 5`) with 255/255 compressed local 560px progressive JPEG photos.

### Changed
- **Cross-Layer UI & API Limit Sync**: Raised fetch limits across `explore.tsx` (`1000`), `PreferredLocationPickerModal.tsx` (`150/450`), `PlanBuilderModal.tsx` (`150/1000`), `backend/travel_api.py`, and `backend/places_api.py` (default `500`, max `1000`).

---

## [2026-12-08 · Batch 1] — Curated Catalog Expansion (228 Places), Dynamic Import Toolkit & Deploy Reliability (`d4c9cd7`, `55c96f4`, `508bd91`, `7e4784e`)

### Added & Changed
- Added dynamic catalog import toolkit (`backend/catalog_import_utils.py`, `backend/scripts/import_places.py`, `backend/tests/test_catalog_import.py`, SQLite `catalog_places_overrides`) and expanded Đà Lạt catalog from `108 → 228` places with compressed local photos.
- Updated `GET /api/v3/explore/places` to return true pre-slice `total` and added `places_count` to `GET /api/v3/destinations/search`.
- Fixed stale `/plan` route in `mobile/src/components/glass/travel-ui.tsx` and hardened PythonAnywhere deployment timeouts and stale archive pruning (`backend/scripts/deploy_pythonanywhere.py`).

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
