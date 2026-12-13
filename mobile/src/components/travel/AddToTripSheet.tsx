import { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { AppIcon } from '@/components/ui/AppIcon';
import { ActionButton } from '@/components/ui/travel-primitives';
import { useTravel } from '@/features/travel/context';
import {
  addItemToDayV3,
  fetchTripDetailV3,
  formatCurrencyVnd,
  previewAddItemToDayV3,
  type AddItemPreviewV3,
  type PlaceV3,
  type TripDetailV3,
} from '@/services/travel-api';
import { useAppTheme } from '@/theme/ThemeProvider';
import { fonts, spacing, surfaceMetrics } from '@/theme/highland';
import { ADD_TIME_PRESETS, isValidHhmm } from '@/utils/smart-add-stop';

export function AddToTripSheet({
  visible,
  place,
  initialStartTime,
  onClose,
  onAdded,
  onRequestNewTrip,
}: {
  visible: boolean;
  place: PlaceV3 | null;
  initialStartTime?: string | null;
  onClose: () => void;
  onAdded?: (trip: TripDetailV3, message: string) => void;
  onRequestNewTrip?: () => void;
}) {
  const { theme } = useAppTheme();
  const { trips, activeTrip, setActiveTrip, refreshTrips } = useTravel();
  const [selectedTripId, setSelectedTripId] = useState<string>('');
  const [selectedTripDetail, setSelectedTripDetail] = useState<TripDetailV3 | null>(null);
  const [dayNumber, setDayNumber] = useState<number>(1);
  const [timeChoice, setTimeChoice] = useState<string>('AUTO');
  const [customTimeText, setCustomTimeText] = useState<string>('');
  const [previewEntry, setPreviewEntry] = useState<{ key: string; data: AddItemPreviewV3 | null } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const [prevVisible, setPrevVisible] = useState(false);
  if (visible !== prevVisible) {
    setPrevVisible(visible);
    if (visible) {
      setError('');
      setPreviewEntry(null);
      const initTime = initialStartTime && isValidHhmm(initialStartTime) ? initialStartTime.trim() : '';
      if (initTime) {
        const isPreset = ADD_TIME_PRESETS.some(p => p.id === initTime);
        setTimeChoice(isPreset ? initTime : 'CUSTOM');
        setCustomTimeText(initTime);
      } else {
        setTimeChoice('AUTO');
        setCustomTimeText('');
      }
      const initialId = activeTrip?.trip_id || trips[0]?.trip_id || '';
      setSelectedTripId(initialId);
      setDayNumber(1);
      if (activeTrip && activeTrip.trip_id === initialId) {
        setSelectedTripDetail(activeTrip);
      } else {
        setSelectedTripDetail(null);
      }
    }
  }

  useEffect(() => {
    if (!visible || !selectedTripId) return;
    if (activeTrip && activeTrip.trip_id === selectedTripId) return;
    let mounted = true;
    fetchTripDetailV3(selectedTripId)
      .then(d => {
        if (mounted) setSelectedTripDetail(d);
      })
      .catch(() => {
        if (mounted) setSelectedTripDetail(null);
      });
    return () => {
      mounted = false;
    };
  }, [visible, selectedTripId, activeTrip]);

  async function handleSelectTrip(tripId: string) {
    setSelectedTripId(tripId);
    setError('');
    if (activeTrip?.trip_id === tripId) {
      setSelectedTripDetail(activeTrip);
      setDayNumber(1);
      return;
    }
    try {
      const detail = await fetchTripDetailV3(tripId);
      setSelectedTripDetail(detail);
      setDayNumber(1);
    } catch {
      setError('Không tải được chi tiết chuyến đi.');
    }
  }

  const estimatedPlaceCost = useMemo(() => {
    if (!place || place.category === 'STAY') return 0;
    const min = Number(place.price_min_vnd || 0);
    const max = Number(place.price_max_vnd || min);
    const avg = Math.round((min + Math.max(min, max)) / 2);
    if (avg > 0) return avg;
    if (place.estimated_cost_vnd && place.estimated_cost_vnd > 0) {
      return Math.round(place.estimated_cost_vnd);
    }
    if (place.category === 'FOOD') return 80_000;
    if (place.category === 'CAFE') return 55_000;
    return 0;
  }, [place]);

  const effectiveStartTime =
    timeChoice === 'AUTO'
      ? undefined
      : timeChoice === 'CUSTOM'
        ? (isValidHhmm(customTimeText) ? customTimeText.trim() : undefined)
        : timeChoice;

  const canFetchPreview =
    Boolean(visible && place && selectedTripId && place.category !== 'STAY') &&
    !(timeChoice === 'CUSTOM' && customTimeText.trim().length > 0 && !isValidHhmm(customTimeText));
  const previewKey = canFetchPreview
    ? `${selectedTripId}|${dayNumber}|${place!.place_id}|${effectiveStartTime || 'AUTO'}`
    : '';
  const preview = previewKey && previewEntry?.key === previewKey ? previewEntry.data : null;
  const previewLoading = Boolean(previewKey && previewEntry?.key !== previewKey);

  useEffect(() => {
    if (!canFetchPreview || !place || !selectedTripId || !previewKey) {
      return;
    }
    let cancelled = false;
    const timer = setTimeout(() => {
      previewAddItemToDayV3(selectedTripId, dayNumber, {
        place_id: place.place_id,
        place_snapshot: place,
        start_time: effectiveStartTime,
      })
        .then(res => {
          if (!cancelled) {
            setPreviewEntry({ key: previewKey, data: res });
            setError('');
          }
        })
        .catch(() => {
          if (!cancelled) setPreviewEntry({ key: previewKey, data: null });
        });
    }, 180);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [canFetchPreview, previewKey, place, selectedTripId, dayNumber, effectiveStartTime]);

  async function handleConfirm() {
    if (!place || !selectedTripId) return;
    if (timeChoice === 'CUSTOM' && customTimeText.trim() && !isValidHhmm(customTimeText)) {
      setError('Giờ bắt đầu cần theo định dạng HH:mm (ví dụ 06:00 hoặc 14:30).');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const res = await addItemToDayV3(selectedTripId, dayNumber, {
        place_id: place.place_id,
        place_snapshot: place,
        start_time: effectiveStartTime,
      });
      setActiveTrip(res.trip);
      void refreshTrips(res.trip.trip_id);
      const addedCost =
        typeof res.added_estimated_cost_vnd === 'number'
          ? res.added_estimated_cost_vnd
          : estimatedPlaceCost;
      const totalEstimated = res.trip.budget_summary?.total_estimated_vnd ?? 0;
      const costSuffix =
        !res.stay_updated && addedCost > 0
          ? ` (+${formatCurrencyVnd(addedCost)} · Dự kiến mới: ${formatCurrencyVnd(totalEstimated, '0 VND')})`
          : '';
      const msg = res.stay_updated
        ? `Đã cập nhật "${place.name}" làm nơi lưu trú cho chuyến đi "${res.trip.title}".`
        : `Đã thêm "${place.name}" vào Ngày ${dayNumber} của "${res.trip.title}"${costSuffix}.`;
      onAdded?.(res.trip, msg);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Chưa thể thêm vào chuyến đi.');
    } finally {
      setBusy(false);
    }
  }

  if (!place) return null;

  const isStay = place.category === 'STAY';
  const days = selectedTripDetail?.days ?? [];

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={[styles.backdrop, { backgroundColor: theme.scrim }]}>
        <View style={[styles.sheet, { backgroundColor: theme.bg, borderColor: theme.border }]}>
          <View style={[styles.handle, { backgroundColor: theme.borderStrong }]} />

          <View style={styles.header}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.title, { color: theme.ink }]}>
                {isStay ? 'Chọn làm nơi lưu trú' : 'Thêm vào lịch trình'}
              </Text>
              <Text numberOfLines={1} style={[styles.subtitle, { color: theme.muted }]}>
                {place.name}
                {!isStay && estimatedPlaceCost > 0
                  ? ` · Dự kiến ~${formatCurrencyVnd(estimatedPlaceCost)}`
                  : ''}
              </Text>
            </View>
            <Pressable
              onPress={onClose}
              accessibilityRole="button"
              accessibilityLabel="Đóng"
              style={[styles.closeBtn, { backgroundColor: theme.surface, borderColor: theme.border }]}
            >
              <AppIcon name="close" size={18} color={theme.ink} weight="bold" />
            </Pressable>
          </View>

          {trips.length === 0 ? (
            <View style={styles.emptyWrap}>
              <AppIcon name="suitcase" size={34} color={theme.primary} weight="fill" />
              <Text style={[styles.emptyTitle, { color: theme.ink }]}>
                Bạn chưa có chuyến đi nào
              </Text>
              <Text style={[styles.emptySub, { color: theme.muted }]}>
                Hãy tạo chuyến đi mới để lưu &ldquo;{place.name}&rdquo; vào lịch trình theo ngày.
              </Text>
              <ActionButton
                label="Tạo chuyến đi mới"
                icon="plus"
                onPress={() => {
                  onClose();
                  onRequestNewTrip?.();
                }}
              />
            </View>
          ) : (
            <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.body}>
              <Text style={[styles.sectionLabel, { color: theme.inkSecondary }]}>
                1. Chọn chuyến đi
              </Text>
              <View style={{ gap: 8 }}>
                {trips.map(t => {
                  const selected = t.trip_id === selectedTripId;
                  return (
                    <Pressable
                      key={t.trip_id}
                      onPress={() => void handleSelectTrip(t.trip_id)}
                      style={[
                        styles.tripRow,
                        {
                          backgroundColor: selected ? theme.primarySoft : theme.surface,
                          borderColor: selected ? theme.primary : theme.border,
                        },
                      ]}
                    >
                      <View style={{ flex: 1, gap: 2 }}>
                        <Text style={[styles.tripTitle, { color: theme.ink }]} numberOfLines={1}>
                          {t.title}
                        </Text>
                        <Text style={[styles.tripMeta, { color: theme.muted }]}>
                          {t.destination_name} · {t.start_date} → {t.end_date}
                        </Text>
                      </View>
                      {selected ? (
                        <AppIcon name="checkCircle" size={20} color={theme.primary} weight="fill" />
                      ) : (
                        <AppIcon name="caretRight" size={16} color={theme.muted} weight="bold" />
                      )}
                    </Pressable>
                  );
                })}
              </View>

              {!isStay && days.length > 0 && (
                <>
                  <Text style={[styles.sectionLabel, { color: theme.inkSecondary }]}>
                    2. Chọn ngày muốn thêm
                  </Text>
                  <View style={styles.dayGrid}>
                    {days.map(d => {
                      const active = d.day_number === dayNumber;
                      return (
                        <Pressable
                          key={d.day_id}
                          onPress={() => setDayNumber(d.day_number)}
                          style={[
                            styles.dayChip,
                            {
                              backgroundColor: active ? theme.primary : theme.surface,
                              borderColor: active ? theme.primary : theme.border,
                            },
                          ]}
                        >
                          <Text
                            style={[
                              styles.dayChipTitle,
                              { color: active ? theme.onPrimary : theme.ink },
                            ]}
                          >
                            Ngày {d.day_number}
                          </Text>
                          <Text
                            style={[
                              styles.dayChipSub,
                              { color: active ? 'rgba(255,255,255,0.85)' : theme.muted },
                            ]}
                            numberOfLines={1}
                          >
                            {d.date} · {d.items.length} điểm
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>

                  <Text style={[styles.sectionLabel, { color: theme.inkSecondary }]}>
                    3. Khung giờ muốn xếp
                  </Text>
                  <View style={styles.timePresetWrap}>
                    <ScrollView
                      horizontal
                      showsHorizontalScrollIndicator={false}
                      style={styles.timePresetStrip}
                      contentContainerStyle={styles.timePresetRow}
                    >
                      {ADD_TIME_PRESETS.map(tp => {
                        const active = timeChoice === tp.id;
                        return (
                          <Pressable
                            key={tp.id}
                            onPress={() => {
                              setTimeChoice(tp.id);
                              setError('');
                            }}
                            style={[
                              styles.timeChip,
                              {
                                backgroundColor: active ? theme.primary : theme.surface,
                                borderColor: active ? theme.primary : theme.border,
                              },
                            ]}
                          >
                            <Text
                              style={[
                                styles.timeChipText,
                                { color: active ? theme.onPrimary : theme.ink },
                              ]}
                            >
                              {tp.label}
                            </Text>
                          </Pressable>
                        );
                      })}
                      <Pressable
                        onPress={() => {
                          setTimeChoice('CUSTOM');
                          if (!customTimeText) setCustomTimeText(preview?.suggested_start_time || '07:00');
                        }}
                        style={[
                          styles.timeChip,
                          {
                            backgroundColor: timeChoice === 'CUSTOM' ? theme.primary : theme.surface,
                            borderColor: timeChoice === 'CUSTOM' ? theme.primary : theme.border,
                          },
                        ]}
                      >
                        <Text
                          style={[
                            styles.timeChipText,
                            { color: timeChoice === 'CUSTOM' ? theme.onPrimary : theme.ink },
                          ]}
                        >
                          Tự nhập giờ
                        </Text>
                      </Pressable>
                    </ScrollView>
                  </View>

                  {timeChoice === 'CUSTOM' && (
                    <TextInput
                      value={customTimeText}
                      onChangeText={setCustomTimeText}
                      placeholder="Nhập giờ dạng HH:mm (vd: 06:00)"
                      placeholderTextColor={theme.muted}
                      style={[
                        styles.timeInput,
                        { backgroundColor: theme.surface, borderColor: theme.border, color: theme.ink },
                      ]}
                    />
                  )}

                  {(previewLoading || preview) && (
                    <View
                      style={[
                        styles.previewCard,
                        {
                          backgroundColor:
                            preview?.status === 'NOT_FEASIBLE'
                              ? theme.dangerSoft
                              : preview?.status === 'FEASIBLE_WITH_TRADEOFFS'
                                ? theme.warningSoft
                                : theme.successSoft,
                          borderColor:
                            preview?.status === 'NOT_FEASIBLE'
                              ? theme.dangerBorder
                              : preview?.status === 'FEASIBLE_WITH_TRADEOFFS'
                                ? theme.warningBorder
                                : theme.successBorder,
                        },
                      ]}
                    >
                      {previewLoading && !preview ? (
                        <View style={styles.previewLoadingRow}>
                          <ActivityIndicator size="small" color={theme.primary} />
                          <Text style={[styles.previewExplain, { color: theme.inkSecondary }]}>
                            Đang kiểm tra khung giờ trống và đánh đổi cho Ngày {dayNumber}...
                          </Text>
                        </View>
                      ) : preview ? (
                        <>
                          <View style={styles.previewHeadRow}>
                            <AppIcon
                              name={
                                preview.status === 'NOT_FEASIBLE'
                                  ? 'warning'
                                  : preview.status === 'FEASIBLE_WITH_TRADEOFFS'
                                    ? 'warning'
                                    : 'checkCircle'
                              }
                              size={15}
                              color={
                                preview.status === 'NOT_FEASIBLE'
                                  ? theme.danger
                                  : preview.status === 'FEASIBLE_WITH_TRADEOFFS'
                                    ? theme.warning
                                    : theme.success
                              }
                              weight="fill"
                            />
                            <Text
                              style={[
                                styles.previewTitle,
                                {
                                  color:
                                    preview.status === 'NOT_FEASIBLE'
                                      ? theme.danger
                                      : preview.status === 'FEASIBLE_WITH_TRADEOFFS'
                                        ? theme.warning
                                        : theme.success,
                                },
                              ]}
                            >
                              {preview.verdict_headline}
                            </Text>
                          </View>
                          <Text style={[styles.previewExplain, { color: theme.ink }]}>
                            {preview.ai_explanation}
                          </Text>
                          {(preview.alternative_start_time || preview.alternative_day_number) && (
                            <View style={styles.altRow}>
                              {preview.alternative_start_time && (
                                <Pressable
                                  onPress={() => {
                                    const t = preview.alternative_start_time!;
                                    setTimeChoice(ADD_TIME_PRESETS.some(p => p.id === t) ? t : 'CUSTOM');
                                    setCustomTimeText(t);
                                    setError('');
                                  }}
                                  style={[styles.altBtn, { backgroundColor: theme.surface, borderColor: theme.primaryBorder }]}
                                >
                                  <Text style={[styles.altBtnText, { color: theme.primary }]}>
                                    Dùng giờ {preview.alternative_start_time}
                                  </Text>
                                </Pressable>
                              )}
                              {preview.alternative_day_number && (
                                <Pressable
                                  onPress={() => {
                                    setDayNumber(preview.alternative_day_number!);
                                    setTimeChoice('AUTO');
                                    setError('');
                                  }}
                                  style={[styles.altBtn, { backgroundColor: theme.surface, borderColor: theme.primaryBorder }]}
                                >
                                  <Text style={[styles.altBtnText, { color: theme.primary }]}>
                                    Chuyển Ngày {preview.alternative_day_number}
                                  </Text>
                                </Pressable>
                              )}
                            </View>
                          )}
                        </>
                      ) : null}
                    </View>
                  )}
                </>
              )}

              {!!error && (
                <View style={[styles.errBox, { backgroundColor: theme.dangerSoft, borderColor: theme.dangerBorder }]}>
                  <Text style={[styles.errText, { color: theme.danger }]}>{error}</Text>
                </View>
              )}

              <View style={styles.actions}>
                <ActionButton
                  label={
                    busy
                      ? 'Đang lưu...'
                      : isStay
                        ? 'Đặt làm nơi lưu trú'
                        : `Thêm vào Ngày ${dayNumber}`
                  }
                  icon={isStay ? 'home' : 'plusCircle'}
                  loading={busy}
                  onPress={() => void handleConfirm()}
                />
                {onRequestNewTrip && (
                  <Pressable
                    onPress={() => {
                      onClose();
                      onRequestNewTrip();
                    }}
                    style={styles.newTripLink}
                  >
                    <AppIcon name="plus" size={15} color={theme.primary} weight="bold" />
                    <Text style={[styles.newTripLinkText, { color: theme.primary }]}>
                      Hoặc tạo chuyến đi mới
                    </Text>
                  </Pressable>
                )}
              </View>
            </ScrollView>
          )}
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
    borderTopLeftRadius: surfaceMetrics.sheetRadius,
    borderTopRightRadius: surfaceMetrics.sheetRadius,
    borderTopWidth: 1,
    maxHeight: '84%',
    paddingHorizontal: spacing.md,
    paddingTop: 10,
    paddingBottom: 24,
    width: '100%',
    maxWidth: 600,
    alignSelf: 'center',
    gap: 12,
  },
  handle: {
    width: 42,
    height: 4,
    borderRadius: 2,
    alignSelf: 'center',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  title: {
    fontSize: 19,
    fontFamily: fonts.sansBold,
  },
  subtitle: {
    fontSize: 13,
    fontFamily: fonts.sansMedium,
    marginTop: 2,
  },
  closeBtn: {
    width: 36,
    height: 36,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  body: {
    gap: 14,
    paddingBottom: 8,
  },
  sectionLabel: {
    fontSize: 13,
    fontFamily: fonts.sansBold,
  },
  tripRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: surfaceMetrics.controlRadius,
    borderWidth: 1,
  },
  tripTitle: {
    fontSize: 14.5,
    fontFamily: fonts.sansBold,
  },
  tripMeta: {
    fontSize: 12,
    fontFamily: fonts.sans,
  },
  dayGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  dayChip: {
    minWidth: '47%',
    flexGrow: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: surfaceMetrics.controlRadius,
    borderWidth: 1,
    gap: 2,
  },
  dayChipTitle: {
    fontSize: 13.5,
    fontFamily: fonts.sansBold,
  },
  dayChipSub: {
    fontSize: 11.5,
    fontFamily: fonts.sans,
  },
  errBox: {
    padding: 10,
    borderRadius: surfaceMetrics.controlRadius,
    borderWidth: 1,
  },
  errText: {
    fontSize: 13,
    fontFamily: fonts.sansSemiBold,
  },
  actions: {
    gap: 10,
    marginTop: 4,
  },
  newTripLink: {
    minHeight: 40,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  newTripLinkText: {
    fontSize: 13.5,
    fontFamily: fonts.sansBold,
  },
  emptyWrap: {
    alignItems: 'center',
    paddingVertical: 24,
    gap: 10,
  },
  emptyTitle: {
    fontSize: 16,
    fontFamily: fonts.sansBold,
  },
  emptySub: {
    fontSize: 13,
    fontFamily: fonts.sans,
    textAlign: 'center',
    lineHeight: 19,
    marginBottom: 6,
  },
  timePresetWrap: {
    flexShrink: 0,
    minHeight: 38,
    justifyContent: 'center',
  },
  timePresetStrip: {
    flexGrow: 0,
    flexShrink: 0,
  },
  timePresetRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 2,
    paddingRight: 8,
  },
  timeChip: {
    height: 34,
    justifyContent: 'center',
    paddingHorizontal: 12,
    borderRadius: surfaceMetrics.chipRadius,
    borderWidth: 1,
    flexShrink: 0,
  },
  timeChipText: {
    fontSize: 12.5,
    fontFamily: fonts.sansSemiBold,
  },
  timeInput: {
    minHeight: surfaceMetrics.inputHeight,
    borderRadius: surfaceMetrics.controlRadius,
    borderWidth: 1,
    paddingHorizontal: 12,
    fontSize: 13.5,
    fontFamily: fonts.sans,
  },
  previewCard: {
    borderRadius: surfaceMetrics.controlRadius,
    borderWidth: 1,
    padding: 11,
    gap: 6,
  },
  previewLoadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  previewHeadRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  previewTitle: {
    fontSize: 12.5,
    fontFamily: fonts.sansBold,
    flex: 1,
  },
  previewExplain: {
    fontSize: 12,
    fontFamily: fonts.sans,
    lineHeight: 17,
  },
  altRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 2,
  },
  altBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: surfaceMetrics.chipRadius,
    borderWidth: 1,
  },
  altBtnText: {
    fontSize: 12,
    fontFamily: fonts.sansSemiBold,
  },
});
