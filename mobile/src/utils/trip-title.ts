/**
 * Pure trip title normalization & validation helpers.
 * Zero react-native imports so `node --experimental-strip-types --test` runs directly.
 */

export const TRIP_TITLE_MIN_LENGTH = 2;
export const TRIP_TITLE_MAX_LENGTH = 140;

export function normalizeTripTitle(raw: string): string {
  return String(raw || '')
    .trim()
    .replace(/\s+/g, ' ');
}

export type TripTitleValidation = {
  normalized: string;
  valid: boolean;
  hasChanged: boolean;
  error: string;
};

export function validateTripTitle(raw: string, currentTitle?: string): TripTitleValidation {
  const normalized = normalizeTripTitle(raw);
  const currentNormalized = normalizeTripTitle(currentTitle || '');
  const hasChanged = normalized !== currentNormalized;

  if (!normalized) {
    return {
      normalized,
      valid: false,
      hasChanged,
      error: 'Vui lòng nhập tên chuyến đi.',
    };
  }
  if (normalized.length < TRIP_TITLE_MIN_LENGTH) {
    return {
      normalized,
      valid: false,
      hasChanged,
      error: `Tên chuyến đi cần ít nhất ${TRIP_TITLE_MIN_LENGTH} ký tự.`,
    };
  }
  if (normalized.length > TRIP_TITLE_MAX_LENGTH) {
    return {
      normalized,
      valid: false,
      hasChanged,
      error: `Tên chuyến đi tối đa ${TRIP_TITLE_MAX_LENGTH} ký tự.`,
    };
  }

  return {
    normalized,
    valid: true,
    hasChanged,
    error: '',
  };
}
