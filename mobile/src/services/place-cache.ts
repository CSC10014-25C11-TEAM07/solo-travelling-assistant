/**
 * Client-side PlaceV3 snapshot cache (in-memory + Web sessionStorage).
 * Ensures live-discovered OSM/Nominatim/AI places open smoothly on `/place/[id]`
 * even during transient network hiccups or cold server caches.
 */

import type { PlaceV3 } from './travel-api';

const STORAGE_KEY = 'sta_place_snapshot_cache_v1';
const MAX_ENTRIES = 160;

const memoryCache = new Map<string, PlaceV3>();
let hydratedFromStorage = false;

function hasSessionStorage(): boolean {
  try {
    return typeof sessionStorage !== 'undefined' && sessionStorage !== null;
  } catch {
    return false;
  }
}

function hydrateOnce(): void {
  if (hydratedFromStorage) return;
  hydratedFromStorage = true;
  if (!hasSessionStorage()) return;
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return;
    for (const entry of parsed) {
      if (entry && typeof entry.place_id === 'string' && typeof entry.name === 'string') {
        memoryCache.set(entry.place_id, entry as PlaceV3);
      }
    }
  } catch {
    // ignore malformed cache
  }
}

function persistToStorage(): void {
  if (!hasSessionStorage()) return;
  try {
    const entries = Array.from(memoryCache.values()).slice(-MAX_ENTRIES);
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(entries));
  } catch {
    // ignore storage quota errors
  }
}

export function rememberPlaceSnapshots(places?: readonly PlaceV3[] | null): void {
  if (!places || places.length === 0) return;
  hydrateOnce();
  let changed = false;
  for (const place of places) {
    if (!place || typeof place.place_id !== 'string' || !place.place_id.trim() || !place.name) {
      continue;
    }
    if (memoryCache.has(place.place_id)) {
      memoryCache.delete(place.place_id);
    }
    memoryCache.set(place.place_id, place);
    changed = true;
  }
  while (memoryCache.size > MAX_ENTRIES) {
    const oldestKey = memoryCache.keys().next().value;
    if (oldestKey === undefined) break;
    memoryCache.delete(oldestKey);
  }
  if (changed) {
    persistToStorage();
  }
}

export function getCachedPlaceSnapshot(placeId: string): PlaceV3 | null {
  const key = (placeId || '').trim();
  if (!key) return null;
  hydrateOnce();
  return memoryCache.get(key) ?? null;
}

export function clearPlaceSnapshotCache(): void {
  memoryCache.clear();
  hydratedFromStorage = true;
  if (hasSessionStorage()) {
    try {
      sessionStorage.removeItem(STORAGE_KEY);
    } catch {
      // ignore
    }
  }
}
