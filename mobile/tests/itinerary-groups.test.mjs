import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  buildItineraryGroups,
  buildLinearItinerary,
  buildTransitConnectorMeta,
  classifyReplanChange,
  computeInterStopGapMinutes,
  computeStopDurationMinutes,
  formatDurationBadge,
  getFixedMilestoneKind,
  getTimeOfDayPeriod,
  isReturnToStayItem,
  parseReplanDiffLine,
} from '../src/utils/itinerary-groups.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const SAMPLE_ITEMS = [
  {
    item_id: 'i-1',
    item_type: 'STAY',
    title: 'Nhận phòng · Dalat Boutique Hotel',
    start_time: '13:00',
    end_time: '13:30',
    status: 'PLANNED',
  },
  {
    item_id: 'i-2',
    item_type: 'SIGHTSEEING',
    title: 'Hồ Xuân Hương',
    start_time: '14:00',
    end_time: '15:15',
    status: 'VISITED',
  },
  {
    item_id: 'i-3',
    item_type: 'CAFE',
    title: 'Tiệm cà phê Túi Mơ To',
    start_time: '15:30',
    end_time: '16:45',
    status: 'PLANNED',
  },
  {
    item_id: 'i-4',
    item_type: 'SIGHTSEEING',
    title: 'Quảng trường Lâm Viên',
    start_time: '17:00',
    end_time: '18:00',
    status: 'PLANNED',
  },
  {
    item_id: 'i-5',
    item_type: 'STAY',
    title: 'Về nơi lưu trú · Dalat Boutique Hotel',
    start_time: '21:15',
    end_time: '21:30',
    status: 'PLANNED',
    is_return_to_stay: true,
    flexible_time: true,
  },
];

test('isReturnToStayItem & getFixedMilestoneKind classify STAY nodes accurately', () => {
  assert.equal(isReturnToStayItem(SAMPLE_ITEMS[4]), true);
  assert.equal(isReturnToStayItem(SAMPLE_ITEMS[0]), false);
  assert.equal(getFixedMilestoneKind(SAMPLE_ITEMS[0]), 'CHECK_IN');
  assert.equal(
    getFixedMilestoneKind({
      item_type: 'STAY',
      title: 'Trả phòng · Dalat Boutique Hotel',
    }),
    'CHECK_OUT'
  );
  assert.equal(getFixedMilestoneKind(SAMPLE_ITEMS[4]), null);
  assert.equal(getFixedMilestoneKind(SAMPLE_ITEMS[3]), null);
});

test('buildItineraryGroups separates return-to-stay and groups milestones cleanly', () => {
  const grouped = buildItineraryGroups(SAMPLE_ITEMS);

  assert.ok(grouped.returnToStayItem);
  assert.equal(grouped.returnToStayItem.item_id, 'i-5');
  assert.equal(grouped.lastMovableIndex, 3);

  const keys = grouped.sections.map(s => s.key);
  assert.deepEqual(keys, ['PAST', 'TRAVEL_STAY', 'ACTIVITY', 'FOOD_REST']);

  const past = grouped.sections.find(s => s.key === 'PAST');
  assert.equal(past?.defaultCollapsed, true);
  assert.equal(past?.entries.length, 1);
  assert.equal(past?.entries[0].item.item_id, 'i-2');

  const staySec = grouped.sections.find(s => s.key === 'TRAVEL_STAY');
  assert.equal(staySec?.defaultCollapsed, false);
  assert.equal(staySec?.entries[0].item.item_id, 'i-1');
});

test('parseReplanDiffLine & classifyReplanChange parse Before/After diffs accurately', () => {
  const b1 = parseReplanDiffLine('09:00–10:30 · Dinh Bảo Đại');
  const a1 = parseReplanDiffLine('09:00–10:30 · Thiền Viện Trúc Lâm');
  assert.equal(b1.time, '09:00–10:30');
  assert.equal(b1.label, 'Dinh Bảo Đại');
  assert.equal(classifyReplanChange(b1, a1), 'SWAP');

  const b2 = parseReplanDiffLine('—');
  const a2 = parseReplanDiffLine('14:00–15:00 · Bảo tàng Lâm Đồng');
  assert.equal(b2.isEmpty, true);
  assert.equal(classifyReplanChange(b2, a2), 'ADD');

  const b3 = parseReplanDiffLine('15:00–16:00 · Chợ Đà Lạt');
  const a3 = parseReplanDiffLine('15:45–16:45 · Chợ Đà Lạt');
  assert.equal(classifyReplanChange(b3, a3), 'TIME_SHIFT');

  const a4 = parseReplanDiffLine('—');
  assert.equal(classifyReplanChange(b3, a4), 'REMOVE');
});

test('getTimeOfDayPeriod & formatDurationBadge map clock times and durations cleanly', () => {
  assert.equal(getTimeOfDayPeriod('07:30'), 'MORNING');
  assert.equal(getTimeOfDayPeriod('11:29'), 'MORNING');
  assert.equal(getTimeOfDayPeriod('11:30'), 'NOON');
  assert.equal(getTimeOfDayPeriod('13:45'), 'NOON');
  assert.equal(getTimeOfDayPeriod('14:00'), 'AFTERNOON');
  assert.equal(getTimeOfDayPeriod('17:59'), 'AFTERNOON');
  assert.equal(getTimeOfDayPeriod('18:00'), 'EVENING');
  assert.equal(getTimeOfDayPeriod('22:30'), 'EVENING');
  assert.equal(getTimeOfDayPeriod(''), 'MORNING');

  assert.equal(formatDurationBadge(45), '45p');
  assert.equal(formatDurationBadge(60), '1g');
  assert.equal(formatDurationBadge(90), '1g30p');
  assert.equal(formatDurationBadge(0), '');
  assert.equal(formatDurationBadge(undefined), '');
});

test('buildLinearItinerary keeps strict chronological order, inline periods, rail flags & terminal stay', () => {
  const linear = buildLinearItinerary(SAMPLE_ITEMS);

  // Strict chronological order preserved (visited stop stays in place at index 1)
  assert.deepEqual(
    linear.entries.map(e => e.item.item_id),
    ['i-1', 'i-2', 'i-3', 'i-4']
  );
  assert.deepEqual(
    linear.entries.map(e => e.orderNumber),
    [1, 2, 3, 4]
  );

  // Terminal return-to-stay extracted cleanly
  assert.equal(linear.returnToStayItem?.item_id, 'i-5');

  // Time-of-day anchors fire only on period transitions (13:00 NOON -> 14:00 AFTERNOON)
  assert.equal(linear.entries[0].period, 'NOON');
  assert.equal(linear.entries[0].isPeriodStart, true);
  assert.equal(linear.entries[0].fixedKind, 'CHECK_IN');
  assert.equal(linear.entries[0].showTransitFromPrev, false);

  assert.equal(linear.entries[1].period, 'AFTERNOON');
  assert.equal(linear.entries[1].isPeriodStart, true);
  assert.equal(linear.entries[1].showTransitFromPrev, true);

  assert.equal(linear.entries[2].period, 'AFTERNOON');
  assert.equal(linear.entries[2].isPeriodStart, false);
  assert.equal(linear.entries[2].prevWasVisited, true);

  // Last scheduled stop still links down into returnToStayItem
  assert.equal(linear.entries[3].isLastScheduled, true);
  assert.equal(linear.entries[3].hasNextNode, true);

  // Stats accuracy
  assert.equal(linear.stats.totalStops, 4);
  assert.equal(linear.stats.visitedCount, 1);
  assert.equal(linear.stats.remainingCount, 3);
  assert.equal(linear.stats.progressPct, 25);
  assert.equal(linear.stats.firstStartTime, '13:00');
  assert.equal(linear.stats.lastEndTime, '18:00');
  assert.equal(linear.stats.lastMovableIndex, 3);
  assert.equal(linear.stats.periodCount, 2);

  // Without returnToStayItem, final stop ends the rail
  const noReturn = buildLinearItinerary(SAMPLE_ITEMS.slice(0, 4));
  assert.equal(noReturn.returnToStayItem, null);
  assert.equal(noReturn.entries[3].hasNextNode, false);
});

test('trip.tsx uses linear timeline display with Start -> Dwell -> End bracket and transit connector', () => {
  const tripSrc = fs.readFileSync(path.resolve(__dirname, '../src/app/(tabs)/trip.tsx'), 'utf8');
  assert.match(tripSrc, /\bbuildLinearItinerary\b/);
  assert.match(tripSrc, /\bbuildTransitConnectorMeta\b/);
  assert.match(tripSrc, /Dừng \{durationText\}/);
  assert.doesNotMatch(tripSrc, /\bbuildItineraryGroups\b/);
  assert.doesNotMatch(tripSrc, /\baccordionWrap\b/);
  assert.doesNotMatch(tripSrc, /\bcollapseAllBtn\b/);
});

test('computeStopDurationMinutes, computeInterStopGapMinutes & buildTransitConnectorMeta compute dwell and flexible gaps accurately', () => {
  assert.equal(computeStopDurationMinutes('12:00', '12:30', 0), 30);
  assert.equal(computeStopDurationMinutes('14:00', '15:15', 60), 75);
  assert.equal(computeInterStopGapMinutes('12:30', '13:00'), 30);
  assert.equal(computeInterStopGapMinutes('12:30', '12:45'), 15);

  const exactTransit = buildTransitConnectorMeta({
    prevEndTime: '12:30',
    nextStartTime: '12:45',
    transit: { distance_km: 3.2, duration_minutes: 15, source: 'OSRM_LIVE', mode: 'MOTORBIKE' },
  });
  assert.equal(exactTransit.clockSpan, '12:30 → 12:45');
  assert.equal(exactTransit.flexibleGapMinutes, 0);
  assert.equal(exactTransit.primaryText, 'Di chuyển 15p · 3.2 km');

  const withFlexGap = buildTransitConnectorMeta({
    prevEndTime: '12:30',
    nextStartTime: '13:00',
    transit: { distance_km: 2.4, duration_minutes: 10, source: 'OSRM_LIVE', mode: 'CAR' },
  });
  assert.equal(withFlexGap.flexibleGapMinutes, 20);
  assert.equal(withFlexGap.primaryText, 'Di chuyển 10p · 2.4 km · Nghỉ/linh hoạt 20p');

  const walking = buildTransitConnectorMeta({
    prevEndTime: '15:15',
    nextStartTime: '15:23',
    transit: { distance_km: 0.5, duration_minutes: 8, source: 'ESTIMATED', mode: 'WALK' },
  });
  assert.equal(walking.modeActionLabel, 'Đi bộ');
  assert.equal(walking.primaryText, 'Đi bộ 8p · 0.5 km · ước tính');
});
