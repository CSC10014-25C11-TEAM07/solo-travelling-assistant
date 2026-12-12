# Update 2026-12-12 — Rename Trip Feature, Linear Plan Display, AI Chatbot Markdown Fix, Password Recovery & Unified Flat Blue UI

- **Date:** 2026-12-12
- **Branch:** `vndt4-personal-dev` (based on `main` @ `6cd52e0`)
- **Scope:** End-to-End Rename Trip Feature, Chronological Linear Timeline Plan Display, Native AI Chatbot Markdown Renderer, Cryptographic Password Recovery, and Cross-Section Unified Flat Blue UI System

---

## Part E (Newest) — Rename Trip Feature

### 1. Backend Validation & Persistence (`backend/travel_api.py`, `backend/travel_store.py`)
- Hardened `PATCH /api/v3/trips/{trip_id}` (`UpdateTripInput` / `patch_trip`) and `update_trip_meta()` to normalize whitespace (`" ".join(raw.split())`) and enforce a `2–140` character length constraint after trimming, returning a structured `400 INVALID_TRIP_TITLE` (`"Tên chuyến đi cần từ 2 đến 140 ký tự."`) for blank, whitespace-only, or out-of-range titles while persisting valid Vietnamese/Unicode titles cleanly and bumping trip `version` and `updated_at`.

### 2. Shared Validation, Global State Sync & Modal UI (`mobile/src/utils/trip-title.ts`, `mobile/src/features/travel/context.tsx`, `mobile/src/components/travel/RenameTripModal.tsx`, `mobile/src/app/(tabs)/trip.tsx`)
- **`trip-title.ts`:** Added pure zero-dependency `normalizeTripTitle()` and `validateTripTitle()` (`2..140` chars, whitespace collapse, change detection, inline Vietnamese validation messages).
- **Global Context Synchronization (`TravelContext`):** Added `renameTrip(tripId, title)` calling `patchTripV3()` and updating both `trips` and `activeTrip` immediately so renamed titles reflect instantaneously across **Khám phá**, **Chuyến đi**, **Trợ lý AI**, **AddToTripSheet**, and the Trip Switcher modal.
- **`RenameTripModal.tsx`:** Built a flat monochromatic blue bottom sheet (`surfaceMetrics.sheetRadius` `20`, `36×36` bordered close button, `44px` input, `KeyboardAvoidingView`) with auto-focus, live `N/140` character counter, 1-tap clear button, Enter/Done submission, inline validation/error banner, and `Hủy` / `Lưu tên mới` actions.
- **Two Discoverable Entry Points (`trip.tsx`):**
  - Added a flat `38×38` `pencil` button right in the **Chuyến đi** header beside the trip title switcher and `+ Mới` pill.
  - Added a flat `32×32` `pencil` rename button alongside a matched flat `32×32` `trash` button on every trip row inside **Chuyến đi của tôi** so users can rename both the active trip and any inactive saved trip, displaying a confirmation toast upon save.

### 3. Verification (`backend/tests/test_travel_v3.py`, `mobile/tests/trip-title.test.mjs`, `mobile/tests/ui-consistency.test.mjs`)
- Added backend test `test_rename_trip_validation_and_persistence` (**8/8** `test_travel_v3.py` passing), added 3 mobile tests in `mobile/tests/trip-title.test.mjs`, and registered `RenameTripModal.tsx` in `ui-consistency.test.mjs`.
- **Results:** **8/8** backend v3 tests passing, **91/91** mobile unit tests passing, `tsc --noEmit` (`0` errors), `eslint` (`0` errors, `0` warnings), and `AST_NESTED_INTERACTIVE_COUNT=0`.

---

## Part D — Linear Chronological Plan Display Redesign

### 1. Linear Timeline Model & Helpers (`mobile/src/utils/itinerary-groups.ts`)
- Added **`buildLinearItinerary()`**, **`getTimeOfDayPeriod()`**, and **`formatDurationBadge()`** to preserve **strict chronological top-to-bottom order** instead of splitting stops across collapsible category accordions (`Đã đi qua`, `Di chuyển & Lưu trú`, `Hoạt động & Tham quan`, `Ẩm thực & Nghỉ ngơi`):
  - Keeps visited, skipped, fixed Check-in/Check-out, dining, and sightseeing stops right in their exact chronological sequence on the timeline spine.
  - Emits inline period transition flags (`BUỔI SÁNG`, `BUỔI TRƯA`, `BUỔI CHIỀU`, `BUỔI TỐI`), adjacent transit-leg markers (`showTransitFromPrev`), rail completion state (`prevWasVisited`), and extracts any `Về nơi lưu trú` entry cleanly as the terminal anchored endpoint.
  - Computes day-level `LinearDayStats` (`totalStops`, `visitedCount`, `remainingCount`, `progressPct`, `firstStartTime`, `lastEndTime`, `lastMovableIndex`, `periodCount`).

### 2. Continuous Linear Timeline UI (`mobile/src/app/(tabs)/trip.tsx`)
- Replaced grouped category accordions with a clean, flat **Linear Chronological Timeline**:
  - **Day Span & Completion Strip:** Displays the day's chronological span (`HH:MM – HH:MM · N điểm dừng`), visited count pill (`X/N đã đến`), and a slim `4px` flat blue progress bar right above the timeline.
  - **Continuous Vertical Spine & Responsive Time Gutter:** Renders a continuous `2px` vertical spine (`#9ECAE1` upcoming / `theme.success` completed) with crisp `28×28` numbered, checkmark, fixed-milestone (`home`/`suitcase`), and terminal `moon` nodes. On desktop (`isDesktop`), renders a dedicated right-aligned `68px` time column (`start_time`, `end_time`, compact duration) to the left of the rail; on mobile, displays a compact flat `#EFF3FF` time pill inside the card header to maximize card breathing room.
  - **Inline Non-Collapsible Period Anchors & Accurate Transit Legs:** Renders minimal inline `BUỔI SÁNG` / `BUỔI TRƯA` / `BUỔI CHIỀU` / `BUỔI TỐI` markers directly along the spine and clickable Google Maps transit-leg pills (`X.X km · Y phút`) strictly between chronologically adjacent stops.
  - **Preserved Interactions & Flat Styling:** Clicking a location card navigates to `/place/[id]`, the dedicated bottom-right `Chỉnh sửa` button opens `EditItemSheet`, Check-in/Check-out & terminal `Về nơi lưu trú` cards use crisp flat solid left-accent borders (removing noisy dashed outlines), and day summary action icons use flat solid `fill` weights.

### 3. Verification (`mobile/tests/itinerary-groups.test.mjs`)
- Added 3 unit tests verifying `getTimeOfDayPeriod`, `formatDurationBadge`, strict chronological ordering, inline period transitions, rail flags, terminal stay extraction, progress stats, and removal of accordion grouping in `trip.tsx`.
- **Results:** **88/88** mobile unit tests passing (`itinerary-groups.test.mjs` 6/6, `ui-consistency.test.mjs` 4/4), `tsc --noEmit` (`0` errors), `eslint` (`0` errors, `0` warnings), and `NESTED_INTERACTIVE_COUNT=0`.

---

## Part C — AI Chatbot Markdown Renderer Fix

### 1. Root Cause
- `mobile/src/app/(tabs)/assistant.tsx` rendered incoming AI replies (`msg.content`) as a single raw `<Text>{msg.content}</Text>`, causing Markdown emitted by `backend/travel_ai.py` and live OpenAI/Gemini completions (`**bold**`, `*italic*`, `` `08:30–10:00` ``, `### Heading`, `-` / `•` bullet lists, `1.` numbered lists, blockquotes, fenced code blocks, Markdown links, and pipe tables) to appear literally as raw markup characters inside chat bubbles and rich cards.

### 2. Zero-Dependency Native Markdown Parser & Renderer (`mobile/src/utils/chat-markdown.ts`, `mobile/src/components/travel/ChatMarkdownText.tsx`)
- **`parseInlineMarkdown()` & `parseMarkdownBlocks()` (`chat-markdown.ts`):**
  - Inline tokens: `**bold**` / `__bold__`, `*italic*` / `_italic_` (preserving `snake_case` identifiers like `demo_rider` and `city_center`), `***bold italic***`, `~~strikethrough~~`, `` `inline code` ``, `[label](https://...)` safe links (filtering `javascript:` / unsafe protocols via `isSafeLinkUrl()`), auto-linked bare URLs (trimming trailing punctuation), Vietnamese punctuation & guillemets (`**«Áp dụng»**`), nested inline tokens (`**Sáng (`08:00`)**`), and escaped characters.
  - Block structures: headings (`#`–`####`), paragraphs preserving explicit line breaks, unordered bullet lists (`-`, `*`, `+`, `•` with nested indentation), ordered numbered lists (`1.`, `1)` with nested indentation), blockquotes (`>`), fenced code blocks (```` ```lang ... ``` ````), pipe Markdown tables (`| ... |` + alignment divider), horizontal rules (`---` / `***` / `___`), plus `stripMarkdownToPlainText()` accessibility helper.
- **`ChatMarkdownText` (`ChatMarkdownText.tsx`):**
  - Pure native React Native renderer built with nested `<Text>` spans for inline tokens (safe across Web/iOS/Android with `selectable` text, native `Linking.openURL` links, zero `<View>`-inside-`<Text>` layout errors, and zero nested buttons).
  - Styled strictly in the monochromatic 6-shade flat blue palette (`#EFF3FF`, `#C6DBEF`, `#9ECAE1`, `#3182BD`, `#08519C`), `BeVietnamPro` sans-serif typography, and `surfaceMetrics` radii, with horizontally scrollable flat blue pipe tables and a `compact` inline mode for rich cards.

### 3. AI Chat & Rich-Card Wiring (`mobile/src/app/(tabs)/assistant.tsx`, `mobile/src/components/v2/SocialImportModal.tsx`)
- **`assistant.tsx`:** Replaced raw `<Text>` on incoming AI bubbles (`!isUser`) with `<ChatMarkdownText content={msg.content} tone="assistant" />` while keeping outgoing user messages verbatim; slightly widened AI bubbles (`84%` mobile / `86%` desktop) for clean lists and tables; and wired `<ChatMarkdownText compact ... />` into `WEATHER_CARD` (`advisory`) and `REPLAN_PREVIEW` (`summary`, `tradeoff`).
- **`SocialImportModal.tsx`:** Replaced the manual `result.summary.replace(/\*\*/g, '')` strip hack with `<ChatMarkdownText content={result.summary} compact ... />`.

### 4. Verification (`mobile/tests/chat-markdown.test.mjs`)
- Added 4 unit tests covering inline formatting & Vietnamese punctuation (`**«Áp dụng»**`, nested `` `code` ``), `snake_case` preservation & unsafe `javascript:` URL rejection, full block parsing (headings, nested lists, blockquotes, fenced code blocks, pipe tables, horizontal rules), and `stripMarkdownToPlainText`.
- **Results:** **60/60** mobile unit tests passing (`chat-markdown.test.mjs` 4/4), `tsc --noEmit` (`0` errors), and `eslint` (`0` errors, `0` warnings across all touched files).

---

## Part B — Complete Password Recovery & Account Security System

### 1. Backend Cryptographic Recovery Schema & Endpoints (`backend/auth.py`, `backend/.env.example`)
- **Additive SQLite Schema & Migrations (`init_auth_db` / `_ensure_auth_tables`):**
  - Added `recovery_email` (with case-insensitive partial unique index `idx_users_recovery_email`) and `recovery_code_hash` (Argon2id-hashed single-use backup recovery key `SOLO-XXXX-XXXX-XXXX`) onto `users`, preserving 100% backward compatibility with existing accounts.
  - Added `password_reset_tokens` table storing SHA-256 salted OTP hashes (`sha256(token_id:otp)`), single-use `reset_token_hash`, 10-minute expiration (`expires_at`), attempt counter (`attempts` / `max_attempts = 5`), `verified_via` (`OTP` | `RECOVERY_KEY`), and `used_at`.
  - Extended `POST /api/v1/auth/register` with optional `recovery_email` (`409 RECOVERY_EMAIL_TAKEN` on duplicate).
- **3-Step Recovery API & Security Hardening:**
  - `POST /api/v1/auth/password-recovery/request`: Accepts username or recovery email (`identifier`), blocks the shared guest `demo_rider` account (`400 DEMO_ACCOUNT_LOCKED`), invalidates prior active OTPs, and generates a cryptographically random 6-digit OTP (`10 min` TTL, `5` max attempts). Delivers via real SMTP (`SMTP_HOST`/`SMTP_PORT`/`SMTP_USER`/`SMTP_PASS`/`SMTP_FROM`/`SMTP_USE_SSL`) when configured (non-enumerating, never leaking OTP in HTTP response), or returns transparent `LOCAL_PREVIEW` dev OTP when SMTP is unconfigured locally.
  - `POST /api/v1/auth/password-recovery/verify`: Verifies either the 6-digit OTP (with atomic brute-force tracking & `429 TOO_MANY_ATTEMPTS` lockout after 5 failures) or personal Backup Recovery Key (`SOLO-XXXX-XXXX-XXXX`, Argon2id verified), issuing a single-use 10-minute `reset_token`.
  - `POST /api/v1/auth/password-recovery/reset`: Validates new password (`6..128` chars), updates `users.password_hash` with Argon2id, consumes all active reset tokens (and clears single-use backup recovery key if used), and **immediately revokes ALL active sessions** for the user so compromised sessions cannot persist.
- **Authenticated Profile Security APIs:**
  - `GET /api/v1/auth/recovery-settings` & `PUT /api/v1/auth/recovery-settings`: Manage `recovery_email` and generate/rotate a one-time Backup Recovery Key (`SOLO-XXXX-XXXX-XXXX`, returned once in plaintext).
  - `POST /api/v1/auth/change-password`: Verifies `current_password` via Argon2id, rejects reuse of the same password, updates `password_hash`, and revokes all other sessions while preserving the caller's active session.

### 2. Mobile / Web Recovery Flow & Profile Security UI (`mobile/src/app/forgot-password.tsx`, `mobile/src/app/login.tsx`, `mobile/src/app/register.tsx`, `mobile/src/app/_layout.tsx`, `mobile/src/app/(tabs)/profile.tsx`, `mobile/src/features/plan/api.ts`, `mobile/src/utils/password-recovery.ts`)
- **Dedicated Riot-Style Recovery Screen (`forgot-password.tsx`):** Built over the shared full-bleed `SequentialVideoBackdrop`, top-left `AuthBrandLogo`, centered pure-white card, `AuthFloatingField`, and `68×68` `AuthArrowSubmitButton` (`→`) with a 3-segment flat blue progress bar:
  - Step 1: Username or recovery email lookup (pre-filled from login when typed).
  - Step 2: Verification switcher (`Mã OTP 6 số` | `Mã dự phòng`) with live `MM:SS` countdown, `Gửi lại mã`, and a local-mode preview card with 1-tap `Điền nhanh` when SMTP is not configured.
  - Step 3: New password & confirmation with live validation checklist (`6–128` chars, confirmation match).
  - Step 4: Success state returning cleanly to `/login` with the recovered username pre-filled.
- **Auth & Profile Wiring:** Permitted unauthenticated access to `/forgot-password` in `_layout.tsx` `SessionGuard`; linked `QUÊN MẬT KHẨU?` in `login.tsx` directly to `/forgot-password`; added optional `EMAIL KHÔI PHỤC (TÙY CHỌN)` to `register.tsx`; added a matched flat **`Bảo mật & Khôi phục mật khẩu`** card inside **Hồ Sơ** (`profile.tsx`) for managing recovery email, generating backup keys, and changing passwords.

### 3. Verification (`backend/tests/test_password_recovery.py`, `mobile/tests/password-recovery.test.mjs`, `mobile/tests/ui-consistency.test.mjs`)
- Added 5 backend integration tests covering full OTP recovery (username & email), session revocation, 5-attempt lockout (`429`), expired/replayed token rejection, single-use backup recovery key flow, authenticated settings/duplicate email/password change, `demo_rider` lock, and mocked SMTP delivery without dev OTP leakage.
- Added 4 mobile unit tests covering email/username/OTP/backup-key/password validators, countdown formatting, `SessionGuard` route access, and login linkage, plus added `forgot-password.tsx` to `ui-consistency.test.mjs`.
- **Results:** **12/12** backend auth/recovery/media tests passing, **56/56** mobile unit tests passing, `tsc --noEmit` (`0` errors), `eslint` (`0` errors/warnings), and `NESTED_INTERACTIVE_COUNT=0`.

---

## Part A — Unified UI Style Across Every Section

### 1. Shared Flat Geometry Grammar & Primitives (`mobile/src/theme/tokens.ts`, `mobile/src/theme/highland.ts`, `mobile/src/components/ui/travel-primitives.tsx`)
- Added **`surfaceMetrics`** in `tokens.ts` (re-exported via `highland.ts`) establishing one strict monotonic flat geometry hierarchy aligned with `FLAT_CONTROL_METRICS`:
  - **Chips / Tags / Compact Badges:** `chipRadius: 8`, `chipHeight: 32`, `badgeHeight: 24`
  - **Inputs / Primary CTAs / Icon Buttons / Toasts / Segmented Tracks:** `controlRadius: 10`, `inputHeight: 44`, `toolbarHeight: 40`, `toastRadius: 10`, `closeBtnSize: 36`
  - **Key-Fact / Option Tiles:** `tileRadius: 12`
  - **Cards / Accordions / Empty States / Poster Cards:** `cardRadius: 14`, `iconBoxSize: 34`, `iconBoxRadius: 8`
  - **Bottom Sheets / Modals:** `sheetRadius: 20`
  - **Typography Anchor Hierarchy:** `screenTitleSize: 22` (`lineHeight: 30`), `sectionTitleSize: 17` (`lineHeight: 24`)
- Added reusable **`ToastBanner`** primitive and standardized `IconBadge` (`size="sm"` → `34×34`, `borderRadius: 8`) and `SectionHeader` (`17px` `sansBold`) in `travel-primitives.tsx`.

### 2. Eliminated Off-Palette Colors & Legacy Traveloka Styling
- **`mobile/src/components/travel/TravelDateRangeModal.tsx`:** Removed all off-palette legacy Traveloka colors (`#0194F3`, `#0056B8`, `#2B8FF7`, `#FF5E1F` orange CTA button, `#E53935`, `#B0BAC5`, `#0F172A`) and unified the header, selected range bar, endpoint borders, Sunday highlights, and confirm CTA strictly to the 6-shade monochromatic blue palette (`theme.primary` `#08519C`, `theme.paletteSteel` `#3182BD`, `theme.paletteSky` `#9ECAE1`, `theme.danger` `#B91C1C`, `theme.ink` `#072549`).
- Replaced stray `#E5EFFB` in `trip.tsx` with `theme.paletteIce` (`#EFF3FF`), harmonized saved-heart red to `primitives.coral600` (`#DC2626`) across `PlaceCardV3.tsx` and `place/[id].tsx`, harmonized rating stars to `theme.warning`, and aligned `AuthChrome.tsx` resting field fill to `BLUE_PALETTE.ice` (`#EFF3FF`) + `BLUE_PALETTE.mist` border.

### 3. Screen-by-Screen Visual Unification
- **Khám phá (`mobile/src/app/(tabs)/index.tsx`):** Preserved handwritten destination hero, 10s dimmed insights carousel, and hover-zoom poster cards while aligning dual widgets, weather forecast, active trip card, planner/social banners (`borderRadius: 14`), trip badge (`8`), stat pills & toast (`10`), and flat solid AI shortcut icon (`fill`).
- **Bản đồ (`mobile/src/app/(tabs)/explore.tsx`):** Added a unified top screen header (`Bản đồ` `22px` `sansExtraBold` + destination subtitle + live place-count pill) matching `Hồ Sơ` and `Chuyến đi`, unified empty/toast radii (`14`/`10`), and switched all filter icons to flat solid `fill`.
- **Chuyến đi (`mobile/src/app/(tabs)/trip.tsx`):** Upgraded screen header title to `22px` `sansExtraBold`, styled active segmented workspace tabs (`Lịch trình`, `Bản đồ`, `Lưu trú & Đồ`, `Ngân sách`) with solid `#08519C` fill & crisp white labels matching the desktop floating dock, upgraded all Prep & Budget cards (`Nơi lưu trú`, `Đặt chỗ & Vé`, `Danh sách hành lý`, `Tổng quan ngân sách`, `Ghi nhanh khoản chi thực tế`, `Lịch sử chi tiêu`) to uniform `34×34` `#C6DBEF` icon badges + `17px` headings, standardized all cards (`14`), inputs (`44`/`10`), tags/pills/chevrons/edit pills (`8`), and modal sheets (`20`).
- **Trợ lý AI (`mobile/src/app/(tabs)/assistant.tsx`):** Preserved Messenger/iMessage chat bubbles & keyboard avoidance while unifying header typography (`18px` `sansExtraBold`), solid flat header action icons, toast bar (`10` instead of `999`), rich/replan/generated cards (`14` instead of `18`), `34×34` icon boxes, and quick-reply / replan / KPI chips (`8` instead of `999`).
- **Hồ Sơ (`mobile/src/app/(tabs)/profile.tsx`) & Onboarding (`mobile/src/app/onboarding.tsx`):** Unified `Hồ Sơ` header (`22px`), cards (`14`), and inputs (`44`/`10`); unified `Onboarding` chips (`8` instead of `999`), cards (`14`), inputs (`44`/`10`), and aligned the footer `Quay lại` button height (`48` → `44`) pixel-for-pixel with `ActionButton`.
- **Tìm kiếm (`mobile/src/app/search.tsx`) & Chi tiết địa điểm (`mobile/src/app/place/[id].tsx`):** Unified `search.tsx` history/empty/grid cards (`14`), `34×34` icon boxes, square-tile empty icon (`48×48`, `12`), and sort sheet (`20`, `36×36` bordered close button); upgraded `place/[id].tsx` 2×2 key facts with crisp solid icons (`wallet`, `clock`, `gauge`, `compass`) and matched `34×34` icon badges across all detail info cards (`Điểm nổi bật`, `Kinh nghiệm hữu ích`, `Lưu ý trước khi đi`).
- **All Bottom Sheets & Modals (`TripWizardModal`, `PreferredLocationPickerModal`, `DestinationPickerModal`, `AddToTripSheet`, `EditItemSheet`, `SmartReplanSheet`, `SocialImportModal`, `TravelDateRangeModal`, `PlaceCardV3`):** Standardized every sheet to `20px` top corners, uniform `36×36` `borderRadius: 10` close buttons (replacing the circular `40×40` button in `SocialImportModal`), `44px` `borderRadius: 10` inputs, `borderRadius: 8` chips/badges, `borderRadius: 14` cards/posters, and flat solid `fill` icon weights.

### 4. Verification (`mobile/tests/ui-consistency.test.mjs`)
- Added 4 automated UI consistency regression tests verifying `surfaceMetrics` alignment with `FLAT_CONTROL_METRICS`, zero off-palette legacy hex colors across all 20 active UI files, universal adoption of `surfaceMetrics`, and uniform sheet chrome across all 8 modals/sheets.
- **Results:** `tsc --noEmit` (`0` errors), `eslint` (`0` errors, `0` warnings across all 21 updated files), `NESTED_INTERACTIVE_COUNT=0` across all `mobile/src/**/*.tsx`, and **52/52** mobile unit tests passing.
