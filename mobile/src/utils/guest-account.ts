/**
 * Pure helpers for isolated Guest accounts and per-session cache keying.
 * Framework-free TypeScript so Node unit tests run directly.
 */

const GUEST_USERNAME_RE = /^guest_[0-9a-f]{12}$/i;

export function isGuestOrDemoUsername(username?: string | null): boolean {
  const cleaned = (username || '').trim().toLowerCase();
  if (!cleaned) return false;
  return cleaned === 'demo_rider' || GUEST_USERNAME_RE.test(cleaned);
}

export function formatAccountDisplayName(
  displayName?: string | null,
  username?: string | null,
): string {
  const cleanDisplay = (displayName || '').trim();
  if (cleanDisplay) return cleanDisplay;
  if (isGuestOrDemoUsername(username)) return 'Khách trải nghiệm';
  const cleanUser = (username || '').trim();
  return cleanUser || 'Du khách Solo Travelling';
}

/**
 * Derive a short non-sensitive cache namespace from the active bearer token
 * so cached travel state on web F5 never leaks across two different accounts.
 */
export function tokenCacheFingerprint(accessToken?: string | null): string | null {
  const raw = (accessToken || '').trim();
  if (!raw) return null;
  let hash = 2166136261;
  for (let i = 0; i < raw.length; i += 1) {
    hash ^= raw.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `u_${(hash >>> 0).toString(36)}`;
}
