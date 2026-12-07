import { useEffect, useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { DestinationPickerModal } from './DestinationPickerModal';
import { AppIcon } from '@/components/ui/AppIcon';
import { ActionButton } from '@/components/ui/travel-primitives';
import { useTravel } from '@/features/travel/context';
import {
  createManualTripV3,
  explorePlacesV3,
  formatCompactVnd,
  generateTripV3,
  GROUP_LABELS,
  INTEREST_OPTIONS,
  PACE_LABELS,
  TRANSPORT_LABELS,
  type Destination,
  type PlaceV3,
  type TransportMode,
  type TravelGroup,
  type TripDetailV3,
  type TripPace,
} from '@/services/travel-api';
import { useAppTheme } from '@/theme/ThemeProvider';
import { fonts, radius, spacing, type AppIconName } from '@/theme/highland';

const TRANSPORT_OPTIONS: { id: TransportMode; icon: AppIconName }[] = [
  { id: 'FLIGHT', icon: 'airplane' },
  { id: 'CAR', icon: 'car' },
  { id: 'BUS', icon: 'bus' },
  { id: 'TRAIN', icon: 'train' },
  { id: 'MOTORBIKE', icon: 'navigate' },
  { id: 'LOCAL_ONLY', icon: 'compass' },
];

const GROUP_OPTIONS: TravelGroup[] = ['SOLO', 'COUPLE', 'FRIENDS', 'FAMILY'];
const PACE_OPTIONS: TripPace[] = ['RELAXED', 'BALANCED', 'PACKED'];
const BUDGET_PRESETS = [2_000_000, 3_500_000, 5_000_000, 8_000_000, 12_000_000];
const DURATION_PRESETS = [2, 3, 4, 5, 7];

function toIsoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function addDaysIso(iso: string, offset: number): string {
  const parts = iso.split('-').map(Number);
  const dt = new Date(parts[0], (parts[1] || 1) - 1, parts[2] || 1);
  dt.setDate(dt.getDate() + offset);
  return toIsoDate(dt);
}

export function TripWizardModal({
  visible,
  initialDestination,
  onClose,
  onCreated,
}: {
  visible: boolean;
  initialDestination?: Destination;
  onClose: () => void;
  onCreated: (trip: TripDetailV3) => void;
}) {
  const { theme } = useAppTheme();
  const { activeDestination, profile, setActiveTrip, refreshTrips } = useTravel();

  const [step, setStep] = useState<1 | 2>(1);
  const [destPickerOpen, setDestPickerOpen] = useState(false);
  const [destination, setDestination] = useState<Destination>(initialDestination || activeDestination);

  const [startDate, setStartDate] = useState(() => toIsoDate(new Date(Date.now() + 86400000)));
  const [numDays, setNumDays] = useState(3);
  const [arrivalTime, setArrivalTime] = useState('10:00');
  const [departureTime, setDepartureTime] = useState('16:00');
  const [transport, setTransport] = useState<TransportMode>(profile?.default_transport || 'FLIGHT');
  const [group, setGroup] = useState<TravelGroup>(profile?.default_group || 'SOLO');
  const [pace, setPace] = useState<TripPace>('BALANCED');
  const [interests, setInterests] = useState<string[]>(['nature', 'food', 'cafe']);
  const [budgetVnd, setBudgetVnd] = useState<number>(4_500_000);
  const [customBudgetText, setCustomBudgetText] = useState('');

  // Stay mode
  const [stayMode, setStayMode] = useState<'AI' | 'CATALOG' | 'CUSTOM'>('AI');
  const [stayCatalog, setStayCatalog] = useState<PlaceV3[]>([]);
  const [selectedStayId, setSelectedStayId] = useState<string | null>(null);
  const [customStayName, setCustomStayName] = useState('');
  const [customStayAddress, setCustomStayAddress] = useState('');
  const [customStayPrice, setCustomStayPrice] = useState('650000');

  // Optional self-drive road trip leg (only when CAR or MOTORBIKE)
  const [includeRoadLeg, setIncludeRoadLeg] = useState(false);

  const [busyMode, setBusyMode] = useState<'AI' | 'MANUAL' | null>(null);
  const [error, setError] = useState('');

  const [prevVisible, setPrevVisible] = useState(false);
  if (visible !== prevVisible) {
    setPrevVisible(visible);
    if (visible) {
      setStep(1);
      setError('');
      setDestination(initialDestination || activeDestination);
      if (profile?.default_transport) setTransport(profile.default_transport);
      if (profile?.default_group) setGroup(profile.default_group);
      if (profile?.travel_styles?.length) setInterests(profile.travel_styles.slice(0, 4));
    }
  }

  useEffect(() => {
    if (!visible || stayMode !== 'CATALOG') return;
    explorePlacesV3({ destination_id: destination.destination_id, category: 'STAY', limit: 12 })
      .then(res => setStayCatalog(res.places))
      .catch(() => setStayCatalog([]));
  }, [visible, stayMode, destination.destination_id]);

  const endDate = addDaysIso(startDate, Math.max(0, numDays - 1));
  const isSelfDrive = transport === 'CAR' || transport === 'MOTORBIKE';

  function toggleInterest(id: string) {
    setInterests(prev =>
      prev.includes(id) ? (prev.length > 1 ? prev.filter(x => x !== id) : prev) : [...prev, id]
    );
  }

  function effectiveBudget(): number {
    const parsed = Number(customBudgetText.replace(/[^\d]/g, ''));
    if (parsed >= 300_000) return parsed;
    return budgetVnd;
  }

  async function handleCreate(mode: 'AI' | 'MANUAL') {
    setError('');
    setBusyMode(mode);
    try {
      const budget = effectiveBudget();
      const customStay =
        stayMode === 'CUSTOM' && customStayName.trim()
          ? {
              name: customStayName.trim(),
              address: customStayAddress.trim() || destination.name,
              price_per_night_vnd: Math.max(150_000, Number(customStayPrice.replace(/[^\d]/g, '')) || 650_000),
            }
          : null;

      let trip: TripDetailV3;
      if (mode === 'AI') {
        trip = await generateTripV3({
          destination_id: destination.destination_id,
          destination_name: destination.name,
          destination_lat: destination.center_lat || destination.lat,
          destination_lng: destination.center_lng || destination.lng,
          start_date: startDate,
          end_date: endDate,
          arrival_time: arrivalTime,
          departure_time: departureTime,
          transport_mode: transport,
          travel_group: group,
          pace,
          interests,
          budget_vnd: budget,
          stay_place_id: stayMode === 'CATALOG' ? selectedStayId : null,
          custom_stay: customStay,
          include_road_trip_leg: isSelfDrive && includeRoadLeg,
        });
      } else {
        trip = await createManualTripV3({
          destination_id: destination.destination_id,
          destination_name: destination.name,
          destination_lat: destination.center_lat || destination.lat,
          destination_lng: destination.center_lng || destination.lng,
          start_date: startDate,
          end_date: endDate,
          arrival_time: arrivalTime,
          departure_time: departureTime,
          transport_mode: transport,
          travel_group: group,
          budget_vnd: budget,
          stay_place_id: stayMode === 'CATALOG' ? selectedStayId : null,
        });
      }
      setActiveTrip(trip);
      void refreshTrips(trip.trip_id);
      onCreated(trip);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Chưa thể tạo chuyến đi. Vui lòng thử lại.');
    } finally {
      setBusyMode(null);
    }
  }

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={[styles.backdrop, { backgroundColor: theme.scrim }]}>
        <View style={[styles.sheet, { backgroundColor: theme.bg, borderColor: theme.border }]}>
          <View style={[styles.handle, { backgroundColor: theme.borderStrong }]} />

          {/* Header */}
          <View style={styles.header}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.stepTag, { color: theme.primary }]}>
                BƯỚC {step} / 2 · {step === 1 ? 'THÔNG TIN CHUYẾN ĐI' : 'PHONG CÁCH & NGÂN SÁCH'}
              </Text>
              <Text accessibilityRole="header" style={[styles.title, { color: theme.ink }]}>
                Tạo chuyến đi mới
              </Text>
            </View>
            <Pressable
              onPress={onClose}
              accessibilityRole="button"
              accessibilityLabel="Đóng tạo chuyến đi"
              style={[styles.closeBtn, { backgroundColor: theme.surface, borderColor: theme.border }]}
            >
              <AppIcon name="close" size={18} color={theme.ink} weight="bold" />
            </Pressable>
          </View>

          {/* Progress bar */}
          <View style={[styles.progressTrack, { backgroundColor: theme.surfaceMuted }]}>
            <View
              style={[
                styles.progressFill,
                { backgroundColor: theme.primary, width: step === 1 ? '50%' : '100%' },
              ]}
            />
          </View>

          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.body}>
            {step === 1 ? (
              <>
                {/* Destination */}
                <View style={styles.fieldGroup}>
                  <Text style={[styles.label, { color: theme.ink }]}>Điểm đến</Text>
                  <Pressable
                    onPress={() => setDestPickerOpen(true)}
                    style={[styles.pickerRow, { backgroundColor: theme.surface, borderColor: theme.border }]}
                  >
                    <View style={[styles.iconBox, { backgroundColor: theme.primarySoft }]}>
                      <AppIcon name="pin" size={18} color={theme.primary} weight="duotone" />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.pickerMain, { color: theme.ink }]}>{destination.name}</Text>
                      <Text style={[styles.pickerSub, { color: theme.muted }]} numberOfLines={1}>
                        {[destination.region, destination.country].filter(Boolean).join(', ')}
                      </Text>
                    </View>
                    <Text style={[styles.changeLink, { color: theme.primary }]}>Đổi</Text>
                  </Pressable>
                </View>

                {/* Duration & Start Date */}
                <View style={styles.fieldGroup}>
                  <View style={styles.labelRow}>
                    <Text style={[styles.label, { color: theme.ink }]}>Thời gian ({numDays} ngày)</Text>
                    <Text style={[styles.dateRangeBadge, { color: theme.primary }]}>
                      {startDate} → {endDate}
                    </Text>
                  </View>
                  <View style={styles.chipRow}>
                    {DURATION_PRESETS.map(d => {
                      const active = numDays === d;
                      return (
                        <Pressable
                          key={d}
                          onPress={() => setNumDays(d)}
                          style={[
                            styles.chip,
                            {
                              backgroundColor: active ? theme.primary : theme.surface,
                              borderColor: active ? theme.primary : theme.border,
                            },
                          ]}
                        >
                          <Text style={[styles.chipText, { color: active ? theme.onPrimary : theme.ink }]}>
                            {d}N{Math.max(0, d - 1)}Đ
                          </Text>
                        </Pressable>
                      );
                    })}
                    <View style={[styles.stepper, { backgroundColor: theme.surface, borderColor: theme.border }]}>
                      <Pressable
                        onPress={() => setNumDays(v => Math.max(1, v - 1))}
                        style={styles.stepBtn}
                        accessibilityLabel="Giảm số ngày"
                      >
                        <Text style={[styles.stepBtnText, { color: theme.ink }]}>−</Text>
                      </Pressable>
                      <Text style={[styles.stepVal, { color: theme.ink }]}>{numDays}d</Text>
                      <Pressable
                        onPress={() => setNumDays(v => Math.min(14, v + 1))}
                        style={styles.stepBtn}
                        accessibilityLabel="Tăng số ngày"
                      >
                        <Text style={[styles.stepBtnText, { color: theme.ink }]}>+</Text>
                      </Pressable>
                    </View>
                  </View>

                  <View style={styles.twoCol}>
                    <View style={{ flex: 1, gap: 4 }}>
                      <Text style={[styles.miniLabel, { color: theme.muted }]}>Ngày đi (YYYY-MM-DD)</Text>
                      <TextInput
                        value={startDate}
                        onChangeText={setStartDate}
                        placeholder="2026-12-10"
                        placeholderTextColor={theme.muted}
                        style={[styles.textInput, { backgroundColor: theme.surface, borderColor: theme.border, color: theme.ink }]}
                      />
                    </View>
                    <View style={{ flex: 1, gap: 4 }}>
                      <Text style={[styles.miniLabel, { color: theme.muted }]}>Giờ đến / Giờ về</Text>
                      <View style={{ flexDirection: 'row', gap: 6 }}>
                        <TextInput
                          value={arrivalTime}
                          onChangeText={setArrivalTime}
                          placeholder="10:00"
                          placeholderTextColor={theme.muted}
                          style={[styles.textInput, { flex: 1, backgroundColor: theme.surface, borderColor: theme.border, color: theme.ink, textAlign: 'center' }]}
                        />
                        <TextInput
                          value={departureTime}
                          onChangeText={setDepartureTime}
                          placeholder="16:00"
                          placeholderTextColor={theme.muted}
                          style={[styles.textInput, { flex: 1, backgroundColor: theme.surface, borderColor: theme.border, color: theme.ink, textAlign: 'center' }]}
                        />
                      </View>
                    </View>
                  </View>
                </View>

                {/* Transport Mode */}
                <View style={styles.fieldGroup}>
                  <Text style={[styles.label, { color: theme.ink }]}>Phương tiện di chuyển</Text>
                  <View style={styles.grid3}>
                    {TRANSPORT_OPTIONS.map(opt => {
                      const active = transport === opt.id;
                      return (
                        <Pressable
                          key={opt.id}
                          onPress={() => setTransport(opt.id)}
                          style={[
                            styles.tile,
                            {
                              backgroundColor: active ? theme.primarySoft : theme.surface,
                              borderColor: active ? theme.primary : theme.border,
                            },
                          ]}
                        >
                          <AppIcon
                            name={opt.icon}
                            size={18}
                            color={active ? theme.primary : theme.muted}
                            weight={active ? 'duotone' : 'regular'}
                          />
                          <Text
                            numberOfLines={1}
                            style={[
                              styles.tileText,
                              { color: active ? theme.primary : theme.ink },
                            ]}
                          >
                            {TRANSPORT_LABELS[opt.id]}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>

                {/* Travel Group */}
                <View style={styles.fieldGroup}>
                  <Text style={[styles.label, { color: theme.ink }]}>Đi cùng ai</Text>
                  <View style={styles.chipRow}>
                    {GROUP_OPTIONS.map(g => {
                      const active = group === g;
                      return (
                        <Pressable
                          key={g}
                          onPress={() => setGroup(g)}
                          style={[
                            styles.chip,
                            {
                              backgroundColor: active ? theme.primary : theme.surface,
                              borderColor: active ? theme.primary : theme.border,
                            },
                          ]}
                        >
                          <Text style={[styles.chipText, { color: active ? theme.onPrimary : theme.ink }]}>
                            {GROUP_LABELS[g]}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>

                {isSelfDrive && (
                  <Pressable
                    onPress={() => setIncludeRoadLeg(v => !v)}
                    style={[
                      styles.toggleRow,
                      { backgroundColor: theme.surface, borderColor: theme.border },
                    ]}
                  >
                    <AppIcon
                      name={includeRoadLeg ? 'checkSquare' : 'square'}
                      size={20}
                      color={includeRoadLeg ? theme.primary : theme.muted}
                      weight={includeRoadLeg ? 'fill' : 'regular'}
                    />
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.toggleTitle, { color: theme.ink }]}>
                        Thêm ghi chú chặng tự lái đường dài
                      </Text>
                      <Text style={[styles.toggleSub, { color: theme.muted }]}>
                        Bật nếu bạn tự lái từ thành phố khác đến {destination.name}
                      </Text>
                    </View>
                  </Pressable>
                )}

                <ActionButton
                  label="Tiếp tục: Phong cách & Ngân sách"
                  icon="arrowRight"
                  onPress={() => setStep(2)}
                />
              </>
            ) : (
              <>
                {/* Pace */}
                <View style={styles.fieldGroup}>
                  <Text style={[styles.label, { color: theme.ink }]}>Nhịp độ chuyến đi</Text>
                  <View style={{ gap: 8 }}>
                    {PACE_OPTIONS.map(p => {
                      const active = pace === p;
                      return (
                        <Pressable
                          key={p}
                          onPress={() => setPace(p)}
                          style={[
                            styles.paceCard,
                            {
                              backgroundColor: active ? theme.primarySoft : theme.surface,
                              borderColor: active ? theme.primary : theme.border,
                            },
                          ]}
                        >
                          <View style={{ flex: 1 }}>
                            <Text style={[styles.paceTitle, { color: active ? theme.primary : theme.ink }]}>
                              {PACE_LABELS[p].label}
                            </Text>
                            <Text style={[styles.paceDesc, { color: theme.muted }]}>
                              {PACE_LABELS[p].desc}
                            </Text>
                          </View>
                          {active && <AppIcon name="checkCircle" size={20} color={theme.primary} weight="fill" />}
                        </Pressable>
                      );
                    })}
                  </View>
                </View>

                {/* Interests */}
                <View style={styles.fieldGroup}>
                  <Text style={[styles.label, { color: theme.ink }]}>Sở thích ưu tiên</Text>
                  <View style={styles.chipRow}>
                    {INTEREST_OPTIONS.map(item => {
                      const active = interests.includes(item.id);
                      return (
                        <Pressable
                          key={item.id}
                          onPress={() => toggleInterest(item.id)}
                          style={[
                            styles.chip,
                            {
                              backgroundColor: active ? theme.primarySoft : theme.surface,
                              borderColor: active ? theme.primary : theme.border,
                            },
                          ]}
                        >
                          <Text style={[styles.chipText, { color: active ? theme.primary : theme.ink }]}>
                            {item.label}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>

                {/* Budget */}
                <View style={styles.fieldGroup}>
                  <View style={styles.labelRow}>
                    <Text style={[styles.label, { color: theme.ink }]}>Ngân sách dự kiến</Text>
                    <Text style={[styles.dateRangeBadge, { color: theme.primary }]}>
                      {formatCompactVnd(effectiveBudget())}
                    </Text>
                  </View>
                  <View style={styles.chipRow}>
                    {BUDGET_PRESETS.map(b => {
                      const active = !customBudgetText && budgetVnd === b;
                      return (
                        <Pressable
                          key={b}
                          onPress={() => {
                            setBudgetVnd(b);
                            setCustomBudgetText('');
                          }}
                          style={[
                            styles.chip,
                            {
                              backgroundColor: active ? theme.primary : theme.surface,
                              borderColor: active ? theme.primary : theme.border,
                            },
                          ]}
                        >
                          <Text style={[styles.chipText, { color: active ? theme.onPrimary : theme.ink }]}>
                            {formatCompactVnd(b)}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                  <TextInput
                    value={customBudgetText}
                    onChangeText={setCustomBudgetText}
                    keyboardType="numeric"
                    placeholder="Hoặc nhập ngân sách khác (VNĐ, vd: 6000000)"
                    placeholderTextColor={theme.muted}
                    style={[styles.textInput, { backgroundColor: theme.surface, borderColor: theme.border, color: theme.ink }]}
                  />
                </View>

                {/* Stay Picker */}
                <View style={styles.fieldGroup}>
                  <Text style={[styles.label, { color: theme.ink }]}>Chỗ ở / Lưu trú</Text>
                  <View style={styles.chipRow}>
                    {(
                      [
                        { id: 'AI', label: 'AI tự chọn hợp ngân sách' },
                        { id: 'CATALOG', label: 'Chọn từ danh sách' },
                        { id: 'CUSTOM', label: 'Tôi đã đặt riêng' },
                      ] as const
                    ).map(opt => {
                      const active = stayMode === opt.id;
                      return (
                        <Pressable
                          key={opt.id}
                          onPress={() => setStayMode(opt.id)}
                          style={[
                            styles.chip,
                            {
                              backgroundColor: active ? theme.primary : theme.surface,
                              borderColor: active ? theme.primary : theme.border,
                            },
                          ]}
                        >
                          <Text style={[styles.chipText, { color: active ? theme.onPrimary : theme.ink }]}>
                            {opt.label}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>

                  {stayMode === 'CATALOG' && (
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingTop: 4 }}>
                      {stayCatalog.map(st => {
                        const active = selectedStayId === st.place_id;
                        return (
                          <Pressable
                            key={st.place_id}
                            onPress={() => setSelectedStayId(st.place_id)}
                            style={[
                              styles.stayPillCard,
                              {
                                backgroundColor: active ? theme.primarySoft : theme.surface,
                                borderColor: active ? theme.primary : theme.border,
                              },
                            ]}
                          >
                            <Text numberOfLines={1} style={[styles.stayPillName, { color: theme.ink }]}>
                              {st.name}
                            </Text>
                            <Text style={[styles.stayPillPrice, { color: theme.primary }]}>
                              {formatCompactVnd(st.price_min_vnd)}/đêm · ★ {st.rating.toFixed(1)}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </ScrollView>
                  )}

                  {stayMode === 'CUSTOM' && (
                    <View style={{ gap: 8, paddingTop: 4 }}>
                      <TextInput
                        value={customStayName}
                        onChangeText={setCustomStayName}
                        placeholder="Tên khách sạn / Homestay đã đặt"
                        placeholderTextColor={theme.muted}
                        style={[styles.textInput, { backgroundColor: theme.surface, borderColor: theme.border, color: theme.ink }]}
                      />
                      <View style={styles.twoCol}>
                        <TextInput
                          value={customStayAddress}
                          onChangeText={setCustomStayAddress}
                          placeholder="Địa chỉ (không bắt buộc)"
                          placeholderTextColor={theme.muted}
                          style={[styles.textInput, { flex: 1.4, backgroundColor: theme.surface, borderColor: theme.border, color: theme.ink }]}
                        />
                        <TextInput
                          value={customStayPrice}
                          onChangeText={setCustomStayPrice}
                          keyboardType="numeric"
                          placeholder="Giá/đêm (VNĐ)"
                          placeholderTextColor={theme.muted}
                          style={[styles.textInput, { flex: 1, backgroundColor: theme.surface, borderColor: theme.border, color: theme.ink }]}
                        />
                      </View>
                    </View>
                  )}
                </View>

                {!!error && (
                  <View style={[styles.errBox, { backgroundColor: theme.dangerSoft, borderColor: theme.dangerBorder }]}>
                    <AppIcon name="warning" size={16} color={theme.danger} weight="duotone" />
                    <Text style={[styles.errText, { color: theme.danger }]}>{error}</Text>
                  </View>
                )}

                <View style={styles.ctaStack}>
                  <ActionButton
                    label={busyMode === 'AI' ? 'Đang lập lịch tối ưu tuyến...' : 'Tạo lịch trình thông minh với AI'}
                    icon="sparkle"
                    variant="primary"
                    loading={busyMode === 'AI'}
                    disabled={busyMode !== null}
                    onPress={() => void handleCreate('AI')}
                  />
                  <ActionButton
                    label={busyMode === 'MANUAL' ? 'Đang khởi tạo...' : 'Tạo chuyến đi trống để tự xếp'}
                    icon="calendar"
                    variant="secondary"
                    loading={busyMode === 'MANUAL'}
                    disabled={busyMode !== null}
                    onPress={() => void handleCreate('MANUAL')}
                  />
                  <Pressable onPress={() => setStep(1)} style={styles.backBtn}>
                    <AppIcon name="arrowLeft" size={15} color={theme.muted} weight="bold" />
                    <Text style={[styles.backBtnText, { color: theme.muted }]}>Quay lại Bước 1</Text>
                  </Pressable>
                </View>
              </>
            )}
          </ScrollView>
        </View>
      </View>

      <DestinationPickerModal
        visible={destPickerOpen}
        selectedId={destination.destination_id}
        onSelect={d => setDestination(d)}
        onClose={() => setDestPickerOpen(false)}
      />
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  sheet: {
    borderTopLeftRadius: radius.xxl,
    borderTopRightRadius: radius.xxl,
    borderTopWidth: 1,
    maxHeight: '92%',
    paddingHorizontal: spacing.md,
    paddingTop: 10,
    paddingBottom: 24,
    width: '100%',
    maxWidth: 660,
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
  stepTag: {
    fontSize: 11,
    fontFamily: fonts.monoBold,
    letterSpacing: 0.4,
  },
  title: {
    fontSize: 21,
    fontFamily: fonts.sansBold,
    letterSpacing: -0.3,
  },
  closeBtn: {
    width: 40,
    height: 40,
    borderRadius: radius.pill,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  progressTrack: {
    height: 4,
    borderRadius: 2,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: 2,
  },
  body: {
    gap: 16,
    paddingBottom: 20,
  },
  fieldGroup: {
    gap: 8,
  },
  labelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  label: {
    fontSize: 14,
    fontFamily: fonts.sansBold,
  },
  miniLabel: {
    fontSize: 11.5,
    fontFamily: fonts.sansSemiBold,
  },
  dateRangeBadge: {
    fontSize: 12,
    fontFamily: fonts.monoBold,
  },
  pickerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderRadius: radius.md,
    borderWidth: 1,
  },
  iconBox: {
    width: 38,
    height: 38,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pickerMain: {
    fontSize: 15,
    fontFamily: fonts.sansBold,
  },
  pickerSub: {
    fontSize: 12,
    fontFamily: fonts.sans,
  },
  changeLink: {
    fontSize: 13,
    fontFamily: fonts.sansBold,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    alignItems: 'center',
  },
  chip: {
    minHeight: 36,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: radius.pill,
    borderWidth: 1,
    justifyContent: 'center',
  },
  chipText: {
    fontSize: 12.5,
    fontFamily: fonts.sansSemiBold,
  },
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: radius.pill,
    borderWidth: 1,
    height: 36,
    overflow: 'hidden',
  },
  stepBtn: {
    width: 32,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepBtnText: {
    fontSize: 16,
    fontFamily: fonts.sansBold,
  },
  stepVal: {
    fontSize: 12.5,
    fontFamily: fonts.monoBold,
    paddingHorizontal: 4,
  },
  twoCol: {
    flexDirection: 'row',
    gap: 10,
  },
  textInput: {
    minHeight: 44,
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: 12,
    fontSize: 14,
    fontFamily: fonts.sans,
  },
  grid3: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  tile: {
    width: '31%',
    flexGrow: 1,
    minHeight: 62,
    paddingHorizontal: 8,
    paddingVertical: 10,
    borderRadius: radius.md,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
  },
  tileText: {
    fontSize: 12,
    fontFamily: fonts.sansSemiBold,
    textAlign: 'center',
  },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: radius.md,
    borderWidth: 1,
  },
  toggleTitle: {
    fontSize: 13.5,
    fontFamily: fonts.sansBold,
  },
  toggleSub: {
    fontSize: 12,
    fontFamily: fonts.sans,
  },
  paceCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: radius.md,
    borderWidth: 1,
  },
  paceTitle: {
    fontSize: 14,
    fontFamily: fonts.sansBold,
  },
  paceDesc: {
    fontSize: 12,
    fontFamily: fonts.sans,
  },
  stayPillCard: {
    width: 190,
    padding: 10,
    borderRadius: radius.md,
    borderWidth: 1,
    gap: 3,
  },
  stayPillName: {
    fontSize: 13,
    fontFamily: fonts.sansBold,
  },
  stayPillPrice: {
    fontSize: 11.5,
    fontFamily: fonts.monoBold,
  },
  errBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 11,
    borderRadius: radius.md,
    borderWidth: 1,
  },
  errText: {
    flex: 1,
    fontSize: 13,
    fontFamily: fonts.sansSemiBold,
  },
  ctaStack: {
    gap: 10,
    marginTop: 4,
  },
  backBtn: {
    minHeight: 40,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  backBtnText: {
    fontSize: 13.5,
    fontFamily: fonts.sansSemiBold,
  },
});
