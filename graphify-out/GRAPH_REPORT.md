# Graph Report - solo-travelling-assistant  (2026-12-12)

## Corpus Check
- 302 files · ~589,900 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 24 file(s) not represented in the graph (top: .xml 11, (none) 4, .example 2)

## Summary
- 3314 nodes · 9738 edges · 133 communities (108 shown, 25 thin omitted)
- Extraction: 96% EXTRACTED · 4% INFERRED · 0% AMBIGUOUS · INFERRED: 435 edges (avg confidence: 0.91)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `e09a5d96`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- Mobile Travel API & Trip
- Travel V3 & Itinerary API
- Plan V2 Scheduling Engine
- place_catalog.py
- Theme Tokens & Glass UI
- FastAPI Entry & Hosting
- Mobile Adapt Client & Context
- Trip Wizard & Date Picker
- Adapt F05 Unit Tests
- Mobile Home, Search & Detail
- Expo, FastAPI, Gemini & Free Geo Services Stack
- engine.py
- Mobile Expo Dependencies
- Travel V3 SQLite Store
- AI Assistant & F05 Handoffs
- Mobile Root Layout & Auth
- AI Service & Copilot Engine
- Source Readiness & Scenarios
- AI Checks & Catalog Enrich
- F02 Provider & Demo Routes
- Live Gemini E2E Scripts
- explore.tsx
- nhat_ai_check.py
- Demo Reset & Fixture Loader
- Upgrade Store & Rich Places
- Android Release & Test Docs
- External Weather & OSRM APIs
- Expo App Configuration
- SQLite Auth & Password Hash
- Dataset Handoff Manifest
- Mobile Tabs & Theme Constants
- Mobile Legacy V2 API Client
- Admin Place Import Pipeline
- Travel V3 AI Concierge
- Trip Tracking & Recap API
- Unified Structured LLM Client
- Plan F03 & F06 Tests
- create_app
- Glass Panel & Itinerary UI
- Adapt F05 Catalog & Models
- ai_planner.py
- Glass Scene & Travel UI
- Catalog Import Validation Utils
- assistant.tsx
- Animated Splash & Reanimated
- Mobile Search History Service
- Legacy V2 Plan Builder Modal
- to_min
- generate_realistic_trip
- Android Release Backend Tests
- planner_engine.py
- F02 & F05 Constraint Tests
- Gemini Ranking Error Tests
- F01 Auth Integration Harness
- itinerary_api.py
- assistant-composer-utils.ts
- V2 Plan Builder Helpers
- scheduling_state_machine.py
- Screenshot: Nature & Culture
- Travel V3 Commercial Tests
- Mobile Places Service & Tests
- profile.tsx
- Screenshot: Coffee Recommendations
- PR Preview Workflow Config
- PR Preview Job Env
- PR Preview Deploy Secrets
- Expo Reset Project Script
- (tabs)/_layout.tsx
- data_handoff.py
- Places F01 API Tests
- adapt_api.py
- Legacy V2 Assistant Context
- Hybrid AI Planner V4 Tests
- PR Preview Action Inputs
- Mobile Adapt Contract Tests
- PlaceCatalog
- location_metadata.py
- Upgrade V2 Integration Tests
- Main Release Action Inputs
- Mobile Travel Context Actions
- estimate_visit_duration_minutes
- Data Handoff Audit Tests
- Screenshot: In-Flight Loading
- Screenshot: Merged In-Flight State
- Main Release Job Permissions
- Mobile NPM Scripts
- V2 Assistant Context Actions
- Bảo 04 Dataset Handoff Specification (bao04-mvp-2026-11-17-v2)
- Screenshot: Cleared Empty State
- Mobile TypeScript Config
- search-sort.ts
- Main Release Build Steps
- PR Preview Workflow Steps
- Plan State Context Actions
- PythonAnywhere Deploy Script
- current_id
- Main Release Concurrency Config
- Main Release Public Env
- Update 2026-12-10 — 6-Shade Blue Palette, Flat Solid Icons, Button Re-Alignment, Full-Landscape Desktop Previews & Nested `<button>` Fix
- Main Release Test Job
- 2. Monochromatic 6-Shade Blue Palette & Flat Solid Icon System
- External Link Web Browser
- places_api.py
- Unified LLM Client Tests
- Handoff Replay Tests
- EstimateBudgetInput
- Update 2026-12-11 — Automated Itinerary Scheduling System (Master Schema & 5-Rule Biological State Machine), Database Metadata Refinement, Activity Variation, Smart Sequencing & Nightlife Scheduling
- Expo Dynamic App Config
- Solo Travelling Reverse-Chronological CHANGELOG
- Mobile CSS Module Types
- Local Plan Fallback Places
- Bao04 MVP v2 F01/F05 Dataset & Fixture Specification
- Android Sourced Demo Release Handoff (feat/android-sourced-demo)
- Overall_Testing_17_11 Testing Handoff Index
- Công cụ nạp lại CURRENT v1
- IntegrationTests
- ReviewFixesAndCSC10014Tests
- FeedbackBugReportTest
- MASTER Design System Specification
- CatalogImportTests
- run_benchmark
- 2026-12-12 — Mở rộng 115 địa điểm ngoại ô Đà Lạt (815 tổng) & Đồng bộ 5-Rule State Machine
- Bảo 04 F01 & Data Operations Guide
- 2026-12-08 Create Trip Overhaul, Search Engine & Theme Update
- import_places.py CLI Validation, JSON Merge & Remote Hot-Push
- Kết quả kiểm tra công cụ reset
- Kết quả kiểm tra F01
- AssistantPromptComposerProps
- 3. Desktop UI Refinement & Smaller Floating Toolbar
- graphify-auto-update.md

## God Nodes (most connected - your core abstractions)
1. `connect()` - 91 edges
2. `request()` - 89 edges
3. `current_user()` - 85 edges
4. `useAppTheme()` - 69 edges
5. `AppIcon()` - 64 edges
6. `APIError` - 62 edges
7. `react-native` - 56 edges
8. `to_min()` - 55 edges
9. `AdaptTests` - 54 edges
10. `TripWizardModal()` - 49 edges

## Surprising Connections (you probably didn't know these)
- `Xác nhận chạy hai lần liên tiếp` --references--> `validate_stored_option()`  [INFERRED]
  docs/testing/demo-reset-guide.md → backend/adapt_f05/handoff.py
- `4. Verification (`backend/tests/test_database_metadata.py`)` --references--> `elevation_level()`  [INFERRED]
  Updates/2026-12-11-nightlife-time-scheduling.md → backend/ai_planner.py
- `1. Làm sạch catalog gốc & Nâng cấp chống trùng (`backend/catalog_import_utils.py`, `backend/data/dalat_rich_catalog.json`)` --references--> `find_duplicate_place()`  [INFERRED]
  Updates/2026-12-12-dalat-outer-zones-and-scheduling-tags.md → backend/catalog_import_utils.py
- `Part E — Local `backend/.env` Template & Placeholder API Key Sanitization` --references--> `sanitize_api_key()`  [INFERRED]
  Updates/2026-12-11-nightlife-time-scheduling.md → backend/llm_client.py
- `3. Tích hợp `location_metadata.py`, `scheduling_state_machine.py` & Ma trận sẵn sàng 5 quy tắc` --references--> `_pick_recovery_candidate()`  [INFERRED]
  Updates/2026-12-12-dalat-outer-zones-and-scheduling-tags.md → backend/scheduling_state_machine.py

## Import Cycles
- None detected.

## Hyperedges (group relationships)
- **Bảo 04 Source Data Verification, Configuration & Readiness Pipeline (bao04-mvp-2026-11-17-v2)** — docs_api_f01_shared_data_standard_v1, docs_data_source_verify_bao04_web_verification_findings, docs_data_source_verify_bao04_applied_config_17nov, docs_task17_bao04_handoff_v2_direct_stops_and_rain_venue, docs_dataset_handoff_bao04_source_pack_v2, docs_dataset_handoff_bao04_audit_and_exporter_tooling [EXTRACTED 1.00]
- **CSC10014 Grounded Solo Motorbike Assistant Architecture & ADRs** — docs_csc10014_ai_assistant_design_reference_architecture, docs_csc10014_ai_assistant_design_knowledge_sources, docs_csc10014_ai_assistant_design_guardrails_layer, docs_csc10014_ai_assistant_design_adr_01_gemini_cascade, docs_csc10014_ai_assistant_design_adr_02_inferred_rider_anchor, docs_csc10014_ai_assistant_design_adr_03_adaptive_gmaps_mode, docs_csc10014_ai_assistant_design_adr_04_atomic_checkin_sync [EXTRACTED 1.00]
- **Deterministic Python Scheduling & Human-in-the-Loop AI Ranking Loop (F02/F05/F06)** — docs_plan_f02_nhat_handoff_plan_provider_f02, docs_adapt_f05_handoff_extend_rest_algorithm, docs_adapt_f05_handoff_rain_replacement_mechanism, docs_adapt_f05_handoff_f05_invariants_and_validator, docs_adapt_f05_handoff_ai_ranking_boundary, docs_adapt_f05_handoff_f05_f06_travel_changes_handoff, docs_plan_f02_nhat_handoff_task17_constraint_updates [EXTRACTED 1.00]
- **S01 Đà Lạt Trip Configuration and Itinerary Generation Flow** — docs_testing_s01_android_clear_inflight_after_rest_duration_card, docs_testing_s01_android_clear_inflight_after_departure_card, docs_testing_s01_android_clear_inflight_after_explore_dalat_card, docs_testing_s01_android_clear_inflight_after_for_you_card, docs_testing_s01_android_clear_inflight_after_itinerary_action_buttons [EXTRACTED 1.00]
- **Trip Setup Form Cards and Submission Flow** — docs_testing_s01_android_clear_inflight_merged_rest_duration_card, docs_testing_s01_android_clear_inflight_merged_departure_point_card, docs_testing_s01_android_clear_inflight_merged_explore_dalat_card, docs_testing_s01_android_clear_inflight_merged_for_you_recommendations_card, docs_testing_s01_android_clear_inflight_merged_itinerary_action_buttons [EXTRACTED 1.00]
- **Personalized Coffee Recommendations Set (Dành cho bạn)** — docs_testing_s01_android_coffee_for_you_section, docs_testing_s01_android_coffee_la_viet_coffee, docs_testing_s01_android_coffee_still_cafe, docs_testing_s01_android_coffee_an_cafe, docs_testing_s01_android_coffee_coffee_preference_personalization [EXTRACTED 1.00]
- **Curated Đà Lạt Highlights Card Group** — docs_testing_s01_android_nature_culture_curated_places_card, docs_testing_s01_android_nature_culture_quang_truong_lam_vien, docs_testing_s01_android_nature_culture_ga_da_lat, docs_testing_s01_android_nature_culture_chua_linh_phuoc, docs_testing_s01_android_nature_culture_doi_che_cau_dat [EXTRACTED 1.00]
- **Personalized Nature & Culture Recommendation Group** — docs_testing_s01_android_nature_culture_for_you_card, docs_testing_s01_android_nature_culture_nature_culture_preferences, docs_testing_s01_android_nature_culture_thien_vien_truc_lam, docs_testing_s01_android_nature_culture_ga_da_lat, docs_testing_s01_android_nature_culture_ho_xuan_huong [EXTRACTED 1.00]
- **Engineering Governance, Cross-Layer Sync & Changelog Workflow** — agent_rules_project_rules_market_ready_standards, agent_rules_project_rules_changelog_rule, agent_rules_project_rules_cross_layer_sync, updates_changelog_release_history, updates_2026_12_09_pr49_review_fixes_pr49_audit [EXTRACTED 1.00]
- **Overall Testing 17/11 Handoff Package** — docs_testing_overall_testing_17_11_readme_overview, docs_testing_overall_testing_17_11_doi_chieu_17_11_code_audit, docs_testing_overall_testing_17_11_geminiapi_testing_tutorial_guide, docs_testing_overall_testing_17_11_reports_detailed_report, docs_testing_overall_testing_17_11_readme_live_gemini_run_20261118 [EXTRACTED 1.00]
- **Python Requirements Cascade Chain** — backend_requirements_integration_spec, backend_requirements_dev_spec, backend_requirements_spec, requirements_root_dependencies [EXTRACTED 1.00]
- **Da Lat Itinerary Setup & Submission Flow** — docs_testing_s01_android_clear_inflight_before_rest_duration_card, docs_testing_s01_android_clear_inflight_before_starting_point_card, docs_testing_s01_android_clear_inflight_before_explore_da_lat_card, docs_testing_s01_android_clear_inflight_before_for_you_card, docs_testing_s01_android_clear_inflight_before_itinerary_cta_group [INFERRED 0.85]
- **Discovery-to-Itinerary Mobile Home Screen Flow** — docs_testing_s01_android_coffee_discovery_section, docs_testing_s01_android_coffee_for_you_section, docs_testing_s01_android_coffee_cta_create_itinerary, docs_testing_s01_android_coffee_cta_view_saved_itinerary [INFERRED 0.85]
- **Mobile Discovery-to-Itinerary User Flow** — docs_testing_s01_android_nature_culture_curated_places_card, docs_testing_s01_android_nature_culture_for_you_card, docs_testing_s01_android_nature_culture_create_itinerary_cta, docs_testing_s01_android_nature_culture_settings_button [INFERRED 0.85]
- **Multi-Destination Hybrid AI Planning, Curated Catalog & Evaluation Ecosystem** — gemini_multi_destination_architecture, updates_2026_12_08_create_trip_overhaul_budget_estimator, updates_2026_12_09_pr49_review_fixes_hybrid_ai_planner, updates_changelog_unified_700_place_catalog, eval_eval_report_csc10014_benchmark [INFERRED 0.85]
- **MVP Route Dataset & Verification Progression** — docs_testing_dataset_handoff_results_dataset_16_v1, docs_testing_dataset_handoff_results_dataset_17_v1, docs_testing_dataset_handoff_results_dataset_17_v2, docs_testing_android_release_verified_catalog [INFERRED 0.85]
- **Android Staging, Preview, and Main Release Pipeline** — docs_testing_android_release_channels_expo_update_channels, docs_testing_android_release_channels_pr_preview_workflow, docs_testing_android_release_channels_main_release_workflow, docs_testing_android_release_pythonanywhere_deployment, docs_testing_android_release_eas_apk_builds, docs_testing_android_release_arrival_confirmation_policy [INFERRED 0.95]

## Communities (133 total, 25 thin omitted)

### Community 0 - "Mobile Travel API & Trip"
Cohesion: 0.05
Nodes (87): ESSENTIAL_BUTTONS, styles, TripEssentialKind, TripWorkspaceScreen(), clearEssentials(), handleAddBooking(), handleAddChecklist(), handleAddExpense() (+79 more)

### Community 1 - "Travel V3 & Itinerary API"
Cohesion: 0.10
Nodes (68): APIError, current_user(), _request_origin(), enrich_trip(), add_item_to_day(), AddTripItemInput, apply_replan_v3(), BookingInput (+60 more)

### Community 2 - "Plan V2 Scheduling Engine"
Cohesion: 0.06
Nodes (60): _build_option(), _corridor_rest_candidates(), decide_quick_adapt(), _estimate_day_end(), _filter_corridor_ahead(), _find_anchor_coords(), _is_medical_place(), _place_open_for_slot() (+52 more)

### Community 3 - "place_catalog.py"
Cohesion: 0.10
Nodes (7): DatasetModel, OpeningHours, Place, TravelTime, CollectorReviewTests, complete_place(), SharedStandardTests

### Community 4 - "Theme Tokens & Glass UI"
Cohesion: 0.04
Nodes (68): phosphor-react-native@^3.0.6, AnimatedPressable, glassShadow(), GlassVariant, LiquidGlassCard(), LiquidGlassPressable(), PhotoTarget, ReduceTransparencyCtx (+60 more)

### Community 6 - "Mobile Adapt Client & Context"
Cohesion: 0.05
Nodes (53): describe(), describeChange(), fromItinerary(), isLiveTrip(), liveActivities(), liveDays(), LiveTrip, mapProposalResponse() (+45 more)

### Community 7 - "Trip Wizard & Date Picker"
Cohesion: 0.06
Nodes (44): PreferredStaySelection, addDaysIso(), buildMonths(), diffDaysIso(), formatDurationLabel(), formatViCompactDate(), formatViFullDate(), MAX_TRIP_DAYS (+36 more)

### Community 8 - "Adapt F05 Unit Tests"
Cohesion: 0.09
Nodes (3): AdaptTests, rank(), rank()

### Community 9 - "Mobile Home, Search & Detail"
Cohesion: 0.09
Nodes (65): ENV_LABELS, PlaceDetailScreen(), styles, GENERIC_STARTER_KEYWORDS, SEARCH_CATEGORIES, SearchCategoryId, SearchEngineScreen(), handleSelectPlace() (+57 more)

### Community 10 - "Expo, FastAPI, Gemini & Free Geo Services Stack"
Cohesion: 0.18
Nodes (7): CSC10014 AI Assistant Offline Evaluation Benchmark (60/60 Pass), Six Core Travel Platform Capabilities, Expo, FastAPI, Gemini & Free Geo Services Stack, Windows Dev & Verification Commands, Solo Travelling Workspace Guide (GEMINI.md), Mobile Expo/React Native Agent Engineering Guide, Root Python Backend Dependencies (requirements.txt)

### Community 11 - "engine.py"
Cohesion: 0.10
Nodes (14): fingerprint(), main(), AdaptEngine, validate_candidate(), prepare_proposal(), to_api_v1(), validate_stored_option(), AdaptResult (+6 more)

### Community 12 - "Mobile Expo Dependencies"
Cohesion: 0.04
Nodes (64): { defineConfig }, expoConfig, dependencies, expo-constants@~58.0.15, expo-dev-client@~58.0.21, expo-device@~58.0.5, expo-font@~58.0.11, @expo-google-fonts/be-vietnam-pro@^0.4.1 (+56 more)

### Community 13 - "Travel V3 SQLite Store"
Cohesion: 0.08
Nodes (49): complete_activity(), connect(), utc_now(), refine_catalog_file(), add_booking(), add_checklist_item(), add_expense(), _build_traveler_summary() (+41 more)

### Community 14 - "AI Assistant & F05 Handoffs"
Cohesion: 0.09
Nodes (16): ADAPT F05 Handoff & Mechanism Specification, backend/adapt_f05 Domain Engine Architecture, F05-to-F06 Proposal Persistence & travel_changes Contract, Shared Data Standard V1 (09/11/2026), Five-Level Assistance Ladder, CSC10014 AI Virtual Assistant Design & Verification, 60-Case Evaluation Benchmark (eval/run_eval.py), Four-Source Travel & Safety Knowledge Layer (+8 more)

### Community 15 - "Mobile Root Layout & Auth"
Cohesion: 0.07
Nodes (50): SplashRedirect(), boot(), styles, Layout(), SessionGuard(), ThemedRootStack(), Login(), continueGuest() (+42 more)

### Community 16 - "AI Service & Copilot Engine"
Cohesion: 0.10
Nodes (29): _call_gemini_json(), _candidate_models(), chat_with_copilot(), check_prompt_injection(), classify_intent(), design_dalat_days_with_ai(), _detect_adapt_intent(), detect_out_of_scope() (+21 more)

### Community 17 - "Source Readiness & Scenarios"
Cohesion: 0.14
Nodes (3): inputs(), SourceReadinessTests, SourceScenarioTests

### Community 18 - "AI Checks & Catalog Enrich"
Cohesion: 0.09
Nodes (16): read(), enrich_catalog(), _is_hhmm(), main(), main(), run_benchmark(), main(), main() (+8 more)

### Community 19 - "F02 Provider & Demo Routes"
Cohesion: 0.07
Nodes (22): validate_preservation(), RouteDay, demo_inputs(), CurrentSelection, load_sample(), make_catalog_provider(), load(), make_option_validator() (+14 more)

### Community 20 - "Live Gemini E2E Scripts"
Cohesion: 0.20
Nodes (33): check(), run(), app(), headers(), __init__(), payload(), rank(), response() (+25 more)

### Community 21 - "explore.tsx"
Cohesion: 0.16
Nodes (15): CATEGORY_TABS, parseSortParam(), SORT_LABELS, SORT_ORDER, SortKey, styles, buildLeafletHtml(), LeafletMapInput (+7 more)

### Community 22 - "nhat_ai_check.py"
Cohesion: 0.07
Nodes (21): GeminiRanker, failure(), RankingError, create_proposal(), build_report(), CheckFailure, git_value(), load_credentials() (+13 more)

### Community 23 - "Demo Reset & Fixture Loader"
Cohesion: 0.15
Nodes (15): _account(), checked_database(), _connect(), DemoBundle, fingerprint(), _initialize(), _insert(), load_bundle() (+7 more)

### Community 24 - "Upgrade Store & Rich Places"
Cohesion: 0.08
Nodes (28): get_ai_status(), get_chat_history(), reset_chat(), get_rich_place(), list_rich_places(), place_categories_summary(), _with_resolved_photo(), patch_checklist_item() (+20 more)

### Community 25 - "Android Release & Test Docs"
Cohesion: 0.21
Nodes (16): Dataset bao04-mvp-2026-11-16-v1 (103 Tests Pass), Dataset bao04-mvp-2026-11-17-v1 (127 Tests Pass), Dataset bao04-mvp-2026-11-17-v2 (136 Tests Pass), Bao 04 Dataset Handoff & Audit Results, Code vs TASK 17/11 Cross-Check Report, Mobile F05 Proposal Timeout Gap (adapt/api.ts), S03 Unfiltered Activity List Defect (current.tsx), Automated Test Baseline (150/152 Passed) (+8 more)

### Community 26 - "External Weather & OSRM APIs"
Cohesion: 0.11
Nodes (33): build_google_maps_dir_url(), build_google_maps_single_leg_url(), build_maps_directions_url(), build_maps_single_leg_url(), _external_network_disabled(), _extract_lat_lng(), _fallback_destination_weather(), _fallback_duration_matrix() (+25 more)

### Community 27 - "Expo App Configuration"
Cohesion: 0.05
Nodes (40): backgroundColor, backgroundImage, foregroundImage, monochromeImage, adaptiveIcon, package, predictiveBackGestureEnabled, softwareKeyboardLayoutMode (+32 more)

### Community 28 - "SQLite Auth & Password Hash"
Cohesion: 0.11
Nodes (20): connect(), demo_login(), error(), handle_validation_error(), init_auth_db(), init_sessions_db(), invalid(), login() (+12 more)

### Community 29 - "Dataset Handoff Manifest"
Cohesion: 0.05
Nodes (37): configuration_decision, basis, decided_at, owner, record, dataset_version, minimum_source_bundle, command (+29 more)

### Community 30 - "Mobile Tabs & Theme Constants"
Cohesion: 0.12
Nodes (24): AppTabs(), AppTabs(), CustomTabList(), styles, TabButton(), HintRow(), HintRowProps, styles (+16 more)

### Community 31 - "Mobile Legacy V2 API Client"
Cohesion: 0.05
Nodes (37): addJournalEntry(), addPlaceToTrip(), ChatMessage, checkinStop(), ChecklistItem, clearChatHistory(), completeOnboarding(), CorridorWeather (+29 more)

### Community 32 - "Admin Place Import Pipeline"
Cohesion: 0.22
Nodes (10): _col_letters_to_idx(), _enrich_row_with_gemini(), export_snapshot_to_json(), main(), prepare_import_batch(), read_input_rows(), read_xlsx_rows(), _resolve_photo_for_row() (+2 more)

### Community 33 - "Travel V3 AI Concierge"
Cohesion: 0.13
Nodes (24): _call_gemini_json(), _chat_replan_preview(), compute_changes(), describe(), chat_with_concierge(), _kw_score(), _compact_active_trip_context(), _default_replan_day_number() (+16 more)

### Community 34 - "Trip Tracking & Recap API"
Cohesion: 0.17
Nodes (21): owned(), checkin_stop_and_sync(), CheckinInput, create_journal_entry(), _day_waypoints(), get_map_data(), get_trip_recap(), _infer_phase() (+13 more)

### Community 35 - "Unified Structured LLM Client"
Cohesion: 0.13
Nodes (23): active_ai_config_summary(), build_openai_chat_payload(), build_openai_responses_payload(), _call_gemini_json(), _call_openai_json(), call_structured_json(), extract_responses_api_text(), _extract_safe_http_error() (+15 more)

### Community 38 - "Glass Panel & Itinerary UI"
Cohesion: 0.08
Nodes (27): expo-blur@~58.0.6, expo-glass-effect@~58.0.5, palette, paneOpacity, glassInset, GlassPanel(), Kind, PhotoTarget (+19 more)

### Community 39 - "Adapt F05 Catalog & Models"
Cohesion: 0.12
Nodes (11): Catalog, checked_buffer(), clock(), minutes(), active(), travel_to(), try_candidate(), validate_snapshot() (+3 more)

### Community 40 - "ai_planner.py"
Cohesion: 0.09
Nodes (40): build_planner_shortlist(), _rank(), celestial_pin_window(), classify_activity_archetype(), classify_duration_profile(), classify_exertion_level(), curate_itinerary_with_ai(), elevation_level() (+32 more)

### Community 41 - "Glass Scene & Travel UI"
Cohesion: 0.10
Nodes (12): expo-status-bar@~58.0.5, GlassScene(), Action(), edge, Header(), Page(), photoFor(), PlaceChoice() (+4 more)

### Community 42 - "Catalog Import Validation Utils"
Cohesion: 0.21
Nodes (19): _extract_gmaps_place_id(), find_duplicate_place(), haversine_km(), infer_area_from_coords(), _infer_best_times(), _infer_environment(), _infer_interests(), _infer_road_difficulty() (+11 more)

### Community 43 - "assistant.tsx"
Cohesion: 0.07
Nodes (47): AssistantConciergeScreen(), decidePreview(), handleClear(), handleOpenGeneratedTrip(), handleSend(), openWizardWithPrefill(), renderRichCard(), showToast() (+39 more)

### Community 44 - "Animated Splash & Reanimated"
Cohesion: 0.10
Nodes (15): expo-splash-screen@~58.0.14, react-native-worklets@0.13.0, AnimatedIcon(), AnimatedSplashOverlay(), glowKeyframe, keyframe, logoKeyframe, styles (+7 more)

### Community 45 - "Mobile Search History Service"
Cohesion: 0.17
Nodes (24): handleClearAllHistory(), handleHistoryPress(), handleOpenMapWithQuery(), handleRemoveHistory(), saveQueryText(), clearSearchHistory(), compactEntry(), deleteSearchHistoryEntry() (+16 more)

### Community 46 - "Legacy V2 Plan Builder Modal"
Cohesion: 0.12
Nodes (17): avgPlacePrice(), createStyles(), formatShortDate(), PlanBuilderModal(), handleConfirm(), handleEditMutation(), handleGenerateDraft(), handleOpenSwap() (+9 more)

### Community 47 - "to_min"
Cohesion: 0.11
Nodes (8): analyze_traveler_profile_context(), to_min(), DatabaseMetadataSchedulingTests, _non_milestone_items(), SmartSchedulingTests, catalog_by_id(), load_curated_places(), _normalize_place()

### Community 48 - "generate_realistic_trip"
Cohesion: 0.09
Nodes (29): avg_price(), _build_corridor_leg_milestones(), _is_ev(), _is_fuel(), _is_rest(), _score_corridor(), _build_slot_schedule(), _flush_due_milestones() (+21 more)

### Community 50 - "planner_engine.py"
Cohesion: 0.06
Nodes (55): budget_quantities(), _day_allows_nightlife_bar(), _day_visit_time_penalty(), detect_replan_preferences(), _enforce_activity_variation_in_staged_days(), _enforce_max_one_bar_per_night_in_staged_days(), _bars_on(), _find_bar_free_night() (+47 more)

### Community 51 - "F02 & F05 Constraint Tests"
Cohesion: 0.14
Nodes (4): AdaptConstraintTests, CountingRanker, hours(), PlanConstraintTests

### Community 52 - "Gemini Ranking Error Tests"
Cohesion: 0.29
Nodes (5): envelope(), GeminiRankingErrorTests, opener(), opener(), response()

### Community 53 - "F01 Auth Integration Harness"
Cohesion: 0.12
Nodes (7): auth_snapshot(), create_integration_app(), local_auth(), main(), extract_release(), main(), main()

### Community 54 - "itinerary_api.py"
Cohesion: 0.15
Nodes (10): initialize(), ChatInput, import_social_review(), send_chat(), SocialImportInput, mock_plan(), load_itinerary(), new_id() (+2 more)

### Community 55 - "assistant-composer-utils.ts"
Cohesion: 0.11
Nodes (24): canClusterMessages(), ComposerKeyEventLike, ComposerSafeAreaEdge, formatChatTimestamp(), getComposerSafeAreaEdges(), getKeyboardAvoidingBehavior(), getMessageGroupMeta(), GroupableChatMessage (+16 more)

### Community 56 - "V2 Plan Builder Helpers"
Cohesion: 0.15
Nodes (13): addDaysFromIso(), addDaysIso(), DEFAULT_ORIGIN, INTEREST_OPTIONS, PACE_OPTIONS, shuffleWithSeed(), CustomStayInput, DalatPrepTip (+5 more)

### Community 57 - "scheduling_state_machine.py"
Cohesion: 0.15
Nodes (21): apply_carryover_to_day_frame(), audit_scheduled_day(), enforce_day_state_machine(), _prospective_start(), _ensure_meta(), evaluate_day_carryover(), is_heavy_energy_drain(), _is_return_to_stay_title() (+13 more)

### Community 58 - "Screenshot: Nature & Culture"
Cohesion: 0.20
Nodes (13): Chùa Linh Phước (Trại Mát · Khảm sành, tham quan văn hóa), Tạo hành trình của tôi (Create My Itinerary) CTA Button, Curated Đà Lạt Places Card, Đồi chè Cầu Đất (Cầu Đất · Đồi chè xanh và không khí trong lành), Dành cho bạn (For You) Personalized Recommendations Card, Ga Đà Lạt (Trại Mát · Kiến trúc cổ, chụp ảnh), Hồ Xuân Hương (Nature Match), Nature & Culture Traveler Interest Profile (+5 more)

### Community 60 - "Mobile Places Service & Tests"
Cohesion: 0.14
Nodes (15): fetchRecommendations(), Interest, INTERESTS, isRecord(), isResponse(), PlaceRecommendation, RecommendationsError, RecommendationsResponse (+7 more)

### Community 61 - "profile.tsx"
Cohesion: 0.08
Nodes (30): BUDGET_CHOICES, FITNESS_CHOICES, GROUP_CHOICES, HOME_CITY_CHIPS, normalizeStyles(), OnboardingScreen(), handleFinish(), PACE_CHOICES (+22 more)

### Community 62 - "Screenshot: Coffee Recommendations"
Cohesion: 0.23
Nodes (11): An Cafe, Create Itinerary Primary CTA (Tạo hành trình của tôi), View Saved Itinerary Secondary CTA (Xem lịch đã lưu), Curated Place Discovery Card (Khám phá địa điểm), Personalized Recommendations Card (Dành cho bạn), K'Ho Coffee, Là Việt Coffee — Nguyễn Công Trứ, Coffee Preference Discovery Screen (Android S01 Test Screenshot) (+3 more)

### Community 63 - "PR Preview Workflow Config"
Cohesion: 0.15
Nodes (12): concurrency, cancel-in-progress, group, jobs, name, on, pull_request, permissions (+4 more)

### Community 64 - "PR Preview Job Env"
Cohesion: 0.15
Nodes (13): run, APP_VARIANT, CI, EXPO_NO_TELEMETRY, EXPO_PUBLIC_ADAPT_MOCK_ENABLED, EXPO_PUBLIC_SOURCED_DEMO, preview, defaults (+5 more)

### Community 65 - "PR Preview Deploy Secrets"
Cohesion: 0.15
Nodes (13): APK_URL, BASE_SHA, EXPO_TOKEN, GH_TOKEN, HEAD_SHA, MAIN_API_URL, NODE_OPTIONS, PR_NUMBER (+5 more)

### Community 66 - "Expo Reset Project Script"
Cohesion: 0.15
Nodes (8): exampleAssets, exampleDirPath, fs, oldDirs, path, readline, rl, root

### Community 67 - "(tabs)/_layout.tsx"
Cohesion: 0.09
Nodes (27): styles, TAB_META, TabBarProps, DestinationInsightsCarousel(), goToSlide(), handleTouchEnd(), stepSlide(), styles (+19 more)

### Community 68 - "data_handoff.py"
Cohesion: 0.16
Nodes (22): audit(), clock(), load_mock(), minutes(), mock_case(), mock_snapshot(), require(), simulate_path() (+14 more)

### Community 70 - "adapt_api.py"
Cohesion: 0.15
Nodes (8): decide(), validator(), DecisionInput, propose(), RainRequest, RestRequest, apply_days(), ADAPT F05 - kết quả kiểm tra 10/11/2026

### Community 71 - "Legacy V2 Assistant Context"
Cohesion: 0.23
Nodes (11): AssistantProvider(), Ctx, readStoredStay(), StoredStay, useAssistant(), writeStoredStay(), EnrichedTrip, getCurrentEnriched() (+3 more)

### Community 73 - "PR Preview Action Inputs"
Cohesion: 0.18
Nodes (11): with, cache, cache-dependency-path, eas-version, fetch-depth, node-version, packager, persist-credentials (+3 more)

### Community 74 - "Mobile Adapt Contract Tests"
Cohesion: 0.18
Nodes (6): adapter, dir, mockTrip, model, require, ts

### Community 75 - "PlaceCatalog"
Cohesion: 0.10
Nodes (10): PlaceCatalog, get_catalog(), recommendations(), main(), DataIntegrityTests, FixtureTests, leg(), place() (+2 more)

### Community 76 - "location_metadata.py"
Cohesion: 0.08
Nodes (35): _clamp(), derive_location_metadata(), _haversine_km(), _infer_alcohol_served(), _infer_best_time_tags(), _infer_celestial_and_time_tags(), _infer_dalat_zone_id(), _infer_duration_bounds() (+27 more)

### Community 78 - "Main Release Action Inputs"
Cohesion: 0.20
Nodes (10): with, cache, cache-dependency-path, eas-version, fetch-depth, node-version, packager, persist-credentials (+2 more)

### Community 80 - "estimate_visit_duration_minutes"
Cohesion: 0.16
Nodes (14): estimate_visit_duration_minutes(), _assign_pinned_places_to_days(), _day_pin_cap(), _day_pin_minutes(), _day_score(), _cluster_pinned_places_by_proximity(), _cluster_sort_key(), _constraint_priority() (+6 more)

### Community 82 - "Screenshot: In-Flight Loading"
Cohesion: 0.36
Nodes (8): Section 05 · Khám phá Đà Lạt Info Card, Personalized Recommendations Card (Dành cho bạn), In-Flight Recommendations Loading State (Đang tải gợi ý...), Itinerary Action Buttons (Tạo hành trình của tôi & Xem lịch đã lưu), Rest Duration Input Card (Nhập số phút nghỉ), Android Itinerary Setup Screen (In-Flight Recommendations State), Floating Settings Gear Overlay Button, Section 04 · Điểm xuất phát Card (Locked TP. Hồ Chí Minh)

### Community 83 - "Screenshot: Merged In-Flight State"
Cohesion: 0.39
Nodes (8): Step 04 Departure Point Card (TP. Ho Chi Minh), Step 05 Explore Da Lat Overview Card, Floating Top-Right Settings Button, For You Recommendations Card (Danh cho ban), Itinerary Generation and Saved Schedule CTAs, Matched Count vs Empty Suggestions UI State, Rest Duration Input Card (120 phut / 60), Clear In-Flight Merged Trip Setup UI Screenshot

### Community 84 - "Main Release Job Permissions"
Cohesion: 0.22
Nodes (9): release, permissions, contents, environment, if, needs, permissions, runs-on (+1 more)

### Community 85 - "Mobile NPM Scripts"
Cohesion: 0.22
Nodes (9): scripts, android, ios, lint, reset-project, start, test:f01, test:f01:integration (+1 more)

### Community 87 - "Bảo 04 Dataset Handoff Specification (bao04-mvp-2026-11-17-v2)"
Cohesion: 0.18
Nodes (15): Applied Source Route Configuration (17/11/2026), Venue Direct Verification Scripts & Provenance Template, Data Source Verification Guide (Bảo 04, 17/11/2026), Web Source Verification Findings & Hour Conflicts, Offline Audit, F05 Replay & Safe Source Bundle Exporter, Bảo 04 Dataset Handoff Specification (bao04-mvp-2026-11-17-v2), Reviewed Minimum Source Pack (REVIEW_ONLY), Cross-Team Data Integration Responsibilities (+7 more)

### Community 88 - "Screenshot: Cleared Empty State"
Cohesion: 0.46
Nodes (7): Step 04 Locked Departure Origin Card (TP. Hồ Chí Minh), Step 05 Explore Đà Lạt Overview Card, Dành cho bạn Personalized Recommendations Post-Clear Empty State, Primary Generate and Secondary Saved Itinerary Action Buttons, Rest Duration Preset and Custom Minutes Input Card, S01 Android Trip Planner Screen (Post-Clear In-Flight Screenshot), Floating Top-Right Settings Gear Button

### Community 89 - "Mobile TypeScript Config"
Cohesion: 0.25
Nodes (7): compilerOptions, paths, strict, extends, include, @/assets/*, expo/tsconfig.base

### Community 90 - "search-sort.ts"
Cohesion: 0.20
Nodes (15): ApiSortParam, computeRelevanceScore(), fromApiSortParam(), getEffectiveDistance(), getEffectiveMaxPrice(), getEffectiveMinPrice(), getSortOptionMeta(), SEARCH_SORT_OPTIONS (+7 more)

### Community 91 - "Main Release Build Steps"
Cohesion: 0.20
Nodes (12): APK_RUNTIME, APK_URL, GH_TOKEN, steps, env, id, if, name (+4 more)

### Community 92 - "PR Preview Workflow Steps"
Cohesion: 0.29
Nodes (7): steps, id, if, name, run, uses, working-directory

### Community 94 - "PythonAnywhere Deploy Script"
Cohesion: 0.47
Nodes (3): check_health(), main(), wait_for_release()

### Community 95 - "current_id"
Cohesion: 0.18
Nodes (9): check_selection(), close_sample(), get_current(), current_id(), geocode_place(), get_checklist(), get_corridor_weather(), get_current_enriched() (+1 more)

### Community 96 - "Main Release Concurrency Config"
Cohesion: 0.18
Nodes (10): concurrency, cancel-in-progress, group, jobs, name, on, push, workflow_dispatch (+2 more)

### Community 97 - "Main Release Public Env"
Cohesion: 0.33
Nodes (6): CI, EXPO_NO_TELEMETRY, EXPO_PUBLIC_ADAPT_MOCK_ENABLED, EXPO_PUBLIC_API_URL, EXPO_PUBLIC_SOURCED_DEMO, env

### Community 98 - "Update 2026-12-10 — 6-Shade Blue Palette, Flat Solid Icons, Button Re-Alignment, Full-Landscape Desktop Previews & Nested `<button>` Fix"
Cohesion: 0.14
Nodes (13): 0. Comprehensive App Feedback & Bug Report Resolution (Points 1–10), 1. User Authentication, Mandatory Onboarding & Global Auto-Fill (Points 2 & 3), 2. Full-Landscape High-Resolution Preview Images on Desktop UI, 2. UI/UX & Itinerary Presentation (Points 1, 5, 6 & 7), 4. Nested `<button>` DOM Nesting Fix, 4. Technical Audit & Verification (Point 10), 5. Verification, Changes Implemented (+5 more)

### Community 99 - "Main Release Test Job"
Cohesion: 0.40
Nodes (5): PYTHONUTF8, test, env, if, runs-on

### Community 100 - "2. Monochromatic 6-Shade Blue Palette & Flat Solid Icon System"
Cohesion: 0.17
Nodes (12): 10-Second Auto-Swiping Destination Info & Fun Facts (`destination-insights.ts`, `destination-insights.test.mjs`, `DestinationInsightsCarousel.tsx`, `index.tsx`), 2. Monochromatic 6-Shade Blue Palette & Flat Solid Icon System, Aesthetic Handwritten Destination Hero Header & Extended Mist Veil (`package.json`, `_layout.tsx`, `tokens.ts`, `highland.ts`, `global.css`, `DynamicDestinationBackdrop.tsx`, `index.tsx`, `theme-contrast.test.mjs`), Comfortable Line Spacing & Vertical Rhythm (`global.css`, `themed-text.tsx`, `travel-primitives.tsx`, `PlaceCardV3.tsx`, `AssistantPromptComposer.tsx`, `index.tsx`, `trip.tsx`, `assistant.tsx`, `profile.tsx`, `place/[id].tsx`, `search.tsx`), Exact 6-Shade Palette Mapping (`mobile/src/theme/tokens.ts`, `mobile/src/global.css`, `mobile/src/constants/theme.ts`, `mobile/src/components/themed-text.tsx`), Flat Solid Icon System & Control Scale (`mobile/src/utils/icon-style.ts`, `mobile/src/components/ui/AppIcon.tsx`, `mobile/tests/icon-style.test.mjs`), Khám Phá Header Cleanup (`mobile/src/app/(tabs)/index.tsx`), Navigation & Hồ Sơ Restructure (`mobile/src/app/(tabs)/_layout.tsx`, `mobile/src/app/(tabs)/profile.tsx`, `mobile/src/components/v2/SocialImportModal.tsx`) (+4 more)

### Community 101 - "External Link Web Browser"
Cohesion: 0.40
Nodes (3): expo-web-browser@~58.1.0, Props, expo-web-browser

### Community 102 - "places_api.py"
Cohesion: 0.10
Nodes (10): validate_photo_bytes(), admin_export_overrides(), admin_import_places(), AdminImportRequest, authenticate(), get_place_photo(), Recommendation, Recommendations (+2 more)

### Community 106 - "Update 2026-12-11 — Automated Itinerary Scheduling System (Master Schema & 5-Rule Biological State Machine), Database Metadata Refinement, Activity Variation, Smart Sequencing & Nightlife Scheduling"
Cohesion: 0.17
Nodes (11): 2. Data Refinement Pipeline Across All 701 Curated Places (`backend/scripts/refine_catalog_metadata.py`, `backend/data/dalat_rich_catalog.json`), 3. Biological Rhythms, Anti-Monotony Scoring & Standard Meal Windows (`backend/planner_engine.py`), 3. Verification (`backend/tests/test_smart_scheduling.py`), 4. Verification (`backend/tests/test_database_metadata.py`), 4. Verification (`backend/tests/test_smart_scheduling.py`), Part A — Context-Aware Nightlife Time Scheduling (Late-Evening Cocktail Bars & Max 1 Bar Per Night), Part B — Smart Sequencing of Adjacent Locations (4-Factor Holistic Optimization), Part C — Activity Variation & Human Biological Rhythms (Pacing) (+3 more)

### Community 107 - "Expo Dynamic App Config"
Cohesion: 0.50
Nodes (3): { withAndroidManifest }, expo@~58.0.26, expo

### Community 108 - "Solo Travelling Reverse-Chronological CHANGELOG"
Cohesion: 0.29
Nodes (7): Dedicated /search Engine & Persistent Search History, Hybrid AI Planner (gpt-6.2-sol), Corridor Stops & ADAPT Upgrade, Windows 1-Click Launcher (start-app.bat) Network & Health Hardening, 2026-12-09 PR #49 Review Fixes & Reliability Hardening, TP.HCM ⇄ Đà Lạt Corridor Batch 1 & 2 (+218 Stops), Solo Travelling Reverse-Chronological CHANGELOG, Unified 700-Place Curated Catalog & Granular Service Tags

### Community 114 - "Bao04 MVP v2 F01/F05 Dataset & Fixture Specification"
Cohesion: 0.25
Nodes (11): Dataset Sources & Open-Data Attributions (OSM ODbL, Photon, Valhalla), Bao04 MVP v2 F01/F05 Dataset & Fixture Specification, Offline Validation, Handoff Audit & F05 Replay Scripts, Backend Dev Requirements (backend/requirements-dev.txt), Backend Integration Requirements (backend/requirements-integration.txt), Backend Requirements Pointer (backend/requirements.txt), Expo Web Localhost & EXPO_WEB_ORIGINS Configuration, Mobile App Setup & Expo Web CORS Guide (+3 more)

### Community 115 - "Android Sourced Demo Release Handoff (feat/android-sourced-demo)"
Cohesion: 0.35
Nodes (8): alwaysdata User Program Hosting Option, Android Release Channels & CI/CD Delivery Guide, Android PR Preview Workflow (android-preview), EAS Android Demo APK Builds (@dori3009s-team), Android Sourced Demo Release Handoff (feat/android-sourced-demo), PythonAnywhere Free Staging Backend (dangdao2007.pythonanywhere.com), Nov 23 Local & Web-Mobile Verification (180 Backend / 17 F03 / 19 Mobile), Bundled Android VERIFIED Data Catalog (backend/data/android/)

### Community 116 - "Overall_Testing_17_11 Testing Handoff Index"
Cohesion: 0.31
Nodes (9): Manual Uvicorn Swagger API Replay Guide, Integrated Backend Live Gemini Verification Report (18/11/2026), 6/6 Integrated Gemini Pass Results (gemini-3.1-flash-lite), Backend Default Mock Wiring Gap (main.py & adapt_api.py), Real Gemini T01-T15 Testing Tutorial, T01-T15 Acceptance Scenario Matrix, Live Gemini T01-T15 Run (20261118T044352245175Z), Overall_Testing_17_11 Testing Handoff Index (+1 more)

### Community 117 - "Công cụ nạp lại CURRENT v1"
Cohesion: 0.20
Nodes (9): Chuẩn bị một lần, Chọn file hoặc tài khoản thử khác, Chọn số ngày và ca thử, Công cụ nạp lại CURRENT v1, Kết nối với backend thử, Mốc công việc và phạm vi kết quả, Một lệnh nạp lịch demo bốn ngày, Những dữ liệu được reset (+1 more)

### Community 119 - "ReviewFixesAndCSC10014Tests"
Cohesion: 0.22
Nodes (3): headers_or(), ReviewFixesAndCSC10014Tests, _to_min()

### Community 121 - "MASTER Design System Specification"
Cohesion: 0.29
Nodes (5): MASTER Design System Specification, Three-Layer Design Token Architecture (Primitive → Semantic → Component), Triple-Voice Travel Editorial Typography & Reanimated Motion Spec, PR #48 AI Assistant Keyboard-Safe Composer, Multi-Destination Commercial Platform v3 Milestone

### Community 123 - "run_benchmark"
Cohesion: 0.29
Nodes (3): run_benchmark(), _to_min(), write_report()

### Community 124 - "2026-12-12 — Mở rộng 115 địa điểm ngoại ô Đà Lạt (815 tổng) & Đồng bộ 5-Rule State Machine"
Cohesion: 0.29
Nodes (6): 1. Làm sạch catalog gốc & Nâng cấp chống trùng (`backend/catalog_import_utils.py`, `backend/data/dalat_rich_catalog.json`), 2026-12-12 — Mở rộng 115 địa điểm ngoại ô Đà Lạt (815 tổng) & Đồng bộ 5-Rule State Machine, 2. Bổ sung 115 địa điểm ngoại ô Đà Lạt đã xác minh + Ảnh thật 560px, 3. Tích hợp `location_metadata.py`, `scheduling_state_machine.py` & Ma trận sẵn sàng 5 quy tắc, 4. Đồng bộ API, Mobile & Kết quả kiểm thử, Tóm tắt

### Community 125 - "Bảo 04 F01 & Data Operations Guide"
Cohesion: 0.60
Nodes (6): F01 Session Authentication Integration (places_api.authenticate), F01 Places Recommendations API Contract, S01 TypeScript Client Contract (mobile/src/services/places.ts), Temporary SQLite F01 Auth Demo Harness (run_f01_demo.py), Bảo 04 F01 & Data Operations Guide, F01 Places Recommendations PR Draft (09/11/2026)

### Community 126 - "2026-12-08 Create Trip Overhaul, Search Engine & Theme Update"
Cohesion: 0.53
Nodes (4): Dynamic AI Cost Preview & POST /api/v3/trips/estimate-budget, 2026-12-08 Create Trip Overhaul, Search Engine & Theme Update, PreferredLocationPickerModal (Curated Stays, OSM & Must-Visit Places), TravelDateRangeModal (Traveloka-Style 12-Month Calendar)

### Community 127 - "import_places.py CLI Validation, JSON Merge & Remote Hot-Push"
Cohesion: 0.50
Nodes (4): places_import_template.csv Schema (Core & Advanced Columns), Manual Google Maps Place Import Template Guide, import_places.py CLI Validation, JSON Merge & Remote Hot-Push, Dynamic Catalog Import Toolkit & SQLite Overrides

### Community 128 - "Kết quả kiểm tra công cụ reset"
Cohesion: 0.40
Nodes (4): Các bài kiểm thử đã chạy, Giới hạn và bàn giao, Hai lần chạy liên tiếp, Kết quả kiểm tra công cụ reset

### Community 129 - "Kết quả kiểm tra F01"
Cohesion: 0.40
Nodes (4): Còn phải xác minh, Kiểm tra đã chạy, Kết quả kiểm tra F01, Kỳ vọng của dữ liệu MOCK đã đối chiếu

### Community 131 - "3. Desktop UI Refinement & Smaller Floating Toolbar"
Cohesion: 0.50
Nodes (4): 3. Desktop UI Refinement & Smaller Floating Toolbar, Compact Floating Desktop Toolbar (`mobile/src/app/(tabs)/_layout.tsx`), Responsive Core (`mobile/src/utils/responsive.ts`, `mobile/src/hooks/use-desktop-layout.ts`, `mobile/tests/responsive.test.mjs`), Screen-by-Screen Desktop Refinements

## Knowledge Gaps
- **21 isolated node(s):** `expo/tsconfig.base`, `Dataset Sources & Open-Data Attributions (OSM ODbL, Photon, Valhalla)`, `Offline Validation, Handoff Audit & F05 Replay Scripts`, `Backend Integration Requirements (backend/requirements-integration.txt)`, `Cross-Team Data Integration Responsibilities` (+16 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 996 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **25 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `TripWizardModal()` connect `Trip Wizard & Date Picker` to `Mobile Travel API & Trip`, `Update 2026-12-10 — 6-Shade Blue Palette, Flat Solid Icons, Button Re-Alignment, Full-Landscape Desktop Previews & Nested `<button>` Fix`, `Mobile Home, Search & Detail`, `assistant.tsx`, `estimate_visit_duration_minutes`, `explore.tsx`, `profile.tsx`?**
  _High betweenness centrality (0.233) - this node is a cross-community bridge._
- **What connects `expo/tsconfig.base`, `Dataset Sources & Open-Data Attributions (OSM ODbL, Photon, Valhalla)`, `Offline Validation, Handoff Audit & F05 Replay Scripts` to the rest of the system?**
  _21 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `Mobile Travel API & Trip` be split into smaller, more focused modules?**
  _Cohesion score 0.05095839177185601 - nodes in this community are weakly interconnected._
- **Why does `Missing Desired Locations Bug Fix (`backend/planner_engine.py`, `backend/travel_api.py`, `mobile/src/services/travel-api.ts`, `mobile/src/components/travel/TripWizardModal.tsx`)` connect `estimate_visit_duration_minutes` to `ai_planner.py`, `planner_engine.py`, `Trip Wizard & Date Picker`?**
  _High betweenness centrality (0.232) - this node is a cross-community bridge._
- **Should `Travel V3 & Itinerary API` be split into smaller, more focused modules?**
  _Cohesion score 0.09971988795518208 - nodes in this community are weakly interconnected._
- **Why does `curate_itinerary_with_ai()` connect `ai_planner.py` to `Unified Structured LLM Client`, `estimate_visit_duration_minutes`, `generate_realistic_trip`, `AI Checks & Catalog Enrich`, `scheduling_state_machine.py`?**
  _High betweenness centrality (0.154) - this node is a cross-community bridge._
- **Should `Plan V2 Scheduling Engine` be split into smaller, more focused modules?**
  _Cohesion score 0.05994051704415466 - nodes in this community are weakly interconnected._