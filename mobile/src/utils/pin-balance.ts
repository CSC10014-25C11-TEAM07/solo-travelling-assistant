/**
 * Pure pre-flight balance analyzer for user-selected must-visit places.
 *
 * Mirrors `planner_engine.analyze_pinned_places_warnings` so users get instant,
 * non-blocking soft warnings inside both the place picker and trip wizard when
 * selecting too many snack spots, main meals, cafes, or nightlife bars.
 */

export type PinWarningCode =
  | 'TOO_MANY_SNACKS'
  | 'TOO_MANY_MAIN_MEALS'
  | 'TOO_MANY_CAFES'
  | 'TOO_MANY_BARS';

export type PinWarningSeverity = 'LOW' | 'MEDIUM' | 'HIGH';

export type PinBalanceWarning = {
  code: PinWarningCode;
  severity: PinWarningSeverity;
  category_group: 'SNACK' | 'MAIN_MEAL' | 'CAFE' | 'NIGHTLIFE_BAR';
  count: number;
  recommended_max: number;
  day_number: number | null;
  title: string;
  detail: string;
};

export type PinAnalyzablePlace = {
  place_id: string;
  name: string;
  category?: string | null;
  meal_roles?: string[] | null;
  vibe_tags?: string[] | null;
  interests?: string[] | null;
  venue_purpose?: string | null;
  alcohol_served?: boolean | null;
};

const SNACK_KEYWORDS = [
  'kem bơ',
  'bánh tráng nướng',
  'sữa đậu nành',
  'chè ',
  'chè hé',
  'trà sữa',
  'kem ',
  'yaourt',
  'sữa chua',
  'bánh ngọt',
  'tiệm bánh',
  'bánh su',
  'bánh tiêu',
  'tàu hũ',
  'sinh tố',
];

const NIGHTLIFE_BAR_RE =
  /\b(cocktail|speakeasy|nightclub|beer\s*club|wine\s*bar|sky\s*bar|rooftop\s*bar|roof\s*bar|pub|lounge|mixology|taproom|club|bar)\b/i;

const NON_BAR_CAFE_RE =
  /\b(coffee\s*bar|espresso\s*bar|tea\s*bar|juice\s*bar|salad\s*bar|snack\s*bar|sushi\s*bar|milk\s*bar|matcha\s*bar)\b/i;

function normalizedTokens(place: PinAnalyzablePlace): Set<string> {
  const out = new Set<string>();
  for (const x of place.interests || []) {
    if (x) out.add(String(x).trim().toLowerCase());
  }
  for (const x of place.vibe_tags || []) {
    if (x) out.add(String(x).trim().toLowerCase());
  }
  return out;
}

export function isNightlifeBarPlace(place: PinAnalyzablePlace): boolean {
  const cat = String(place.category || '').toUpperCase();
  if (cat === 'STAY' || cat === 'UTILITY' || cat === 'EN_ROUTE_REST') return false;
  if (String(place.venue_purpose || '').toLowerCase() === 'nightlife') return true;
  const nameLow = String(place.name || '').toLowerCase();
  if (NON_BAR_CAFE_RE.test(nameLow)) return false;
  if (NIGHTLIFE_BAR_RE.test(nameLow)) return true;
  const toks = normalizedTokens(place);
  return (
    toks.has('cocktails') ||
    toks.has('cocktail') ||
    toks.has('speakeasy') ||
    toks.has('pub') ||
    toks.has('lounge') ||
    toks.has('nightclub')
  );
}

export function isSnackPlace(place: PinAnalyzablePlace): boolean {
  const roles = new Set((place.meal_roles || []).map(r => String(r).toUpperCase()).filter(Boolean));
  if (roles.size > 0) {
    const hasMain = roles.has('BREAKFAST') || roles.has('LUNCH') || roles.has('DINNER');
    return roles.has('SNACK') && !hasMain;
  }
  const cat = String(place.category || '').toUpperCase();
  if (cat !== 'FOOD') return false;
  const nameLow = String(place.name || '').toLowerCase();
  return SNACK_KEYWORDS.some(k => nameLow.includes(k));
}

export function isMainMealPlace(place: PinAnalyzablePlace): boolean {
  return String(place.category || '').toUpperCase() === 'FOOD' && !isSnackPlace(place);
}

export function analyzePinBalance({
  places,
  numDays,
  visitDays = {},
  interests = [],
}: {
  places: readonly PinAnalyzablePlace[];
  numDays: number;
  visitDays?: Readonly<Record<string, number>>;
  interests?: readonly string[];
}): PinBalanceWarning[] {
  if (!places.length) return [];

  const daysCount = Math.max(1, Math.floor(numDays || 1));
  const nights = daysCount > 1 ? daysCount - 1 : 1;
  const normInterests = new Set(interests.map(x => String(x || '').trim().toLowerCase()).filter(Boolean));
  const wantsCafe = normInterests.has('cafe') || normInterests.has('coffee');

  const snacks: PinAnalyzablePlace[] = [];
  const mainMeals: PinAnalyzablePlace[] = [];
  const cafes: PinAnalyzablePlace[] = [];
  const bars: PinAnalyzablePlace[] = [];

  const snacksByDay = new Map<number, PinAnalyzablePlace[]>();
  const mealsByDay = new Map<number, PinAnalyzablePlace[]>();
  const cafesByDay = new Map<number, PinAnalyzablePlace[]>();
  const barsByDay = new Map<number, PinAnalyzablePlace[]>();

  const pushToDay = (map: Map<number, PinAnalyzablePlace[]>, day: number, place: PinAnalyzablePlace) => {
    const cur = map.get(day);
    if (cur) cur.push(place);
    else map.set(day, [place]);
  };

  for (const p of places) {
    const rawDay = visitDays[p.place_id];
    const lockedDay =
      typeof rawDay === 'number' && Number.isInteger(rawDay) && rawDay >= 1 && rawDay <= daysCount
        ? rawDay
        : null;

    if (isNightlifeBarPlace(p)) {
      bars.push(p);
      if (lockedDay !== null) pushToDay(barsByDay, lockedDay, p);
    } else if (isSnackPlace(p)) {
      snacks.push(p);
      if (lockedDay !== null) pushToDay(snacksByDay, lockedDay, p);
    } else if (isMainMealPlace(p)) {
      mainMeals.push(p);
      if (lockedDay !== null) pushToDay(mealsByDay, lockedDay, p);
    } else {
      const cat = String(p.category || '').toUpperCase();
      if (cat === 'CAFE' || cat === 'COFFEE') {
        cafes.push(p);
        if (lockedDay !== null) pushToDay(cafesByDay, lockedDay, p);
      }
    }
  }

  const warnings: PinBalanceWarning[] = [];

  // 1. Snack spots warning (> 1/day overall OR >= 2 locked into the same day)
  const snackOverDays = Array.from(snacksByDay.entries())
    .filter(([, arr]) => arr.length >= 2)
    .sort((a, b) => a[0] - b[0]);

  if (snackOverDays.length > 0) {
    const [d0, arr] = snackOverDays[0];
    warnings.push({
      code: 'TOO_MANY_SNACKS',
      severity: 'MEDIUM',
      category_group: 'SNACK',
      count: arr.length,
      recommended_max: 1,
      day_number: d0,
      title: `Ngày ${d0}: Đang chọn ${arr.length} điểm ăn vặt`,
      detail: `Bạn đang ghim ${arr.length} điểm ăn vặt vào cùng Ngày ${d0} (gợi ý tối đa 1 điểm/ngày). Đi nhiều quán ăn vặt trong cùng ngày dễ no ngang — bạn có thể bỏ bớt hoặc để 'Tự xếp ngày' để AI dàn đều sang xế chiều & tối.`,
    });
  } else if (snacks.length > daysCount) {
    warnings.push({
      code: 'TOO_MANY_SNACKS',
      severity: 'MEDIUM',
      category_group: 'SNACK',
      count: snacks.length,
      recommended_max: daysCount,
      day_number: null,
      title: `Chọn khá nhiều điểm ăn vặt (${snacks.length} điểm / ${daysCount} ngày)`,
      detail: `Gợi ý tối đa 1 điểm ăn vặt/ngày (tối đa ${daysCount} điểm). Nếu giữ nguyên để đi food tour, AI sẽ tự tách đều sang khung xế chiều (15:00+) và tối muộn (20:00+) để không bị no ngay sau bữa chính.`,
    });
  }

  // 2. Main-meal restaurants warning (> 2/day overall OR > 2 / same-slot locked in 1 day)
  let mealDayIssue: { day: number; count: number; desc: string } | null = null;
  for (const [d, arr] of Array.from(mealsByDay.entries()).sort((a, b) => a[0] - b[0])) {
    if (arr.length > 2) {
      mealDayIssue = { day: d, count: arr.length, desc: 'quán ăn chính' };
      break;
    }
    if (arr.length === 2) {
      const r0 = Array.from(new Set((arr[0].meal_roles || []).map(x => String(x).toUpperCase()).filter(Boolean)));
      const r1 = Array.from(new Set((arr[1].meal_roles || []).map(x => String(x).toUpperCase()).filter(Boolean)));
      if (r0.length === 1 && r1.length === 1 && r0[0] === r1[0]) {
        const slotVi =
          r0[0] === 'BREAKFAST' ? 'bữa sáng' : r0[0] === 'LUNCH' ? 'bữa trưa' : r0[0] === 'DINNER' ? 'bữa tối' : 'cùng buổi';
        mealDayIssue = { day: d, count: 2, desc: `quán chuyên ${slotVi}` };
        break;
      }
    }
  }
  if (mealDayIssue) {
    warnings.push({
      code: 'TOO_MANY_MAIN_MEALS',
      severity: 'MEDIUM',
      category_group: 'MAIN_MEAL',
      count: mealDayIssue.count,
      recommended_max: 2,
      day_number: mealDayIssue.day,
      title: `Ngày ${mealDayIssue.day}: Chọn ${mealDayIssue.count} ${mealDayIssue.desc} trong cùng 1 ngày`,
      detail: `Ghim ${mealDayIssue.count} ${mealDayIssue.desc} vào cùng Ngày ${mealDayIssue.day} dễ bị trùng bữa hoặc ăn sát giờ nhau. Bạn nên tách bớt sang ngày khác hoặc để 'Tự xếp ngày'.`,
    });
  } else if (mainMeals.length > daysCount * 2) {
    warnings.push({
      code: 'TOO_MANY_MAIN_MEALS',
      severity: 'MEDIUM',
      category_group: 'MAIN_MEAL',
      count: mainMeals.length,
      recommended_max: daysCount * 2,
      day_number: null,
      title: `Chọn nhiều quán ăn chính (${mainMeals.length} quán / ${daysCount} ngày)`,
      detail: `Chuyến ${daysCount} ngày thường hợp lý nhất khoảng ${daysCount * 2} quán ăn chính (trưa & tối). Bạn vẫn có thể giữ nguyên nếu đi theo kiểu food tour, AI sẽ cố gắng giãn cách giờ hợp lý nhất.`,
    });
  }

  // 3. Cafes warning (> 1/day when user didn't choose cafe interest, or >= 2 locked on the same day)
  const cafeOverDays = Array.from(cafesByDay.entries())
    .filter(([, arr]) => arr.length >= 2)
    .sort((a, b) => a[0] - b[0]);

  if (cafeOverDays.length > 0) {
    const [d0, arr] = cafeOverDays[0];
    warnings.push({
      code: 'TOO_MANY_CAFES',
      severity: 'LOW',
      category_group: 'CAFE',
      count: arr.length,
      recommended_max: 1,
      day_number: d0,
      title: `Ngày ${d0}: Đang chọn ${arr.length} quán cà phê`,
      detail: `Bạn đang ghim ${arr.length} quán cà phê vào cùng Ngày ${d0}, có thể làm giảm thời gian tham quan. Bạn có thể tách sang ngày khác hoặc giữ nguyên nếu muốn chill cà phê.`,
    });
  } else if (!wantsCafe && cafes.length > daysCount) {
    warnings.push({
      code: 'TOO_MANY_CAFES',
      severity: 'LOW',
      category_group: 'CAFE',
      count: cafes.length,
      recommended_max: daysCount,
      day_number: null,
      title: `Chọn khá nhiều quán cà phê (${cafes.length} quán / ${daysCount} ngày)`,
      detail: `Gợi ý tối đa 1 quán cà phê/ngày (tối đa ${daysCount} quán) để cân bằng với điểm tham quan. Nếu bạn thích săn quán cà phê đẹp thì cứ giữ nguyên để AI dàn đều sang các ngày.`,
    });
  }

  // 4. Nightlife bars warning (> nights OR >= 2 locked on the same night)
  const barOverDays = Array.from(barsByDay.entries())
    .filter(([, arr]) => arr.length >= 2)
    .sort((a, b) => a[0] - b[0]);

  if (barOverDays.length > 0) {
    const [d0, arr] = barOverDays[0];
    warnings.push({
      code: 'TOO_MANY_BARS',
      severity: 'HIGH',
      category_group: 'NIGHTLIFE_BAR',
      count: arr.length,
      recommended_max: 1,
      day_number: d0,
      title: `Đêm Ngày ${d0}: Chọn ${arr.length} quán bar (giới hạn 1 bar/đêm)`,
      detail:
        'Hệ thống giới hạn tối đa 1 cocktail bar/pub mỗi đêm để đảm bảo an toàn và sức khỏe. Hãy tách mỗi quán sang một đêm khác nhau hoặc bỏ bớt.',
    });
  } else if (bars.length > nights) {
    warnings.push({
      code: 'TOO_MANY_BARS',
      severity: 'HIGH',
      category_group: 'NIGHTLIFE_BAR',
      count: bars.length,
      recommended_max: nights,
      day_number: null,
      title: `Chọn ${bars.length} quán bar cho chuyến ${nights} đêm`,
      detail: `Mỗi đêm chỉ xếp tối đa 1 quán bar (chuyến này có ${nights} đêm). Các quán bar vượt quá số đêm có thể không được xếp đủ nếu bạn không bỏ bớt hoặc tăng số ngày.`,
    });
  }

  return warnings;
}

/** Merge instant client warnings with backend catalog-backed warnings without duplicating warning codes. */
export function mergePinWarnings(
  clientWarnings: readonly PinBalanceWarning[],
  serverWarnings?: readonly PinBalanceWarning[] | null
): PinBalanceWarning[] {
  if (!serverWarnings || serverWarnings.length === 0) {
    return [...clientWarnings];
  }
  const byCode = new Map<string, PinBalanceWarning>();
  for (const w of clientWarnings) byCode.set(w.code, w);
  for (const w of serverWarnings) byCode.set(w.code, w);
  return Array.from(byCode.values());
}
