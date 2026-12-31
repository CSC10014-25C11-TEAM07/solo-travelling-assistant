/**
 * Typed API Client for Solo Travelling v3 Commercial Platform (/api/v3).
 */

import { request, saveToken } from '@/features/plan/api';
import { rememberPlaceSnapshots } from '@/services/place-cache';
import type { EstimatedTripSchedule } from '@/utils/trip-schedule-calc';

export async function quickGuestLogin(staySignedIn = true): Promise<{
  access_token: string;
  user: { user_id: string; username: string; is_guest?: boolean };
}> {
  const data = await request('/api/v1/auth/guest-login', { method: 'POST' }, false);
  await saveToken(data.access_token, staySignedIn);
  return data;
}

export type TransportMode = 'FLIGHT' | 'CAR' | 'BUS' | 'TRAIN' | 'MOTORBIKE' | 'LOCAL_ONLY';
export type TravelGroup = 'SOLO' | 'COUPLE' | 'FRIENDS' | 'FAMILY';
export type TripPace = 'RELAXED' | 'BALANCED' | 'PACKED';
export type PlaceCategory =
  | 'STAY'
  | 'FOOD'
  | 'CAFE'
  | 'SIGHTSEEING'
  | 'EXPERIENCE'
  | 'UTILITY'
  | 'EN_ROUTE_REST'
  | 'REST_STOP'
  | 'EV_CHARGING'
  | 'FUEL'
  | 'REPAIR'
  | 'MEDICAL';
export type ExpenseCategoryV3 = 'STAY' | 'TRANSPORT' | 'FOOD' | 'ACTIVITIES' | 'SHOPPING' | 'OTHER';
export type BookingTypeV3 = 'STAY' | 'FLIGHT' | 'BUS' | 'TRAIN' | 'CAR_RENTAL' | 'TICKET' | 'OTHER';
export type ReplanScenarioV3 =
  | 'WEATHER_RAIN'
  | 'RUNNING_LATE'
  | 'LIGHTEN_DAY'
  | 'SWAP_PLACE'
  | 'NEARBY_ESSENTIAL'
  | 'FREEFORM_AI';

export type Destination = {
  destination_id: string;
  slug: string;
  name: string;
  region: string;
  country: string;
  tagline: string;
  description?: string;
  lat: number;
  lng: number;
  center_lat: number;
  center_lng: number;
  hero_image_url: string;
  catalog_status: 'CURATED' | 'LIVE_DISCOVERY';
  avg_daily_budget_vnd?: number;
  highlights?: string[];
  places_count?: number;
};

export type PlaceV3 = {
  place_id: string;
  destination_id: string;
  name: string;
  category: PlaceCategory;
  subcategory?: string;
  distance_source?: "ROAD" | "STRAIGHT_LINE";
  area: string;
  address: string;
  lat: number;
  lng: number;
  dist_to_center_km?: number | null;
  distance_km?: number;
  eta_minutes?: number;
  environment: 'INDOOR' | 'OUTDOOR' | 'MIXED';
  indoor_outdoor?: 'indoor' | 'outdoor' | 'mixed' | 'INDOOR' | 'OUTDOOR' | 'MIXED';
  rating: number;
  review_count?: number | null;
  price_min_vnd: number;
  price_max_vnd: number;
  estimated_cost_vnd?: number;
  price_level?: number;
  interests: string[];
  meal_roles?: string[];
  vibe_tags?: string[];
  visit_duration_minutes?: number;
  opening_hours?: { open: string; close: string };
  open_time?: string;
  close_time?: string;
  zone_id?: string | null;
  route_tag?: string | null;
  elevation_level?: number | null;
  elevation_warning?: boolean | null;
  min_duration_mins?: number | null;
  max_duration_mins?: number | null;
  venue_purpose?: string | null;
  energy_cost?: number | null;
  vibe_tag?: string | null;
  is_post_lunch_friendly?: boolean | null;
  alcohol_served?: boolean | null;
  rain_friendly?: boolean | null;
  rain_tolerance_score?: number | null;
  solo_rating?: number | null;
  solo_vibe?: string | null;
  is_night_safe?: boolean | null;
  safety_level_night?: number | null;
  highlights: string[];
  tips: string;
  warnings: string[];
  image_url: string;
  google_maps_url: string;
  website_url?: string;
  fanpage_url?: string;
  phone?: string;
  source?: string;
  is_open_now?: boolean;
  is_saved?: boolean;
};

export type WeatherDay = {
  date: string;
  temp_min_c: number;
  temp_max_c: number;
  rain_prob_pct: number;
  condition: string;
  icon_code: string;
};

export type DestinationWeather = {
  source: string;
  city_name: string;
  lat: number;
  lng: number;
  current_temp_c: number;
  temp_min_c: number;
  temp_max_c: number;
  rain_prob_pct: number;
  condition: string;
  icon_code: string;
  has_rain_risk: boolean;
  summary: string;
  advisory: string;
  daily: WeatherDay[];
};

export type TransitLeg = {
  distance_km: number;
  duration_minutes: number;
  source?: "OSRM_LIVE" | "ESTIMATED";
  mode: string;
  google_maps_url: string;
};

export type CheckinMethodV3 = 'GPS_VERIFIED' | 'PHOTO_ASSISTED' | 'SELF_LOGGED';
export type VerificationTierV3 = 'VERIFIED' | 'PARTIALLY_VERIFIED' | 'SELF_LOGGED';
export type AchievementTierV3 = 'LOCKED' | 'BRONZE' | 'SILVER' | 'GOLD';
export type CheckinMoodV3 = string;

export type StopCheckinV3 = {
  checkin_id: string;
  trip_id: string;
  item_id: string;
  place_id: string | null;
  method: CheckinMethodV3;
  user_lat: number | null;
  user_lng: number | null;
  accuracy_m: number | null;
  distance_m: number | null;
  implied_speed_kmh: number | null;
  flags: string[];
  trust_weight: number;
  mood: CheckinMoodV3;
  note: string;
  photo_url: string;
  photo_urls?: string[];
  actual_cost_vnd: number;
  checked_in_at: string;
  client_captured_at: string | null;
  created_at: string;
};

export type VerificationCriterionV3 = {
  key: string;
  label_vi: string;
  passed: boolean;
  detail_vi: string;
};

export type TripCompletionRecordV3 = {
  trip_id: string;
  user_id: string;
  verification_tier: VerificationTierV3;
  verification_score: number;
  verification_summary: {
    criteria?: VerificationCriterionV3[];
    reasons_vi?: string[];
    visited_ratio?: number;
    gps_ratio?: number;
    photo_assisted_stops_count?: number;
    teleport_flags_count?: number;
    persona_subtitle_vi?: string;
  };
  visited_stops_count: number;
  total_meaningful_stops: number;
  gps_verified_stops_count: number;
  verified_distance_km: number;
  actual_spent_vnd: number;
  estimated_total_vnd: number;
  overall_rating: number | null;
  mood_tag: string;
  highlight_item_id: string | null;
  reflection_note: string;
  persona_title_vi: string;
  ai_recap_vi: string;
  verification_hash: string;
  completed_at: string;
  updated_at: string;
};

export type PassportStampV3 = {
  stamp_id?: string;
  destination_id: string;
  destination_name: string;
  destination_code: string;
  region: string;
  country: string;
  best_verification_tier: VerificationTierV3;
  completed_trips_count: number;
  verified_trips_count: number;
  first_completed_at?: string;
  last_completed_at: string;
  latest_trip_id?: string;
  motif: string;
  shape: 'CIRCLE' | 'OVAL' | 'HEXAGON' | string;
  accent: string;
};

export type AchievementProgressV3 = {
  achievement_id: string;
  group: 'EXPLORE' | 'EXPERIENCE' | 'SMART' | string;
  group_label_vi: string;
  title_vi: string;
  description_vi: string;
  unit_vi: string;
  icon: string;
  targets: { BRONZE: number; SILVER: number; GOLD: number };
  tier: AchievementTierV3;
  previous_tier?: AchievementTierV3;
  progress_value: number;
  next_target_value: number;
  progress_percent: number;
  unlocked_at: string | null;
};

export type TripCompletionPreviewV3 = {
  preview: {
    verification_tier: VerificationTierV3;
    verification_score: number;
    visited_stops_count: number;
    total_meaningful_stops: number;
    visited_ratio: number;
    gps_verified_stops_count: number;
    photo_assisted_stops_count: number;
    gps_ratio: number;
    verified_distance_km: number;
    teleport_flags_count: number;
    rapid_burst_count: number;
    is_future_trip: boolean;
    actual_spent_vnd: number;
    estimated_total_vnd: number;
    persona_title_vi: string;
    persona_subtitle_vi: string;
    verification_hash: string;
    criteria: VerificationCriterionV3[];
    reasons_vi: string[];
    missing_gps_items: { item_id: string; title: string; start_time: string; reason: string }[];
    unvisited_items: { item_id: string; title: string; start_time: string }[];
  };
  stamp_preview: {
    destination_id: string;
    destination_name: string;
    destination_code: string;
    region: string;
    country: string;
    motif: string;
    shape: string;
    accent: string;
    projected_tier: VerificationTierV3;
  };
  visited_choices: {
    item_id: string;
    title: string;
    day_number: number;
    item_type: string;
    method: CheckinMethodV3;
  }[];
  already_completed: boolean;
};

export type TripRecapV3 = {
  trip: {
    trip_id: string;
    title: string;
    destination_id: string;
    destination_name: string;
    destination_lat: number;
    destination_lng: number;
    cover_image_url: string;
    start_date: string;
    end_date: string;
    days_count: number;
    travel_group: TravelGroup;
    transport_mode: TransportMode;
    budget_vnd: number | null;
    status: string;
  };
  completion: TripCompletionRecordV3;
  stamp: PassportStampV3;
  highlight_stop: {
    item_id: string;
    place_id: string | null;
    title: string;
    item_type: string;
    address: string;
    image_url: string;
    method: CheckinMethodV3;
  } | null;
  footprint_map: {
    center_lat: number;
    center_lng: number;
    total_km: number;
    stops: {
      item_id: string;
      day_number: number;
      title: string;
      item_type: string;
      lat: number;
      lng: number;
      start_time: string;
      method: CheckinMethodV3;
    }[];
  };
  plan_vs_actual: {
    visited_stops_count: number;
    total_meaningful_stops: number;
    gps_verified_stops_count: number;
    actual_spent_vnd: number;
    estimated_total_vnd: number;
    categories: {
      category: ExpenseCategoryV3;
      label_vi: string;
      estimated_vnd: number;
      actual_vnd: number;
    }[];
  };
  memory_photos: {
    item_id: string;
    title: string;
    day_number: number;
    photo_url: string;
    mood: CheckinMoodV3;
    note: string;
    method: CheckinMethodV3;
  }[];
  timeline_days: {
    day_number: number;
    date: string;
    title: string;
    zone_label: string;
    visited_items: {
      item_id: string;
      place_id: string | null;
      title: string;
      item_type: string;
      address: string;
      start_time: string;
      end_time: string;
      image_url: string;
      estimated_cost_vnd: number;
      checkin: StopCheckinV3 | null;
      method: CheckinMethodV3;
      is_highlight: boolean;
    }[];
  }[];
  share_card: {
    title: string;
    destination_name: string;
    date_range: string;
    days_count: number;
    verification_tier: VerificationTierV3;
    verification_hash: string;
    persona_title_vi: string;
    visited_stops_count: number;
    gps_verified_stops_count: number;
    distance_km: number;
    actual_spent_vnd: number;
    highlight_title: string;
    ai_recap_vi: string;
    cover_image_url: string;
  };
};

export type PassportSummaryV3 = {
  stats: {
    completed_trips_count: number;
    verified_trips_count: number;
    destinations_count: number;
    verified_destinations_count: number;
    verified_distance_km: number;
    total_visited_stops: number;
    unlocked_achievements_count: number;
    gold_achievements_count: number;
    total_achievements_count: number;
  };
  stamps: PassportStampV3[];
  achievements: AchievementProgressV3[];
  completed_trips: (TripCompletionRecordV3 & {
    trip_title: string;
    destination_id: string;
    destination_name: string;
    start_date: string;
    end_date: string;
    cover_image_url: string;
    travel_group: TravelGroup;
    budget_vnd: number | null;
    transport_mode: TransportMode;
  })[];
};

export type TripItemV3 = {
  item_id: string;
  day_id: string;
  sort_order: number;
  item_type: 'SIGHTSEEING' | 'FOOD' | 'CAFE' | 'STAY' | 'TRANSPORT' | 'ACTIVITY' | 'NOTE';
  place_id: string | null;
  title: string;
  address: string;
  lat: number | null;
  lng: number | null;
  start_time: string;
  end_time: string;
  duration_minutes: number;
  estimated_cost_vnd: number;
  booking_code: string;
  notes: string;
  status: 'PLANNED' | 'VISITED' | 'SKIPPED';
  image_url: string;
  environment: string;
  opening_hours?: { open?: string; close?: string };
  time_locked?: boolean;
  is_return_to_stay?: boolean;
  is_fixed_milestone?: boolean;
  flexible_time?: boolean;
  transit_from_prev?: TransitLeg | null;
  checkin?: StopCheckinV3 | null;
};

export type TripDayV3 = {
  day_id: string;
  day_number: number;
  date: string;
  title: string;
  zone_label: string;
  notes: string;
  total_distance_km?: number;
  total_transit_minutes?: number;
  stops_count?: number;
  visited_count?: number;
  google_maps_dir_url?: string;
  weather?: WeatherDay | null;
  items: TripItemV3[];
};

export type TripBookingV3 = {
  booking_id: string;
  booking_type: BookingTypeV3;
  provider_name: string;
  title: string;
  confirmation_code: string;
  check_in_date: string;
  check_out_date: string;
  cost_vnd: number;
  address: string;
  notes: string;
  status: 'PLANNED' | 'CONFIRMED' | 'CANCELLED';
};

export type TripExpenseV3 = {
  expense_id: string;
  day_number: number | null;
  category: ExpenseCategoryV3;
  title: string;
  amount_vnd: number;
  note: string;
  spent_at: string;
  created_at: string;
};

export type TripChecklistV3 = {
  item_id: string;
  category: 'DOCUMENTS' | 'CLOTHING' | 'TECH' | 'HEALTH' | 'TRANSPORT' | 'OTHER';
  title: string;
  reason: string;
  is_checked: boolean;
  sort_order: number;
};

export type TripStay = {
  place_id?: string | null;
  name: string;
  address: string;
  lat: number;
  lng: number;
  price_per_night_vnd: number;
  image_url?: string;
  rating?: number;
  confirmation_code?: string;
  provider_name?: string;
};

export type TripSummaryV3 = {
  trip_id: string;
  destination_id: string;
  destination_name: string;
  destination_lat: number;
  destination_lng: number;
  title: string;
  cover_image_url: string;
  start_date: string;
  end_date: string;
  arrival_time: string;
  departure_time: string;
  transport_mode: TransportMode;
  travel_group: TravelGroup;
  pace: TripPace;
  budget_vnd: number | null;
  interests: string[];
  stay: TripStay | null;
  status: 'PLANNING' | 'ACTIVE' | 'COMPLETED' | 'ARCHIVED';
  is_active: boolean;
  ai_summary: string;
  days_count?: number;
  total_items?: number;
  visited_items?: number;
  gps_verified_items?: number;
  actual_spent_vnd?: number;
  verification_tier?: VerificationTierV3 | null;
  verification_score?: number | null;
  completed_at?: string | null;
  persona_title_vi?: string;
};

export type TripDetailV3 = TripSummaryV3 & {
  days: TripDayV3[];
  bookings: TripBookingV3[];
  expenses: TripExpenseV3[];
  checklist: TripChecklistV3[];
  checkins?: StopCheckinV3[];
  completion?: TripCompletionRecordV3 | null;
  weather?: DestinationWeather | null;
  warnings?: {
    code: string;
    severity: string;
    day_number: number | null;
    title: string;
    detail: string;
    can_auto_fix: boolean;
  }[];
  budget_summary: {
    nights: number;
    stay_estimated_vnd: number;
    transport_estimated_vnd: number;
    food_estimated_vnd: number;
    activities_estimated_vnd: number;
    total_estimated_vnd: number;
    budget_vnd: number | null;
    actual_spent_vnd: number;
    remaining_budget_vnd: number | null;
    estimated_remaining_vnd: number | null;
    utilization_pct: number | null;
    actual_utilization_pct: number | null;
    status: 'OK' | 'NEAR_LIMIT' | 'OVER_BUDGET';
    actual_by_category: Record<ExpenseCategoryV3, number>;
    total_distance_km: number;
  };
};

export type DayRouteMapV3 = {
  trip_id: string;
  day_number: number;
  date: string;
  title: string;
  center: { lat: number; lng: number };
  markers: {
    id: string;
    item_id: string | null;
    order: number;
    name: string;
    address: string;
    lat: number;
    lng: number;
    category: string;
    status: string;
    time: string;
  }[];
  route: {
    source: string;
    coordinates: [number, number][];
    distance_km: number;
    duration_minutes: number;
  };
  google_maps_dir_url: string;
  google_maps_segments?: string[];
};

export type ReplanOptionV3 = {
  option_id: string;
  badge: string;
  title: string;
  summary: string;
  tradeoff: string;
  estimated_end_time: string;
  diff_items: { label: string; detail: string }[];
  highlight_place?: { place_id: string; name: string; lat: number; lng: number } | null;
};

export type ReplanProposalV3 = {
  proposal_id: string;
  trip_id: string;
  day_number: number;
  scenario: ReplanScenarioV3;
  headline: string;
  advice: string;
  options: ReplanOptionV3[];
};

export type SavedPlaceRow = {
  place_id: string;
  destination_id: string;
  collection_name: string;
  created_at: string;
  place: PlaceV3 | null;
};

export type FitnessLevel = 'LIGHT' | 'MODERATE' | 'ACTIVE';
export type DailyRhythm = 'EARLY_BIRD' | 'BALANCED' | 'LATE_RISER';

export type TravelerProfileV3 = {
  user_id: string;
  display_name: string;
  home_city: string;
  default_transport: TransportMode;
  default_group: TravelGroup;
  budget_tier: 'BUDGET' | 'MODERATE' | 'COMFORT' | 'LUXURY';
  travel_styles: string[];
  preferred_stay_style: string;
  fitness_level?: FitnessLevel;
  daily_rhythm?: DailyRhythm;
  preferred_pace?: TripPace;
  dietary_notes: string;
  emergency_contact_name: string;
  emergency_contact_phone: string;
  ai_memory_summary: string;
  custom_mood_tags?: string[];
  custom_checkin_tags?: string[];
  onboarding_completed?: boolean;
  updated_at: string | null;
};

export type TripWizardPrefillV3 = {
  destination_id?: string;
  destination_name?: string;
  days_count?: number;
  start_date?: string;
  end_date?: string;
  transport_mode?: TransportMode;
  travel_group?: TravelGroup;
  pace?: TripPace;
  budget_vnd?: number | null;
  interests?: string[];
  title?: string;
};

export type AssistantRichCardV3 =
  | { type: 'PLACE_LIST'; title: string; places: PlaceV3[] }
  | { type: 'WEATHER_CARD'; weather: DestinationWeather }
  | {
      type: 'TRIP_WIZARD_CTA';
      title: string;
      subtitle: string;
      destination_id?: string;
      prefill?: TripWizardPrefillV3;
    }
  | {
      type: 'TRIP_GENERATED';
      trip_id: string;
      title: string;
      destination_id: string;
      destination_name: string;
      days_count: number;
      nights: number;
      start_date: string;
      end_date: string;
      travel_group: TravelGroup;
      transport_mode: TransportMode;
      budget_vnd?: number | null;
      estimated_total_vnd?: number;
      stops_count?: number;
      summary?: string;
      prefill?: TripWizardPrefillV3;
    }
  | {
      type: 'REPLAN_PREVIEW';
      title: string;
      summary?: string;
      tradeoff?: string;
      ai_engine?: string | null;
      trip_id: string;
      proposal_id: string;
      option_id: string;
      day_number: number;
      changes: { before: string; after: string }[];
      options?: {
        option_id: string;
        badge?: string;
        title: string;
        summary?: string;
        tradeoff?: string;
        changes: { before: string; after: string }[];
      }[];
      decision?: 'ACCEPT' | 'REJECT' | null;
    }
  | { type: 'REPLAN_ACTION'; title: string; subtitle: string; trip_id: string; scenario: ReplanScenarioV3; user_note?: string }
  | { type: 'EXPENSE_LOGGED'; title: string; total_spent_vnd: number; budget_vnd?: number | null }
  | {
      type: 'SOS_EMERGENCY';
      title: string;
      hotlines: { label: string; phone: string }[];
      emergency_contact?: { name: string; phone: string } | null;
    };

export type AssistantMessageV3 = {
  message_id: string;
  role: 'user' | 'assistant';
  content: string;
  rich_cards: AssistantRichCardV3[];
  quick_replies: string[];
  created_at: string;
};

// ==================== DESTINATIONS & EXPLORE ====================

export async function fetchDestinations(): Promise<Destination[]> {
  const res = await request('/api/v3/destinations');
  return res.destinations;
}

export async function searchDestinations(q: string): Promise<Destination[]> {
  const res = await request(`/api/v3/destinations/search?q=${encodeURIComponent(q)}`);
  return res.destinations;
}

export type EssentialKindV3 =
  | 'HOSPITAL'
  | 'PHARMACY'
  | 'ATM'
  | 'FUEL'
  | 'EV_CHARGING'
  | 'REPAIR'
  | 'REST_STOP'
  | 'PARKING';

export async function explorePlacesV3(params: {
  destination_id?: string;
  category?: string;
  q?: string;
  min_price?: number;
  max_price?: number;
  min_rating?: number;
  environment?: string;
  open_now?: boolean;
  include_en_route?: boolean;
  sort?: 'recommended' | 'rating' | 'price_asc' | 'price_desc' | 'distance';
  lat?: number;
  lng?: number;
  radius_km?: number;
  limit?: number;
} = {}): Promise<{ total: number; source_mode: string; places: PlaceV3[] }> {
  const qs = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v === undefined || v === null || v === '') return;
    if (v === false && k !== 'include_en_route') return;
    qs.set(k, String(v));
  });
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  const data = await request(`/api/v3/explore/places${suffix}`);
  if (Array.isArray(data?.places)) {
    rememberPlaceSnapshots(data.places);
  }
  return data;
}

export async function fetchPlaceDetailV3(placeId: string): Promise<{ place: PlaceV3; nearby: PlaceV3[] }> {
  const data = await request(`/api/v3/explore/places/${encodeURIComponent(placeId)}`);
  if (data?.place) {
    rememberPlaceSnapshots([data.place, ...(Array.isArray(data?.nearby) ? data.nearby : [])]);
  }
  return data;
}

export async function fetchNearbyEssentialsV3(
  lat: number,
  lng: number,
  kind: EssentialKindV3,
  destinationId = 'dalat',
  roadDistance = false
): Promise<{ kind: string; places: PlaceV3[] }> {
  const data = await request(
    `/api/v3/explore/nearby-essentials?lat=${lat}&lng=${lng}&kind=${kind}&destination_id=${encodeURIComponent(destinationId)}&road_distance=${roadDistance}&curated_only=${!roadDistance}`
  );
  if (Array.isArray(data?.places)) {
    rememberPlaceSnapshots(data.places);
  }
  return data;
}

export async function fetchWeatherV3(params: {
  destination_id?: string;
  lat?: number;
  lng?: number;
  city_name?: string;
  days?: number;
}): Promise<DestinationWeather> {
  const qs = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== '') qs.set(k, String(v));
  });
  return request(`/api/v3/weather?${qs.toString()}`);
}

export async function geocodeV3(
  q: string,
  lat?: number,
  lng?: number,
  options?: { city?: string; bounded?: boolean }
) {
  const qs = new URLSearchParams({ q });
  if (lat !== undefined && lng !== undefined) {
    qs.set('lat', String(lat));
    qs.set('lng', String(lng));
  }
  if (options?.city) {
    qs.set('city', options.city);
  }
  if (options?.bounded) {
    qs.set('bounded', 'true');
  }
  return request(`/api/v3/geocode?${qs.toString()}`) as Promise<{
    results: {
      place_id: string;
      name: string;
      address: string;
      city?: string;
      lat: number;
      lng: number;
      google_maps_url: string;
    }[];
  }>;
}

export async function reverseGeocodeV3(lat: number, lng: number) {
  const qs = new URLSearchParams({ lat: String(lat), lng: String(lng) });
  return request(`/api/v3/reverse-geocode?${qs.toString()}`) as Promise<{
    result: {
      name: string;
      address: string;
      city?: string;
      lat: number;
      lng: number;
      source?: string;
    };
  }>;
}

// ==================== SAVED PLACES (WISHLIST) ====================

export async function fetchSavedPlaces(destinationId?: string): Promise<SavedPlaceRow[]> {
  const qs = destinationId ? `?destination_id=${encodeURIComponent(destinationId)}` : '';
  const res = await request(`/api/v3/saved${qs}`);
  return res.saved;
}

export async function saveBookmarkV3(place: Partial<PlaceV3> & { place_id: string }) {
  return request(`/api/v3/saved/${encodeURIComponent(place.place_id)}`, {
    method: 'POST',
    body: JSON.stringify({
      destination_id: place.destination_id || 'dalat',
      place_snapshot: place,
    }),
  });
}

export async function removeBookmarkV3(placeId: string) {
  return request(`/api/v3/saved/${encodeURIComponent(placeId)}`, { method: 'DELETE' });
}

// ==================== MULTI-TRIP & DIRECT EDITING ====================

export async function fetchTripsV3(): Promise<TripSummaryV3[]> {
  const res = await request('/api/v3/trips');
  return res.trips;
}

export type TripParty = { adults: number; children: number };
export type TripOrigin = { name: string; lat: number; lng: number; address?: string };
export type TripStayHours = { check_in?: string; check_out?: string };

export type PinBalanceWarningV3 = {
  code: 'TOO_MANY_SNACKS' | 'TOO_MANY_MAIN_MEALS' | 'TOO_MANY_CAFES' | 'TOO_MANY_BARS';
  severity: 'LOW' | 'MEDIUM' | 'HIGH';
  category_group: 'SNACK' | 'MAIN_MEAL' | 'CAFE' | 'NIGHTLIFE_BAR';
  count: number;
  recommended_max: number;
  day_number: number | null;
  title: string;
  detail: string;
};

export type TripBudgetEstimateV3 = {
  destination_id: string;
  destination_name: string;
  days_count: number;
  nights: number;
  quantities?: TripParty & { people: number; rooms: number; transport_units: number };
  recommended_budget_vnd: number;
  range_min_vnd: number;
  range_max_vnd: number;
  breakdown: {
    stay_vnd: number;
    transport_vnd: number;
    food_vnd: number;
    activities_vnd: number;
    buffer_vnd: number;
  };
  recommended_stay: TripStay | null;
  estimated_schedule?: EstimatedTripSchedule;
  pin_warnings?: PinBalanceWarningV3[];
  explanation: string;
  source: string;
  ai_engine?: string | null;
};

export async function estimateTripBudgetV3(input: {
  destination_id: string;
  destination_name?: string;
  destination_lat?: number;
  destination_lng?: number;
  start_date: string;
  end_date: string;
  transport_mode: TransportMode;
  travel_group: TravelGroup;
  party?: TripParty;
  pace: TripPace;
  interests: string[];
  stay_place_id?: string | null;
  custom_stay?: { name: string; address: string; lat?: number; lng?: number; price_per_night_vnd: number } | null;
  must_include_place_ids?: string[];
  must_include_places?: PlaceV3[];
  must_visit_days?: Record<string, number>;
  origin?: TripOrigin | null;
  origin_departure_time?: string;
  return_departure_time?: string;
  include_road_trip_leg?: boolean;
  prefer_ev_charging?: boolean;
  stay_hours?: TripStayHours;
}): Promise<TripBudgetEstimateV3> {
  const res = await request(
    '/api/v3/trips/estimate-budget',
    { method: 'POST', body: JSON.stringify(input) },
    true,
    20000
  );
  return res.estimate;
}

export async function generateTripV3(input: {
  destination_id: string;
  destination_name?: string;
  destination_lat?: number;
  destination_lng?: number;
  title?: string;
  start_date: string;
  end_date: string;
  arrival_time?: string;
  departure_time?: string;
  transport_mode: TransportMode;
  travel_group: TravelGroup;
  party?: TripParty;
  pace: TripPace;
  interests: string[];
  budget_vnd?: number | null;
  ai_suggested_budget?: boolean;
  stay_place_id?: string | null;
  custom_stay?: { name: string; address: string; lat?: number; lng?: number; price_per_night_vnd: number } | null;
  must_include_place_ids?: string[];
  must_include_places?: PlaceV3[];
  origin?: TripOrigin | null;
  must_visit_days?: Record<string, number>;
  stay_hours?: TripStayHours;
  include_road_trip_leg?: boolean;
  origin_departure_time?: string;
  prefer_ev_charging?: boolean;
}): Promise<TripDetailV3> {
  const res = await request('/api/v3/trips/generate', { method: 'POST', body: JSON.stringify(input) }, true, 60000);
  return res.trip;
}

export async function createManualTripV3(input: {
  destination_id: string;
  destination_name?: string;
  destination_lat?: number;
  destination_lng?: number;
  title?: string;
  start_date: string;
  end_date: string;
  arrival_time?: string;
  departure_time?: string;
  transport_mode: TransportMode;
  travel_group: TravelGroup;
  party?: TripParty;
  budget_vnd?: number | null;
  origin?: TripOrigin | null;
  stay_hours?: TripStayHours;
  stay_place_id?: string | null;
  custom_stay?: { name: string; address: string; lat?: number; lng?: number; price_per_night_vnd: number } | null;
}): Promise<TripDetailV3> {
  const res = await request('/api/v3/trips', { method: 'POST', body: JSON.stringify(input) });
  return res.trip;
}

export async function fetchTripDetailV3(tripId: string): Promise<TripDetailV3> {
  const res = await request(`/api/v3/trips/${encodeURIComponent(tripId)}`);
  return res.trip;
}

export async function patchTripV3(
  tripId: string,
  updates: Partial<{
    title: string;
    status: TripSummaryV3['status'];
    is_active: boolean;
    budget_vnd: number;
    pace: TripPace;
    transport_mode: TransportMode;
    travel_group: TravelGroup;
    stay: TripStay | null;
  }>
): Promise<TripDetailV3> {
  const res = await request(`/api/v3/trips/${encodeURIComponent(tripId)}`, {
    method: 'PATCH',
    body: JSON.stringify(updates),
  });
  return res.trip;
}

export async function deleteTripV3(tripId: string): Promise<void> {
  await request(`/api/v3/trips/${encodeURIComponent(tripId)}`, { method: 'DELETE' });
}

export type AddItemTradeoffV3 = {
  code: string;
  severity: 'LOW' | 'MEDIUM' | 'HIGH';
  title: string;
  detail: string;
};

export type AddItemShiftV3 = {
  title: string;
  old_start: string;
  new_start: string;
  delta_minutes: number;
};

export type AddItemPreviewV3 = {
  status: 'FEASIBLE' | 'FEASIBLE_WITH_TRADEOFFS' | 'NOT_FEASIBLE';
  can_add: boolean;
  day_number: number;
  title: string;
  suggested_start_time: string;
  suggested_end_time: string;
  duration_minutes: number;
  slot_label: string;
  estimated_cost_vnd: number;
  extra_distance_km: number;
  extra_transit_minutes: number;
  shifted_items: AddItemShiftV3[];
  tradeoffs: AddItemTradeoffV3[];
  conflict_reason: string | null;
  verdict_headline: string;
  ai_explanation: string;
  alternative_start_time: string | null;
  alternative_start_reason: string | null;
  alternative_day_number: number | null;
  alternative_day_reason: string | null;
};

export async function previewAddItemToDayV3(
  tripId: string,
  dayNumber: number,
  payload: {
    place_id?: string | null;
    place_snapshot?: Partial<PlaceV3> | null;
    item_type?: TripItemV3['item_type'];
    title?: string;
    address?: string;
    lat?: number | null;
    lng?: number | null;
    start_time?: string;
    duration_minutes?: number;
    estimated_cost_vnd?: number;
    notes?: string;
  }
): Promise<AddItemPreviewV3> {
  const res = await request(
    `/api/v3/trips/${encodeURIComponent(tripId)}/days/${dayNumber}/items/preview`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    }
  );
  return res.preview;
}

export async function addItemToDayV3(
  tripId: string,
  dayNumber: number,
  payload: {
    place_id?: string | null;
    place_snapshot?: Partial<PlaceV3> | null;
    item_type?: TripItemV3['item_type'];
    title?: string;
    address?: string;
    lat?: number | null;
    lng?: number | null;
    start_time?: string;
    duration_minutes?: number;
    estimated_cost_vnd?: number;
    booking_code?: string;
    notes?: string;
  }
): Promise<{ trip: TripDetailV3; stay_updated?: boolean; added_item_id?: string; added_estimated_cost_vnd?: number }> {
  return request(`/api/v3/trips/${encodeURIComponent(tripId)}/days/${dayNumber}/items`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function patchTripItemV3(
  tripId: string,
  itemId: string,
  updates: Partial<{
    day_number: number;
    title: string;
    start_time: string;
    duration_minutes: number;
    estimated_cost_vnd: number;
    booking_code: string;
    notes: string;
    status: 'PLANNED' | 'VISITED' | 'SKIPPED';
    swap_place_id: string;
    time_locked: boolean;
  }>
): Promise<TripDetailV3> {
  const res = await request(`/api/v3/trips/${encodeURIComponent(tripId)}/items/${encodeURIComponent(itemId)}`, {
    method: 'PATCH',
    body: JSON.stringify(updates),
  });
  return res.trip;
}

export async function deleteTripItemV3(tripId: string, itemId: string): Promise<TripDetailV3> {
  const res = await request(`/api/v3/trips/${encodeURIComponent(tripId)}/items/${encodeURIComponent(itemId)}`, {
    method: 'DELETE',
  });
  return res.trip;
}

export async function reorderDayV3(tripId: string, dayNumber: number, itemIds: string[]): Promise<TripDetailV3> {
  const res = await request(`/api/v3/trips/${encodeURIComponent(tripId)}/days/${dayNumber}/reorder`, {
    method: 'POST',
    body: JSON.stringify({ item_ids: itemIds }),
  });
  return res.trip;
}

export async function optimizeDayRouteV3(
  tripId: string,
  dayNumber: number
): Promise<{ trip: TripDetailV3; optimization_note?: string | null }> {
  return request(
    "/api/v3/trips/" + encodeURIComponent(tripId) + "/days/" + dayNumber + "/optimize-route",
    { method: 'POST' }
  );
}

export async function fetchItemAlternativesV3(tripId: string, itemId: string): Promise<PlaceV3[]> {
  const res = await request(`/api/v3/trips/${encodeURIComponent(tripId)}/items/${encodeURIComponent(itemId)}/alternatives`);
  return res.alternatives;
}

export async function fetchDayRouteMapV3(tripId: string, dayNumber: number): Promise<DayRouteMapV3> {
  return request(`/api/v3/trips/${encodeURIComponent(tripId)}/days/${dayNumber}/map`);
}

// ==================== SMART REPLAN ====================

export async function proposeReplanV3(
  tripId: string,
  payload: {
    day_number: number;
    scenario: ReplanScenarioV3;
    delay_minutes?: number;
    target_item_id?: string | null;
    essential_kind?: EssentialKindV3;
    user_lat?: number | null;
    user_lng?: number | null;
    user_note?: string;
  }
): Promise<ReplanProposalV3> {
  return request(
    `/api/v3/trips/${encodeURIComponent(tripId)}/replan/propose`,
    { method: 'POST', body: JSON.stringify(payload) },
    true,
    35000
  );
}

export async function applyReplanV3(
  tripId: string,
  proposalId: string,
  decision: 'ACCEPT' | 'REJECT',
  optionId?: string
): Promise<{ decision: string; trip: TripDetailV3 }> {
  return request(
    `/api/v3/trips/${encodeURIComponent(tripId)}/replan/${encodeURIComponent(proposalId)}/apply`,
    { method: 'POST', body: JSON.stringify({ decision, option_id: optionId ?? null }) },
    true,
    25000
  );
}

// ==================== BOOKINGS, EXPENSES & CHECKLIST ====================

export async function addBookingV3(
  tripId: string,
  payload: {
    booking_type: BookingTypeV3;
    provider_name?: string;
    title: string;
    confirmation_code?: string;
    check_in_date?: string;
    check_out_date?: string;
    cost_vnd: number;
    address?: string;
    notes?: string;
    status?: 'PLANNED' | 'CONFIRMED' | 'CANCELLED';
  }
): Promise<TripDetailV3> {
  const res = await request(`/api/v3/trips/${encodeURIComponent(tripId)}/bookings`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return res.trip;
}

export async function deleteBookingV3(tripId: string, bookingId: string): Promise<TripDetailV3> {
  const res = await request(`/api/v3/trips/${encodeURIComponent(tripId)}/bookings/${encodeURIComponent(bookingId)}`, {
    method: 'DELETE',
  });
  return res.trip;
}

export async function addExpenseV3(
  tripId: string,
  payload: {
    category: ExpenseCategoryV3;
    title: string;
    amount_vnd: number;
    day_number?: number | null;
    note?: string;
  }
): Promise<TripDetailV3> {
  const res = await request(`/api/v3/trips/${encodeURIComponent(tripId)}/expenses`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return res.trip;
}

export async function deleteExpenseV3(tripId: string, expenseId: string): Promise<TripDetailV3> {
  const res = await request(`/api/v3/trips/${encodeURIComponent(tripId)}/expenses/${encodeURIComponent(expenseId)}`, {
    method: 'DELETE',
  });
  return res.trip;
}

export async function addChecklistV3(
  tripId: string,
  title: string,
  category: TripChecklistV3['category'] = 'OTHER',
  reason = ''
): Promise<TripChecklistV3> {
  const res = await request(`/api/v3/trips/${encodeURIComponent(tripId)}/checklist`, {
    method: 'POST',
    body: JSON.stringify({ title, category, reason }),
  });
  return res.item;
}

export async function toggleChecklistV3(tripId: string, itemId: string, isChecked: boolean): Promise<TripChecklistV3> {
  const res = await request(`/api/v3/trips/${encodeURIComponent(tripId)}/checklist/${encodeURIComponent(itemId)}`, {
    method: 'PATCH',
    body: JSON.stringify({ is_checked: isChecked }),
  });
  return res.item;
}

export async function deleteChecklistV3(tripId: string, itemId: string): Promise<void> {
  await request(`/api/v3/trips/${encodeURIComponent(tripId)}/checklist/${encodeURIComponent(itemId)}`, {
    method: 'DELETE',
  });
}

// ==================== AI CONCIERGE & PROFILE ====================

export async function fetchAssistantHistoryV3(): Promise<AssistantMessageV3[]> {
  const res = await request('/api/v3/assistant/history');
  const messages: AssistantMessageV3[] = Array.isArray(res?.messages) ? res.messages : [];
  for (const msg of messages) {
    for (const card of msg.rich_cards || []) {
      if (card.type === 'PLACE_LIST' && Array.isArray(card.places)) {
        rememberPlaceSnapshots(card.places);
      }
    }
  }
  return messages;
}

export async function sendAssistantChatV3(payload: {
  message: string;
  destination_id?: string;
  trip_id?: string | null;
  current_lat?: number | null;
  current_lng?: number | null;
}): Promise<{ message: AssistantMessageV3; intent: string }> {
  const res = await request('/api/v3/assistant/chat', { method: 'POST', body: JSON.stringify(payload) }, true, 40000);
  for (const card of res?.message?.rich_cards || []) {
    if (card?.type === 'PLACE_LIST' && Array.isArray(card.places)) {
      rememberPlaceSnapshots(card.places);
    }
  }
  return res;
}

export async function clearAssistantHistoryV3(): Promise<void> {
  await request('/api/v3/assistant/history', { method: 'DELETE' });
}

export async function importSocialReviewV3(
  rawText: string,
  platform: 'FACEBOOK' | 'THREADS' | 'TIKTOK' | 'INSTAGRAM' | 'OTHER',
  destinationId?: string
): Promise<{ matched_existing: boolean; place: PlaceV3; recommended_time_slot: string; summary: string }> {
  return request(
    '/api/v3/assistant/import-social',
    { method: 'POST', body: JSON.stringify({ raw_text: rawText, platform, destination_id: destinationId }) },
    true,
    35000
  );
}

export async function fetchProfileV3(): Promise<TravelerProfileV3> {
  const res = await request('/api/v3/profile');
  return res.profile;
}

export async function updateProfileV3(updates: Partial<TravelerProfileV3>): Promise<TravelerProfileV3> {
  const res = await request('/api/v3/profile', { method: 'PUT', body: JSON.stringify(updates) });
  return res.profile;
}

// ==================== POST-TRIP CHECK-INS, COMPLETION, RECAP & PASSPORT ====================

export async function checkinTripItemV3(
  tripId: string,
  itemId: string,
  payload: {
    lat?: number | null;
    lng?: number | null;
    accuracy_m?: number | null;
    client_captured_at?: string | null;
    mood?: CheckinMoodV3;
    note?: string;
    actual_cost_vnd?: number;
    photo_base64?: string | null;
    photos_base64?: string[];
    photo_urls?: string[] | null;
  }
): Promise<{ checkin: StopCheckinV3; feedback_vi: string; trip: TripDetailV3 }> {
  return request(
    `/api/v3/trips/${encodeURIComponent(tripId)}/items/${encodeURIComponent(itemId)}/checkin`,
    { method: 'POST', body: JSON.stringify(payload) },
    true,
    45000
  );
}

export async function syncOfflineCheckinsV3(
  tripId: string,
  entries: {
    item_id: string;
    lat?: number | null;
    lng?: number | null;
    accuracy_m?: number | null;
    client_captured_at?: string | null;
    mood?: CheckinMoodV3;
    note?: string;
    actual_cost_vnd?: number;
    photo_base64?: string | null;
    photos_base64?: string[];
    photo_urls?: string[] | null;
  }[]
): Promise<{
  synced_count: number;
  results: { item_id: string; synced: boolean; checkin?: StopCheckinV3; feedback_vi?: string }[];
  trip: TripDetailV3;
}> {
  return request(
    `/api/v3/trips/${encodeURIComponent(tripId)}/checkins/sync`,
    { method: 'POST', body: JSON.stringify({ entries }) },
    true,
    30000
  );
}

export async function fetchCompletionPreviewV3(tripId: string): Promise<TripCompletionPreviewV3> {
  return request(`/api/v3/trips/${encodeURIComponent(tripId)}/completion-preview`);
}

export async function completeTripV3(
  tripId: string,
  payload: {
    overall_rating?: number | null;
    mood_tag?: string;
    highlight_item_id?: string | null;
    reflection_note?: string;
    generate_ai_memoir?: boolean;
  }
): Promise<{
  trip: TripDetailV3;
  completion: TripCompletionRecordV3;
  verification: TripCompletionPreviewV3['preview'];
  stamp: PassportStampV3 | null;
  newly_unlocked: AchievementProgressV3[];
  tier_upgraded: AchievementProgressV3[];
}> {
  return request(
    `/api/v3/trips/${encodeURIComponent(tripId)}/complete`,
    { method: 'POST', body: JSON.stringify(payload) },
    true,
    30000
  );
}

export async function fetchTripRecapV3(tripId: string): Promise<TripRecapV3> {
  return request(`/api/v3/trips/${encodeURIComponent(tripId)}/recap`);
}

export async function cloneTripV3(
  tripId: string,
  payload: {
    start_date: string;
    title?: string;
    prefer_fresh_places?: boolean;
    set_active?: boolean;
  }
): Promise<{ trip: TripDetailV3; replaced_count: number }> {
  return request(
    `/api/v3/trips/${encodeURIComponent(tripId)}/clone`,
    { method: 'POST', body: JSON.stringify(payload) },
    true,
    25000
  );
}

export async function fetchPassportV3(): Promise<PassportSummaryV3> {
  return request('/api/v3/passport');
}

// ==================== DISPLAY HELPERS ====================

export {
  ZERO_EXPENSE_LABEL,
  formatCompactVnd,
  formatCurrencyVnd,
  formatExpenseVnd,
  formatPriceRangeV3,
} from '@/utils/currency';

export const TRANSPORT_LABELS: Record<TransportMode, string> = {
  FLIGHT: 'Máy bay',
  CAR: 'Ô tô',
  BUS: 'Xe khách',
  TRAIN: 'Tàu hỏa',
  MOTORBIKE: 'Xe máy',
  LOCAL_ONLY: 'Tự túc tại nơi đến',
};

export const GROUP_LABELS: Record<TravelGroup, string> = {
  SOLO: 'Một mình',
  COUPLE: 'Cặp đôi',
  FRIENDS: 'Nhóm bạn',
  FAMILY: 'Gia đình',
};

export const PACE_LABELS: Record<TripPace, { label: string; desc: string }> = {
  RELAXED: { label: 'Thong thả', desc: '4–5 điểm/ngày, nhiều thời gian thư giãn' },
  BALANCED: { label: 'Cân bằng', desc: '5–6 điểm/ngày, hài hòa tham quan & ẩm thực' },
  PACKED: { label: 'Khám phá nhiều', desc: '6–7 điểm/ngày, tối đa trải nghiệm' },
};

export const EXPENSE_CAT_LABELS: Record<ExpenseCategoryV3, string> = {
  STAY: 'Lưu trú',
  TRANSPORT: 'Di chuyển',
  FOOD: 'Ăn uống',
  ACTIVITIES: 'Vé & Hoạt động',
  SHOPPING: 'Mua sắm',
  OTHER: 'Khác',
};

export const BOOKING_TYPE_LABELS: Record<BookingTypeV3, string> = {
  STAY: 'Khách sạn / Homestay',
  FLIGHT: 'Vé máy bay',
  BUS: 'Vé xe khách',
  TRAIN: 'Vé tàu hỏa',
  CAR_RENTAL: 'Thuê xe',
  TICKET: 'Vé tham quan',
  OTHER: 'Đặt chỗ khác',
};

export const INTEREST_OPTIONS: { id: string; label: string }[] = [
  { id: 'nature', label: 'Thiên nhiên' },
  { id: 'cafe', label: 'Cà phê đẹp' },
  { id: 'food', label: 'Ẩm thực bản địa' },
  { id: 'checkin', label: 'Chụp ảnh' },
  { id: 'culture', label: 'Văn hóa & Kiến trúc' },
  { id: 'relax', label: 'Thư giãn' },
  { id: 'nightlife', label: 'Chợ đêm & Phố tối' },
  { id: 'cloud_hunting', label: 'Săn mây & Bình minh' },
];
