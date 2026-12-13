# Graph Report - solo-travelling-assistant  (2026-12-13)

## Corpus Check
- 333 files · ~627,432 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 25 file(s) not represented in the graph (top: .xml 11, (none) 4, .example 2)

## Summary
- 3688 nodes · 10685 edges · 151 communities (117 shown, 34 thin omitted)
- Extraction: 96% EXTRACTED · 4% INFERRED · 0% AMBIGUOUS · INFERRED: 479 edges (avg confidence: 0.91)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `0b9a4bb7`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- nhat_ai_check.py
- Theme Tokens & Glass UI
- FastAPI Entry & Hosting
- Travel V3 & Itinerary API
- json
- Mobile Travel API & Trip
- AdaptError
- Mobile Home, Search & Detail
- Plan V2 Scheduling Engine
- connect
- travel_store.py
- ai_planner.py
- planner_engine.py
- Adapt F05 Unit Tests
- Trip Wizard & Date Picker
- Glass Panel & Itinerary UI
- Theme Tokens & Glass UI
- inputs
- AI Service & Copilot Engine
- AI Checks & Catalog Enrich
- Travel V3 AI Concierge
- external_services.py
- Expo App Configuration
- to_min()
- Dataset Handoff Manifest
- login.tsx
- request
- scheduling_state_machine.py
- Mobile Tabs & Theme Constants
- itinerary_api.py
- Mobile Root Layout & Auth
- Plan F03 & F06 Tests
- Live Gemini E2E Scripts
- model.ts
- AI Assistant & F05 Handoffs
- Catalog Import Validation Utils
- chat-markdown.ts
- dependencies
- adapt/context.tsx
- Admin Place Import Pipeline
- F02 & F05 Constraint Tests
- package.json
- Mobile Search History Service
- PreferredLocationPickerModal
- auth.py
- test_demo_reset.py
- search-sort.ts
- Bảo 04 Dataset Handoff Specification (bao04-mvp-2026-11-17-v2)
- Android Release Backend Tests
- Android Release & Test Docs
- assistant-composer-utils.ts
- Mobile Places Service & Tests
- _materialize_ai_trip_days
- plan/api.ts
- SequentialVideoBackdrop.tsx
- forgot-password.tsx
- Update 2026-12-10 — 6-Shade Blue Palette, Flat Solid Icons, Button Re-Alignment, Full-Landscape Desktop Previews & Nested `<button>` Fix
- responsive.ts
- json
- Update 2026-12-12 — Rename Trip Feature, Linear Plan Display, AI Chatbot Markdown Fix, Password Recovery & Unified Flat Blue UI
- ref_node_assert
- itinerary-groups.ts
- GeminiRankingErrorTests
- DestinationInsightsCarousel
- Solo Travelling Reverse-Chronological CHANGELOG
- travel/context.tsx
- Bảo 04 F01 & Data Operations Guide
- Screenshot: Nature & Culture
- trip-schedule-calc.ts
- Animated Splash & Reanimated
- Expo, FastAPI, Gemini & Free Geo Services Stack
- Screenshot: Coffee Recommendations
- PR Preview Workflow Config
- PR Preview Job Env
- PR Preview Deploy Secrets
- adapt.contract.test.mjs
- Expo Reset Project Script
- ref_node_test
- create_app
- Hybrid AI Planner V4 Tests
- Places F01 API Tests
- Android Sourced Demo Release Handoff (feat/android-sourced-demo)
- Main Release Build Steps
- check_f01_auth.py
- 2. Monochromatic 6-Shade Blue Palette & Flat Solid Icon System
- optimize_day_route
- Travel V3 Commercial Tests
- Overall_Testing_17_11 Testing Handoff Index
- Main Release Concurrency Config
- PR Preview Action Inputs
- trip-title.test.mjs
- places_api.py
- Main Release Action Inputs
- Mobile Expo Dependencies
- Mobile Travel Context Actions
- Công cụ nạp lại CURRENT v1
- Data Handoff Audit Tests
- with
- math
- Upgrade V2 Integration Tests
- Solo Travelling Assistant Project README
- Screenshot: In-Flight Loading
- Screenshot: Merged In-Flight State
- Main Release Job Permissions
- Mobile NPM Scripts
- verify-and-build
- V2 Assistant Context Actions
- 1. Summary of Changes
- SharedStandardTests
- FeedbackBugReportTest
- AdaptContextValue
- Screenshot: Cleared Empty State
- Mobile TypeScript Config
- UxFeedbackV2Tests
- SourceScenarioTests
- deploy
- PR Preview Workflow Steps
- 2026-12-08 Create Trip Overhaul, Search Engine & Theme Update
- 2026-12-12 — Thiết lập tự động deploy bản Web lên Cloudflare Workers
- Plan State Context Actions
- 2026-12-12 — Mở rộng 115 địa điểm ngoại ô Đà Lạt (815 tổng) & Đồng bộ 5-Rule State Machine
- steps
- DataIntegrityTests
- Main Release Public Env
- smoke_sqlite.py
- Kết quả kiểm tra công cụ reset
- Kết quả kiểm tra F01
- Main Release Test Job
- External Link Web Browser
- Unified LLM Client Tests
- Handoff Replay Tests
- Expo Dynamic App Config
- AssistantPromptComposerProps
- Mobile CSS Module Types
- Local Plan Fallback Places
- on
- graphify-auto-update.md
- validate_location_metadata
- Mobile Expo Dependencies
- TripWriteConflict
- concurrency
- expo-blur
- expo-linking@~58.0.17
- expo-system-ui
- @expo/ui@~58.0.29
- expo-updates@~58.0.22
- @expo/vector-icons@^15.1.1
- react-native-gesture-handler@~3.3.0

## God Nodes (most connected - your core abstractions)
1. `request()` - 95 edges
2. `connect()` - 94 edges
3. `current_user()` - 85 edges
4. `AppIcon()` - 73 edges
5. `useAppTheme()` - 70 edges
6. `APIError` - 62 edges
7. `react-native` - 61 edges
8. `to_min()` - 59 edges
9. `AdaptTests` - 54 edges
10. `TripWizardModal()` - 53 edges

## Surprising Connections (you probably didn't know these)
- `4. Verification (`backend/tests/test_database_metadata.py`)` --references--> `elevation_level()`  [INFERRED]
  Updates/2026-12-11-nightlife-time-scheduling.md → backend/ai_planner.py
- `1. Tự động tính "Giờ đến dự kiến" & "Giờ về dự kiến" từ dữ liệu đầu vào` --references--> `TripWizardModal()`  [INFERRED]
  Updates/2026-12-13-ba-ux-logic-upgrades.md → mobile/src/components/travel/TripWizardModal.tsx
- `Part E — Local `backend/.env` Template & Placeholder API Key Sanitization` --references--> `sanitize_api_key()`  [INFERRED]
  Updates/2026-12-11-nightlife-time-scheduling.md → backend/llm_client.py
- `3. Tích hợp `location_metadata.py`, `scheduling_state_machine.py` & Ma trận sẵn sàng 5 quy tắc` --references--> `_pick_recovery_candidate()`  [INFERRED]
  Updates/2026-12-12-dalat-outer-zones-and-scheduling-tags.md → backend/scheduling_state_machine.py
- `1. Làm sạch catalog gốc & Nâng cấp chống trùng (`backend/catalog_import_utils.py`, `backend/data/dalat_rich_catalog.json`)` --references--> `find_duplicate_place()`  [INFERRED]
  Updates/2026-12-12-dalat-outer-zones-and-scheduling-tags.md → backend/catalog_import_utils.py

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

## Communities (151 total, 34 thin omitted)

### Community 0 - "nhat_ai_check.py"
Cohesion: 0.08
Nodes (18): RankingError, build_report(), CheckFailure, git_value(), load_credentials(), main(), ObservedRanker, planned_snapshot() (+10 more)

### Community 1 - "Theme Tokens & Glass UI"
Cohesion: 0.05
Nodes (58): AnimatedPressable, glassShadow(), GlassVariant, LiquidGlassCard(), LiquidGlassPressable(), PhotoTarget, ReduceTransparencyCtx, styles (+50 more)

### Community 2 - "FastAPI Entry & Hosting"
Cohesion: 0.09
Nodes (3): AuthF01IntegrationTests, CollectorReviewTests, CheckFailed

### Community 3 - "Travel V3 & Itinerary API"
Cohesion: 0.08
Nodes (75): APIError, current_user(), _request_origin(), add_item_to_day(), AddTripItemInput, apply_replan_v3(), BookingInput, ChecklistAddInput (+67 more)

### Community 4 - "json"
Cohesion: 0.08
Nodes (28): audit(), clock(), load_mock(), minutes(), mock_case(), mock_snapshot(), read(), require() (+20 more)

### Community 5 - "Mobile Travel API & Trip"
Cohesion: 0.05
Nodes (78): ESSENTIAL_BUTTONS, styles, TripEssentialKind, TripWorkspaceScreen(), clearEssentials(), handleAddBooking(), handleAddChecklist(), handleAddExpense() (+70 more)

### Community 6 - "AdaptError"
Cohesion: 0.05
Nodes (39): Catalog, checked_buffer(), clock(), fingerprint(), minutes(), RouteDay, demo_inputs(), main() (+31 more)

### Community 7 - "Mobile Home, Search & Detail"
Cohesion: 0.07
Nodes (84): styles, ENV_LABELS, PlaceDetailScreen(), styles, GENERIC_STARTER_KEYWORDS, SEARCH_CATEGORIES, SearchCategoryId, SearchEngineScreen() (+76 more)

### Community 8 - "Plan V2 Scheduling Engine"
Cohesion: 0.07
Nodes (49): _shift_pending_after(), _sync_travel_legs(), add_place_to_itinerary(), AddPlaceToTripInput, analyze_itinerary_warnings(), _budget_vnd_to_tier(), _build_corridor_day(), _build_dalat_exploration_day() (+41 more)

### Community 9 - "connect"
Cohesion: 0.06
Nodes (69): _build_option(), _corridor_rest_candidates(), decide_quick_adapt(), _estimate_day_end(), _filter_corridor_ahead(), _find_anchor_coords(), _is_medical_place(), _place_open_for_slot() (+61 more)

### Community 10 - "travel_store.py"
Cohesion: 0.13
Nodes (32): add_checklist_item(), _build_traveler_summary(), catalog_by_id(), _compute_price_level(), _derive_place_subcategory(), find_destination_by_query(), get_destination(), get_discovered_place() (+24 more)

### Community 11 - "ai_planner.py"
Cohesion: 0.10
Nodes (37): analyze_traveler_profile_context(), build_planner_shortlist(), _rank(), celestial_pin_window(), classify_activity_archetype(), classify_duration_profile(), classify_exertion_level(), curate_itinerary_with_ai() (+29 more)

### Community 12 - "planner_engine.py"
Cohesion: 0.06
Nodes (52): avg_price(), budget_quantities(), _build_corridor_leg_milestones(), _is_ev(), _is_fuel(), _is_rest(), _score_corridor(), _catalog_price_medians() (+44 more)

### Community 13 - "Adapt F05 Unit Tests"
Cohesion: 0.09
Nodes (3): AdaptTests, rank(), rank()

### Community 14 - "Trip Wizard & Date Picker"
Cohesion: 0.06
Nodes (43): PreferredStaySelection, addDaysIso(), buildMonths(), diffDaysIso(), formatDurationLabel(), formatViCompactDate(), formatViFullDate(), MAX_TRIP_DAYS (+35 more)

### Community 15 - "Glass Panel & Itinerary UI"
Cohesion: 0.06
Nodes (33): palette, paneOpacity, glassInset, GlassPanel(), GlassScene(), Kind, PhotoTarget, radii (+25 more)

### Community 16 - "Theme Tokens & Glass UI"
Cohesion: 0.11
Nodes (29): AssistantConciergeScreen(), decidePreview(), handleClear(), handleOpenGeneratedTrip(), handleSend(), openWizardWithPrefill(), renderRichCard(), showToast() (+21 more)

### Community 18 - "AI Service & Copilot Engine"
Cohesion: 0.10
Nodes (30): _custom_rank(), _call_gemini_json(), _candidate_models(), chat_with_copilot(), check_prompt_injection(), classify_intent(), design_dalat_days_with_ai(), _detect_adapt_intent() (+22 more)

### Community 19 - "AI Checks & Catalog Enrich"
Cohesion: 0.17
Nodes (24): _clamp(), derive_location_metadata(), _haversine_km(), _infer_alcohol_served(), _infer_best_time_tags(), _infer_celestial_and_time_tags(), _infer_dalat_zone_id(), _infer_duration_bounds() (+16 more)

### Community 20 - "Travel V3 AI Concierge"
Cohesion: 0.14
Nodes (18): _call_gemini_json(), chat_with_concierge(), _kw_score(), _compact_active_trip_context(), _detect_category_hint(), _detect_category_hints(), _detect_explicit_destination(), _detect_mentioned_destination() (+10 more)

### Community 21 - "external_services.py"
Cohesion: 0.06
Nodes (60): build_google_maps_dir_url(), build_google_maps_single_leg_url(), build_maps_directions_url(), build_maps_single_leg_url(), build_nominatim_place(), default_price_range_for_category(), _external_network_disabled(), _extract_lat_lng() (+52 more)

### Community 22 - "Expo App Configuration"
Cohesion: 0.05
Nodes (40): backgroundColor, backgroundImage, foregroundImage, monochromeImage, adaptiveIcon, package, predictiveBackGestureEnabled, softwareKeyboardLayoutMode (+32 more)

### Community 23 - "to_min()"
Cohesion: 0.09
Nodes (15): _build_slot_schedule(), _flush_due_milestones(), _infer_default_slot_role(), _is_dessert_or_snack(), _is_evening_dinner(), _is_morning_breakfast(), _is_savory_lunch(), _order_day_places_contextually() (+7 more)

### Community 24 - "Dataset Handoff Manifest"
Cohesion: 0.05
Nodes (37): configuration_decision, basis, decided_at, owner, record, dataset_version, minimum_source_bundle, command (+29 more)

### Community 25 - "login.tsx"
Cohesion: 0.20
Nodes (20): Login(), continueGuest(), enterApp(), submit(), styles, Register(), submit(), styles (+12 more)

### Community 26 - "request"
Cohesion: 0.04
Nodes (89): cardShadow(), addDaysFromIso(), addDaysIso(), avgPlacePrice(), createStyles(), DEFAULT_ORIGIN, formatShortDate(), INTEREST_OPTIONS (+81 more)

### Community 27 - "scheduling_state_machine.py"
Cohesion: 0.13
Nodes (23): evaluate_adjacent_sequence(), apply_carryover_to_day_frame(), audit_scheduled_day(), enforce_day_state_machine(), _prospective_start(), _ensure_meta(), evaluate_day_carryover(), is_heavy_energy_drain() (+15 more)

### Community 28 - "Mobile Tabs & Theme Constants"
Cohesion: 0.12
Nodes (24): AppTabs(), AppTabs(), CustomTabList(), styles, TabButton(), HintRow(), HintRowProps, styles (+16 more)

### Community 29 - "itinerary_api.py"
Cohesion: 0.05
Nodes (40): decide(), validator(), DecisionInput, propose(), validate_preservation(), apply_days(), save_proposal(), QuickAdaptInput (+32 more)

### Community 30 - "Mobile Root Layout & Auth"
Cohesion: 0.07
Nodes (40): BUDGET_CHOICES, FITNESS_CHOICES, GROUP_CHOICES, HOME_CITY_CHIPS, normalizeStyles(), OnboardingScreen(), handleFinish(), PACE_CHOICES (+32 more)

### Community 32 - "Live Gemini E2E Scripts"
Cohesion: 0.14
Nodes (36): EvidenceTests, check(), run(), app(), headers(), __init__(), payload(), rank() (+28 more)

### Community 33 - "model.ts"
Cohesion: 0.16
Nodes (16): Activity, ActivityStatus, AdaptKind, applyMock(), demoTrip, isActive(), mockProposals(), mockTravelChanges() (+8 more)

### Community 34 - "AI Assistant & F05 Handoffs"
Cohesion: 0.09
Nodes (16): ADAPT F05 Handoff & Mechanism Specification, backend/adapt_f05 Domain Engine Architecture, F05-to-F06 Proposal Persistence & travel_changes Contract, Shared Data Standard V1 (09/11/2026), Five-Level Assistance Ladder, CSC10014 AI Virtual Assistant Design & Verification, 60-Case Evaluation Benchmark (eval/run_eval.py), Four-Source Travel & Safety Knowledge Layer (+8 more)

### Community 35 - "Catalog Import Validation Utils"
Cohesion: 0.21
Nodes (20): _extract_gmaps_place_id(), find_duplicate_place(), haversine_km(), infer_area_from_coords(), _infer_best_times(), _infer_environment(), _infer_interests(), _infer_road_difficulty() (+12 more)

### Community 36 - "chat-markdown.ts"
Cohesion: 0.18
Nodes (20): ChatMarkdownText(), renderInlines(), renderLines(), ChatMarkdownTextProps, styles, InlineToken, isSafeLinkUrl(), isTableRowCandidate() (+12 more)

### Community 37 - "dependencies"
Cohesion: 0.08
Nodes (25): dependencies, expo-dev-client@~58.0.21, @expo-google-fonts/dancing-script@^0.4.2, @expo-google-fonts/jetbrains-mono@^0.4.1, @expo-google-fonts/playfair-display@^0.4.2, expo-image@~58.0.18, expo-location@^58.0.24, expo-router@~58.0.32 (+17 more)

### Community 38 - "adapt/context.tsx"
Cohesion: 0.10
Nodes (34): describe(), describeChange(), fromItinerary(), isLiveTrip(), liveActivities(), liveDays(), LiveTrip, mapProposalResponse() (+26 more)

### Community 39 - "Admin Place Import Pipeline"
Cohesion: 0.12
Nodes (12): _col_letters_to_idx(), _enrich_row_with_gemini(), export_snapshot_to_json(), main(), prepare_import_batch(), read_input_rows(), read_xlsx_rows(), _resolve_photo_for_row() (+4 more)

### Community 40 - "F02 & F05 Constraint Tests"
Cohesion: 0.14
Nodes (4): AdaptConstraintTests, CountingRanker, hours(), PlanConstraintTests

### Community 41 - "package.json"
Cohesion: 0.10
Nodes (20): expo-constants@~58.0.15, expo-device@~58.0.5, expo-glass-effect@~58.0.5, @expo-google-fonts/be-vietnam-pro@^0.4.1, expo-secure-store@~58.0.3, expo-symbols@~58.0.5, react-native-screens@~4.30.1, react-native-webview@^14.0.1 (+12 more)

### Community 42 - "Mobile Search History Service"
Cohesion: 0.17
Nodes (24): handleClearAllHistory(), handleHistoryPress(), handleOpenMapWithQuery(), handleRemoveHistory(), saveQueryText(), clearSearchHistory(), compactEntry(), deleteSearchHistoryEntry() (+16 more)

### Community 43 - "PreferredLocationPickerModal"
Cohesion: 0.14
Nodes (15): PreferredLocationPickerModal(), applyCustomStay(), handleConfirm(), parseStayPriceInput(), countSelectedByFilter(), FilterablePlaceLike, filterSelectedMustVisit(), matchesPlaceFilter() (+7 more)

### Community 44 - "auth.py"
Cohesion: 0.06
Nodes (49): change_password(), ChangePasswordInput, connect(), demo_login(), _ensure_auth_tables(), error(), _find_user_by_identifier(), _generate_recovery_key() (+41 more)

### Community 45 - "test_demo_reset.py"
Cohesion: 0.12
Nodes (16): _account(), checked_database(), _connect(), DemoBundle, fingerprint(), _initialize(), _insert(), load_bundle() (+8 more)

### Community 46 - "search-sort.ts"
Cohesion: 0.24
Nodes (12): ApiSortParam, computeRelevanceScore(), getEffectiveDistance(), getEffectiveMaxPrice(), getEffectiveMinPrice(), SEARCH_SORT_OPTIONS, SearchSortKey, SearchSortOption (+4 more)

### Community 47 - "Bảo 04 Dataset Handoff Specification (bao04-mvp-2026-11-17-v2)"
Cohesion: 0.15
Nodes (18): Dataset Sources & Open-Data Attributions (OSM ODbL, Photon, Valhalla), Bao04 MVP v2 F01/F05 Dataset & Fixture Specification, Offline Validation, Handoff Audit & F05 Replay Scripts, Applied Source Route Configuration (17/11/2026), Venue Direct Verification Scripts & Provenance Template, Data Source Verification Guide (Bảo 04, 17/11/2026), Web Source Verification Findings & Hour Conflicts, Offline Audit, F05 Replay & Safe Source Bundle Exporter (+10 more)

### Community 49 - "Android Release & Test Docs"
Cohesion: 0.21
Nodes (16): Dataset bao04-mvp-2026-11-16-v1 (103 Tests Pass), Dataset bao04-mvp-2026-11-17-v1 (127 Tests Pass), Dataset bao04-mvp-2026-11-17-v2 (136 Tests Pass), Bao 04 Dataset Handoff & Audit Results, Code vs TASK 17/11 Cross-Check Report, Mobile F05 Proposal Timeout Gap (adapt/api.ts), S03 Unfiltered Activity List Defect (current.tsx), Automated Test Baseline (150/152 Passed) (+8 more)

### Community 50 - "assistant-composer-utils.ts"
Cohesion: 0.21
Nodes (15): canClusterMessages(), ComposerKeyEventLike, ComposerSafeAreaEdge, formatChatTimestamp(), getComposerSafeAreaEdges(), getKeyboardAvoidingBehavior(), getMessageGroupMeta(), GroupableChatMessage (+7 more)

### Community 51 - "Mobile Places Service & Tests"
Cohesion: 0.13
Nodes (15): fetchRecommendations(), Interest, INTERESTS, isRecord(), isResponse(), PlaceRecommendation, RecommendationsError, RecommendationsResponse (+7 more)

### Community 52 - "_materialize_ai_trip_days"
Cohesion: 0.08
Nodes (37): estimate_visit_duration_minutes(), _assign_pinned_places_to_days(), _day_pin_cap(), _day_pin_minutes(), _day_score(), _cluster_pinned_places_by_proximity(), _cluster_sort_key(), _constraint_priority() (+29 more)

### Community 53 - "plan/api.ts"
Cohesion: 0.09
Nodes (28): SplashRedirect(), boot(), ApiError, clearSavedTrip(), clearToken(), confirmDraft(), createDraft(), DraftResult (+20 more)

### Community 54 - "SequentialVideoBackdrop.tsx"
Cohesion: 0.14
Nodes (20): NativeVideoBackdrop(), resolveApiBase(), SequentialVideoBackdrop(), SlotMediaState, styles, WebSequentialVideoBackdrop(), WebVideoHandle, WebVideoLayer() (+12 more)

### Community 55 - "forgot-password.tsx"
Cohesion: 0.20
Nodes (22): ForgotPasswordScreen(), handlePrimarySubmit(), handleRequestCode(), handleResetPassword(), handleVerify(), RecoveryStep, styles, VerifyMethod (+14 more)

### Community 56 - "Update 2026-12-10 — 6-Shade Blue Palette, Flat Solid Icons, Button Re-Alignment, Full-Landscape Desktop Previews & Nested `<button>` Fix"
Cohesion: 0.11
Nodes (17): 0. Comprehensive App Feedback & Bug Report Resolution (Points 1–10), 1. AI Itinerary Generation & Smart Context-Aware Scheduling, 2. Full-Landscape High-Resolution Preview Images on Desktop UI, 2. UI/UX & Itinerary Presentation (Points 1, 5, 6 & 7), 3. Desktop UI Refinement & Smaller Floating Toolbar, 4. Nested `<button>` DOM Nesting Fix, 4. Technical Audit & Verification (Point 10), 5. Verification (+9 more)

### Community 57 - "responsive.ts"
Cohesion: 0.19
Nodes (13): CommercialTabBar(), styles, TAB_META, TabBarProps, TabsLayout(), chunkItems(), DESKTOP_BREAKPOINT, DESKTOP_FLOATING_DOCK_BOTTOM (+5 more)

### Community 58 - "json"
Cohesion: 0.08
Nodes (18): enrich_catalog(), _is_hhmm(), main(), main(), run_benchmark(), configured_app(), PlaceCatalog, main() (+10 more)

### Community 59 - "Update 2026-12-12 — Rename Trip Feature, Linear Plan Display, AI Chatbot Markdown Fix, Password Recovery & Unified Flat Blue UI"
Cohesion: 0.18
Nodes (10): 2. Eliminated Off-Palette Colors & Legacy Traveloka Styling, 2. Mobile / Web Recovery Flow & Profile Security UI (`mobile/src/app/forgot-password.tsx`, `mobile/src/app/login.tsx`, `mobile/src/app/register.tsx`, `mobile/src/app/_layout.tsx`, `mobile/src/app/(tabs)/profile.tsx`, `mobile/src/features/plan/api.ts`, `mobile/src/utils/password-recovery.ts`), 3. Screen-by-Screen Visual Unification, 3. Verification (`backend/tests/test_password_recovery.py`, `mobile/tests/password-recovery.test.mjs`, `mobile/tests/ui-consistency.test.mjs`), 3. Verification (`backend/tests/test_travel_v3.py`, `mobile/tests/trip-title.test.mjs`, `mobile/tests/ui-consistency.test.mjs`), 4. Verification (`mobile/tests/ui-consistency.test.mjs`), Part A — Unified UI Style Across Every Section, Part B — Complete Password Recovery & Account Security System (+2 more)

### Community 60 - "ref_node_assert"
Cohesion: 0.22
Nodes (6): adapter, dir, mockTrip, model, require, ts

### Community 61 - "itinerary-groups.ts"
Cohesion: 0.10
Nodes (32): buildItineraryGroups(), buildLinearItinerary(), classifyItineraryGroup(), computeStopDurationMinutes(), FixedMilestoneKind, formatDurationBadge(), getFixedMilestoneKind(), getTimeOfDayPeriod() (+24 more)

### Community 62 - "GeminiRankingErrorTests"
Cohesion: 0.29
Nodes (5): envelope(), GeminiRankingErrorTests, opener(), opener(), response()

### Community 63 - "DestinationInsightsCarousel"
Cohesion: 0.19
Nodes (13): DestinationInsightsCarousel(), goToSlide(), handleTouchEnd(), stepSlide(), CURATED_DESTINATION_INSIGHTS, DestinationInsightKind, DestinationInsightSlide, formatCompactBudget() (+5 more)

### Community 64 - "Solo Travelling Reverse-Chronological CHANGELOG"
Cohesion: 0.21
Nodes (11): places_import_template.csv Schema (Core & Advanced Columns), Manual Google Maps Place Import Template Guide, import_places.py CLI Validation, JSON Merge & Remote Hot-Push, Dedicated /search Engine & Persistent Search History, Hybrid AI Planner (gpt-6.2-sol), Corridor Stops & ADAPT Upgrade, Windows 1-Click Launcher (start-app.bat) Network & Health Hardening, 2026-12-09 PR #49 Review Fixes & Reliability Hardening, TP.HCM ⇄ Đà Lạt Corridor Batch 1 & 2 (+218 Stops) (+3 more)

### Community 65 - "travel/context.tsx"
Cohesion: 0.09
Nodes (36): Layout(), SessionGuard(), ThemedRootStack(), handleSelectTrip(), clearWebSessionSnapshot(), FALLBACK_DALAT, readSyncWebToken(), readWebSessionSnapshot() (+28 more)

### Community 66 - "Bảo 04 F01 & Data Operations Guide"
Cohesion: 0.60
Nodes (6): F01 Session Authentication Integration (places_api.authenticate), F01 Places Recommendations API Contract, S01 TypeScript Client Contract (mobile/src/services/places.ts), Temporary SQLite F01 Auth Demo Harness (run_f01_demo.py), Bảo 04 F01 & Data Operations Guide, F01 Places Recommendations PR Draft (09/11/2026)

### Community 67 - "Screenshot: Nature & Culture"
Cohesion: 0.20
Nodes (13): Chùa Linh Phước (Trại Mát · Khảm sành, tham quan văn hóa), Tạo hành trình của tôi (Create My Itinerary) CTA Button, Curated Đà Lạt Places Card, Đồi chè Cầu Đất (Cầu Đất · Đồi chè xanh và không khí trong lành), Dành cho bạn (For You) Personalized Recommendations Card, Ga Đà Lạt (Trại Mát · Kiến trúc cổ, chụp ảnh), Hồ Xuân Hương (Nature Match), Nature & Culture Traveler Interest Profile (+5 more)

### Community 68 - "trip-schedule-calc.ts"
Cohesion: 0.24
Nodes (12): clockToMinutes(), computeEstimatedTripSchedule(), EstimatedTripSchedule, estimateRoadTravelMinutes(), formatScheduleDurationVi(), getDefaultDepartureInputs(), haversineKm(), isValidClockTime() (+4 more)

### Community 69 - "Animated Splash & Reanimated"
Cohesion: 0.10
Nodes (15): expo-splash-screen@~58.0.14, react-native-worklets@0.13.0, AnimatedIcon(), AnimatedSplashOverlay(), glowKeyframe, keyframe, logoKeyframe, styles (+7 more)

### Community 70 - "Expo, FastAPI, Gemini & Free Geo Services Stack"
Cohesion: 0.11
Nodes (12): MASTER Design System Specification, Three-Layer Design Token Architecture (Primitive → Semantic → Component), Triple-Voice Travel Editorial Typography & Reanimated Motion Spec, CSC10014 AI Assistant Offline Evaluation Benchmark (60/60 Pass), Six Core Travel Platform Capabilities, Expo, FastAPI, Gemini & Free Geo Services Stack, Windows Dev & Verification Commands, Solo Travelling Workspace Guide (GEMINI.md) (+4 more)

### Community 71 - "Screenshot: Coffee Recommendations"
Cohesion: 0.23
Nodes (11): An Cafe, Create Itinerary Primary CTA (Tạo hành trình của tôi), View Saved Itinerary Secondary CTA (Xem lịch đã lưu), Curated Place Discovery Card (Khám phá địa điểm), Personalized Recommendations Card (Dành cho bạn), K'Ho Coffee, Là Việt Coffee — Nguyễn Công Trứ, Coffee Preference Discovery Screen (Android S01 Test Screenshot) (+3 more)

### Community 72 - "PR Preview Workflow Config"
Cohesion: 0.15
Nodes (12): concurrency, cancel-in-progress, group, jobs, name, on, pull_request, permissions (+4 more)

### Community 73 - "PR Preview Job Env"
Cohesion: 0.15
Nodes (13): run, APP_VARIANT, CI, EXPO_NO_TELEMETRY, EXPO_PUBLIC_ADAPT_MOCK_ENABLED, EXPO_PUBLIC_SOURCED_DEMO, preview, defaults (+5 more)

### Community 74 - "PR Preview Deploy Secrets"
Cohesion: 0.15
Nodes (13): APK_URL, BASE_SHA, EXPO_TOKEN, GH_TOKEN, HEAD_SHA, MAIN_API_URL, NODE_OPTIONS, PR_NUMBER (+5 more)

### Community 75 - "adapt.contract.test.mjs"
Cohesion: 0.10
Nodes (17): __dirname, distDir, __filename, files, indexHtml, largestKept, pruned, walkFiles() (+9 more)

### Community 76 - "Expo Reset Project Script"
Cohesion: 0.15
Nodes (8): exampleAssets, exampleDirPath, fs, oldDirs, path, readline, rl, root

### Community 77 - "ref_node_test"
Cohesion: 0.18
Nodes (7): TripDay, ArrivalEstimate, arrivalEstimates(), BOLD_STROKE_ICONS, FLAT_CONTROL_METRICS, HOLLOW_TOGGLE_ICONS, resolveFlatIconWeight()

### Community 78 - "create_app"
Cohesion: 0.05
Nodes (15): initialize(), create_app(), list_login_videos(), _resolve_login_videos_dir(), serve_login_video(), lifespan(), ExpoConnectivityTests, LoginMediaEndpointTests (+7 more)

### Community 81 - "Android Sourced Demo Release Handoff (feat/android-sourced-demo)"
Cohesion: 0.32
Nodes (9): alwaysdata User Program Hosting Option, Android Release Channels & CI/CD Delivery Guide, Android PR Preview Workflow (android-preview), EAS Android Demo APK Builds (@dori3009s-team), Android Sourced Demo Release Handoff (feat/android-sourced-demo), PythonAnywhere Free Staging Backend (dangdao2007.pythonanywhere.com), Nov 23 Local & Web-Mobile Verification (180 Backend / 17 F03 / 19 Mobile), Bundled Android VERIFIED Data Catalog (backend/data/android/) (+1 more)

### Community 82 - "Main Release Build Steps"
Cohesion: 0.20
Nodes (12): APK_RUNTIME, APK_URL, GH_TOKEN, steps, env, id, if, name (+4 more)

### Community 83 - "check_f01_auth.py"
Cohesion: 0.09
Nodes (10): auth_snapshot(), create_integration_app(), local_auth(), main(), check_health(), main(), wait_for_release(), extract_release() (+2 more)

### Community 84 - "2. Monochromatic 6-Shade Blue Palette & Flat Solid Icon System"
Cohesion: 0.17
Nodes (12): 2. Monochromatic 6-Shade Blue Palette & Flat Solid Icon System, Aesthetic Handwritten Destination Hero Header & Extended Mist Veil (`package.json`, `_layout.tsx`, `tokens.ts`, `highland.ts`, `global.css`, `DynamicDestinationBackdrop.tsx`, `index.tsx`, `theme-contrast.test.mjs`), Comfortable Line Spacing & Vertical Rhythm (`global.css`, `themed-text.tsx`, `travel-primitives.tsx`, `PlaceCardV3.tsx`, `AssistantPromptComposer.tsx`, `index.tsx`, `trip.tsx`, `assistant.tsx`, `profile.tsx`, `place/[id].tsx`, `search.tsx`), Exact 6-Shade Palette Mapping (`mobile/src/theme/tokens.ts`, `mobile/src/global.css`, `mobile/src/constants/theme.ts`, `mobile/src/components/themed-text.tsx`), Flat Primitives & Zero-Shadow Surfaces (`mobile/src/components/ui/travel-primitives.tsx`, `mobile/src/app/(tabs)/_layout.tsx`), Flat Solid Icon System & Control Scale (`mobile/src/utils/icon-style.ts`, `mobile/src/components/ui/AppIcon.tsx`, `mobile/tests/icon-style.test.mjs`), Khám Phá Header Cleanup (`mobile/src/app/(tabs)/index.tsx`), Navigation & Hồ Sơ Restructure (`mobile/src/app/(tabs)/_layout.tsx`, `mobile/src/app/(tabs)/profile.tsx`, `mobile/src/components/v2/SocialImportModal.tsx`) (+4 more)

### Community 85 - "optimize_day_route"
Cohesion: 0.10
Nodes (20): _extract_day_weather_windows(), optimize_day_route(), _optimize_sequence_holistically(), _cost(), 2. 4-Factor Holistic Adjacent-Stop Evaluator & Global Sequence Optimizer (`backend/planner_engine.py`), 2. Data Refinement Pipeline Across All 701 Curated Places (`backend/scripts/refine_catalog_metadata.py`, `backend/data/dalat_rich_catalog.json`), 2. Full 701-Record Catalog Refinement (`backend/scripts/refine_catalog_metadata.py`, `backend/data/dalat_rich_catalog.json`), 3. Biological Rhythms, Anti-Monotony Scoring & Standard Meal Windows (`backend/planner_engine.py`) (+12 more)

### Community 87 - "Overall_Testing_17_11 Testing Handoff Index"
Cohesion: 0.31
Nodes (9): Manual Uvicorn Swagger API Replay Guide, Integrated Backend Live Gemini Verification Report (18/11/2026), 6/6 Integrated Gemini Pass Results (gemini-3.1-flash-lite), Backend Default Mock Wiring Gap (main.py & adapt_api.py), Real Gemini T01-T15 Testing Tutorial, T01-T15 Acceptance Scenario Matrix, Live Gemini T01-T15 Run (20261118T044352245175Z), Overall_Testing_17_11 Testing Handoff Index (+1 more)

### Community 88 - "Main Release Concurrency Config"
Cohesion: 0.18
Nodes (10): concurrency, cancel-in-progress, group, jobs, name, on, push, workflow_dispatch (+2 more)

### Community 89 - "PR Preview Action Inputs"
Cohesion: 0.18
Nodes (11): with, cache, cache-dependency-path, eas-version, fetch-depth, node-version, packager, persist-credentials (+3 more)

### Community 90 - "trip-title.test.mjs"
Cohesion: 0.31
Nodes (8): normalizeTripTitle(), TRIP_TITLE_MAX_LENGTH, TRIP_TITLE_MIN_LENGTH, TripTitleValidation, validateTripTitle(), __dirname, SRC_ROOT, 2. Shared Validation, Global State Sync & Modal UI (`mobile/src/utils/trip-title.ts`, `mobile/src/features/travel/context.tsx`, `mobile/src/components/travel/RenameTripModal.tsx`, `mobile/src/app/(tabs)/trip.tsx`)

### Community 91 - "places_api.py"
Cohesion: 0.08
Nodes (12): validate_photo_bytes(), admin_export_overrides(), admin_import_places(), AdminImportRequest, authenticate(), get_catalog(), Recommendation, Recommendations (+4 more)

### Community 92 - "Main Release Action Inputs"
Cohesion: 0.20
Nodes (10): with, cache, cache-dependency-path, eas-version, fetch-depth, node-version, packager, persist-credentials (+2 more)

### Community 93 - "Mobile Expo Dependencies"
Cohesion: 0.18
Nodes (11): { defineConfig }, expoConfig, devDependencies, eslint@^9.0.0, eslint-config-expo@~58.0.4, @types/react@~19.3.0, typescript@~6.0.3, eslint (+3 more)

### Community 95 - "Công cụ nạp lại CURRENT v1"
Cohesion: 0.22
Nodes (9): Chuẩn bị một lần, Chọn file hoặc tài khoản thử khác, Chọn số ngày và ca thử, Công cụ nạp lại CURRENT v1, Kết nối với backend thử, Mốc công việc và phạm vi kết quả, Một lệnh nạp lịch demo bốn ngày, Những dữ liệu được reset (+1 more)

### Community 97 - "with"
Cohesion: 0.14
Nodes (14): with, accountId, apiToken, cache, cache-dependency-path, command, if-no-files-found, name (+6 more)

### Community 98 - "math"
Cohesion: 0.31
Nodes (5): build_places(), _dist_km(), main(), p(), _verified_photo_url()

### Community 100 - "Solo Travelling Assistant Project README"
Cohesion: 0.33
Nodes (8): Backend Dev Requirements (backend/requirements-dev.txt), Backend Integration Requirements (backend/requirements-integration.txt), Backend Requirements Pointer (backend/requirements.txt), Expo Web Localhost & EXPO_WEB_ORIGINS Configuration, Mobile & Web Client Setup Guide (Cloudflare Web, APK & Local Expo), Cloudflare Workers Web Access (travelling-assistant.solotrip.workers.dev), Solo Travelling Assistant Project README, Local Development Setup (1-Click start-app.bat, FastAPI & Expo)

### Community 101 - "Screenshot: In-Flight Loading"
Cohesion: 0.36
Nodes (8): Section 05 · Khám phá Đà Lạt Info Card, Personalized Recommendations Card (Dành cho bạn), In-Flight Recommendations Loading State (Đang tải gợi ý...), Itinerary Action Buttons (Tạo hành trình của tôi & Xem lịch đã lưu), Rest Duration Input Card (Nhập số phút nghỉ), Android Itinerary Setup Screen (In-Flight Recommendations State), Floating Settings Gear Overlay Button, Section 04 · Điểm xuất phát Card (Locked TP. Hồ Chí Minh)

### Community 102 - "Screenshot: Merged In-Flight State"
Cohesion: 0.39
Nodes (8): Step 04 Departure Point Card (TP. Ho Chi Minh), Step 05 Explore Da Lat Overview Card, Floating Top-Right Settings Button, For You Recommendations Card (Danh cho ban), Itinerary Generation and Saved Schedule CTAs, Matched Count vs Empty Suggestions UI State, Rest Duration Input Card (120 phut / 60), Clear In-Flight Merged Trip Setup UI Screenshot

### Community 103 - "Main Release Job Permissions"
Cohesion: 0.22
Nodes (9): release, permissions, contents, environment, if, needs, permissions, runs-on (+1 more)

### Community 104 - "Mobile NPM Scripts"
Cohesion: 0.20
Nodes (10): scripts, android, build:web, ios, lint, reset-project, start, test:f01 (+2 more)

### Community 105 - "verify-and-build"
Cohesion: 0.17
Nodes (12): env, CI, EXPO_NO_TELEMETRY, EXPO_PUBLIC_ADAPT_MOCK_ENABLED, EXPO_PUBLIC_API_URL, EXPO_PUBLIC_SOURCED_DEMO, WEB_URL, verify-and-build (+4 more)

### Community 107 - "1. Summary of Changes"
Cohesion: 0.25
Nodes (7): 1.1 Standard Sorting System for Search Engine (`Công cụ tìm kiếm`), 1.2 Confirmed Search Engine Requirements, 1. Summary of Changes, 2. Files Touched, 3. Verification, Created, Update 2026-12-09 — Messenger-Style AI Assistant Chat, Keyboard Avoidance & Search Engine Sorting

### Community 111 - "Screenshot: Cleared Empty State"
Cohesion: 0.46
Nodes (7): Step 04 Locked Departure Origin Card (TP. Hồ Chí Minh), Step 05 Explore Đà Lạt Overview Card, Dành cho bạn Personalized Recommendations Post-Clear Empty State, Primary Generate and Secondary Saved Itinerary Action Buttons, Rest Duration Preset and Custom Minutes Input Card, S01 Android Trip Planner Screen (Post-Clear In-Flight Screenshot), Floating Top-Right Settings Gear Button

### Community 112 - "Mobile TypeScript Config"
Cohesion: 0.25
Nodes (7): compilerOptions, paths, strict, extends, include, @/assets/*, expo/tsconfig.base

### Community 115 - "deploy"
Cohesion: 0.18
Nodes (10): if, name, needs, runs-on, timeout-minutes, jobs, deploy, name (+2 more)

### Community 116 - "PR Preview Workflow Steps"
Cohesion: 0.29
Nodes (7): steps, id, if, name, run, uses, working-directory

### Community 117 - "2026-12-08 Create Trip Overhaul, Search Engine & Theme Update"
Cohesion: 0.53
Nodes (4): Dynamic AI Cost Preview & POST /api/v3/trips/estimate-budget, 2026-12-08 Create Trip Overhaul, Search Engine & Theme Update, PreferredLocationPickerModal (Curated Stays, OSM & Must-Visit Places), TravelDateRangeModal (Traveloka-Style 12-Month Calendar)

### Community 118 - "2026-12-12 — Thiết lập tự động deploy bản Web lên Cloudflare Workers"
Cohesion: 0.40
Nodes (4): 2026-12-12 — Thiết lập tự động deploy bản Web lên Cloudflare Workers, Các thay đổi chính, Kiểm chứng thực tế, Tóm tắt

### Community 120 - "2026-12-12 — Mở rộng 115 địa điểm ngoại ô Đà Lạt (815 tổng) & Đồng bộ 5-Rule State Machine"
Cohesion: 0.29
Nodes (6): 1. Làm sạch catalog gốc & Nâng cấp chống trùng (`backend/catalog_import_utils.py`, `backend/data/dalat_rich_catalog.json`), 2026-12-12 — Mở rộng 115 địa điểm ngoại ô Đà Lạt (815 tổng) & Đồng bộ 5-Rule State Machine, 2. Bổ sung 115 địa điểm ngoại ô Đà Lạt đã xác minh + Ảnh thật 560px, 3. Tích hợp `location_metadata.py`, `scheduling_state_machine.py` & Ma trận sẵn sàng 5 quy tắc, 4. Đồng bộ API, Mobile & Kết quả kiểm thử, Tóm tắt

### Community 121 - "steps"
Cohesion: 0.28
Nodes (9): steps, CF_TOKEN_SET, env, if, name, run, uses, working-directory (+1 more)

### Community 122 - "DataIntegrityTests"
Cohesion: 0.18
Nodes (4): DataIntegrityTests, leg(), place(), SourceBundleTests

### Community 123 - "Main Release Public Env"
Cohesion: 0.33
Nodes (6): CI, EXPO_NO_TELEMETRY, EXPO_PUBLIC_ADAPT_MOCK_ENABLED, EXPO_PUBLIC_API_URL, EXPO_PUBLIC_SOURCED_DEMO, env

### Community 124 - "smoke_sqlite.py"
Cohesion: 0.83
Nodes (3): connect(), read_mock(), write_mock()

### Community 125 - "Kết quả kiểm tra công cụ reset"
Cohesion: 0.40
Nodes (4): Các bài kiểm thử đã chạy, Giới hạn và bàn giao, Hai lần chạy liên tiếp, Kết quả kiểm tra công cụ reset

### Community 126 - "Kết quả kiểm tra F01"
Cohesion: 0.40
Nodes (4): Còn phải xác minh, Kiểm tra đã chạy, Kết quả kiểm tra F01, Kỳ vọng của dữ liệu MOCK đã đối chiếu

### Community 127 - "Main Release Test Job"
Cohesion: 0.40
Nodes (5): PYTHONUTF8, test, env, if, runs-on

### Community 128 - "External Link Web Browser"
Cohesion: 0.40
Nodes (3): expo-web-browser@~58.1.0, Props, expo-web-browser

### Community 131 - "Expo Dynamic App Config"
Cohesion: 0.50
Nodes (3): { withAndroidManifest }, expo@~58.0.26, expo

### Community 135 - "on"
Cohesion: 0.25
Nodes (8): on, pull_request, push, workflow_dispatch, branches, paths, branches, paths

### Community 137 - "validate_location_metadata"
Cohesion: 0.12
Nodes (10): validate_location_metadata(), refine_catalog_file(), DalatCatalogReadinessTests, _deserialize_location_metadata_row(), get_location_metadata(), initialize_travel_db(), query_location_metadata(), sync_location_metadata_table() (+2 more)

### Community 145 - "concurrency"
Cohesion: 0.67
Nodes (3): concurrency, cancel-in-progress, group

## Knowledge Gaps
- **21 isolated node(s):** `expo/tsconfig.base`, `Backend Integration Requirements (backend/requirements-integration.txt)`, `In-Flight Recommendations Loading State (Đang tải gợi ý...)`, `Floating Settings Gear Overlay Button`, `Matched Count vs Empty Suggestions UI State` (+16 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 1135 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **34 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `TripWizardModal()` connect `Trip Wizard & Date Picker` to `Theme Tokens & Glass UI`, `travel/context.tsx`, `trip-schedule-calc.ts`, `Mobile Travel API & Trip`, `Mobile Home, Search & Detail`, `PreferredLocationPickerModal`, `Theme Tokens & Glass UI`, `_materialize_ai_trip_days`, `Mobile Root Layout & Auth`?**
  _High betweenness centrality (0.141) - this node is a cross-community bridge._
- **What connects `expo/tsconfig.base`, `Backend Integration Requirements (backend/requirements-integration.txt)`, `In-Flight Recommendations Loading State (Đang tải gợi ý...)` to the rest of the system?**
  _21 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `nhat_ai_check.py` be split into smaller, more focused modules?**
  _Cohesion score 0.07928118393234672 - nodes in this community are weakly interconnected._
- **Why does `4. Tự động tính toán và hiển thị chi phí chính xác khi thêm ẩm thực từ Khám phá` connect `planner_engine.py` to `Travel V3 & Itinerary API`, `auth.py`, `Mobile Travel API & Trip`, `Mobile Home, Search & Detail`?**
  _High betweenness centrality (0.139) - this node is a cross-community bridge._
- **Should `Theme Tokens & Glass UI` be split into smaller, more focused modules?**
  _Cohesion score 0.05261261261261261 - nodes in this community are weakly interconnected._
- **Why does `Missing Desired Locations Bug Fix (`backend/planner_engine.py`, `backend/travel_api.py`, `mobile/src/services/travel-api.ts`, `mobile/src/components/travel/TripWizardModal.tsx`)` connect `_materialize_ai_trip_days` to `ai_planner.py`, `planner_engine.py`, `Trip Wizard & Date Picker`, `to_min()`, `Update 2026-12-10 — 6-Shade Blue Palette, Flat Solid Icons, Button Re-Alignment, Full-Landscape Desktop Previews & Nested `<button>` Fix`?**
  _High betweenness centrality (0.135) - this node is a cross-community bridge._
- **Should `FastAPI Entry & Hosting` be split into smaller, more focused modules?**
  _Cohesion score 0.0898021308980213 - nodes in this community are weakly interconnected._