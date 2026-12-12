import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

import {
  deleteSearchHistoryEntry,
  sanitizeHistoryList,
  serializeHistoryWithinLimit,
  upsertSearchHistory,
  type SearchHistoryItem,
} from './search-history-core';

export {
  MAX_SEARCH_HISTORY,
  MAX_SECURE_STORE_BYTES,
  deleteSearchHistoryEntry,
  filterHistoryByDestination,
  sanitizeHistoryList,
  serializeHistoryWithinLimit,
  upsertSearchHistory,
  type SearchHistoryItem,
  type SearchHistoryKind,
} from './search-history-core';

const STORAGE_KEY = 'sta_search_history_v1';
let memoryFallback: SearchHistoryItem[] = [];

async function readRaw(): Promise<string | null> {
  try {
    if (Platform.OS === 'web') {
      return typeof localStorage === 'undefined' ? null : localStorage.getItem(STORAGE_KEY);
    }
    return await SecureStore.getItemAsync(STORAGE_KEY);
  } catch {
    return null;
  }
}

async function writeRaw(serialized: string): Promise<void> {
  try {
    if (Platform.OS === 'web') {
      if (typeof localStorage !== 'undefined') localStorage.setItem(STORAGE_KEY, serialized);
    } else {
      await SecureStore.setItemAsync(STORAGE_KEY, serialized);
    }
  } catch {
    // keep in-memory fallback on restricted storage environments
  }
}

export async function loadSearchHistory(): Promise<SearchHistoryItem[]> {
  const raw = await readRaw();
  if (!raw) return memoryFallback;
  try {
    const parsed = sanitizeHistoryList(JSON.parse(raw));
    memoryFallback = parsed;
    return parsed;
  } catch {
    return memoryFallback;
  }
}

export async function recordSearchHistory(
  entry: Omit<SearchHistoryItem, 'id' | 'timestamp'>
): Promise<SearchHistoryItem[]> {
  const current = await loadSearchHistory();
  const next = upsertSearchHistory(current, entry);
  memoryFallback = next;
  await writeRaw(serializeHistoryWithinLimit(next));
  return next;
}

export async function removeSearchHistoryItem(id: string): Promise<SearchHistoryItem[]> {
  const current = await loadSearchHistory();
  const next = deleteSearchHistoryEntry(current, id);
  memoryFallback = next;
  await writeRaw(serializeHistoryWithinLimit(next));
  return next;
}

export async function clearSearchHistory(): Promise<SearchHistoryItem[]> {
  memoryFallback = [];
  await writeRaw('[]');
  return [];
}
