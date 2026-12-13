import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  analyzePinBalance,
  isMainMealPlace,
  isNightlifeBarPlace,
  isSnackPlace,
  mergePinWarnings,
} from '../src/utils/pin-balance.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const SNACK_1 = { place_id: 'sn-1', name: 'Kem Bơ Thanh Thảo', category: 'FOOD', meal_roles: ['SNACK'] };
const SNACK_2 = { place_id: 'sn-2', name: 'Bánh Tráng Nướng Dì Đinh', category: 'FOOD', meal_roles: ['SNACK'] };
const SNACK_3 = { place_id: 'sn-3', name: 'Chè Hé Đà Lạt', category: 'FOOD', meal_roles: ['SNACK'] };
const LUNCH_1 = { place_id: 'fd-1', name: 'Cơm Niêu Như Ngọc', category: 'FOOD', meal_roles: ['LUNCH'] };
const LUNCH_2 = { place_id: 'fd-2', name: 'Cơm Tấm Mei', category: 'FOOD', meal_roles: ['LUNCH'] };
const DINNER_1 = { place_id: 'fd-3', name: 'Lẩu Bò Ba Toa', category: 'FOOD', meal_roles: ['DINNER'] };
const CAFE_1 = { place_id: 'cf-1', name: 'Tiệm Cà Phê Túi Mơ To', category: 'CAFE' };
const CAFE_2 = { place_id: 'cf-2', name: 'Là Việt Coffee', category: 'CAFE' };
const CAFE_3 = { place_id: 'cf-3', name: 'An Cafe Đà Lạt', category: 'CAFE' };
const BAR_1 = { place_id: 'br-1', name: 'LOCO Cocktail Bar', category: 'CAFE', venue_purpose: 'nightlife' };
const BAR_2 = { place_id: 'br-2', name: 'Heyla Cocktail Bar', category: 'CAFE', venue_purpose: 'nightlife' };
const SIGHT_1 = { place_id: 'sg-1', name: 'Đồi Chè Cầu Đất', category: 'SIGHTSEEING' };

test('place classifiers distinguish snacks, main meals, and nightlife bars accurately', () => {
  assert.equal(isSnackPlace(SNACK_1), true);
  assert.equal(isMainMealPlace(SNACK_1), false);
  assert.equal(isMainMealPlace(LUNCH_1), true);
  assert.equal(isSnackPlace(LUNCH_1), false);
  assert.equal(isNightlifeBarPlace(BAR_1), true);
  assert.equal(isNightlifeBarPlace(CAFE_1), false);
});

test('analyzePinBalance warns when user selects too many snack spots for trip duration or same day', () => {
  const tripWarn = analyzePinBalance({
    places: [SNACK_1, SNACK_2, SNACK_3],
    numDays: 2,
    interests: ['nature', 'food'],
  });
  assert.equal(tripWarn.length, 1);
  assert.equal(tripWarn[0].code, 'TOO_MANY_SNACKS');
  assert.equal(tripWarn[0].count, 3);
  assert.equal(tripWarn[0].recommended_max, 2);

  // Even 2 snacks on a 3-day trip warn if both are locked onto Day 1
  const dayWarn = analyzePinBalance({
    places: [SNACK_1, SNACK_2],
    numDays: 3,
    visitDays: { 'sn-1': 1, 'sn-2': 1 },
    interests: ['nature'],
  });
  assert.equal(dayWarn.length, 1);
  assert.equal(dayWarn[0].code, 'TOO_MANY_SNACKS');
  assert.equal(dayWarn[0].day_number, 1);
});

test('analyzePinBalance warns on duplicate same-slot main meals on a day, excess cafes, and excess bars', () => {
  const mealWarn = analyzePinBalance({
    places: [LUNCH_1, LUNCH_2],
    numDays: 2,
    visitDays: { 'fd-1': 1, 'fd-2': 1 },
  });
  assert.equal(mealWarn.some(w => w.code === 'TOO_MANY_MAIN_MEALS' && w.day_number === 1), true);

  // Excess cafes warn when user did NOT choose cafe interest, stay silent when user chose cafe interest
  const cafeWarnNoPref = analyzePinBalance({
    places: [CAFE_1, CAFE_2, CAFE_3],
    numDays: 2,
    interests: ['nature', 'food'],
  });
  assert.equal(cafeWarnNoPref.some(w => w.code === 'TOO_MANY_CAFES'), true);

  const cafeOkWithPref = analyzePinBalance({
    places: [CAFE_1, CAFE_2, CAFE_3],
    numDays: 2,
    interests: ['cafe', 'relax'],
  });
  assert.equal(cafeOkWithPref.some(w => w.code === 'TOO_MANY_CAFES'), false);

  // 2 bars on a 2-day (1-night) trip trigger HIGH severity TOO_MANY_BARS
  const barWarn = analyzePinBalance({
    places: [BAR_1, BAR_2],
    numDays: 2,
  });
  assert.equal(barWarn.some(w => w.code === 'TOO_MANY_BARS' && w.severity === 'HIGH'), true);
});

test('analyzePinBalance returns zero warnings for a balanced selection and mergePinWarnings deduplicates', () => {
  const balanced = analyzePinBalance({
    places: [SIGHT_1, LUNCH_1, DINNER_1, SNACK_1, CAFE_1, BAR_1],
    numDays: 2,
    interests: ['nature', 'food'],
  });
  assert.deepEqual(balanced, []);

  const clientW = analyzePinBalance({ places: [SNACK_1, SNACK_2, SNACK_3], numDays: 2 });
  const merged = mergePinWarnings(clientW, [{ ...clientW[0], title: 'Server-refined title' }]);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].title, 'Server-refined title');
});

test('PreferredLocationPickerModal and TripWizardModal wire analyzePinBalance soft warnings', () => {
  const pickerSrc = fs.readFileSync(
    path.resolve(__dirname, '../src/components/travel/PreferredLocationPickerModal.tsx'),
    'utf8'
  );
  const wizardSrc = fs.readFileSync(
    path.resolve(__dirname, '../src/components/travel/TripWizardModal.tsx'),
    'utf8'
  );
  assert.match(pickerSrc, /analyzePinBalance/);
  assert.match(pickerSrc, /pinBalanceWarnings\.length > 0/);
  assert.match(wizardSrc, /mergePinWarnings/);
  assert.match(wizardSrc, /activePinWarnings\.length > 0/);
});
