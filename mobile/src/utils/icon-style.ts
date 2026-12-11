import type { IconWeight } from 'phosphor-react-native';

/**
 * Glyphs whose Phosphor `fill` variant wraps the symbol inside a solid square box.
 * Keep these as heavy `bold` glyphs so they never double-box inside flat buttons.
 */
const BOLD_STROKE_ICONS = new Set<string>(['plus', 'close', 'check', 'list', 'dotsThree']);

/**
 * Unchecked hollow checkbox icon (paired with solid `fill` `checkSquare`).
 */
const HOLLOW_TOGGLE_ICONS = new Set<string>(['square']);

/**
 * Normalizes Phosphor icon weights to a crisp **flat and solid** visual grammar:
 * - Pictorial, navigation, category, weather, and action icons render solid `fill`
 * - Pure geometric control symbols (`+`, `×`, `✓`, list, dots) render heavy `bold`
 * - Unchecked `square` stays hollow `regular` for clear binary contrast against `checkSquare`
 */
export function resolveFlatIconWeight(
  _weight: IconWeight = 'fill',
  name?: string,
): IconWeight {
  if (name && HOLLOW_TOGGLE_ICONS.has(name)) return 'regular';
  if (name && BOLD_STROKE_ICONS.has(name)) return 'bold';
  return 'fill';
}

/**
 * Standard flat button & control height scale for pixel-aligned rows across desktop & mobile.
 */
export const FLAT_CONTROL_METRICS = {
  ctaHeight: 44,
  toolbarHeight: 40,
  compactBtnHeight: 32,
  chipHeight: 32,
  iconBtnSm: 32,
  iconBtnMd: 36,
  iconBtnLg: 40,
  radiusButton: 10,
  radiusCompact: 8,
} as const;
