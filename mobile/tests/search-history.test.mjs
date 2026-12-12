import assert from 'node:assert/strict';
import test from 'node:test';

import {
  MAX_SEARCH_HISTORY,
  MAX_SECURE_STORE_BYTES,
  deleteSearchHistoryEntry,
  filterHistoryByDestination,
  sanitizeHistoryList,
  serializeHistoryWithinLimit,
  upsertSearchHistory,
} from '../src/services/search-history-core.ts';

test('upsertSearchHistory prepends new entries, deduplicates case-insensitively, and enforces max limit', () => {
  let list = upsertSearchHistory([], { query: 'Cà phê view thung lũng', kind: 'QUERY', timestamp: 100 });
  list = upsertSearchHistory(list, {
    query: 'Đà Nẵng',
    kind: 'DESTINATION',
    destinationId: 'danang',
    subtitle: 'Miền Trung',
    timestamp: 200,
  });
  list = upsertSearchHistory(list, {
    query: '  cà phê view thung lũng ',
    kind: 'QUERY',
    timestamp: 300,
  });

  assert.equal(list.length, 2);
  assert.equal(list[0].query, 'cà phê view thung lũng');
  assert.equal(list[0].timestamp, 300);
  assert.equal(list[1].destinationId, 'danang');

  for (let i = 0; i < MAX_SEARCH_HISTORY + 5; i++) {
    list = upsertSearchHistory(list, { query: `Query ${i}`, kind: 'QUERY', timestamp: 400 + i });
  }
  assert.equal(list.length, MAX_SEARCH_HISTORY);
  assert.equal(list[0].query, `Query ${MAX_SEARCH_HISTORY + 4}`);
});

test('deleteSearchHistoryEntry removes only the targeted id', () => {
  let list = upsertSearchHistory([], {
    query: 'LengKeng Homestay',
    kind: 'PLACE',
    placeId: 'DL-STAY-001',
    timestamp: 10,
  });
  list = upsertSearchHistory(list, { query: 'Lẩu gà lá é', kind: 'QUERY', timestamp: 20 });

  const after = deleteSearchHistoryEntry(list, 'place:DL-STAY-001');
  assert.equal(after.length, 1);
  assert.equal(after[0].query, 'Lẩu gà lá é');
});

test('sanitizeHistoryList filters malformed records and preserves valid items', () => {
  const cleaned = sanitizeHistoryList([
    null,
    { query: '   ', kind: 'QUERY' },
    { id: 'dest:dalat', query: 'Đà Lạt', kind: 'DESTINATION', destinationId: 'dalat', timestamp: 1 },
    { id: 'dup', query: 'Đà Lạt', kind: 'DESTINATION', destinationId: 'dalat', timestamp: 2 },
    { query: 'Phở Hà Nội', kind: 'UNKNOWN_KIND', timestamp: 3 },
  ]);

  assert.equal(cleaned.length, 2);
  assert.equal(cleaned[0].kind, 'DESTINATION');
  assert.equal(cleaned[1].kind, 'QUERY');
});

test('serializeHistoryWithinLimit keeps SecureStore payload strictly under 2048 bytes and omits unused imageUrl', () => {
  let list = [];
  for (let i = 0; i < MAX_SEARCH_HISTORY; i++) {
    list = upsertSearchHistory(list, {
      query: `Tiệm Cà Phê Săn Mây Thung Lũng Thông Rừng Đà Lạt Số ${i + 1}`,
      kind: 'PLACE',
      placeId: `DL-CF-00${i}`,
      destinationId: 'dalat',
      subtitle: 'Hẻm 36 Đường Đặng Thái Thân, Phường 3, Thành phố Đà Lạt, Tỉnh Lâm Đồng, Việt Nam',
      imageUrl: `https://dangdao2007.pythonanywhere.com/api/v1/places/photos/dl-cf-00${i}.jpg`,
      timestamp: 1000 + i,
    });
  }
  const serialized = serializeHistoryWithinLimit(list);
  const byteLen = new TextEncoder().encode(serialized).length;
  assert.ok(byteLen <= MAX_SECURE_STORE_BYTES, `Expected <= ${MAX_SECURE_STORE_BYTES} bytes, got ${byteLen}`);
  assert.ok(!serialized.includes('imageUrl'), 'Unused imageUrl must not bloat SecureStore payload');
  const roundTripped = sanitizeHistoryList(JSON.parse(serialized));
  assert.ok(roundTripped.length >= 6);
  assert.equal(roundTripped[0].placeId, `DL-CF-00${MAX_SEARCH_HISTORY - 1}`);
});

test('filterHistoryByDestination scopes recent searches to the active destination', () => {
  let list = upsertSearchHistory([], { query: 'Bánh căn Đà Lạt', kind: 'QUERY', destinationId: 'dalat', timestamp: 1 });
  list = upsertSearchHistory(list, { query: 'Mì Quảng', kind: 'QUERY', destinationId: 'danang', timestamp: 2 });
  list = upsertSearchHistory(list, { query: 'Cà phê sáng', kind: 'QUERY', timestamp: 3 });

  const dalatOnly = filterHistoryByDestination(list, 'dalat');
  assert.deepEqual(
    dalatOnly.map(x => x.query),
    ['Cà phê sáng', 'Bánh căn Đà Lạt']
  );
  const danangOnly = filterHistoryByDestination(list, 'danang');
  assert.deepEqual(
    danangOnly.map(x => x.query),
    ['Cà phê sáng', 'Mì Quảng']
  );
});
