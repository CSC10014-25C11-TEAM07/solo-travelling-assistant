import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  countSelectedByFilter,
  filterSelectedMustVisit,
} from '../src/utils/location-picker.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const SELECTED_SAMPLE = [
  { place_id: 'p-sight', name: 'Thác Datanla', category: 'SIGHTSEEING' },
  { place_id: 'p-exp', name: 'Len Chocolate Workshop', category: 'EXPERIENCE' },
  { place_id: 'p-food', name: 'Bánh ướt lòng gà Trang', category: 'FOOD' },
  { place_id: 'p-cafe', name: 'Tiệm cà phê Túi Mơ To', category: 'CAFE' },
];

const SAVED_IDS = new Set(['p-sight', 'p-cafe']);

test('filterSelectedMustVisit filters chips strictly to the active category tab and includes EXPERIENCE under SIGHTSEEING', () => {
  assert.deepEqual(
    filterSelectedMustVisit(SELECTED_SAMPLE, 'ALL', SAVED_IDS).map(p => p.place_id),
    ['p-sight', 'p-exp', 'p-food', 'p-cafe']
  );

  // Tham quan includes both SIGHTSEEING and EXPERIENCE, never FOOD or CAFE
  assert.deepEqual(
    filterSelectedMustVisit(SELECTED_SAMPLE, 'SIGHTSEEING', SAVED_IDS).map(p => p.place_id),
    ['p-sight', 'p-exp']
  );

  assert.deepEqual(
    filterSelectedMustVisit(SELECTED_SAMPLE, 'FOOD', SAVED_IDS).map(p => p.place_id),
    ['p-food']
  );

  assert.deepEqual(
    filterSelectedMustVisit(SELECTED_SAMPLE, 'CAFE', SAVED_IDS).map(p => p.place_id),
    ['p-cafe']
  );

  assert.deepEqual(
    filterSelectedMustVisit(SELECTED_SAMPLE, 'SAVED', SAVED_IDS).map(p => p.place_id),
    ['p-sight', 'p-cafe']
  );
});

test('countSelectedByFilter returns accurate per-tab selection badges', () => {
  const counts = countSelectedByFilter(SELECTED_SAMPLE, SAVED_IDS);
  assert.deepEqual(counts, {
    ALL: 4,
    SIGHTSEEING: 2,
    FOOD: 1,
    CAFE: 1,
    SAVED: 2,
  });
});

test('PreferredLocationPickerModal supports isolated STAY / PLACES modes and uses filteredSelectedMustVisit', () => {
  const src = fs.readFileSync(
    path.resolve(__dirname, '../src/components/travel/PreferredLocationPickerModal.tsx'),
    'utf8'
  );
  assert.match(src, /pickerMode\?:\s*'STAY'\s*\|\s*'PLACES'\s*\|\s*'BOTH'/);
  assert.match(src, /pickerMode === 'BOTH' && \(/);
  assert.match(src, /filteredSelectedMustVisit\.map\(/);
  assert.doesNotMatch(src, /mustVisit\.map\(p => \(/);
});
