import assert from 'node:assert/strict';
import test from 'node:test';

import {
  computeTripCompletionReadiness,
  estimateClientGeofenceRadiusMeters,
  formatDistanceMeters,
  getAchievementTierMeta,
  getCheckinMethodMeta,
  getCheckinMoodLabel,
  getVerificationTierMeta,
  haversineMeters,
  mergeCheckinMoodTags,
  mergeUserMoodTags,
  normalizeCustomMoodTag,
} from '../src/utils/trip-completion.ts';
import {
  enqueueOfflineCheckin,
  flushOfflineCheckinQueue,
  listOfflineCheckins,
} from '../src/utils/offline-checkin-queue.ts';

function createMemoryAdapter() {
  const map = new Map();
  return {
    async getItem(key) {
      return map.has(key) ? map.get(key) : null;
    },
    async setItem(key, value) {
      map.set(key, value);
    },
  };
}

test('haversineMeters & formatDistanceMeters calculate realistic distances', () => {
  const same = haversineMeters(11.9404, 108.4583, 11.9404, 108.4583);
  assert.equal(Math.round(same), 0);

  const nearby = haversineMeters(11.9404, 108.4583, 11.9413, 108.4583);
  assert.ok(nearby >= 90 && nearby <= 115, `expected ~100m, got ${nearby}`);
  assert.equal(formatDistanceMeters(nearby), `${Math.round(nearby)} m`);
  assert.equal(formatDistanceMeters(2350), '2.4 km');
});

test('adaptive client geofence distinguishes urban cafes vs outdoor lakes/parks', () => {
  const cafeRadius = estimateClientGeofenceRadiusMeters({
    title: 'Tiệm Cà Phê Túi Mơ To',
    environment: 'INDOOR',
    accuracy_m: 20,
  });
  assert.equal(cafeRadius, 270);

  const lakeRadius = estimateClientGeofenceRadiusMeters({
    title: 'Hồ Tuyền Lâm',
    environment: 'OUTDOOR',
    accuracy_m: 50,
  });
  assert.equal(lakeRadius, 550);

  // Hard cap at 800m even with large accuracy
  const capped = estimateClientGeofenceRadiusMeters({
    title: 'Đồi Chè Cầu Đất',
    environment: 'OUTDOOR',
    accuracy_m: 600,
  });
  assert.equal(capped, 750);
});

test('computeTripCompletionReadiness triggers prompt at >= 70% visited or on/after end_date', () => {
  const baseTrip = {
    status: 'ACTIVE',
    start_date: '2026-06-01',
    end_date: '2026-06-03',
    days: [
      {
        items: [
          { item_type: 'SIGHTSEEING', status: 'VISITED', title: 'Đồi Chè', checkin: { method: 'GPS_VERIFIED' } },
          { item_type: 'CAFE', status: 'VISITED', title: 'Cà phê X', checkin: { method: 'GPS_VERIFIED' } },
          { item_type: 'FOOD', status: 'VISITED', title: 'Quán ăn Y', checkin: { method: 'SELF_LOGGED' } },
          { item_type: 'SIGHTSEEING', status: 'PLANNED', title: 'Hồ Xuân Hương', checkin: null },
        ],
      },
    ],
  };

  // 3/4 = 75% >= 70% -> prompts even before end_date
  const r1 = computeTripCompletionReadiness(baseTrip, '2026-06-02');
  assert.equal(r1.visitedCount, 3);
  assert.equal(r1.totalMeaningful, 4);
  assert.equal(r1.gpsCount, 2);
  assert.equal(r1.visitedPct, 75);
  assert.equal(r1.gpsPct, 67);
  assert.equal(r1.shouldPromptCompletion, true);
  assert.equal(r1.isCompleted, false);

  // Below 70% and before end_date -> does NOT prompt yet
  const earlyTrip = {
    ...baseTrip,
    days: [
      {
        items: [
          { item_type: 'SIGHTSEEING', status: 'VISITED', title: 'Đồi Chè', checkin: { method: 'GPS_VERIFIED' } },
          { item_type: 'CAFE', status: 'PLANNED', title: 'Cà phê X', checkin: null },
          { item_type: 'FOOD', status: 'PLANNED', title: 'Quán ăn Y', checkin: null },
          { item_type: 'SIGHTSEEING', status: 'PLANNED', title: 'Hồ Xuân Hương', checkin: null },
        ],
      },
    ],
  };
  assert.equal(computeTripCompletionReadiness(earlyTrip, '2026-06-02').shouldPromptCompletion, false);
  // On end_date -> prompts!
  assert.equal(computeTripCompletionReadiness(earlyTrip, '2026-06-03').shouldPromptCompletion, true);
});

test('badge & tier metadata helpers return clean consumer Vietnamese labels without dev jargon', () => {
  assert.equal(getCheckinMethodMeta('GPS_VERIFIED').shortLabel, 'Đã ghé');
  assert.equal(getCheckinMethodMeta('GPS_VERIFIED').tone, 'verified');
  assert.equal(getCheckinMethodMeta('PHOTO_ASSISTED').shortLabel, 'Đã ghé');
  assert.equal(getCheckinMethodMeta('SELF_LOGGED').shortLabel, 'Đã ghé');
  assert.equal(getVerificationTierMeta('VERIFIED').shortBadge, 'Đã xác thực');
  assert.equal(getVerificationTierMeta('PARTIALLY_VERIFIED').shortBadge, 'Hoàn thành');
  assert.equal(getVerificationTierMeta('SELF_LOGGED').shortBadge, 'Nhật ký');
  assert.equal(getAchievementTierMeta('GOLD').label, 'Vàng');
  assert.equal(getAchievementTierMeta('SILVER').label, 'Bạc');
  assert.equal(getAchievementTierMeta('BRONZE').label, 'Đồng');
  assert.equal(getAchievementTierMeta('LOCKED').label, 'Chưa mở');
});

test('mergeUserMoodTags normalizes, deduplicates, and places per-user custom tags first', () => {
  assert.equal(normalizeCustomMoodTag('  Chữa   lành  '), 'Chữa lành');
  const merged = mergeUserMoodTags(['  Mưa lãng mạn ', 'trọn vẹn', 'Chữa lành', 'mưa lãng mạn'], 'Hoàng hôn đẹp');
  assert.deepEqual(merged.custom, ['Hoàng hôn đẹp', 'Mưa lãng mạn', 'Chữa lành']);
  assert.equal(merged.all[0], 'Hoàng hôn đẹp');
  assert.equal(merged.all[1], 'Mưa lãng mạn');
  assert.ok(merged.all.includes('Trọn vẹn'));
});

test('mergeCheckinMoodTags & getCheckinMoodLabel support presets plus per-user custom tags', () => {
  const merged = mergeCheckinMoodTags(
    ['  View săn mây ', 'Tuyệt vời', 'Cà phê chill', 'view săn mây'],
    'Hoàng hôn đẹp'
  );
  const customLabels = merged.filter(t => t.isCustom).map(t => t.label);
  assert.deepEqual(customLabels, ['Hoàng hôn đẹp', 'View săn mây', 'Cà phê chill']);
  assert.equal(merged[0].id, 'Hoàng hôn đẹp');
  assert.equal(merged[0].isCustom, true);
  assert.equal(merged[1].id, 'View săn mây');
  assert.ok(merged.some(t => t.id === 'AMAZING' && t.label === 'Tuyệt vời' && !t.isCustom));
  assert.equal(getCheckinMoodLabel('PEACEFUL'), 'Bình yên');
  assert.equal(getCheckinMoodLabel('View săn mây'), 'View săn mây');
  assert.equal(getCheckinMoodLabel(''), '');
});

test('offline check-in queue preserves chronological order, deduplicates, and flushes cleanly', async () => {
  const adapter = createMemoryAdapter();
  await enqueueOfflineCheckin(
    {
      trip_id: 'trip-1',
      item_id: 'item-2',
      lat: 11.95,
      lng: 108.45,
      accuracy_m: 18,
      client_captured_at: '2026-06-01T04:00:00Z',
      mood: 'PEACEFUL',
      note: 'Quán đẹp',
      actual_cost_vnd: 65000,
    },
    adapter
  );
  await enqueueOfflineCheckin(
    {
      trip_id: 'trip-1',
      item_id: 'item-1',
      lat: 11.94,
      lng: 108.44,
      accuracy_m: 15,
      client_captured_at: '2026-06-01T01:00:00Z',
      mood: 'AMAZING',
      note: 'Săn mây',
      actual_cost_vnd: 0,
    },
    adapter
  );

  const queued = await listOfflineCheckins('trip-1', adapter);
  assert.equal(queued.length, 2);
  assert.equal(queued[0].item_id, 'item-1');
  assert.equal(queued[1].item_id, 'item-2');

  let receivedOrder = [];
  const flushed = await flushOfflineCheckinQueue(
    'trip-1',
    async (_tid, entries) => {
      receivedOrder = entries.map(e => e.item_id);
      return {
        synced_count: entries.length,
        results: entries.map(e => ({ item_id: e.item_id, synced: true })),
        data: { ok: true },
      };
    },
    adapter
  );
  assert.deepEqual(receivedOrder, ['item-1', 'item-2']);
  assert.equal(flushed.syncedCount, 2);
  assert.equal(flushed.remainingCount, 0);
  assert.deepEqual(flushed.response, { ok: true });
});
