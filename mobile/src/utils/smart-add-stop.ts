/**
 * Pure helpers for smart in-place stop insertion, Vietnamese clock extraction
 * from AI concierge messages, and day-context suggestion ranking.
 */

export type TimeSlotPreset = {
  id: string; // 'AUTO' or 'HH:mm'
  label: string;
};

export const ADD_TIME_PRESETS: readonly TimeSlotPreset[] = [
  { id: 'AUTO', label: 'Tự chọn giờ trống' },
  { id: '06:00', label: '06:00' },
  { id: '07:30', label: '07:30' },
  { id: '11:45', label: '11:45' },
  { id: '15:00', label: '15:00' },
  { id: '18:30', label: '18:30' },
];

export const HHMM_RE = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;

export function isValidHhmm(raw: string): boolean {
  return HHMM_RE.test((raw || '').trim());
}

/**
 * Extract an explicit Vietnamese clock mention from a user's recent chat prompt
 * (e.g. "lúc 6h", "6h30", "06:00", "7 giờ 15 sáng", "2 giờ chiều").
 */
export function extractRequestedClockTime(text?: string | null): string | null {
  const raw = (text || '').trim().toLowerCase();
  if (!raw) return null;

  // Match explicit HH:MM first
  const colonMatch = raw.match(/\b([01]?\d|2[0-3]):([0-5]\d)\b/);
  if (colonMatch) {
    const h = Number(colonMatch[1]);
    const m = Number(colonMatch[2]);
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  }

  // Match Vietnamese "6h", "6h30", "6 giờ", "7 giờ 15", optional "sáng / trưa / chiều / tối"
  const viMatch = raw.match(
    /(?:lúc\s+|tầm\s+|khoảng\s+|vào\s+|từ\s+|\b)(\d{1,2})\s*(?:h|giờ)\s*(\d{1,2})?(?:\s*(sáng|trưa|chiều|tối|đêm))?\b/
  );
  if (!viMatch) return null;

  let hour = Number(viMatch[1]);
  const minute = viMatch[2] ? Number(viMatch[2]) : 0;
  const period = viMatch[3] || '';
  if (!Number.isInteger(hour) || hour < 0 || hour > 23 || !Number.isInteger(minute) || minute < 0 || minute > 59) {
    return null;
  }
  if ((period === 'chiều' || period === 'tối') && hour >= 1 && hour <= 11) {
    hour += 12;
  } else if (period === 'sáng' && hour === 12) {
    hour = 0;
  }
  if (hour > 23) return null;
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

function toMinutes(hhmm?: string | null): number | null {
  if (!hhmm || !HHMM_RE.test(hhmm.trim())) return null;
  const [h, m] = hhmm.trim().split(':').map(Number);
  return h * 60 + m;
}

function approxKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const rad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = rad(lat2 - lat1);
  const dLng = rad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export type DayContextSummary = {
  hasEarlyMorningGap: boolean;
  hasBreakfast: boolean;
  hasLunch: boolean;
  hasDinner: boolean;
  anchorLat: number | null;
  anchorLng: number | null;
  gapHintLabel: string;
};

export function inspectDayContext(
  items: readonly {
    item_type?: string;
    status?: string;
    start_time?: string;
    end_time?: string;
    lat?: number | null;
    lng?: number | null;
    is_return_to_stay?: boolean;
  }[],
  fallbackCenter?: { lat: number; lng: number } | null
): DayContextSummary {
  const active = items
    .filter(it => it.status !== 'SKIPPED' && !it.is_return_to_stay)
    .sort((a, b) => (toMinutes(a.start_time) ?? 9999) - (toMinutes(b.start_time) ?? 9999));

  const firstStart = active.length > 0 ? toMinutes(active[0].start_time) : null;
  const hasEarlyMorningGap = firstStart === null || firstStart >= 8 * 60 + 15;

  let hasBreakfast = false;
  let hasLunch = false;
  let hasDinner = false;
  let latSum = 0;
  let lngSum = 0;
  let coordCount = 0;

  for (const it of active) {
    const sm = toMinutes(it.start_time);
    if (it.item_type === 'FOOD' && sm !== null) {
      if (sm < 10 * 60) hasBreakfast = true;
      else if (sm < 14 * 60 + 30) hasLunch = true;
      else hasDinner = true;
    }
    if (typeof it.lat === 'number' && typeof it.lng === 'number' && Number.isFinite(it.lat) && Number.isFinite(it.lng)) {
      latSum += it.lat;
      lngSum += it.lng;
      coordCount += 1;
    }
  }

  const anchorLat = coordCount > 0 ? latSum / coordCount : (fallbackCenter?.lat ?? null);
  const anchorLng = coordCount > 0 ? lngSum / coordCount : (fallbackCenter?.lng ?? null);

  let gapHintLabel = 'Phù hợp tuyến đường trong ngày';
  if (hasEarlyMorningGap && !hasBreakfast && firstStart !== null) {
    gapHintLabel = `Trống đầu sáng trước ${active[0].start_time} · Gợi ý ăn sáng hoặc cà phê sớm`;
  } else if (!hasLunch) {
    gapHintLabel = 'Chưa có bữa trưa · Gợi ý quán ăn thuận tuyến';
  } else if (!hasDinner) {
    gapHintLabel = 'Chưa có bữa tối · Gợi ý quán tối hoặc dạo đêm';
  }

  return {
    hasEarlyMorningGap,
    hasBreakfast,
    hasLunch,
    hasDinner,
    anchorLat,
    anchorLng,
    gapHintLabel,
  };
}

export type RankableSuggestionPlace = {
  place_id: string;
  name: string;
  category?: string | null;
  lat: number;
  lng: number;
  rating?: number | null;
  meal_roles?: string[] | null;
  opening_hours?: { open?: string; close?: string } | null;
};

/**
 * Rank candidate places for a specific trip day:
 * - Excludes places already scheduled in the trip
 * - Rewards places close to the day's geographic cluster
 * - Boosts breakfast spots when early morning is open, or missing lunch/dinner meals
 */
export function rankSuggestionsForDay<T extends RankableSuggestionPlace>({
  candidates,
  dayContext,
  existingTripPlaceIds,
  limit = 16,
}: {
  candidates: readonly T[];
  dayContext: DayContextSummary;
  existingTripPlaceIds: ReadonlySet<string>;
  limit?: number;
}): (T & { _distKm?: number })[] {
  const scored: { place: T & { _distKm?: number }; score: number }[] = [];

  for (const p of candidates) {
    if (!p.place_id || existingTripPlaceIds.has(p.place_id)) continue;
    const cat = String(p.category || '').toUpperCase();
    if (cat === 'STAY' || cat === 'UTILITY' || cat === 'EN_ROUTE_REST') continue;

    const roles = new Set((p.meal_roles || []).map(x => String(x).toUpperCase()));
    const openM = toMinutes(p.opening_hours?.open);
    let score = Number(p.rating || 4.3);

    if (dayContext.hasEarlyMorningGap && !dayContext.hasBreakfast) {
      if (roles.has('BREAKFAST') && (openM === null || openM <= 7 * 60 + 30)) {
        score += 1.4;
      }
    }
    if (!dayContext.hasLunch && roles.has('LUNCH')) {
      score += 0.9;
    }
    if (!dayContext.hasDinner && roles.has('DINNER')) {
      score += 0.7;
    }

    let distKm: number | undefined;
    if (dayContext.anchorLat !== null && dayContext.anchorLng !== null) {
      distKm = Math.round(approxKm(dayContext.anchorLat, dayContext.anchorLng, p.lat, p.lng) * 10) / 10;
      score -= Math.min(2.8, distKm * 0.18);
    }

    scored.push({ place: { ...p, _distKm: distKm }, score });
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, limit).map(x => x.place);
}
