# Update 2026-12-09 — Messenger-Style AI Assistant Chat, Keyboard Avoidance & Search Engine Sorting

- **Date:** 2026-12-09
- **Branch:** `vndt4-personal-dev` (based on `main` @ `92c571a`)
- **Scope:** AI Assistant Messenger/iMessage Redesign & Cross-Platform Keyboard Avoidance, Dedicated Search Engine (`/search`) Standard Sorting System, Backend Query-Relevance Boosting, Map Tab Sort Hand-Off

---

## 1. Summary of Changes

### 1.0 AI Assistant Chat (`Trợ lý AI`) — Messenger / iMessage Redesign & Keyboard Avoidance
- **Modern Messaging App UI (`mobile/src/app/(tabs)/assistant.tsx`, `mobile/src/components/travel/AssistantPromptComposer.tsx`):**
  - Replaced the screen-blocking modal composer dialog with an authentic **docked inline messaging bar** (`+` quick review-import trigger, auto-expanding pill `TextInput`, circular azure Send button, Web `Enter` / `Shift+Enter` + Vietnamese IME handling).
  - Upgraded the conversation header to a Messenger/iMessage style featuring a circular azure AI avatar with a **live green online status dot**, `"Trợ lý AI"` title, live destination/trip status subtitle, and circular header action buttons.
  - Added **consecutive message bubble clustering** (`getMessageGroupMeta`) with dynamic directional corner tails (`#006EC7` outgoing right-aligned blue bubbles, `#EDF4FC` incoming left-aligned bubbles), tight intra-group spacing (`3px` vs `14px`), bottom-aligned small AI cluster avatars, relative Vietnamese timestamp dividers (`Hôm nay · HH:mm`, `Hôm qua · HH:mm`), delivery status (`Đang gửi...` / `Đã gửi`), a Messenger-style profile welcome screen with icebreaker pills, staggered animated 3-dot typing indicator (`TypingDotsBubble`), and horizontal quick-reply chips.
  - Preserved all v3 rich cards (`PLACE_LIST`, `WEATHER_CARD`, `TRIP_WIZARD_CTA`, `REPLAN_PREVIEW`, `REPLAN_ACTION`, `EXPENSE_LOGGED`, `SOS_EMERGENCY`) cleanly aligned inside the assistant bubble column.
- **Smooth Cross-Platform Keyboard Avoidance (`mobile/app.json`, `mobile/src/app/(tabs)/_layout.tsx`, `mobile/src/app/(tabs)/assistant.tsx`):**
  - Added `"softwareKeyboardLayoutMode": "resize"` to Android config in `mobile/app.json`.
  - Updated `CommercialTabBar` in `(tabs)/_layout.tsx` to hide automatically when the native mobile keyboard opens (`keyboardWillShow`/`keyboardDidShow`) and restore on dismiss, eliminating tab-bar stacking and bottom offset gaps.
  - Wrapped the chat thread + inline composer in `KeyboardAvoidingView` (`behavior="padding"` on iOS & Android via `getKeyboardAvoidingBehavior`), added `keyboardDismissMode="interactive"` (iOS) / `"on-drag"` (Android), `keyboardShouldPersistTaps="handled"`, automatic scroll-to-bottom on keyboard show & content growth, and `window.visualViewport` inset handling for mobile browsers.

### 1.1 Standard Sorting System for Search Engine (`Công cụ tìm kiếm`)
- **Deterministic Sorting & Relevance Engine (`mobile/src/utils/search-sort.ts`):**
  - Implemented 5 standard commercial sort options (`SEARCH_SORT_OPTIONS`):
    1. **Liên quan nhất (`relevance`)** — accent-insensitive Vietnamese query matching (exact title > prefix > word-boundary > title tokens > highlights/address tokens) balanced with rating and proximity.
    2. **Đánh giá cao nhất (`rating`)** — highest rating first with distance and Vietnamese alphabetical tie-breakers.
    3. **Giá thấp đến cao (`price_asc`)** — lowest minimum price first (free spots first, then budget-friendly).
    4. **Giá cao đến thấp (`price_desc`)** — highest maximum price first for premium stays & experiences.
    5. **Gần trung tâm nhất (`distance`)** — nearest `distance_km` / `dist_to_center_km` first, pushing missing distances to the end.
  - Pure dependency-free TypeScript utility ensuring instant client-side re-ordering across both curated catalog items and live OSM fallback results without mutating source arrays.
- **Dedicated Search Screen Sorting UI (`mobile/src/app/search.tsx`):**
  - Added a header **Sort Trigger Pill** (`sliders` + active sort short label + `caretDown`) beside the active location context badge (`Đang tìm tại <location>`).
  - Added a non-collapsing horizontal **Quick Sort Strip** directly above both the contextual 2-column image suggestions grid and live search results grid.
  - Added a full **Sort Options Bottom Sheet Modal** (`Sắp xếp kết quả`) with clear Vietnamese descriptions and radio checkmarks for each sort mode.
  - Wired `sort: toApiSortParam(sortBy)` into `explorePlacesV3` (increased fetch window to 40 suggestions / 60 search results) so backend sorting and instant client sorting stay synchronized with zero spinner flicker when switching sort options.
  - Added subtle distance readouts (`m` / `km`) alongside prices in the 2-column visual result cards.
- **Backend Query-Relevance Boosting (`backend/travel_store.py`):**
  - Enhanced `query_places(..., sort="recommended")` so when a search query `q` is provided, exact title, prefix title, and substring title matches are ranked strictly ahead of partial description/tag matches before applying `limit`.
- **Map & List Hand-Off (`mobile/src/app/(tabs)/explore.tsx`):**
  - Added `price_desc` (`Giá cao → thấp`) to `explore.tsx` sort options and wired bidirectional `sort` route parameters between `/search` and `/(tabs)/explore`.

### 1.2 Confirmed Search Engine Requirements
- **Dedicated UI:** Full-screen `/search` route launched from both `Khám phá` (`(tabs)/index.tsx`) and `Bản đồ` (`(tabs)/explore.tsx`).
- **Contextual Grid Suggestions:** 2-column visual photo cards strictly scoped to the user's currently selected location (`activeDestination`).
- **Search History:** Persistent recent searches (`Tìm kiếm gần đây`) scoped to the active destination with per-item remove (`✕`) and `"Xóa tất cả"`.
- **Trending Destinations Removed:** Verified zero remaining references to `"Điểm đến thịnh hành"` / `"Trending Destinations"` across `mobile/src`.

---

## 2. Files Touched

### Created
- `mobile/src/utils/search-sort.ts` — pure sorting engine, relevance scorer, and API sort mapping helpers
- `mobile/tests/search-sort.test.mjs` — 6 unit tests covering relevance, rating, price asc/desc, distance, immutability, and API mapping

### Modified
- `mobile/app.json` — added Android `softwareKeyboardLayoutMode: "resize"` for native IME resizing
- `mobile/src/app/(tabs)/_layout.tsx` — hid custom bottom tab bar (`CommercialTabBar`) while mobile virtual keyboard is open
- `mobile/src/app/(tabs)/assistant.tsx` — full Messenger/iMessage chat redesign (grouped bubbles, tails, live online avatar header, timestamp dividers, animated 3-dot typing indicator, keyboard avoidance + mobile web `visualViewport` inset)
- `mobile/src/components/travel/AssistantPromptComposer.tsx` — replaced modal composer popup with an inline Messenger/iMessage auto-expanding pill composer bar
- `mobile/src/components/travel/assistant-composer-utils.ts` — added `getKeyboardAvoidingBehavior`, `getMessageGroupMeta`, and `formatChatTimestamp`
- `mobile/tests/assistant-composer.test.mjs` — expanded unit tests for keyboard behavior, message clustering, and timestamp formatting
- `mobile/src/app/search.tsx` — added header sort trigger, horizontal quick sort bar, sort bottom-sheet modal, distance badges on grid cards, and live sorted results/suggestions
- `mobile/src/app/(tabs)/explore.tsx` — added `price_desc` sort support and synced `sort` route parameter with `/search`
- `backend/travel_store.py` — boosted exact/prefix/substring title matches in `query_places` when `sort="recommended"` and `q` is provided

---

## 3. Verification

- **Mobile Unit Tests (`assistant-composer`, `search-sort`, `search-history`, `currency`, `theme-contrast`, `glass-contrast`, `adapt.contract`, `arrival-review`, `places`):** 48 / 48 passed (`0` failures).
- **Mobile ESLint (`npm.cmd run lint`):** Passed with `0` errors, `0` warnings.
- **Mobile TypeScript (`npx.cmd tsc --noEmit`):** Passed with `0` errors.
- **Backend v3 Regression Suite (`backend/tests/test_travel_v3.py`):** 7 / 7 passed (`OK`).
