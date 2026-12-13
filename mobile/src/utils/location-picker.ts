export type PlaceFilterTabId = 'ALL' | 'SIGHTSEEING' | 'FOOD' | 'CAFE' | 'SAVED';

export type FilterablePlaceLike = {
  place_id: string;
  category?: string | null;
};

/**
 * Determine whether a place matches the active category filter tab.
 * Per approved UX decision: EXPERIENCE (workshops, farms, theme parks) is unified under SIGHTSEEING ("Tham quan").
 */
export function matchesPlaceFilter(
  place: FilterablePlaceLike,
  filter: PlaceFilterTabId,
  savedPlaceIds: ReadonlySet<string>
): boolean {
  if (filter === 'ALL') return true;
  if (filter === 'SAVED') return savedPlaceIds.has(place.place_id);
  const cat = (place.category || 'SIGHTSEEING').toUpperCase();
  if (filter === 'SIGHTSEEING') {
    return cat === 'SIGHTSEEING' || cat === 'EXPERIENCE';
  }
  return cat === filter;
}

/**
 * Filter selected must-visit places strictly to the active category tab
 * so users can inspect, add, or remove items per category cleanly.
 */
export function filterSelectedMustVisit<T extends FilterablePlaceLike>(
  selected: readonly T[],
  filter: PlaceFilterTabId,
  savedPlaceIds: ReadonlySet<string>
): T[] {
  return selected.filter(place => matchesPlaceFilter(place, filter, savedPlaceIds));
}

/**
 * Compute per-tab counts of already selected places so category tabs can display compact badges.
 */
export function countSelectedByFilter(
  selected: readonly FilterablePlaceLike[],
  savedPlaceIds: ReadonlySet<string>
): Record<PlaceFilterTabId, number> {
  const counts: Record<PlaceFilterTabId, number> = {
    ALL: selected.length,
    SIGHTSEEING: 0,
    FOOD: 0,
    CAFE: 0,
    SAVED: 0,
  };
  for (const place of selected) {
    const cat = (place.category || 'SIGHTSEEING').toUpperCase();
    if (cat === 'SIGHTSEEING' || cat === 'EXPERIENCE') counts.SIGHTSEEING += 1;
    else if (cat === 'FOOD') counts.FOOD += 1;
    else if (cat === 'CAFE') counts.CAFE += 1;
    if (savedPlaceIds.has(place.place_id)) counts.SAVED += 1;
  }
  return counts;
}
