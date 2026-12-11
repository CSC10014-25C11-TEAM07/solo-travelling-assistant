import assert from 'node:assert/strict';
import test from 'node:test';

import {
  SEARCH_SORT_OPTIONS,
  fromApiSortParam,
  sortPlaces,
  toApiSortParam,
} from '../src/utils/search-sort.ts';

const SAMPLE_PLACES = [
  {
    place_id: 'p-hotel-lux',
    name: 'Dalat Palace Heritage Hotel',
    category: 'STAY',
    address: '2 Trần Phú, Đà Lạt',
    rating: 4.8,
    price_min_vnd: 2_800_000,
    price_max_vnd: 4_500_000,
    distance_km: 0.6,
    highlights: ['Khách sạn di sản trung tâm'],
  },
  {
    place_id: 'p-cafe-view',
    name: 'Tiệm Cà Phê Túi Mơ To',
    category: 'CAFE',
    address: 'Hẻm 31 Sào Nam, Đà Lạt',
    rating: 4.7,
    price_min_vnd: 55_000,
    price_max_vnd: 95_000,
    distance_km: 4.2,
    highlights: ['Cà phê view thung lũng'],
  },
  {
    place_id: 'p-lake-free',
    name: 'Hồ Xuân Hương',
    category: 'SIGHTSEEING',
    address: 'Trung tâm Đà Lạt',
    rating: 4.9,
    price_min_vnd: 0,
    price_max_vnd: 0,
    distance_km: 0.2,
    highlights: ['Dạo bộ ven hồ miễn phí', 'Gần tiệm cà phê'],
  },
  {
    place_id: 'p-cafe-exact',
    name: 'Cà Phê Tùng',
    category: 'CAFE',
    address: '6 Khu Hòa Bình, Đà Lạt',
    rating: 4.5,
    price_min_vnd: 35_000,
    price_max_vnd: 60_000,
    distance_km: 0.4,
    highlights: ['Cà phê cổ điển lâu đời'],
  },
  {
    place_id: 'p-far-stay',
    name: 'Pine Forest Homestay',
    category: 'STAY',
    address: 'Đồi thông ngoại ô, Đà Lạt',
    rating: 4.6,
    price_min_vnd: 650_000,
    price_max_vnd: 900_000,
    distance_km: undefined,
    dist_to_center_km: undefined,
    highlights: ['Homestay yên tĩnh'],
  },
];

test('sortPlaces supports relevance ranking with accent-insensitive Vietnamese query matching', () => {
  const originalOrder = SAMPLE_PLACES.map(p => p.place_id);
  const sorted = sortPlaces(SAMPLE_PLACES, 'relevance', 'ca phe tung');

  // Exact accent-insensitive title match ranks first
  assert.equal(sorted[0].place_id, 'p-cafe-exact');
  // Other cafe matching "ca phe" ranks ahead of non-cafe places
  assert.equal(sorted[1].place_id, 'p-cafe-view');
  // Original array must not be mutated
  assert.deepEqual(
    SAMPLE_PLACES.map(p => p.place_id),
    originalOrder
  );
});

test('sortPlaces sorts by rating descending with distance tie-breaking', () => {
  const sorted = sortPlaces(SAMPLE_PLACES, 'rating');
  assert.deepEqual(
    sorted.map(p => p.place_id),
    ['p-lake-free', 'p-hotel-lux', 'p-cafe-view', 'p-far-stay', 'p-cafe-exact']
  );
});

test('sortPlaces sorts by price ascending (free -> lowest -> highest)', () => {
  const sorted = sortPlaces(SAMPLE_PLACES, 'price_asc');
  assert.deepEqual(
    sorted.map(p => p.place_id),
    ['p-lake-free', 'p-cafe-exact', 'p-cafe-view', 'p-far-stay', 'p-hotel-lux']
  );
});

test('sortPlaces sorts by price descending (highest -> lowest -> free)', () => {
  const sorted = sortPlaces(SAMPLE_PLACES, 'price_desc');
  assert.deepEqual(
    sorted.map(p => p.place_id),
    ['p-hotel-lux', 'p-far-stay', 'p-cafe-view', 'p-cafe-exact', 'p-lake-free']
  );
});

test('sortPlaces sorts by distance ascending and pushes missing distances to the end', () => {
  const sorted = sortPlaces(SAMPLE_PLACES, 'distance');
  assert.deepEqual(
    sorted.map(p => p.place_id),
    ['p-lake-free', 'p-cafe-exact', 'p-hotel-lux', 'p-cafe-view', 'p-far-stay']
  );
});

test('API sort mapping covers all standard sort options safely', () => {
  assert.equal(SEARCH_SORT_OPTIONS.length, 5);
  assert.equal(toApiSortParam('relevance'), 'recommended');
  assert.equal(toApiSortParam('rating'), 'rating');
  assert.equal(toApiSortParam('price_asc'), 'price_asc');
  assert.equal(toApiSortParam('price_desc'), 'price_desc');
  assert.equal(toApiSortParam('distance'), 'distance');
  assert.equal(fromApiSortParam('recommended'), 'relevance');
  assert.equal(fromApiSortParam('price_desc'), 'price_desc');
  assert.equal(fromApiSortParam('unknown'), 'relevance');
});
