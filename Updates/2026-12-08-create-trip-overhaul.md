# Update 2026-12-08 — Dedicated Search Engine, White & Light Blue Theme, Dynamic Explore Backdrop & Create Trip Overhaul

- **Date:** 2026-12-08
- **Branch:** `vndt4-personal-dev` (based on `main` @ `92c571a`)
- **Scope:** Dedicated Search Engine (`/search` + Persistent History + Visual Grids), Global White & Light Blue Light-Only Theme, Dynamic Destination `Khám phá` Redesign, Mobile Trip Creation Wizard (`Step 1` & `Step 2`), Backend v3 Budget Estimation & 1-Click Windows Launcher

---

## 1. Summary of Changes

### 1.0b Expense Tracking Zero Display, Itinerary Card Navigation & Global Sans-Serif Typography
- **Expense Tracking (`Thực tế đã chi` → `"0 VND"`):** Extracted pure VND formatters into `mobile/src/utils/currency.ts` (re-exported from `mobile/src/services/travel-api.ts`) with a `zeroLabel` parameter (`ZERO_EXPENSE_LABEL = '0 VND'`). Updated `trip.tsx`, `index.tsx`, `assistant.tsx`, and `TripWizardModal.tsx` so zero logged expenses and budget summaries display **`0 VND`** instead of `"Miễn phí"`, while attraction admission prices retain `"Miễn phí"`.
- **Itinerary Interactions (`mobile/src/app/(tabs)/trip.tsx`):** Converted each itinerary stop card container from a full-card edit `Pressable` into a `View` with two cleanly separated sibling regions:
  - Tapping the upper location box navigates to `/place/[id]` (showing a subtle `caretRight` indicator when linked to a place) and never opens edit mode.
  - The bottom control bar (visited toggle, reorder arrows, and the bottom-right edit `pencil` button) sits cleanly separated underneath, keeping edit mode strictly tied to the bottom-right edit button.
  - Also enabled tapping the `PREP` tab Stay card to open `/place/[id]` when `place_id` is available.
- **Global Clean Sans-Serif Typography:** Unified every font token in `mobile/src/theme/tokens.ts` (`fonts.mono*` and `fonts.serif*` aliased to `BeVietnamPro_*`), removed `JetBrains Mono` from `mobile/src/app/_layout.tsx`, removed `Playfair Display` and `JetBrains Mono` from `mobile/src/global.css` (and imported `@/global.css` at the app root), updated `mobile/src/constants/theme.ts` and `mobile/src/components/themed-text.tsx` to pure sans-serif, and added regression assertions in `mobile/tests/theme-contrast.test.mjs`.

### 1.0a Dedicated Search Engine (`Công cụ tìm kiếm`)
- **Dedicated Full-Screen Route (`mobile/src/app/search.tsx`):** Replaced cramped inline/redirect search triggers on `Khám phá` and `Bản đồ` with a dedicated `/search` view featuring an auto-focused search bar, non-collapsing category filter bar, and clean stack transition.
- **Persistent Search History (`mobile/src/services/search-history.ts` & `search-history-core.ts`):** Saves up to 12 deduplicated recent queries, destinations, and places (`expo-secure-store` on native, `localStorage` on web), displayed prominently under **Tìm kiếm gần đây** with individual delete (`✕`), `"Xóa tất cả"`, and quick-start keywords when empty. Covered by unit tests in `mobile/tests/search-history.test.mjs`.
- **Contextual 2-Column Visual Grid Suggestions & Live Results (No Trending Destinations):** Completely removed **Điểm đến thịnh hành** (Trending Destinations). All quick-starter keywords (`activeDestination.highlights`), **Gợi ý khám phá** 2-column photo cards, and live debounced search results are strictly scoped to the user's currently selected location (`activeDestination`), with an active-location badge in the search header and a one-tap `"Xem trên Bản đồ"` hand-off.

### 1.0 Global Theme (White & Light Blue, Light-Only) & Dynamic `Khám phá` Backdrop
- **Clean White & Light Blue Palette:** Updated `mobile/src/theme/tokens.ts` to an airy `#F2F8FF` cloud-blue canvas, `#FFFFFF` pure white cards, `#EBF5FF` soft sky surfaces, `#D6E8FB` sky hairline borders, and `#006EC7` azure primary (all pairs WCAG AA ≥ 4.5:1).
- **Dark Mode Removed Globally:** Locked `ThemeProvider.tsx`, `resolveThemeScheme`, `getPalette`, `use-color-scheme*.ts`, and `mobile/app.json` (`userInterfaceStyle: "light"`) strictly to light mode, and removed all theme toggle buttons and appearance switchers from `index.tsx`, `profile.tsx`, `login.tsx`, `register.tsx`, and `travel-primitives.tsx`.
- **Dynamic Destination Backdrop (`Khám phá`):** Built `mobile/src/components/travel/DynamicDestinationBackdrop.tsx` with Reanimated 480ms crossfade transitions and `react-native-svg` white/sky-blue mist veils, paired with an AEROFLY-inspired `mobile/src/app/(tabs)/index.tsx` layout featuring an editorial destination header, frosted search pill, dual frosted Weather & Trip widgets, white quick category tiles, and visual photo-thumbnail destination switcher cards.

### 1.1 "Time / Duration" (`Thời gian`) — Traveloka-Style Calendar Redesign
- Replaced duration preset chips (`2N1Đ..7N6Đ`), +/- stepper, and raw `YYYY-MM-DD` text field with an interactive **Traveloka-style Date Range Card** (`Ngày đi` / `Ngày về` + duration badge).
- Built dedicated full-sheet modal [`TravelDateRangeModal.tsx`](../mobile/src/components/travel/TravelDateRangeModal.tsx) mirroring the Traveloka reference (`IMG_1196`):
  - Sky-blue header bar with close button and title (`Ngày Ở · Thời gian đi`).
  - Sticky active month label (`thg M YYYY`) with up/down month navigation chevrons (`∧` / `∨`).
  - Monday-first weekday row (`Thứ 2` – `Thứ 7`, `Cn` in red) and red Vietnamese fixed public holidays.
  - Vertically scrollable 12-month grid with disabled past dates, connected blue range highlight strip, and ringed white endpoint circles.
  - Enforces the backend's 1–14 day span with inline guidance if exceeded.
  - Sticky bottom summary bar showing formatted **Ngày đi**, **Ngày về**, duration pill, and orange **`Tiếp tục`** CTA.
- Preserved arrival/departure time inputs (`Giờ đến dự kiến` / `Giờ về dự kiến`) with `HH:MM` validation right below the date card.

### 1.2 "Accommodation" (`Chỗ ở / Lưu trú`) → Preferred Location Selector (`Địa điểm mong muốn`)
- Upgraded the basic 3-chip accommodation picker into a full searchable **Preferred Location Selector** ([`PreferredLocationPickerModal.tsx`](../mobile/src/components/travel/PreferredLocationPickerModal.tsx)):
  - **Nơi lưu trú / Khu vực mong muốn** tab:
    - Live search querying both curated destination stays (`/api/v3/explore/places?category=STAY`) and live OpenStreetMap geocoding (`/api/v3/geocode`) so travelers can select any hotel, homestay, or neighborhood.
    - Displays **Gợi ý lưu trú** in a **2-column visual image grid** (`expo-image` + `resolveAssetUrl`) with floating rating badges, top-right selection indicators, stay titles, addresses, and nightly prices.
    - Includes an `AI tự chọn nơi lưu trú phù hợp` option and an expandable manual entry form for pre-booked stays (name, address, nightly VND rate).
  - **Điểm muốn ghé** tab:
    - Live search + non-collapsing category filter bar (`Tất cả`, `Tham quan`, `Ẩm thực`, `Cà phê`, `Đã lưu`) with icon+label chips (fixing vertical clipping/collapse on native & web) pulling from destination places and the user's saved wishlist, rendered with photo thumbnails.
    - Multi-select up to 10 must-visit places pinned directly into `must_include_place_ids` during AI trip generation.
- Automatically resets stay and must-visit selections when switching destinations to avoid cross-city mismatches.

### 1.3 "Budget" (`Ngân sách dự kiến`) — Bottom Placement, Live Dynamic AI Cost Preview & Default-to-AI Logic
- **Bottom Form Placement:** Positioned the entire Budget section at the **very bottom** of Step 2 (below `Địa điểm mong muốn`, directly above the submit CTAs) and removed all preset budget chips (`2tr..12tr`).
- **Dynamic AI Cost Preview:** Automatically calls `POST /api/v3/trips/estimate-budget` live on Step 2 whenever any prior selection changes (destination, dates, transport, group, pace, interests, chosen accommodation `stay_place_id`/`custom_stay`, and `must_include_place_ids`), rendering the calculated total, min–max range, and itemized breakdown (**Lưu trú**, **Di chuyển**, **Ăn uống**, **Tham quan**, **Dự phòng ~12%**).
- **Strict No-Overwriting Constraint:** AI acts strictly as a cost calculator/estimator — it **never** modifies, hides, overwrites, or resets the user's chosen dates, accommodation, or must-visit locations in either `TripWizardModal.tsx` or `backend/planner_engine.py`.
- **Default to AI + Conditional Mandatory Manual Override:** If the user does not enter a custom budget, trip creation automatically defaults to the live AI-calculated budget (for both AI-generated and blank manual trips). Clicking **"Tự nhập ngân sách khác (tùy chọn)"** switches to manual override mode, where custom VND input (`>= 200.000 đ`) is mandatory until the user enters a valid amount or clicks **"Quay lại mặc định AI"**.

---

## 2. Before vs. After

| Section | Before | After |
|---|---|---|
| **Thời gian** | Duration chips + stepper + plain `YYYY-MM-DD` text input | Traveloka-style Date Range Card + scrollable 12-month `TravelDateRangeModal` with connected range pills & bottom summary bar |
| **Chỗ ở / Lưu trú** | 3 static chips + short horizontal scroll of stays | Searchable `PreferredLocationPickerModal` covering curated stays, live OSM search, custom stays, and up to 10 must-visit places |
| **Ngân sách** | Preset chips (`2tr..12tr`) + optional custom box | **Mandatory** formatted custom VND input (zero presets) + **"Gợi ý từ AI"** button underneath with live AI estimate card & full AI planning hand-off |

---

## 3. Backend API Changes

### New Endpoint: `POST /api/v3/trips/estimate-budget`
- **Request (`EstimateBudgetInput`):** `destination_id`, `destination_name?`, `destination_lat?`, `destination_lng?`, `start_date`, `end_date` (1–14 days), `transport_mode`, `travel_group`, `pace`, `interests`, `stay_place_id?`, `custom_stay?`, `origin?`.
- **Response:**
  ```json
  {
    "estimate": {
      "destination_id": "dalat",
      "destination_name": "Đà Lạt",
      "days_count": 3,
      "nights": 2,
      "recommended_budget_vnd": 5950000,
      "range_min_vnd": 5000000,
      "range_max_vnd": 7000000,
      "breakdown": {
        "stay_vnd": 1300000,
        "transport_vnd": 2560000,
        "food_vnd": 950000,
        "activities_vnd": 600000,
        "buffer_vnd": 650000
      },
      "recommended_stay": { "...": "..." },
      "explanation": "...",
      "source": "AI_ESTIMATE"
    }
  }
  ```

### Updated Endpoint: `POST /api/v3/trips/generate`
- Added `ai_suggested_budget: bool = False` to `GenerateTripInput`.
- When `ai_suggested_budget=True` (or `budget_vnd` is omitted), `generate_realistic_trip` computes and persists the AI-recommended `budget_vnd` and takes full ownership of stay selection.

---

## 4. Files Touched

### Created
- `start-app.bat`
- `mobile/src/utils/currency.ts`
- `mobile/tests/currency.test.mjs`
- `mobile/src/app/search.tsx`
- `mobile/src/services/search-history.ts`
- `mobile/src/services/search-history-core.ts`
- `mobile/tests/search-history.test.mjs`
- `mobile/src/components/travel/DynamicDestinationBackdrop.tsx`
- `mobile/src/components/travel/TravelDateRangeModal.tsx`
- `mobile/src/components/travel/PreferredLocationPickerModal.tsx`

### Modified
- `backend/planner_engine.py` — added `_round_50k`, `estimate_trip_budget`, and `ai_suggested_budget` handling in `generate_realistic_trip`
- `backend/travel_api.py` — added `EstimateBudgetInput` and `POST /api/v3/trips/estimate-budget`, wired `ai_suggested_budget` in `POST /api/v3/trips/generate`
- `backend/tests/test_travel_v3.py` — added `test_ai_budget_estimation_and_ai_handover_trip_generation`
- `mobile/app.json` — set `userInterfaceStyle` to `"light"`
- `mobile/src/theme/tokens.ts`, `mobile/src/theme/ThemeProvider.tsx`, `mobile/src/hooks/use-color-scheme*.ts`, `mobile/src/app/_layout.tsx`, `mobile/src/constants/theme.ts`, `mobile/src/global.css`, `mobile/src/components/themed-text.tsx` — shifted to white & light blue light-only palette and unified global typography onto clean `Be Vietnam Pro` sans-serif
- `mobile/src/app/(tabs)/trip.tsx`, `mobile/src/app/(tabs)/assistant.tsx` — displayed `"0 VND"` for zero logged expenses/budgets and decoupled itinerary stop card clicks (navigating to `/place/[id]`) from the bottom-right edit button
- `mobile/src/components/ui/travel-primitives.tsx`, `mobile/src/app/login.tsx`, `mobile/src/app/register.tsx`, `mobile/src/app/(tabs)/profile.tsx` — removed all dark mode toggles and theme controls
- `mobile/src/features/travel/context.tsx`, `mobile/src/app/(tabs)/index.tsx` — added dynamic destination backdrop, AEROFLY-inspired `Khám phá` layout, and `"0 VND"` zero-expense formatting
- `mobile/src/services/travel-api.ts` — added `TripBudgetEstimateV3`, `estimateTripBudgetV3`, `ai_suggested_budget`, `custom_stay` support on `createManualTripV3`, and re-exported `currency.ts` helpers
- `mobile/src/components/travel/TripWizardModal.tsx` — complete overhaul of Step 1 (dates) and Step 2 (preferred locations + bottom mandatory budget & AI Suggestion with `"0 VND"` breakdown zero-formatting)
- `mobile/tests/theme-contrast.test.mjs` — updated assertions for light-only white & light blue theme WCAG AA contrast and verified all `fonts` tokens use clean `BeVietnamPro_*` sans-serif

---

## 5. Verification

- **Backend v3 Regression Suite (`test_travel_v3.py`):** 4 / 4 passed (`OK`).
- **Full Backend Discovery (`backend/tests`):** 192 / 194 passed (2 pre-existing Windows `os.symlink` privilege errors in untouched `test_demo_reset.py` and `test_source_bundle.py`).
- **Mobile Unit Tests (`currency`, `search-history`, `theme-contrast`, `glass-contrast`, `adapt.contract`, `arrival-review`, `places`):** 34 / 34 passed (`0` failures).
- **Mobile ESLint (`npm.cmd run lint`):** Passed with 0 errors, 0 warnings.
- **Mobile TypeScript (`npx.cmd tsc --noEmit`):** 0 errors in all new and modified files (1 pre-existing legacy error in untouched `mobile/src/components/glass/travel-ui.tsx:41`).
