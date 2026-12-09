# Engineering & Quality Guardrails

## 1. Market-Ready Product Standards

- Design features, copy, and workflows for real travelers — benchmarked against Agoda, Traveloka, Google Maps, and Wanderlog.
- Keep system logic, schemas, prompts, and UI **destination-agnostic** and **transport-agnostic**. Never hardcode a single city, route, vehicle type, or student-demo artifact (such as demo simulators, internal DB version numbers, or course codes) into user-facing flows.
- Generated itineraries must satisfy real-world travel sanity: valid opening hours, realistic travel times (OSRM/road-based), geographic zone clustering per day, logical meal/activity cadence, arrival/departure & check-in/check-out awareness, and no artificial dead gaps.
- Always let users preview schedule-wide AI adjustments before applying, and never overwrite completed/visited items unexpectedly.

## 2. Security & Data Integrity

- Never commit, log, or expose API keys, bearer tokens, passwords, or private user data in source files, docs, tests, or mobile `EXPO_PUBLIC_*` variables.
- Backend secrets (`GEMINI_API_KEY`, `GEMINI_MODEL`, etc.) stay exclusively in local `backend/.env` (gitignored) or host environment variables.
- Always use parameterized SQL (`?`), `PRAGMA foreign_keys = ON`, and atomic SQLite transactions (`BEGIN IMMEDIATE` for concurrent mutations).
- Return stable error codes and clear Vietnamese user-facing messages; never leak raw stack traces, SQL errors, or provider internals to clients.
- Schema changes must be additive and safe for existing SQLite databases (`CREATE TABLE IF NOT EXISTS` / guarded `ALTER TABLE`).

## 3. Verification & Honesty

- Before touching code, check `git status` and preserve uncommitted work.
- Add automated regression tests for core scheduling, editing, replanning, and API invariants using isolated test databases (never mutate `backend/app.sqlite3` in tests).
- Run relevant backend tests (`unittest`) and mobile checks (`tsc --noEmit`, `npm run lint`) before claiming completion, and report exact commands and limitations honestly.

## 4. Mandatory Features & Changes Log (`Updates/`)

- After every feature addition, UI/UX update, backend/API change, or bug fix, **always** update `Updates/CHANGELOG.md` (reverse-chronological, newest changes at the top) before finishing the task.
- **One updates file per day**: Whenever changes are made on a **new calendar day** (`YYYY-MM-DD`), always create a **new** dated summary file `Updates/YYYY-MM-DD-<short-slug>.md` (do not append new-day changes into a previous day's file) detailing what changed, affected files, API contracts, and verification results, and link it at the top of `Updates/CHANGELOG.md`. For multiple updates on the same day, update that day's file and `Updates/CHANGELOG.md`.

## 5. Mandatory Cross-Layer & UI Sync

- Whenever adding, modifying, or removing **any dataset/catalog count, enum/category, route, pagination limit, schema field, or API contract**, **always** audit and update every coupled layer before finishing — especially **Mobile UI**:
  - **Mobile UI & pickers (`mobile/src/**`)**: check all screens, modals, pickers, badges, and counters (`Explore`, `Home`, `Search`, `DestinationPickerModal`, `PreferredLocationPickerModal`, `TripWizardModal`, `PlanBuilderModal`, `Assistant`) so fetch `limit`s do not truncate new records and displayed counts come from the API's true `total` rather than a limit-capped `places.length`.
  - **Backend APIs & AI copy (`backend/*.py`)**: list endpoints must return the true matched `total` (before applying `limit` slicing), search endpoints must return the same count/metadata fields as list endpoints, and prompts/citations/responses must never hardcode record counts (always compute dynamically from the catalog/DB).
  - **Repo-wide reverse grep before completion**: search `backend/`, `mobile/src/`, `eval/`, and `backend/tests/` for stale counts, limits, routes, or category names before running verification checks and reporting done.
