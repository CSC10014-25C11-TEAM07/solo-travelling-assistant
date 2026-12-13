import assert from 'node:assert/strict';
import test from 'node:test';

import {
  formatAccountDisplayName,
  isGuestOrDemoUsername,
  tokenCacheFingerprint,
} from '../src/utils/guest-account.ts';
import {
  clearPlaceSnapshotCache,
  getCachedPlaceSnapshot,
  rememberPlaceSnapshots,
} from '../src/services/place-cache.ts';

test('isolated guest usernames are detected without false positives on regular accounts', () => {
  assert.equal(isGuestOrDemoUsername('demo_rider'), true);
  assert.equal(isGuestOrDemoUsername('guest_a1b2c3d4e5f6'), true);
  assert.equal(isGuestOrDemoUsername('GUEST_0123456789AB'), true);
  assert.equal(isGuestOrDemoUsername('guest_user'), false);
  assert.equal(isGuestOrDemoUsername('phucnhat'), false);
  assert.equal(isGuestOrDemoUsername(''), false);
});

test('account display name renders friendly label for anonymous guests unless custom name set', () => {
  assert.equal(formatAccountDisplayName('', 'guest_a1b2c3d4e5f6'), 'Khách trải nghiệm');
  assert.equal(formatAccountDisplayName('', 'demo_rider'), 'Khách trải nghiệm');
  assert.equal(formatAccountDisplayName('Minh Anh', 'guest_a1b2c3d4e5f6'), 'Minh Anh');
  assert.equal(formatAccountDisplayName('', 'phucnhat'), 'phucnhat');
});

test('token cache fingerprints isolate sessions deterministically', () => {
  const fpA = tokenCacheFingerprint('token-guest-A-12345');
  const fpB = tokenCacheFingerprint('token-guest-B-67890');
  assert.ok(fpA && fpA.startsWith('u_'));
  assert.ok(fpB && fpB.startsWith('u_'));
  assert.notEqual(fpA, fpB);
  assert.equal(tokenCacheFingerprint('token-guest-A-12345'), fpA);
  assert.equal(tokenCacheFingerprint(''), null);
});

test('place snapshot cache remembers live OSM places and clears cleanly on logout', () => {
  clearPlaceSnapshotCache();
  rememberPlaceSnapshots([
    {
      place_id: 'OSM-N4601279489',
      destination_id: 'hoian',
      name: 'Phố cổ Hội An',
      category: 'SIGHTSEEING',
      area: 'CENTER',
      address: 'Hội An, Quảng Nam',
      lat: 15.877,
      lng: 108.328,
      environment: 'MIXED',
      rating: 4.6,
      price_min_vnd: 0,
      price_max_vnd: 120000,
      interests: ['culture'],
      highlights: [],
      tips: '',
      warnings: [],
      image_url: '',
      google_maps_url: 'https://maps.google.com',
    },
  ]);

  const found = getCachedPlaceSnapshot('OSM-N4601279489');
  assert.ok(found);
  assert.equal(found.name, 'Phố cổ Hội An');
  assert.equal(getCachedPlaceSnapshot('NON-EXISTENT'), null);

  clearPlaceSnapshotCache();
  assert.equal(getCachedPlaceSnapshot('OSM-N4601279489'), null);
});
