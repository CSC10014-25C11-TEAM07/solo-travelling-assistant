import assert from 'node:assert/strict';
import test from 'node:test';

import {
  buildItineraryGroups,
  classifyReplanChange,
  getFixedMilestoneKind,
  isReturnToStayItem,
  parseReplanDiffLine,
} from '../src/utils/itinerary-groups.ts';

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
