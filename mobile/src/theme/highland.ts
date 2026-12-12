/**
 * Sylvan Liquid Glass × Highland Editorial Design System
 * Re-exports 3-layer Light ("Sương Sớm Rừng Thông") and Dark ("Đêm Rừng Thông Sương") tokens,
 * Triple-Voice Typography, Motion physics, and formatting utilities.
 */

import {
  darkPalette,
  displayFonts,
  fonts,
  getCategoryMeta,
  getDifficultyMeta,
  getPalette,
  getPhaseMeta,
  iconSize,
  lightPalette,
  mapWeatherIconName,
  motion,
  primitives,
  radius,
  resolveThemeScheme,
  spacing,
  surfaceMetrics,
  touchTarget,
  type AppIconName,
  type AppPalette,
  type CategoryMetaItem,
  type ResolvedScheme,
  type ThemeMode,
} from './tokens';

export {
  darkPalette,
  displayFonts,
  fonts,
  getCategoryMeta,
  getDifficultyMeta,
  getPalette,
  getPhaseMeta,
  iconSize,
  lightPalette,
  mapWeatherIconName,
  motion,
  primitives,
  radius,
  resolveThemeScheme,
  spacing,
  surfaceMetrics,
  touchTarget,
  type AppIconName,
  type AppPalette,
  type CategoryMetaItem,
  type ResolvedScheme,
  type ThemeMode,
};

/** Backward-compatible static light reference */
export const highland = lightPalette;

export function formatVnd(amount: number | undefined | null): string {
  if (!amount || amount <= 0) return 'Miễn phí';
  if (amount >= 1_000_000) {
    const millions = amount / 1_000_000;
    return `${millions % 1 === 0 ? millions.toFixed(0) : millions.toFixed(1)}tr`;
  }
  return `${Math.round(amount / 1000)}k`;
}

export function formatPriceRange(min?: number, max?: number): string {
  if ((!min || min === 0) && (!max || max === 0)) return 'Miễn phí';
  if (!max || max === min) return formatVnd(min);
  if (!min || min === 0) return `0 – ${formatVnd(max)}`;
  return `${formatVnd(min)} – ${formatVnd(max)}`;
}

/** Static light-mode metadata exports kept for backward compatibility */
export const CATEGORY_META = getCategoryMeta(lightPalette);
export const DIFFICULTY_META = getDifficultyMeta(lightPalette);
export const PHASE_META = getPhaseMeta(lightPalette);

export const VEHICLE_LABELS: Record<string, string> = {
  SCOOTER: 'Xe tay ga',
  UNDERBONE: 'Xe số',
  MANUAL_CLUTCH: 'Xe côn tay',
};

export const EXPERIENCE_LABELS: Record<string, string> = {
  BEGINNER: 'Tay lái mới',
  INTERMEDIATE: 'Kinh nghiệm vừa',
  EXPERIENCED: 'Tay lái cứng',
};

export const BUDGET_LABELS: Record<string, string> = {
  BUDGET: 'Tiết kiệm',
  MODERATE: 'Vừa phải',
  COMFORT: 'Nghỉ dưỡng',
};
