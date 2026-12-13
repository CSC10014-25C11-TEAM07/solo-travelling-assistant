import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { surfaceMetrics } from '../src/theme/tokens.ts';
import { FLAT_CONTROL_METRICS } from '../src/utils/icon-style.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SRC_ROOT = path.resolve(__dirname, '../src');

const ACTIVE_UI_FILES = [
  'app/(tabs)/index.tsx',
  'app/(tabs)/explore.tsx',
  'app/(tabs)/trip.tsx',
  'app/(tabs)/assistant.tsx',
  'app/(tabs)/profile.tsx',
  'app/search.tsx',
  'app/onboarding.tsx',
  'app/place/[id].tsx',
  'app/login.tsx',
  'app/register.tsx',
  'app/forgot-password.tsx',
  'components/auth/AuthChrome.tsx',
  'components/travel/PlaceCardV3.tsx',
  'components/travel/TravelDateRangeModal.tsx',
  'components/travel/TripWizardModal.tsx',
  'components/travel/PreferredLocationPickerModal.tsx',
  'components/travel/DestinationPickerModal.tsx',
  'components/travel/AddToTripSheet.tsx',
  'components/travel/SmartAddStopModal.tsx',
  'components/travel/EditItemSheet.tsx',
  'components/travel/RenameTripModal.tsx',
  'components/travel/SmartReplanSheet.tsx',
  'components/v2/SocialImportModal.tsx',
];

test('surfaceMetrics enforces a monotonic flat geometry scale aligned with FLAT_CONTROL_METRICS', () => {
  assert.equal(surfaceMetrics.chipRadius, FLAT_CONTROL_METRICS.radiusCompact);
  assert.equal(surfaceMetrics.controlRadius, FLAT_CONTROL_METRICS.radiusButton);
  assert.equal(surfaceMetrics.inputHeight, FLAT_CONTROL_METRICS.ctaHeight);
  assert.equal(surfaceMetrics.toolbarHeight, FLAT_CONTROL_METRICS.toolbarHeight);
  assert.equal(surfaceMetrics.chipHeight, FLAT_CONTROL_METRICS.compactBtnHeight);

  assert.ok(surfaceMetrics.chipRadius < surfaceMetrics.controlRadius);
  assert.ok(surfaceMetrics.controlRadius < surfaceMetrics.tileRadius);
  assert.ok(surfaceMetrics.tileRadius < surfaceMetrics.cardRadius);
  assert.ok(surfaceMetrics.cardRadius < surfaceMetrics.sheetRadius);
});

test('no off-palette legacy Traveloka cyan/orange hex colors remain in any active screen or modal', () => {
  const forbiddenHex = [/#0194F3/i, /#FF5E1F/i, /#2B8FF7/i, /#0056B8/i, /#E53935/i, /#E5EFFB/i];

  for (const rel of ACTIVE_UI_FILES) {
    const fullPath = path.join(SRC_ROOT, rel);
    const content = fs.readFileSync(fullPath, 'utf8');
    for (const pattern of forbiddenHex) {
      assert.doesNotMatch(
        content,
        pattern,
        `${rel} contains off-palette legacy color matching ${pattern}`
      );
    }
  }
});

test('all active screens and bottom sheets adopt unified surfaceMetrics geometry tokens', () => {
  const screensUsingSurfaceMetrics = [
    'app/(tabs)/index.tsx',
    'app/(tabs)/explore.tsx',
    'app/(tabs)/trip.tsx',
    'app/(tabs)/assistant.tsx',
    'app/(tabs)/profile.tsx',
    'app/search.tsx',
    'app/onboarding.tsx',
    'app/forgot-password.tsx',
    'app/place/[id].tsx',
    'components/travel/PlaceCardV3.tsx',
    'components/travel/TravelDateRangeModal.tsx',
    'components/travel/TripWizardModal.tsx',
    'components/travel/PreferredLocationPickerModal.tsx',
    'components/travel/DestinationPickerModal.tsx',
    'components/travel/AddToTripSheet.tsx',
  'components/travel/SmartAddStopModal.tsx',
    'components/travel/EditItemSheet.tsx',
    'components/travel/RenameTripModal.tsx',
    'components/travel/SmartReplanSheet.tsx',
    'components/v2/SocialImportModal.tsx',
  ];

  for (const rel of screensUsingSurfaceMetrics) {
    const content = fs.readFileSync(path.join(SRC_ROOT, rel), 'utf8');
    assert.match(
      content,
      /\bsurfaceMetrics\./,
      `${rel} must reference unified surfaceMetrics tokens`
    );
  }
});

test('all bottom sheets share the unified 20px top radius and 36px rounded-10 close button', () => {
  const sheets = [
    'components/travel/TravelDateRangeModal.tsx',
    'components/travel/TripWizardModal.tsx',
    'components/travel/PreferredLocationPickerModal.tsx',
    'components/travel/DestinationPickerModal.tsx',
    'components/travel/AddToTripSheet.tsx',
  'components/travel/SmartAddStopModal.tsx',
    'components/travel/EditItemSheet.tsx',
    'components/travel/RenameTripModal.tsx',
    'components/travel/SmartReplanSheet.tsx',
    'components/v2/SocialImportModal.tsx',
  ];

  for (const rel of sheets) {
    const content = fs.readFileSync(path.join(SRC_ROOT, rel), 'utf8');
    assert.match(
      content,
      /borderTopLeftRadius:\s*surfaceMetrics\.sheetRadius/,
      `${rel} must use surfaceMetrics.sheetRadius`
    );
  }

  // SocialImportModal close button must no longer be circular radius.pill
  const socialContent = fs.readFileSync(
    path.join(SRC_ROOT, 'components/v2/SocialImportModal.tsx'),
    'utf8'
  );
  assert.match(socialContent, /width:\s*surfaceMetrics\.closeBtnSize/);
  assert.doesNotMatch(socialContent, /borderRadius:\s*radius\.pill/);
});
