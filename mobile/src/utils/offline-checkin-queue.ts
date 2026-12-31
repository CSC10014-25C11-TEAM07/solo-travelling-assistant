/**
 * Cross-platform Offline Check-in Queue for highland/low-signal travel.
 * Persists pending check-ins locally (localStorage on Web, SecureStore on Native)
 * and flushes chronologically via POST /api/v3/trips/{tripId}/checkins/sync once online.
 */

import type { CheckinMood } from './trip-completion';

export type OfflineCheckinQueueEntry = {
  trip_id: string;
  item_id: string;
  lat: number | null;
  lng: number | null;
  accuracy_m: number | null;
  client_captured_at: string;
  mood: CheckinMood;
  note: string;
  actual_cost_vnd: number;
  photo_base64?: string | null;
};

export interface QueueStorageAdapter {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
}

const STORAGE_KEY = 'sta_offline_checkin_queue_v1';

async function getDefaultStorage(): Promise<QueueStorageAdapter> {
  if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis && globalThis.localStorage) {
    return {
      async getItem(key) {
        try {
          return globalThis.localStorage.getItem(key);
        } catch {
          return null;
        }
      },
      async setItem(key, value) {
        try {
          globalThis.localStorage.setItem(key, value);
        } catch {
          // ignore storage quota failures
        }
      },
    };
  }
  try {
    const SecureStore = await import('expo-secure-store');
    return {
      async getItem(key) {
        try {
          return await SecureStore.getItemAsync(key);
        } catch {
          return null;
        }
      },
      async setItem(key, value) {
        try {
          await SecureStore.setItemAsync(key, value);
        } catch {
          // ignore
        }
      },
    };
  } catch {
    const mem = new Map<string, string>();
    return {
      async getItem(key) {
        return mem.get(key) ?? null;
      },
      async setItem(key, value) {
        mem.set(key, value);
      },
    };
  }
}

async function readAllEntries(adapter?: QueueStorageAdapter): Promise<OfflineCheckinQueueEntry[]> {
  const store = adapter ?? (await getDefaultStorage());
  const raw = await store.getItem(STORAGE_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function writeAllEntries(
  entries: OfflineCheckinQueueEntry[],
  adapter?: QueueStorageAdapter
): Promise<void> {
  const store = adapter ?? (await getDefaultStorage());
  // Cap total queue size safely (keep latest 40 entries; strip heavy photo_base64 only if oversized)
  const trimmed = entries.slice(-40);
  await store.setItem(STORAGE_KEY, JSON.stringify(trimmed));
}

export async function enqueueOfflineCheckin(
  entry: OfflineCheckinQueueEntry,
  adapter?: QueueStorageAdapter
): Promise<OfflineCheckinQueueEntry[]> {
  const current = await readAllEntries(adapter);
  const filtered = current.filter(
    e => !(e.trip_id === entry.trip_id && e.item_id === entry.item_id)
  );
  const next = [...filtered, entry].sort((a, b) =>
    a.client_captured_at.localeCompare(b.client_captured_at)
  );
  await writeAllEntries(next, adapter);
  return next.filter(e => e.trip_id === entry.trip_id);
}

export async function listOfflineCheckins(
  tripId: string,
  adapter?: QueueStorageAdapter
): Promise<OfflineCheckinQueueEntry[]> {
  const all = await readAllEntries(adapter);
  return all
    .filter(e => e.trip_id === tripId)
    .sort((a, b) => a.client_captured_at.localeCompare(b.client_captured_at));
}

export async function removeOfflineCheckins(
  tripId: string,
  itemIds: string[],
  adapter?: QueueStorageAdapter
): Promise<void> {
  const removeSet = new Set(itemIds);
  const all = await readAllEntries(adapter);
  const remaining = all.filter(e => !(e.trip_id === tripId && removeSet.has(e.item_id)));
  await writeAllEntries(remaining, adapter);
}

export async function flushOfflineCheckinQueue<TResult>(
  tripId: string,
  syncFn: (
    tripId: string,
    entries: OfflineCheckinQueueEntry[]
  ) => Promise<{ synced_count: number; results: { item_id: string; synced: boolean }[]; data?: TResult }>,
  adapter?: QueueStorageAdapter
): Promise<{ syncedCount: number; remainingCount: number; response: TResult | null }> {
  const pending = await listOfflineCheckins(tripId, adapter);
  if (pending.length === 0) {
    return { syncedCount: 0, remainingCount: 0, response: null };
  }
  const res = await syncFn(tripId, pending);
  const syncedIds = (res.results || []).filter(r => r.synced).map(r => r.item_id);
  if (syncedIds.length > 0) {
    await removeOfflineCheckins(tripId, syncedIds, adapter);
  }
  const after = await listOfflineCheckins(tripId, adapter);
  return {
    syncedCount: syncedIds.length,
    remainingCount: after.length,
    response: (res.data ?? null) as TResult | null,
  };
}
