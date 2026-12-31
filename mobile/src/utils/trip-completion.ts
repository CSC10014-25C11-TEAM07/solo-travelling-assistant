/**
 * Pure domain helpers for Post-Trip Completion, Check-in Badges,
 * Custom Mood Tags, Completion Readiness Banner, and Achievement Tier Formatting.
 * Kept React-Native-free so Node tests can import and verify directly.
 */

export type CheckinMethod = 'GPS_VERIFIED' | 'PHOTO_ASSISTED' | 'SELF_LOGGED';
export type VerificationTier = 'VERIFIED' | 'PARTIALLY_VERIFIED' | 'SELF_LOGGED';
export type AchievementTier = 'LOCKED' | 'BRONZE' | 'SILVER' | 'GOLD';
export type CheckinMood = string;

export const CHECKIN_MOOD_OPTIONS: { id: string; label: string }[] = [
  { id: 'AMAZING', label: 'Tuyệt vời' },
  { id: 'PEACEFUL', label: 'Bình yên' },
  { id: 'LIVELY', label: 'Sôi động' },
  { id: 'RAINY', label: 'Trời mưa' },
  { id: 'TIRED', label: 'Thư thả' },
];

export type CheckinMoodChipOption = {
  id: string;
  label: string;
  isCustom: boolean;
};

export function mergeCheckinMoodTags(
  customTags: string[] | null | undefined,
  activeMood?: string | null
): CheckinMoodChipOption[] {
  const seen = new Set<string>();
  const customItems: CheckinMoodChipOption[] = [];

  for (const d of CHECKIN_MOOD_OPTIONS) {
    seen.add(d.id.toLowerCase());
    seen.add(d.label.toLowerCase());
  }

  for (const raw of customTags ?? []) {
    const clean = normalizeCustomMoodTag(raw);
    if (!clean) continue;
    const low = clean.toLowerCase();
    if (seen.has(low)) continue;
    seen.add(low);
    customItems.push({ id: clean, label: clean, isCustom: true });
  }

  const activeClean = normalizeCustomMoodTag(activeMood ?? '');
  if (activeClean && !seen.has(activeClean.toLowerCase())) {
    customItems.unshift({ id: activeClean, label: activeClean, isCustom: true });
  }

  return [
    ...customItems,
    ...CHECKIN_MOOD_OPTIONS.map(d => ({ id: d.id, label: d.label, isCustom: false })),
  ];
}

export const TRIP_COMPLETION_MOODS = [
  'Trọn vẹn',
  'Bình yên',
  'Đầy cảm hứng',
  'Thư giãn',
  'Khám phá',
] as const;

const MEANINGFUL_TYPES = new Set(['SIGHTSEEING', 'FOOD', 'CAFE', 'ACTIVITY']);

export function normalizeCustomMoodTag(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim().slice(0, 28);
}

export function mergeUserMoodTags(
  customTags: string[] | null | undefined,
  activeMood?: string | null
): { defaults: string[]; custom: string[]; all: string[] } {
  const defaults = [...TRIP_COMPLETION_MOODS];
  const defaultLow = new Set(defaults.map(d => d.toLowerCase()));
  const seen = new Set<string>(defaultLow);
  const custom: string[] = [];

  for (const raw of customTags ?? []) {
    const clean = normalizeCustomMoodTag(raw);
    if (!clean) continue;
    const low = clean.toLowerCase();
    if (seen.has(low)) continue;
    seen.add(low);
    custom.push(clean);
  }

  const activeClean = normalizeCustomMoodTag(activeMood ?? '');
  if (activeClean && !seen.has(activeClean.toLowerCase())) {
    custom.unshift(activeClean);
  }

  // Keep user's own tags right at the front of the compact rail so they are always 1-tap reachable
  return {
    defaults,
    custom,
    all: [...custom, ...defaults],
  };
}

export function haversineMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6_371_000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function formatDistanceMeters(meters: number | null | undefined): string {
  if (meters === null || meters === undefined || !Number.isFinite(meters)) return '';
  if (meters < 1000) return `${Math.round(meters)} m`;
  return `${(meters / 1000).toFixed(1)} km`;
}

export function estimateClientGeofenceRadiusMeters(item: {
  title?: string;
  environment?: string;
  accuracy_m?: number | null;
}): number {
  const env = String(item.environment || '').toUpperCase();
  const titleLow = String(item.title || '').toLowerCase();
  const wide =
    env === 'OUTDOOR' ||
    /(hồ |thác |đồi |núi |vườn |biển |bãi |đảo |rừng |công viên|thung lũng|chợ đêm|lake|park|beach|mountain)/i.test(
      titleLow
    );
  const base = wide ? 500 : 250;
  const accBuf = Math.min(Math.max(0, item.accuracy_m ?? 0), 250);
  return Math.min(800, base + accBuf);
}

export function getCheckinMethodMeta(method: CheckinMethod | string | null | undefined): {
  label: string;
  shortLabel: string;
  tone: 'verified' | 'partial' | 'self';
} {
  if (method === 'GPS_VERIFIED') {
    return { label: 'Đã check-in tại điểm', shortLabel: 'Đã ghé', tone: 'verified' };
  }
  if (method === 'PHOTO_ASSISTED') {
    return { label: 'Đã lưu kèm ảnh', shortLabel: 'Đã ghé', tone: 'partial' };
  }
  return { label: 'Đã lưu nhật ký', shortLabel: 'Đã ghé', tone: 'self' };
}

export function getVerificationTierMeta(tier: VerificationTier | string | null | undefined): {
  title: string;
  shortBadge: string;
  subtitle: string;
  accent: string;
  softBg: string;
  border: string;
} {
  if (tier === 'VERIFIED') {
    return {
      title: 'Hành trình đã xác thực',
      shortBadge: 'Đã xác thực',
      subtitle: 'Chuyến đi sẵn sàng nhận con dấu và mở khóa thành tựu mới.',
      accent: '#0E7A56',
      softBg: '#E8F7F0',
      border: '#9CD8BE',
    };
  }
  if (tier === 'PARTIALLY_VERIFIED') {
    return {
      title: 'Hành trình hoàn thành',
      shortBadge: 'Hoàn thành',
      subtitle: 'Lưu trọn vẹn vào Nhật ký kèm con dấu cho hành trình này.',
      accent: '#08519C',
      softBg: '#EFF3FF',
      border: '#9ECAE1',
    };
  }
  return {
    title: 'Nhật ký cá nhân',
    shortBadge: 'Nhật ký',
    subtitle: 'Lưu trọn vẹn kỷ niệm chuyến đi. Check-in ngay tại điểm đến khi du lịch để mở khóa thành tựu.',
    accent: '#335375',
    softBg: '#F4F7FB',
    border: '#C6DBEF',
  };
}

export function getAchievementTierMeta(tier: AchievementTier | string): {
  label: string;
  accent: string;
  bg: string;
  border: string;
} {
  switch (tier) {
    case 'GOLD':
      return { label: 'Vàng', accent: '#A16207', bg: '#FEF9C3', border: '#EAB308' };
    case 'SILVER':
      return { label: 'Bạc', accent: '#334155', bg: '#F1F5F9', border: '#94A3B8' };
    case 'BRONZE':
      return { label: 'Đồng', accent: '#9A3412', bg: '#FFEDD5', border: '#EA580C' };
    default:
      return { label: 'Chưa mở', accent: '#64748B', bg: '#F8FAFC', border: '#E2E8F0' };
  }
}

export function getCheckinMoodLabel(mood: string | null | undefined): string {
  const clean = normalizeCustomMoodTag(mood ?? '');
  if (!clean) return '';
  const found = CHECKIN_MOOD_OPTIONS.find(
    m => m.id.toLowerCase() === clean.toLowerCase() || m.label.toLowerCase() === clean.toLowerCase()
  );
  return found ? found.label : clean;
}

export type MinimalTripForReadiness = {
  status: string;
  start_date: string;
  end_date: string;
  days: {
    items: {
      item_type: string;
      status: string;
      title?: string;
      checkin?: { method?: string } | null;
    }[];
  }[];
};

export function computeTripCompletionReadiness(
  trip: MinimalTripForReadiness | null | undefined,
  todayIso?: string
): {
  visitedCount: number;
  totalMeaningful: number;
  gpsCount: number;
  visitedPct: number;
  gpsPct: number;
  shouldPromptCompletion: boolean;
  isCompleted: boolean;
} {
  if (!trip) {
    return {
      visitedCount: 0,
      totalMeaningful: 0,
      gpsCount: 0,
      visitedPct: 0,
      gpsPct: 0,
      shouldPromptCompletion: false,
      isCompleted: false,
    };
  }

  const allItems = trip.days.flatMap(d => d.items || []);
  const meaningful = allItems.filter(it => {
    if (it.status === 'SKIPPED') return false;
    if (!MEANINGFUL_TYPES.has(it.item_type)) return false;
    const t = String(it.title || '').toLowerCase();
    return !/(về nơi lưu trú|nhận phòng|trả phòng|check-in khách sạn|check-out)/i.test(t);
  });
  const pool = meaningful.length > 0 ? meaningful : allItems.filter(it => it.status !== 'SKIPPED');
  const visited = pool.filter(it => it.status === 'VISITED');
  const gpsCount = visited.filter(it => it.checkin?.method === 'GPS_VERIFIED').length;

  const totalMeaningful = pool.length;
  const visitedCount = visited.length;
  const visitedPct = totalMeaningful > 0 ? Math.round((visitedCount / totalMeaningful) * 100) : 0;
  const gpsPct = visitedCount > 0 ? Math.round((gpsCount / visitedCount) * 100) : 0;

  const today = todayIso || new Date().toISOString().slice(0, 10);
  const reachedEndDate = Boolean(trip.end_date && today >= trip.end_date);
  const isCompleted = trip.status === 'COMPLETED';
  const shouldPromptCompletion =
    !isCompleted && totalMeaningful > 0 && (visitedPct >= 70 || reachedEndDate);

  return {
    visitedCount,
    totalMeaningful,
    gpsCount,
    visitedPct,
    gpsPct,
    shouldPromptCompletion,
    isCompleted,
  };
}
