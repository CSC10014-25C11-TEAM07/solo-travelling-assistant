# Update 2026-12-11 — Full-Bleed Sequential Video Login Screen (Riot Style), Master Schema & 5-Rule Biological State Machine, Database Metadata Refinement, Activity Variation, Smart Sequencing & Nightlife Scheduling

- **Date:** 2026-12-11
- **Branch:** `vndt4-personal-dev` (based on `main` @ `6cd52e0`)
- **Scope:** Full-Bleed Sequential Video Login & Register Redesign, Backend Video Streaming Route, Stay-Signed-In Persistence, Master Location Metadata Schema (5 Groups), 5-Rule Biological State Machine, 701-Record Catalog Refinement, Local `backend/.env` Setup, Activity Variation & Biological Pacing, Holistic Adjacent Sequencing, plus Context-Aware Nightlife Scheduling

---

## Part G (Newest) — Full-Bleed Sequential Video Login Screen (Riot Games Style)

### 1. Sequential Background Video Pipeline (`mobile/public/videos/`, `backend/main.py`, `mobile/src/utils/login-video-playlist.ts`, `mobile/src/components/auth/SequentialVideoBackdrop.tsx`)
- **Staged Video Reel:** Copied all 5 H.264 faststart MP4 clips (`134998-760679973_medium.mp4`, `183315-870892242_medium.mp4`, `328363_medium.mp4`, `33079-395456642_medium.mp4`, `59291-492700392_medium.mp4`) into `mobile/public/videos/` for instant same-origin serving on Expo Web (`/videos/<file>`).
- **Backend Media Streaming & Discovery (`backend/main.py`):** Added `GET /api/v1/media/login-videos` (ordered `.mp4` catalog) and `GET`/`HEAD /media/login-videos/{filename}` (`FileResponse` with HTTP `206 Partial Content` Range streaming, `video/mp4` MIME type, and path-traversal validation) so native iOS/Android clients stream directly and web clients have a seamless fallback.
- **Dual-Buffer Seamless Crossfade Player (`SequentialVideoBackdrop.tsx` & `login-video-playlist.ts`):**
  - Plays all 5 videos sequentially (`1 → 2 → 3 → 4 → 5 → 1`) edge-to-edge (`object-fit: cover`), muted, inline auto-play.
  - Preloads the next clip on a standby `<video>` layer and performs a smooth 750ms opacity crossfade at clip end (`onEnded` / final 0.7s overlap) with zero black frames, automatic URL fallback, error skipping, subtle top-left contrast veil, and discreet bottom-right clip progress indicators.
  - Includes a matching native `WebView` HTML5 dual-video crossfade player (`buildNativeVideoLoopHtml`) for iOS/Android.

### 2. Centered Riot-Style Auth Card & Functional "Stay Signed In" (`mobile/src/components/auth/AuthChrome.tsx`, `mobile/src/app/login.tsx`, `mobile/src/app/register.tsx`, `mobile/src/features/plan/api.ts`, `mobile/src/services/travel-api.ts`, `mobile/src/global.css`)
- **Full-Bleed Centered-Card Composition:** Placed the crisp white floating brand emblem & stacked uppercase `SOLO TRAVELLING` wordmark at top-left over the full-bleed playing video backdrop, anchoring a sharp pure-white centered sign-in card (`maxWidth: 420`, `borderRadius: 4`, ambient shadow) matching the reference screenshot while staying true to the 6-shade flat blue palette and `Be Vietnam Pro` sans-serif typography.
- **Iconic Controls & Zero Dead Actions:**
  - Flat filled rectangular floating-label inputs (`TÊN ĐĂNG NHẬP`, `MẬT KHẨU`) with `#F1F5FB` rest state and clean `2px` `#08519C` focus frames (double browser outline suppressed via `global.css`).
  - Real 1-click flat quick-access bar (`Tiếp tục với chế độ Khách`), functional **`Duy trì đăng nhập`** checkbox (`localStorage` vs `sessionStorage` on web; `SecureStore` vs in-memory session token on native via `login(..., staySignedIn)` & `quickGuestLogin(staySignedIn)`), centered **`68×68` rounded-square arrow submit button (`→`)** transitioning from hollow `#C6DBEF` to solid `#08519C` when inputs are ready, and centered uppercase footer micro-links (`KHÔNG THỂ ĐĂNG NHẬP?`, `TẠO TÀI KHOẢN`).
  - Updated `register.tsx` with the matching sequential video backdrop and centered Riot-style card for seamless Login ↔ Register transitions.

### 3. Verification (`mobile/tests/login-video-playlist.test.mjs`, `backend/tests/test_login_media.py`)
- Added 5 mobile unit tests (`login-video-playlist.test.mjs`) verifying staged `.mp4` presence, wrap-around sequential indexing, filename sanitization, web/native URL resolution, and dual-video native HTML markup, plus 2 backend streaming tests (`test_login_media.py`) verifying ordered listing, `206` Range responses, `HEAD`, `400`, and `404`.
- **Results:** `tsc --noEmit` (`0` errors), `eslint` (`0` errors / `0` warnings across all 7 touched mobile files), `NESTED_INTERACTIVE_COUNT=0`, **48/48** mobile unit tests passing, and **6/6** backend login-media & auth-flow tests passing.

---

## Part F — Automated Itinerary Scheduling System Specification (Master Schema + 5-Rule Biological State Machine)

### 1. Master Location Metadata Schema — All 5 Groups (`backend/location_metadata.py`, `backend/travel_schema.sql`, `backend/travel_store.py`)
- Expanded `derive_location_metadata()`, `validate_location_metadata()`, `location_metadata` SQLite table (with `CHECK` constraints, additive auto-migrations, and post-migration `idx_location_metadata_bio` index), and `travel_store._normalize_place()` to enforce all 5 metadata groups on every location:
  1. **Geospatial & Routing:** `lat`, `lng` (`Float`), `zone_id` (`city_center`, `tuyen_lam_lake`, `cau_dat`, `suoi_vang`, `ta_nung`, `langbiang_north`, `prenn_south`, `suburb_hills`, `en_route_ql20`, `hcmc_origin`), and `elevation_warning` (`Boolean` — steep/windy hills, mountain passes, or remote valleys).
  2. **Temporal Constraints:** `open_time`, `close_time` (`String`), `min_duration_mins`, `max_duration_mins` (`Int`), and `best_time_tags` (`List[String]` ∈ `early_morning`, `morning`, `afternoon`, `sunset`, `night`).
  3. **Biological & Vibe:** `venue_purpose` (`attraction`, `food`, `cafe`, `rest`, `nightlife`, `night_market`), `energy_cost` (`Int`, e.g., `-50` trekking/steep summits, `-30` night market/moderate walk, `+15` cafe, `+30` dining/wellness), `vibe_tag` (`acoustic_chill`, `loud_club`, `crowded`, `peaceful`, `nature`), `is_post_lunch_friendly` (`Boolean`), and `alcohol_served` (`Boolean`).
  4. **Weather Context:** `indoor_outdoor` (`indoor`, `outdoor`, `mixed`) and `rain_friendly` (`Boolean`).
  5. **Persona & Budget (Solo Traveler):** `solo_rating` (`Int 1..5`), `is_night_safe` (`Boolean`), and `estimated_cost_vnd` (`Int`).

### 2. Full 701-Record Catalog Refinement (`backend/scripts/refine_catalog_metadata.py`, `backend/data/dalat_rich_catalog.json`)
- Updated and re-ran `refine_catalog_metadata.py` across all **701** curated places (`0` validation errors, `701/701` synced to SQLite `location_metadata`):
  - **Zones:** `city_center` (370), `en_route_ql20` (237), `suburb_hills` (43), `cau_dat` (14), `tuyen_lam_lake` (12), `ta_nung` (8), `langbiang_north` (7), `prenn_south` (6), `suoi_vang` (3), `hcmc_origin` (1).
  - **Biological & Vibe:** `venue_purpose` (`food`: 245, `rest`: 235, `cafe`: 139, `attraction`: 67, `nightlife`: 14, `night_market`: 1); `vibe_tag` (`nature`: 326, `peaceful`: 259, `acoustic_chill`: 92, `crowded`: 14, `loud_club`: 10); `elevation_warning`: 100 true / 601 false; `is_post_lunch_friendly`: 477 true / 224 false; `alcohol_served`: 16 true / 685 false; `solo_rating` (`5`: 285, `4`: 359, `3`: 4, `2`: 51, `1`: 2); `is_night_safe`: 510 true / 191 false.

### 3. 5-Rule Biological State Machine (`backend/scheduling_state_machine.py`, `backend/planner_engine.py`, `backend/ai_planner.py`)
- Created **`backend/scheduling_state_machine.py`** (`enforce_day_state_machine`, `evaluate_day_carryover`, `apply_carryover_to_day_frame`, `audit_scheduled_day`) and integrated it directly across both Stage-1 AI materialization (`_materialize_ai_trip_days`) and Stage-2 deterministic generation (`generate_realistic_trip`), as well as `evaluate_adjacent_sequence()`, `_pick_day_places()`, `_build_slot_schedule()`, `group_affinity_score()`, and `curate_itinerary_with_ai()` / `ITINERARY_DEVELOPER_PROMPT`:
  - **Rule 1 — Stamina Bar (`current_stamina` starts at `100`):** Tracks cumulative `energy_cost` across each day; whenever `current_stamina < 30`, strictly enforces a recovery stop (`energy_cost > 0`, e.g., cafe/rest/food in the same zone), and hard-forbids 2 consecutive heavy negative `energy_cost` (`<= -30`) activities by automatically inserting a positive-energy recovery stop between them.
  - **Rule 2 — Hunger Guard (`> 4.5 hours` / `270 min`):** Tracks elapsed time since the last meal or day start; if `> 270 min` elapse without eating, interrupts the sequence and auto-inserts a nearby same-`zone_id` `venue_purpose == "food"` stop before the next non-food activity.
  - **Rule 3 — Post-Lunch Dip (`13:00–15:00`):** Prioritizes `is_post_lunch_friendly == True` stops (chill cafes, shaded indoor museums/workshops, quiet rests) during `13:00–15:00` and automatically swaps unpinned non-post-lunch-friendly outdoor/draining activities out of the dip window.
  - **Rule 4 — Sleep Debt Guard (Cross-Day `Day N → Day N+1`):** If Day N's final non-return activity is `nightlife`, has `alcohol_served == True`, or ends after `22:30`, automatically carries `sleep_debt = True` to Day N+1: blocks all `early_morning` spots on Day N+1 (nudging un-day-locked early-morning pins to a later day when available) and pushes Day N+1 start post-`09:30` (`09:35`).
  - **Rule 5 — Social Battery Balance (Cross-Day `Night N → Morning N+1`):** If Day N night includes a `vibe_tag == "crowded"` venue (e.g., bustling night market), carries `prefer_peaceful_nature_morning = True` to Day N+1 morning, boosting `vibe_tag in ("peaceful", "nature")` locations in both candidate selection and sequence scoring.
  - **Elevation Routing & Solo Rating:** Added `+18%` transit-time allowance for `elevation_warning == True` hops on motorbike/bicycle/walking profiles and continuous `solo_rating` (`1..5`) weighting in `group_affinity_score()`.

### 4. Verification (`backend/tests/test_state_machine_spec.py`)
- Added 6 comprehensive unit & integration tests (`test_01`–`test_06`) verifying all 5 Master Schema groups across all 701 catalog records and SQLite rows, plus end-to-end enforcement of Rules 1–5.
- **Test Results:** **82/82** backend tests passing (`test_state_machine_spec.py` 6/6, `test_database_metadata.py` 7/7, `test_smart_scheduling.py` 21/21, `test_feedback_report.py` 4/4, `test_travel_v3.py` 7/7, `test_ai_planner_v4.py` 9/9, `test_places.py` 22/22, `test_upgrade_v2.py` 6/6) + **5/5** `eval_planner_quality.py --offline` scenarios passing (`0` overlaps, `0` opening-hour violations, `0` duplicates, `100.0%` pinned recall).

---

## Part E — Local `backend/.env` Template & Placeholder API Key Sanitization

- **Local `backend/.env` Template (gitignored):** Created a clean, ready-to-fill `backend/.env` template with blank `OPENAI_API_KEY=` and `GEMINI_API_KEY=` (verified ignored by `.gitignore`) and updated `start-app.bat` to report `[OK] Found backend\.env - AI API config will be loaded (OpenAI / Gemini).`.
- **Placeholder API Key Guard (`backend/llm_client.py`, `backend/ai_service.py`):** Added `sanitize_api_key()` to treat template placeholders (`your_openai_api_key_here`, `your_gemini_api_key_here`, `paste_your_*`, `<...>`, `sk-...`, `AIza...`, `replace_me`, `none`) as unconfigured so copying `.env.example` never triggers broken external API requests and cleanly falls back to Smart Heuristic mode.
- **Verification:** `git check-ignore -v backend/.env` confirmed ignored; `start-app.bat --check` passed preflight; **9/9** tests in `backend/tests/test_ai_planner_v4.py` pass (including `test_placeholder_api_keys_are_ignored_as_unconfigured`).

---

## Part D — Strongly-Typed Database Metadata Flags, Continuous Weight Scores & 701-Record Catalog Refinement

### 1. Concrete Typed Database Schema & Migrations (`backend/travel_schema.sql`, `backend/upgrade_schema.sql`, `backend/location_metadata.py`, `backend/travel_store.py`, `backend/upgrade_store.py`)
- Added the indexed, `CHECK`-constrained **`location_metadata`** SQLite table in `travel_schema.sql` and matching additive columns on `custom_places` (`upgrade_schema.sql` / `upgrade_store.py`), fully addressing both the metadata specification and the schema critique (concrete data types, operational constants, and continuous `0.0–1.0` weight scores):
  - **Geospatial & Routing:** `zone_id` (`TEXT` enum: `city_center`, `tuyen_lam_lake`, `cau_dat`, `ta_nung`, `langbiang_north`, `prenn_south`, `suburb_hills`, `en_route_ql20`, `hcmc_origin`), `route_tag` (`TEXT`), `lat` / `lng` (`REAL`), `elevation_level` (`INTEGER 1..5`) + `elevation_tier` (`Enum`: `flat`, `gentle`, `moderate_hill`, `steep_hill`, `mountain_pass`).
  - **Temporal, Operational & Activity:** `time_of_day_tags` (`Array<Enum>`: `early_morning`, `morning`, `midday`, `afternoon`, `late_afternoon`, `evening`, `late_night`), `sunset_sunrise_dependent` (`Boolean`) + `celestial_window` (`sunrise` | `sunset` | `both` | `null`), `energy_level` (`Enum`: `low`, `medium`, `high`), `typical_duration_min` (`INTEGER >= 10`), `typical_duration_max` (`INTEGER >= min`), and `operating_hours` (`Object {open, close}`).
  - **Weather & Context:** `venue_type` (`Enum`: `indoor`, `outdoor`, `mixed`), `rain_friendly` (`Boolean`), and continuous `rain_tolerance_score` (`Float 0.0..1.0`).
  - **Solo Traveler Specific:** `solo_vibe` (`Enum`: `introvert_friendly`, `social`, `neutral`, `romantic`, `group_oriented`), continuous `solo_suitability_score` (`Float 0.0..1.0`), `safety_level_night` (`INTEGER 1..5`), and continuous `safety_score_night` (`Float 0.0..1.0`).
- Added `backend/location_metadata.py` (`derive_location_metadata`, `validate_location_metadata`, `LOCATION_METADATA_SCHEMA_SPEC`) and automatic SQLite syncing (`sync_location_metadata_table`, `get_location_metadata`, `query_location_metadata`) inside `travel_store.py` + `_normalize_place()`.

### 2. Data Refinement Pipeline Across All 701 Curated Places (`backend/scripts/refine_catalog_metadata.py`, `backend/data/dalat_rich_catalog.json`)
- Built and executed `backend/scripts/refine_catalog_metadata.py`, refining and validating **701/701** records (`0` validation errors) and syncing **701/701** rows into SQLite `location_metadata`:
  - Fixed ~47 misclassified indoor workshops (`SOUL ceramic`, `Len Chocolate`, `Lớp Vẽ Art House`), palaces (`Cung Nam Phương`, `Dinh Tỉnh Trưởng`), tea/gaming cafes, and brick-and-mortar restaurants/pho/vegetarian eateries previously marked `OUTDOOR` (while keeping exposed waterfalls like `Thác Voi` cleanly `outdoor`, `rain_friendly = false`).
  - Cleaned fake `00:00–23:59` opening hours on daytime flower/strawberry farms and photo spots into realistic daylight operating hours while keeping genuine 24h venues intact.
  - Refined corridor zones (`city_center`: 370, `suburb_hills`: 43, `cau_dat`: 14, `tuyen_lam_lake`: 12, `langbiang_north`: 10, `ta_nung`: 8, `prenn_south`: 6, `en_route_ql20`: 237, `hcmc_origin`: 1), 12 Da Lat celestial-dependent sunrise/sunset spots, 541 `rain_friendly` venues, 285 `introvert_friendly` vs. 4 `romantic` venues, and 54 `safety_level_night = 1` dark mountain-pass/remote-trail records.

### 3. AI Scheduling Algorithm Integration (`backend/ai_planner.py`, `backend/planner_engine.py`)
- **Geospatial `zone_id` Clustering & Elevation Filtering:** `_place_zone_key()` reads `zone_id` directly; `evaluate_adjacent_sequence()` rewards same-`zone_id` adjacency (`-9.0` corridor / `-3.5` center) and penalizes corridor zone fragmentation (`+18.0`); walking/cycling & `LIGHT`-fitness profiles filter/penalize steep `elevation_level >= 4` spots.
- **Strict Celestial Pinning:** `sunset_sunrise_dependent == True` strictly pins sunrise/cloud-hunting spots into **`05:00–06:00`** and sunset spots into **`16:45–18:00`** (`_build_slot_schedule`, `evaluate_adjacent_sequence`).
- **Continuous Weather Weighting & Auto Afternoon Rain Swap:** `evaluate_adjacent_sequence()` uses continuous `rain_tolerance_score` (`0.0..1.0`); `_pick_day_places()`, `_pivot_rainy_afternoon_outdoor_stops_in_staged_days()`, and `propose_smart_replan(scenario="WEATHER_RAIN")` automatically swap unpinned `outdoor` afternoon stops with `rain_friendly = True` venues (`rain_tolerance_score >= 0.70`, e.g., art museums, pottery workshops, indoor cafes) when afternoon rain `>= 55%`.
- **Solo Vibe Weighting & Post-Sunset Night Safety:** `group_affinity_score()` penalizes `solo_vibe == "romantic"` (`-1.45` + continuous `solo_suitability_score`) and boosts `introvert_friendly` (`+0.55`) for `SOLO` travelers; `_pick_day_places()` and `evaluate_adjacent_sequence()` keep `safety_level_night <= 2` dark mountain passes strictly in pre-sunset daylight (`< 17:45`/`18:00`) for `SOLO` profiles.
- **LLM Curator Shortlist:** Exposed all typed flags & scores (`zone_id`, `route_tag`, `elevation_level`, `rain_friendly`, `rain_score`, `sunset_sunrise_dependent`, `celestial`, `tod`, `energy_level`, `solo_vibe`, `solo_score`, `night_safe`) to `curate_itinerary_with_ai()` and updated `ITINERARY_DEVELOPER_PROMPT`.

### 4. Verification (`backend/tests/test_database_metadata.py`)
- Added 7 targeted test suites (`test_01`–`test_07`) verifying SQLite schema & `CHECK` constraints, 701-record catalog validation, `zone_id` contiguous block clustering, walking/cycling `elevation_level` filtering, strict sunrise/sunset pinning, afternoon rain auto-swapping, `romantic` solo penalty, and pre-sunset solo safety on dark mountain passes.
- **Test Results:** **67/67** backend tests passing (`test_database_metadata.py` 7/7, `test_smart_scheduling.py` 21/21, `test_feedback_report.py` 4/4, `test_travel_v3.py` 7/7, `test_places.py` 22/22, `test_upgrade_v2.py` 6/6) + **5/5** `eval_planner_quality.py --offline` scenarios passing (`0` overlaps, `0` opening-hour violations, `0` duplicates, `100.0%` pinned recall).

---

## Part C — Activity Variation & Human Biological Rhythms (Pacing)

### 1. Activity Archetype & Biological Energy Classification (`backend/ai_planner.py`)
- **Expanded `classify_exertion_level()`:** Added walking tours, steep peaks, sprawling theme/adventure parks, caves, and cable-car summits to `HIGH` exertion while classifying spas, massage/onsen, tea houses, cafes, scenic viewpoints, dining, and indoor galleries/museums as `LOW`.
- **Fine-Grained Experience Archetypes (`classify_activity_archetype`):** Classifies every venue into `NIGHTLIFE_BAR`, `DINING`, `SNACK_DESSERT`, `WELLNESS_RELAX`, `CAFE_RELAX`, `MARKET_NIGHT`, `CULTURE_HERITAGE`, `NATURE_ACTIVE`, `NATURE_SCENIC`, or `URBAN_LEISURE` so the scheduler prevents clustering identical experiences back-to-back.
- **Restorative Recovery Detection (`is_relaxing_recovery_stop`):** Identifies cafes, wellness/spas, dining, and low-energy calm stops that restore energy after intense physical activities and anchor early-afternoon dips.
- **LLM Shortlist & Prompt Upgrade:** Exposed `"archetype"` and `"is_relaxing"` on every shortlist entry in `curate_itinerary_with_ai()` and upgraded `ITINERARY_DEVELOPER_PROMPT` with explicit anti-monotony, biological energy alternation, early-afternoon post-lunch dip (`13:00–15:15`), and standard biological meal-window rules.

### 2. Activity-Diverse Daily Selection & Restorative Blueprints (`backend/planner_engine.py`)
- **Daily Stop Picker (`_pick_day_places`):**
  - Added hard cafe anti-monotony caps (`<= 1` unpinned non-bar cafe per day; `<= 2` only on `PACKED` full days for coffee enthusiasts), archetype novelty scoring (`+0.65` for a fresh archetype, `-1.35` on first repeat, `-3.20` on 2+ repeats, `-0.85` back-to-back repeat penalty), and `HIGH`-exertion load guards (`-1.85` / `-3.60`).
  - Introduced a dedicated restorative **`AFTERNOON_DIP`** slot (`13:00–15:15`) that favors `LOW`-exertion cafes, wellness/spas, or calm cultural stops (`+1.05`) while rejecting strenuous `HIGH`-exertion hikes (`-2.60`).
  - Fixed monotonous blueprint sequences (eliminating back-to-back `CAFE → CAFE` on `ARRIVAL`/`RELAXED` days and duplicated `midday_slot` on `BALANCED` nightlife days) in favor of the natural biological cadence: **Morning Peak → Biological Lunch → Restorative Afternoon Dip → Late-Afternoon Second Wind → Biological Dinner → Optional Evening**.
- **Stage-1 AI Anti-Monotony Guardrail (`_enforce_activity_variation_in_staged_days`):** Automatically trims redundant unpinned cafes (`> 1/day`) or 3+ identical sightseeing archetypes returned by an LLM and replaces them with contrasting compatible venues while preserving 100% of user-pinned stops.

### 3. Biological Rhythms, Anti-Monotony Scoring & Standard Meal Windows (`backend/planner_engine.py`)
- **Upgraded `evaluate_adjacent_sequence()`:** Decomposed scoring across `time`, `distance`, `weather`, `profile`, `variation`, and `biorhythm`:
  - **Anti-Monotony (`variation`):** Heavy back-to-back penalties for `CAFE_RELAX → CAFE_RELAX` (`+145` / `+220` for 3×), `DINING → DINING` (`+150`), `NATURE_ACTIVE → NATURE_ACTIVE` (`+64`), `WELLNESS_RELAX → WELLNESS_RELAX` (`+52`), `CULTURE_HERITAGE → CULTURE_HERITAGE` (`+36` / `+72`), `NATURE_SCENIC → NATURE_SCENIC` (`+28` / `+60`), and 3+ consecutive sightseeing stops without a breather (`+20`–`+46`), plus a `-6` experiential variety transition bonus.
  - **Human Biological Rhythms (`biorhythm`):** Universal `HIGH → HIGH` penalty (`+48`–`+82`), `HIGH → LOW`/relaxing recovery reward (`-18`–`-26`), cumulative 3-stop active exertion streak penalty (`+16`–`+40`), morning vitality peak (`08:00–11:30`, `-14`), **early-afternoon post-lunch dip (`13:00–15:15`)** penalizing strenuous hikes (`+58`, damped to `+29` only when morning rain forces afternoon outdoor visits) while rewarding relaxing cafes/spas/calm stops (`-24` to `-32`), and late-afternoon second wind (`15:00–17:45`, `-8`).
  - **Standard Biological Meal Times (`_build_slot_schedule`, `evaluate_adjacent_sequence`, `reflow_day_items`):** Enforced standard **Breakfast (`07:00–09:30`)**, **Lunch (`11:30–13:30` on normal days; `11:15` on tight early departures — replacing the old `10:45` floor)**, **Dinner (`18:00–20:15`)**, minimum `>= 165 min` (`2h45m`) spacing between savory main meals, post-lunch digestion buffer before strenuous afternoon hikes, and biological lunch/dinner/late-night floor preservation during `reflow_day_items()` / `optimize_day_route()`.

### 4. Verification (`backend/tests/test_smart_scheduling.py`)
- Added 4 targeted regression tests (`test_18`–`test_21`) verifying:
  - Zero back-to-back cafes and daily activity variety across both sequencing and full 3-day generated trips.
  - Universal `HIGH ↔ LOW` energy alternation and restorative cafe/spa placement during the natural early-afternoon dip (`12:30–14:45`) on mild 22°C days.
  - Standard biological meal windows & `>= 165 min` inter-meal spacing across both generated and route-optimized multi-day trips.
  - Automatic Stage-1 LLM correction when mocked AI schedules 3 monotonous cafes in a row.
- **Test Results:** **32/32** backend tests passing (`test_smart_scheduling.py` 21/21, `test_feedback_report.py` 4/4, `test_travel_v3.py` 7/7) + **5/5** `eval_planner_quality.py --offline` scenarios passing (`0` overlaps, `0` opening-hour violations, `0` duplicates, `100.0%` pinned recall).

---

## Part B — Smart Sequencing of Adjacent Locations (4-Factor Holistic Optimization)

### 1. Diurnal Weather Forecasting (`backend/external_services.py`)
- Upgraded `fetch_destination_weather()` to request Open-Meteo `hourly=temperature_2m,precipitation_probability` in the same forecast request (zero extra HTTP latency) and aggregate per-date diurnal periods onto every `daily` entry:
  - `morning_rain_prob_pct` (`06:00–11:59`), `midday_rain_prob_pct` (`12:00–14:59`), `afternoon_rain_prob_pct` (`15:00–18:59`), `evening_rain_prob_pct` (`19:00–22:59`), and `midday_temp_c` (`11:00–14:59`).
- Updated `_fallback_destination_weather()` with matching diurnal period fields so offline/fallback plans retain the exact same schema.

### 2. 4-Factor Holistic Adjacent-Stop Evaluator & Global Sequence Optimizer (`backend/planner_engine.py`)
- **`_extract_day_weather_windows()`:** Normalizes explicit hourly diurnal weather periods with backward-compatible defaults when callers supply daily summaries only.
- **`evaluate_adjacent_sequence()`:** Evaluates any candidate sequence of back-to-back stops on a day by decomposing total cost across all 4 factors simultaneously:
  1. **Time:** Real clock simulation with pairwise transit + rest buffers, venue opening/closing feasibility, characteristic-aware visit durations, natural meal cadence (`BREAKFAST`, `LUNCH` `11:00–13:15`, `DINNER` `18:00–20:00`), golden-hour sunset (`15:15–17:45`), evening night markets (`>= 18:00`), late-night cocktail bars (`>= 22:00`), and strong penalties against back-to-back savory meals (`FOOD → FOOD`) or duplicate cafes (`CAFE → CAFE`).
  2. **Distance & Anti-Zig-Zag:** Real pairwise OSRM/estimated transit minutes weighted by traveler sensitivity (`1.45×` for `LIGHT` fitness / `FAMILY` / children, `1.15×` for `RELAXED` pace), long single-hop penalty (`> 28 min`), explicit 3-point geometric backtracking (`A → B → C`) anti-zig-zag penalty when detour ratio `>= 2.1` and extra distance `>= 3.2 km`, plus return leg toward stay.
  3. **Weather:** Evaluates diurnal rain probability at each stop's simulated start/mid/end time (heavily penalizing `HIGH`-exertion `OUTDOOR` hikes during `>= 55%` rain and rewarding `INDOOR` shelter during rainy windows) plus proportional midday peak-heat protection (`11:30–14:30` at `midday_temp_c >= 29°C`, rewarding `INDOOR` museums/experiences that cover midday peak heat while steering sun-exposed outdoor hikes into cool hours).
  4. **User Profile:** Penalizes back-to-back `HIGH → HIGH` exertion transitions (`+55` for `LIGHT`/children/`FAMILY`, `+35` for `MODERATE`/`RELAXED`, `+16` for `ACTIVE`), rewards recovery transitions (`HIGH → LOW` cafe/meal/indoor breather), applies morning energy curve for dry outdoor hikes, prevents 3+ consecutive sightseeing fatigue, enforces gentle family curfew past `20:45`, and favors travel-style opening highlights.
- **`_optimize_sequence_holistically()` & `_order_day_places_contextually()`:**
  - Replaced rigid isolated bucket sorting with global cross-phase optimization between `prefix` (`SUNRISE`/`BREAKFAST`) and `suffix` (`EVENING`/`LATE_NIGHT`): exact global permutation search for `<= 6` core stops (`<= 720` candidates) and role-seeded pairwise-swap + single-stop relocation refinement for `>= 7` core stops.
  - Added diurnal rain/heat initial role hints, wired `transport_mode` across all 5 scheduling call sites, populated diurnal weather bands on `day_frame` and `day_specs`, and re-synchronized flexible `MORNING_SIGHT`/`MIDDAY_INDOOR`/`AFTERNOON_SIGHT` roles relative to `LUNCH` after optimization so `_build_slot_schedule()` honors the holistic order cleanly.
- **Holistic Route Optimization (`optimize_day_route`, `reflow_day_items`, `backend/travel_api.py`):**
  - Upgraded `optimize_day_route()` and `POST /api/v3/trips/{trip_id}/days/{day_number}/optimize-route` to load the day's weather & traveler profile context and run `_optimize_sequence_holistically()` instead of blind distance-only 2-opt — preserving meal order, diurnal rain avoidance, and late-night cocktail bar timing (`>= 22:00`), and computing `earliest_planned_start` safely even for unsorted input item lists.
- **LLM Curator Prompt (`backend/ai_planner.py`):** Upgraded Rule #5 in `ITINERARY_DEVELOPER_PROMPT` with explicit 4-pillar **Smart Sequencing of Adjacent Locations** guidance.

#### 3. Verification (`backend/tests/test_smart_scheduling.py`)
- Added 4 targeted regression tests (`test_14`–`test_17`) verifying:
  - Diurnal rain flipping the exact same outdoor hike & indoor museum between `Indoor → Outdoor` on a rainy morning vs `Outdoor → Indoor` on a rainy afternoon.
  - Anti-zig-zag monotonic ordering across adjacent stops eliminating >4 km backtracking.
  - Exertion interleaving preventing back-to-back `HIGH`-exertion stops for `LIGHT`/`FAMILY` profiles.
  - Holistic `optimize_day_route()` preserving clear-morning hike before rainy-afternoon museum, `Lunch < Dinner`, and late-evening (`>= 22:00`) cocktail bar placement strictly last.
- **Test Results:** **28/28** backend tests passing (`test_smart_scheduling.py` 17/17, `test_feedback_report.py` 4/4, `test_travel_v3.py` 7/7) + **5/5** `eval_planner_quality.py --offline` scenarios passing (`0` overlaps, `0` opening-hour violations, `0` duplicates, `100.0%` pinned recall).

---

## Part A — Context-Aware Nightlife Time Scheduling (Late-Evening Cocktail Bars & Max 1 Bar Per Night)

### 1. Nightlife Bar Detection & Relaxing Session Duration (`backend/ai_planner.py`)

- **Dedicated Bar Classifier (`is_nightlife_bar`):** Added word-boundary classification matching cocktail bars, speakeasies, pubs, lounges, rooftop/roof/sky/wine bars, nightclubs, beer clubs, mixology, and taprooms (while explicitly excluding daytime coffee/espresso/tea/snack bars and keeping daytime acoustic cafes & early-evening night markets in their proper windows).
- **Fixed False Daytime/Sunset Misclassification:** Prevented cocktail bars with `"sunset"` in their name (e.g., *420 Sunset cocktail bar DaLat*) or early catalog opening hours (e.g., *100 Roof Bar* opening `08:30`) from matching `is_sunset_spot()` or daytime `CAFE` slots; routed all `is_nightlife_bar` venues to the new `LATE_NIGHT` slot role via `recommended_visit_slot()`.
- **Long Relaxing Session Duration (`NIGHTLIFE_BAR`):** Added the `NIGHTLIFE_BAR` archetype to `classify_duration_profile()` **before** generic `CAFE` handling (`min: 90 min`, `default: 115 min`, `max: 120 min`) so cocktail bars receive a realistic ~2-hour late-evening relaxing session instead of a flat 55–60 minute coffee break.
- **Midnight-Safe Opening Hours:** Updated `_open_close_hm()` and `open_close_minutes()` so overnight closing hours (`00:00`, `01:00`, `02:00`, `23:59`) clamp cleanly to `23:59`, supporting `22:00–23:55` (`115 min`) sessions without overlapping the hidden flexible `"Về nơi lưu trú"` footer node (`23:55–23:59`).
- **AI Curator Schema & Prompt:** Added `"LATE_NIGHT"` to `ITINERARY_JSON_SCHEMA`, exposed `is_nightlife_bar` on every shortlist item in `curate_itinerary_with_ai()`, and updated `ITINERARY_DEVELOPER_PROMPT` with strict late-evening (`22:00–00:00`) and max-1-bar-per-night instructions.

---

### 2. Late-Evening Scheduling & Max-1-Bar-Per-Night Enforcement (`backend/planner_engine.py`)

- **Strict Late-Evening Window (`_build_slot_schedule` & `_SLOT_ROLE_RANK`):**
  - Added `"LATE_NIGHT": 10` strictly after `DINNER` (`8`) and `EVENING` (`9`).
  - Enforced `natural_floor = max(open_m, 22:00)` for cocktail bars closing at/after `23:30` (extending `effective_item_day_end` to `23:55` on evening-eligible days), excluded `LATE_NIGHT` from the 50-minute dead-gap pull-back compactor, and prevented pinned-stop floor relaxation from ever pulling a cocktail bar back into daytime hours.
- **Hard Maximum 1 Bar Per Night Across All 5 Scheduling Layers:**
  1. **`_pick_day_places()`:** Strictly filters out `is_nightlife_bar` from all daytime/sunset/dinner/early-evening pools and only allows at most 1 bar on a `LATE_NIGHT` slot when traveler profile allows (`allow_late_night`, `not no_alcohol`, `travel_group != "FAMILY"`, `day_kind != "DEPARTURE"`).
  2. **`_assign_pinned_places_to_days()` & `_pins_share_exclusive_slot()`:** Prevents co-located downtown bars from ever clustering onto the same night, assigns multiple pinned bars across separate eligible nights (`bar_conflict` ranked first), excludes early departure days via `_day_allows_nightlife_bar()`, and notes transparently when user-selected bars exceed available nights.
  3. **`_enforce_max_one_bar_per_night_in_staged_days()` in `_materialize_ai_trip_days()`:** Deterministically corrects any Stage-1 LLM plan that schedules a bar during daytime, on a departure day, or schedules 2+ bars on the same night (relocating excess pinned bars to bar-free eligible nights and dropping excess bars beyond available nights).
  4. **`_order_day_places_contextually()` & `_build_slot_schedule()`:** Hard runtime cap of `<= 1` `LATE_NIGHT` bar per day.
  5. **`_ensure_all_pinned_places_scheduled()` & `propose_smart_replan()`:** Rescue passes never force a second bar onto a night that already has one, and daytime `SWAP_PLACE` suggestions never substitute a late-night cocktail bar into slots starting before `20:30`.

---

### 3. Verification (`backend/tests/test_smart_scheduling.py`)

- Added 3 regression tests (`test_11`–`test_13`) covering:
  - Strict `>= 22:00` late-evening placement and `>= 90 min` duration for early-opening (`100 Roof Bar`), sunset-named (`420 Sunset cocktail bar`), and past-midnight (`01:00`) cocktail bars.
  - Hard max-1-bar-per-night cap when 3 downtown cocktail bars are selected for a 2-day / 1-night trip (1 bar on Night 1, 0 on Departure Day 2, explanatory note included).
  - Automatic Stage-1 LLM correction when a mocked AI schedules 2 bars on Day 1 during morning/afternoon and a 3rd bar on Departure Day 3.
- **Test Results:** **24/24** backend tests passing (`test_smart_scheduling.py` 13/13, `test_feedback_report.py` 4/4, `test_travel_v3.py` 7/7) + **5/5** `eval_planner_quality.py --offline` scenarios passing (`0` overlaps, `0` opening-hour violations, `0` duplicates, `100.0%` pinned recall).
