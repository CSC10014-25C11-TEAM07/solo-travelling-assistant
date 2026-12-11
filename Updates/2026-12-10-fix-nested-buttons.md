# Update 2026-12-10 — 6-Shade Blue Palette, Flat Solid Icons, Button Re-Alignment, Full-Landscape Desktop Previews & Nested `<button>` Fix

- **Date:** 2026-12-10
- **Branch:** `vndt4-personal-dev` (based on `main` @ `6cd52e0`)
- **Scope:** Monochromatic 6-Shade Blue Palette (`#EFF3FF`–`#08519C`), Flat Solid Icon System, Button Position Re-Alignment, Full-Landscape Desktop Previews (`16:9`, 2K Hero & Lightbox), Compact Floating Toolbar, Web DOM Nesting Fix & Technical Breakdown PDF

---

## 0A. Characteristic-Aware Duration Allocation & Multi-Day Pacing Distribution

### 1. Duration Allocation by Venue Characteristics (`backend/ai_planner.py`, `backend/planner_engine.py`)
- Built `classify_duration_profile()` and `estimate_visit_duration_minutes()` to dynamically tailor visit time (rounded to 5 min and scaled by user pace/fitness) to each stop's actual scale and nature instead of blanket `60–90` min defaults or flat `[35..120]` clamping:
  - **Quick photo / check-in / plaza / viewpoint stops** (`QUICK_PHOTO_STOP`): `20–45 min` (default `30 min`).
  - **Churches / pagodas / historic stations** (`TEMPLE_CHURCH_ARCH`): `35–70 min` (default `50 min`).
  - **Dining & cafes:** snack/dessert `25–50 min`, casual local dish `35–60 min`, sit-down hotpot/BBQ/restaurant `60–95 min`, standard cafe `45–75 min`, scenic/view cafe `50–85 min`.
  - **Museums / historical palaces / exhibitions** (`MUSEUM_HERITAGE`): `80–135 min` (default `105 min`).
  - **Waterfalls / botanical gardens / tea hills / night markets / workshops** (`NATURE_ACTIVITY`, `NIGHT_MARKET`): `65–130 min`.
  - **Cable car / adventure complexes** (`ADVENTURE_COMPLEX`): `90–150 min`; **major theme parks / valleys / zoos / mountain summits** (`MAJOR_COMPLEX_PARK`): `120–210 min` (default `150 min`).
- Wired `estimate_visit_duration_minutes()` into `_place_to_item()`, `_build_slot_schedule()` (lowering `min_fit` to `20 min` for quick photo stops so they are never dropped), and `curate_itinerary_with_ai()` (`dur_kind`, `dur_min`, `dur`, `dur_max` + explicit Duration Allocation rule in `ITINERARY_DEVELOPER_PROMPT`).

### 2. Multi-Day Pacing & Geographic Distribution of Desired Locations (`backend/planner_engine.py`, `backend/ai_planner.py`)
- Added `_cluster_pinned_places_by_proximity()` (`TIGHT_MICRO_CLUSTER_KM = 2.2 km`, `MAX_MICRO_CLUSTER_DIAMETER_KM = 3.0 km`, slot-conflict & `220 min` cluster-duration caps) and refactored `_assign_pinned_places_to_days()` so load balancing strictly outranks broad zone matching:
  - Spread-out user-selected locations (`> 2.2 km` apart) automatically distribute evenly across all eligible trip days instead of cramming into a single day.
  - Locations genuinely in the exact same tight area (`<= 2.2 km` apart, e.g., *Thiền viện Trúc Lâm* & *Hồ Tuyền Lâm*) stay logically grouped on the same day to avoid backtracking.
  - Full days dynamically align their `zone_key` to their assigned outer-zone pins so filler meals/stops stay geographically cohesive.
- Passed soft `suggested_pin_days` hints and anti-cramming instructions into `curate_itinerary_with_ai()`, updated rescue/injection sorting to respect pin load, and added `_rebalance_crammed_pins_in_staged_days()` inside `_materialize_ai_trip_days()` to deterministically rebalance any AI-crammed non-colocated pins.
- **Verification:** Added `test_07`–`test_10` to `backend/tests/test_smart_scheduling.py`; **21/21** backend tests and **5/5** offline planner quality benchmark scenarios pass.

---

## 0. Comprehensive App Feedback & Bug Report Resolution (Points 1–10)

### 1. User Authentication, Mandatory Onboarding & Global Auto-Fill (Points 2 & 3)
- **Atomic Auto-Login on Registration (`backend/auth.py`, `mobile/src/features/plan/api.ts`, `mobile/src/app/register.tsx`):** `POST /api/v1/auth/register` now creates the `sessions` row in the same transaction and returns `access_token` + `user` alongside `user_id` & `username`; `register()` immediately persists the token and redirects straight into `/onboarding` without returning to `/login`.
- **Mandatory Profile Onboarding (`backend/travel_schema.sql`, `backend/travel_store.py`, `backend/travel_api.py`, `mobile/src/app/onboarding.tsx`, `mobile/src/app/_layout.tsx`, `mobile/src/app/login.tsx`):** Added auto-migrated `onboarding_completed` flag to `traveler_profiles` (`False` for brand-new registered users, `True` for existing accounts & `demo_rider`), guarded authenticated navigation in `SessionGuard`, and built a 2-step flat 6-shade-blue Profile Onboarding screen capturing display name, home city, default transport, travel group, budget tier, preferred stay style, travel styles, fitness level, daily rhythm, preferred pace, and dietary notes.
- **Global Data Auto-Fill (`mobile/src/components/travel/TripWizardModal.tsx`, `mobile/src/app/(tabs)/profile.tsx`):** Normalized `'coffee'` → `'cafe'` travel styles, added `initialPrefill` support, and auto-filled all saved profile preferences globally into `TripWizardModal` with a clear `"Đã tự động điền sẵn từ Hồ sơ du lịch"` summary banner.

### 2. UI/UX & Itinerary Presentation (Points 1, 5, 6 & 7)
- **AI Itinerary Change Table UI (`mobile/src/app/(tabs)/assistant.tsx`, `mobile/src/utils/itinerary-groups.ts`):** Redesigned `REPLAN_PREVIEW` into an icon-driven flat blue comparison card with day/change-count header, segmented `PA 1`/`PA 2`/`PA 3` option switcher, action-kind pills (`Đổi địa điểm`, `Thêm điểm mới`, `Rút gọn điểm`, `Điều chỉnh giờ`), clear `TRƯỚC` (muted/strikethrough) → `SAU` (highlighted blue left-bar + bold title + time badge) rows, tradeoff banner, and aligned action buttons.
- **Grouped Accordion Itinerary & Collapsible Past Events (`mobile/src/app/(tabs)/trip.tsx`, `mobile/src/utils/itinerary-groups.ts`):** Grouped daily stops into collapsible accordions (**Đã đi qua** collapsed by default, **Di chuyển & Lưu trú**, **Hoạt động & Tham quan**, **Ẩm thực & Nghỉ ngơi**) with stop counts, time spans, and a `"Thu gọn tất cả"` / `"Mở rộng tất cả"` toggle.
- **Fixed Check-in / Check-out Highlighting & Prominent Bottom-Right Edit Pill (`mobile/src/app/(tabs)/trip.tsx`):** Styled fixed Check-in & Check-out nodes with distinct tinted surfaces, `1.5px` dashed `#08519C` borders, `4px` left accent bars, and solid `CHECK-IN CỐ ĐỊNH` / `CHECK-OUT CỐ ĐỊNH` badges. Upgraded the bottom-right edit action into a high-visibility flat pill (`pencil` + `"Chỉnh sửa"`) while keeping stop-card taps strictly opening `/place/[id]`.

### 3. Itinerary Logic & AI Capabilities (Points 4, 8 & 9)
- **End-of-Day `"Về nơi lưu trú"` Pinning (`backend/planner_engine.py`, `backend/travel_api.py`, `mobile/src/app/(tabs)/trip.tsx`):** Added `is_return_to_stay_item()`, `is_checkin_checkout_item()`, and `ensure_return_to_stay_pinned()`, tagging `is_return_to_stay`, `is_fixed_milestone`, and `flexible_time` in `enrich_trip`. Enforced automatic pinning as the final node on every non-checkout day (omitted on final checkout day), rejected `PATCH`/`DELETE` with `409 RETURN_TO_STAY_LOCKED`, and rendered an un-clickable, un-editable `"Linh hoạt cuối ngày"` footer card in `trip.tsx`.
- **AI Location Categorization Accuracy (`backend/planner_engine.py`, `backend/travel_ai.py`):** Removed `SIGHTSEEING` → `CAFE` silent fallback in `_pick_day_places` and `propose_smart_replan`, broadened Vietnamese/English sightseeing cues in `_detect_category_hints`, and enforced strict category post-filtering across candidate retrieval and LLM `suggested_place_ids`.
- **AI Direct Itinerary Generation (`backend/travel_ai.py`, `mobile/src/app/(tabs)/assistant.tsx`):** Implemented `_parse_trip_generation_intent()` to extract destination, duration (`4N3Đ`, `4 ngày 3 đêm`), travel group, budget (`4 triệu`, `4tr`), transport, pace, and interests directly from chat messages, automatically creating & activating the real itinerary and rendering a flagship `TRIP_GENERATED` card (`"Xem lịch trình ngay"` + pre-filled `"Tùy chỉnh thông số trong trình tạo"`).

### 4. Technical Audit & Verification (Point 10)
- **Zero Nested `<button>` Elements:** AST JSX scan across all `mobile/src/**/*.tsx` confirmed `NESTED_INTERACTIVE_COUNT=0`.
- **Verification:** `17/17` backend tests (`test_feedback_report.py` 4/4, `test_smart_scheduling.py` 6/6, `test_travel_v3.py` 7/7), `5/5` offline planner quality benchmark scenarios (`0` overlaps, `0` opening-hour violations, `100%` pinned recall), `npx tsc --noEmit` (`0` errors), `npm run lint` (`0` errors/warnings), and `14/14` mobile unit tests (`itinerary-groups.test.mjs`, `theme-contrast.test.mjs`, `responsive.test.mjs`).

---

## 1. AI Itinerary Generation & Smart Context-Aware Scheduling

### Missing Desired Locations Bug Fix (`backend/planner_engine.py`, `backend/travel_api.py`, `mobile/src/services/travel-api.ts`, `mobile/src/components/travel/TripWizardModal.tsx`)
- **Full Desired-Location Resolution (`_resolve_pinned_places`):** Added `must_include_places` snapshot handoff from `TripWizardModal` alongside `must_include_place_ids` and removed the `600`-place query cap (`limit=2000`), resolving curated, `EN_ROUTE`, saved wishlist, and live-OSM places in non-curated cities so no selected place is ever silently dropped.
- **Window-Compatible Day Assignment & Chronological Ordering:** Replaced blind round-robin assignment and index-0 pin prepending (`[*day_pins, *picks]`) with `_assign_pinned_places_to_days()` (aligning each pin to a day whose arrival/departure window & zone match its opening hours and ideal time of day) and `_order_day_places_contextually()`, eliminated late-arrival `[:1]`/`[:2]` pin truncation, and wired `explicit_day_pins` (`must_visit_days`) into `curate_itinerary_with_ai`.
- **100% Inclusion Rescue Pass (`_ensure_all_pinned_places_scheduled`):** Runs after both Stage 1 (LLM) and Stage 2 (deterministic fallback) to guarantee every feasible user-selected location appears in the final timeline (evicting lower-priority unpinned filler if needed without ever dropping another pinned stop).

### Smart Context-Aware Visit Times & End-User Profile Feasibility (`backend/ai_planner.py`, `backend/planner_engine.py`, `backend/travel_schema.sql`, `backend/travel_store.py`, `mobile/src/app/(tabs)/profile.tsx`, `backend/tests/test_smart_scheduling.py`)
- **Recommended Visit Times & Peak-Heat Avoidance:** Added `is_sunset_spot`, expanded `is_night_spot`, added `is_heat_sensitive_outdoor`, `recommended_visit_slot`, and `MIDDAY_INDOOR` slot support across both the LLM schema/prompt and deterministic scheduler. Night markets strictly schedule in the evening (`>= 18:00`), sunset spots target golden hour, and sun-exposed outdoor stops avoid peak heat (`11:30–14:30`) on hot days (`temp_max_c >= 29°C`) while indoor sights & lunch buffer midday.
- **End-User Profile Personalization & Physical Feasibility:** Added `fitness_level` (`LIGHT`/`MODERATE`/`ACTIVE`), `daily_rhythm` (`EARLY_BIRD`/`BALANCED`/`LATE_RISER`), and `preferred_pace` to `traveler_profiles` (with seamless SQLite auto-migration) and exposed them alongside `preferred_stay_style` in **Hồ Sơ** (`profile.tsx`). Implemented `analyze_traveler_profile_context()`, `classify_exertion_level()`, and `profile_place_affinity()` to personalize wake/end hours, daily stop caps, rest buffers, exertion interleaving, steep-pass/night-riding safety, stay style, and dietary/mobility notes (vegetarian, no-seafood, no-alcohol, quiet, elderly/kids).
- **Verification:** Added 6 targeted regression tests in `backend/tests/test_smart_scheduling.py` (`13/13` backend tests + `5/5` planner benchmark scenarios passing with `0` overlaps, `0` opening-hour violations, and `100%` pinned recall).

---

## 2. Monochromatic 6-Shade Blue Palette & Flat Solid Icon System

### Exact 6-Shade Palette Mapping (`mobile/src/theme/tokens.ts`, `mobile/src/global.css`, `mobile/src/constants/theme.ts`, `mobile/src/components/themed-text.tsx`)
- Exported `BLUE_PALETTE` and mapped every semantic surface, border, accent, and interactive token:
  - **`#EFF3FF` (Ice):** Global canvas `bg`, subtle tinted surfaces, incoming Messenger chat bubbles, hero subtitle, Leaflet light map background, backdrop mist fade.
  - **`#C6DBEF` (Mist):** Primary soft tints (`primarySoft`, `surfaceMuted`), card & row `1px` borders (`border`), icon tile fills, mobile active tab pill, text `::selection`.
  - **`#9ECAE1` (Sky):** Emphasized borders (`borderStrong`, `primaryBorder`), desktop floating dock border, desktop scrollbar thumb, backdrop gradient stop.
  - **`#6BAED6` (Azure):** Inactive mobile solid tab icons, unvisited itinerary `checkCircle` solid icons, lightbox pin icon, map GPS pulse ring.
  - **`#3182BD` (Steel):** Secondary solid icons (inactive desktop dock, search filter chips, Home quick-category tiles, weather rain icon, AI typing dots), focus outline (`2px solid #3182BD`), scrollbar hover, map sightseeing/rest pins.
  - **`#08519C` (Navy):** Primary CTAs (`primary` / `pine`), active desktop dock pill, hero banners (`heroBg`), outgoing AI Assistant bubbles & avatar, primary prices/links, map route polyline & stay/food pins (`7.87:1` AAA contrast with `#FFFFFF`, `5.54:1` AA on `#C6DBEF`).
- Harmonized `DynamicDestinationBackdrop.tsx`, `leaflet-html.ts` (flat zero-shadow controls & solid blue pins), Home `QUICK_CATEGORIES`, Place cards, Place detail dark-navy overlays (`rgba(7, 37, 73, 0.76)`), and `assistant.tsx` bubbles with zero legacy blue hex codes remaining across `mobile/src`.

### Flat Solid Icon System & Control Scale (`mobile/src/utils/icon-style.ts`, `mobile/src/components/ui/AppIcon.tsx`, `mobile/tests/icon-style.test.mjs`)
- Updated `resolveFlatIconWeight(weight, name)` so every pictorial, navigation, category, weather, and action icon renders in crisp **flat solid `fill`** style across the entire app, while keeping the 5 boxed-in-fill geometric symbols (`plus`, `close`, `check`, `list`, `dotsThree`) in heavy solid-weight `bold` and unchecked `square` in hollow `regular` (paired with solid `checkSquare`).
- Added `FLAT_CONTROL_METRICS` (`ctaHeight: 44`, `toolbarHeight: 40`, `compactBtnHeight: 32`, `radiusButton: 10`, `radiusCompact: 8`) as a shared flat alignment scale.

### Flat Primitives & Zero-Shadow Surfaces (`mobile/src/components/ui/travel-primitives.tsx`, `mobile/src/app/(tabs)/_layout.tsx`)
- Replaced `<LiquidGlassPressable>`, 3D specular top bevels (`borderTopColor`), and `backdropFilter` blur in `ActionButton` and `RefreshPillButton` with crisp flat `<Pressable>` buttons (`minHeight: 44`, `borderRadius: 10`, `1px` solid border, `16px` bold icons, `includeFontPadding: false`).
- Flattened `CommercialTabBar`'s compact desktop floating dock to solid `#FFFFFF` with a crisp `1.5px` `#B0D2F4` border (`borderRadius: 12`, active tab `borderRadius: 8`, zero blur/shadow).
- Audited and removed all drop shadows, `elevation`, `boxShadow`, and `backdropFilter` across `src/app`, `src/components/travel`, and `src/components/ui` (`0` remaining).

### Screen-by-Screen Button Position Re-Alignment
- **Home (`(tabs)/index.tsx`):** Unified `searchPill` + `aiShortcutBtn` to exact `44px` height & `10px` radius, aligned `newTripBtn` (`40px`, `10px` radius) and `heroCaretPill` (`26×26`, `8px` radius), left-aligned `floatingDestBadge` over the scenic stage, aligned `"Tìm thêm"` / `"Xem tất cả"` links with right carets, and aligned the desktop `plannerBanner` CTA on the right.
- **Map (`(tabs)/explore.tsx`):** Matched `destBtn`, `searchInputWrap`, and `modeBtn` to exact `40px` height & `10px` radius; unified category/filter chips (`32px`, `8px` radius); tightened map preview close button to a crisp flat `36×36` (`10px` radius).
- **Trip (`(tabs)/trip.tsx`):** Added `1px` flat border to segmented tab bar (`34px` active tabs), aligned `createPill` (`38px`), `dayActionBtn` (`34px`), `mapChipBtn` (`40px`), and matched stop card bottom controls (`32px` `"Đánh dấu đến"` aligned with `32×32` Up/Down/bottom-right Edit Pencil buttons).
- **AI Assistant (`(tabs)/assistant.tsx`, `AssistantPromptComposer.tsx`):** Flattened desktop chat container (`borderRadius: 16`, zero shadow), grouped `36×36` (`10px` radius, `1px` border) header action buttons, and aligned the composer `+`, input box, and Send button flush on a `38px` baseline (`10px` radius).
- **Search (`app/search.tsx`), Place Detail (`place/[id].tsx`), Saved/Profile (`(tabs)/profile.tsx`), Cards (`PlaceCardV3.tsx`) & 6 Travel Modals:** Matched search `backBtn` + `inputShell` (`42px`, `10px` radius), matched `locationPill` + `sortTriggerBtn` (`30px`, `8px` radius), harmonized hero/lightbox controls (`38×38` / `34px`, `10px` radius), aligned card badges + heart + Add buttons (`8px` radius), and unified all modal `closeBtn` controls to `36×36` (`10px` radius).

### Aesthetic Handwritten Destination Hero Header & Extended Mist Veil (`package.json`, `_layout.tsx`, `tokens.ts`, `highland.ts`, `global.css`, `DynamicDestinationBackdrop.tsx`, `index.tsx`, `theme-contrast.test.mjs`)
- Installed `@expo-google-fonts/dancing-script` (v29, full `vietnamese`, `latin-ext`, and `latin` subsets) and exposed `displayFonts.handwritten` (`DancingScript_700Bold`) + `displayFonts.handwrittenSemiBold` (`DancingScript_600SemiBold`) separately from global `BeVietnamPro` UI tokens, plus Google Fonts web `@import` with `font-synthesis: none` so both web and native render crisp Vietnamese script with zero faux-bolding.
- Restyled the `Khám phá` hero destination header (`"Đà Lạt"` / `"Đà Nẵng"` section) into an editorial travel-journal signature: crisp `#08519C` pin + airy uppercase bold region eyebrow (`11.5px`), flowing `Dancing Script` city headline (`58px`/`74px` desktop, `46px`/`60px` mobile, soft `#EFF3FF` halo, `alignSelf: 'flex-start'`), crisp `rgba(255,255,255,0.94)` circular switcher pill (`28×28` / `26×26`), and a `#08519C` (`65%` opacity) hand-drawn SVG ink-stroke flourish beneath the title.
- Extended the top `#EFF3FF` atmospheric mist veil in `DynamicDestinationBackdrop.tsx` smoothly past the full header and search bar (`0%` `0.97` → `25%` `0.92` → `37%` `0.66` → `49%` `0.18` on desktop; `0%` `0.98` → `26%` `0.92` → `39%` `0.68` on mobile) and tuned `backdropHeight` (`504–640px` desktop / `topInset + 455` mobile) so busy background details (crowds, railings, dark ridges) stay softly veiled behind the title while keeping the mid-hero scenic panorama vibrant.

### Removed Quick Category Cards Strip in Khám Phá (`mobile/src/app/(tabs)/index.tsx`)
- Removed the horizontal Quick Category Cards strip (`Lưu trú / Khách sạn`, `Ẩm thực / Quán ngon`, `Cà phê / View đẹp`, `Tham quan / Khám phá`, `Tiện ích / Cần thiết`), along with `QUICK_CATEGORIES`, the unused `type AppIconName` import, and styles (`catRow`, `catCard`, `catIconBubble`, `catLabel`, `catSub`), letting the `Khám phá` hero connect directly into `Điểm đến nổi bật` and the category poster carousels below.

### 10-Second Auto-Swiping Destination Info & Fun Facts (`destination-insights.ts`, `destination-insights.test.mjs`, `DestinationInsightsCarousel.tsx`, `index.tsx`)
- Removed the `"Đà Lạt · Dữ liệu chuyên sâu"` floating pill over the `Khám phá` scenic hero backdrop.
- Added a dimmed, minimalist `DestinationInsightsCarousel` (`rgba(7, 37, 73, 0.44)` translucent dark-navy scrim with subtle blur, quiet `#C6DBEF` eyebrow label, `#EFF3FF` copy, minimal `4px` dash indicators, and `1.5px` bottom progress hairline) with curated **Thông tin chung** & **Sự thật thú vị** slides for all 8 Vietnamese cities plus destination-agnostic fallbacks — auto-swiping every **10 seconds** (`INSIGHT_AUTO_SWIPE_MS = 10_000`) with hover-to-pause, touch swipe, and tap-to-advance (`0` nested buttons).

### Smooth Hover Zoom-In Effect on Place Previews (`mobile/src/global.css`, `PlaceCardV3.tsx`, `search.tsx`, `index.tsx`, `PreferredLocationPickerModal.tsx`, `place/[id].tsx`)
- Added GPU-composited CSS pointer-hover zoom (`[data-testid='hover-zoom-card']:hover [data-testid='hover-zoom-media']` → `scale(1.075)` over `380ms cubic-bezier(0.22, 1, 0.36, 1)`; `scale(1.035)` on Place Detail hero) with zero React re-renders, clipped cleanly inside rounded card frames, zero flicker over sibling Heart/Add buttons, and full `prefers-reduced-motion` support.

### Khám Phá Header Cleanup (`mobile/src/app/(tabs)/index.tsx`)
- Removed the top-right `"Tạo chuyến"` button and its styles (`newTripBtn`, `newTripBtnText`) from the `Khám phá` destination header bar.

### Comfortable Line Spacing & Vertical Rhythm (`global.css`, `themed-text.tsx`, `travel-primitives.tsx`, `PlaceCardV3.tsx`, `AssistantPromptComposer.tsx`, `index.tsx`, `trip.tsx`, `assistant.tsx`, `profile.tsx`, `place/[id].tsx`, `search.tsx`)
- Added base `line-height: 1.55` in `global.css` and relaxed tight `lineHeight` ratios across all major screens so Vietnamese diacritics breathe comfortably (`Khám Phá` section headings `32px/38px` & `contentColumn` gap `22px`, poster card titles `23px/25px`, AI chat bubbles `24px`, itinerary stop titles/notes `23px/21px`, Place Detail title/tips `35px/23px`, Search & Hồ Sơ cards `gap: 18–22px`).

### Wide Horizontal Destination Preview Strip & Larger Section Titles (`mobile/src/app/(tabs)/index.tsx`)
- Styled `Điểm đến nổi bật` cards as Skyscanner-inspired wide horizontal landscape banners (`248×112` desktop / `196×96` mobile, `borderRadius: 12`) with a minimal top-left region tag (`#EFF3FF` / solid `#08519C` when selected), large bold white bottom-left destination name over `PosterScrimGradient`, and a centered `#08519C` downward pointer notch beneath the active city card — giving crisp visual contrast against the tall `4:5` place poster cards below.
- Increased every `Khám Phá` section title to editorial `Be Vietnam Pro` ExtraBold (`26px` desktop / `22px` mobile, tight tracking, increased section top breathing room) so section hierarchies stand out cleanly above the horizontal destination and poster card carousels.

### Editorial Poster-Style Preview Cards (`mobile/src/utils/poster-card.ts`, `mobile/tests/poster-card.test.mjs`, `mobile/src/components/travel/PosterScrimGradient.tsx`, `mobile/src/components/travel/PlaceCardV3.tsx`, `mobile/src/app/search.tsx`, `mobile/src/components/travel/PreferredLocationPickerModal.tsx`)
- Created `formatShortAreaTag()`, `formatPosterMetaLine()`, `sanitizeSvgId()`, and reusable `PosterScrimGradient` (`#072549` smooth bottom scrim) to render Trip.com-inspired full-bleed `4:5` poster preview cards across Home carousels, Search visual grids, Destination Switcher cards, Stay Picker cards, Place Detail nearby cards, and AI Assistant place lists.
- Top-left solid `#FFFFFF` category badge, top-right `#FFFFFF` circular flat-solid Heart toggle, bottom frosted `#EFF3FF` area & status/distance chips, bold white 2-line title, `4.7/5 · price` subtitle, and strict DOM-sibling bottom-right `+ Thêm` button (`NESTED_INTERACTIVE_COUNT=0`).

### Navigation & Hồ Sơ Restructure (`mobile/src/app/(tabs)/_layout.tsx`, `mobile/src/app/(tabs)/profile.tsx`, `mobile/src/components/v2/SocialImportModal.tsx`)
- Renamed the 5th navigation tab from **"Đã lưu"** (`heart`) to **"Hồ Sơ"** (`user` flat solid icon) across desktop floating dock and mobile tab bar.
- Removed the separate top-level `Đã lưu | Hồ sơ` split toggle in `profile.tsx` and moved the entire **Đã Lưu** section directly inside the unified **Hồ Sơ** screen (Account Summary → integrated **Đã Lưu** card with count badge, compact empty-state CTA, 2-column desktop saved grid, and `"Xem tất cả"` / `"Thu gọn"` toggle for >4 items → **Thông tin & Sở thích du lịch** card → aligned Save & Logout buttons).

---

## 2. Full-Landscape High-Resolution Preview Images on Desktop UI

### High-Resolution URL & Framing Helper (`mobile/src/utils/image-url.ts`, `mobile/tests/image-url.test.mjs`)
- Added `optimizePreviewImageUrl(rawUrl, { isDesktop, variant })`:
  - Automatically upgrades Unsplash remote images on desktop to `w=1920&q=88` (`hero`), `w=1200&q=85` (`card`), and `w=640&q=82` (`thumb`), and upgrades Google Photos (`=w...`) to full landscape width, while preserving lean mobile sizes and leaving local `/api/v1/places/photos/*` endpoints unchanged.
- Added `getDesktopHeroFitMode(naturalWidth, naturalHeight)`:
  - Keeps true landscape photos (`aspect >= 1.25`) edge-to-edge (`cover`) across the `16:9` desktop hero, while framing square/portrait photos (`aspect < 1.25`) cleanly (`contain`) over a soft blurred full-landscape ambient layer so subjects are never harshly cropped.

### Upgraded Destination Hero Assets (`backend/data/destinations.json`, `backend/static/places/dalat-hero-hd.jpg`, `mobile/src/features/travel/context.tsx`)
- Replaced Đà Lạt's low-res `640×443` `dl-sg-008.jpg` hero with a crisp 2K `2048×1150` (`16:9`) aerial panorama (`dalat-hero-hd.jpg`) served via `/api/v1/places/photos/dalat-hero-hd.jpg`.
- Upgraded all 7 other Vietnamese destination heroes (`danang`, `hoian`, `phuquoc`, `hanoi`, `hcmc`, `nhatrang`, `sapa`) and the fallback photo in `DynamicDestinationBackdrop.tsx` from `w=1080&q=80` to `w=1920&q=88`.

### Screen-by-Screen Desktop Landscape Framing
- **Place Detail (`mobile/src/app/place/[id].tsx`):**
  - Expanded desktop hero to full `contentMaxWidth` (`960–1120px`) with `aspectRatio: 16 / 9` (`maxHeight: 380–600px`), smart ambient framing for square/portrait photos, and strict zero-nested-`<button>` DOM sibling controls.
  - Added a clickable **Full-Resolution Landscape Lightbox Modal** (triggered by tapping the hero photo or the bottom-right `Xem toàn ảnh` pill; closes via `Escape` key, close button, or backdrop tap).
- **Home Discovery (`mobile/src/components/travel/DynamicDestinationBackdrop.tsx`, `mobile/src/app/(tabs)/index.tsx`):**
  - Scaled desktop backdrop height dynamically (`480–620px`), opened up the desktop SVG mist veil's center transparency window, expanded `scenicStage` to `minHeight: 210`, and widened destination switcher cards to `204px` with `16:9` full-landscape thumbnails.
- **Place Cards (`mobile/src/components/travel/PlaceCardV3.tsx`):**
  - Upgraded desktop vertical/compact cards (`width: 312`, `aspectRatio: 16 / 9`) and replaced cramped `88×88` square horizontal thumbnails (used in Explore sidebar, map preview, and Saved grid) with `156×92` landscape frames on desktop.
- **Search & Preferred Location Picker (`mobile/src/app/search.tsx`, `mobile/src/components/travel/PreferredLocationPickerModal.tsx`):**
  - Replaced fixed `118px` / `112px` media strips on desktop with responsive `aspectRatio: 16 / 9` cards, widened the picker sheet to `820px` on desktop, and upgraded must-visit row thumbs from `52×52` square to `96×58` landscape.

---

## 3. Desktop UI Refinement & Smaller Floating Toolbar

### Responsive Core (`mobile/src/utils/responsive.ts`, `mobile/src/hooks/use-desktop-layout.ts`, `mobile/tests/responsive.test.mjs`)
- Added pure desktop viewport metrics (`DESKTOP_BREAKPOINT = 860`, `WIDE_DESKTOP_BREAKPOINT = 1180`, `DESKTOP_FLOATING_DOCK_HEIGHT = 44`, `DESKTOP_FLOATING_DOCK_CLEARANCE = 84`) and `chunkItems` grid helper, keeping native mobile layouts 100% untouched.

### Compact Floating Desktop Toolbar (`mobile/src/app/(tabs)/_layout.tsx`)
- Replaced the full-width bottom tab slab on desktop web (`>= 860px`) with a smaller, centered **44px frosted-glass floating pill dock** (`bottom: 14`, `backdrop-filter: blur(18px) saturate(165%)`, horizontal icon + label pills, pointer hover states, `#006EC7` solid active pill).

### Screen-by-Screen Desktop Refinements
- **Bản đồ (`(tabs)/explore.tsx`):** Desktop side-by-side split layout (left scrollable `370–420px` place list + right full-height Leaflet map with preview card lifted above the floating toolbar).
- **Trợ lý AI (`(tabs)/assistant.tsx`):** Centered elevated white Messenger card (`maxWidth: 860`, `marginBottom: 72`, `borderRadius: 20`) over `#F2F8FF` so the inline composer never overlaps the floating dock.
- **Tìm kiếm (`app/search.tsx`):** Expanded to `960–1120px` with dynamic 3-column / 4-column visual photo grids.
- **Khám phá (`(tabs)/index.tsx`), Chuyến đi (`(tabs)/trip.tsx`), Đã lưu (`(tabs)/profile.tsx`) & Chi tiết địa điểm (`place/[id].tsx`):** Expanded responsive max-widths (`960–1120px`), added bottom dock clearance (`84px`), horizontal desktop headers, 2-column saved places grid, framed rounded desktop hero photo (`340px`), and subtle desktop scrollbars + pointer cursors in `mobile/src/global.css`.

---

## 4. Nested `<button>` DOM Nesting Fix

### Root Cause
In `react-native-web` (`0.21+`) + React 19, `<Pressable accessibilityRole="button">` renders a native HTML `<button>` element. Wrapping an entire card in `<Pressable accessibilityRole="button">` while rendering child action buttons (Save Heart, Add-to-Trip, inline links, or modal sheet actions) as inner `<Pressable>` elements produced invalid `<button><button>...</button></button>` HTML, triggering React DOM's `validateDOMNesting` console error (`<button> cannot contain a nested <button>`) and risking click event bubbling on Web.

### Changes Implemented
- **`mobile/src/components/travel/PlaceCardV3.tsx` (both vertical & horizontal variants):**
  - Replaced the outer card `<Pressable>` wrapper with a non-interactive `<View>` container.
  - Made the media thumbnail/hero (`StyleSheet.absoluteFill` under non-blocking badges), card title/address section, and price/info footer clean sibling `<Pressable>` elements.
  - Kept the Save/Heart button (`heartBtn` / `miniHeart`) and Add-to-Trip button (`addBtn` / `hAddBtn`) as strict DOM siblings so there are zero nested `<button>` elements and action taps never bubble into card navigation.
- **`mobile/src/components/travel/TripWizardModal.tsx`:**
  - Removed the redundant nested `<Pressable>` around `"Dùng mức này"` inside the clickable AI budget preview card (`aiEstimateCard`), keeping the whole card tappable in `MANUAL` mode with zero nesting.
- **`mobile/src/components/v2/PlanBuilderModal.tsx`:**
  - Refactored Drawer 5's action menu modal (`actionMenuAct`) from a wrapping `<Pressable style={s.subBackdrop}>` to a `<View style={s.subBackdrop}>` with a sibling `<Pressable style={StyleSheet.absoluteFill} />` backdrop behind the sheet.

---

## 5. Verification

- **TypeScript AST Scan across all `.tsx` files in `mobile/src`:** `NESTED_INTERACTIVE_COUNT=0` (zero nested `Pressable` / `Touchable*` elements remaining anywhere in the codebase).
- **Flat-Style Shadow/Blur Audit across `mobile/src/app`, `components/travel`, and `components/ui`:** `0` drop shadows, `elevation`, `boxShadow`, or `backdropFilter` properties remaining.
- **Mobile Unit Tests (`destination-insights`, `poster-card`, `theme-contrast`, `icon-style`, `image-url`, `responsive`, `assistant-composer`, `search-sort`, `search-history`, `currency`, `glass-contrast`, `adapt.contract`, `arrival-review`, `places`):** `64 / 64` passed (`0` failures), including 10s destination insights, poster metadata formatting, full WCAG AA/AAA contrast validation, and 6-shade palette verification.
- **Legacy Color Audit (`mobile/src`):** `0` stale pre-palette blue hex values remaining.
- **Backend Verification (`tests/test_travel_v3.py` & `/api/v1/places/photos/dalat-hero-hd.jpg` endpoint check):** `7 / 7` passed (`200 OK`, `665,583` bytes JPEG, all 8 destination hero URLs verified).
- **Mobile ESLint (`npm.cmd run lint`):** Passed with `0` errors, `0` warnings.
- **Mobile TypeScript (`npx.cmd tsc --noEmit`):** Passed with `0` errors.
