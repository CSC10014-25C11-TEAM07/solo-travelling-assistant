import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  normalizeTripTitle,
  TRIP_TITLE_MAX_LENGTH,
  validateTripTitle,
} from '../src/utils/trip-title.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SRC_ROOT = path.resolve(__dirname, '../src');

test('normalizeTripTitle trims and collapses internal whitespace cleanly', () => {
  assert.equal(normalizeTripTitle('   Đà   Lạt   cuối tuần  '), 'Đà Lạt cuối tuần');
  assert.equal(normalizeTripTitle('\n\t  Săn mây  \n'), 'Săn mây');
  assert.equal(normalizeTripTitle('   '), '');
});

test('validateTripTitle enforces 2..140 length and change detection accurately', () => {
  const empty = validateTripTitle('   ', 'Đà Lạt 2 ngày');
  assert.equal(empty.valid, false);
  assert.ok(empty.error.length > 0);

  const tooShort = validateTripTitle(' A ', 'Đà Lạt 2 ngày');
  assert.equal(tooShort.valid, false);
  assert.ok(tooShort.error.includes('2'));

  const tooLong = validateTripTitle('A'.repeat(TRIP_TITLE_MAX_LENGTH + 1), 'Đà Lạt 2 ngày');
  assert.equal(tooLong.valid, false);
  assert.ok(tooLong.error.includes('140'));

  const unchanged = validateTripTitle('  Đà Lạt   2 ngày  ', 'Đà Lạt 2 ngày');
  assert.equal(unchanged.valid, true);
  assert.equal(unchanged.hasChanged, false);

  const updated = validateTripTitle('  Săn mây   Đà Lạt  ', 'Đà Lạt 2 ngày');
  assert.equal(updated.valid, true);
  assert.equal(updated.hasChanged, true);
  assert.equal(updated.normalized, 'Săn mây Đà Lạt');
  assert.equal(updated.error, '');
});

test('rename trip feature is wired across TravelContext, RenameTripModal, and TripWorkspaceScreen', () => {
  const ctxSrc = fs.readFileSync(path.join(SRC_ROOT, 'features/travel/context.tsx'), 'utf8');
  assert.match(ctxSrc, /\brenameTrip\b/);
  assert.match(ctxSrc, /patchTripV3\(tripId,\s*\{\s*title\s*\}\)/);

  const tripSrc = fs.readFileSync(path.join(SRC_ROOT, 'app/(tabs)/trip.tsx'), 'utf8');
  assert.match(tripSrc, /\bRenameTripModal\b/);
  assert.match(tripSrc, /\bhandleRenameTrip\b/);
  assert.match(tripSrc, /Đổi tên chuyến đi/);
});
