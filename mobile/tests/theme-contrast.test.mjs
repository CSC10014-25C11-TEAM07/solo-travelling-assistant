import assert from 'node:assert/strict';
import test from 'node:test';

import {
  BLUE_PALETTE,
  darkPalette,
  displayFonts,
  fonts,
  getCategoryMeta,
  getDifficultyMeta,
  getPalette,
  getPhaseMeta,
  lightPalette,
  mapWeatherIconName,
  resolveThemeScheme,
} from '../src/theme/tokens.ts';
import { buildLeafletHtml } from '../src/components/map/leaflet-html.ts';

function rgb(hex) {
  return [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);
}

function luminance(channels) {
  return channels
    .map(v => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
    .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
}

function contrast(hexA, hexB) {
  const a = luminance(rgb(hexA));
  const b = luminance(rgb(hexB));
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

function assertAA(fg, bg, label, min = 4.5) {
  const ratio = contrast(fg, bg);
  assert.ok(
    ratio >= min,
    `${label}: expected contrast >= ${min}:1, got ${ratio.toFixed(2)}:1 (${fg} on ${bg})`
  );
}

for (const palette of [lightPalette, darkPalette]) {
  test(`${palette.scheme} mode core text, buttons, hero, and status pairs meet WCAG AA (>= 4.5:1)`, () => {
    // Primary, secondary, and muted body inks across surfaces
    for (const surface of [palette.bg, palette.surface, palette.surfaceSubtle, palette.surfaceMuted]) {
      assertAA(palette.ink, surface, `${palette.scheme} ink on ${surface}`);
      assertAA(palette.inkSecondary, surface, `${palette.scheme} inkSecondary on ${surface}`);
      assertAA(palette.muted, surface, `${palette.scheme} muted on ${surface}`);
    }

    // Primary & Accent controls
    assertAA(palette.onPine, palette.pine, `${palette.scheme} onPine on pine`);
    assertAA(palette.pine, palette.surface, `${palette.scheme} pine on surface`);
    assertAA(palette.pine, palette.pineSoft, `${palette.scheme} pine on pineSoft`);
    assertAA(palette.onAccent, palette.accent, `${palette.scheme} onAccent on accent`);
    assertAA(palette.accentDark, palette.accentSoft, `${palette.scheme} accentDark on accentSoft`);
    assertAA(palette.accentDark, palette.surface, `${palette.scheme} accentDark on surface`);

    // Hero canopy card
    assertAA(palette.heroInk, palette.heroBg, `${palette.scheme} heroInk on heroBg`);
    assertAA(palette.heroSub, palette.heroBg, `${palette.scheme} heroSub on heroBg`);
    assertAA(
      palette.heroPrimaryBtnText,
      palette.heroPrimaryBtnBg,
      `${palette.scheme} heroPrimaryBtn`
    );

    // Semantic status pairs
    assertAA(palette.danger, palette.surface, `${palette.scheme} danger on surface`);
    assertAA(palette.danger, palette.dangerSoft, `${palette.scheme} danger on dangerSoft`);
    assertAA(palette.onDangerSolid, palette.dangerSolid, `${palette.scheme} onDangerSolid`);
    assertAA(palette.warning, palette.surface, `${palette.scheme} warning on surface`);
    assertAA(palette.warning, palette.warningSoft, `${palette.scheme} warning on warningSoft`);
    assertAA(palette.success, palette.surface, `${palette.scheme} success on surface`);
    assertAA(palette.success, palette.successSoft, `${palette.scheme} success on successSoft`);
    assertAA(palette.onSuccessSolid, palette.successSolid, `${palette.scheme} onSuccessSolid`);
    assertAA(palette.info, palette.surface, `${palette.scheme} info on surface`);
    assertAA(palette.info, palette.infoSoft, `${palette.scheme} info on infoSoft`);

    // Category, Difficulty, and Phase pills
    for (const [k, meta] of Object.entries(getCategoryMeta(palette))) {
      assertAA(meta.color, meta.bg, `${palette.scheme} category ${k}`);
    }
    for (const [k, meta] of Object.entries(getDifficultyMeta(palette))) {
      assertAA(meta.color, meta.bg, `${palette.scheme} difficulty ${k}`);
    }
    for (const [k, meta] of Object.entries(getPhaseMeta(palette))) {
      assertAA(meta.color, meta.bg, `${palette.scheme} phase ${k}`);
    }
  });
}

test('resolveThemeScheme and getPalette enforce light-only white & light-blue mode (dark mode disabled)', () => {
  assert.equal(resolveThemeScheme('light', 'dark'), 'light');
  assert.equal(resolveThemeScheme('dark', 'light'), 'light');
  assert.equal(resolveThemeScheme('system', 'dark'), 'light');
  assert.equal(resolveThemeScheme('system', 'light'), 'light');
  assert.equal(resolveThemeScheme('system', null), 'light');
  assert.equal(getPalette('dark').isDark, false);
  assert.equal(getPalette('light').isDark, false);
});

test('mapWeatherIconName maps weather conditions cleanly to Phosphor AppIconName values', () => {
  assert.equal(mapWeatherIconName('⛈️', 80), 'storm');
  assert.equal(mapWeatherIconName('🌧️', 65), 'rain');
  assert.equal(mapWeatherIconName('⛅', 20), 'cloudSun');
  assert.equal(mapWeatherIconName('☀️', 5), 'sun');
});

test('buildLeafletHtml includes ONLY OSM & Esri Satellite (no CartoDB), touch-safe controls, and commercial theme colors', () => {
  const darkHtml = buildLeafletHtml({
    markers: [],
    riderPosition: { lat: 11.9408, lng: 108.4451 },
    darkMode: true,
  });
  const lightHtml = buildLeafletHtml({ markers: [], darkMode: false });

  for (const html of [darkHtml, lightHtml]) {
    assert.match(html, /tile\.openstreetmap\.org/);
    assert.match(html, /World_Imagery/);
    assert.match(html, /Đường phố \(OSM\)/);
    assert.match(html, /Vệ tinh/);
    assert.match(html, /touch-action:\s*none/);
    assert.match(html, /MAP_INTERACT/);
    assert.match(html, /Vị trí tôi/);
    assert.doesNotMatch(html, /cartocdn/i);
    assert.doesNotMatch(html, /dark_all/);
    assert.doesNotMatch(html, /rastertiles\/voyager/);
  }

  assert.match(darkHtml, /#0B1220/);
  assert.match(lightHtml, /#EFF3FF/);
});

test('lightPalette exposes the exact 6-shade monochromatic blue palette', () => {
  assert.deepEqual(BLUE_PALETTE, {
    ice: '#EFF3FF',
    mist: '#C6DBEF',
    sky: '#9ECAE1',
    azure: '#6BAED6',
    steel: '#3182BD',
    navy: '#08519C',
  });
  assert.equal(lightPalette.bg, '#EFF3FF');
  assert.equal(lightPalette.border, '#C6DBEF');
  assert.equal(lightPalette.borderStrong, '#9ECAE1');
  assert.equal(lightPalette.paletteAzure, '#6BAED6');
  assert.equal(lightPalette.paletteSteel, '#3182BD');
  assert.equal(lightPalette.primary, '#08519C');
});

test('global font tokens exclusively use clean BeVietnamPro sans-serif weights', () => {
  for (const [token, family] of Object.entries(fonts)) {
    assert.match(
      family,
      /^BeVietnamPro_/,
      `font token "${token}" must use BeVietnamPro sans-serif, got "${family}"`
    );
    assert.doesNotMatch(family, /JetBrains|Playfair|Mono|Serif/i);
  }
});

test('editorial displayFonts expose Vietnamese-supported Dancing Script handwritten accents', () => {
  assert.equal(displayFonts.handwritten, 'DancingScript_700Bold');
  assert.equal(displayFonts.handwrittenSemiBold, 'DancingScript_600SemiBold');
});
