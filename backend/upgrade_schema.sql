-- Upgrade schema for Solo Travelling Assistant v2
-- Additive tables only: preserves 100% compatibility with legacy itinerary_schema.sql

CREATE TABLE IF NOT EXISTS rider_profiles (
    user_id TEXT PRIMARY KEY NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
    display_name TEXT,
    vehicle_type TEXT NOT NULL DEFAULT 'SCOOTER'
        CHECK (vehicle_type IN ('SCOOTER', 'UNDERBONE', 'MANUAL_CLUTCH')),
    experience_level TEXT NOT NULL DEFAULT 'BEGINNER'
        CHECK (experience_level IN ('BEGINNER', 'INTERMEDIATE', 'EXPERIENCED')),
    mountain_pass_comfort TEXT NOT NULL DEFAULT 'LOW'
        CHECK (mountain_pass_comfort IN ('LOW', 'MEDIUM', 'HIGH')),
    max_continuous_ride_minutes INTEGER NOT NULL DEFAULT 90
        CHECK (max_continuous_ride_minutes BETWEEN 30 AND 240),
    avoid_night_riding INTEGER NOT NULL DEFAULT 1 CHECK (avoid_night_riding IN (0, 1)),
    budget_tier TEXT NOT NULL DEFAULT 'MODERATE'
        CHECK (budget_tier IN ('BUDGET', 'MODERATE', 'COMFORT')),
    travel_styles_json TEXT NOT NULL DEFAULT '["nature","coffee","food"]',
    preferred_stay_style TEXT NOT NULL DEFAULT 'HOMESTAY',
    dietary_or_notes TEXT DEFAULT '',
    emergency_contact_name TEXT DEFAULT '',
    emergency_contact_phone TEXT DEFAULT '',
    ai_memory_summary TEXT DEFAULT '',
    onboarding_completed INTEGER NOT NULL DEFAULT 0 CHECK (onboarding_completed IN (0, 1)),
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS custom_places (
    place_id TEXT PRIMARY KEY NOT NULL,
    user_id TEXT NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    category TEXT NOT NULL CHECK (category IN ('STAY', 'COFFEE', 'FOOD', 'SIGHTSEEING', 'EN_ROUTE_REST', 'UTILITY')),
    area TEXT NOT NULL DEFAULT 'DALAT_CENTER',
    address TEXT DEFAULT '',
    lat REAL NOT NULL,
    lng REAL NOT NULL,
    environment TEXT NOT NULL DEFAULT 'MIXED' CHECK (environment IN ('INDOOR', 'OUTDOOR', 'MIXED')),
    road_difficulty TEXT NOT NULL DEFAULT 'EASY' CHECK (road_difficulty IN ('EASY', 'MODERATE', 'STEEP_PASS')),
    solo_friendly INTEGER NOT NULL DEFAULT 1,
    price_min_vnd INTEGER DEFAULT 0,
    price_max_vnd INTEGER DEFAULT 0,
    interests_json TEXT NOT NULL DEFAULT '["coffee"]',
    visit_duration_minutes INTEGER DEFAULT 60,
    opening_hours_json TEXT NOT NULL DEFAULT '{"open":"07:00","close":"21:00"}',
    social_highlights_json TEXT NOT NULL DEFAULT '[]',
    solo_tips TEXT DEFAULT '',
    warnings_json TEXT NOT NULL DEFAULT '[]',
    source_platform TEXT DEFAULT 'USER_IMPORT',
    raw_review_excerpt TEXT DEFAULT '',
    image_url TEXT DEFAULT '',
    zone_id TEXT NOT NULL DEFAULT 'city_center',
    route_tag TEXT NOT NULL DEFAULT 'central_loop',
    elevation_level INTEGER NOT NULL DEFAULT 2 CHECK (elevation_level BETWEEN 1 AND 5),
    time_of_day_tags_json TEXT NOT NULL DEFAULT '["morning","afternoon"]',
    sunset_sunrise_dependent INTEGER NOT NULL DEFAULT 0 CHECK (sunset_sunrise_dependent IN (0, 1)),
    celestial_window TEXT,
    energy_level TEXT NOT NULL DEFAULT 'low' CHECK (energy_level IN ('low', 'medium', 'high')),
    typical_duration_min INTEGER NOT NULL DEFAULT 45,
    typical_duration_max INTEGER NOT NULL DEFAULT 90,
    venue_type TEXT NOT NULL DEFAULT 'mixed' CHECK (venue_type IN ('indoor', 'outdoor', 'mixed')),
    rain_friendly INTEGER NOT NULL DEFAULT 0 CHECK (rain_friendly IN (0, 1)),
    rain_tolerance_score REAL NOT NULL DEFAULT 0.50,
    solo_vibe TEXT NOT NULL DEFAULT 'neutral' CHECK (solo_vibe IN ('introvert_friendly', 'social', 'neutral', 'romantic', 'group_oriented')),
    solo_suitability_score REAL NOT NULL DEFAULT 0.75,
    safety_level_night INTEGER NOT NULL DEFAULT 4 CHECK (safety_level_night BETWEEN 1 AND 5),
    safety_score_night REAL NOT NULL DEFAULT 0.80,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS chat_messages (
    message_id TEXT PRIMARY KEY NOT NULL,
    user_id TEXT NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
    session_id TEXT NOT NULL DEFAULT 'default',
    role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
    content TEXT NOT NULL,
    rich_cards_json TEXT NOT NULL DEFAULT '[]',
    quick_replies_json TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_chat_messages_user_time
    ON chat_messages (user_id, session_id, created_at);

CREATE TABLE IF NOT EXISTS itinerary_metadata (
    itinerary_id TEXT PRIMARY KEY NOT NULL REFERENCES itineraries(itinerary_id) ON DELETE CASCADE,
    title TEXT NOT NULL DEFAULT 'Hành trình TP.HCM ⇄ Đà Lạt',
    stay_place_id TEXT,
    stay_place_name TEXT,
    budget_tier TEXT DEFAULT 'MODERATE',
    estimated_budget_json TEXT NOT NULL DEFAULT '{}',
    day_themes_json TEXT NOT NULL DEFAULT '{}',
    activity_notes_json TEXT NOT NULL DEFAULT '{}',
    ai_summary TEXT DEFAULT '',
    ai_mode TEXT DEFAULT 'GEMINI',
    extra_config_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS trip_checklists (
    item_id TEXT PRIMARY KEY NOT NULL,
    itinerary_id TEXT NOT NULL REFERENCES itineraries(itinerary_id) ON DELETE CASCADE,
    category TEXT NOT NULL CHECK (category IN ('VEHICLE', 'GEAR', 'STAY_DOCS', 'SAFETY')),
    title TEXT NOT NULL,
    reason TEXT DEFAULT '',
    is_checked INTEGER NOT NULL DEFAULT 0 CHECK (is_checked IN (0, 1)),
    sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_checklists_itinerary
    ON trip_checklists (itinerary_id, sort_order);

CREATE TABLE IF NOT EXISTS trip_tracking_state (
    itinerary_id TEXT PRIMARY KEY NOT NULL REFERENCES itineraries(itinerary_id) ON DELETE CASCADE,
    current_phase TEXT NOT NULL DEFAULT 'PREP'
        CHECK (current_phase IN ('PREP', 'EN_ROUTE_TO_DALAT', 'IN_DALAT', 'EN_ROUTE_HOME', 'COMPLETED')),
    current_lat REAL,
    current_lng REAL,
    active_day_number INTEGER NOT NULL DEFAULT 1,
    active_activity_id TEXT,
    safety_checkin_active INTEGER NOT NULL DEFAULT 0 CHECK (safety_checkin_active IN (0, 1)),
    safety_checkin_due_at TEXT,
    safety_checkin_note TEXT DEFAULT '',
    safety_status TEXT NOT NULL DEFAULT 'IDLE'
        CHECK (safety_status IN ('IDLE', 'ACTIVE', 'CHECKED_IN', 'OVERDUE')),
    simulation_enabled INTEGER NOT NULL DEFAULT 0 CHECK (simulation_enabled IN (0, 1)),
    simulation_progress REAL NOT NULL DEFAULT 0.0,
    last_weather_alert TEXT DEFAULT '',
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS trip_journal_entries (
    entry_id TEXT PRIMARY KEY NOT NULL,
    itinerary_id TEXT NOT NULL REFERENCES itineraries(itinerary_id) ON DELETE CASCADE,
    activity_id TEXT,
    place_name TEXT DEFAULT '',
    note TEXT NOT NULL,
    mood TEXT DEFAULT 'GREAT',
    actual_cost_vnd INTEGER DEFAULT 0,
    created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_journal_itinerary
    ON trip_journal_entries (itinerary_id, created_at);

CREATE TABLE IF NOT EXISTS quick_adapt_proposals (
    proposal_id TEXT PRIMARY KEY NOT NULL,
    itinerary_id TEXT NOT NULL REFERENCES itineraries(itinerary_id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
    scenario TEXT NOT NULL,
    base_version INTEGER NOT NULL,
    payload_json TEXT NOT NULL,
    decision TEXT CHECK (decision IN ('ACCEPT', 'REJECT')),
    selected_option_id TEXT,
    created_at TEXT NOT NULL,
    decided_at TEXT
);
