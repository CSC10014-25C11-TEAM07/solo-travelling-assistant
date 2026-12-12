import { useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  Switch,
  TextInput,
  View,
} from 'react-native';

import { AppIcon } from '@/components/ui/AppIcon';
import { ActionButton } from '@/components/ui/travel-primitives';
import {
  deleteTripItemV3,
  fetchItemAlternativesV3,
  formatCompactVnd,
  patchTripItemV3,
  type PlaceV3,
  type TripDayV3,
  type TripDetailV3,
  type TripItemV3,
} from '@/services/travel-api';
import { useAppTheme } from '@/theme/ThemeProvider';
import { fonts, spacing, surfaceMetrics } from '@/theme/highland';

const DURATION_CHIPS = [30, 45, 60, 75, 90, 120, 150];

export function EditItemSheet({
  visible,
  tripId,
  item,
  currentDayNumber,
  days,
  onClose,
  onUpdated,
}: {
  visible: boolean;
  tripId: string;
  item: TripItemV3 | null;
  currentDayNumber: number;
  days: TripDayV3[];
  onClose: () => void;
  onUpdated: (trip: TripDetailV3) => void;
}) {
  const { theme } = useAppTheme();
  const [title, setTitle] = useState('');
  const [startTime, setStartTime] = useState('');
  const [duration, setDuration] = useState(60);
  const [targetDay, setTargetDay] = useState(1);
  const [costText, setCostText] = useState('');
  const [bookingCode, setBookingCode] = useState('');
  const [notes, setNotes] = useState('');
  const [status, setStatus] = useState<'PLANNED' | 'VISITED' | 'SKIPPED'>('PLANNED');

  const [alternatives, setAlternatives] = useState<PlaceV3[]>([]);
  const [loadingAlts, setLoadingAlts] = useState(false);
  const [showAlts, setShowAlts] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const [timeLocked, setTimeLocked] = useState(false);
  const [syncKey, setSyncKey] = useState('');
  const nextSyncKey = visible && item ? `${item.item_id}:${currentDayNumber}:${item.start_time}:${item.status}` : '';
  if (nextSyncKey !== syncKey) {
    setSyncKey(nextSyncKey);
    if (nextSyncKey && item) {
      setTimeLocked(item.time_locked ?? false);
      setTitle(item.title);
      setStartTime(item.start_time);
      setDuration(item.duration_minutes || 60);
      setTargetDay(currentDayNumber);
      setCostText(item.estimated_cost_vnd ? String(item.estimated_cost_vnd) : '');
      setBookingCode(item.booking_code || '');
      setNotes(item.notes || '');
      setStatus(item.status || 'PLANNED');
      setShowAlts(false);
      setAlternatives([]);
      setError('');
    }
  }

  async function loadAlternatives() {
    if (!item) return;
    setShowAlts(true);
    setLoadingAlts(true);
    try {
      const alts = await fetchItemAlternativesV3(tripId, item.item_id);
      setAlternatives(alts);
    } catch {
      setAlternatives([]);
    } finally {
      setLoadingAlts(false);
    }
  }

  async function handleSave() {
    if (!item) return;
    if (!Number.isInteger(duration) || duration < 1 || duration > 360) {
      setError('Nhập thời lượng từ 1 đến 360 phút.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const updated = await patchTripItemV3(tripId, item.item_id, {
        title: title.trim() || item.title,
        start_time: startTime.trim() || item.start_time,
        duration_minutes: duration,
        day_number: targetDay !== currentDayNumber ? targetDay : undefined,
        estimated_cost_vnd: Number(costText.replace(/[^\d]/g, '')) || 0,
        booking_code: bookingCode.trim(),
        notes: notes.trim(),
        status,
        time_locked: timeLocked,
      });
      onUpdated(updated);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Chưa lưu được thay đổi.');
    } finally {
      setBusy(false);
    }
  }

  async function handleSwap(alt: PlaceV3) {
    if (!item) return;
    setBusy(true);
    setError('');
    try {
      const updated = await patchTripItemV3(tripId, item.item_id, {
        swap_place_id: alt.place_id,
      });
      onUpdated(updated);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không thể đổi địa điểm.');
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete() {
    if (!item) return;
    setBusy(true);
    setError('');
    try {
      const updated = await deleteTripItemV3(tripId, item.item_id);
      onUpdated(updated);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không thể xóa điểm này.');
    } finally {
      setBusy(false);
    }
  }

  if (!item) return null;

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={[styles.backdrop, { backgroundColor: theme.scrim }]}>
        <View style={[styles.sheet, { backgroundColor: theme.bg, borderColor: theme.border }]}>
          <View style={[styles.handle, { backgroundColor: theme.borderStrong }]} />

          <View style={styles.header}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.title, { color: theme.ink }]}>Chỉnh sửa điểm dừng</Text>
              <Text numberOfLines={1} style={[styles.subtitle, { color: theme.muted }]}>
                {item.start_time} – {item.end_time} · {item.address || 'Lịch trình'}
              </Text>
            </View>
            <Pressable
              onPress={onClose}
              accessibilityRole="button"
              accessibilityLabel="Đóng chỉnh sửa"
              style={[styles.closeBtn, { backgroundColor: theme.surface, borderColor: theme.border }]}
            >
              <AppIcon name="close" size={18} color={theme.ink} weight="bold" />
            </Pressable>
          </View>

          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.body}>
            {/* Status quick toggle */}
            <View style={styles.chipRow}>
              {(
                [
                  { id: 'PLANNED', label: 'Dự kiến', icon: 'clock' },
                  { id: 'VISITED', label: 'Đã đến', icon: 'checkCircle' },
                  { id: 'SKIPPED', label: 'Bỏ qua', icon: 'close' },
                ] as const
              ).map(st => {
                const active = status === st.id;
                return (
                  <Pressable
                    key={st.id}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: active }}
                    aria-checked={active}
                    onPress={() => setStatus(st.id)}
                    style={[
                      styles.statusBtn,
                      {
                        backgroundColor: active
                          ? st.id === 'VISITED'
                            ? theme.successSoft
                            : theme.primarySoft
                          : theme.surface,
                        borderColor: active
                          ? st.id === 'VISITED'
                            ? theme.success
                            : theme.primary
                          : theme.border,
                      },
                    ]}
                  >
                    <AppIcon
                      name={st.icon}
                      size={15}
                      color={active ? (st.id === 'VISITED' ? theme.success : theme.primary) : theme.muted}
                      weight={active ? 'fill' : 'regular'}
                    />
                    <Text
                      style={[
                        styles.statusText,
                        { color: active ? (st.id === 'VISITED' ? theme.success : theme.primary) : theme.ink },
                      ]}
                    >
                      {st.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            {/* Title */}
            <View style={styles.fieldGroup}>
              <Text style={[styles.label, { color: theme.ink }]}>Tên điểm dừng</Text>
              <TextInput
                value={title}
                onChangeText={setTitle}
                style={[styles.input, { backgroundColor: theme.surface, borderColor: theme.border, color: theme.ink }]}
              />
            </View>

            {/* Time & Cost */}
            <View style={styles.twoCol}>
              <View style={[styles.fieldGroup, { flex: 1 }]}>
                <Text style={[styles.label, { color: theme.ink }]}>Giờ bắt đầu</Text>
                <TextInput
                  value={startTime}
                  onChangeText={setStartTime}
                  placeholder="09:00"
                  placeholderTextColor={theme.muted}
                  style={[styles.input, { backgroundColor: theme.surface, borderColor: theme.border, color: theme.ink }]}
                />
              </View>
              <View style={[styles.fieldGroup, { flex: 1 }]}>
                <Text style={[styles.label, { color: theme.ink }]}>Chi phí ước tính (VNĐ)</Text>
                <TextInput
                  value={costText}
                  onChangeText={setCostText}
                  keyboardType="numeric"
                  placeholder="0"
                  placeholderTextColor={theme.muted}
                  style={[styles.input, { backgroundColor: theme.surface, borderColor: theme.border, color: theme.ink }]}
                />
              </View>
            </View>

            <View style={styles.twoCol}>
              <Text style={[styles.label, { color: theme.ink, flex: 1 }]}>Giữ cố định giờ này</Text>
              <Switch accessibilityLabel="Giữ cố định giờ này" value={timeLocked} onValueChange={setTimeLocked} />
            </View>

            {/* Duration */}
            <View style={styles.fieldGroup}>
              <Text style={[styles.label, { color: theme.ink }]}>Thời lượng (phút)</Text>
              <TextInput accessibilityLabel="Thời lượng tính theo phút" keyboardType="number-pad" maxLength={3}
                value={duration > 0 ? String(duration) : ''} onChangeText={text => setDuration(Number(text.replace(/\D/g, '')))}
                style={[styles.input, { backgroundColor: theme.surface, borderColor: theme.border, color: theme.ink }]} />
              <View style={styles.chipRow}>
                {DURATION_CHIPS.map(m => {
                  const active = duration === m;
                  return (
                    <Pressable
                      key={m}
                      onPress={() => setDuration(m)}
                      style={[
                        styles.chip,
                        {
                          backgroundColor: active ? theme.primary : theme.surface,
                          borderColor: active ? theme.primary : theme.border,
                        },
                      ]}
                    >
                      <Text style={[styles.chipText, { color: active ? theme.onPrimary : theme.ink }]}>
                        {m}p
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            {/* Move Day */}
            {days.length > 1 && (
              <View style={styles.fieldGroup}>
                <Text style={[styles.label, { color: theme.ink }]}>Chuyển sang ngày khác</Text>
                <View style={styles.chipRow}>
                  {days.map(d => {
                    const active = targetDay === d.day_number;
                    return (
                      <Pressable
                        key={d.day_id}
                        onPress={() => setTargetDay(d.day_number)}
                        style={[
                          styles.chip,
                          {
                            backgroundColor: active ? theme.primary : theme.surface,
                            borderColor: active ? theme.primary : theme.border,
                          },
                        ]}
                      >
                        <Text style={[styles.chipText, { color: active ? theme.onPrimary : theme.ink }]}>
                          Ngày {d.day_number}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            )}

            {/* Swap place */}
            <View style={styles.fieldGroup}>
              <Pressable
                onPress={() => void loadAlternatives()}
                style={[styles.swapBanner, { backgroundColor: theme.primarySoft, borderColor: theme.primaryBorder }]}
              >
                <AppIcon name="swap" size={18} color={theme.primary} weight="duotone" />
                <View style={{ flex: 1 }}>
                  <Text style={[styles.swapTitle, { color: theme.primary }]}>
                    Đổi sang địa điểm tương tự gần đây
                  </Text>
                  <Text style={[styles.swapSub, { color: theme.inkSecondary }]}>
                    Tìm gợi ý mở cửa cùng khung giờ để thay thế nhanh
                  </Text>
                </View>
                <AppIcon name="caretDown" size={16} color={theme.primary} weight="bold" />
              </Pressable>

              {showAlts && (
                <View style={{ gap: 8, marginTop: 4 }}>
                  {loadingAlts ? (
                    <ActivityIndicator size="small" color={theme.primary} />
                  ) : alternatives.length === 0 ? (
                    <Text style={[styles.emptyAlt, { color: theme.muted }]}>
                      Chưa tìm thấy điểm thay thế gần hơn trong khung giờ này.
                    </Text>
                  ) : (
                    alternatives.map(alt => (
                      <Pressable
                        key={alt.place_id}
                        onPress={() => void handleSwap(alt)}
                        style={[styles.altRow, { backgroundColor: theme.surface, borderColor: theme.border }]}
                      >
                        <View style={{ flex: 1 }}>
                          <Text style={[styles.altName, { color: theme.ink }]} numberOfLines={1}>
                            {alt.name}
                          </Text>
                          <Text style={[styles.altMeta, { color: theme.muted }]} numberOfLines={1}>
                            ★ {alt.rating.toFixed(1)} · {formatCompactVnd(alt.price_min_vnd)}
                            {alt.distance_km !== undefined ? ` · Cách ${alt.distance_km.toFixed(1)} km` : ''}
                          </Text>
                        </View>
                        <Text style={[styles.altAction, { color: theme.primary }]}>Đổi ngay</Text>
                      </Pressable>
                    ))
                  )}
                </View>
              )}
            </View>

            {/* Booking code & notes */}
            <View style={styles.fieldGroup}>
              <Text style={[styles.label, { color: theme.ink }]}>Mã đặt chỗ / Vé (nếu có)</Text>
              <TextInput
                value={bookingCode}
                onChangeText={setBookingCode}
                placeholder="VD: AGD-883920"
                placeholderTextColor={theme.muted}
                style={[styles.input, { backgroundColor: theme.surface, borderColor: theme.border, color: theme.ink }]}
              />
            </View>

            <View style={styles.fieldGroup}>
              <Text style={[styles.label, { color: theme.ink }]}>Ghi chú cá nhân</Text>
              <TextInput
                value={notes}
                onChangeText={setNotes}
                multiline
                placeholder="Ghi chú món ngon, góc chụp đẹp, số bàn..."
                placeholderTextColor={theme.muted}
                style={[
                  styles.input,
                  { minHeight: 74, textAlignVertical: 'top', paddingTop: 10, backgroundColor: theme.surface, borderColor: theme.border, color: theme.ink },
                ]}
              />
            </View>

            {!!error && (
              <View style={[styles.errBox, { backgroundColor: theme.dangerSoft, borderColor: theme.dangerBorder }]}>
                <Text style={[styles.errText, { color: theme.danger }]}>{error}</Text>
              </View>
            )}

            <View style={styles.footerBtns}>
              <ActionButton
                label={busy ? 'Đang lưu...' : 'Lưu thay đổi'}
                icon="check"
                loading={busy}
                onPress={() => void handleSave()}
              />
              <ActionButton
                label="Xóa điểm này khỏi lịch"
                icon="trash"
                variant="danger"
                disabled={busy}
                onPress={() => void handleDelete()}
              />
            </View>
          </ScrollView>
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
    maxHeight: '90%',
    paddingHorizontal: spacing.md,
    paddingTop: 10,
    paddingBottom: 24,
    width: '100%',
    maxWidth: 620,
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
    fontSize: 12.5,
    fontFamily: fonts.sans,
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
    paddingBottom: 16,
  },
  fieldGroup: {
    gap: 6,
  },
  label: {
    fontSize: 13.5,
    fontFamily: fonts.sansBold,
  },
  twoCol: {
    flexDirection: 'row',
    gap: 10,
  },
  input: {
    minHeight: surfaceMetrics.inputHeight,
    borderRadius: surfaceMetrics.controlRadius,
    borderWidth: 1,
    paddingHorizontal: 12,
    fontSize: 14,
    fontFamily: fonts.sans,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  statusBtn: {
    flex: 1,
    minHeight: 40,
    borderRadius: surfaceMetrics.controlRadius,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  statusText: {
    fontSize: 12.5,
    fontFamily: fonts.sansBold,
  },
  chip: {
    minHeight: surfaceMetrics.chipHeight,
    paddingHorizontal: 12,
    borderRadius: surfaceMetrics.chipRadius,
    borderWidth: 1,
    justifyContent: 'center',
  },
  chipText: {
    fontSize: 12.5,
    fontFamily: fonts.sansSemiBold,
  },
  swapBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: surfaceMetrics.controlRadius,
    borderWidth: 1,
  },
  swapTitle: {
    fontSize: 13.5,
    fontFamily: fonts.sansBold,
  },
  swapSub: {
    fontSize: 12,
    fontFamily: fonts.sans,
  },
  altRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 11,
    borderRadius: surfaceMetrics.controlRadius,
    borderWidth: 1,
  },
  altName: {
    fontSize: 13.5,
    fontFamily: fonts.sansBold,
  },
  altMeta: {
    fontSize: 12,
    fontFamily: fonts.sans,
  },
  altAction: {
    fontSize: 12.5,
    fontFamily: fonts.sansBold,
  },
  emptyAlt: {
    fontSize: 12.5,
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
  footerBtns: {
    gap: 10,
    marginTop: 4,
  },
});
