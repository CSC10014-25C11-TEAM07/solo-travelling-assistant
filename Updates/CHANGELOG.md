# Solo Travelling — Features & Changes Log

Reverse-chronological log of product features, UI/UX improvements, backend APIs, and technical fixes, starting with the newest updates.

---

## [2026-12-12] — Mở rộng 115 địa điểm ngoại ô Đà Lạt (815 tổng) & Đồng bộ 5-Rule State Machine

> Chi tiết đầy đủ: [2026-12-12-dalat-outer-zones-and-scheduling-tags.md](./2026-12-12-dalat-outer-zones-and-scheduling-tags.md)

### Added
- **115 địa điểm ngoại ô Đà Lạt đã xác minh kèm ảnh JPEG 560px** (`backend/data/dalat_rich_catalog.json`, `backend/static/places/`): nâng tổng catalog từ `701 → 815` (`577` trong Đà Lạt), lấp kín các vùng ngoại ô thiếu dữ liệu (`cau_dat`, `tuyen_lam_lake`, `suoi_vang`, `langbiang_north`, `ta_nung`) với đầy đủ tổ hợp tham quan lớn (*Langbiang, Langbiang Land, Zoodoo, Dalat Wonderland, Rừng Thông Núi Voi, Chika Farm, Samten Hills, The Florest, God Valley, Fairytale Land, Madam De Dalat, Sivananda Yoga, Clover/Charm/Hana Spa...*), quán ăn địa phương và điểm tránh mưa.
- **Bộ test kiểm định sẵn sàng 5 quy tắc State Machine & chống trùng nâng cao** (`backend/tests/test_dalat_catalog_readiness.py`, `backend/tests/test_catalog_import.py`): kiểm định tự động ảnh, schema `location_metadata`, guardrail và ma trận sẵn sàng trên toàn bộ 7 vùng lõi Đà Lạt (**251/251 backend tests PASS**).

### Changed & Fixed
- **Làm sạch catalog & nâng cấp dedup** (`backend/catalog_import_utils.py`, `backend/data/dalat_rich_catalog.json`, `backend/travel_store.py`): xóa bản ghi trùng `DL-CF-069`, đổi mã `UT-MED-07 → UT-IMP-20`, sửa 7 giờ `00:00-23:59` bất hợp lý, trích xuất `review_count` thực tế cho 578 địa điểm gốc (`null` cho điểm mới, không bịa đặt) và bổ sung chống trùng Google `query_place_id` / SĐT Việt Nam / Token Jaccard.
- **Tích hợp `location_metadata.py`, `scheduling_state_machine.py` & `enrich_catalog_with_ai.py`**: bổ sung nhận diện vùng ngoại ô, wellness/spa `rest`, `4:20 Grill` `nightlife`, thời lượng `bao tang tra` (`45–75` phút), và truyền `block_early_morning` vào `_pick_recovery_candidate()` cho Rule 4 Sleep Debt Guard; chạy `refine_catalog_metadata.py` đồng bộ **815/815** bản ghi (`0` lỗi).
- **Đồng bộ giới hạn phân trang & vùng Đà Lạt** (`backend/data/destinations.json`, `backend/places_api.py`, `backend/travel_api.py`, `backend/eval_planner_quality.py`, `mobile/src/services/travel-api.ts`, `mobile/src/app/(tabs)/explore.tsx`, `mobile/src/components/travel/PreferredLocationPickerModal.tsx`, `mobile/src/components/v2/PlanBuilderModal.tsx`): thêm `DALAT_NORTH`, mở rộng `bbox` và tăng trần `limit` hiển thị trọn vẹn 815 địa điểm (`tsc --noEmit` 0 lỗi).

---

## [Unreleased · 2026-12-11] — Automated Itinerary Scheduling System (Master Schema & 5-Rule Biological State Machine), Database Metadata Refinement, Activity Variation, Smart Sequencing & Nightlife Scheduling (`vndt4-personal-dev`)

> Detailed breakdown: [2026-12-11-nightlife-time-scheduling.md](./2026-12-11-nightlife-time-scheduling.md)

### Fixed & Upgraded
- **Automated Itinerary Scheduling System — 5-Group Master Schema & 5-Rule Biological State Machine** (`backend/location_metadata.py`, `backend/travel_schema.sql`, `backend/travel_store.py`, `backend/scripts/refine_catalog_metadata.py`, `backend/data/dalat_rich_catalog.json`, `backend/scheduling_state_machine.py`, `backend/ai_planner.py`, `backend/planner_engine.py`, `backend/tests/test_state_machine_spec.py`):
  - **5-Group Master Schema & 701-Record Catalog Refinement:** Extended `location_metadata` (SQLite `CHECK`-constrained schema + additive auto-migrations + post-migration `idx_location_metadata_bio`), `location_metadata.py`, `_normalize_place()`, and all **701** records in `dalat_rich_catalog.json` (`0` errors, `701/701` synced) with `zone_id` (adding `suoi_vang`), `elevation_warning`, `open_time`/`close_time`, `min_duration_mins`/`max_duration_mins`, `best_time_tags`, `venue_purpose` (`attraction`/`food`/`cafe`/`rest`/`nightlife`/`night_market`), signed `energy_cost` (`-50`..`+30`), `vibe_tag` (`acoustic_chill`/`loud_club`/`crowded`/`peaceful`/`nature`), `is_post_lunch_friendly`, `alcohol_served`, `indoor_outdoor`, `rain_friendly`, `solo_rating` (`1..5`), `is_night_safe`, and `estimated_cost_vnd`.
  - **5-Rule Biological State Machine (`backend/scheduling_state_machine.py`):** Implemented and wired across Stage-1 AI materialization, Stage-2 deterministic generation, sequence scoring, daily stop selection, and `ITINERARY_DEVELOPER_PROMPT`:
    - **Rule 1 (Stamina Bar):** Starts at `100` daily; break condition `< 30` strictly forces an `energy_cost > 0` recovery stop, and hard-forbids 2 consecutive heavy negative `energy_cost` (`<= -30`) activities.
    - **Rule 2 (Hunger Guard):** Tracks elapsed time since last meal/day start; if `> 4.5 hours` (`270 min`), interrupts and auto-inserts a nearby same-`zone_id` `venue_purpose == "food"` location.
    - **Rule 3 (Post-Lunch Dip, `13:00–15:00`):** Prioritizes/swaps to `is_post_lunch_friendly == True` stops rather than hot/draining outdoor venues.
    - **Rule 4 (Sleep Debt Guard, Day N → Day N+1):** Late nightlife, `alcohol_served == True`, or Day N end `> 22:30` automatically blocks `early_morning` spots on Day N+1 and pushes Day N+1 start post-`09:30` (`09:35`).
    - **Rule 5 (Social Battery Balance, Night N → Morning N+1):** Crowded evening spots (`vibe_tag == "crowded"`) boost `vibe_tag in ("peaceful", "nature")` priority the following morning.
  - **Verification:** Added 6 tests in `backend/tests/test_state_machine_spec.py`; **82/82** backend tests (`test_state_machine_spec` 6, `test_database_metadata` 7, `test_smart_scheduling` 21, `test_feedback_report` 4, `test_travel_v3` 7, `test_ai_planner_v4` 9, `test_places` 22, `test_upgrade_v2` 6) and **5/5** `eval_planner_quality.py --offline` scenarios pass (`0` overlaps, `0` opening-hour violations, `0` duplicates, `100.0%` pinned recall).
- **Local `backend/.env` Setup & Placeholder API Key Sanitization** (`backend/llm_client.py`, `backend/ai_service.py`, `start-app.bat`, `backend/tests/test_ai_planner_v4.py`):
  - Created a gitignored `backend/.env` template with blank `OPENAI_API_KEY=` / `GEMINI_API_KEY=` ready for local key entry, updated `start-app.bat` startup messaging for OpenAI/Gemini config loading, and added `sanitize_api_key()` in `llm_client.py` (reused in `ai_service.py`) so `.env.example` placeholder strings (`your_openai_api_key_here`, `<...>`, `sk-...`, etc.) safely resolve to unconfigured Smart Heuristic Fallback mode (`9/9` `test_ai_planner_v4.py` passing + `start-app.bat --check` passing).
- **Strongly-Typed Database Metadata Flags, Continuous Weight Scores & 701-Record Catalog Refinement** (`backend/travel_schema.sql`, `backend/upgrade_schema.sql`, `backend/location_metadata.py`, `backend/travel_store.py`, `backend/upgrade_store.py`, `backend/scripts/refine_catalog_metadata.py`, `backend/data/dalat_rich_catalog.json`, `backend/ai_planner.py`, `backend/planner_engine.py`, `backend/tests/test_database_metadata.py`):
  - **Typed SQLite Schema & Operational Constants:** Added `CHECK`-constrained SQLite table `location_metadata` (indexed by `zone_id`, `rain_friendly`/`rain_tolerance_score`, `solo_vibe`/`safety_level_night`) and matching `custom_places` migrations covering concrete data types: `zone_id`, `route_tag`, `lat`/`lng`, `elevation_level` (`1..5`) + `elevation_tier`, `time_of_day_tags`, `sunset_sunrise_dependent` + `celestial_window`, `energy_level` (`low`/`medium`/`high`), `typical_duration_min`/`max`, `operating_hours`, `venue_type`, `rain_friendly` + continuous `rain_tolerance_score` (`0.0..1.0`), `solo_vibe` + continuous `solo_suitability_score` (`0.0..1.0`), and `safety_level_night` (`1..5`) + `safety_score_night` (`0.0..1.0`).
  - **701-Record Catalog Refinement:** Created and ran `backend/scripts/refine_catalog_metadata.py` across all **701** records in `backend/data/dalat_rich_catalog.json` (`0` validation errors, `701/701` synced to SQLite), fixing ~47 misclassified indoor workshops/palaces/restaurants, cleaning fake 24h operating hours on daytime farms/sights, refining corridor `zone_id` assignments (`city_center`, `tuyen_lam_lake`, `cau_dat`, `ta_nung`, `langbiang_north`, `prenn_south`, `suburb_hills`), and calibrating rain tolerance, solo vibes, celestial dependencies, and dark mountain-pass night safety scores.
  - **Algorithmic Integration:** Wired `zone_id` contiguous block clustering, walking/cycling `elevation_level` filtering, strict sunrise (`05:00–06:00`) / sunset (`16:45–18:00`) pinning for `sunset_sunrise_dependent == True`, continuous `rain_tolerance_score` weighting + automatic afternoon rain swapping (`_pivot_rainy_afternoon_outdoor_stops_in_staged_days` & `WEATHER_RAIN` replan) to `rain_friendly = True` museums/workshops/cafes, `solo_vibe == "romantic"` penalty (`-1.45`) vs. `introvert_friendly` bonus (`+0.55`) for `SOLO`, and pre-sunset (`< 17:45`/`18:00`) solo protection for low-`safety_level_night` passes.
  - **Verification:** Added 7 tests in `backend/tests/test_database_metadata.py`; **67/67** backend tests (`test_database_metadata.py` 7/7, `test_smart_scheduling.py` 21/21, `test_feedback_report.py` 4/4, `test_travel_v3.py` 7/7, `test_places.py` 22/22, `test_upgrade_v2.py` 6/6) and **5/5** `eval_planner_quality.py --offline` scenarios pass (`0` overlaps, `0` opening-hour violations, `0` duplicates, `100%` pinned recall).
- **Activity Variation (Anti-Monotony) & Human Biological Rhythms (Pacing)** (`backend/ai_planner.py`, `backend/planner_engine.py`, `backend/tests/test_smart_scheduling.py`):
  - **Activity Archetype & Restorative Recovery Classification:** Added `classify_activity_archetype()` (`NIGHTLIFE_BAR`, `DINING`, `SNACK_DESSERT`, `WELLNESS_RELAX`, `CAFE_RELAX`, `MARKET_NIGHT`, `CULTURE_HERITAGE`, `NATURE_ACTIVE`, `NATURE_SCENIC`, `URBAN_LEISURE`), `is_relaxing_recovery_stop()`, and expanded `classify_exertion_level()` in `ai_planner.py`; exposed `archetype` and `is_relaxing` to the LLM shortlist and upgraded `ITINERARY_DEVELOPER_PROMPT` with explicit anti-monotony and circadian pacing rules.
  - **Diverse Daily Selection & Stage-1 AI Anti-Monotony Guardrails:** Upgraded `_pick_day_places()` with per-day cafe caps (`<= 1` unpinned non-bar cafe/day, `<= 2` on `PACKED` full days for coffee fans), archetype novelty/repeat scoring, high-exertion limits, a restorative **`AFTERNOON_DIP`** blueprint slot (`13:00–15:15`), and fixed back-to-back cafe/duplicate slot blueprints; added `_enforce_activity_variation_in_staged_days()` in `_materialize_ai_trip_days()` to automatically de-monotonize repetitive unpinned Stage-1 LLM outputs.
  - **Biological Energy Alternation, Early-Afternoon Dip & Standard Meal Windows:** Extended `evaluate_adjacent_sequence()` with explicit `variation` and `biorhythm` scoring pillars preventing back-to-back cafes (`+145`/`+220`), identical-archetype clustering, and consecutive `HIGH → HIGH` physical activities (`+48`–`+82`), rewarding `HIGH → LOW` recovery transitions (`-18`–`-26`) and restorative early-afternoon dip (`13:00–15:15`) stops while penalizing post-lunch strenuous hikes (`+58`); aligned `_build_slot_schedule()` and `reflow_day_items()` to standard biological meal times (**Breakfast `07:00–09:30`**, **Lunch `11:30–13:30`**, **Dinner `18:00–20:15`**, minimum `>= 165 min` inter-meal spacing).
  - **Verification:** Added 4 targeted regression tests (`test_18`–`test_21`) in `backend/tests/test_smart_scheduling.py`; **32/32** backend tests (`test_smart_scheduling.py` 21/21, `test_feedback_report.py` 4/4, `test_travel_v3.py` 7/7) and **5/5** `eval_planner_quality.py --offline` scenarios pass (`0` overlaps, `0` opening-hour violations, `0` duplicates, `100%` pinned recall).
- **Smart Sequencing of Adjacent Locations (4-Factor Holistic Optimization)** (`backend/external_services.py`, `backend/planner_engine.py`, `backend/ai_planner.py`, `backend/travel_api.py`, `backend/tests/test_smart_scheduling.py`):
  - **Diurnal Weather Windows:** Upgraded `fetch_destination_weather()` (and `_fallback_destination_weather()`) to fetch Open-Meteo hourly temperature & precipitation probability in the same forecast request and expose per-day `morning_rain_prob_pct`, `midday_rain_prob_pct`, `afternoon_rain_prob_pct`, `evening_rain_prob_pct`, and `midday_temp_c` onto every daily weather band and `day_frame`.
  - **4-Factor Sequence Evaluator & Global Optimizer:** Added `_extract_day_weather_windows()`, `evaluate_adjacent_sequence()`, and `_optimize_sequence_holistically()` in `planner_engine.py` to jointly score and optimize back-to-back stops across **Time** (opening/closing feasibility, realistic durations, meal/sunset/night/late-night windows, anti-back-to-back meals/cafes), **Distance** (OSRM pairwise transit weighted by profile + 3-point geometric anti-zig-zag backtracking penalty), **Weather** (diurnal rain avoidance for outdoor hikes + proportional midday peak-heat `11:30–14:30` sheltering), and **User Profile** (exertion recovery interleaving `HIGH → LOW` preventing back-to-back `HIGH` stops for `LIGHT`/children/`FAMILY` travelers, morning energy curve, sightseeing fatigue, family curfew).
  - **Unified Daily Ordering, Route Optimization & LLM Guidance:** Upgraded `_order_day_places_contextually()`, `optimize_day_route()` (plus `POST /api/v3/trips/{trip_id}/days/{day_number}/optimize-route` in `travel_api.py`), `reflow_day_items()` (preserving late-night `>= 22:00` bar timing and safe `earliest_planned_start`), and `ITINERARY_DEVELOPER_PROMPT` Rule #5 so both AI-generated itineraries and on-demand route optimization sequence adjacent stops holistically rather than using blind distance-only 2-opt.
  - **Verification:** Added 4 targeted regression tests (`test_14`–`test_17`) in `backend/tests/test_smart_scheduling.py`; **28/28** backend tests (`test_smart_scheduling.py` 17/17, `test_feedback_report.py` 4/4, `test_travel_v3.py` 7/7) and **5/5** `eval_planner_quality.py --offline` scenarios pass (`0` overlaps, `0` opening-hour violations, `0` duplicates, `100%` pinned recall).
- **Context-Aware Nightlife Scheduling (Late-Evening Cocktail Bars & Max 1 Bar Per Night)** (`backend/ai_planner.py`, `backend/planner_engine.py`, `backend/tests/test_smart_scheduling.py`):
  - **Nightlife Bar Detection & Relaxing Session Duration:** Added `is_nightlife_bar()` in `ai_planner.py` to accurately classify cocktail bars, speakeasies, pubs, lounges, wine/rooftop bars, and clubs (without misclassifying daytime coffee/espresso bars or early-evening night markets), prevented `"sunset"` or early-opening bars (*420 Sunset cocktail bar*, *100 Roof Bar*) from landing in daytime/sunset slots, and added the `NIGHTLIFE_BAR` duration profile (**90–120 min**, default **115 min**) for realistic late-evening sessions.
  - **Strict Late-Evening Window (`22:00–00:00` / `22:00–23:55`) & Midnight-Safe Invariants:** Added a dedicated `"LATE_NIGHT"` slot role (`_SLOT_ROLE_RANK["LATE_NIGHT"] = 10` + `ITINERARY_JSON_SCHEMA` enum), enforced `>= 22:00` late-evening placement with extended `23:55` session window (preserving non-overlapping flexible `"Về nơi lưu trú"` pinning and overnight `00:00`/`01:00` opening-hour support), excluded `LATE_NIGHT` from dead-gap pull-back compaction, and blocked daytime `SWAP_PLACE` suggestions from substituting late-night bars.
  - **Hard Maximum 1 Nightlife Bar Per Night:** Enforced `<= 1` bar per night across all 5 scheduling layers (`_pick_day_places`, `_assign_pinned_places_to_days` / `_pins_share_exclusive_slot`, `_enforce_max_one_bar_per_night_in_staged_days`, `_order_day_places_contextually` / `_build_slot_schedule`, and `_ensure_all_pinned_places_scheduled`), never scheduling bars on early departure days and transparently noting when selected bars exceed available nights.
  - **Verification:** Added 3 targeted regression tests (`test_11`–`test_13`) in `backend/tests/test_smart_scheduling.py`; **24/24** backend tests and **5/5** `eval_planner_quality.py --offline` scenarios pass (`0` overlaps, `0` opening-hour violations, `100%` pinned recall).

---

## [Unreleased · 2026-12-10] — Monochromatic 6-Shade Blue Palette, Flat Solid Icons, Full-Landscape Desktop Previews & Compact Floating Toolbar (`vndt4-personal-dev`)

> Detailed breakdown: [2026-12-10-fix-nested-buttons.md](./2026-12-10-fix-nested-buttons.md)

### Fixed & Upgraded
- **Characteristic-Aware Duration Allocation & Multi-Day Desired-Location Distribution** (`backend/ai_planner.py`, `backend/planner_engine.py`, `backend/tests/test_smart_scheduling.py`):
  - **Duration Allocation by Venue Nature:** Added `classify_duration_profile()` and `estimate_visit_duration_minutes()` in `ai_planner.py` and replaced flat `[35..120]` clamping across `_place_to_item()` and `_build_slot_schedule()` so visit time scales realistically to each venue's characteristics: quick photo/viewpoint/square stops (**20–45 min**, default 30m), churches/pagodas/historic stations (**35–70 min**, default 50m), casual local street food (**35–60 min**, default 45m) vs sit-down hotpot/BBQ dinners (**60–95 min**, default 75m), scenic cafes (**50–85 min**, default 65m), museums/historical palaces/galleries (**80–135 min**, default 105m), waterfalls/gardens/night markets (**75–130 min**), and major theme parks/eco-villages/summits (**120–210 min**, default 150m). Exposed `dur_kind`, `dur_min`, `dur`, and `dur_max` directly to the LLM curator (`ITINERARY_DEVELOPER_PROMPT`) and clamped AI-proposed durations into realistic venue bounds.
  - **Pacing & Multi-Day Distribution of Desired Locations (Anti-Cramming):** Upgraded `_assign_pinned_places_to_days()` with tight micro-clustering (`_cluster_pinned_places_by_proximity()`, `<= 2.2 km` nearest-neighbor & `<= 3.0 km` diameter, non-conflicting slots, comfortable duration budget) plus load-first day scoring so spread-out desired locations distribute sensibly across all eligible days of a multi-day trip instead of being crammed into Day 1/one broad zone, while genuinely co-located places (e.g., *Thiền viện Trúc Lâm* & *Hồ Tuyền Lâm* at ~0.7 km) remain logically paired on the same day. Aligned full-day `zone_key` to assigned outer pins, passed `suggested_pin_days` into `curate_itinerary_with_ai()`, and added `_rebalance_crammed_pins_in_staged_days()` to automatically rebalance any LLM-crammed plans.
  - **Verification:** Added 4 targeted regression tests (`test_07`–`test_10`) in `backend/tests/test_smart_scheduling.py`; **21/21** backend tests and **5/5** `eval_planner_quality.py --offline` scenarios pass with `0` overlaps, `0` opening-hour violations, and `100%` pinned recall.
- **Comprehensive App Feedback & Bug Report Resolution (Points 1–10)** (`backend/auth.py`, `backend/travel_schema.sql`, `backend/travel_store.py`, `backend/travel_api.py`, `backend/planner_engine.py`, `backend/travel_ai.py`, `backend/tests/test_feedback_report.py`, `mobile/src/features/plan/api.ts`, `mobile/src/services/travel-api.ts`, `mobile/src/features/travel/context.tsx`, `mobile/src/app/_layout.tsx`, `mobile/src/app/register.tsx`, `mobile/src/app/login.tsx`, `mobile/src/app/onboarding.tsx`, `mobile/src/components/travel/TripWizardModal.tsx`, `mobile/src/app/(tabs)/assistant.tsx`, `mobile/src/app/(tabs)/trip.tsx`, `mobile/src/app/(tabs)/profile.tsx`, `mobile/src/utils/itinerary-groups.ts`, `mobile/tests/itinerary-groups.test.mjs`):
  - **Auto-Login Post-Registration & Mandatory Profile Onboarding (Points 2–3):** Upgraded `POST /api/v1/auth/register` to issue an authenticated session token (`access_token`) atomically; newly registered accounts log in immediately without bouncing back to `/login` and are routed straight into a guided 2-step flat-blue **Profile Onboarding** screen (`mobile/src/app/onboarding.tsx`) enforced via `onboarding_completed` in `traveler_profiles` and `_layout.tsx`'s `SessionGuard` (preserving instant guest/demo access and backward compatibility for existing accounts).
  - **Global Profile Auto-Fill (Point 3):** Saved preferences (`home_city`, `default_transport`, `default_group`, `budget_tier`, `preferred_stay_style`, `travel_styles`, `fitness_level`, `daily_rhythm`, `preferred_pace`, `dietary_notes`) now normalize `'coffee'` → `'cafe'` and auto-fill every subsequent trip creation flow in `TripWizardModal.tsx` with a clear `"Đã tự động điền sẵn từ Hồ sơ du lịch"` confirmation banner.
  - **Redesigned AI Itinerary Change Table UI (Point 1):** Replaced dense stacked text blocks in `REPLAN_PREVIEW` (`assistant.tsx`) with an icon-driven flat blue comparison card featuring a day/change-count header, segmented option tabs (`PA 1`/`PA 2`/`PA 3`), action-type pills (`Đổi địa điểm`, `Thêm điểm mới`, `Rút gọn điểm`, `Điều chỉnh giờ`), clear `TRƯỚC` → `SAU` diff rows with clock badges, tradeoff callout banner, and aligned apply/keep CTAs.
  - **End-of-Day `"Về nơi lưu trú"` Logic (Point 4):** Added `is_return_to_stay_item()` & `ensure_return_to_stay_pinned()` in `planner_engine.py`, `409 RETURN_TO_STAY_LOCKED` immutability guards on `PATCH`/`DELETE` in `travel_api.py`, and automatic end-of-day pinning across generate/add/patch/delete/reorder/optimize for every day **except** the final checkout day. Rendered in `trip.tsx` as a calm, un-clickable, un-editable footer node showing `"Linh hoạt cuối ngày"` instead of a strict clock time.
  - **Fixed Check-in / Check-out Highlighting, Prominent Bottom-Right Edit Button & Grouped Accordion Itinerary (Points 5–7):** Added `mobile/src/utils/itinerary-groups.ts` and refactored `trip.tsx` to group stops into collapsible milestone accordions (`Đã đi qua` collapsed by default, `Di chuyển & Lưu trú`, `Hoạt động & Tham quan`, `Ẩm thực & Nghỉ ngơi`) with a `"Thu gọn tất cả"` / `"Mở rộng tất cả"` toggle; highlighted fixed **Check-in** / **Check-out** nodes with tinted surfaces, `1.5px` dashed `#08519C` borders, left accent bars, and solid `CHECK-IN CỐ ĐỊNH` / `CHECK-OUT CỐ ĐỊNH` badges; and upgraded the bottom-right edit control into a prominent flat pill (`pencil` + `"Chỉnh sửa"`) while keeping stop-card taps strictly navigating to place details.
  - **AI Location Categorization & Direct AI Itinerary Generation (Points 8–9):** Eliminated `SIGHTSEEING` → `CAFE` silent substitution in `_pick_day_places` and `propose_smart_replan`, expanded `_detect_category_hints`, and enforced strict category post-filtering on both candidate pools and LLM `suggested_place_ids` (`0` cafes returned for sightseeing queries). Added `_parse_trip_generation_intent()` in `travel_ai.py` to parse Vietnamese/English trip prompts (e.g. `"Lập lịch trình Đà Lạt 4N3Đ, đi 1 mình, ngân sách 4 triệu"`), automatically generate & persist the real itinerary, and return an interactive `TRIP_GENERATED` card with `"Xem lịch trình ngay"` and pre-filled `"Tùy chỉnh thông số trong trình tạo"` (`TripWizardModal` `initialPrefill`).
  - **Nested `<button>` DOM Audit (Point 10):** Verified `NESTED_INTERACTIVE_COUNT=0` across all `mobile/src/**/*.tsx` via TypeScript AST JSX audit (including all newly added onboarding, accordion, and AI cards).
- **100% Inclusion of User-Selected Desired Locations & Smart Context-Aware Scheduling** (`backend/planner_engine.py`, `backend/ai_planner.py`, `backend/travel_api.py`, `backend/travel_store.py`, `backend/travel_schema.sql`, `backend/tests/test_smart_scheduling.py`, `mobile/src/services/travel-api.ts`, `mobile/src/components/travel/TripWizardModal.tsx`, `mobile/src/app/(tabs)/profile.tsx`):
  - **Fixed Missing Desired Locations Bug:**
    - Resolved 100% of user-selected desired locations across curated places (>600 catalog), `EN_ROUTE` corridor sights, user custom/saved places, and live-OSM places in non-curated cities by adding `must_include_places` snapshot handoff from `TripWizardModal` → `/api/v3/trips/generate` and `_resolve_pinned_places()`.
    - Replaced blind round-robin day assignment and unsorted `[day_pins, *picks]` prepending with window-compatible, optimal-time & zone-aligned `_assign_pinned_places_to_days()`, fixed late-arrival slicing so pinned stops are never truncated, passed `explicit_day_pins` (`must_visit_days`) into the LLM curator, and added a final `_ensure_all_pinned_places_scheduled()` rescue guarantee pass across both AI and deterministic paths.
  - **Recommended Visit Times & Peak-Heat Avoidance:**
    - Added `is_sunset_spot()`, upgraded `is_night_spot()`, added `is_heat_sensitive_outdoor()`, and created `recommended_visit_slot()` + `_order_day_places_contextually()` so night markets/evening streets always schedule strictly in `EVENING` (`>= 18:00–19:00`), sunset spots align to golden hour, and exposed `OUTDOOR` attractions avoid peak midday heat (`11:30–14:30`) on warm/hot days (`temp_max_c >= 29°C`) while `LUNCH` and `MIDDAY_INDOOR` museums/shaded cafes buffer midday.
  - **End-User Profile Personalization & Physical Feasibility Engine:**
    - Added additive, auto-migrated traveler profile fields (`fitness_level`: `LIGHT` / `MODERATE` / `ACTIVE`, `daily_rhythm`: `EARLY_BIRD` / `BALANCED` / `LATE_RISER`, `preferred_pace`) in SQLite, `/api/v3/profile`, and the **Hồ Sơ** UI (`profile.tsx`), plus pre-filled `TripWizardModal` default pace.
    - Built `analyze_traveler_profile_context()`, `classify_exertion_level()`, and `profile_place_affinity()` merging traveler profile, party/children, rider safety constraints (`avoid_night_riding`, `mountain_pass_comfort`), `preferred_stay_style`, `travel_styles`, and natural-language dietary/mobility notes (vegetarian, no-seafood, no-alcohol, quiet preference, elderly/light walking) to dynamically calibrate daily wake/wrap-up windows, stop density, transition rest buffers, exertion interleaving, and stay/venue selection in both the deterministic scheduler and LLM curator.

### Changed
- **Aesthetic Handwritten Destination Hero Header ("Đà Lạt" Section) & Extended Top Mist Veil** (`mobile/package.json`, `mobile/src/app/_layout.tsx`, `mobile/src/theme/tokens.ts`, `mobile/src/theme/highland.ts`, `mobile/src/global.css`, `mobile/src/components/travel/DynamicDestinationBackdrop.tsx`, `mobile/src/app/(tabs)/index.tsx`, `mobile/tests/theme-contrast.test.mjs`):
  - Installed `@expo-google-fonts/dancing-script` (full native Vietnamese diacritic subset) and registered `displayFonts.handwritten` (`DancingScript_700Bold`) alongside a web Google Fonts fallback (`font-synthesis: none`) while preserving `BeVietnamPro` exclusively across all global UI font tokens.
  - Styled the `Khám phá` hero destination section with a crisp uppercase tracked navy eyebrow (`MIỀN TRUNG · VIỆT NAM` / `LÂM ĐỒNG · VIỆT NAM` + solid `#08519C` pin icon), flowing handwritten destination title (`58px` desktop / `46px` mobile with soft `#EFF3FF` legibility halo & generous diacritic/swash clearance), crisp `rgba(255,255,255,0.94)` circular destination-switcher pill, and a subtle hand-drawn SVG fountain-pen flourish underneath (`#08519C` at `65%` opacity).
  - Extended the top `#EFF3FF` atmospheric mist veil in `DynamicDestinationBackdrop` deeper down across the full header & search-bar zone (`0%` `0.97` → `25%` `0.92` → `37%` `0.66` → `49%` `0.18` on desktop; `0%` `0.98` → `26%` `0.92` → `39%` `0.68` on mobile) and increased desktop/mobile backdrop height slightly (`504–640px` / `topInset + 455`) so busy photo textures never compete with the handwritten city title while keeping the mid-hero panorama wide open.
- **Removed Quick Category Cards Strip in Khám Phá** (`mobile/src/app/(tabs)/index.tsx`):
  - Removed the horizontal Quick Category Cards row (`Lưu trú`, `Ẩm thực`, `Cà phê`, `Tham quan`, `Tiện ích`), `QUICK_CATEGORIES` config, unused `AppIconName` import, and associated styles (`catRow`, `catCard`, `catIconBubble`, `catLabel`, `catSub`) from the `Khám phá` screen so the hero flows directly into `Điểm đến nổi bật` and the full category poster carousels below.
- **Removed Top-Right "Tạo chuyến" Header Button in Khám Phá** (`mobile/src/app/(tabs)/index.tsx`):
  - Removed the redundant top-right `"Tạo chuyến"` button and its unused styles from the `Khám phá` editorial destination header for a cleaner top hero bar (trip creation remains available in the Quick Plan widget, Planner Banner, and `Chuyến đi` tab).
- **Comfortable Line Spacing & Vertical Rhythm Across All Screens** (`mobile/src/global.css`, `mobile/src/components/themed-text.tsx`, `mobile/src/components/ui/travel-primitives.tsx`, `mobile/src/components/travel/PlaceCardV3.tsx`, `mobile/src/components/travel/AssistantPromptComposer.tsx`, `mobile/src/app/(tabs)/index.tsx`, `mobile/src/app/(tabs)/trip.tsx`, `mobile/src/app/(tabs)/assistant.tsx`, `mobile/src/app/(tabs)/profile.tsx`, `mobile/src/app/place/[id].tsx`, `mobile/src/app/search.tsx`):
  - Added comfortable base `line-height: 1.55` on web `body` and increased Vietnamese diacritic-friendly `lineHeight` (~1.45×–1.65×) and vertical section/card spacing across headings, descriptions, poster cards, chat bubbles (`24px`), itinerary stops (`23px` / `21px`), place details (`35px` title / `23px` body), search grids, and Hồ Sơ cards.
- **Wide Horizontal Destination Preview Banners & Larger Editorial Section Titles** (`mobile/src/app/(tabs)/index.tsx`):
  - Styled the Home `Điểm đến nổi bật` destination switcher strip into compact wide horizontal full-bleed landscape banners (`248×112` desktop / `196×96` mobile, `borderRadius: 12`) with a top-left frosted-ice region chip (`#EFF3FF`, solid `#08519C` when active), large bold white bottom-left city name over `PosterScrimGradient`, and a crisp `#08519C` downward pointer triangle under the selected destination card.
  - Upgraded all `Khám Phá` section headings (`Điểm đến nổi bật`, `Lưu trú nổi bật`, `Ẩm thực đáng thử`, `Cà phê & Không gian thư giãn`, `Điểm tham quan & Trải nghiệm`) to larger editorial `Be Vietnam Pro` ExtraBold titles (`26px` desktop / `22px` mobile) with matched spacing and bottom-aligned `"Xem tất cả"` / `"Tìm thêm"` links.
- **Full-Bleed Editorial Poster Preview Cards (Trip.com Style)** (`mobile/src/utils/poster-card.ts`, `mobile/tests/poster-card.test.mjs`, `mobile/src/components/travel/PosterScrimGradient.tsx`, `mobile/src/components/travel/PlaceCardV3.tsx`, `mobile/src/app/search.tsx`, `mobile/src/components/travel/PreferredLocationPickerModal.tsx`):
  - Redesigned place preview cards across Home carousels, Place Detail nearby cards, AI Assistant `PLACE_LIST` cards, Search contextual/result grids, and Trip Wizard stay grid cards into full-bleed `4:5` rounded (`16px`) photography poster cards.
  - Added `PosterScrimGradient` (smooth deep-navy `#072549` bottom gradient scrim), crisp top-left solid `#FFFFFF` category/status badges, top-right solid `#FFFFFF` circular Heart buttons (strict DOM siblings — `0` nested buttons), compact frosted `#EFF3FF` area & status/distance pills, bold white titles, and `rating/5 · price` bottom metadata lines.
- **Renamed Tab "Đã lưu" → "Hồ Sơ" & Moved "Đã Lưu" Section Inside "Hồ Sơ"** (`mobile/src/app/(tabs)/_layout.tsx`, `mobile/src/app/(tabs)/profile.tsx`, `mobile/src/components/v2/SocialImportModal.tsx`):
  - Renamed the 5th navigation tab across both the compact desktop floating dock and mobile bottom tab bar from **Đã lưu** (`heart`) to **Hồ Sơ** (`user` flat solid icon).
  - Refactored `(tabs)/profile.tsx` into a unified **Hồ Sơ** screen with header KPI badges (`Đã Lưu` & `Chuyến đi`), Account Summary card, an integrated **Đã Lưu** section directly inside **Hồ Sơ** (responsive 2-column desktop / list mobile saved places grid with expandable `"Xem tất cả"` toggle and compact empty-state banner), followed by **Thông tin & Sở thích du lịch** (2-column desktop inputs) and aligned save/logout actions.

### Added
- **10-Second Auto-Swiping General Info & Fun Facts Banner on Destination Hero** (`mobile/src/utils/destination-insights.ts`, `mobile/tests/destination-insights.test.mjs`, `mobile/src/components/travel/DestinationInsightsCarousel.tsx`, `mobile/src/app/(tabs)/index.tsx`):
  - Replaced the `"Đà Lạt · Dữ liệu chuyên sâu"` floating badge over the `Khám phá` scenic backdrop with a dimmed, minimalist `DestinationInsightsCarousel` (`rgba(7, 37, 73, 0.44)` translucent navy scrim, `#C6DBEF` quiet eyebrow label, `#EFF3FF` caption copy, subtle `4px` dash indicators, `1.5px` bottom progress hairline, zero bulky boxes/arrows) displaying curated **Thông tin chung** and **Sự thật thú vị** slides for all 8 Vietnamese destinations plus dynamic destination-agnostic fallbacks for any city worldwide.
  - Auto-swipes smoothly every **10 seconds** (`10_000ms`) with Reanimated slide/fade transitions, desktop hover-to-pause, touch swipe gesture, tap-to-advance text, and clickable indicator dashes (`0` nested buttons).
- **Smooth GPU Hover Zoom-In Effect on Place & Destination Previews** (`mobile/src/global.css`, `mobile/src/components/travel/PlaceCardV3.tsx`, `mobile/src/app/search.tsx`, `mobile/src/app/(tabs)/index.tsx`, `mobile/src/components/travel/PreferredLocationPickerModal.tsx`, `mobile/src/app/place/[id].tsx`):
  - Added zero-rerender CSS GPU hover zoom (`transform: scale(1.075)` over `380ms cubic-bezier(0.22, 1, 0.36, 1)` on place/stay/destination cards and subtle `scale(1.035)` on Place Detail hero) gated under `@media (hover: hover) and (pointer: fine)` and respecting `prefers-reduced-motion`.
  - Applied across poster & horizontal `PlaceCardV3` cards, Search grid cards, Home destination banners, Trip Wizard stay/must-visit pickers, and Place Detail hero so only the photo zooms cleanly inside its clipped frame while badges, titles, and sibling action buttons remain stationary with zero flicker.
- **6-Shade Monochromatic Blue Palette & Flat Solid Icon Redesign** (`mobile/src/theme/tokens.ts`, `mobile/src/utils/icon-style.ts`, `mobile/src/components/ui/AppIcon.tsx`, `mobile/src/components/ui/travel-primitives.tsx`, `mobile/src/global.css`, `mobile/src/constants/theme.ts`, `mobile/src/components/themed-text.tsx`, `mobile/src/components/travel/DynamicDestinationBackdrop.tsx`, `mobile/src/components/map/leaflet-html.ts`, `mobile/tests/theme-contrast.test.mjs`, `mobile/tests/icon-style.test.mjs`, and all tab/detail/search screens):
  - Unified the entire UI/UX onto the exact 6-shade blue palette (**`#EFF3FF`**, **`#C6DBEF`**, **`#9ECAE1`**, **`#6BAED6`**, **`#3182BD`**, **`#08519C`**) paired with `#FFFFFF` flat cards and deep navy typography (`#072549` / `#1E4068` / `#335375`), verified WCAG AA/AAA (`5.54:1`–`13.82:1`) across all text, button, hero, and category pairs, with `0` legacy blue hex codes remaining across `mobile/src`.
  - Switched `resolveFlatIconWeight()` and `AppIcon` to **flat solid style (`fill`)** across all pictorial, navigation, category, weather, and action icons (keeping pure geometric glyphs `+`, `×`, `✓`, list, dots in heavy `bold` so they never double-box, and unchecked `square` hollow against solid `checkSquare`).
  - Harmonized Leaflet map canvas (`#EFF3FF`), flat controls (`#9ECAE1` borders, zero shadows), solid blue pins (`#08519C` / `#3182BD`), route polylines (`#08519C`), Home quick-category tiles, Messenger chat bubbles (`#08519C` user / `#EFF3FF` + `#C6DBEF` AI), desktop scrollbars (`#9ECAE1` → `#3182BD`), and navigation dock/tab bar (`#08519C` active / `#3182BD` & `#6BAED6` solid icons).
- **Flat-Style Button Position Re-Alignment** (`mobile/src/components/ui/travel-primitives.tsx`, `mobile/src/app/(tabs)/_layout.tsx`, `mobile/src/app/(tabs)/index.tsx`, `mobile/src/app/(tabs)/explore.tsx`, `mobile/src/app/(tabs)/trip.tsx`, `mobile/src/app/(tabs)/assistant.tsx`, `mobile/src/app/(tabs)/profile.tsx`, `mobile/src/app/place/[id].tsx`, `mobile/src/app/search.tsx`, `mobile/src/components/travel/PlaceCardV3.tsx`, `mobile/src/components/travel/AssistantPromptComposer.tsx`, plus 6 travel modal sheets):
  - Flattened `ActionButton`, `RefreshPillButton`, `IconBadge`, `CommercialTabBar` desktop floating dock, cards, and modals by removing specular 3D top bevels, glass `backdropFilter` blur, and drop shadows/elevation across all active `app/`, `components/travel/`, and `components/ui/` screens in favor of crisp `1px` borders and solid flat fills.
  - Harmonized button heights, `8px`/`10px` flat radii, `includeFontPadding: false`, and optical baseline alignment across every header, search bar, card action bar, segmented tab bar, chat composer (`+`, input, Send), itinerary stop controls (keeping Edit Pencil strictly bottom-right), hero/lightbox controls, and modal close buttons (`36×36`).
- **Full-Landscape High-Resolution Preview Images on Desktop UI** (`mobile/src/utils/image-url.ts`, `mobile/tests/image-url.test.mjs`, `backend/data/destinations.json`, `backend/static/places/dalat-hero-hd.jpg`, `mobile/src/features/travel/context.tsx`, `mobile/src/components/travel/DynamicDestinationBackdrop.tsx`, `mobile/src/app/(tabs)/index.tsx`, `mobile/src/app/place/[id].tsx`, `mobile/src/components/travel/PlaceCardV3.tsx`, `mobile/src/app/search.tsx`, `mobile/src/components/travel/PreferredLocationPickerModal.tsx`):
  - Created `optimizePreviewImageUrl()` and `getDesktopHeroFitMode()` to automatically request crisp full-landscape HD dimensions on desktop (`w=1920&q=88` hero/backdrop, `w=1200&q=85` cards, `w=640&q=82` thumbs; Google Photos `=w1920`) while keeping mobile bandwidth lean and local `/api/...` photos untouched.
  - Upgraded Đà Lạt's hero backdrop to a 2K `2048×1150` (`16:9`) aerial panorama (`dalat-hero-hd.jpg`) and upgraded all 7 other Vietnamese destination heroes in `destinations.json` plus the fallback backdrop photo from `w=1080&q=80` to `w=1920&q=88`.
  - Upgraded `PlaceDetail` (`place/[id].tsx`) on desktop to a full-width `16:9` widescreen hero stage (`960–1120px`, smart ambient blurred backdrop for square/portrait photos so subjects are never severed, zero nested `<button>`s) paired with a clickable **Full-Resolution Landscape Lightbox Modal** (`Xem toàn ảnh`, `Escape` key & backdrop dismiss).
  - Upgraded `DynamicDestinationBackdrop` & `(tabs)/index.tsx` to a panoramic `480–620px` desktop viewport stage with a clearer center window (`minHeight: 210`) and wider `16:9` destination switcher cards (`204px`), upgraded `PlaceCardV3` desktop compact (`312px`, `16:9`) & horizontal (`156×92` landscape instead of `88×88` square) thumbnails, upgraded `/search` desktop grid media to `16:9`, and upgraded `PreferredLocationPickerModal` stay grid & must-visit previews to `16:9` / `16:10` landscape on desktop.
- **Desktop Responsive Layout System & Compact Floating Pill Toolbar** (`mobile/src/utils/responsive.ts`, `mobile/src/hooks/use-desktop-layout.ts`, `mobile/tests/responsive.test.mjs`, `mobile/src/app/(tabs)/_layout.tsx`):
  - Replaced the full-width bottom tab slab on desktop web (`>= 860px`) with a compact, centered **`44px` floating frosted-glass pill dock** (`bottom: 14`, `backdrop-filter: blur(18px)`, horizontal `15px` icon + `12px` label chips, hover highlights, solid `#006EC7` active pill).
  - Added desktop-native layouts across all major views with automatic bottom-dock clearance (`84px`) so nothing overlaps the floating toolbar:
    - **Explore Map (`(tabs)/explore.tsx`):** True desktop side-by-side split view (scrollable place list sidebar on the left + full-height Leaflet map on the right).
    - **AI Assistant (`(tabs)/assistant.tsx`):** Elevated centered white Messenger card (`maxWidth: 860`, rounded `20px`) floating cleanly above the bottom dock.
    - **Search (`app/search.tsx`):** Dynamic 3-column (`>= 860px`) and 4-column (`>= 1180px`) visual photo grids across up to `1120px` width.
    - **Home (`(tabs)/index.tsx`), Trip (`(tabs)/trip.tsx`), Saved (`(tabs)/profile.tsx`) & Place Detail (`place/[id].tsx`):** Expanded responsive containers (`960–1120px`), 2-column desktop saved grid, framed rounded desktop hero photo, and refined desktop scrollbars/pointer affordances in `mobile/src/global.css`.
- **Ultimate Project Breakdown Technical Dossier PDF** (`docs/Solo-Travelling-Assistant-Ultimate-Breakdown.pdf`):
  - Exported an 11-page technical & product architecture PDF covering system diagrams, 700-place catalog statistics, hybrid GPT-6.2 Sol / Gemini AI pipeline, 25 SQLite tables, 40 `/api/v3` endpoints, mobile UI architecture, and `60/60` CSC10014 evaluation metrics.

### Fixed
- **Eliminated `<button> cannot contain a nested <button>` React DOM Error** (`mobile/src/components/travel/PlaceCardV3.tsx`, `mobile/src/components/travel/TripWizardModal.tsx`, `mobile/src/components/v2/PlanBuilderModal.tsx`):
  - Refactored both vertical and horizontal layouts in `PlaceCardV3` so the outer card is a `<View>` and the card navigation regions (media, title/address, price/info), Save Heart button, and Add-to-Trip button are strict DOM siblings with zero nested `<Pressable>` elements.
  - Removed nested `<Pressable>` inside the AI budget preview card in `TripWizardModal` and separated the modal backdrop `<Pressable>` from the action sheet buttons in `PlanBuilderModal` (AST-verified `0` nested interactive elements across `mobile/src`).

## [Unreleased · 2026-12-09] — Messenger-Style AI Assistant Chat, Keyboard Avoidance & Search Engine Sorting (`vndt4-personal-dev`)

> Detailed breakdown: [2026-12-09-search-engine-sorting.md](./2026-12-09-search-engine-sorting.md)

### Added
- **Messenger / iMessage AI Assistant UI & Inline Composer** (`mobile/src/app/(tabs)/assistant.tsx`, `mobile/src/components/travel/AssistantPromptComposer.tsx`, `mobile/src/components/travel/assistant-composer-utils.ts`, `mobile/tests/assistant-composer.test.mjs`):
  - Replaced the modal-based prompt popup with an always-visible docked inline messaging composer (`+` quick tool button, auto-expanding pill `TextInput`, circular azure Send button, Web `Enter` / `Shift+Enter` + Vietnamese IME handling).
  - Redesigned the chat thread with Messenger/iMessage conventions: circular AI avatar header with live green online dot, clustered consecutive bubbles with directional tails, bottom-aligned assistant cluster avatars, relative Vietnamese timestamp dividers (`Hôm nay · HH:mm`), delivery status (`Đang gửi...` / `Đã gửi`), staggered animated 3-dot typing indicator, and horizontal quick-reply pills.
  - Added 3 unit tests covering cross-platform keyboard avoidance behavior, message bubble clustering/avatar placement, and relative timestamp formatting.
- **Search Engine Standard Sorting System (`Công cụ tìm kiếm`)** (`mobile/src/utils/search-sort.ts`, `mobile/tests/search-sort.test.mjs`, `mobile/src/app/search.tsx`):
  - Implemented 5 commercial sort modes across `/search` results and contextual visual grid suggestions: **Liên quan nhất** (accent-insensitive Vietnamese relevance), **Đánh giá cao nhất**, **Giá thấp đến cao**, **Giá cao đến thấp**, and **Gần trung tâm nhất**.
  - Added a header sort pill, non-collapsing horizontal quick-sort strip, bottom-sheet **Sắp xếp kết quả** modal with descriptions, and subtle distance labels (`m` / `km`) on 2-column result cards.
  - Added 6 unit tests verifying relevance ranking, rating, price ascending/descending, distance sorting, array immutability, and API sort mapping.

### Changed
- **Cross-Platform Chat Keyboard Avoidance** (`mobile/app.json`, `mobile/src/app/(tabs)/_layout.tsx`, `mobile/src/app/(tabs)/assistant.tsx`):
  - Added Android `"softwareKeyboardLayoutMode": "resize"` in `mobile/app.json`.
  - Updated `CommercialTabBar` to automatically hide when the native mobile virtual keyboard opens so the inline chat composer rises smoothly flush above the keyboard via `KeyboardAvoidingView` (`behavior="padding"` on iOS & Android) with auto-scroll to the latest message and `visualViewport` keyboard-inset tracking on mobile web.
- **Backend Search Relevance Ranking** (`backend/travel_store.py`):
  - Boosted exact, prefix, and substring title matches in `query_places(..., sort="recommended")` when a query `q` is provided before truncating to `limit`.
- **Map & Search Sort Hand-Off** (`mobile/src/app/(tabs)/explore.tsx`, `mobile/src/app/search.tsx`):
  - Added `price_desc` (`Giá cao → thấp`) support to `explore.tsx` and synced `sort` route parameters bidirectionally between `/search` and `/(tabs)/explore`.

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
