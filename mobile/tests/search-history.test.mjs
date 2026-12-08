import assert from 'node:assert/strict';
import test from 'node:test';

import {
  MAX_SEARCH_HISTORY,
  deleteSearchHistoryEntry,
  sanitizeHistoryList,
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
