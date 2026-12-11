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
  status: 'PLANNED' | 'VISITED' | 'SKIPPED';
  is_return_to_stay?: boolean;
  is_fixed_milestone?: boolean;
  flexible_time?: boolean;
};

export type FixedMilestoneKind = 'CHECK_IN' | 'CHECK_OUT';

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
