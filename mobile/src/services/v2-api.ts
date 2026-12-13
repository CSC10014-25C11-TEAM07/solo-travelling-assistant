/**
 * Complete typed API client for Solo Travelling Assistant v2 features:
 * Auth Demo Login, Rider Profile, 87-Place Rich Catalog, AI Co-Pilot Chat,
 * Social Review Import, PLAN v2, 1-Tap ADAPT v2, Live Tracking, Safety Timer & Recap.
 */

import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

import { request, type Activity, type Trip, type TripDay } from '@/features/plan/api';

async function saveAccessToken(tokenValue: string) {
  if (Platform.OS === 'web') {
    if (typeof localStorage !== 'undefined') localStorage.setItem('access_token', tokenValue);
  } else {
    await SecureStore.setItemAsync('access_token', tokenValue);
  }
}

export async function demoLogin() {
  const data = await request('/api/v1/auth/guest-login', { method: 'POST' }, false);
  await saveAccessToken(data.access_token);
  return data as { access_token: string; user: { user_id: string; username: string; is_guest?: boolean } };
}

export type RiderProfile = {
  user_id: string;
  display_name: string;
  vehicle_type: 'SCOOTER' | 'UNDERBONE' | 'MANUAL_CLUTCH';
  experience_level: 'BEGINNER' | 'INTERMEDIATE' | 'EXPERIENCED';
  mountain_pass_comfort: 'LOW' | 'MEDIUM' | 'HIGH';
  max_continuous_ride_minutes: number;
  avoid_night_riding: boolean;
  budget_tier: 'BUDGET' | 'MODERATE' | 'COMFORT';
  travel_styles: string[];
  preferred_stay_style: 'HOSTEL' | 'HOMESTAY' | 'HOTEL' | 'RESORT';
  dietary_or_notes: string;
  emergency_contact_name: string;
  emergency_contact_phone: string;
  ai_memory_summary: string;
  onboarding_completed: boolean;
  updated_at: string | null;
};

export type RichPlace = {
  place_id: string;
  name: string;
  category: 'STAY' | 'COFFEE' | 'FOOD' | 'SIGHTSEEING' | 'EN_ROUTE_REST' | 'UTILITY';
  area: string;
  address: string;
  lat: number;
  lng: number;
  environment: 'INDOOR' | 'OUTDOOR' | 'MIXED';
  road_difficulty: 'EASY' | 'MODERATE' | 'STEEP_PASS';
  solo_friendly: boolean;
  parking_safe?: boolean;
  rating: number;
  price_min_vnd: number;
  price_max_vnd: number;
  interests: string[];
  best_time_of_day?: string[];
  visit_duration_minutes?: number | null;
  opening_hours?: { open: string; close: string };
  social_highlights: string[];
  solo_tips: string;
  warnings: string[];
  image_url: string;
  dist_to_center_km?: number;
  google_maps_url?: string;
  website_url?: string;
  fanpage_url?: string;
  phone?: string;
  verified_source?: string;
  distance_km?: number;
  eta_minutes?: number;
  is_custom?: boolean;
  source_platform?: string;
};

export type HcmcOrigin = {
  id?: string;
  name: string;
  lat: number;
  lng: number;
  exit_tip?: string;
};

export type GuidePreset = {
  id: string;
  title: string;
  subtitle: string;
  recommended_pace: 'RELAXED' | 'BALANCED' | 'PACKED';
  hunt_clouds: boolean;
  interests: string[];
  place_ids: string[];
};

export type DalatPrepTip = {
  icon: string;
  title: string;
  detail: string;
};

export type PlanPresetsResponse = {
  hcmc_origins: HcmcOrigin[];
  guide_presets: GuidePreset[];
  budget_chips_vnd: number[];
  dalat_prep_tips: DalatPrepTip[];
};

export type GeocodeResult = {
  name: string;
  address: string;
  lat: number;
  lng: number;
  exit_tip?: string;
  place_id?: string;
  category?: string;
  source: string;
  google_maps_url: string;
};

export type PlanWarning = {
  code: string;
  severity: 'HIGH' | 'MEDIUM' | 'LOW';
  day_number: number | null;
  title: string;
  detail: string;
  can_auto_fix: boolean;
};

export type CustomStayInput = {
  name: string;
  address: string;
  lat: number;
  lng: number;
  price_per_night_vnd: number;
};

export type RichCard =
  | { type: 'PROFILE_MEMORY'; title: string; summary: string; profile?: RiderProfile; tags?: string[] }
  | { type: 'PLACE_LIST'; title: string; places: Partial<RichPlace>[] }
  | { type: 'PLAN_ACTION' | 'PLAN_SHORTCUT'; title: string; subtitle: string; cta_label?: string }
  | {
      type: 'ADAPT_ACTION' | 'ADAPT_SHORTCUT';
      title: string;
      subtitle: string;
      cta_label?: string;
      scenario?: QuickAdaptScenario;
      day_number?: number;
      user_note?: string;
    }
  | {
      type: 'SOS_EMERGENCY';
      title: string;
      hotlines: { label: string; phone: string }[];
      emergency_contact?: { name: string; phone: string } | null;
      rider_position?: { lat: number; lng: number; source?: string };
    }
  | {
      type: 'EXPENSE_LOGGED';
      title: string;
      entry: { entry_id: string; place_name: string; actual_cost_vnd: number; expense_category?: ExpenseCategory };
      total_spent_vnd: number;
      budget_vnd?: number | null;
    }
  | {
      type: 'CITATIONS';
      title: string;
      items: { doc_id: string; source: string; title: string }[];
    };

export type ChatMessage = {
  message_id: string;
  role: 'user' | 'assistant';
  content: string;
  rich_cards: RichCard[];
  quick_replies: string[];
  created_at: string;
};

export type WeatherCheckpoint = {
  id: string;
  name: string;
  lat: number;
  lng: number;
  temp_min_c: number;
  temp_max_c: number;
  rain_prob_pct: number;
  condition: string;
  icon: string;
  advisory: string;
};

export type CorridorWeather = {
  source: string;
  target_date?: string | null;
  checkpoints: WeatherCheckpoint[];
  summary: string;
  has_rain_risk: boolean;
  dalat_temp_min_c: number;
  dalat_rain_prob_pct: number;
};

export type ChecklistItem = {
  item_id: string;
  itinerary_id: string;
  category: 'VEHICLE' | 'GEAR' | 'STAY_DOCS' | 'SAFETY';
  title: string;
  reason: string;
  is_checked: boolean;
  sort_order: number;
};

export type TrackingState = {
  itinerary_id: string;
  current_phase: 'PREP' | 'EN_ROUTE_TO_DALAT' | 'IN_DALAT' | 'EN_ROUTE_HOME' | 'COMPLETED';
  current_lat: number | null;
  current_lng: number | null;
  active_day_number: number;
  active_activity_id: string | null;
  safety_checkin_active: boolean;
  safety_checkin_due_at: string | null;
  safety_checkin_note: string;
  safety_status: 'IDLE' | 'ACTIVE' | 'CHECKED_IN' | 'OVERDUE';
  simulation_enabled: boolean;
  simulation_progress: number;
  last_weather_alert: string;
  updated_at: string | null;
};

export type EnrichedActivity = Activity & {
  place?: Partial<RichPlace>;
};

export type EnrichedDay = Omit<TripDay, 'activities'> & {
  theme?: string;
  distance_km?: number;
  travel_minutes?: number;
  google_maps_dir_url?: string;
  activities: EnrichedActivity[];
};

export type EnrichedTrip = {
  itinerary: (Omit<Trip, 'days'> & { days: EnrichedDay[] }) | null;
  metadata?: {
    title: string;
    stay_place_id: string | null;
    stay_place_name: string | null;
    budget_tier: string;
    budget_vnd?: number | null;
    origin?: HcmcOrigin;
    trip_pace?: 'RELAXED' | 'BALANCED' | 'PACKED';
    hunt_clouds?: boolean;
    warnings?: PlanWarning[];
    estimated_budget: {
      nights?: number;
      stay_nightly_vnd?: number;
      stay_vnd?: number;
      fuel_vnd?: number;
      food_vnd?: number;
      tickets_coffee_vnd?: number;
      total_vnd?: number;
      total_distance_km?: number;
      budget_vnd?: number | null;
      remaining_vnd?: number | null;
      utilization_pct?: number | null;
      budget_status?: 'OK' | 'NEAR_LIMIT' | 'OVER_BUDGET';
    };
    day_themes: Record<string, string>;
    ai_summary: string;
    ai_mode: string;
  };
  checklist?: ChecklistItem[];
  tracking?: TrackingState;
  weather?: CorridorWeather;
  journal?: {
    entry_id: string;
    place_name: string;
    note: string;
    mood: string;
    actual_cost_vnd: number;
    created_at: string;
  }[];
};

export type ExpenseCategory = 'FUEL' | 'STAY' | 'FOOD' | 'COFFEE_TICKET' | 'REPAIR_OTHER' | 'OTHER';

export type QuickAdaptScenario =
  | 'RAIN'
  | 'FATIGUE'
  | 'TRAFFIC_INCIDENT'
  | 'VEHICLE_FUEL'
  | 'MEDICAL_SOS'
  | 'CUSTOM_AI';

export type QuickAdaptOption = {
  option_id: string;
  title: string;
  badge: string;
  summary: string;
  reason: string;
  tradeoff: string;
  estimated_end_time: string;
  diff_items: { label: string; detail: string }[];
  highlight_place?: {
    place_id: string;
    name: string;
    lat: number;
    lng: number;
    category: string;
    address: string;
  } | null;
  alternate_polyline?: [number, number][] | null;
  safety_first?: boolean;
};

export type QuickAdaptProposal = {
  proposal_id: string;
  itinerary_id: string;
  scenario: QuickAdaptScenario;
  day_number: number;
  base_version: number;
  headline: string;
  rider_safety_tip: string;
  ai_mode: string;
  options: QuickAdaptOption[];
};

export type MapMarker = {
  marker_id: string;
  activity_id: string | null;
  place_id?: string;
  name: string;
  lat: number;
  lng: number;
  type: string;
  category: string;
  environment?: string;
  status: string;
  time: string;
  solo_tips?: string;
  google_maps_nav_url?: string;
};

export type MapData = {
  itinerary_id: string;
  day_number: number;
  date: string;
  theme: string;
  origin?: HcmcOrigin | null;
  google_maps_dir_url?: string;
  next_stop_maps_url?: string;
  motorbike_route_notice?: string;
  markers: MapMarker[];
  route: {
    source: string;
    coordinates: [number, number][];
    distance_km: number;
    duration_minutes: number;
    alternatives: { coordinates: [number, number][]; distance_km: number; duration_minutes: number }[];
  };
  rider_position: { lat: number; lng: number; source?: string };
  tracking: TrackingState;
  next_stop: {
    activity_id: string;
    name: string;
    type: string;
    time: string;
    distance_km: number;
    eta_minutes: number;
    auto_checkin_ready: boolean;
    place_id: string;
    lat?: number;
    lng?: number;
    google_maps_nav_url?: string;
  } | null;
  nearby_utilities: RichPlace[];
  weather: CorridorWeather;
};

export type TripRecap = {
  itinerary_id: string;
  title: string;
  dates: string;
  days_count: number;
  stay_place_name: string | null;
  progress_pct: number;
  completed_activities: number;
  total_activities: number;
  estimated_distance_km: number;
  passes_conquered: string[];
  visited_places: string[];
  estimated_budget_vnd: number;
  budget_cap_vnd?: number;
  actual_spent_vnd: number;
  remaining_budget_vnd?: number;
  budget_usage_pct?: number;
  expense_by_category?: Record<string, number>;
  checklist_done: number;
  checklist_total: number;
  journal_entries: {
    entry_id: string;
    place_name: string;
    note: string;
    mood: string;
    actual_cost_vnd: number;
    expense_category?: ExpenseCategory;
    created_at: string;
  }[];
};

// ==================== PROFILE ====================

export async function getProfile(): Promise<RiderProfile> {
  const data = await request('/api/v1/profile');
  return data.profile;
}

export async function updateProfile(updates: Partial<RiderProfile>): Promise<RiderProfile> {
  const data = await request('/api/v1/profile', {
    method: 'PUT',
    body: JSON.stringify(updates),
  });
  return data.profile;
}

export async function completeOnboarding(): Promise<RiderProfile> {
  const data = await request('/api/v1/profile/complete-onboarding', { method: 'POST' });
  return data.profile;
}

// ==================== RICH PLACES ====================

export async function fetchRichPlaces(params: {
  category?: string;
  q?: string;
  environment?: string;
  road_difficulty?: string;
  max_price?: number;
  limit?: number;
} = {}): Promise<{ total: number; places: RichPlace[] }> {
  const qs = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== '') qs.set(k, String(v));
  });
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  return request(`/api/v1/places${suffix}`);
}

export async function fetchPlaceDetail(placeId: string): Promise<{ place: RichPlace; nearby: RichPlace[] }> {
  return request(`/api/v1/places/${encodeURIComponent(placeId)}`);
}

// ==================== AI CO-PILOT & SOCIAL IMPORT ====================

export async function getChatHistory(): Promise<{ messages: ChatMessage[]; profile: RiderProfile }> {
  return request('/api/v1/ai/chat/history');
}

export async function sendChatMessage(
  message: string,
  coords?: { current_lat?: number | null; current_lng?: number | null }
): Promise<{
  message: ChatMessage;
  profile: RiderProfile;
  profile_updated: boolean;
  intent?: string;
  grounding_status?: string;
  citations?: { doc_id: string; source: string; title: string }[];
  tool_calls?: string[];
  ai_mode: string;
  model_used?: string;
}> {
  return request(
    '/api/v1/ai/chat',
    {
      method: 'POST',
      body: JSON.stringify({
        message,
        ...(coords?.current_lat != null ? { current_lat: coords.current_lat } : {}),
        ...(coords?.current_lng != null ? { current_lng: coords.current_lng } : {}),
      }),
    },
    true,
    35000
  );
}

export async function clearChatHistory(): Promise<void> {
  await request('/api/v1/ai/chat/history', { method: 'DELETE' });
}

export async function importSocialReview(
  rawText: string,
  platform: 'FACEBOOK' | 'THREADS' | 'TIKTOK' | 'OTHER'
): Promise<{
  matched_existing: boolean;
  place: RichPlace;
  recommended_time_slot: string;
  ai_mode: string;
  summary: string;
}> {
  return request(
    '/api/v1/ai/import-social',
    { method: 'POST', body: JSON.stringify({ raw_text: rawText, platform }) },
    true,
    30000
  );
}

// ==================== PLAN v2 ====================

export async function getPlanPresets(): Promise<PlanPresetsResponse> {
  return request('/api/v2/plans/presets');
}

export async function geocodePlace(
  q: string,
  area: 'HCMC' | 'DALAT' | 'ANY' = 'ANY'
): Promise<{ results: GeocodeResult[] }> {
  return request(`/api/v2/plans/geocode?q=${encodeURIComponent(q)}&area=${area}`);
}

export async function generatePlanV2(input: {
  departure_date: string;
  return_date: string;
  departure_time: string;
  interests: string[];
  min_rest_minutes: number;
  stay_place_id?: string | null;
  custom_stay?: CustomStayInput | null;
  must_include_place_ids?: string[];
  budget_tier?: 'BUDGET' | 'MODERATE' | 'COMFORT';
  budget_vnd?: number | null;
  origin_name?: string | null;
  origin_lat?: number | null;
  origin_lng?: number | null;
  origin_exit_tip?: string | null;
  trip_pace?: 'RELAXED' | 'BALANCED' | 'PACKED';
  hunt_clouds?: boolean;
  guide_preset_id?: string | null;
  use_rider_profile?: boolean;
}): Promise<EnrichedTrip & { draft_id: string }> {
  return request('/api/v2/plans/generate', { method: 'POST', body: JSON.stringify(input) }, true, 35000);
}

export async function getActivityAlternatives(
  itineraryId: string,
  activityId: string,
  dayNumber: number
): Promise<{ activity_id: string; day_number: number; alternatives: RichPlace[] }> {
  return request(
    `/api/v2/plans/${encodeURIComponent(itineraryId)}/alternatives?activity_id=${encodeURIComponent(activityId)}&day_number=${dayNumber}`
  );
}

export async function editPlanActivity(
  itineraryId: string,
  payload: {
    action: 'REMOVE' | 'SWAP' | 'ADD' | 'AUTO_OPTIMIZE' | 'CHANGE_STAY';
    day_number?: number | null;
    activity_id?: string | null;
    new_place_id?: string | null;
    custom_place?: {
      name: string;
      address: string;
      lat: number;
      lng: number;
      category: 'COFFEE' | 'FOOD' | 'SIGHTSEEING';
      price_vnd: number;
    } | null;
    custom_stay?: CustomStayInput | null;
  }
): Promise<EnrichedTrip & { change_summary: string }> {
  return request(
    `/api/v2/plans/${encodeURIComponent(itineraryId)}/edit-activity`,
    { method: 'POST', body: JSON.stringify(payload) },
    true,
    25000
  );
}

export async function confirmPlanV2(itineraryId: string): Promise<EnrichedTrip> {
  return request(`/api/v2/plans/${encodeURIComponent(itineraryId)}/confirm`, { method: 'POST' });
}

export async function getCurrentEnriched(): Promise<EnrichedTrip> {
  return request('/api/v2/plans/current/enriched');
}

export async function toggleChecklistItem(
  itineraryId: string,
  itemId: string,
  isChecked: boolean
): Promise<ChecklistItem> {
  const data = await request(
    `/api/v2/plans/${encodeURIComponent(itineraryId)}/checklist/${encodeURIComponent(itemId)}`,
    { method: 'PATCH', body: JSON.stringify({ is_checked: isChecked }) }
  );
  return data.item;
}

export async function addPlaceToTrip(
  itineraryId: string,
  placeId: string,
  dayNumber: number
): Promise<EnrichedTrip> {
  return request(`/api/v2/plans/${encodeURIComponent(itineraryId)}/add-place`, {
    method: 'POST',
    body: JSON.stringify({ place_id: placeId, day_number: dayNumber }),
  });
}

export async function getCorridorWeather(targetDate?: string): Promise<CorridorWeather> {
  const qs = targetDate ? `?target_date=${encodeURIComponent(targetDate)}` : '';
  return request(`/api/v2/plans/weather/corridor${qs}`);
}

// ==================== 1-TAP ADAPT v2 ====================

export async function quickAdaptPropose(
  itineraryId: string,
  payload: {
    scenario: QuickAdaptScenario;
    day_number: number;
    base_version: number;
    current_lat?: number | null;
    current_lng?: number | null;
    extra_rest_minutes?: number;
    user_note?: string;
  }
): Promise<QuickAdaptProposal> {
  return request(
    `/api/v2/adapt/${encodeURIComponent(itineraryId)}/quick-propose`,
    { method: 'POST', body: JSON.stringify(payload) },
    true,
    25000
  );
}

export async function quickAdaptDecide(
  proposalId: string,
  decision: 'ACCEPT' | 'REJECT',
  optionId?: string
): Promise<EnrichedTrip & { decision: string; proposal_id: string }> {
  return request(`/api/v2/adapt/proposals/${encodeURIComponent(proposalId)}/decision`, {
    method: 'POST',
    body: JSON.stringify({ decision, option_id: optionId ?? null }),
  });
}

// ==================== TRACKING, SIMULATOR, SAFETY & RECAP ====================

export async function getMapData(itineraryId: string, dayNumber: number): Promise<MapData> {
  return request(`/api/v2/tracking/${encodeURIComponent(itineraryId)}/map-data?day_number=${dayNumber}`);
}

export async function updateLiveLocation(
  itineraryId: string,
  lat: number,
  lng: number,
  dayNumber: number
) {
  return request(`/api/v2/tracking/${encodeURIComponent(itineraryId)}/location`, {
    method: 'POST',
    body: JSON.stringify({ lat, lng, day_number: dayNumber }),
  });
}

export async function simulateRide(
  itineraryId: string,
  payload: {
    enabled: boolean;
    progress: number;
    day_number: number;
    inject_event?: 'NONE' | 'RAIN_BAOLOC' | 'TRAFFIC_PRENN' | 'FATIGUE' | 'RAIN_DALAT';
  }
): Promise<{
  tracking: TrackingState;
  rider_position: { lat: number; lng: number };
  next_stop: MapData['next_stop'];
  proactive_alert: {
    scenario: QuickAdaptScenario;
    severity: string;
    title: string;
    message: string;
  } | null;
}> {
  return request(`/api/v2/tracking/${encodeURIComponent(itineraryId)}/simulate`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function manageSafetyTimer(
  itineraryId: string,
  payload: {
    action: 'START' | 'CHECK_IN' | 'CANCEL';
    duration_minutes?: number;
    checkpoint_note?: string;
  }
): Promise<{
  tracking: TrackingState;
  emergency_contact: { name: string; phone: string };
  share_message: string;
}> {
  return request(`/api/v2/tracking/${encodeURIComponent(itineraryId)}/safety-timer`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function checkinStop(
  itineraryId: string,
  activityId: string,
  baseVersion: number
): Promise<EnrichedTrip> {
  return request(`/api/v2/tracking/${encodeURIComponent(itineraryId)}/checkin`, {
    method: 'POST',
    body: JSON.stringify({ activity_id: activityId, base_version: baseVersion }),
  });
}

export async function addJournalEntry(
  itineraryId: string,
  payload: {
    activity_id?: string | null;
    place_name: string;
    note?: string;
    mood: 'AMAZING' | 'GREAT' | 'TIRED' | 'RAINY';
    actual_cost_vnd: number;
    expense_category?: ExpenseCategory;
  }
) {
  return request(`/api/v2/tracking/${encodeURIComponent(itineraryId)}/journal`, {
    method: 'POST',
    body: JSON.stringify({ note: '', expense_category: 'OTHER', ...payload }),
  });
}

export async function deleteJournalEntry(itineraryId: string, entryId: string): Promise<void> {
  await request(
    `/api/v2/tracking/${encodeURIComponent(itineraryId)}/journal/${encodeURIComponent(entryId)}`,
    { method: 'DELETE' }
  );
}

export async function getTripRecap(itineraryId: string): Promise<TripRecap> {
  return request(`/api/v2/tracking/${encodeURIComponent(itineraryId)}/recap`);
}
