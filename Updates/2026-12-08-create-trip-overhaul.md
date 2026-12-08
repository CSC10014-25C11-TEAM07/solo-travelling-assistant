# Update 2026-12-08 — Create Trip Module UI/UX & AI Budget Overhaul

- **Date:** 2026-12-08
- **Branch:** `vndt4-personal-dev` (based on `main` @ `92c571a`)
- **Scope:** Mobile Trip Creation Wizard (`Step 1` & `Step 2`) + Backend v3 Budget Estimation & AI Hand-off Logic

---

## 1. Summary of Changes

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
    - Includes an `AI tự chọn nơi lưu trú phù hợp` option and an expandable manual entry form for pre-booked stays (name, address, nightly VND rate).
  - **Điểm muốn ghé** tab:
    - Live search + category filters (`Tất cả`, `Tham quan`, `Ẩm thực`, `Cà phê`, `Đã lưu`) pulling from destination places and the user's saved wishlist.
    - Multi-select up to 10 must-visit places pinned directly into `must_include_place_ids` during AI trip generation.
- Automatically resets stay and must-visit selections when switching destinations to avoid cross-city mismatches.

### 1.3 "Budget" (`Ngân sách`) — Mandatory Custom Input + AI Suggestion Hand-off
- **Mandatory Custom Input:**
  - Removed all preset budget chips (`2tr`, `3.5tr`, `5tr`, `8tr`, `12tr`).
  - Added required VND input (`>= 200.000 đ`) with live thousand-separator formatting (`5.000.000`), currency suffix, and inline validation blocking submission when empty or below minimum.
- **AI Suggestion (`Gợi ý từ AI`) Directly Below Input:**
  - Added a dedicated **"Gợi ý từ AI (AI Suggestion)"** trigger directly underneath the budget field.
  - Selecting it calls `POST /api/v3/trips/estimate-budget` (automatically recalculating whenever destination, dates, transport, group, pace, or interests change) and displays an inline **AI Recommended Budget Card** containing:
    - Recommended total budget (`VNĐ`) + realistic min–max range.
    - Itemized breakdown: **Lưu trú**, **Di chuyển**, **Ăn uống**, **Tham quan**, and **Dự phòng (~12%)**.
    - Recommended stay preview and concise Vietnamese explanation.
  - **Complete AI Hand-off:** When active, accommodation and location selection are handed completely over to AI (`ai_suggested_budget: true`), manual-blank trip creation is hidden in favor of full AI trip generation, and users can tap **"Tự nhập"** (or type in the input field) to switch back to manual budget mode anytime.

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
- `mobile/src/components/travel/TravelDateRangeModal.tsx`
- `mobile/src/components/travel/PreferredLocationPickerModal.tsx`

### Modified
- `backend/planner_engine.py` — added `_round_50k`, `estimate_trip_budget`, and `ai_suggested_budget` handling in `generate_realistic_trip`
- `backend/travel_api.py` — added `EstimateBudgetInput` and `POST /api/v3/trips/estimate-budget`, wired `ai_suggested_budget` in `POST /api/v3/trips/generate`
- `backend/tests/test_travel_v3.py` — added `test_ai_budget_estimation_and_ai_handover_trip_generation`
- `mobile/src/services/travel-api.ts` — added `TripBudgetEstimateV3`, `estimateTripBudgetV3`, `ai_suggested_budget`, and `custom_stay` support on `createManualTripV3`
- `mobile/src/components/travel/TripWizardModal.tsx` — complete overhaul of Step 1 (dates) and Step 2 (budget + preferred locations)

---

## 5. Verification

- **Backend v3 Regression Suite (`test_travel_v3.py`):** 4 / 4 passed (`OK`).
- **Full Backend Discovery (`backend/tests`):** 192 / 194 passed (2 pre-existing Windows `os.symlink` privilege errors in untouched `test_demo_reset.py` and `test_source_bundle.py`).
- **Mobile ESLint (`npm.cmd run lint`):** Passed with 0 errors, 0 warnings.
- **Mobile TypeScript (`npx.cmd tsc --noEmit`):** 0 errors in all new and modified files (1 pre-existing legacy error in untouched `mobile/src/components/glass/travel-ui.tsx:41`).
