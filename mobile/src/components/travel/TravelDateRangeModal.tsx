import { type ComponentRef, useMemo, useRef, useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppIcon } from '@/components/ui/AppIcon';
import { useAppTheme } from '@/theme/ThemeProvider';
import { fonts, surfaceMetrics } from '@/theme/highland';

const WEEKDAYS_MON_FIRST = ['Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7', 'Cn'] as const;
const VI_WEEKDAYS = ['CN', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7'] as const;
const VN_FIXED_HOLIDAYS = new Set(['01-01', '04-30', '05-01', '09-02']);

export const MAX_TRIP_DAYS = 14;

export function toIsoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function parseIsoDate(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y || 2026, (m || 1) - 1, d || 1);
}

export function addDaysIso(iso: string, offset: number): string {
  const dt = parseIsoDate(iso);
  dt.setDate(dt.getDate() + offset);
  return toIsoDate(dt);
}

export function diffDaysIso(startIso: string, endIso: string): number {
  const a = parseIsoDate(startIso);
  const b = parseIsoDate(endIso);
  const utcA = Date.UTC(a.getFullYear(), a.getMonth(), a.getDate());
  const utcB = Date.UTC(b.getFullYear(), b.getMonth(), b.getDate());
  return Math.round((utcB - utcA) / 86_400_000);
}

export function formatViFullDate(iso: string): string {
  const dt = parseIsoDate(iso);
  const wd = VI_WEEKDAYS[dt.getDay()] ?? '';
  return `${wd}, ${dt.getDate()} thg ${dt.getMonth() + 1} ${dt.getFullYear()}`;
}

export function formatViCompactDate(iso: string): string {
  const dt = parseIsoDate(iso);
  const wd = VI_WEEKDAYS[dt.getDay()] ?? '';
  return `${wd}, ${dt.getDate()} thg ${dt.getMonth() + 1}`;
}

export function formatDurationLabel(daysCount: number): string {
  const d = Math.max(1, daysCount);
  const nights = Math.max(0, d - 1);
  return nights === 0 ? '1 ngày (trong ngày)' : `${d}N${nights}Đ`;
}

type MonthDescriptor = {
  key: string;
  year: number;
  month: number; // 0-indexed
  label: string;
  weeks: (string | null)[][];
};

function buildMonths(startYear: number, startMonth: number, count: number): MonthDescriptor[] {
  const out: MonthDescriptor[] = [];
  for (let i = 0; i < count; i++) {
    const dt = new Date(startYear, startMonth + i, 1);
    const y = dt.getFullYear();
    const m = dt.getMonth();
    const daysInMonth = new Date(y, m + 1, 0).getDate();
    // Monday-first leading blanks (0=Mon .. 6=Sun)
    const firstDow = (dt.getDay() + 6) % 7;

    const cells: (string | null)[] = [];
    for (let b = 0; b < firstDow; b++) cells.push(null);
    for (let day = 1; day <= daysInMonth; day++) {
      cells.push(`${y}-${String(m + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`);
    }
    while (cells.length % 7 !== 0) cells.push(null);

    const weeks: (string | null)[][] = [];
    for (let w = 0; w < cells.length; w += 7) {
      weeks.push(cells.slice(w, w + 7));
    }

    out.push({
      key: `${y}-${m + 1}`,
      year: y,
      month: m,
      label: `thg ${m + 1} ${y}`,
      weeks,
    });
  }
  return out;
}

export function TravelDateRangeModal({
  visible,
  initialStartDate,
  initialEndDate,
  onConfirm,
  onClose,
}: {
  visible: boolean;
  initialStartDate: string;
  initialEndDate: string;
  onConfirm: (startIso: string, endIso: string) => void;
  onClose: () => void;
}) {
  const { theme } = useAppTheme();
  const insets = useSafeAreaInsets();

  const todayIso = useMemo(() => toIsoDate(new Date()), []);
  const months = useMemo(() => {
    const now = new Date();
    return buildMonths(now.getFullYear(), now.getMonth(), 12);
  }, []);

  const [draftStart, setDraftStart] = useState(initialStartDate);
  const [draftEnd, setDraftEnd] = useState<string | null>(initialEndDate);
  const [activeMonthIdx, setActiveMonthIdx] = useState(0);
  const [hint, setHint] = useState('');

  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const monthOffsets = useRef<Record<number, number>>({});

  const [prevVisible, setPrevVisible] = useState(false);
  if (visible !== prevVisible) {
    setPrevVisible(visible);
    if (visible) {
      const safeStart = initialStartDate >= todayIso ? initialStartDate : todayIso;
      const safeEnd = initialEndDate >= safeStart ? initialEndDate : safeStart;
      setDraftStart(safeStart);
      setDraftEnd(safeEnd);
      setHint('');
      const idx = months.findIndex(m => safeStart.startsWith(`${m.year}-${String(m.month + 1).padStart(2, '0')}`));
      setActiveMonthIdx(idx >= 0 ? idx : 0);
    }
  }

  const headerBlue = theme.primary;
  const rangeBlue = theme.paletteSteel;
  const ctaPrimary = theme.primary;
  const sundayRed = theme.danger;

  const effectiveEnd = draftEnd ?? draftStart;
  const spanDays = Math.max(1, diffDaysIso(draftStart, effectiveEnd) + 1);
  const nights = Math.max(0, spanDays - 1);

  function handleDayPress(iso: string) {
    if (iso < todayIso) return;
    setHint('');

    // If a full range is already picked, start a new range from this tap
    if (draftEnd !== null) {
      setDraftStart(iso);
      setDraftEnd(null);
      return;
    }

    // Waiting for return date
    if (iso < draftStart) {
      setDraftStart(iso);
      setDraftEnd(null);
      return;
    }

    const days = diffDaysIso(draftStart, iso) + 1;
    if (days > MAX_TRIP_DAYS) {
      setHint(`Chuyến đi hỗ trợ tối đa ${MAX_TRIP_DAYS} ngày. Vui lòng chọn ngày về gần hơn.`);
      return;
    }
    setDraftEnd(iso);
  }

  function jumpToMonth(nextIdx: number) {
    const clamped = Math.max(0, Math.min(months.length - 1, nextIdx));
    setActiveMonthIdx(clamped);
    const y = monthOffsets.current[clamped];
    if (typeof y === 'number') {
      scrollRef.current?.scrollTo({ y, animated: true });
    }
  }

  function handleScroll(e: NativeSyntheticEvent<NativeScrollEvent>) {
    const y = e.nativeEvent.contentOffset.y;
    let current = 0;
    for (let i = 0; i < months.length; i++) {
      const offset = monthOffsets.current[i];
      if (typeof offset === 'number' && y + 24 >= offset) {
        current = i;
      }
    }
    if (current !== activeMonthIdx) {
      setActiveMonthIdx(current);
    }
  }

  function handleConfirm() {
    const finalEnd = draftEnd ?? draftStart;
    onConfirm(draftStart, finalEnd);
    onClose();
  }

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={[styles.backdrop, { backgroundColor: theme.scrim }]}>
        <View
          style={[
            styles.sheet,
            {
              backgroundColor: theme.surface,
              marginTop: Math.max(insets.top + 8, 28),
            },
          ]}
        >
          {/* Traveloka-style Blue Top Header */}
          <View style={[styles.topBar, { backgroundColor: headerBlue }]}>
            <Pressable
              onPress={onClose}
              hitSlop={10}
              accessibilityRole="button"
              accessibilityLabel="Đóng chọn ngày"
              style={styles.closeBtn}
            >
              <AppIcon name="close" size={20} color="#FFFFFF" weight="bold" />
            </Pressable>
            <Text accessibilityRole="header" style={styles.topBarTitle}>
              Ngày Ở · Thời gian đi
            </Text>
            <View style={styles.closeBtn} />
          </View>

          {/* Sticky Active Month Bar + Chevrons */}
          <View style={[styles.stickyMonthBar, { backgroundColor: theme.surface }]}>
            <Text style={[styles.stickyMonthText, { color: theme.ink }]}>
              {months[activeMonthIdx]?.label ?? ''}
            </Text>
            <View style={styles.chevronRow}>
              <Pressable
                onPress={() => jumpToMonth(activeMonthIdx - 1)}
                disabled={activeMonthIdx <= 0}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Tháng trước"
                style={styles.chevronBtn}
              >
                <AppIcon
                  name="caretUp"
                  size={18}
                  color={activeMonthIdx <= 0 ? theme.borderStrong : rangeBlue}
                  weight="bold"
                />
              </Pressable>
              <Pressable
                onPress={() => jumpToMonth(activeMonthIdx + 1)}
                disabled={activeMonthIdx >= months.length - 1}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Tháng sau"
                style={styles.chevronBtn}
              >
                <AppIcon
                  name="caretDown"
                  size={18}
                  color={activeMonthIdx >= months.length - 1 ? theme.borderStrong : rangeBlue}
                  weight="bold"
                />
              </Pressable>
            </View>
          </View>

          {/* Sticky Weekday Header (Mon - Sun) */}
          <View
            style={[
              styles.weekdayRow,
              {
                backgroundColor: theme.surface,
                borderBottomColor: theme.border,
              },
            ]}
          >
            {WEEKDAYS_MON_FIRST.map((wd, idx) => (
              <Text
                key={wd}
                style={[
                  styles.weekdayText,
                  { color: idx === 6 ? sundayRed : theme.muted },
                ]}
              >
                {wd}
              </Text>
            ))}
          </View>

          {!!hint && (
            <View style={[styles.hintBanner, { backgroundColor: theme.warningSoft, borderBottomColor: theme.warningBorder }]}>
              <AppIcon name="info" size={15} color={theme.warning} weight="fill" />
              <Text style={[styles.hintText, { color: theme.warning }]}>{hint}</Text>
            </View>
          )}

          {/* Vertically Scrollable Multi-Month Calendar */}
          <ScrollView
            ref={scrollRef}
            onScroll={handleScroll}
            scrollEventThrottle={32}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.calendarScroll}
          >
            {months.map((month, mIdx) => (
              <View
                key={month.key}
                onLayout={e => {
                  monthOffsets.current[mIdx] = e.nativeEvent.layout.y;
                }}
                style={[
                  styles.monthBlock,
                  mIdx > 0 && { borderTopWidth: 1, borderTopColor: theme.border },
                ]}
              >
                {mIdx > 0 && (
                  <Text style={[styles.monthTitle, { color: theme.ink }]}>{month.label}</Text>
                )}

                {month.weeks.map((week, wIdx) => (
                  <View key={`${month.key}-w${wIdx}`} style={styles.weekRow}>
                    {week.map((iso, dIdx) => {
                      if (!iso) {
                        return <View key={`empty-${wIdx}-${dIdx}`} style={styles.dayCell} />;
                      }

                      const dayNum = Number(iso.slice(8, 10));
                      const isPast = iso < todayIso;
                      const isSunday = dIdx === 6;
                      const isHoliday = VN_FIXED_HOLIDAYS.has(iso.slice(5, 10));
                      const isStart = iso === draftStart;
                      const isEnd = draftEnd !== null && iso === draftEnd;
                      const hasSpan = draftEnd !== null && draftEnd > draftStart;
                      const isInRange = hasSpan && iso > draftStart && iso < draftEnd;

                      let textColor = theme.ink;
                      if (isPast) {
                        textColor = theme.paletteSky;
                      } else if (isInRange) {
                        textColor = '#FFFFFF';
                      } else if (isStart || isEnd) {
                        textColor = theme.primary;
                      } else if (isSunday || isHoliday) {
                        textColor = sundayRed;
                      }

                      return (
                        <Pressable
                          key={iso}
                          disabled={isPast}
                          onPress={() => handleDayPress(iso)}
                          accessibilityRole="button"
                          accessibilityState={{ selected: isStart || isEnd || isInRange, disabled: isPast }}
                          accessibilityLabel={formatViFullDate(iso)}
                          style={styles.dayCell}
                        >
                          {/* Connected solid blue range bar (Traveloka style) */}
                          {isInRange && (
                            <View
                              style={[
                                styles.rangeBandFull,
                                { backgroundColor: rangeBlue },
                              ]}
                            />
                          )}
                          {isStart && hasSpan && (
                            <View
                              style={[
                                styles.rangeBandRightHalf,
                                { backgroundColor: rangeBlue },
                              ]}
                            />
                          )}
                          {isEnd && hasSpan && (
                            <View
                              style={[
                                styles.rangeBandLeftHalf,
                                { backgroundColor: rangeBlue },
                              ]}
                            />
                          )}

                          {/* Endpoint white circle with crisp blue border (exact IMG_1196 look) */}
                          <View
                            style={[
                              styles.dayCircle,
                              (isStart || isEnd) && {
                                backgroundColor: '#FFFFFF',
                                borderColor: rangeBlue,
                                borderWidth: 2,
                              },
                            ]}
                          >
                            <Text
                              style={[
                                styles.dayNum,
                                {
                                  color: textColor,
                                  fontFamily:
                                    isStart || isEnd || isInRange ? fonts.sansBold : fonts.sansMedium,
                                },
                              ]}
                            >
                              {dayNum}
                            </Text>
                          </View>
                        </Pressable>
                      );
                    })}
                  </View>
                ))}
              </View>
            ))}
          </ScrollView>

          {/* Sticky Bottom Summary Bar (mirroring IMG_1196) */}
          <View
            style={[
              styles.bottomBar,
              {
                backgroundColor: theme.surface,
                borderTopColor: theme.border,
                paddingBottom: Math.max(insets.bottom, 14),
              },
            ]}
          >
            <View style={styles.summaryDates}>
              <View style={styles.summaryCol}>
                <Text style={[styles.summaryHeading, { color: theme.ink }]}>Ngày đi</Text>
                <Text numberOfLines={1} style={[styles.summaryValue, { color: theme.muted }]}>
                  {formatViFullDate(draftStart)}
                </Text>
              </View>
              <View style={styles.summaryCol}>
                <View style={styles.summaryEndHeader}>
                  <Text style={[styles.summaryHeading, { color: theme.ink }]}>Ngày về</Text>
                  <View style={[styles.durationTag, { backgroundColor: theme.primarySoft }]}>
                    <Text style={[styles.durationTagText, { color: theme.primary }]}>
                      {nights === 0 ? '1 ngày' : `${spanDays}N${nights}Đ`}
                    </Text>
                  </View>
                </View>
                <Text numberOfLines={1} style={[styles.summaryValue, { color: theme.muted }]}>
                  {draftEnd ? formatViFullDate(draftEnd) : `${formatViFullDate(draftStart)} (1 ngày)`}
                </Text>
              </View>
            </View>

            <Pressable
              onPress={handleConfirm}
              accessibilityRole="button"
              accessibilityLabel="Xác nhận ngày chuyến đi"
              style={({ pressed }) => [
                styles.continueBtn,
                { backgroundColor: ctaPrimary, opacity: pressed ? 0.88 : 1 },
              ]}
            >
              <Text style={styles.continueText}>Tiếp tục</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  sheet: {
    flex: 1,
    borderTopLeftRadius: surfaceMetrics.sheetRadius,
    borderTopRightRadius: surfaceMetrics.sheetRadius,
    overflow: 'hidden',
    width: '100%',
    maxWidth: 660,
    alignSelf: 'center',
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 14,
  },
  closeBtn: {
    width: 34,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
  },
  topBarTitle: {
    color: '#FFFFFF',
    fontSize: 16.5,
    fontFamily: fonts.sansBold,
    letterSpacing: -0.2,
  },
  stickyMonthBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingTop: 14,
    paddingBottom: 10,
  },
  stickyMonthText: {
    fontSize: 16.5,
    fontFamily: fonts.sansBold,
  },
  chevronRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  chevronBtn: {
    width: 30,
    height: 30,
    alignItems: 'center',
    justifyContent: 'center',
  },
  weekdayRow: {
    flexDirection: 'row',
    paddingHorizontal: 8,
    paddingBottom: 10,
    borderBottomWidth: 1,
  },
  weekdayText: {
    flex: 1,
    textAlign: 'center',
    fontSize: 12.5,
    fontFamily: fonts.sansMedium,
  },
  hintBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderBottomWidth: 1,
  },
  hintText: {
    flex: 1,
    fontSize: 12.5,
    fontFamily: fonts.sansMedium,
  },
  calendarScroll: {
    paddingBottom: 24,
  },
  monthBlock: {
    paddingHorizontal: 8,
    paddingTop: 14,
    paddingBottom: 18,
  },
  monthTitle: {
    fontSize: 16.5,
    fontFamily: fonts.sansBold,
    paddingHorizontal: 10,
    marginBottom: 12,
  },
  weekRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginVertical: 5,
  },
  dayCell: {
    flex: 1,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  rangeBandFull: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: 36,
  },
  rangeBandRightHalf: {
    position: 'absolute',
    left: '50%',
    right: 0,
    height: 36,
  },
  rangeBandLeftHalf: {
    position: 'absolute',
    left: 0,
    right: '50%',
    height: 36,
  },
  dayCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 2,
  },
  dayNum: {
    fontSize: 14.5,
  },
  bottomBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderTopWidth: 1,
    paddingHorizontal: 14,
    paddingTop: 12,
  },
  summaryDates: {
    flex: 1,
    flexDirection: 'row',
    gap: 10,
  },
  summaryCol: {
    flex: 1,
    gap: 2,
  },
  summaryEndHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  summaryHeading: {
    fontSize: 12.5,
    fontFamily: fonts.sansBold,
  },
  durationTag: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: surfaceMetrics.chipRadius,
  },
  durationTagText: {
    fontSize: 10,
    fontFamily: fonts.monoBold,
  },
  summaryValue: {
    fontSize: 11.5,
    fontFamily: fonts.sans,
  },
  continueBtn: {
    paddingHorizontal: 18,
    paddingVertical: 11,
    borderRadius: surfaceMetrics.controlRadius,
    minHeight: surfaceMetrics.inputHeight,
    justifyContent: 'center',
    alignItems: 'center',
  },
  continueText: {
    color: '#FFFFFF',
    fontSize: 14.5,
    fontFamily: fonts.sansBold,
  },
});
