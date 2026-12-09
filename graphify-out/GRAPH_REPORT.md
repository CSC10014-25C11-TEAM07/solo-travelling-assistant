# Graph Report - solo-travelling-assistant  (2026-12-09)

## Corpus Check
- 274 files · ~433,313 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 23 file(s) not represented in the graph (top: .xml 11, (none) 4, .csv 2)

## Summary
- 2832 nodes · 8149 edges · 114 communities (91 shown, 23 thin omitted)
- Extraction: 97% EXTRACTED · 3% INFERRED · 0% AMBIGUOUS · INFERRED: 284 edges (avg confidence: 0.89)
- Token cost: 0 input · 0 output

## Community Hubs (Navigation)
- Mobile Travel API & Trip
- Travel V3 & Itinerary API
- Plan V2 Scheduling Engine
- Place Models & Data Handoff
- Theme Tokens & Glass UI
- FastAPI Entry & Hosting
- Mobile Adapt Client & Context
- Trip Wizard & Date Picker
- Adapt F05 Unit Tests
- Mobile Home, Search & Detail
- Project Rules & Changelogs
- Adapt F05 Engine & API
- Mobile Expo Dependencies
- Travel V3 SQLite Store
- AI Assistant & F05 Handoffs
- Mobile Root Layout & Auth
- AI Service & Copilot Engine
- Source Readiness & Scenarios
- AI Checks & Catalog Enrich
- F02 Provider & Demo Routes
- Live Gemini E2E Scripts
- Mobile Explore & Search UI
- Adapt F05 Ranking & Demo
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
- App Factory & CSC10014 Tests
- Glass Panel & Itinerary UI
- Adapt F05 Catalog & Models
- Hybrid AI Itinerary Planner
- Glass Scene & Travel UI
- Catalog Import Validation Utils
- Mobile AI Concierge & Replan
- Animated Splash & Reanimated
- Mobile Search History Service
- Legacy V2 Plan Builder Modal
- Quick Adapt V2 API
- Budget & Transport Estimator
- Android Release Backend Tests
- Smart Replan & Route Optimizer
- F02 & F05 Constraint Tests
- Gemini Ranking Error Tests
- F01 Auth Integration Harness
- Legacy AI Assistant API
- Assistant Prompt Composer UI
- V2 Plan Builder Helpers
- Day Meal & Place Picker
- Screenshot: Nature & Culture
- Travel V3 Commercial Tests
- Mobile Places Service & Tests
- F05 Catalog Provider Wiring
- Screenshot: Coffee Recommendations
- PR Preview Workflow Config
- PR Preview Job Env
- PR Preview Deploy Secrets
- Expo Reset Project Script
- Arrival Review & Contrast Tests
- Corridor Rest & EV Milestones
- Places F01 API Tests
- Mobile ESLint & TS DevDeps
- Legacy V2 Assistant Context
- Hybrid AI Planner V4 Tests
- PR Preview Action Inputs
- Mobile Adapt Contract Tests
- Places Ranking Unit Tests
- Rich Catalog Builder CLI
- Upgrade V2 Integration Tests
- Main Release Action Inputs
- Mobile Travel Context Actions
- OSRM Matrix & Slot Scheduler
- Data Handoff Audit Tests
- Screenshot: In-Flight Loading
- Screenshot: Merged In-Flight State
- Main Release Job Permissions
- Mobile NPM Scripts
- V2 Assistant Context Actions
- Shared Data Standard Tests
- Screenshot: Cleared Empty State
- Mobile TypeScript Config
- Main Release Deploy Secrets
- Main Release Build Steps
- PR Preview Workflow Steps
- Plan State Context Actions
- PythonAnywhere Deploy Script
- Source Bundle Export Tests
- Main Release Concurrency Config
- Main Release Public Env
- Mobile Places Integration Tests
- Main Release Test Job
- Main Release Workflow Triggers
- External Link Web Browser
- Places Bearer Auth Dependency
- Unified LLM Client Tests
- Handoff Replay Tests
- Expo Dynamic App Config
- Search History Screen Handlers
- Mobile CSS Module Types
- Local Plan Fallback Places

## God Nodes (most connected - your core abstractions)
1. `request()` - 89 edges
2. `connect()` - 87 edges
3. `current_user()` - 85 edges
4. `useAppTheme()` - 67 edges
5. `APIError` - 62 edges
6. `AppIcon()` - 58 edges
7. `AdaptTests` - 54 edges
8. `react-native` - 52 edges
9. `AdaptError` - 47 edges
10. `TripWizardModal()` - 45 edges

## Surprising Connections (you probably didn't know these)
- `run_case()` --indirect_call--> `error()`  [INFERRED]
  docs/testing/Overall_Testing_17_11/test_t01_t05_gemini.py → backend/auth.py
- `case()` --indirect_call--> `error()`  [INFERRED]
  docs/testing/Overall_Testing_17_11/test_t01_t15_gemini.py → backend/auth.py
- `CSC10014 AI Assistant Offline Evaluation Benchmark (60/60 Pass)` --semantically_similar_to--> `Market-Ready Product Standards`  [INFERRED] [semantically similar]
  eval/EVAL_REPORT.md → .agent/rules/project-rules.md
- `Verification & Isolated Regression Testing Policy` --semantically_similar_to--> `Mobile Lint, Typecheck & Expo-Doctor Gate`  [INFERRED] [semantically similar]
  .agent/rules/project-rules.md → mobile/AGENTS.md
- `Windows Environment, FastAPI & Expo Go Onboarding Guide` --semantically_similar_to--> `Mobile App Setup & Expo Web CORS Guide`  [INFERRED] [semantically similar]
  README.md → mobile/README.md

## Import Cycles
- None detected.

## Hyperedges (group relationships)
- **Python Requirements Cascade Chain** — backend_requirements_integration_spec, backend_requirements_dev_spec, backend_requirements_spec, requirements_root_dependencies [EXTRACTED 1.00]
- **Engineering Governance, Cross-Layer Sync & Changelog Workflow** — agent_rules_project_rules_market_ready_standards, agent_rules_project_rules_changelog_rule, agent_rules_project_rules_cross_layer_sync, updates_changelog_release_history, updates_2026_12_09_pr49_review_fixes_pr49_audit [EXTRACTED 1.00]
- **Multi-Destination Hybrid AI Planning, Curated Catalog & Evaluation Ecosystem** — gemini_multi_destination_architecture, updates_2026_12_08_create_trip_overhaul_budget_estimator, updates_2026_12_09_pr49_review_fixes_hybrid_ai_planner, updates_changelog_unified_700_place_catalog, eval_eval_report_csc10014_benchmark [INFERRED 0.85]
- **Bảo 04 Source Data Verification, Configuration & Readiness Pipeline (bao04-mvp-2026-11-17-v2)** — docs_api_f01_shared_data_standard_v1, docs_data_source_verify_bao04_web_verification_findings, docs_data_source_verify_bao04_applied_config_17nov, docs_task17_bao04_handoff_v2_direct_stops_and_rain_venue, docs_dataset_handoff_bao04_source_pack_v2, docs_dataset_handoff_bao04_audit_and_exporter_tooling [EXTRACTED 1.00]
- **Deterministic Python Scheduling & Human-in-the-Loop AI Ranking Loop (F02/F05/F06)** — docs_plan_f02_nhat_handoff_plan_provider_f02, docs_adapt_f05_handoff_extend_rest_algorithm, docs_adapt_f05_handoff_rain_replacement_mechanism, docs_adapt_f05_handoff_f05_invariants_and_validator, docs_adapt_f05_handoff_ai_ranking_boundary, docs_adapt_f05_handoff_f05_f06_travel_changes_handoff, docs_plan_f02_nhat_handoff_task17_constraint_updates [EXTRACTED 1.00]
- **CSC10014 Grounded Solo Motorbike Assistant Architecture & ADRs** — docs_csc10014_ai_assistant_design_reference_architecture, docs_csc10014_ai_assistant_design_knowledge_sources, docs_csc10014_ai_assistant_design_guardrails_layer, docs_csc10014_ai_assistant_design_adr_01_gemini_cascade, docs_csc10014_ai_assistant_design_adr_02_inferred_rider_anchor, docs_csc10014_ai_assistant_design_adr_03_adaptive_gmaps_mode, docs_csc10014_ai_assistant_design_adr_04_atomic_checkin_sync [EXTRACTED 1.00]
- **Overall Testing 17/11 Handoff Package** — docs_testing_overall_testing_17_11_readme_overview, docs_testing_overall_testing_17_11_doi_chieu_17_11_code_audit, docs_testing_overall_testing_17_11_geminiapi_testing_tutorial_guide, docs_testing_overall_testing_17_11_reports_detailed_report, docs_testing_overall_testing_17_11_readme_live_gemini_run_20261118 [EXTRACTED 1.00]
- **Android Staging, Preview, and Main Release Pipeline** — docs_testing_android_release_channels_expo_update_channels, docs_testing_android_release_channels_pr_preview_workflow, docs_testing_android_release_channels_main_release_workflow, docs_testing_android_release_pythonanywhere_deployment, docs_testing_android_release_eas_apk_builds, docs_testing_android_release_arrival_confirmation_policy [INFERRED 0.95]
- **MVP Route Dataset & Verification Progression** — docs_testing_dataset_handoff_results_dataset_16_v1, docs_testing_dataset_handoff_results_dataset_17_v1, docs_testing_dataset_handoff_results_dataset_17_v2, docs_testing_android_release_verified_catalog [INFERRED 0.85]
- **S01 Đà Lạt Trip Configuration and Itinerary Generation Flow** — docs_testing_s01_android_clear_inflight_after_rest_duration_card, docs_testing_s01_android_clear_inflight_after_departure_card, docs_testing_s01_android_clear_inflight_after_explore_dalat_card, docs_testing_s01_android_clear_inflight_after_for_you_card, docs_testing_s01_android_clear_inflight_after_itinerary_action_buttons [EXTRACTED 1.00]
- **Da Lat Itinerary Setup & Submission Flow** — docs_testing_s01_android_clear_inflight_before_rest_duration_card, docs_testing_s01_android_clear_inflight_before_starting_point_card, docs_testing_s01_android_clear_inflight_before_explore_da_lat_card, docs_testing_s01_android_clear_inflight_before_for_you_card, docs_testing_s01_android_clear_inflight_before_itinerary_cta_group [INFERRED 0.85]
- **Trip Setup Form Cards and Submission Flow** — docs_testing_s01_android_clear_inflight_merged_rest_duration_card, docs_testing_s01_android_clear_inflight_merged_departure_point_card, docs_testing_s01_android_clear_inflight_merged_explore_dalat_card, docs_testing_s01_android_clear_inflight_merged_for_you_recommendations_card, docs_testing_s01_android_clear_inflight_merged_itinerary_action_buttons [EXTRACTED 1.00]
- **Personalized Coffee Recommendations Set (Dành cho bạn)** — docs_testing_s01_android_coffee_for_you_section, docs_testing_s01_android_coffee_la_viet_coffee, docs_testing_s01_android_coffee_still_cafe, docs_testing_s01_android_coffee_an_cafe, docs_testing_s01_android_coffee_coffee_preference_personalization [EXTRACTED 1.00]
- **Discovery-to-Itinerary Mobile Home Screen Flow** — docs_testing_s01_android_coffee_discovery_section, docs_testing_s01_android_coffee_for_you_section, docs_testing_s01_android_coffee_cta_create_itinerary, docs_testing_s01_android_coffee_cta_view_saved_itinerary [INFERRED 0.85]
- **Personalized Nature & Culture Recommendation Group** — docs_testing_s01_android_nature_culture_for_you_card, docs_testing_s01_android_nature_culture_nature_culture_preferences, docs_testing_s01_android_nature_culture_thien_vien_truc_lam, docs_testing_s01_android_nature_culture_ga_da_lat, docs_testing_s01_android_nature_culture_ho_xuan_huong [EXTRACTED 1.00]
- **Curated Đà Lạt Highlights Card Group** — docs_testing_s01_android_nature_culture_curated_places_card, docs_testing_s01_android_nature_culture_quang_truong_lam_vien, docs_testing_s01_android_nature_culture_ga_da_lat, docs_testing_s01_android_nature_culture_chua_linh_phuoc, docs_testing_s01_android_nature_culture_doi_che_cau_dat [EXTRACTED 1.00]
- **Mobile Discovery-to-Itinerary User Flow** — docs_testing_s01_android_nature_culture_curated_places_card, docs_testing_s01_android_nature_culture_for_you_card, docs_testing_s01_android_nature_culture_create_itinerary_cta, docs_testing_s01_android_nature_culture_settings_button [INFERRED 0.85]

## Communities (114 total, 23 thin omitted)

### Community 0 - "Mobile Travel API & Trip"
Cohesion: 0.06
Nodes (86): ESSENTIAL_BUTTONS, styles, TripEssentialKind, TripWorkspaceScreen(), clearEssentials(), handleAddBooking(), handleAddChecklist(), handleAddExpense() (+78 more)

### Community 1 - "Travel V3 & Itinerary API"
Cohesion: 0.10
Nodes (69): APIError, current_user(), _request_origin(), enrich_trip(), add_item_to_day(), AddTripItemInput, apply_replan_v3(), BookingInput (+61 more)

### Community 2 - "Plan V2 Scheduling Engine"
Cohesion: 0.07
Nodes (48): _sync_travel_legs(), add_place_to_itinerary(), AddPlaceToTripInput, analyze_itinerary_warnings(), _budget_vnd_to_tier(), _build_corridor_day(), _build_dalat_exploration_day(), _insert_midday_rest() (+40 more)

### Community 3 - "Place Models & Data Handoff"
Cohesion: 0.07
Nodes (27): audit(), clock(), load_mock(), minutes(), mock_case(), mock_snapshot(), read(), require() (+19 more)

### Community 4 - "Theme Tokens & Glass UI"
Cohesion: 0.06
Nodes (57): AnimatedPressable, glassShadow(), GlassVariant, LiquidGlassCard(), LiquidGlassPressable(), PhotoTarget, ReduceTransparencyCtx, styles (+49 more)

### Community 5 - "FastAPI Entry & Hosting"
Cohesion: 0.08
Nodes (6): mock_plan(), get_catalog(), extract_release(), main(), AuthF01IntegrationTests, CollectorReviewTests

### Community 6 - "Mobile Adapt Client & Context"
Cohesion: 0.06
Nodes (51): describe(), describeChange(), fromItinerary(), isLiveTrip(), liveActivities(), liveDays(), LiveTrip, mapProposalResponse() (+43 more)

### Community 7 - "Trip Wizard & Date Picker"
Cohesion: 0.05
Nodes (54): BUDGET_TIERS, SavedAndProfileScreen(), handleLogout(), handleSaveProfile(), showToast(), styles, addDaysIso(), buildMonths() (+46 more)

### Community 8 - "Adapt F05 Unit Tests"
Cohesion: 0.09
Nodes (4): AdaptTests, rank(), rank(), rank()

### Community 9 - "Mobile Home, Search & Detail"
Cohesion: 0.11
Nodes (42): ENV_LABELS, PlaceDetailScreen(), styles, pairItems(), SearchEngineScreen(), handleSelectPlace(), renderPlaceGridCard(), renderRichCard() (+34 more)

### Community 10 - "Project Rules & Changelogs"
Cohesion: 0.06
Nodes (38): places_import_template.csv Schema (Core & Advanced Columns), Manual Google Maps Place Import Template Guide, import_places.py CLI Validation, JSON Merge & Remote Hot-Push, Dataset Sources & Open-Data Attributions (OSM ODbL, Photon, Valhalla), Bao04 MVP v2 F01/F05 Dataset & Fixture Specification, Offline Validation, Handoff Audit & F05 Replay Scripts, Backend Dev Requirements (backend/requirements-dev.txt), Backend Integration Requirements (backend/requirements-integration.txt) (+30 more)

### Community 11 - "Adapt F05 Engine & API"
Cohesion: 0.08
Nodes (20): decide(), validator(), DecisionInput, propose(), validate_preservation(), fingerprint(), AdaptEngine, try_candidate() (+12 more)

### Community 12 - "Mobile Expo Dependencies"
Cohesion: 0.05
Nodes (53): dependencies, expo-constants@~58.0.15, expo-dev-client@~58.0.21, expo-device@~58.0.5, expo-font@~58.0.11, @expo-google-fonts/be-vietnam-pro@^0.4.1, @expo-google-fonts/jetbrains-mono@^0.4.1, @expo-google-fonts/playfair-display@^0.4.2 (+45 more)

### Community 13 - "Travel V3 SQLite Store"
Cohesion: 0.10
Nodes (45): connect(), utc_now(), add_booking(), add_checklist_item(), add_expense(), _build_traveler_summary(), catalog_by_id(), clear_assistant_messages() (+37 more)

### Community 14 - "AI Assistant & F05 Handoffs"
Cohesion: 0.06
Nodes (37): ADAPT F05 Handoff & Mechanism Specification, backend/adapt_f05 Domain Engine Architecture, F05-to-F06 Proposal Persistence & travel_changes Contract, F01 Session Authentication Integration (places_api.authenticate), F01 Places Recommendations API Contract, S01 TypeScript Client Contract (mobile/src/services/places.ts), Shared Data Standard V1 (09/11/2026), Five-Level Assistance Ladder (+29 more)

### Community 15 - "Mobile Root Layout & Auth"
Cohesion: 0.08
Nodes (42): SplashRedirect(), boot(), styles, Layout(), SessionGuard(), ThemedRootStack(), Login(), continueGuest() (+34 more)

### Community 16 - "AI Service & Copilot Engine"
Cohesion: 0.10
Nodes (30): _custom_rank(), _call_gemini_json(), _candidate_models(), chat_with_copilot(), check_prompt_injection(), classify_intent(), design_dalat_days_with_ai(), _detect_adapt_intent() (+22 more)

### Community 17 - "Source Readiness & Scenarios"
Cohesion: 0.09
Nodes (14): clock(), directed_legs(), minutes(), ordered_stops(), place_gaps(), require(), schedule_day(), source_replacements() (+6 more)

### Community 18 - "AI Checks & Catalog Enrich"
Cohesion: 0.08
Nodes (19): enrich_catalog(), _is_hhmm(), main(), main(), run_benchmark(), build_report(), CheckFailure, git_value() (+11 more)

### Community 19 - "F02 Provider & Demo Routes"
Cohesion: 0.07
Nodes (19): failure(), RankingError, check_selection(), close_sample(), CurrentSelection, load_sample(), ActivityUpdate, ArrivalConfirmation (+11 more)

### Community 20 - "Live Gemini E2E Scripts"
Cohesion: 0.12
Nodes (39): load_credentials(), EvidenceTests, rank(), check(), CheckFailed, run(), app(), headers() (+31 more)

### Community 21 - "Mobile Explore & Search UI"
Cohesion: 0.08
Nodes (35): GENERIC_STARTER_KEYWORDS, SEARCH_CATEGORIES, SearchCategoryId, styles, CATEGORY_TABS, SORT_LABELS, SORT_ORDER, SortKey (+27 more)

### Community 22 - "Adapt F05 Ranking & Demo"
Cohesion: 0.10
Nodes (10): demo_inputs(), main(), checked_ranking(), GeminiRanker, MockRanker, RuleRanker, GeminiAdapterTests, opener() (+2 more)

### Community 23 - "Demo Reset & Fixture Loader"
Cohesion: 0.11
Nodes (15): _account(), checked_database(), _connect(), DemoBundle, fingerprint(), _insert(), load_bundle(), read() (+7 more)

### Community 24 - "Upgrade Store & Rich Places"
Cohesion: 0.09
Nodes (29): get_rich_place(), list_rich_places(), place_categories_summary(), _with_resolved_photo(), complete_onboarding(), ProfileUpdateInput, read_profile(), update_profile() (+21 more)

### Community 25 - "Android Release & Test Docs"
Cohesion: 0.10
Nodes (33): alwaysdata User Program Hosting Option, Android Release Channels & CI/CD Delivery Guide, Android PR Preview Workflow (android-preview), EAS Android Demo APK Builds (@dori3009s-team), Android Sourced Demo Release Handoff (feat/android-sourced-demo), PythonAnywhere Free Staging Backend (dangdao2007.pythonanywhere.com), Nov 23 Local & Web-Mobile Verification (180 Backend / 17 F03 / 19 Mobile), Bundled Android VERIFIED Data Catalog (backend/data/android/) (+25 more)

### Community 26 - "External Weather & OSRM APIs"
Cohesion: 0.12
Nodes (31): build_google_maps_dir_url(), build_google_maps_single_leg_url(), build_maps_directions_url(), build_maps_single_leg_url(), _external_network_disabled(), _extract_lat_lng(), _fallback_destination_weather(), _fallback_duration_matrix() (+23 more)

### Community 27 - "Expo App Configuration"
Cohesion: 0.05
Nodes (39): backgroundColor, backgroundImage, foregroundImage, monochromeImage, adaptiveIcon, package, predictiveBackGestureEnabled, projectId (+31 more)

### Community 28 - "SQLite Auth & Password Hash"
Cohesion: 0.10
Nodes (24): initialize(), connect(), demo_login(), error(), handle_validation_error(), init_auth_db(), init_sessions_db(), invalid() (+16 more)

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
Cohesion: 0.09
Nodes (18): validate_photo_bytes(), admin_export_overrides(), admin_import_places(), AdminImportRequest, Recommendation, Recommendations, _verify_admin_import_token(), _col_letters_to_idx() (+10 more)

### Community 33 - "Travel V3 AI Concierge"
Cohesion: 0.13
Nodes (23): _is_local_host(), _call_gemini_json(), _chat_replan_preview(), compute_changes(), describe(), chat_with_concierge(), _kw_score(), _compact_active_trip_context() (+15 more)

### Community 34 - "Trip Tracking & Recap API"
Cohesion: 0.14
Nodes (23): complete_activity(), owned(), get_activity_alternatives(), checkin_stop_and_sync(), CheckinInput, create_journal_entry(), _day_waypoints(), get_map_data() (+15 more)

### Community 35 - "Unified Structured LLM Client"
Cohesion: 0.14
Nodes (22): active_ai_config_summary(), build_openai_chat_payload(), build_openai_responses_payload(), _call_gemini_json(), _call_openai_json(), call_structured_json(), extract_responses_api_text(), _extract_safe_http_error() (+14 more)

### Community 37 - "App Factory & CSC10014 Tests"
Cohesion: 0.06
Nodes (10): create_app(), CatalogImportTests, _write_minimal_xlsx(), ExpoConnectivityTests, headers_or(), ReviewFixesAndCSC10014Tests, _to_min(), run_benchmark() (+2 more)

### Community 38 - "Glass Panel & Itinerary UI"
Cohesion: 0.09
Nodes (27): expo-blur@~58.0.6, expo-glass-effect@~58.0.5, palette, paneOpacity, glassInset, GlassPanel(), Kind, PhotoTarget (+19 more)

### Community 39 - "Adapt F05 Catalog & Models"
Cohesion: 0.16
Nodes (9): Catalog, checked_buffer(), clock(), minutes(), active(), travel_to(), validate_snapshot(), AdaptError (+1 more)

### Community 40 - "Hybrid AI Itinerary Planner"
Cohesion: 0.16
Nodes (15): build_planner_shortlist(), _rank(), curate_itinerary_with_ai(), estimate_budget_with_ai(), expand_interests(), group_affinity_score(), infer_ideal_slots(), infer_meal_roles() (+7 more)

### Community 41 - "Glass Scene & Travel UI"
Cohesion: 0.10
Nodes (12): expo-status-bar@~58.0.5, GlassScene(), Action(), edge, Header(), Page(), photoFor(), PlaceChoice() (+4 more)

### Community 42 - "Catalog Import Validation Utils"
Cohesion: 0.20
Nodes (17): find_duplicate_place(), haversine_km(), infer_area_from_coords(), _infer_best_times(), _infer_environment(), _infer_interests(), _infer_road_difficulty(), media_type_for_filename() (+9 more)

### Community 43 - "Mobile AI Concierge & Replan"
Cohesion: 0.14
Nodes (22): AssistantConciergeScreen(), decidePreview(), handleClear(), handleSend(), showToast(), styles, ESSENTIAL_KINDS, SCENARIOS (+14 more)

### Community 44 - "Animated Splash & Reanimated"
Cohesion: 0.10
Nodes (17): expo-splash-screen@~58.0.14, react-native-reanimated@4.7.1, react-native-worklets@0.13.0, AnimatedIcon(), AnimatedSplashOverlay(), glowKeyframe, keyframe, logoKeyframe (+9 more)

### Community 45 - "Mobile Search History Service"
Cohesion: 0.19
Nodes (20): handleClearAllHistory(), handleRemoveHistory(), clearSearchHistory(), compactEntry(), deleteSearchHistoryEntry(), filterHistoryByDestination(), MAX_SEARCH_HISTORY, MAX_SECURE_STORE_BYTES (+12 more)

### Community 46 - "Legacy V2 Plan Builder Modal"
Cohesion: 0.12
Nodes (17): avgPlacePrice(), createStyles(), formatShortDate(), PlanBuilderModal(), handleConfirm(), handleEditMutation(), handleGenerateDraft(), handleOpenSwap() (+9 more)

### Community 47 - "Quick Adapt V2 API"
Cohesion: 0.19
Nodes (13): _build_option(), _corridor_rest_candidates(), decide_quick_adapt(), _estimate_day_end(), _filter_corridor_ahead(), _find_anchor_coords(), _is_medical_place(), _place_open_for_slot() (+5 more)

### Community 48 - "Budget & Transport Estimator"
Cohesion: 0.19
Nodes (15): avg_price(), budget_quantities(), _catalog_price_medians(), _count_weekend_nights(), _estimate_transport_cost(), _estimate_transport_cost_for_party(), estimate_trip_budget(), _bounded_round() (+7 more)

### Community 50 - "Smart Replan & Route Optimizer"
Cohesion: 0.18
Nodes (11): detect_replan_preferences(), is_open_for_window(), _materialize_ai_replan_options(), open_close_minutes(), optimize_day_route(), _place_to_item(), propose_smart_replan(), _is_open_for_any_slot() (+3 more)

### Community 51 - "F02 & F05 Constraint Tests"
Cohesion: 0.18
Nodes (3): AdaptConstraintTests, hours(), PlanConstraintTests

### Community 52 - "Gemini Ranking Error Tests"
Cohesion: 0.22
Nodes (5): envelope(), GeminiRankingErrorTests, opener(), opener(), response()

### Community 53 - "F01 Auth Integration Harness"
Cohesion: 0.16
Nodes (5): auth_snapshot(), create_integration_app(), local_auth(), main(), main()

### Community 54 - "Legacy AI Assistant API"
Cohesion: 0.21
Nodes (9): ChatInput, get_ai_status(), get_chat_history(), import_social_review(), reset_chat(), send_chat(), SocialImportInput, clear_chat_messages() (+1 more)

### Community 55 - "Assistant Prompt Composer UI"
Cohesion: 0.23
Nodes (12): ComposerKeyEventLike, ComposerSafeAreaEdge, getComposerSafeAreaEdges(), shouldMountBlurOutsideModal(), shouldSubmitComposerKey(), AssistantPromptComposer(), close(), handleKeyPress() (+4 more)

### Community 56 - "V2 Plan Builder Helpers"
Cohesion: 0.14
Nodes (15): addDaysFromIso(), addDaysIso(), DEFAULT_ORIGIN, INTEREST_OPTIONS, PACE_OPTIONS, shuffleWithSeed(), CustomStayInput, DalatPrepTip (+7 more)

### Community 57 - "Day Meal & Place Picker"
Cohesion: 0.32
Nodes (11): _infer_default_slot_role(), _is_dessert_or_snack(), _is_evening_dinner(), _is_morning_breakfast(), _is_savory_lunch(), _materialize_ai_trip_days(), _pick_day_places(), take() (+3 more)

### Community 58 - "Screenshot: Nature & Culture"
Cohesion: 0.20
Nodes (13): Chùa Linh Phước (Trại Mát · Khảm sành, tham quan văn hóa), Tạo hành trình của tôi (Create My Itinerary) CTA Button, Curated Đà Lạt Places Card, Đồi chè Cầu Đất (Cầu Đất · Đồi chè xanh và không khí trong lành), Dành cho bạn (For You) Personalized Recommendations Card, Ga Đà Lạt (Trại Mát · Kiến trúc cổ, chụp ảnh), Hồ Xuân Hương (Nature Match), Nature & Culture Traveler Interest Profile (+5 more)

### Community 60 - "Mobile Places Service & Tests"
Cohesion: 0.21
Nodes (11): fetchRecommendations(), Interest, INTERESTS, isRecord(), isResponse(), PlaceRecommendation, RecommendationsError, RecommendationsResponse (+3 more)

### Community 61 - "F05 Catalog Provider Wiring"
Cohesion: 0.23
Nodes (6): RouteDay, make_catalog_provider(), load(), configured_app(), mock_templates(), read()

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

### Community 67 - "Arrival Review & Contrast Tests"
Cohesion: 0.18
Nodes (3): TripDay, ArrivalEstimate, arrivalEstimates()

### Community 68 - "Corridor Rest & EV Milestones"
Cohesion: 0.24
Nodes (9): _build_corridor_leg_milestones(), _is_ev(), _is_fuel(), _is_rest(), _score_corridor(), _milestone_item(), _project_on_corridor(), estimate_travel_minutes() (+1 more)

### Community 70 - "Mobile ESLint & TS DevDeps"
Cohesion: 0.18
Nodes (11): { defineConfig }, expoConfig, devDependencies, eslint@^9.0.0, eslint-config-expo@~58.0.4, @types/react@~19.3.0, typescript@~6.0.3, eslint (+3 more)

### Community 71 - "Legacy V2 Assistant Context"
Cohesion: 0.23
Nodes (11): AssistantProvider(), Ctx, readStoredStay(), StoredStay, useAssistant(), writeStoredStay(), EnrichedTrip, getCurrentEnriched() (+3 more)

### Community 73 - "PR Preview Action Inputs"
Cohesion: 0.18
Nodes (11): with, cache, cache-dependency-path, eas-version, fetch-depth, node-version, packager, persist-credentials (+3 more)

### Community 74 - "Mobile Adapt Contract Tests"
Cohesion: 0.18
Nodes (6): adapter, dir, mockTrip, model, require, ts

### Community 76 - "Rich Catalog Builder CLI"
Cohesion: 0.31
Nodes (5): build_places(), _dist_km(), main(), p(), _verified_photo_url()

### Community 78 - "Main Release Action Inputs"
Cohesion: 0.20
Nodes (10): with, cache, cache-dependency-path, eas-version, fetch-depth, node-version, packager, persist-credentials (+2 more)

### Community 80 - "OSRM Matrix & Slot Scheduler"
Cohesion: 0.25
Nodes (7): fetch_osrm_duration_matrix(), _build_slot_schedule(), _flush_due_milestones(), geo_order(), round_to_5(), round_up_5(), _two_opt_indices()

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

### Community 88 - "Screenshot: Cleared Empty State"
Cohesion: 0.46
Nodes (7): Step 04 Locked Departure Origin Card (TP. Hồ Chí Minh), Step 05 Explore Đà Lạt Overview Card, Dành cho bạn Personalized Recommendations Post-Clear Empty State, Primary Generate and Secondary Saved Itinerary Action Buttons, Rest Duration Preset and Custom Minutes Input Card, S01 Android Trip Planner Screen (Post-Clear In-Flight Screenshot), Floating Top-Right Settings Gear Button

### Community 89 - "Mobile TypeScript Config"
Cohesion: 0.25
Nodes (7): compilerOptions, paths, strict, extends, include, @/assets/*, expo/tsconfig.base

### Community 90 - "Main Release Deploy Secrets"
Cohesion: 0.29
Nodes (7): APK_RUNTIME, APK_URL, EXPO_TOKEN, GH_TOKEN, PYTHONANYWHERE_API_TOKEN, PYTHONANYWHERE_USER, env

### Community 91 - "Main Release Build Steps"
Cohesion: 0.38
Nodes (7): steps, id, name, run, uses, working-directory, steps

### Community 92 - "PR Preview Workflow Steps"
Cohesion: 0.29
Nodes (7): steps, id, if, name, run, uses, working-directory

### Community 94 - "PythonAnywhere Deploy Script"
Cohesion: 0.47
Nodes (3): check_health(), main(), wait_for_release()

### Community 96 - "Main Release Concurrency Config"
Cohesion: 0.33
Nodes (5): concurrency, cancel-in-progress, group, jobs, name

### Community 97 - "Main Release Public Env"
Cohesion: 0.33
Nodes (6): CI, EXPO_NO_TELEMETRY, EXPO_PUBLIC_ADAPT_MOCK_ENABLED, EXPO_PUBLIC_API_URL, EXPO_PUBLIC_SOURCED_DEMO, env

### Community 98 - "Mobile Places Integration Tests"
Cohesion: 0.33
Nodes (4): credentials, headers, jsonRequest, port

### Community 99 - "Main Release Test Job"
Cohesion: 0.40
Nodes (5): PYTHONUTF8, test, env, if, runs-on

### Community 100 - "Main Release Workflow Triggers"
Cohesion: 0.40
Nodes (5): on, push, workflow_dispatch, branches, paths

### Community 101 - "External Link Web Browser"
Cohesion: 0.40
Nodes (3): expo-web-browser@~58.1.0, Props, expo-web-browser

### Community 107 - "Expo Dynamic App Config"
Cohesion: 0.50
Nodes (3): { withAndroidManifest }, expo@~58.0.26, expo

### Community 108 - "Search History Screen Handlers"
Cohesion: 0.67
Nodes (4): handleHistoryPress(), handleOpenMapWithQuery(), saveQueryText(), recordSearchHistory()

## Knowledge Gaps
- **21 isolated node(s):** `expo/tsconfig.base`, `Offline Validation, Handoff Audit & F05 Replay Scripts`, `Dataset Sources & Open-Data Attributions (OSM ODbL, Photon, Valhalla)`, `Backend Integration Requirements (backend/requirements-integration.txt)`, `ADAPT F05 Handoff & Mechanism Specification` (+16 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 830 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **23 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `AdaptTests` connect `Adapt F05 Unit Tests` to `F02 Provider & Demo Routes`, `Adapt F05 Ranking & Demo`?**
  _High betweenness centrality (0.015) - this node is a cross-community bridge._
- **What connects `expo/tsconfig.base`, `Offline Validation, Handoff Audit & F05 Replay Scripts`, `Dataset Sources & Open-Data Attributions (OSM ODbL, Photon, Valhalla)` to the rest of the system?**
  _21 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `Mobile Travel API & Trip` be split into smaller, more focused modules?**
  _Cohesion score 0.05518394648829431 - nodes in this community are weakly interconnected._
- **Why does `react-native` connect `Mobile Explore & Search UI` to `Mobile Travel API & Trip`, `Theme Tokens & Glass UI`, `Glass Panel & Itinerary UI`, `Trip Wizard & Date Picker`, `Legacy V2 Assistant Context`, `Mobile Home, Search & Detail`, `Glass Scene & Travel UI`, `Mobile AI Concierge & Replan`, `Mobile Expo Dependencies`, `Animated Splash & Reanimated`, `Mobile Search History Service`, `Mobile Root Layout & Auth`, `Assistant Prompt Composer UI`, `V2 Plan Builder Helpers`, `Mobile Tabs & Theme Constants`, `Mobile Legacy V2 API Client`?**
  _High betweenness centrality (0.015) - this node is a cross-community bridge._
- **Should `Travel V3 & Itinerary API` be split into smaller, more focused modules?**
  _Cohesion score 0.09822161422708618 - nodes in this community are weakly interconnected._
- **Why does `jobs` connect `Main Release Concurrency Config` to `Main Release Test Job`, `Main Release Job Permissions`?**
  _High betweenness centrality (0.014) - this node is a cross-community bridge._
- **Should `Plan V2 Scheduling Engine` be split into smaller, more focused modules?**
  _Cohesion score 0.06982456140350878 - nodes in this community are weakly interconnected._