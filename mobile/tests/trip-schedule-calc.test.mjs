import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  computeEstimatedTripSchedule,
  getDefaultDepartureInputs,
} from '../src/utils/trip-schedule-calc.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const HCMC = { name: 'TP. Hồ Chí Minh', lat: 10.7769, lng: 106.7009 };
const DALAT = { name: 'Đà Lạt', lat: 11.9404, lng: 108.4583 };

test('computeEstimatedTripSchedule computes realistic arrival & return times for road-trip motorbike', () => {
  const out = computeEstimatedTripSchedule({
    destination: DALAT,
    daysCount: 3,
    transportMode: 'MOTORBIKE',
    origin: HCMC,
    originDepartureTime: '06:00',
    returnDepartureTime: '13:00',
    includeRoadTripLeg: true,
    checkInTime: '14:00',
    checkOutTime: '12:00',
  });

  assert.ok(out.road_distance_km !== null && out.road_distance_km >= 280);
  assert.equal(out.outbound_stops_count, 3);
  assert.equal(out.return_stops_count, 2);
  // Departing 06:00 for ~305km on motorbike with 3 rest stops must arrive in afternoon, never 10:00
  assert.ok(out.estimated_arrival_time >= '13:30', `Expected afternoon arrival, got ${out.estimated_arrival_time}`);
  assert.ok(out.estimated_return_home_time >= '19:00', `Expected evening home return, got ${out.estimated_return_home_time}`);
  assert.match(out.outbound_breakdown, /TP\. Hồ Chí Minh/);
  assert.match(out.return_breakdown, /Đà Lạt/);
});

test('computeEstimatedTripSchedule computes flight airport transfer and departure buffer accurately', () => {
  const out = computeEstimatedTripSchedule({
    destination: DALAT,
    daysCount: 3,
    transportMode: 'FLIGHT',
    origin: HCMC,
    originDepartureTime: '08:00',
    returnDepartureTime: '15:00',
    checkInTime: '14:00',
    checkOutTime: '12:00',
  });

  assert.equal(out.estimated_arrival_time, '09:35');
  assert.equal(out.planner_departure_time, '13:15');
  assert.match(out.stay_hint, /14:00/);
  assert.equal(out.warnings.length, 0);
});

test('computeEstimatedTripSchedule supports overnight sleeper bus and local-only trips cleanly', () => {
  const bus = computeEstimatedTripSchedule({
    destination: DALAT,
    daysCount: 3,
    transportMode: 'BUS',
    origin: HCMC,
    originDepartureTime: '22:00',
    returnDepartureTime: '13:30',
    checkInTime: '14:00',
    checkOutTime: '12:00',
  });
  assert.equal(bus.estimated_arrival_day_offset, 1);
  assert.equal(bus.warnings.length, 0);
  assert.match(bus.outbound_breakdown, /chuyến đêm/);

  const local = computeEstimatedTripSchedule({
    destination: DALAT,
    daysCount: 2,
    transportMode: 'LOCAL_ONLY',
    originDepartureTime: '08:30',
    returnDepartureTime: '18:00',
  });
  assert.equal(local.outbound_travel_minutes, 0);
  assert.equal(local.estimated_arrival_time, '08:30');
  assert.equal(local.planner_departure_time, '18:00');
});

test('getDefaultDepartureInputs adapts to transport mode and traveler rhythm', () => {
  assert.equal(getDefaultDepartureInputs('FLIGHT').originDepartureTime, '08:00');
  assert.equal(getDefaultDepartureInputs('MOTORBIKE').originDepartureTime, '06:00');
  assert.equal(getDefaultDepartureInputs('LOCAL_ONLY', 'EARLY_BIRD').originDepartureTime, '07:30');
  assert.equal(getDefaultDepartureInputs('LOCAL_ONLY', 'LATE_RISER').originDepartureTime, '09:30');
});

test('TripWizardModal collects real departure inputs before showing calculated arrival/return output on Step 2', () => {
  const src = fs.readFileSync(
    path.resolve(__dirname, '../src/components/travel/TripWizardModal.tsx'),
    'utf8'
  );
  // Premature Step 1 manual arrival/return inputs are removed
  assert.doesNotMatch(src, /const \[arrivalTime, setArrivalTime\]/);
  assert.match(src, /\bcomputeEstimatedTripSchedule\b/);
  assert.match(src, /Khung giờ đến & về dự kiến/);
  assert.match(src, /Đã có vé cố định\? Tự chỉnh giờ/);
  assert.match(src, /pickerMode=\{locationPickerTab \?\? 'STAY'\}/);
});
