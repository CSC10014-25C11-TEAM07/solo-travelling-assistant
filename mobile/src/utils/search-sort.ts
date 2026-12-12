/**
 * Deterministic search sorting & relevance ranking engine for the Search Engine UI.
 * Pure TypeScript with zero React Native / Expo dependencies so Node unit tests run directly.
 */

export type SearchSortKey = 'relevance' | 'rating' | 'price_asc' | 'price_desc' | 'distance';
export type ApiSortParam = 'recommended' | 'rating' | 'price_asc' | 'price_desc' | 'distance';

export type SearchSortOption = {
  id: SearchSortKey;
  apiSort: ApiSortParam;
  label: string;
  shortLabel: string;
  description: string;
};

export const SEARCH_SORT_OPTIONS: readonly SearchSortOption[] = [
  {
    id: 'relevance',
    apiSort: 'recommended',
    label: 'Liên quan nhất',
    shortLabel: 'Liên quan',
    description: 'Ưu tiên khớp từ khóa, độ nổi bật và đánh giá tốt',
  },
  {
    id: 'rating',
    apiSort: 'rating',
    label: 'Đánh giá cao nhất',
    shortLabel: 'Đánh giá cao',
    description: 'Sắp xếp điểm đánh giá từ cao xuống thấp',
  },
  {
    id: 'price_asc',
    apiSort: 'price_asc',
    label: 'Giá thấp đến cao',
    shortLabel: 'Giá thấp → cao',
    description: 'Ưu tiên điểm miễn phí và chi phí tiết kiệm',
  },
  {
    id: 'price_desc',
    apiSort: 'price_desc',
    label: 'Giá cao đến thấp',
    shortLabel: 'Giá cao → thấp',
    description: 'Ưu tiên lưu trú và trải nghiệm cao cấp',
  },
  {
    id: 'distance',
    apiSort: 'distance',
    label: 'Gần trung tâm nhất',
    shortLabel: 'Gần trung tâm',
    description: 'Ưu tiên khoảng cách di chuyển ngắn nhất',
  },
] as const;

export type SortablePlace = {
  place_id: string;
  name: string;
  category?: string;
  address?: string;
  area?: string;
  rating?: number;
  price_min_vnd?: number;
  price_max_vnd?: number;
  distance_km?: number | null;
  dist_to_center_km?: number | null;
  highlights?: string[];
  interests?: string[];
  tips?: string;
};

export function toApiSortParam(sortBy: SearchSortKey): ApiSortParam {
  const found = SEARCH_SORT_OPTIONS.find(opt => opt.id === sortBy);
  return found ? found.apiSort : 'recommended';
}

export function fromApiSortParam(raw?: string | null): SearchSortKey {
  if (!raw) return 'relevance';
  const normalized = raw.trim().toLowerCase();
  if (normalized === 'recommended' || normalized === 'relevance') return 'relevance';
  if (normalized === 'rating') return 'rating';
  if (normalized === 'price_asc') return 'price_asc';
  if (normalized === 'price_desc') return 'price_desc';
  if (normalized === 'distance') return 'distance';
  return 'relevance';
}

export function getSortOptionMeta(sortBy: SearchSortKey): SearchSortOption {
  return SEARCH_SORT_OPTIONS.find(opt => opt.id === sortBy) ?? SEARCH_SORT_OPTIONS[0];
}

export function stripViAccents(input: string): string {
  return (input || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .trim();
}

function getEffectiveDistance(place: SortablePlace): number {
  if (typeof place.distance_km === 'number' && Number.isFinite(place.distance_km)) {
    return place.distance_km;
  }
  if (typeof place.dist_to_center_km === 'number' && Number.isFinite(place.dist_to_center_km)) {
    return place.dist_to_center_km;
  }
  return Number.POSITIVE_INFINITY;
}

function getEffectiveMinPrice(place: SortablePlace): number {
  const minVal = typeof place.price_min_vnd === 'number' && Number.isFinite(place.price_min_vnd)
    ? Math.max(0, place.price_min_vnd)
    : 0;
  return minVal;
}

function getEffectiveMaxPrice(place: SortablePlace): number {
  const minVal = getEffectiveMinPrice(place);
  const maxVal = typeof place.price_max_vnd === 'number' && Number.isFinite(place.price_max_vnd)
    ? Math.max(0, place.price_max_vnd)
    : 0;
  return Math.max(minVal, maxVal);
}

export function computeRelevanceScore(place: SortablePlace, query: string): number {
  const rating = typeof place.rating === 'number' && Number.isFinite(place.rating) ? place.rating : 0;
  const distance = getEffectiveDistance(place);
  const proximityBonus = Number.isFinite(distance) ? Math.max(0, 4 - distance * 0.2) : 0;
  const categoryBonus = place.category === 'UTILITY' ? 0 : 6;

  const qNorm = stripViAccents(query);
  if (!qNorm) {
    return categoryBonus + rating * 4 + proximityBonus;
  }

  const nameNorm = stripViAccents(place.name || '');
  const addressNorm = stripViAccents(place.address || '');
  const areaNorm = stripViAccents(place.area || '');
  const extraNorm = stripViAccents(
    [...(place.highlights || []), ...(place.interests || []), place.tips || ''].join(' ')
  );

  let textScore = 0;
  if (nameNorm === qNorm) {
    textScore += 120;
  } else if (nameNorm.startsWith(qNorm)) {
    textScore += 85;
  } else if (nameNorm.includes(` ${qNorm}`)) {
    textScore += 65;
  } else if (nameNorm.includes(qNorm)) {
    textScore += 45;
  }

  if (extraNorm.includes(qNorm)) {
    textScore += 22;
  }
  if (addressNorm.includes(qNorm) || areaNorm.includes(qNorm)) {
    textScore += 14;
  }

  const tokens = qNorm.split(/\s+/).filter(t => t.length >= 2);
  if (tokens.length > 1) {
    const combined = `${nameNorm} ${extraNorm} ${addressNorm} ${areaNorm}`;
    let matchedNameTokens = 0;
    let matchedOtherTokens = 0;
    for (const token of tokens) {
      if (nameNorm.includes(token)) {
        matchedNameTokens += 1;
      } else if (combined.includes(token)) {
        matchedOtherTokens += 1;
      }
    }
    textScore += matchedNameTokens * 14 + matchedOtherTokens * 6;
    if (matchedNameTokens === tokens.length) {
      textScore += 20;
    } else if (matchedNameTokens + matchedOtherTokens === tokens.length) {
      textScore += 12;
    }
  }

  return textScore + categoryBonus + rating * 3 + proximityBonus;
}

export function sortPlaces<T extends SortablePlace>(
  places: readonly T[],
  sortBy: SearchSortKey,
  query = ''
): T[] {
  const copy = [...places];

  if (sortBy === 'rating') {
    return copy.sort((a, b) => {
      const rDiff = (b.rating ?? 0) - (a.rating ?? 0);
      if (Math.abs(rDiff) > 1e-6) return rDiff;
      const dDiff = getEffectiveDistance(a) - getEffectiveDistance(b);
      if (Number.isFinite(dDiff) && Math.abs(dDiff) > 1e-6) return dDiff;
      return a.name.localeCompare(b.name, 'vi');
    });
  }

  if (sortBy === 'price_asc') {
    return copy.sort((a, b) => {
      const minDiff = getEffectiveMinPrice(a) - getEffectiveMinPrice(b);
      if (minDiff !== 0) return minDiff;
      const maxDiff = getEffectiveMaxPrice(a) - getEffectiveMaxPrice(b);
      if (maxDiff !== 0) return maxDiff;
      const rDiff = (b.rating ?? 0) - (a.rating ?? 0);
      if (Math.abs(rDiff) > 1e-6) return rDiff;
      return a.name.localeCompare(b.name, 'vi');
    });
  }

  if (sortBy === 'price_desc') {
    return copy.sort((a, b) => {
      const maxDiff = getEffectiveMaxPrice(b) - getEffectiveMaxPrice(a);
      if (maxDiff !== 0) return maxDiff;
      const minDiff = getEffectiveMinPrice(b) - getEffectiveMinPrice(a);
      if (minDiff !== 0) return minDiff;
      const rDiff = (b.rating ?? 0) - (a.rating ?? 0);
      if (Math.abs(rDiff) > 1e-6) return rDiff;
      return a.name.localeCompare(b.name, 'vi');
    });
  }

  if (sortBy === 'distance') {
    return copy.sort((a, b) => {
      const da = getEffectiveDistance(a);
      const db = getEffectiveDistance(b);
      if (da !== db) {
        if (!Number.isFinite(da)) return 1;
        if (!Number.isFinite(db)) return -1;
        return da - db;
      }
      const rDiff = (b.rating ?? 0) - (a.rating ?? 0);
      if (Math.abs(rDiff) > 1e-6) return rDiff;
      return a.name.localeCompare(b.name, 'vi');
    });
  }

  // Default: 'relevance'
  return copy.sort((a, b) => {
    const sDiff = computeRelevanceScore(b, query) - computeRelevanceScore(a, query);
    if (Math.abs(sDiff) > 1e-6) return sDiff;
    const rDiff = (b.rating ?? 0) - (a.rating ?? 0);
    if (Math.abs(rDiff) > 1e-6) return rDiff;
    return a.name.localeCompare(b.name, 'vi');
  });
}
