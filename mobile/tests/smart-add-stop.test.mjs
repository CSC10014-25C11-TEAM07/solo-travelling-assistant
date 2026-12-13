import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  extractRequestedClockTime,
  inspectDayContext,
  isValidHhmm,
  rankSuggestionsForDay,
} from '../src/utils/smart-add-stop.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

test('extractRequestedClockTime parses Vietnamese natural time mentions accurately', () => {
  assert.equal(extractRequestedClockTime('thêm một địa điểm ăn sáng vào lúc 6h'), '06:00');
  assert.equal(extractRequestedClockTime('xếp quán phở lúc 6h30 sáng giúp mình'), '06:30');
  assert.equal(extractRequestedClockTime('đi cà phê tầm 2 giờ chiều nhé'), '14:00');
  assert.equal(extractRequestedClockTime('ăn tối lúc 7 giờ 15 tối'), '19:15');
  assert.equal(extractRequestedClockTime('chèn vào 07:45 ngày 2'), '07:45');
  assert.equal(extractRequestedClockTime('gợi ý quán bánh căn ngon ở Đà Lạt'), null);
  assert.equal(isValidHhmm('06:00'), true);
  assert.equal(isValidHhmm('25:99'), false);
});

test('inspectDayContext detects early morning open gap before 08:45 and missing meals', () => {
  const ctx = inspectDayContext(
    [
      { item_type: 'CAFE', status: 'PLANNED', start_time: '08:45', end_time: '09:30', lat: 11.94, lng: 108.44 },
      { item_type: 'SIGHTSEEING', status: 'PLANNED', start_time: '14:30', end_time: '15:45', lat: 11.93, lng: 108.43 },
    ],
    { lat: 11.942, lng: 108.437 }
  );
  assert.equal(ctx.hasEarlyMorningGap, true);
  assert.equal(ctx.hasBreakfast, false);
  assert.equal(ctx.hasLunch, false);
  assert.equal(ctx.hasDinner, false);
  assert.match(ctx.gapHintLabel, /08:45/);
});

test('rankSuggestionsForDay excludes existing trip places and boosts early-morning breakfast spots nearby', () => {
  const ctx = inspectDayContext(
    [{ item_type: 'CAFE', status: 'PLANNED', start_time: '08:45', end_time: '09:30', lat: 11.942, lng: 108.437 }],
    { lat: 11.942, lng: 108.437 }
  );
  const ranked = rankSuggestionsForDay({
    candidates: [
      {
        place_id: 'already-in',
        name: 'Quán đã có',
        category: 'FOOD',
        lat: 11.942,
        lng: 108.437,
        rating: 5.0,
        meal_roles: ['BREAKFAST'],
        opening_hours: { open: '06:00', close: '12:00' },
      },
      {
        place_id: 'far-sight',
        name: 'Điểm xa Cầu Đất',
        category: 'SIGHTSEEING',
        lat: 11.88,
        lng: 108.56,
        rating: 4.7,
        opening_hours: { open: '07:00', close: '17:00' },
      },
      {
        place_id: 'near-breakfast',
        name: 'Bánh căn Út Cưng',
        category: 'FOOD',
        lat: 11.944,
        lng: 108.438,
        rating: 4.7,
        meal_roles: ['BREAKFAST', 'LUNCH'],
        opening_hours: { open: '06:00', close: '13:00' },
      },
    ],
    dayContext: ctx,
    existingTripPlaceIds: new Set(['already-in']),
  });

  assert.equal(ranked.some(p => p.place_id === 'already-in'), false);
  assert.equal(ranked[0].place_id, 'near-breakfast');
});

test('SmartAddStopModal, AddToTripSheet, trip.tsx, and assistant.tsx wire preview and time handoff cleanly', () => {
  const modalSrc = fs.readFileSync(
    path.resolve(__dirname, '../src/components/travel/SmartAddStopModal.tsx'),
    'utf8'
  );
  const sheetSrc = fs.readFileSync(
    path.resolve(__dirname, '../src/components/travel/AddToTripSheet.tsx'),
    'utf8'
  );
  const tripSrc = fs.readFileSync(
    path.resolve(__dirname, '../src/app/(tabs)/trip.tsx'),
    'utf8'
  );
  const assistantSrc = fs.readFileSync(
    path.resolve(__dirname, '../src/app/(tabs)/assistant.tsx'),
    'utf8'
  );

  assert.match(modalSrc, /previewAddItemToDayV3/);
  assert.match(modalSrc, /rankSuggestionsForDay/);
  assert.match(modalSrc, /alternative_start_time/);
  assert.match(modalSrc, /tabBarWrap:\s*\{\s*flexShrink:\s*0/);
  assert.match(modalSrc, /timePresetWrap:\s*\{\s*flexShrink:\s*0/);
  assert.match(sheetSrc, /previewAddItemToDayV3/);
  assert.match(sheetSrc, /initialStartTime/);
  assert.match(sheetSrc, /timePresetWrap:\s*\{\s*flexShrink:\s*0/);
  assert.match(tripSrc, /<SmartAddStopModal/);
  assert.match(assistantSrc, /extractRequestedClockTime/);
});
