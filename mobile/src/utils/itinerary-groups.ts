/**
 * Pure itinerary grouping, milestone classification & AI replan diff parsing helpers.
 * Zero react-native imports so `node --experimental-strip-types --test` runs directly.
 */

export type ItineraryItemLike = {
  item_id: string;
  item_type: 'SIGHTSEEING' | 'FOOD' | 'CAFE' | 'STAY' | 'TRANSPORT' | 'ACTIVITY' | 'NOTE';
  title: string;
  start_time: string;
  end_time: string;
  duration_minutes?: number;
  status: 'PLANNED' | 'VISITED' | 'SKIPPED';
  is_return_to_stay?: boolean;
  is_fixed_milestone?: boolean;
  flexible_time?: boolean;
};

export type FixedMilestoneKind = 'CHECK_IN' | 'CHECK_OUT';

export type TimeOfDayPeriod = 'MORNING' | 'NOON' | 'AFTERNOON' | 'EVENING';

export type TimeOfDayIcon = 'sun' | 'cloudSun' | 'moon';

export type TransitLegLike = {
  distance_km: number;
  duration_minutes: number;
  source?: string;
  mode?: string;
  google_maps_url?: string;
};

export type TransitConnectorMeta = {
  clockSpan: string;
  travelMinutes: number;
  distanceKm: number;
  modeActionLabel: string;
  flexibleGapMinutes: number;
  isEstimated: boolean;
  primaryText: string;
};

export type LinearItineraryEntry<T extends ItineraryItemLike> = {
  item: T;
  originalIndex: number;
  orderNumber: number;
  fixedKind: FixedMilestoneKind | null;
  period: TimeOfDayPeriod;
  periodLabel: string;
  periodIcon: TimeOfDayIcon;
  isPeriodStart: boolean;
  isFirst: boolean;
  isLastScheduled: boolean;
  hasNextNode: boolean;
  prevWasVisited: boolean;
  showTransitFromPrev: boolean;
  prevEndTime: string | null;
  stopDurationMinutes: number;
};

export type LinearDayStats = {
  totalStops: number;
  visitedCount: number;
  skippedCount: number;
  remainingCount: number;
  progressPct: number;
  firstStartTime: string;
  lastEndTime: string;
  lastMovableIndex: number;
  periodCount: number;
};

export type ItineraryGroupKey = 'PAST' | 'TRAVEL_STAY' | 'ACTIVITY' | 'FOOD_REST';

export type ItineraryGroupIcon = 'checkCircle' | 'suitcase' | 'compass' | 'food';

export type ItineraryGroupEntry<T extends ItineraryItemLike> = {
  item: T;
  originalIndex: number;
  orderNumber: number;
};

export type ItineraryGroupSection<T extends ItineraryItemLike> = {
  key: ItineraryGroupKey;
  title: string;
  subtitle: string;
  icon: ItineraryGroupIcon;
  defaultCollapsed: boolean;
  entries: ItineraryGroupEntry<T>[];
};

export type ParsedReplanDiffLine = {
  time: string;
  label: string;
  isEmpty: boolean;
};

export type ReplanChangeKind = 'SWAP' | 'ADD' | 'REMOVE' | 'TIME_SHIFT';

export function isReturnToStayItem(item: Pick<ItineraryItemLike, 'item_type' | 'title' | 'is_return_to_stay'>): boolean {
  if (item.is_return_to_stay) return true;
  if (item.item_type !== 'STAY') return false;
  const low = (item.title || '').trim().toLowerCase();
  return low.startsWith('về nơi lưu trú') || low.startsWith('ve noi luu tru');
}

export function getFixedMilestoneKind(
  item: Pick<ItineraryItemLike, 'item_type' | 'title' | 'is_return_to_stay'>
): FixedMilestoneKind | null {
  if (item.item_type !== 'STAY' || isReturnToStayItem(item)) {
    return null;
  }
  const low = (item.title || '').trim().toLowerCase();
  if (low.includes('trả phòng') || low.includes('tra phong') || low.includes('check-out') || low.includes('checkout')) {
    return 'CHECK_OUT';
  }
  return 'CHECK_IN';
}

export function classifyItineraryGroup(item: ItineraryItemLike): ItineraryGroupKey {
  if (item.status === 'VISITED' || item.status === 'SKIPPED') {
    return 'PAST';
  }
  if (item.item_type === 'STAY' || item.item_type === 'TRANSPORT') {
    return 'TRAVEL_STAY';
  }
  if (item.item_type === 'FOOD' || item.item_type === 'CAFE') {
    return 'FOOD_REST';
  }
  return 'ACTIVITY';
}

const GROUP_META: Record<
  ItineraryGroupKey,
  { title: string; subtitle: string; icon: ItineraryGroupIcon; defaultCollapsed: boolean }
> = {
  PAST: {
    title: 'Đã đi qua',
    subtitle: 'Các điểm đã hoàn thành hoặc bỏ qua',
    icon: 'checkCircle',
    defaultCollapsed: true,
  },
  TRAVEL_STAY: {
    title: 'Di chuyển & Lưu trú',
    subtitle: 'Check-in, check-out & các chặng di chuyển chính',
    icon: 'suitcase',
    defaultCollapsed: false,
  },
  ACTIVITY: {
    title: 'Hoạt động & Tham quan',
    subtitle: 'Điểm tham quan, trải nghiệm & khám phá',
    icon: 'compass',
    defaultCollapsed: false,
  },
  FOOD_REST: {
    title: 'Ẩm thực & Nghỉ ngơi',
    subtitle: 'Quán ăn địa phương, cà phê & điểm dừng chân',
    icon: 'food',
    defaultCollapsed: false,
  },
};

const GROUP_ORDER: ItineraryGroupKey[] = ['PAST', 'TRAVEL_STAY', 'ACTIVITY', 'FOOD_REST'];

export function buildItineraryGroups<T extends ItineraryItemLike>(
  items: T[]
): {
  sections: ItineraryGroupSection<T>[];
  returnToStayItem: T | null;
  lastMovableIndex: number;
} {
  let returnToStayItem: T | null = null;
  const buckets: Record<ItineraryGroupKey, ItineraryGroupEntry<T>[]> = {
    PAST: [],
    TRAVEL_STAY: [],
    ACTIVITY: [],
    FOOD_REST: [],
  };

  let orderCounter = 0;
  let lastMovableIndex = -1;

  items.forEach((item, originalIndex) => {
    if (isReturnToStayItem(item)) {
      returnToStayItem = item;
      return;
    }
    orderCounter += 1;
    lastMovableIndex = originalIndex;
    const key = classifyItineraryGroup(item);
    buckets[key].push({
      item,
      originalIndex,
      orderNumber: orderCounter,
    });
  });

  const sections: ItineraryGroupSection<T>[] = GROUP_ORDER
    .filter(key => buckets[key].length > 0)
    .map(key => ({
      key,
      ...GROUP_META[key],
      entries: buckets[key],
    }));

  return { sections, returnToStayItem, lastMovableIndex };
}

const TIME_PERIOD_META: Record<TimeOfDayPeriod, { label: string; icon: TimeOfDayIcon }> = {
  MORNING: { label: 'Buổi sáng', icon: 'sun' },
  NOON: { label: 'Buổi trưa', icon: 'sun' },
  AFTERNOON: { label: 'Buổi chiều', icon: 'cloudSun' },
  EVENING: { label: 'Buổi tối', icon: 'moon' },
};

function parseClockMinutes(hhmm?: string): number | null {
  if (!hhmm) return null;
  const match = /^(\d{1,2}):(\d{2})/.exec(hhmm.trim());
  if (!match) return null;
  const hours = Number(match[1]);
  const mins = Number(match[2]);
  if (!Number.isFinite(hours) || !Number.isFinite(mins) || hours < 0 || hours > 23 || mins < 0 || mins > 59) {
    return null;
  }
  return hours * 60 + mins;
}

export function getTimeOfDayPeriod(startTime?: string): TimeOfDayPeriod {
  const mins = parseClockMinutes(startTime);
  if (mins === null || mins < 11 * 60 + 30) return 'MORNING';
  if (mins < 14 * 60) return 'NOON';
  if (mins < 18 * 60) return 'AFTERNOON';
  return 'EVENING';
}

export function formatDurationBadge(minutes?: number | null): string {
  if (!minutes || !Number.isFinite(minutes) || minutes <= 0) return '';
  const rounded = Math.round(minutes);
  if (rounded < 60) return `${rounded}p`;
  const h = Math.floor(rounded / 60);
  const m = rounded % 60;
  return m === 0 ? `${h}g` : `${h}g${m}p`;
}

export function computeStopDurationMinutes(
  startTime?: string | null,
  endTime?: string | null,
  fallbackMinutes?: number | null
): number {
  const s = parseClockMinutes(startTime || undefined);
  const e = parseClockMinutes(endTime || undefined);
  if (s !== null && e !== null && e > s) {
    return e - s;
  }
  if (fallbackMinutes && Number.isFinite(fallbackMinutes) && fallbackMinutes > 0) {
    return Math.round(fallbackMinutes);
  }
  return 0;
}

export function computeInterStopGapMinutes(
  prevEndTime?: string | null,
  nextStartTime?: string | null
): number | null {
  const prevEnd = parseClockMinutes(prevEndTime || undefined);
  const nextStart = parseClockMinutes(nextStartTime || undefined);
  if (prevEnd === null || nextStart === null || nextStart < prevEnd) return null;
  return nextStart - prevEnd;
}

export function buildTransitConnectorMeta(params: {
  prevEndTime?: string | null;
  nextStartTime?: string | null;
  transit: TransitLegLike;
}): TransitConnectorMeta {
  const { prevEndTime, nextStartTime, transit } = params;
  const travelMinutes = Math.max(1, Math.round(transit.duration_minutes || 0));
  const distanceKm = Number.isFinite(transit.distance_km) ? transit.distance_km : 0;
  const modeActionLabel = transit.mode === 'WALK' ? 'Đi bộ' : 'Di chuyển';
  const isEstimated = Boolean(transit.source && transit.source !== 'OSRM_LIVE');
  const gapMinutes = computeInterStopGapMinutes(prevEndTime, nextStartTime);
  const flexibleGapMinutes =
    gapMinutes !== null && gapMinutes - travelMinutes >= 5 ? gapMinutes - travelMinutes : 0;
  const clockSpan =
    prevEndTime && nextStartTime ? `${prevEndTime} → ${nextStartTime}` : '';

  const parts: string[] = [
    `${modeActionLabel} ${formatDurationBadge(travelMinutes) || `${travelMinutes}p`}`,
    `${distanceKm} km`,
  ];
  if (flexibleGapMinutes >= 5) {
    parts.push(`Nghỉ/linh hoạt ${formatDurationBadge(flexibleGapMinutes)}`);
  }
  if (isEstimated) {
    parts.push('ước tính');
  }

  return {
    clockSpan,
    travelMinutes,
    distanceKm,
    modeActionLabel,
    flexibleGapMinutes,
    isEstimated,
    primaryText: parts.join(' · '),
  };
}

export function buildLinearItinerary<T extends ItineraryItemLike>(
  items: T[]
): {
  entries: LinearItineraryEntry<T>[];
  returnToStayItem: T | null;
  stats: LinearDayStats;
} {
  let returnToStayItem: T | null = null;
  const scheduled: { item: T; originalIndex: number }[] = [];

  items.forEach((item, originalIndex) => {
    if (isReturnToStayItem(item)) {
      returnToStayItem = item;
      return;
    }
    scheduled.push({ item, originalIndex });
  });

  let prevPeriod: TimeOfDayPeriod | null = null;
  let visitedCount = 0;
  let skippedCount = 0;
  let periodCount = 0;

  const entries: LinearItineraryEntry<T>[] = scheduled.map(({ item, originalIndex }, idx) => {
    if (item.status === 'VISITED') visitedCount += 1;
    else if (item.status === 'SKIPPED') skippedCount += 1;

    const period = getTimeOfDayPeriod(item.start_time);
    const meta = TIME_PERIOD_META[period];
    const isPeriodStart = idx === 0 || period !== prevPeriod;
    if (isPeriodStart) periodCount += 1;
    prevPeriod = period;

    const isLastScheduled = idx === scheduled.length - 1;
    let prevEndTime: string | null = null;
    for (let j = idx - 1; j >= 0; j -= 1) {
      if (scheduled[j].item.status !== 'SKIPPED') {
        prevEndTime = scheduled[j].item.end_time || scheduled[j].item.start_time || null;
        break;
      }
    }
    const stopDurationMinutes = computeStopDurationMinutes(
      item.start_time,
      item.end_time,
      item.duration_minutes
    );
    return {
      item,
      originalIndex,
      orderNumber: idx + 1,
      fixedKind: getFixedMilestoneKind(item),
      period,
      periodLabel: meta.label,
      periodIcon: meta.icon,
      isPeriodStart,
      isFirst: idx === 0,
      isLastScheduled,
      hasNextNode: !isLastScheduled || Boolean(returnToStayItem),
      prevWasVisited: idx > 0 && scheduled[idx - 1].item.status === 'VISITED',
      showTransitFromPrev: idx > 0,
      prevEndTime,
      stopDurationMinutes,
    };
  });

  const totalStops = entries.length;
  const lastEntry = entries[entries.length - 1];
  const stats: LinearDayStats = {
    totalStops,
    visitedCount,
    skippedCount,
    remainingCount: Math.max(0, totalStops - visitedCount - skippedCount),
    progressPct: totalStops > 0 ? Math.round((visitedCount / totalStops) * 100) : 0,
    firstStartTime: entries[0]?.item.start_time ?? '',
    lastEndTime: lastEntry ? (lastEntry.item.end_time || lastEntry.item.start_time || '') : '',
    lastMovableIndex: lastEntry ? lastEntry.originalIndex : -1,
    periodCount,
  };

  return { entries, returnToStayItem, stats };
}

export function parseReplanDiffLine(raw: string): ParsedReplanDiffLine {
  const cleaned = (raw || '').trim();
  if (!cleaned || cleaned === '—' || cleaned === '-') {
    return { time: '', label: '', isEmpty: true };
  }
  const sepIdx = cleaned.indexOf('·');
  if (sepIdx !== -1) {
    const left = cleaned.slice(0, sepIdx).trim();
    const right = cleaned.slice(sepIdx + 1).trim();
    if (/^\d{2}:\d{2}/.test(left)) {
      return { time: left, label: right || left, isEmpty: false };
    }
  }
  return { time: '', label: cleaned, isEmpty: false };
}

export function classifyReplanChange(
  before: ParsedReplanDiffLine,
  after: ParsedReplanDiffLine
): ReplanChangeKind {
  if (before.isEmpty && !after.isEmpty) return 'ADD';
  if (!before.isEmpty && after.isEmpty) return 'REMOVE';
  if (before.label.toLowerCase() === after.label.toLowerCase() && before.time !== after.time) {
    return 'TIME_SHIFT';
  }
  return 'SWAP';
}
