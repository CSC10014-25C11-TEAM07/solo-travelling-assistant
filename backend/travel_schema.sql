-- Solo Travelling v3 Commercial Multi-Destination & Multi-Trip Schema
-- Additive tables only: preserves 100% compatibility with existing users, sessions, and legacy tables.

CREATE TABLE IF NOT EXISTS traveler_profiles (
    user_id TEXT PRIMARY KEY NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
    display_name TEXT NOT NULL DEFAULT '',
    home_city TEXT NOT NULL DEFAULT 'TP. Hồ Chí Minh',
    default_transport TEXT NOT NULL DEFAULT 'LOCAL_ONLY'
        CHECK (default_transport IN ('FLIGHT', 'CAR', 'BUS', 'TRAIN', 'MOTORBIKE', 'LOCAL_ONLY')),
    default_group TEXT NOT NULL DEFAULT 'SOLO'
        CHECK (default_group IN ('SOLO', 'COUPLE', 'FRIENDS', 'FAMILY')),
    budget_tier TEXT NOT NULL DEFAULT 'MODERATE'
        CHECK (budget_tier IN ('BUDGET', 'MODERATE', 'COMFORT', 'LUXURY')),
    travel_styles_json TEXT NOT NULL DEFAULT '["nature","food","coffee","culture"]',
    preferred_stay_style TEXT NOT NULL DEFAULT 'HOTEL',
    fitness_level TEXT NOT NULL DEFAULT 'MODERATE'
        CHECK (fitness_level IN ('LIGHT', 'MODERATE', 'ACTIVE')),
    daily_rhythm TEXT NOT NULL DEFAULT 'BALANCED'
        CHECK (daily_rhythm IN ('EARLY_BIRD', 'BALANCED', 'LATE_RISER')),
    preferred_pace TEXT NOT NULL DEFAULT 'BALANCED'
        CHECK (preferred_pace IN ('RELAXED', 'BALANCED', 'PACKED')),
    dietary_notes TEXT NOT NULL DEFAULT '',
    emergency_contact_name TEXT NOT NULL DEFAULT '',
    emergency_contact_phone TEXT NOT NULL DEFAULT '',
    ai_memory_summary TEXT NOT NULL DEFAULT '',
    custom_mood_tags_json TEXT NOT NULL DEFAULT '[]',
    custom_checkin_tags_json TEXT NOT NULL DEFAULT '[]',
    onboarding_completed INTEGER NOT NULL DEFAULT 0 CHECK (onboarding_completed IN (0, 1)),
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS saved_places (
    user_id TEXT NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
    place_id TEXT NOT NULL,
    destination_id TEXT NOT NULL DEFAULT 'dalat',
    collection_name TEXT NOT NULL DEFAULT 'Yêu thích',
    place_snapshot_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL,
    PRIMARY KEY (user_id, place_id)
);

CREATE INDEX IF NOT EXISTS idx_saved_places_user_dest
    ON saved_places (user_id, destination_id, created_at DESC);

CREATE TABLE IF NOT EXISTS trips (
    trip_id TEXT PRIMARY KEY NOT NULL,
    user_id TEXT NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
    destination_id TEXT NOT NULL,
    destination_name TEXT NOT NULL,
    destination_lat REAL NOT NULL,
    destination_lng REAL NOT NULL,
    title TEXT NOT NULL,
    cover_image_url TEXT NOT NULL DEFAULT '',
    start_date TEXT NOT NULL,
    end_date TEXT NOT NULL,
    arrival_time TEXT NOT NULL DEFAULT '11:00',
    departure_time TEXT NOT NULL DEFAULT '16:00',
    transport_mode TEXT NOT NULL DEFAULT 'LOCAL_ONLY'
        CHECK (transport_mode IN ('FLIGHT', 'CAR', 'BUS', 'TRAIN', 'MOTORBIKE', 'LOCAL_ONLY')),
    travel_group TEXT NOT NULL DEFAULT 'SOLO'
        CHECK (travel_group IN ('SOLO', 'COUPLE', 'FRIENDS', 'FAMILY')),
    pace TEXT NOT NULL DEFAULT 'BALANCED'
        CHECK (pace IN ('RELAXED', 'BALANCED', 'PACKED')),
    budget_vnd INTEGER,
    interests_json TEXT NOT NULL DEFAULT '["nature","food","coffee"]',
    origin_json TEXT,
    party_json TEXT,
    stay_json TEXT,
    status TEXT NOT NULL DEFAULT 'ACTIVE'
        CHECK (status IN ('PLANNING', 'ACTIVE', 'COMPLETED', 'ARCHIVED')),
    is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
    ai_summary TEXT NOT NULL DEFAULT '',
    version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    CHECK (start_date <= end_date)
);

CREATE INDEX IF NOT EXISTS idx_trips_user_active
    ON trips (user_id, is_active DESC, updated_at DESC);

CREATE TABLE IF NOT EXISTS trip_days (
    day_id TEXT PRIMARY KEY NOT NULL,
    trip_id TEXT NOT NULL REFERENCES trips(trip_id) ON DELETE CASCADE,
    day_number INTEGER NOT NULL CHECK (day_number >= 1),
    date TEXT NOT NULL,
    title TEXT NOT NULL DEFAULT '',
    zone_label TEXT NOT NULL DEFAULT '',
    notes TEXT NOT NULL DEFAULT '',
    UNIQUE (trip_id, day_number),
    UNIQUE (trip_id, date)
);

CREATE TABLE IF NOT EXISTS trip_items (
    item_id TEXT PRIMARY KEY NOT NULL,
    day_id TEXT NOT NULL REFERENCES trip_days(day_id) ON DELETE CASCADE,
    sort_order INTEGER NOT NULL DEFAULT 0,
    item_type TEXT NOT NULL DEFAULT 'SIGHTSEEING'
        CHECK (item_type IN ('SIGHTSEEING', 'FOOD', 'CAFE', 'STAY', 'TRANSPORT', 'ACTIVITY', 'NOTE')),
    place_id TEXT,
    title TEXT NOT NULL,
    address TEXT NOT NULL DEFAULT '',
    lat REAL,
    lng REAL,
    start_time TEXT NOT NULL,
    end_time TEXT NOT NULL,
    duration_minutes INTEGER NOT NULL DEFAULT 60 CHECK (duration_minutes >= 1),
    estimated_cost_vnd INTEGER NOT NULL DEFAULT 0 CHECK (estimated_cost_vnd >= 0),
    booking_code TEXT NOT NULL DEFAULT '',
    notes TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'PLANNED'
        CHECK (status IN ('PLANNED', 'VISITED', 'SKIPPED')),
    image_url TEXT NOT NULL DEFAULT '',
    environment TEXT NOT NULL DEFAULT 'MIXED',
    time_locked INTEGER NOT NULL DEFAULT 0,
    leg_json TEXT,
    opening_hours_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_trip_items_day_order
    ON trip_items (day_id, sort_order, start_time);

CREATE TABLE IF NOT EXISTS trip_bookings (
    booking_id TEXT PRIMARY KEY NOT NULL,
    trip_id TEXT NOT NULL REFERENCES trips(trip_id) ON DELETE CASCADE,
    booking_type TEXT NOT NULL DEFAULT 'STAY'
        CHECK (booking_type IN ('STAY', 'FLIGHT', 'BUS', 'TRAIN', 'CAR_RENTAL', 'TICKET', 'OTHER')),
    provider_name TEXT NOT NULL DEFAULT '',
    title TEXT NOT NULL,
    confirmation_code TEXT NOT NULL DEFAULT '',
    check_in_date TEXT NOT NULL DEFAULT '',
    check_out_date TEXT NOT NULL DEFAULT '',
    cost_vnd INTEGER NOT NULL DEFAULT 0 CHECK (cost_vnd >= 0),
    address TEXT NOT NULL DEFAULT '',
    lat REAL,
    lng REAL,
    notes TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'CONFIRMED'
        CHECK (status IN ('PLANNED', 'CONFIRMED', 'CANCELLED')),
    created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_trip_bookings_trip
    ON trip_bookings (trip_id, created_at DESC);

CREATE TABLE IF NOT EXISTS trip_expenses (
    expense_id TEXT PRIMARY KEY NOT NULL,
    trip_id TEXT NOT NULL REFERENCES trips(trip_id) ON DELETE CASCADE,
    day_number INTEGER,
    item_id TEXT,
    category TEXT NOT NULL DEFAULT 'OTHER'
        CHECK (category IN ('STAY', 'TRANSPORT', 'FOOD', 'ACTIVITIES', 'SHOPPING', 'OTHER')),
    title TEXT NOT NULL,
    amount_vnd INTEGER NOT NULL CHECK (amount_vnd >= 0),
    note TEXT NOT NULL DEFAULT '',
    spent_at TEXT NOT NULL,
    created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_trip_expenses_trip
    ON trip_expenses (trip_id, created_at DESC);

CREATE TABLE IF NOT EXISTS trip_checklists_v3 (
    item_id TEXT PRIMARY KEY NOT NULL,
    trip_id TEXT NOT NULL REFERENCES trips(trip_id) ON DELETE CASCADE,
    category TEXT NOT NULL DEFAULT 'OTHER'
        CHECK (category IN ('DOCUMENTS', 'CLOTHING', 'TECH', 'HEALTH', 'TRANSPORT', 'OTHER')),
    title TEXT NOT NULL,
    reason TEXT NOT NULL DEFAULT '',
    is_checked INTEGER NOT NULL DEFAULT 0 CHECK (is_checked IN (0, 1)),
    sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_trip_checklists_v3_trip
    ON trip_checklists_v3 (trip_id, sort_order);

CREATE TABLE IF NOT EXISTS replan_proposals_v3 (
    proposal_id TEXT PRIMARY KEY NOT NULL,
    trip_id TEXT NOT NULL REFERENCES trips(trip_id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
    day_number INTEGER NOT NULL,
    scenario TEXT NOT NULL,
    base_version INTEGER NOT NULL,
    payload_json TEXT NOT NULL,
    decision TEXT CHECK (decision IN ('ACCEPT', 'REJECT')),
    selected_option_id TEXT,
    created_at TEXT NOT NULL,
    decided_at TEXT
);

CREATE TABLE IF NOT EXISTS assistant_messages_v3 (
    message_id TEXT PRIMARY KEY NOT NULL,
    user_id TEXT NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
    session_id TEXT NOT NULL DEFAULT 'default',
    role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
    content TEXT NOT NULL,
    rich_cards_json TEXT NOT NULL DEFAULT '[]',
    quick_replies_json TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_assistant_messages_v3_user
    ON assistant_messages_v3 (user_id, session_id, created_at);

-- Strongly-typed AI scheduling metadata store (5-group Master Schema) for every curated / synced location.
CREATE TABLE IF NOT EXISTS location_metadata (
    place_id TEXT PRIMARY KEY NOT NULL,
    destination_id TEXT NOT NULL DEFAULT 'dalat',
    name TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT 'SIGHTSEEING',

    -- 1.1 Geospatial & Routing Group
    zone_id TEXT NOT NULL DEFAULT 'city_center',
    route_tag TEXT NOT NULL DEFAULT 'central_loop',
    lat REAL NOT NULL CHECK (lat BETWEEN -90.0 AND 90.0),
    lng REAL NOT NULL CHECK (lng BETWEEN -180.0 AND 180.0),
    elevation_level INTEGER NOT NULL DEFAULT 2 CHECK (elevation_level BETWEEN 1 AND 5),
    elevation_tier TEXT NOT NULL DEFAULT 'gentle'
        CHECK (elevation_tier IN ('flat', 'gentle', 'moderate_hill', 'steep_hill', 'mountain_pass')),
    elevation_warning INTEGER NOT NULL DEFAULT 0 CHECK (elevation_warning IN (0, 1)),

    -- 1.2 Temporal Constraints Group
    open_time TEXT NOT NULL DEFAULT '07:00',
    close_time TEXT NOT NULL DEFAULT '21:30',
    min_duration_mins INTEGER NOT NULL DEFAULT 45 CHECK (min_duration_mins >= 10),
    max_duration_mins INTEGER NOT NULL DEFAULT 90 CHECK (max_duration_mins >= min_duration_mins),
    best_time_tags_json TEXT NOT NULL DEFAULT '["morning","afternoon"]',
    time_of_day_tags_json TEXT NOT NULL DEFAULT '["morning","afternoon"]',
    sunset_sunrise_dependent INTEGER NOT NULL DEFAULT 0 CHECK (sunset_sunrise_dependent IN (0, 1)),
    celestial_window TEXT CHECK (celestial_window IS NULL OR celestial_window IN ('sunrise', 'sunset', 'both')),
    typical_duration_min INTEGER NOT NULL DEFAULT 45 CHECK (typical_duration_min >= 10),
    typical_duration_max INTEGER NOT NULL DEFAULT 90 CHECK (typical_duration_max >= typical_duration_min),
    operating_hours_json TEXT NOT NULL DEFAULT '{"open":"07:00","close":"21:30"}',

    -- 1.3 Biological & Vibe Group
    venue_purpose TEXT NOT NULL DEFAULT 'attraction'
        CHECK (venue_purpose IN ('attraction', 'food', 'cafe', 'rest', 'nightlife', 'night_market')),
    energy_level TEXT NOT NULL DEFAULT 'low'
        CHECK (energy_level IN ('low', 'medium', 'high')),
    energy_cost INTEGER NOT NULL DEFAULT -10 CHECK (energy_cost BETWEEN -60 AND 40),
    vibe_tag TEXT NOT NULL DEFAULT 'peaceful'
        CHECK (vibe_tag IN ('acoustic_chill', 'loud_club', 'crowded', 'peaceful', 'nature')),
    is_post_lunch_friendly INTEGER NOT NULL DEFAULT 0 CHECK (is_post_lunch_friendly IN (0, 1)),
    alcohol_served INTEGER NOT NULL DEFAULT 0 CHECK (alcohol_served IN (0, 1)),

    -- 1.4 Weather Context Group
    indoor_outdoor TEXT NOT NULL DEFAULT 'mixed'
        CHECK (indoor_outdoor IN ('indoor', 'outdoor', 'mixed')),
    venue_type TEXT NOT NULL DEFAULT 'mixed'
        CHECK (venue_type IN ('indoor', 'outdoor', 'mixed')),
    rain_friendly INTEGER NOT NULL DEFAULT 0 CHECK (rain_friendly IN (0, 1)),
    rain_tolerance_score REAL NOT NULL DEFAULT 0.50 CHECK (rain_tolerance_score BETWEEN 0.0 AND 1.0),

    -- 1.5 Persona & Budget Group (Solo Traveler)
    solo_rating INTEGER NOT NULL DEFAULT 4 CHECK (solo_rating BETWEEN 1 AND 5),
    solo_vibe TEXT NOT NULL DEFAULT 'neutral'
        CHECK (solo_vibe IN ('introvert_friendly', 'social', 'neutral', 'romantic', 'group_oriented')),
    solo_suitability_score REAL NOT NULL DEFAULT 0.75 CHECK (solo_suitability_score BETWEEN 0.0 AND 1.0),
    is_night_safe INTEGER NOT NULL DEFAULT 1 CHECK (is_night_safe IN (0, 1)),
    safety_level_night INTEGER NOT NULL DEFAULT 4 CHECK (safety_level_night BETWEEN 1 AND 5),
    safety_score_night REAL NOT NULL DEFAULT 0.80 CHECK (safety_score_night BETWEEN 0.0 AND 1.0),
    estimated_cost_vnd INTEGER NOT NULL DEFAULT 0 CHECK (estimated_cost_vnd >= 0),

    updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_location_metadata_dest_zone
    ON location_metadata (destination_id, zone_id, category);

CREATE INDEX IF NOT EXISTS idx_location_metadata_weather
    ON location_metadata (destination_id, rain_friendly, rain_tolerance_score DESC);

CREATE INDEX IF NOT EXISTS idx_location_metadata_solo
    ON location_metadata (destination_id, solo_vibe, safety_level_night);

-- Server-side cache for live-discovered OSM/Nominatim/AI places so detail lookups & add-to-trip never 404
CREATE TABLE IF NOT EXISTS discovered_places (
    place_id TEXT PRIMARY KEY NOT NULL,
    destination_id TEXT NOT NULL DEFAULT 'custom',
    payload_json TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_discovered_places_dest_updated
    ON discovered_places (destination_id, updated_at DESC);

-- ==================== POST-TRIP VERIFICATION, MEMORY & PASSPORT ====================

-- 1. Verified check-in evidence per trip stop (item_id stored without ON DELETE CASCADE so day reflows preserve proof)
CREATE TABLE IF NOT EXISTS trip_stop_checkins (
    checkin_id TEXT PRIMARY KEY NOT NULL,
    trip_id TEXT NOT NULL REFERENCES trips(trip_id) ON DELETE CASCADE,
    item_id TEXT NOT NULL,
    user_id TEXT NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
    place_id TEXT,
    method TEXT NOT NULL CHECK (method IN ('GPS_VERIFIED', 'PHOTO_ASSISTED', 'SELF_LOGGED')),
    user_lat REAL,
    user_lng REAL,
    accuracy_m REAL,
    distance_m REAL,
    implied_speed_kmh REAL,
    flags_json TEXT NOT NULL DEFAULT '[]',
    trust_weight REAL NOT NULL DEFAULT 0.0 CHECK (trust_weight BETWEEN 0.0 AND 1.0),
    mood TEXT NOT NULL DEFAULT '',
    note TEXT NOT NULL DEFAULT '',
    photo_url TEXT NOT NULL DEFAULT '',
    photo_urls_json TEXT NOT NULL DEFAULT '[]',
    actual_cost_vnd INTEGER NOT NULL DEFAULT 0 CHECK (actual_cost_vnd >= 0),
    checked_in_at TEXT NOT NULL,
    client_captured_at TEXT,
    created_at TEXT NOT NULL,
    UNIQUE (trip_id, item_id)
);

CREATE INDEX IF NOT EXISTS idx_trip_stop_checkins_trip
    ON trip_stop_checkins (trip_id, checked_in_at ASC);

CREATE INDEX IF NOT EXISTS idx_trip_stop_checkins_user
    ON trip_stop_checkins (user_id, method, checked_in_at DESC);

-- 2. Permanent trip completion & memory record (1-to-1 with completed trips)
CREATE TABLE IF NOT EXISTS trip_completions (
    trip_id TEXT PRIMARY KEY NOT NULL REFERENCES trips(trip_id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
    verification_tier TEXT NOT NULL CHECK (verification_tier IN ('VERIFIED', 'PARTIALLY_VERIFIED', 'SELF_LOGGED')),
    verification_score INTEGER NOT NULL DEFAULT 0 CHECK (verification_score BETWEEN 0 AND 100),
    verification_summary_json TEXT NOT NULL DEFAULT '{}',
    visited_stops_count INTEGER NOT NULL DEFAULT 0,
    total_meaningful_stops INTEGER NOT NULL DEFAULT 0,
    gps_verified_stops_count INTEGER NOT NULL DEFAULT 0,
    verified_distance_km REAL NOT NULL DEFAULT 0.0,
    actual_spent_vnd INTEGER NOT NULL DEFAULT 0,
    estimated_total_vnd INTEGER NOT NULL DEFAULT 0,
    overall_rating INTEGER CHECK (overall_rating IS NULL OR overall_rating BETWEEN 1 AND 5),
    mood_tag TEXT NOT NULL DEFAULT '',
    highlight_item_id TEXT,
    reflection_note TEXT NOT NULL DEFAULT '',
    persona_title_vi TEXT NOT NULL DEFAULT '',
    ai_recap_vi TEXT NOT NULL DEFAULT '',
    verification_hash TEXT NOT NULL DEFAULT '',
    completed_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_trip_completions_user
    ON trip_completions (user_id, completed_at DESC);

-- 3. Multi-destination Travel Passport Stamps
CREATE TABLE IF NOT EXISTS passport_stamps (
    stamp_id TEXT PRIMARY KEY NOT NULL,
    user_id TEXT NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
    destination_id TEXT NOT NULL,
    destination_name TEXT NOT NULL,
    destination_code TEXT NOT NULL,
    region TEXT NOT NULL DEFAULT '',
    country TEXT NOT NULL DEFAULT 'Việt Nam',
    best_verification_tier TEXT NOT NULL CHECK (best_verification_tier IN ('VERIFIED', 'PARTIALLY_VERIFIED', 'SELF_LOGGED')),
    completed_trips_count INTEGER NOT NULL DEFAULT 1,
    verified_trips_count INTEGER NOT NULL DEFAULT 0,
    first_completed_at TEXT NOT NULL,
    last_completed_at TEXT NOT NULL,
    latest_trip_id TEXT NOT NULL REFERENCES trips(trip_id) ON DELETE CASCADE,
    UNIQUE (user_id, destination_id)
);

CREATE INDEX IF NOT EXISTS idx_passport_stamps_user
    ON passport_stamps (user_id, last_completed_at DESC);

-- 4. Tiered Achievements (LOCKED / BRONZE / SILVER / GOLD)
CREATE TABLE IF NOT EXISTS user_achievements (
    user_id TEXT NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
    achievement_id TEXT NOT NULL,
    tier TEXT NOT NULL DEFAULT 'LOCKED' CHECK (tier IN ('LOCKED', 'BRONZE', 'SILVER', 'GOLD')),
    progress_value REAL NOT NULL DEFAULT 0.0,
    next_target_value REAL NOT NULL DEFAULT 1.0,
    unlocked_at TEXT,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (user_id, achievement_id)
);

