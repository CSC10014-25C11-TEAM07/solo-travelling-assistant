/**
 * Pure search history data model & deduplication helpers (framework-free so Node tests can run directly).
 */

export type SearchHistoryKind = 'QUERY' | 'DESTINATION' | 'PLACE';

export type SearchHistoryItem = {
  id: string;
  query: string;
  kind: SearchHistoryKind;
  subtitle?: string;
  destinationId?: string;
  placeId?: string;
  imageUrl?: string;
  timestamp: number;
};

export const MAX_SEARCH_HISTORY = 12;

function normalizeKey(item: Pick<SearchHistoryItem, 'query' | 'kind' | 'placeId' | 'destinationId'>): string {
  if (item.kind === 'PLACE' && item.placeId) return `place:${item.placeId}`;
  if (item.kind === 'DESTINATION' && item.destinationId) return `dest:${item.destinationId.toLowerCase()}`;
  return `q:${item.query.trim().toLowerCase()}`;
}

export function sanitizeHistoryList(raw: unknown): SearchHistoryItem[] {
  if (!Array.isArray(raw)) return [];
  const out: SearchHistoryItem[] = [];
  const seen = new Set<string>();
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const rec = entry as Record<string, unknown>;
    const query = typeof rec.query === 'string' ? rec.query.trim() : '';
    if (!query) continue;
    const kind: SearchHistoryKind =
      rec.kind === 'DESTINATION' || rec.kind === 'PLACE' ? rec.kind : 'QUERY';
    const item: SearchHistoryItem = {
      id: typeof rec.id === 'string' && rec.id ? rec.id : `${kind}:${query.toLowerCase()}`,
      query,
      kind,
      subtitle: typeof rec.subtitle === 'string' && rec.subtitle.trim() ? rec.subtitle.trim() : undefined,
      destinationId: typeof rec.destinationId === 'string' && rec.destinationId ? rec.destinationId : undefined,
      placeId: typeof rec.placeId === 'string' && rec.placeId ? rec.placeId : undefined,
      imageUrl: typeof rec.imageUrl === 'string' && rec.imageUrl ? rec.imageUrl : undefined,
      timestamp: typeof rec.timestamp === 'number' && Number.isFinite(rec.timestamp) ? rec.timestamp : 0,
    };
    const key = normalizeKey(item);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item);
    if (out.length >= MAX_SEARCH_HISTORY) break;
  }
  return out;
}

export function upsertSearchHistory(
  current: SearchHistoryItem[],
  entry: Omit<SearchHistoryItem, 'id' | 'timestamp'> & { timestamp?: number }
): SearchHistoryItem[] {
  const trimmed = entry.query.trim();
  if (!trimmed) return current;
  const nextItem: SearchHistoryItem = {
    id:
      entry.kind === 'PLACE' && entry.placeId
        ? `place:${entry.placeId}`
        : entry.kind === 'DESTINATION' && entry.destinationId
          ? `dest:${entry.destinationId.toLowerCase()}`
          : `q:${trimmed.toLowerCase()}`,
    query: trimmed,
    kind: entry.kind,
    subtitle: entry.subtitle?.trim() || undefined,
    destinationId: entry.destinationId,
    placeId: entry.placeId,
    imageUrl: entry.imageUrl || undefined,
    timestamp: entry.timestamp ?? Date.now(),
  };
  const targetKey = normalizeKey(nextItem);
  const filtered = current.filter(item => normalizeKey(item) !== targetKey);
  return [nextItem, ...filtered].slice(0, MAX_SEARCH_HISTORY);
}

export function deleteSearchHistoryEntry(current: SearchHistoryItem[], id: string): SearchHistoryItem[] {
  return current.filter(item => item.id !== id);
}
