# Update 2026-12-09 — PR #49 Review Fixes (Backend Consistency, Search Safety, Race Guard & Launcher Hardening)

- **Date:** 2026-12-09
- **Branch:** `fix/pr49-review-fixes` (branched from `main` @ `037e227`, merged back into `main`)
- **Scope:** High & Medium review fixes following PR #49 (`037e227`), keeping the White & Light Blue light-only theme untouched.

---

## 1. Summary of Fixes

### 1.1 Restored Merge-Dropped Rules & Changelog History
- Restored **`## 5. Mandatory Cross-Layer & UI Sync`** in `.agent/rules/project-rules.md` that was inadvertently removed during merge `26c6444` (while preserving PR #49's *"One updates file per day"* rule in Section 4).
- Restored the `2026-12-08` catalog expansion entries (`108 → 228 → 483` Đà Lạt places, dynamic import toolkit, UI/API limit sync, and PythonAnywhere deployment hardening) in `Updates/CHANGELOG.md`.

### 1.2 Backend Cost Estimator & Generator Consistency (`backend/planner_engine.py`)
- **Preview-to-Trip Stay Parity:** `generate_realistic_trip` now reuses `est["recommended_stay"]` directly when `ai_suggested_budget=True` (or `budget_vnd is None`) and the user did not manually choose a stay, eliminating the bug where Step 2 preview showed one hotel (e.g., `285k/đêm`) while the generated trip booked a different hotel (`825k/đêm`).
- **Accurate Meal Pin Math:** Separated `pinned_food_count` from total `pinned_count` in `estimate_trip_budget` so pinning sightseeing spots never reduces remaining daily meal estimates. Aligned `interest_act_bonus` keys with mobile `INTEREST_OPTIONS` (`checkin`, `cloud_hunting`).
- **Zero-Cost Custom Stay Support:** Updated `select_stay_for_trip`, `TripWizardModal.tsx`, and `PreferredLocationPickerModal.tsx` so explicitly entering `0` VND/night (e.g., staying with family/friends) persists as `0 VND` instead of being coerced to `550.000đ` / `650.000đ`.

### 1.3 Search History SecureStore 2KB Safety & Destination Scoping
- Added `serializeHistoryWithinLimit` (`MAX_SECURE_STORE_BYTES = 1800`) in `mobile/src/services/search-history-core.ts` and wired it into `mobile/src/services/search-history.ts`, stripping unused `imageUrl`, capping field lengths, and trimming oldest items if ever needed so Android/iOS `SecureStore` writes never silently fail past the 2048-byte key ceiling.
- Added `filterHistoryByDestination` and scoped `Tìm kiếm gần đây` on `mobile/src/app/search.tsx` to `activeDestination.destination_id`.

### 1.4 True Search Result Totals & Home Race-Condition Guard
- Updated `mobile/src/app/search.tsx` to display the API's true `res.total` (`matchedTotal`) instead of the `limit: 24` sliced length, and switched place grid cards to `formatPriceRangeV3`.
- Guarded `loadDestinationFeed` in `mobile/src/app/(tabs)/index.tsx` with a monotonic request ID ref (`feedReqIdRef`) so rapid destination switching ignores stale out-of-order responses.
- Added a 220ms debounce on `estimateTripBudgetV3` in `mobile/src/components/travel/TripWizardModal.tsx`.

### 1.5 Windows 1-Click Launcher Hardening (`start-app.bat`)
- Excluded virtual adapters (`vEthernet`, `WSL`, `Docker`, `Tailscale`, `ZeroTier`, `VirtualBox`, `VMware`, `TAP`, `Loopback`, `Bluetooth`, `Hyper-V`), selected a single IPv4 via `Select-Object -First 1`, and added a `.NET NetworkInterface` fallback when WMI/CIM (`Get-NetIPConfiguration`) is unavailable so multi-IP/virtual adapters or restricted CIM environments never break `EXPO_PUBLIC_API_URL`.
- Replaced raw port-listening check with an HTTP probe against `http://127.0.0.1:8002/health` (`status == 'ok'`), warning explicitly if port `8002` is occupied by an unrelated process.

---

## 2. Files Touched

### Created
- `Updates/2026-12-09-pr49-review-fixes.md`

### Modified
- `.agent/rules/project-rules.md`
- `Updates/CHANGELOG.md`
- `backend/planner_engine.py`
- `backend/tests/test_travel_v3.py`
- `mobile/src/app/(tabs)/index.tsx`
- `mobile/src/app/search.tsx`
- `mobile/src/components/travel/PreferredLocationPickerModal.tsx`
- `mobile/src/components/travel/TripWizardModal.tsx`
- `mobile/src/services/search-history-core.ts`
- `mobile/src/services/search-history.ts`
- `mobile/tests/search-history.test.mjs`
- `start-app.bat`

---

## 3. Verification

- Backend v3 + catalog + upgrade tests: **12/12 PASS** — `test_travel_v3.py` (including stay parity, `0 VND` stay, and sightseeing pin meal invariance), `test_catalog_import.py`, `test_upgrade_v2.py`.
- Mobile tests: `node --experimental-strip-types --test tests/*.test.mjs` (36 tests including SecureStore byte-budget & destination filter tests).
- Mobile static analysis: `npx.cmd tsc --noEmit` (0 errors) & ESLint on all modified files (0 errors, 0 warnings).
- Launcher dry-run: `cmd /c start-app.bat --check` (preflight check verified).

---

## 4. PR #48 Integration & AI Assistant Composer Polish

- **Integrated Commit:** PR #48 (`fix/assistant-keyboard` @ `a56c0b9`) merged into `main` via `merge/pr48-assistant-composer` with `Updates/CHANGELOG.md` conflict resolved.
- **Review Fixes Applied Before Merge:**
  - **iOS Blur Seam & Fade Sync** (`mobile/src/components/travel/AssistantPromptComposer.tsx`, `mobile/src/components/travel/assistant-composer-utils.ts`): Mounted `BlurView` outside `<Modal>` only on Android (`shouldMountBlurOutsideModal`), rendering it inside `<Modal>` on iOS and Web so the bottom tab bar blurs seamlessly and fades in sync; Android-only blur props (`blurTarget`, `blurMethod`, `blurReductionFactor`) are only passed on Android.
  - **Sending Feedback & iOS Keyboard Bottom Gap** (`AssistantPromptComposer.tsx`, `assistant-composer-utils.ts`): Passed `loading={sending}` and `"Đang chờ phản hồi..."` on `ActionButton`, and tracked iOS `keyboardWillShow` / `keyboardWillHide` to drop the redundant bottom safe-area inset while the iOS keyboard is open (`getComposerSafeAreaEdges`).
  - **Web/Desktop Keyboard Submit Shortcut** (`AssistantPromptComposer.tsx`, `assistant-composer-utils.ts`): Added `onKeyPress` submission for `Enter` (without `Shift`) and `Ctrl/Cmd+Enter` on Web while respecting active IME composition (`isComposing` / `keyCode === 229`), paired with a subtle Web-only footer hint.
  - **Unit Tests:** Added `mobile/tests/assistant-composer.test.mjs` covering blur placement, safe-area edge calculation, and Web keyboard/IME submit rules.
