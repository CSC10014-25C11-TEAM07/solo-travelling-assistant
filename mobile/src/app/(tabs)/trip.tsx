import * as Location from 'expo-location';
import { router, useIsFocused } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Linking,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { LiveJourneyMap } from '@/components/map/LiveJourneyMap';
import type { MapRenderMarker } from '@/components/map/leaflet-html';
import { EditItemSheet } from '@/components/travel/EditItemSheet';
import { RenameTripModal, type RenameTripTarget } from '@/components/travel/RenameTripModal';
import { SmartAddStopModal } from '@/components/travel/SmartAddStopModal';
import { SmartReplanSheet } from '@/components/travel/SmartReplanSheet';
import { TripCompletionModal } from '@/components/travel/TripCompletionModal';
import { TripWizardModal } from '@/components/travel/TripWizardModal';
import { VerifiedCheckinModal } from '@/components/travel/VerifiedCheckinModal';
import { AppIcon } from '@/components/ui/AppIcon';
import { SpringPressable } from '@/components/ui/MotionPrimitives';
import { ActionButton, WeatherConditionIcon } from '@/components/ui/travel-primitives';
import { useTravel } from '@/features/travel/context';
import { useDesktopLayout } from '@/hooks/use-desktop-layout';
import {
  addBookingV3,
  addChecklistV3,
  addExpenseV3,
  addItemToDayV3,
  BOOKING_TYPE_LABELS,
  deleteBookingV3,
  deleteChecklistV3,
  deleteExpenseV3,
  deleteTripV3,
  EXPENSE_CAT_LABELS,
  fetchDayRouteMapV3,
  fetchNearbyEssentialsV3,
  fetchPlaceDetailV3,
  formatCompactVnd,
  formatCurrencyVnd,
  GROUP_LABELS,
  optimizeDayRouteV3,
  reorderDayV3,
  syncOfflineCheckinsV3,
  toggleChecklistV3,
  TRANSPORT_LABELS,
  type BookingTypeV3,
  type DayRouteMapV3,
  type ExpenseCategoryV3,
  type PlaceV3,
  type TripItemV3,
} from '@/services/travel-api';
import { useAppTheme } from '@/theme/ThemeProvider';
import { fonts, getCategoryMeta, radius, spacing, surfaceMetrics } from '@/theme/highland';
import {
  buildLinearItinerary,
  buildTransitConnectorMeta,
  computeInterStopGapMinutes,
  formatDurationBadge,
} from '@/utils/itinerary-groups';
import {
  flushOfflineCheckinQueue,
  listOfflineCheckins,
} from '@/utils/offline-checkin-queue';
import {
  computeTripCompletionReadiness,
  getCheckinMethodMeta,
  getVerificationTierMeta,
} from '@/utils/trip-completion';

type WorkspaceTab = 'ITINERARY' | 'MAP' | 'PREP' | 'BUDGET';

type TripEssentialKind = 'HOSPITAL' | 'EV_CHARGING' | 'REPAIR' | 'REST_STOP';

const ESSENTIAL_BUTTONS: { id: TripEssentialKind; label: string }[] = [
  { id: 'EV_CHARGING', label: 'Trạm sạc điện' },
  { id: 'REST_STOP', label: 'Điểm nghỉ' },
  { id: 'REPAIR', label: 'Sửa xe' },
  { id: 'HOSPITAL', label: 'Cơ sở y tế' },
];

export default function TripWorkspaceScreen() {
  const isFocused = useIsFocused();
  const { theme } = useAppTheme();
  const { isDesktop, contentMaxWidth, floatingDockClearance } = useDesktopLayout();
  const {
    trips,
    activeTrip,
    hydrated,
    loading: travelLoading,
    loadError,
    setActiveTrip,
    selectTrip,
    renameTrip,
    refreshAll,
    refreshTrips,
    refreshPassport,
    activeDestination,
  } = useTravel();

  const [tab, setTab] = useState<WorkspaceTab>('ITINERARY');
  const [selectedDay, setSelectedDay] = useState(1);
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [wizardOpen, setWizardOpen] = useState(false);
  const [replanOpen, setReplanOpen] = useState(false);
  const [revisitItemId, setRevisitItemId] = useState<string | null>(null);
  const [editingItem, setEditingItem] = useState<TripItemV3 | null>(null);
  const [checkinItem, setCheckinItem] = useState<TripItemV3 | null>(null);
  const [completionOpen, setCompletionOpen] = useState(false);
  const [offlineQueueCount, setOfflineQueueCount] = useState(0);
  const [renamingTrip, setRenamingTrip] = useState<RenameTripTarget | null>(null);
  const [quickAddOpen, setQuickAddOpen] = useState(false);

  // Map tab state
  const [dayMap, setDayMap] = useState<DayRouteMapV3 | null>(null);
  const [loadedMapKey, setLoadedMapKey] = useState<string>('');
  const [selectedMarkerId, setSelectedMarkerId] = useState<string | null>(null);
  const [userGps, setUserGps] = useState<{ lat: number; lng: number } | null>(null);
  const [essentials, setEssentials] = useState<PlaceV3[]>([]);
  const [activeEssentialKind, setActiveEssentialKind] = useState<TripEssentialKind | null>(null);
  const [chosenPoint, setChosenPoint] = useState<{ lat: number; lng: number } | null>(null);
  const [pickingPoint, setPickingPoint] = useState(false);
  const [essentialLoading, setEssentialLoading] = useState(false);
  const [essentialError, setEssentialError] = useState('');
  const searchSequence = useRef(0);
  const clearEssentials = () => {
    searchSequence.current += 1;
    setActiveEssentialKind(null);
    setEssentials([]);
    setEssentialLoading(false);
    setEssentialError('');
  };

  // Prep & Bookings form state
  const [bookingFormOpen, setBookingFormOpen] = useState(false);
  const [bookingType, setBookingType] = useState<BookingTypeV3>('FLIGHT');
  const [bookingTitle, setBookingTitle] = useState('');
  const [bookingCode, setBookingCode] = useState('');
  const [bookingProvider, setBookingProvider] = useState('');
  const [bookingCost, setBookingCost] = useState('');
  const [newChecklistText, setNewChecklistText] = useState('');

  // Budget form state
  const [expenseCategory, setExpenseCategory] = useState<ExpenseCategoryV3>('FOOD');
  const [expenseTitle, setExpenseTitle] = useState('');
  const [expenseAmount, setExpenseAmount] = useState('');

  const [busyAction, setBusyAction] = useState(false);
  const [optimizingRoute, setOptimizingRoute] = useState(false);
  const [toast, setToast] = useState('');

  function showToast(msg: string) {
    setToast(msg);
    setTimeout(() => setToast(prev => (prev === msg ? '' : prev)), 3600);
  }

  const effectiveDay =
    activeTrip && selectedDay <= activeTrip.days.length ? selectedDay : 1;

  const currentDay = useMemo(
    () => activeTrip?.days.find(d => d.day_number === effectiveDay) ?? activeTrip?.days[0] ?? null,
    [activeTrip, effectiveDay]
  );

  const linearDay = useMemo(
    () => buildLinearItinerary(currentDay?.items ?? []),
    [currentDay]
  );

  const completionReadiness = useMemo(
    () => computeTripCompletionReadiness(activeTrip),
    [activeTrip]
  );

  const activeTripId = activeTrip?.trip_id ?? null;

  // Auto-flush offline GPS check-in queue when returning to the trip screen with signal
  useEffect(() => {
    if (!isFocused || !activeTripId) return;
    let active = true;
    listOfflineCheckins(activeTripId)
      .then(pending => {
        if (!active) return;
        setOfflineQueueCount(pending.length);
        if (pending.length === 0) return;
        return flushOfflineCheckinQueue(activeTripId, async (tid, entries) => {
          const res = await syncOfflineCheckinsV3(tid, entries);
          return { synced_count: res.synced_count, results: res.results, data: res.trip };
        }).then(flushed => {
          if (!active || !flushed) return;
          setOfflineQueueCount(flushed.remainingCount);
          if (flushed.syncedCount > 0 && flushed.response) {
            setActiveTrip(flushed.response);
            showToast(`Đã đồng bộ ${flushed.syncedCount} lượt check-in ngoại tuyến.`);
          }
        });
      })
      .catch(() => null);
    return () => {
      active = false;
    };
  }, [isFocused, activeTripId, setActiveTrip]);

  const mapKey = activeTrip && tab === 'MAP' ? `${activeTrip.trip_id}:${effectiveDay}` : '';
  const loadingMap = Boolean(mapKey) && loadedMapKey !== mapKey;

  useEffect(() => {
    if (!activeTrip || tab !== 'MAP') return;
    let active = true;
    const key = `${activeTrip.trip_id}:${effectiveDay}`;
    fetchDayRouteMapV3(activeTrip.trip_id, effectiveDay)
      .then(res => {
        if (!active) return;
        setDayMap(res);
        setSelectedMarkerId(null);
        setLoadedMapKey(key);
      })
      .catch(() => {
        if (!active) return;
        setDayMap(null);
        setLoadedMapKey(key);
      });
    return () => {
      active = false;
    };
  }, [activeTrip, effectiveDay, tab]);

  async function handleOptimizeRoute() {
    if (!activeTrip || !currentDay) return;
    setBusyAction(true);
    setOptimizingRoute(true);
    try {
      const result = await optimizeDayRouteV3(activeTrip.trip_id, currentDay.day_number);
      setActiveTrip(result.trip);
      showToast(result.optimization_note ?? `Đã tối ưu thứ tự di chuyển cho Ngày ${currentDay.day_number}.`);
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Chưa thể tối ưu tuyến.');
    } finally {
      setOptimizingRoute(false);
      setBusyAction(false);
    }
  }

  function handleToggleVisited(item: TripItemV3) {
    if (!activeTrip) return;
    setCheckinItem(item);
  }

  async function handleMoveOrder(index: number, direction: -1 | 1) {
    if (!activeTrip || !currentDay) return;
    const ids = currentDay.items.map(i => i.item_id);
    const target = index + direction;
    if (target < 0 || target >= ids.length) return;
    [ids[index], ids[target]] = [ids[target], ids[index]];
    setBusyAction(true);
    try {
      const updated = await reorderDayV3(activeTrip.trip_id, currentDay.day_number, ids);
      setActiveTrip(updated);
    } catch {
      showToast('Chưa đổi được thứ tự điểm.');
    } finally {
      setBusyAction(false);
    }
  }

  async function handleRevisit(item: TripItemV3, day: number) {
    if (!activeTrip || !item.place_id || busyAction) return;
    setBusyAction(true);
    try {
      const { place } = await fetchPlaceDetailV3(item.place_id);
      const { trip } = await addItemToDayV3(activeTrip.trip_id, day, { place_id: place.place_id, place_snapshot: place });
      setActiveTrip(trip);
      setSelectedDay(day);
      setRevisitItemId(null);
      showToast('Đã thêm điểm ghé lại vào Ngày ' + day + '.');
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Chưa thêm được điểm ghé lại.');
    } finally {
      setBusyAction(false);
    }
  }

  async function handleLocateUser() {
    try {
      const perm = await Location.requestForegroundPermissionsAsync();
      if (perm.status !== 'granted') {
        showToast('Cần cấp quyền vị trí để hiển thị GPS của bạn.');
        return;
      }
      const pos = await Location.getCurrentPositionAsync({});
      setUserGps({ lat: pos.coords.latitude, lng: pos.coords.longitude });
      setChosenPoint(null);
      clearEssentials();
      showToast('Đã cập nhật vị trí của bạn.');
    } catch {
      showToast('Chưa lấy được vị trí GPS từ thiết bị.');
    }
  }

  async function handleSearchEssential(kind: TripEssentialKind) {
    if (!activeTrip) return;
    if (activeEssentialKind === kind) {
      clearEssentials();
      return;
    }
    const point = chosenPoint ?? userGps;
    if (!point) {
      setEssentialError('Hãy dùng GPS hoặc chọn một điểm trên bản đồ để tìm quanh đó.');
      setPickingPoint(true);
      return;
    }
    const sequence = ++searchSequence.current;
    setActiveEssentialKind(kind);
    setEssentials([]);
    setEssentialLoading(true);
    setEssentialError('');
    const search = (roadDistance: boolean) =>
      fetchNearbyEssentialsV3(point.lat, point.lng, kind, activeTrip.destination_id, roadDistance);
    try {
      const first = await search(false);
      if (sequence !== searchSequence.current) return;
      setEssentials(first.places);
      const routed = await search(true);
      if (sequence === searchSequence.current) setEssentials(routed.places);
    } catch {
      if (sequence === searchSequence.current) setEssentialError('Chưa cập nhật được tiện ích. Chạm vào nhóm để tắt rồi thử lại.');
    } finally {
      if (sequence === searchSequence.current) setEssentialLoading(false);
    }
  }

  async function handleAddBooking() {
    if (!activeTrip || !bookingTitle.trim()) return;
    setBusyAction(true);
    try {
      const updated = await addBookingV3(activeTrip.trip_id, {
        booking_type: bookingType,
        title: bookingTitle.trim(),
        provider_name: bookingProvider.trim(),
        confirmation_code: bookingCode.trim(),
        cost_vnd: Number(bookingCost.replace(/[^\d]/g, '')) || 0,
        status: 'CONFIRMED',
      });
      setActiveTrip(updated);
      setBookingTitle('');
      setBookingCode('');
      setBookingProvider('');
      setBookingCost('');
      setBookingFormOpen(false);
      showToast('Đã lưu thông tin đặt chỗ.');
    } catch {
      showToast('Chưa lưu được đặt chỗ.');
    } finally {
      setBusyAction(false);
    }
  }

  async function handleAddChecklist() {
    if (!activeTrip || !newChecklistText.trim()) return;
    try {
      const created = await addChecklistV3(activeTrip.trip_id, newChecklistText.trim(), 'OTHER');
      setActiveTrip({
        ...activeTrip,
        checklist: [...activeTrip.checklist, created],
      });
      setNewChecklistText('');
    } catch {
      showToast('Chưa thêm được mục chuẩn bị.');
    }
  }

  async function handleToggleCheck(itemId: string, current: boolean) {
    if (!activeTrip) return;
    setActiveTrip({
      ...activeTrip,
      checklist: activeTrip.checklist.map(c =>
        c.item_id === itemId ? { ...c, is_checked: !current } : c
      ),
    });
    try {
      await toggleChecklistV3(activeTrip.trip_id, itemId, !current);
    } catch {
      void refreshTrips(activeTrip.trip_id);
    }
  }

  async function handleAddExpense() {
    if (!activeTrip || !expenseTitle.trim()) return;
    const amount = Number(expenseAmount.replace(/[^\d]/g, ''));
    if (!amount || amount <= 0) {
      showToast('Hãy nhập số tiền hợp lệ.');
      return;
    }
    setBusyAction(true);
    try {
      const updated = await addExpenseV3(activeTrip.trip_id, {
        category: expenseCategory,
        title: expenseTitle.trim(),
        amount_vnd: amount,
        day_number: selectedDay,
      });
      setActiveTrip(updated);
      setExpenseTitle('');
      setExpenseAmount('');
      showToast(`Đã ghi nhận chi tiêu ${formatCurrencyVnd(amount)}.`);
    } catch {
      showToast('Chưa lưu được khoản chi.');
    } finally {
      setBusyAction(false);
    }
  }

  async function handleRenameTrip(tripId: string, newTitle: string) {
    const updated = await renameTrip(tripId, newTitle);
    showToast(`Đã đổi tên chuyến đi thành "${updated.title}".`);
  }

  async function handleDeleteTrip(tripId: string) {
    try {
      await deleteTripV3(tripId);
      setSwitcherOpen(false);
      await refreshTrips();
      showToast('Đã xóa chuyến đi.');
    } catch {
      showToast('Chưa xóa được chuyến đi.');
    }
  }

  const selectedRouteMarker = dayMap?.markers.find(marker => marker.id === selectedMarkerId);
  const mapMarkers: MapRenderMarker[] = useMemo(() => {
    const base: MapRenderMarker[] = (dayMap?.markers ?? []).map(m => ({
      id: m.id,
      name: m.name,
      lat: m.lat,
      lng: m.lng,
      category: m.category,
      order: m.order,
      status: m.status,
      subtitle: `${m.time} · ${m.address}`,
    }));
    const ess: MapRenderMarker[] = essentials.map(e => ({
      id: e.place_id,
      name: e.name,
      lat: e.lat,
      lng: e.lng,
      category: 'UTILITY',
      subtitle: e.address,
    }));
    return [...base, ...ess];
  }, [dayMap, essentials]);

  const catMap = getCategoryMeta(theme);

  if (!activeTrip) {
    if (!hydrated || travelLoading) {
      return (
        <SafeAreaView edges={['top']} style={[styles.screen, { backgroundColor: theme.bg }]}>
          <View style={styles.emptyHost}>
            <ActivityIndicator size="large" color={theme.primary} />
            <Text style={[styles.emptyHeading, { color: theme.ink, marginTop: 8 }]}>
              Đang đồng bộ hành trình...
            </Text>
            <Text style={[styles.emptySub, { color: theme.muted }]}>
              Đang tải dữ liệu chuyến đi và ngân sách mới nhất của bạn.
            </Text>
          </View>
        </SafeAreaView>
      );
    }

    if (loadError) {
      return (
        <SafeAreaView edges={['top']} style={[styles.screen, { backgroundColor: theme.bg }]}>
          <View style={styles.emptyHost}>
            <View style={[styles.emptyIconBox, { backgroundColor: theme.dangerSoft }]}>
              <AppIcon name="warning" size={38} color={theme.danger} weight="fill" />
            </View>
            <Text style={[styles.emptyHeading, { color: theme.ink }]}>
              Chưa đồng bộ được chuyến đi
            </Text>
            <Text style={[styles.emptySub, { color: theme.muted }]}>{loadError}</Text>
            <View style={{ width: '100%', maxWidth: 320, gap: 10, marginTop: 8 }}>
              <ActionButton
                label="Thử tải lại"
                icon="sparkle"
                onPress={() => void refreshAll()}
              />
            </View>
          </View>
        </SafeAreaView>
      );
    }

    return (
      <SafeAreaView edges={['top']} style={[styles.screen, { backgroundColor: theme.bg }]}>
        <View style={styles.emptyHost}>
          <View style={[styles.emptyIconBox, { backgroundColor: theme.primarySoft }]}>
            <AppIcon name="suitcase" size={40} color={theme.primary} weight="fill" />
          </View>
          <Text style={[styles.emptyHeading, { color: theme.ink }]}>
            Chưa có chuyến đi nào
          </Text>
          <Text style={[styles.emptySub, { color: theme.muted }]}>
            Tạo lịch trình thông minh theo ngày với giờ mở cửa thực tế và tuyến tối ưu, hoặc tự
            xếp hành trình cho riêng bạn.
          </Text>
          <View style={{ width: '100%', maxWidth: 320, gap: 10, marginTop: 8 }}>
            <ActionButton
              label="Tạo chuyến đi mới"
              icon="sparkle"
              onPress={() => setWizardOpen(true)}
            />
            <ActionButton
              label="Khám phá địa điểm trước"
              icon="compass"
              variant="secondary"
              onPress={() => router.push('/(tabs)')}
            />
          </View>
        </View>

        <TripWizardModal
          visible={wizardOpen}
          initialDestination={activeDestination}
          onClose={() => setWizardOpen(false)}
          onCreated={t => {
            setActiveTrip(t);
            setSelectedDay(1);
          }}
        />
      </SafeAreaView>
    );
  }

  const budget = activeTrip.budget_summary;
  const checkedCount = activeTrip.checklist.filter(c => c.is_checked).length;

  return (
    <SafeAreaView edges={['top']} style={[styles.screen, { backgroundColor: theme.bg }]}>
      {/* Sticky Trip Header */}
      <View style={[styles.header, { backgroundColor: theme.surface, borderBottomColor: theme.border }]}>
        <View style={[styles.headerTop, { maxWidth: contentMaxWidth }]}>
          <Pressable
            onPress={() => setSwitcherOpen(true)}
            style={styles.tripSwitcherBtn}
            accessibilityRole="button"
          >
            <View style={{ flex: 1 }}>
              <View style={styles.tripTitleRow}>
                <Text numberOfLines={1} style={[styles.headerTitle, { color: theme.ink }]}>
                  {activeTrip.title}
                </Text>
                <AppIcon name="caretDown" size={16} color={theme.ink} weight="bold" />
              </View>
              <Text numberOfLines={1} style={[styles.headerSub, { color: theme.muted }]}>
                {activeTrip.destination_name} · {activeTrip.start_date} → {activeTrip.end_date} ·{' '}
                {TRANSPORT_LABELS[activeTrip.transport_mode]} · {GROUP_LABELS[activeTrip.travel_group]}
              </Text>
            </View>
          </Pressable>

          <View style={styles.headerActions}>
            <Pressable
              onPress={() =>
                setRenamingTrip({
                  trip_id: activeTrip.trip_id,
                  title: activeTrip.title,
                  destination_name: activeTrip.destination_name,
                  start_date: activeTrip.start_date,
                  end_date: activeTrip.end_date,
                })
              }
              accessibilityRole="button"
              accessibilityLabel="Đổi tên chuyến đi"
              style={({ pressed }) => [
                styles.headerRenameBtn,
                {
                  backgroundColor: pressed ? theme.primary : theme.primarySoft,
                  borderColor: theme.primaryBorder,
                },
              ]}
            >
              {({ pressed }) => (
                <AppIcon
                  name="pencil"
                  size={15}
                  color={pressed ? '#FFFFFF' : theme.primary}
                  weight="fill"
                />
              )}
            </Pressable>

            <Pressable
              onPress={() => setWizardOpen(true)}
              style={[styles.createPill, { backgroundColor: theme.primary }]}
            >
              <AppIcon name="plus" size={14} color="#FFFFFF" weight="bold" />
              <Text style={styles.createPillText}>Mới</Text>
            </Pressable>
          </View>
        </View>

        {/* 4-Segment Flat Workspace Tabs */}
        <View
          style={[
            styles.segBar,
            {
              backgroundColor: theme.bg,
              borderColor: theme.border,
              maxWidth: isDesktop ? 560 : contentMaxWidth,
            },
          ]}
        >
          {(
            [
              { id: 'ITINERARY', label: 'Lịch trình' },
              { id: 'MAP', label: 'Bản đồ' },
              { id: 'PREP', label: 'Lưu trú & Đồ' },
              { id: 'BUDGET', label: 'Ngân sách' },
            ] as { id: WorkspaceTab; label: string }[]
          ).map(seg => {
            const active = tab === seg.id;
            return (
              <SpringPressable
                key={seg.id}
                variant="chip"
                onPress={() => setTab(seg.id)}
                style={[
                  styles.segBtn,
                  active && { backgroundColor: theme.primary, borderColor: theme.primary, borderWidth: 1 },
                ]}
              >
                <Text
                  numberOfLines={1}
                  style={[
                    styles.segLabel,
                    {
                      color: active ? '#FFFFFF' : theme.inkSecondary,
                      fontFamily: active ? fonts.sansBold : fonts.sansSemiBold,
                    },
                  ]}
                >
                  {seg.label}
                </Text>
              </SpringPressable>
            );
          })}
        </View>
      </View>

      {!!toast && (
        <View style={[styles.toastBar, { backgroundColor: theme.successSoft, borderColor: theme.successBorder }]}>
          <AppIcon name="checkCircle" size={16} color={theme.success} weight="fill" />
          <Text style={[styles.toastText, { color: theme.success }]}>{toast}</Text>
        </View>
      )}

      <ScrollView
        style={styles.mainScroll}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          styles.content,
          {
            maxWidth: contentMaxWidth,
            paddingBottom: floatingDockClearance,
            paddingHorizontal: isDesktop ? spacing.xl : spacing.md,
          },
        ]}
      >
        {/* Post-Trip Memory / Completion Smart Banner */}
        {completionReadiness.isCompleted ? (
          <View
            style={[
              styles.completionBanner,
              {
                backgroundColor: getVerificationTierMeta(activeTrip.completion?.verification_tier).softBg,
                borderColor: getVerificationTierMeta(activeTrip.completion?.verification_tier).border,
              },
            ]}
          >
            <View style={{ flex: 1, gap: 3 }}>
              <View style={styles.completionBannerTop}>
                <AppIcon
                  name="medal"
                  size={15}
                  color={getVerificationTierMeta(activeTrip.completion?.verification_tier).accent}
                  weight="fill"
                />
                <Text
                  style={[
                    styles.completionBannerTitle,
                    { color: getVerificationTierMeta(activeTrip.completion?.verification_tier).accent },
                  ]}
                >
                  Chuyến đi đã hoàn thành · {getVerificationTierMeta(activeTrip.completion?.verification_tier).shortBadge}
                </Text>
              </View>
              <Text style={[styles.completionBannerSub, { color: theme.inkSecondary }]}>
                {activeTrip.completion?.persona_title_vi
                  ? `${activeTrip.completion.persona_title_vi} · `
                  : ''}
                {completionReadiness.visitedCount}/{completionReadiness.totalMeaningful} điểm đã ghé
              </Text>
            </View>
            <Pressable
              onPress={() => router.push(`/trip-recap/${activeTrip.trip_id}` as never)}
              style={[styles.completionBannerBtn, { backgroundColor: theme.primary }]}
            >
              <Text style={styles.completionBannerBtnText}>Xem Nhật ký</Text>
            </Pressable>
          </View>
        ) : completionReadiness.shouldPromptCompletion ? (
          <View
            style={[
              styles.completionBanner,
              { backgroundColor: theme.primarySoft, borderColor: theme.primaryBorder },
            ]}
          >
            <View style={{ flex: 1, gap: 3 }}>
              <View style={styles.completionBannerTop}>
                <AppIcon name="sparkle" size={15} color={theme.primary} weight="fill" />
                <Text style={[styles.completionBannerTitle, { color: theme.primary }]}>
                  Sẵn sàng chốt chuyến đi & lưu vào Nhật ký?
                </Text>
              </View>
              <Text style={[styles.completionBannerSub, { color: theme.inkSecondary }]}>
                Bạn đã ghé {completionReadiness.visitedCount}/{completionReadiness.totalMeaningful} điểm dừng — chốt chuyến để lưu Nhật ký & nhận con dấu.
                {offlineQueueCount > 0 ? ` (${offlineQueueCount} đang chờ đồng bộ)` : ''}
              </Text>
            </View>
            <Pressable
              onPress={() => setCompletionOpen(true)}
              style={[styles.completionBannerBtn, { backgroundColor: theme.primary }]}
            >
              <Text style={styles.completionBannerBtnText}>Chốt chuyến</Text>
            </Pressable>
          </View>
        ) : null}

        {/* Day Selector shared by Itinerary & Map */}
        {(tab === 'ITINERARY' || tab === 'MAP') && (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.dayRow}>
            {activeTrip.days.map(d => {
              const active = d.day_number === selectedDay;
              return (
                <SpringPressable
                  key={d.day_id}
                  variant="chip"
                  onPress={() => setSelectedDay(d.day_number)}
                  style={[
                    styles.dayPill,
                    {
                      backgroundColor: active ? theme.primary : theme.surface,
                      borderColor: active ? theme.primary : theme.border,
                    },
                  ]}
                >
                  <Text style={[styles.dayPillTitle, { color: active ? theme.onPrimary : theme.ink }]}>
                    Ngày {d.day_number}
                  </Text>
                  <Text
                    style={[
                      styles.dayPillSub,
                      { color: active ? 'rgba(255,255,255,0.85)' : theme.muted },
                    ]}
                  >
                    {d.date.slice(5)} · {d.items.length} điểm
                  </Text>
                </SpringPressable>
              );
            })}
          </ScrollView>
        )}

        {/* ==================== TAB 1: ITINERARY ==================== */}
        {tab === 'ITINERARY' && currentDay && (
          <Animated.View key={currentDay.day_id} entering={FadeIn.duration(170)} style={{ gap: 18 }}>
            {/* Day Summary & Action Bar */}
            <View style={[styles.daySummaryCard, { backgroundColor: theme.surface, borderColor: theme.border }]}>
              <View style={styles.daySummaryTop}>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={[styles.dayTitle, { color: theme.ink }]}>{currentDay.title}</Text>
                  <Text style={[styles.dayMeta, { color: theme.muted }]}>
                    {currentDay.date}
                    {currentDay.zone_label ? ` · ${currentDay.zone_label}` : ''}
                    {currentDay.total_distance_km ? ` · ~${currentDay.total_distance_km} km` : ''}
                  </Text>
                </View>
                {currentDay.weather && (
                  <View style={[styles.dayWeatherPill, { backgroundColor: theme.bg }]}>
                    <WeatherConditionIcon
                      rawIcon={currentDay.weather.icon_code}
                      rainProbPct={currentDay.weather.rain_prob_pct}
                      size={18}
                    />
                    <Text style={[styles.dayWeatherText, { color: theme.ink }]}>
                      {Math.round(currentDay.weather.temp_min_c)}°–{Math.round(currentDay.weather.temp_max_c)}°
                    </Text>
                  </View>
                )}
              </View>

              {!!currentDay.notes && <Text style={[styles.dayMeta, { color: theme.muted }]}>{currentDay.notes}</Text>}
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.actionRow}>
                <SpringPressable
                  variant="chip"
                  onPress={() => void handleOptimizeRoute()}
                  disabled={busyAction}
                  style={[styles.dayActionBtn, { backgroundColor: theme.primarySoft, borderColor: theme.primaryBorder }]}
                >
                  {optimizingRoute ? (
                    <ActivityIndicator size="small" color={theme.primary} />
                  ) : (
                    <AppIcon name="navigate" size={14} color={theme.primary} weight="fill" />
                  )}
                  <Text style={[styles.dayActionText, { color: theme.primary }]}>
                    {optimizingRoute ? 'Đang tối ưu...' : 'Tối ưu tuyến'}
                  </Text>
                </SpringPressable>

                <SpringPressable
                  variant="chip"
                  onPress={() => setReplanOpen(true)}
                  style={[styles.dayActionBtn, { backgroundColor: theme.accentSoft, borderColor: theme.accentBorder }]}
                >
                  <AppIcon name="sparkle" size={14} color={theme.accent} weight="fill" />
                  <Text style={[styles.dayActionText, { color: theme.accent }]}>Điều chỉnh</Text>
                </SpringPressable>

                <SpringPressable
                  variant="chip"
                  onPress={() => setCompletionOpen(true)}
                  style={[styles.dayActionBtn, { backgroundColor: theme.successSoft, borderColor: theme.successBorder }]}
                >
                  <AppIcon name="medal" size={14} color={theme.success} weight="fill" />
                  <Text style={[styles.dayActionText, { color: theme.success }]}>
                    {completionReadiness.isCompleted ? 'Cập nhật chốt' : 'Chốt chuyến'}
                  </Text>
                </SpringPressable>

                {!!currentDay.google_maps_dir_url && (
                  <SpringPressable
                    variant="chip"
                    onPress={() => void Linking.openURL(currentDay.google_maps_dir_url!)}
                    style={[styles.dayActionBtn, { backgroundColor: theme.bg, borderColor: theme.border }]}
                  >
                    <AppIcon name="map" size={14} color={theme.ink} weight="fill" />
                    <Text style={[styles.dayActionText, { color: theme.ink }]}>Google Maps</Text>
                  </SpringPressable>
                )}

                <SpringPressable
                  variant="chip"
                  onPress={() => setQuickAddOpen(true)}
                  style={[styles.dayActionBtn, { backgroundColor: theme.bg, borderColor: theme.border }]}
                >
                  <AppIcon name="plus" size={14} color={theme.ink} weight="bold" />
                  <Text style={[styles.dayActionText, { color: theme.ink }]}>Thêm điểm</Text>
                </SpringPressable>
              </ScrollView>
            </View>

            {/* Linear Chronological Timeline */}
            {currentDay.items.length === 0 ? (
              <View style={[styles.emptyDayCard, { backgroundColor: theme.surface, borderColor: theme.border }]}>
                <AppIcon name="calendar" size={28} color={theme.primary} weight="fill" />
                <Text style={[styles.emptyDayTitle, { color: theme.ink }]}>
                  Ngày {currentDay.day_number} chưa có điểm dừng
                </Text>
                <Text style={[styles.emptyDaySub, { color: theme.muted }]}>
                  Thêm địa điểm từ trang Khám phá hoặc tạo điểm dừng thủ công.
                </Text>
                <View style={{ flexDirection: 'row', gap: 10, marginTop: 4 }}>
                  <ActionButton
                    label="Thêm thủ công"
                    icon="plus"
                    variant="secondary"
                    onPress={() => setQuickAddOpen(true)}
                  />
                  <ActionButton
                    label="Khám phá điểm"
                    icon="search"
                    onPress={() => router.push('/(tabs)/explore')}
                  />
                </View>
              </View>
            ) : (
              <View style={styles.linearContainer}>
                {/* Linear Day Span & Completion Progress Strip */}
                {linearDay.stats.totalStops > 0 && (
                  <View
                    style={[
                      styles.linearProgressCard,
                      { backgroundColor: theme.surface, borderColor: theme.border },
                    ]}
                  >
                    <View style={styles.linearProgressTop}>
                      <View style={styles.linearProgressLeft}>
                        <AppIcon name="clock" size={14} color={theme.primary} weight="fill" />
                        <Text style={[styles.linearProgressSpan, { color: theme.ink }]}>
                          {linearDay.stats.firstStartTime && linearDay.stats.lastEndTime
                            ? `${linearDay.stats.firstStartTime} – ${linearDay.stats.lastEndTime}`
                            : 'Lộ trình tuyến tính'}
                        </Text>
                        <Text style={[styles.linearProgressCount, { color: theme.muted }]}>
                          · {linearDay.stats.totalStops} điểm dừng
                        </Text>
                      </View>
                      <View
                        style={[
                          styles.linearProgressPill,
                          {
                            backgroundColor:
                              linearDay.stats.progressPct === 100
                                ? theme.successSoft
                                : linearDay.stats.visitedCount > 0
                                  ? theme.primarySoft
                                  : theme.bg,
                          },
                        ]}
                      >
                        <Text
                          style={[
                            styles.linearProgressPillText,
                            {
                              color:
                                linearDay.stats.progressPct === 100
                                  ? theme.success
                                  : linearDay.stats.visitedCount > 0
                                    ? theme.primary
                                    : theme.muted,
                            },
                          ]}
                        >
                          {linearDay.stats.visitedCount}/{linearDay.stats.totalStops} đã đến
                        </Text>
                      </View>
                    </View>
                    <View style={[styles.linearProgressTrack, { backgroundColor: theme.paletteMist }]}>
                      <View
                        style={[
                          styles.linearProgressFill,
                          {
                            width: `${linearDay.stats.progressPct}%`,
                            backgroundColor:
                              linearDay.stats.progressPct === 100 ? theme.success : theme.primary,
                          },
                        ]}
                      />
                    </View>
                  </View>
                )}

                {/* Continuous Vertical Timeline Spine */}
                <View style={styles.linearTimelineList}>
                  {linearDay.entries.map(entry => {
                    const {
                      item,
                      originalIndex,
                      orderNumber,
                      fixedKind,
                      periodLabel,
                      periodIcon,
                      isPeriodStart,
                      isFirst,
                      hasNextNode,
                      prevWasVisited,
                      showTransitFromPrev,
                      prevEndTime,
                      stopDurationMinutes,
                    } = entry;
                    const cat = catMap[item.item_type] ?? catMap.SIGHTSEEING;
                    const visited = item.status === 'VISITED';
                    const skipped = item.status === 'SKIPPED';
                    const hasPlaceDetail = Boolean(item.place_id);
                    const isFixed = fixedKind !== null;
                    const durationText = formatDurationBadge(stopDurationMinutes || item.duration_minutes);
                    const incomingRailColor = prevWasVisited ? theme.success : theme.paletteSky;
                    const outgoingRailColor = visited ? theme.success : theme.paletteSky;
                    const transitMeta =
                      showTransitFromPrev && item.transit_from_prev
                        ? buildTransitConnectorMeta({
                            prevEndTime,
                            nextStartTime: item.start_time,
                            transit: item.transit_from_prev,
                          })
                        : null;
                    const gapOnlyMinutes =
                      showTransitFromPrev && !transitMeta
                        ? computeInterStopGapMinutes(prevEndTime, item.start_time)
                        : null;
                    const showInterStopConnector = Boolean(
                      transitMeta || (gapOnlyMinutes !== null && gapOnlyMinutes >= 5)
                    );

                    return (
                      <View key={item.item_id}>
                        {/* Chronological Transit Leg Between Adjacent Stops (Prev End -> Next Start) */}
                        {showInterStopConnector && (
                          <View style={styles.linearTransitRow}>
                            {isDesktop && (
                              <View style={styles.linearTransitTimeCol}>
                                <AppIcon name="caretDown" size={11} color={theme.paletteAzure} weight="bold" />
                              </View>
                            )}
                            <View style={styles.linearRailCol}>
                              <View
                                style={[
                                  styles.linearRailSegFill,
                                  { backgroundColor: incomingRailColor },
                                ]}
                              />
                              <View
                                style={[
                                  styles.linearTransitDot,
                                  { backgroundColor: incomingRailColor, borderColor: theme.bg },
                                ]}
                              />
                              <View
                                style={[
                                  styles.linearRailSegFill,
                                  { backgroundColor: incomingRailColor },
                                ]}
                              />
                            </View>
                            <View style={styles.linearTransitBody}>
                              {transitMeta && item.transit_from_prev ? (
                                <Pressable
                                  disabled={!item.transit_from_prev.google_maps_url}
                                  onPress={() =>
                                    item.transit_from_prev?.google_maps_url &&
                                    void Linking.openURL(item.transit_from_prev.google_maps_url)
                                  }
                                  accessibilityRole={
                                    item.transit_from_prev.google_maps_url ? 'button' : undefined
                                  }
                                  accessibilityLabel={`Chặng di chuyển: ${transitMeta.primaryText}`}
                                  style={({ pressed }) => [
                                    styles.linearTransitChip,
                                    {
                                      backgroundColor: theme.surface,
                                      borderColor: theme.border,
                                      opacity: pressed ? 0.78 : 1,
                                    },
                                  ]}
                                >
                                  <AppIcon name="navigate" size={11} color={theme.primary} weight="fill" />
                                  <Text style={[styles.linearTransitText, { color: theme.inkSecondary }]}>
                                    {transitMeta.primaryText}
                                  </Text>
                                  {Boolean(item.transit_from_prev.google_maps_url) && (
                                    <AppIcon name="caretRight" size={11} color={theme.muted} weight="bold" />
                                  )}
                                </Pressable>
                              ) : (
                                <View
                                  style={[
                                    styles.linearTransitChip,
                                    {
                                      backgroundColor: theme.surface,
                                      borderColor: theme.border,
                                    },
                                  ]}
                                >
                                  <AppIcon name="clock" size={11} color={theme.muted} weight="fill" />
                                  <Text style={[styles.linearTransitText, { color: theme.muted }]}>
                                    Nghỉ / linh hoạt {formatDurationBadge(gapOnlyMinutes)}
                                  </Text>
                                </View>
                              )}
                            </View>
                          </View>
                        )}

                        {/* Inline Non-Collapsible Time-of-Day Anchor Marker */}
                        {isPeriodStart && (
                          <View style={styles.linearPeriodRow}>
                            {isDesktop && <View style={styles.linearTimeColSpacer} />}
                            <View style={styles.linearRailCol}>
                              <View
                                style={[
                                  styles.linearRailSegFill,
                                  {
                                    backgroundColor: isFirst ? 'transparent' : incomingRailColor,
                                  },
                                ]}
                              />
                              <View
                                style={[
                                  styles.linearPeriodDot,
                                  {
                                    backgroundColor: theme.primary,
                                    borderColor: theme.paletteMist,
                                  },
                                ]}
                              />
                              <View
                                style={[
                                  styles.linearRailSegFill,
                                  {
                                    backgroundColor: isFirst
                                      ? visited
                                        ? theme.success
                                        : theme.paletteSky
                                      : incomingRailColor,
                                  },
                                ]}
                              />
                            </View>
                            <View style={styles.linearPeriodBody}>
                              <View
                                style={[
                                  styles.linearPeriodPill,
                                  {
                                    backgroundColor: theme.paletteIce,
                                    borderColor: theme.primaryBorder,
                                  },
                                ]}
                              >
                                <AppIcon name={periodIcon} size={11} color={theme.primary} weight="fill" />
                                <Text style={[styles.linearPeriodText, { color: theme.primary }]}>
                                  {periodLabel.toUpperCase()}
                                </Text>
                              </View>
                              <View
                                style={[styles.linearPeriodRule, { backgroundColor: theme.border }]}
                              />
                            </View>
                          </View>
                        )}

                        {/* Linear Chronological Stop Row */}
                        <View style={styles.linearStopRow}>
                          {/* Desktop Left Time Gutter: Start -> Dwell -> End */}
                          {isDesktop && (
                            <View
                              style={[
                                styles.linearTimeCol,
                                { paddingBottom: hasNextNode ? 18 : 12 },
                              ]}
                            >
                              <Text
                                style={[
                                  styles.linearTimeStart,
                                  { color: isFixed ? theme.primary : visited ? theme.success : theme.ink },
                                ]}
                              >
                                {item.start_time}
                              </Text>
                              <View style={styles.linearDwellSpan}>
                                <View
                                  style={[
                                    styles.linearDwellLine,
                                    { backgroundColor: visited ? theme.successBorder : theme.primaryBorder },
                                  ]}
                                />
                                {!!durationText && (
                                  <View
                                    style={[
                                      styles.linearDwellBadge,
                                      {
                                        backgroundColor: visited ? theme.successSoft : theme.paletteIce,
                                        borderColor: visited ? theme.successBorder : theme.primaryBorder,
                                      },
                                    ]}
                                  >
                                    <Text
                                      numberOfLines={1}
                                      style={[
                                        styles.linearDwellText,
                                        { color: visited ? theme.success : theme.primary },
                                      ]}
                                    >
                                      Dừng {durationText}
                                    </Text>
                                  </View>
                                )}
                                <View
                                  style={[
                                    styles.linearDwellLine,
                                    { backgroundColor: visited ? theme.successBorder : theme.primaryBorder },
                                  ]}
                                />
                              </View>
                              <Text style={[styles.linearTimeEnd, { color: theme.inkSecondary }]}>
                                {item.end_time}
                              </Text>
                            </View>
                          )}

                          {/* Continuous Vertical Rail + Node */}
                          <View style={styles.linearRailCol}>
                            <View
                              style={[
                                styles.linearRailTop,
                                {
                                  backgroundColor: isFirst
                                    ? visited
                                      ? theme.success
                                      : theme.paletteSky
                                    : incomingRailColor,
                                },
                              ]}
                            />
                            <View
                              style={[
                                styles.linearNode,
                                {
                                  backgroundColor: visited
                                    ? theme.success
                                    : isFixed
                                      ? theme.paletteNavy
                                      : skipped
                                        ? theme.surfaceMuted
                                        : theme.primary,
                                  borderColor: skipped ? theme.borderStrong : theme.bg,
                                },
                              ]}
                            >
                              {visited ? (
                                <AppIcon name="check" size={13} color="#FFFFFF" weight="bold" />
                              ) : isFixed ? (
                                <AppIcon
                                  name={fixedKind === 'CHECK_OUT' ? 'suitcase' : 'home'}
                                  size={13}
                                  color="#FFFFFF"
                                  weight="fill"
                                />
                              ) : (
                                <Text
                                  style={[
                                    styles.orderNum,
                                    skipped && { color: theme.muted },
                                  ]}
                                >
                                  {orderNumber}
                                </Text>
                              )}
                            </View>
                            <View
                              style={[
                                styles.linearRailBottom,
                                {
                                  backgroundColor: hasNextNode ? outgoingRailColor : 'transparent',
                                },
                              ]}
                            />
                          </View>

                          {/* Linear Stop Card */}
                          <View
                            style={[
                              styles.linearCard,
                              {
                                backgroundColor: isFixed ? theme.paletteIce : theme.surface,
                                borderColor: isFixed
                                  ? theme.primaryBorder
                                  : visited
                                    ? theme.successBorder
                                    : theme.border,
                                borderLeftWidth: isFixed || visited ? 3 : 1,
                                borderLeftColor: isFixed
                                  ? theme.primary
                                  : visited
                                    ? theme.success
                                    : theme.border,
                                opacity: skipped ? 0.58 : 1,
                                marginBottom: hasNextNode ? 6 : 0,
                              },
                            ]}
                          >
                            {/* Tappable Place Body -> Navigates to Place Detail */}
                            <Pressable
                              disabled={!hasPlaceDetail}
                              onPress={() => {
                                if (item.place_id) {
                                  router.push(`/place/${encodeURIComponent(item.place_id)}`);
                                }
                              }}
                              accessibilityRole={hasPlaceDetail ? 'button' : undefined}
                              accessibilityLabel={
                                hasPlaceDetail ? `Xem chi tiết địa điểm ${item.title}` : item.title
                              }
                              style={({ pressed }) => [
                                styles.linearCardBody,
                                hasPlaceDetail && pressed && { opacity: 0.72 },
                              ]}
                            >
                              <View style={styles.stopTopLine}>
                                {/* Mobile Inline Start -> Dwell -> End Time Bracket */}
                                {!isDesktop && (
                                  <View
                                    style={[
                                      styles.linearInlineTimePill,
                                      {
                                        backgroundColor: isFixed ? theme.surface : theme.paletteIce,
                                        borderColor: theme.primaryBorder,
                                      },
                                    ]}
                                  >
                                    <Text style={[styles.linearInlineTimeText, { color: theme.ink }]}>
                                      {item.start_time}
                                    </Text>
                                    <View
                                      style={[styles.linearInlineDash, { backgroundColor: theme.primaryBorder }]}
                                    />
                                    {!!durationText && (
                                      <View
                                        style={[
                                          styles.linearInlineDwellChip,
                                          { backgroundColor: theme.surface },
                                        ]}
                                      >
                                        <Text
                                          style={[styles.linearInlineDwellText, { color: theme.primary }]}
                                        >
                                          Dừng {durationText}
                                        </Text>
                                      </View>
                                    )}
                                    <View
                                      style={[styles.linearInlineDash, { backgroundColor: theme.primaryBorder }]}
                                    />
                                    <Text style={[styles.linearInlineTimeText, { color: theme.inkSecondary }]}>
                                      {item.end_time}
                                    </Text>
                                  </View>
                                )}

                                {isFixed ? (
                                  <View
                                    style={[
                                      styles.fixedBadgePill,
                                      {
                                        backgroundColor:
                                          fixedKind === 'CHECK_OUT'
                                            ? theme.paletteAzure
                                            : theme.paletteNavy,
                                      },
                                    ]}
                                  >
                                    <AppIcon
                                      name={fixedKind === 'CHECK_OUT' ? 'suitcase' : 'home'}
                                      size={11}
                                      color="#FFFFFF"
                                      weight="fill"
                                    />
                                    <Text style={styles.fixedBadgeText}>
                                      {fixedKind === 'CHECK_OUT'
                                        ? 'CHECK-OUT CỐ ĐỊNH'
                                        : 'CHECK-IN CỐ ĐỊNH'}
                                    </Text>
                                  </View>
                                ) : (
                                  <View style={[styles.stopCatPill, { backgroundColor: cat.bg }]}>
                                    <AppIcon name={cat.icon} size={11} color={cat.color} weight="fill" />
                                    <Text style={[styles.stopCatText, { color: cat.color }]}>
                                      {cat.short}
                                    </Text>
                                  </View>
                                )}

                                {item.estimated_cost_vnd > 0 && (
                                  <Text style={[styles.stopCost, { color: theme.primary }]}>
                                    {formatCompactVnd(item.estimated_cost_vnd)}
                                  </Text>
                                )}
                                {!!item.booking_code && (
                                  <View style={[styles.codePill, { backgroundColor: theme.warningSoft }]}>
                                    <Text style={[styles.codeText, { color: theme.warning }]}>
                                      #{item.booking_code}
                                    </Text>
                                  </View>
                                )}
                                {hasPlaceDetail && (
                                  <View style={styles.stopDetailCaret}>
                                    <AppIcon name="caretRight" size={14} color={theme.muted} weight="bold" />
                                  </View>
                                )}
                              </View>

                              <Text
                                style={[
                                  styles.stopTitle,
                                  { color: isFixed ? theme.paletteNavy : theme.ink },
                                ]}
                              >
                                {item.title}
                              </Text>

                              {!!item.address && (
                                <View style={styles.linearAddrRow}>
                                  <AppIcon name="pin" size={12} color={theme.paletteAzure} weight="fill" />
                                  <Text numberOfLines={1} style={[styles.stopAddr, { flex: 1, color: theme.muted }]}>
                                    {item.address}
                                  </Text>
                                </View>
                              )}

                              {!!item.notes && (
                                <Text
                                  numberOfLines={2}
                                  style={[styles.stopNote, { color: theme.inkSecondary }]}
                                >
                                  {item.notes}
                                </Text>
                              )}
                            </Pressable>

                            {/* Linear Stop Footer Controls (Sibling of Place Pressable — Zero Nested Buttons) */}
                            <View
                              style={[
                                styles.stopControls,
                                {
                                  borderTopColor: isFixed ? theme.primaryBorder : theme.border,
                                },
                              ]}
                            >
                              <Pressable
                                onPress={() => handleToggleVisited(item)}
                                style={[
                                  styles.miniCtrl,
                                  {
                                    backgroundColor:
                                      visited && item.checkin?.method === 'GPS_VERIFIED'
                                        ? theme.successSoft
                                        : visited && item.checkin?.method === 'PHOTO_ASSISTED'
                                          ? theme.warningSoft
                                          : visited
                                            ? theme.primarySoft
                                            : theme.bg,
                                    borderColor:
                                      visited && item.checkin?.method === 'GPS_VERIFIED'
                                        ? theme.successBorder
                                        : visited && item.checkin?.method === 'PHOTO_ASSISTED'
                                          ? theme.warningBorder
                                          : visited
                                            ? theme.primaryBorder
                                            : theme.border,
                                  },
                                ]}
                              >
                                <AppIcon
                                  name={
                                    visited && item.checkin?.method === 'GPS_VERIFIED'
                                      ? 'shield'
                                      : visited
                                        ? 'checkCircle'
                                        : 'gps'
                                  }
                                  size={14}
                                  color={
                                    visited && item.checkin?.method === 'GPS_VERIFIED'
                                      ? theme.success
                                      : visited && item.checkin?.method === 'PHOTO_ASSISTED'
                                        ? theme.warning
                                        : visited
                                          ? theme.primary
                                          : theme.paletteAzure
                                  }
                                  weight="fill"
                                />
                                <Text
                                  style={[
                                    styles.miniCtrlText,
                                    {
                                      color:
                                        visited && item.checkin?.method === 'GPS_VERIFIED'
                                          ? theme.success
                                          : visited && item.checkin?.method === 'PHOTO_ASSISTED'
                                            ? theme.warning
                                            : visited
                                              ? theme.primary
                                              : theme.inkSecondary,
                                    },
                                  ]}
                                >
                                  {visited
                                    ? getCheckinMethodMeta(item.checkin?.method).shortLabel
                                    : 'Check-in'}
                                </Text>
                              </Pressable>

                              <View style={styles.orderArrows}>
                                <Pressable
                                  disabled={originalIndex === 0 || busyAction}
                                  onPress={() => void handleMoveOrder(originalIndex, -1)}
                                  style={[
                                    styles.arrowBtn,
                                    {
                                      backgroundColor: theme.surface,
                                      borderColor: theme.border,
                                      opacity: originalIndex === 0 ? 0.35 : 1,
                                    },
                                  ]}
                                  accessibilityLabel="Đưa lên trước"
                                >
                                  <AppIcon name="caretUp" size={14} color={theme.ink} weight="bold" />
                                </Pressable>
                                <Pressable
                                  disabled={originalIndex >= linearDay.stats.lastMovableIndex || busyAction}
                                  onPress={() => void handleMoveOrder(originalIndex, 1)}
                                  style={[
                                    styles.arrowBtn,
                                    {
                                      backgroundColor: theme.surface,
                                      borderColor: theme.border,
                                      opacity:
                                        originalIndex >= linearDay.stats.lastMovableIndex ? 0.35 : 1,
                                    },
                                  ]}
                                  accessibilityLabel="Đưa xuống sau"
                                >
                                  <AppIcon name="caretDown" size={14} color={theme.ink} weight="bold" />
                                </Pressable>
                                {/* Dedicated Bottom-Right Edit Button */}
                                <Pressable
                                  onPress={() => setEditingItem(item)}
                                  accessibilityRole="button"
                                  accessibilityLabel={`Chỉnh sửa ${item.title}`}
                                  style={({ pressed }) => [
                                    styles.editPillBtn,
                                    {
                                      backgroundColor: pressed ? theme.primary : theme.primarySoft,
                                      borderColor: theme.primary,
                                    },
                                  ]}
                                >
                                  {({ pressed }) => (
                                    <>
                                      <AppIcon
                                        name="pencil"
                                        size={13}
                                        color={pressed ? '#FFFFFF' : theme.primary}
                                        weight="fill"
                                      />
                                      <Text
                                        style={[
                                          styles.editPillText,
                                          { color: pressed ? '#FFFFFF' : theme.primary },
                                        ]}
                                      >
                                        Chỉnh sửa
                                      </Text>
                                    </>
                                  )}
                                </Pressable>
                              </View>
                            </View>

                            {visited && hasPlaceDetail && currentDay.day_number < activeTrip.days.length && (
                              <View style={{ gap: 6, paddingTop: 4 }}>
                                <ActionButton
                                  label="Ghé lại vào ngày sau"
                                  variant="secondary"
                                  onPress={() =>
                                    setRevisitItemId(prev => (prev === item.item_id ? null : item.item_id))
                                  }
                                />
                                {revisitItemId === item.item_id && (
                                  <ScrollView horizontal contentContainerStyle={styles.actionRow}>
                                    {activeTrip.days
                                      .filter(day => day.day_number > currentDay.day_number)
                                      .map(day => (
                                        <ActionButton
                                          key={day.day_number}
                                          label={'Ngày ' + day.day_number}
                                          disabled={busyAction}
                                          variant="secondary"
                                          onPress={() => void handleRevisit(item, day.day_number)}
                                        />
                                      ))}
                                  </ScrollView>
                                )}
                              </View>
                            )}
                          </View>
                        </View>
                      </View>
                    );
                  })}

                  {/* Terminal End-of-Day "Về nơi lưu trú" Node Anchored to the Linear Spine */}
                  {linearDay.returnToStayItem && (() => {
                    const lastScheduled = linearDay.entries[linearDay.entries.length - 1];
                    const terminalRailColor =
                      lastScheduled?.item.status === 'VISITED' ? theme.success : theme.paletteSky;
                    const terminalTransit =
                      linearDay.entries.length > 0 && linearDay.returnToStayItem.transit_from_prev
                        ? buildTransitConnectorMeta({
                            transit: linearDay.returnToStayItem.transit_from_prev,
                          })
                        : null;

                    return (
                      <View>
                        {terminalTransit && linearDay.returnToStayItem.transit_from_prev && (
                          <View style={styles.linearTransitRow}>
                            {isDesktop && (
                              <View style={styles.linearTransitTimeCol}>
                                <AppIcon name="caretDown" size={11} color={theme.paletteAzure} weight="bold" />
                              </View>
                            )}
                            <View style={styles.linearRailCol}>
                              <View
                                style={[
                                  styles.linearRailSegFill,
                                  { backgroundColor: terminalRailColor },
                                ]}
                              />
                              <View
                                style={[
                                  styles.linearTransitDot,
                                  { backgroundColor: terminalRailColor, borderColor: theme.bg },
                                ]}
                              />
                              <View
                                style={[
                                  styles.linearRailSegFill,
                                  { backgroundColor: terminalRailColor },
                                ]}
                              />
                            </View>
                            <View style={styles.linearTransitBody}>
                              <Pressable
                                disabled={!linearDay.returnToStayItem.transit_from_prev.google_maps_url}
                                onPress={() =>
                                  linearDay.returnToStayItem?.transit_from_prev?.google_maps_url &&
                                  void Linking.openURL(
                                    linearDay.returnToStayItem.transit_from_prev.google_maps_url
                                  )
                                }
                                style={({ pressed }) => [
                                  styles.linearTransitChip,
                                  {
                                    backgroundColor: theme.surface,
                                    borderColor: theme.border,
                                    opacity: pressed ? 0.78 : 1,
                                  },
                                ]}
                              >
                                <AppIcon name="navigate" size={11} color={theme.primary} weight="fill" />
                                <Text style={[styles.linearTransitText, { color: theme.inkSecondary }]}>
                                  {terminalTransit.primaryText}
                                </Text>
                                {Boolean(linearDay.returnToStayItem.transit_from_prev.google_maps_url) && (
                                  <AppIcon name="caretRight" size={11} color={theme.muted} weight="bold" />
                                )}
                              </Pressable>
                            </View>
                          </View>
                        )}
                        <View style={styles.linearStopRow}>
                        {isDesktop && (
                          <View style={styles.linearTerminalTimeCol}>
                            <Text style={[styles.linearTerminalTime, { color: theme.paletteAzure }]}>
                              Cuối ngày
                            </Text>
                            <Text style={[styles.linearTimeEnd, { color: theme.muted }]}>
                              Linh hoạt
                            </Text>
                          </View>
                        )}

                        <View style={styles.linearRailCol}>
                          <View
                            style={[
                              styles.linearRailTop,
                              {
                                backgroundColor:
                                  linearDay.entries.length > 0 ? terminalRailColor : 'transparent',
                              },
                            ]}
                          />
                          <View
                            style={[
                              styles.linearNode,
                              {
                                backgroundColor: theme.paletteAzure,
                                borderColor: theme.bg,
                              },
                            ]}
                          >
                            <AppIcon name="moon" size={13} color="#FFFFFF" weight="fill" />
                          </View>
                          <View style={[styles.linearRailBottom, { backgroundColor: 'transparent' }]} />
                        </View>

                        <View
                          accessibilityLabel={`${linearDay.returnToStayItem.title} — Linh hoạt cuối ngày`}
                          style={[
                            styles.returnStayCard,
                            {
                              backgroundColor: theme.primarySoft,
                              borderColor: theme.primaryBorder,
                              borderLeftColor: theme.paletteAzure,
                            },
                          ]}
                        >
                          <View style={{ flex: 1, gap: 4 }}>
                            <View style={styles.returnStayTopRow}>
                              <View
                                style={[
                                  styles.flexibleTimePill,
                                  { backgroundColor: theme.surface, borderColor: theme.primaryBorder },
                                ]}
                              >
                                <AppIcon name="home" size={11} color={theme.primary} weight="fill" />
                                <Text style={[styles.flexibleTimeText, { color: theme.primary }]}>
                                  Linh hoạt cuối ngày
                                </Text>
                              </View>
                              <Text style={[styles.returnPinnedTag, { color: theme.muted }]}>
                                Tự động ghim cuối ngày
                              </Text>
                            </View>
                            <Text style={[styles.returnStayTitle, { color: theme.ink }]}>
                              {linearDay.returnToStayItem.title}
                            </Text>
                            {!!linearDay.returnToStayItem.address && (
                              <View style={styles.linearAddrRow}>
                                <AppIcon name="pin" size={12} color={theme.paletteAzure} weight="fill" />
                                <Text numberOfLines={1} style={[styles.stopAddr, { flex: 1, color: theme.muted }]}>
                                  {linearDay.returnToStayItem.address}
                                </Text>
                              </View>
                            )}
                            <Text style={[styles.returnStayHint, { color: theme.inkSecondary }]}>
                              Không cố định giờ — bạn có thể linh hoạt thay đổi kế hoạch buổi tối trước khi về nghỉ.
                            </Text>
                          </View>
                        </View>
                        </View>
                      </View>
                    );
                  })()}
                </View>
              </View>
            )}
          </Animated.View>
        )}

        {/* ==================== TAB 2: DAY ROUTE MAP ==================== */}
        {tab === 'MAP' && (
          <View style={{ gap: 12 }}>
            <View style={styles.mapActionsBar}>
              <Pressable
                onPress={() => void handleLocateUser()}
                style={[styles.mapChipBtn, { backgroundColor: theme.surface, borderColor: theme.border }]}
              >
                <AppIcon name="gps" size={15} color={theme.primary} weight="duotone" />
                <Text style={[styles.mapChipText, { color: theme.ink }]}>Vị trí của tôi</Text>
              </Pressable>

              {(dayMap?.google_maps_segments ?? (dayMap?.google_maps_dir_url ? [dayMap.google_maps_dir_url] : [])).map((url, idx, links) => (
                <Pressable
                  key={url}
                  onPress={() => void Linking.openURL(url)}
                  style={[styles.mapChipBtn, { backgroundColor: theme.primary, borderColor: theme.primary }]}
                >
                  <AppIcon name="navigate" size={15} color={theme.onPrimary} weight="fill" />
                  <Text style={[styles.mapChipText, { color: theme.onPrimary }]}>
                    {links.length === 1 ? 'Chỉ đường Google Maps' : 'Google Maps · Chặng ' + (idx + 1)}
                  </Text>
                </Pressable>
              ))}
            </View>

            {loadingMap || !isFocused ? (
              <View style={styles.mapLoader}>
                <ActivityIndicator size="small" color={theme.primary} />
                <Text style={[styles.emptyDaySub, { color: theme.muted }]}>Đang dựng tuyến đường Ngày {selectedDay}...</Text>
              </View>
            ) : (
              <LiveJourneyMap
                height={380}
                center={
                  dayMap?.center ?? {
                    lat: activeTrip.destination_lat,
                    lng: activeTrip.destination_lng,
                  }
                }
                markers={mapMarkers}
                routeCoords={dayMap?.route.coordinates ?? []}
                riderPosition={userGps}
                showMarkerPopups={false}
                selectedId={selectedMarkerId}
                onSelectPoint={pickingPoint ? point => {
                  setChosenPoint(point);
                  setPickingPoint(false);
                  clearEssentials();
                } : undefined}
                highlightPosition={chosenPoint ? { ...chosenPoint, name: 'Điểm tìm tiện ích' } : undefined}
                onSelectMarker={id => setSelectedMarkerId(id)}
              />
            )}

            {selectedRouteMarker && (
              <View style={[styles.routeSummaryBar, { backgroundColor: theme.surface, borderColor: theme.border }]}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.routeSummaryTitle, { color: theme.ink }]}>{selectedRouteMarker.name}</Text>
                  <Text style={[styles.essSub, { color: theme.muted }]}>{selectedRouteMarker.time} · {selectedRouteMarker.address}</Text>
                </View>
                <Pressable accessibilityRole="button" accessibilityLabel="Đóng thông tin địa điểm" hitSlop={10}
                  onPress={() => setSelectedMarkerId(null)}>
                  <AppIcon name="close" size={20} color={theme.ink} />
                </Pressable>
              </View>
            )}

            {dayMap && (
              <View style={[styles.routeSummaryBar, { backgroundColor: theme.surface, borderColor: theme.border }]}>
                <Text style={[styles.routeSummaryTitle, { color: theme.ink }]}>
                  Tuyến Ngày {dayMap.day_number}: {dayMap.markers.length} điểm dừng
                </Text>
                <Text style={[styles.routeSummaryMeta, { color: theme.primary }]}>
                  {dayMap.route.distance_km} km · ~{dayMap.route.duration_minutes} phút di chuyển
                </Text>
              </View>
            )}

            {/* Nearby Essentials Strip */}
            <View style={{ gap: 8 }}>
              <Text style={[styles.sectionLabel, { color: theme.ink }]}>Tìm tiện ích thiết yếu</Text>
              <ActionButton
                label={pickingPoint ? 'Hủy chọn vị trí' : 'Chọn điểm tìm trên bản đồ'}
                onPress={() => setPickingPoint(v => !v)}
              />
              <Text style={[styles.essSub, { color: theme.muted }]}>
                {pickingPoint ? 'Chạm vào một điểm trống trên bản đồ.' :
                  chosenPoint ? 'Tìm quanh điểm bạn đã chọn.' : userGps ? 'Tìm quanh vị trí GPS.' : 'Chưa chọn vị trí tìm.'}
              </Text>
              {!!essentialError && <Text style={[styles.essSub, { color: theme.danger }]}>{essentialError}</Text>}
              {essentialLoading && <Text style={[styles.essSub, { color: theme.muted }]}>Đang tìm và tính theo đường đi…</Text>}
              {activeEssentialKind && !essentialLoading && !essentialError && essentials.length === 0 &&
                <Text style={[styles.essSub, { color: theme.muted }]}>Chưa tìm thấy tiện ích thuộc nhóm này quanh điểm đã chọn.</Text>}

              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.actionRow}>
                {ESSENTIAL_BUTTONS.map(btn => {
                  const active = activeEssentialKind === btn.id;
                  return (
                    <Pressable
                      key={btn.id}
                      onPress={() => void handleSearchEssential(btn.id)}
                      style={[
                        styles.dayActionBtn,
                        {
                          backgroundColor: active ? theme.primary : theme.surface,
                          borderColor: active ? theme.primary : theme.border,
                        },
                      ]}
                    >
                      <Text style={[styles.dayActionText, { color: active ? theme.onPrimary : theme.ink }]}>
                        {btn.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>

              {essentials.length > 0 && (
                <View style={{ gap: 6 }}>
                  {essentials.slice(0, 4).map(es => (
                    <Pressable
                      key={es.place_id}
                      onPress={() => es.google_maps_url && void Linking.openURL(es.google_maps_url)}
                      style={[styles.essentialRow, { backgroundColor: theme.surface, borderColor: theme.border }]}
                    >
                      <AppIcon name="shield" size={16} color={theme.primary} weight="duotone" />
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.essName, { color: theme.ink }]}>{es.name}</Text>
                        <Text numberOfLines={1} style={[styles.essSub, { color: theme.muted }]}>
                          {es.distance_km !== undefined ? `${es.distance_km.toFixed(1)} km ${es.distance_source === 'ROAD' ? 'đường đi' : 'đường chim bay'} · ` : ''}
                          {es.address}
                        </Text>
                      </View>
                      <AppIcon name="navigate" size={16} color={theme.primary} weight="bold" />
                    </Pressable>
                  ))}
                </View>
              )}
            </View>
          </View>
        )}

        {/* ==================== TAB 3: STAY, BOOKINGS & PACKING ==================== */}
        {tab === 'PREP' && (
          <View style={{ gap: 16 }}>
            {/* Stay Card */}
            <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
              <View style={styles.cardHeaderRow}>
                <View style={[styles.cardIconBox, { backgroundColor: theme.paletteMist }]}>
                  <AppIcon name="home" size={16} color={theme.primary} weight="fill" />
                </View>
                <Text style={[styles.cardTitle, { color: theme.ink }]}>Nơi lưu trú</Text>
              </View>
              {activeTrip.stay ? (
                <Pressable
                  disabled={!activeTrip.stay.place_id}
                  onPress={() => {
                    if (activeTrip.stay?.place_id) {
                      router.push(`/place/${encodeURIComponent(activeTrip.stay.place_id)}`);
                    }
                  }}
                  style={({ pressed }) => [
                    styles.stayDetailLink,
                    Boolean(activeTrip.stay?.place_id) && pressed && { opacity: 0.72 },
                  ]}
                >
                  <View style={{ flex: 1, gap: 4 }}>
                    <Text style={[styles.stayName, { color: theme.ink }]}>{activeTrip.stay.name}</Text>
                    <Text style={[styles.stayAddr, { color: theme.muted }]}>{activeTrip.stay.address}</Text>
                    <Text style={[styles.stayPrice, { color: theme.primary }]}>
                      {formatCompactVnd(activeTrip.stay.price_per_night_vnd, '0 VND')}/đêm
                      {activeTrip.stay.confirmation_code ? ` · Mã: ${activeTrip.stay.confirmation_code}` : ''}
                    </Text>
                  </View>
                  {Boolean(activeTrip.stay.place_id) && (
                    <AppIcon name="caretRight" size={16} color={theme.muted} weight="bold" />
                  )}
                </Pressable>
              ) : (
                <Text style={[styles.emptyDaySub, { color: theme.muted }]}>
                  Chưa chọn khách sạn/homestay. Bạn có thể chọn ở tab Khám phá.
                </Text>
              )}
            </View>

            {/* Bookings Card */}
            <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
              <View style={styles.cardHeaderRow}>
                <View style={[styles.cardIconBox, { backgroundColor: theme.paletteMist }]}>
                  <AppIcon name="ticket" size={16} color={theme.primary} weight="fill" />
                </View>
                <Text style={[styles.cardTitle, { color: theme.ink, flex: 1 }]}>
                  Đặt chỗ & Vé ({activeTrip.bookings.length})
                </Text>
                <Pressable onPress={() => setBookingFormOpen(v => !v)}>
                  <Text style={[styles.linkAction, { color: theme.primary }]}>
                    {bookingFormOpen ? 'Đóng' : '+ Thêm'}
                  </Text>
                </Pressable>
              </View>

              {bookingFormOpen && (
                <View style={[styles.inlineForm, { backgroundColor: theme.bg, borderColor: theme.border }]}>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                    {(['FLIGHT', 'STAY', 'BUS', 'TRAIN', 'CAR_RENTAL', 'TICKET'] as BookingTypeV3[]).map(bt => {
                      const active = bookingType === bt;
                      return (
                        <Pressable
                          key={bt}
                          onPress={() => setBookingType(bt)}
                          style={[
                            styles.miniChip,
                            {
                              backgroundColor: active ? theme.primary : theme.surface,
                              borderColor: active ? theme.primary : theme.border,
                            },
                          ]}
                        >
                          <Text style={[styles.miniChipText, { color: active ? '#FFFFFF' : theme.ink }]}>
                            {BOOKING_TYPE_LABELS[bt]}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </ScrollView>
                  <TextInput
                    value={bookingTitle}
                    onChangeText={setBookingTitle}
                    placeholder="VD: Vé bay VN1384 SGN → DLI"
                    placeholderTextColor={theme.muted}
                    style={[styles.input, { backgroundColor: theme.surface, borderColor: theme.border, color: theme.ink }]}
                  />
                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    <TextInput
                      value={bookingProvider}
                      onChangeText={setBookingProvider}
                      placeholder="Hãng / Nền tảng"
                      placeholderTextColor={theme.muted}
                      style={[styles.input, { flex: 1, backgroundColor: theme.surface, borderColor: theme.border, color: theme.ink }]}
                    />
                    <TextInput
                      value={bookingCode}
                      onChangeText={setBookingCode}
                      placeholder="Mã xác nhận"
                      placeholderTextColor={theme.muted}
                      style={[styles.input, { flex: 1, backgroundColor: theme.surface, borderColor: theme.border, color: theme.ink }]}
                    />
                  </View>
                  <TextInput
                    value={bookingCost}
                    onChangeText={setBookingCost}
                    keyboardType="numeric"
                    placeholder="Chi phí (VNĐ)"
                    placeholderTextColor={theme.muted}
                    style={[styles.input, { backgroundColor: theme.surface, borderColor: theme.border, color: theme.ink }]}
                  />
                  <ActionButton
                    label="Lưu đặt chỗ"
                    icon="check"
                    loading={busyAction}
                    onPress={() => void handleAddBooking()}
                  />
                </View>
              )}

              {activeTrip.bookings.length === 0 ? (
                <Text style={[styles.emptyDaySub, { color: theme.muted }]}>
                  Lưu mã vé máy bay, xe khách, khách sạn hoặc vé tham quan để tra cứu nhanh.
                </Text>
              ) : (
                activeTrip.bookings.map(b => (
                  <View key={b.booking_id} style={[styles.listRow, { borderTopColor: theme.border }]}>
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text style={[styles.rowTitle, { color: theme.ink }]}>{b.title}</Text>
                      <Text style={[styles.rowSub, { color: theme.muted }]}>
                        {BOOKING_TYPE_LABELS[b.booking_type]}
                        {b.provider_name ? ` · ${b.provider_name}` : ''}
                        {b.confirmation_code ? ` · Mã: ${b.confirmation_code}` : ''}
                      </Text>
                    </View>
                    {b.cost_vnd > 0 && (
                      <Text style={[styles.rowAmount, { color: theme.primary }]}>
                        {formatCompactVnd(b.cost_vnd)}
                      </Text>
                    )}
                    <Pressable
                      onPress={() =>
                        void deleteBookingV3(activeTrip.trip_id, b.booking_id).then(setActiveTrip)
                      }
                      hitSlop={8}
                    >
                      <AppIcon name="trash" size={16} color={theme.muted} weight="regular" />
                    </Pressable>
                  </View>
                ))
              )}
            </View>

            {/* Packing Checklist */}
            <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
              <View style={styles.cardHeaderRow}>
                <View style={[styles.cardIconBox, { backgroundColor: theme.paletteMist }]}>
                  <AppIcon name="clipboard" size={16} color={theme.primary} weight="fill" />
                </View>
                <Text style={[styles.cardTitle, { color: theme.ink, flex: 1 }]}>
                  Danh sách hành lý ({checkedCount}/{activeTrip.checklist.length})
                </Text>
              </View>

              <View style={{ flexDirection: 'row', gap: 8 }}>
                <TextInput
                  value={newChecklistText}
                  onChangeText={setNewChecklistText}
                  placeholder="Thêm đồ cần chuẩn bị..."
                  placeholderTextColor={theme.muted}
                  onSubmitEditing={() => void handleAddChecklist()}
                  style={[styles.input, { flex: 1, backgroundColor: theme.bg, borderColor: theme.border, color: theme.ink }]}
                />
                <Pressable
                  onPress={() => void handleAddChecklist()}
                  style={[styles.squareAddBtn, { backgroundColor: theme.primary }]}
                >
                  <AppIcon name="plus" size={18} color="#FFFFFF" weight="bold" />
                </Pressable>
              </View>

              {activeTrip.checklist.map(item => (
                <View key={item.item_id} style={[styles.checkRow, { borderTopColor: theme.border }]}>
                  <Pressable
                    onPress={() => void handleToggleCheck(item.item_id, item.is_checked)}
                    style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10 }}
                  >
                    <AppIcon
                      name={item.is_checked ? 'checkSquare' : 'square'}
                      size={20}
                      color={item.is_checked ? theme.success : theme.muted}
                      weight={item.is_checked ? 'fill' : 'regular'}
                    />
                    <View style={{ flex: 1 }}>
                      <Text
                        style={[
                          styles.rowTitle,
                          {
                            color: item.is_checked ? theme.muted : theme.ink,
                            textDecorationLine: item.is_checked ? 'line-through' : 'none',
                          },
                        ]}
                      >
                        {item.title}
                      </Text>
                      {!!item.reason && (
                        <Text style={[styles.rowSub, { color: theme.muted }]}>{item.reason}</Text>
                      )}
                    </View>
                  </Pressable>
                  <Pressable
                    onPress={() =>
                      void deleteChecklistV3(activeTrip.trip_id, item.item_id).then(() =>
                        setActiveTrip({
                          ...activeTrip,
                          checklist: activeTrip.checklist.filter(c => c.item_id !== item.item_id),
                        })
                      )
                    }
                    hitSlop={8}
                  >
                    <AppIcon name="trash" size={15} color={theme.muted} weight="regular" />
                  </Pressable>
                </View>
              ))}
            </View>
          </View>
        )}

        {/* ==================== TAB 4: BUDGET & EXPENSES ==================== */}
        {tab === 'BUDGET' && (
          <View style={{ gap: 14 }}>
            {/* Budget Overview Card */}
            <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
              <View style={styles.cardHeaderRow}>
                <View style={[styles.cardIconBox, { backgroundColor: theme.paletteMist }]}>
                  <AppIcon name="wallet" size={16} color={theme.primary} weight="fill" />
                </View>
                <Text style={[styles.cardTitle, { color: theme.ink, flex: 1 }]}>Tổng quan ngân sách</Text>
                <View
                  style={[
                    styles.statusChip,
                    {
                      backgroundColor:
                        budget.status === 'OVER_BUDGET'
                          ? theme.dangerSoft
                          : budget.status === 'NEAR_LIMIT'
                            ? theme.warningSoft
                            : theme.successSoft,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.statusChipText,
                      {
                        color:
                          budget.status === 'OVER_BUDGET'
                            ? theme.danger
                            : budget.status === 'NEAR_LIMIT'
                              ? theme.warning
                              : theme.success,
                      },
                    ]}
                  >
                    {budget.status === 'OVER_BUDGET'
                      ? 'Vượt ngân sách'
                      : budget.status === 'NEAR_LIMIT'
                        ? 'Sắp chạm mức'
                        : 'Cân đối tốt'}
                  </Text>
                </View>
              </View>

              <View style={styles.kpiGrid}>
                <View style={[styles.kpiBox, { backgroundColor: theme.bg }]}>
                  <Text style={[styles.kpiLabel, { color: theme.muted }]}>Ngân sách đặt ra</Text>
                  <Text style={[styles.kpiValue, { color: theme.ink }]}>
                    {budget.budget_vnd ? formatCurrencyVnd(budget.budget_vnd, '0 VND') : 'Chưa đặt'}
                  </Text>
                </View>
                <View style={[styles.kpiBox, { backgroundColor: theme.bg }]}>
                  <Text style={[styles.kpiLabel, { color: theme.muted }]}>Ước tính lịch trình</Text>
                  <Text style={[styles.kpiValue, { color: theme.primary }]}>
                    {formatCurrencyVnd(budget.total_estimated_vnd, '0 VND')}
                  </Text>
                </View>
                <View style={[styles.kpiBox, { backgroundColor: theme.bg }]}>
                  <Text style={[styles.kpiLabel, { color: theme.muted }]}>Thực tế đã chi</Text>
                  <Text style={[styles.kpiValue, { color: theme.accent }]}>
                    {formatCurrencyVnd(budget.actual_spent_vnd, '0 VND')}
                  </Text>
                </View>
                <View style={[styles.kpiBox, { backgroundColor: theme.bg }]}>
                  <Text style={[styles.kpiLabel, { color: theme.muted }]}>Dự kiến còn lại</Text>
                  <Text
                    style={[
                      styles.kpiValue,
                      {
                        color:
                          budget.estimated_remaining_vnd !== null && budget.estimated_remaining_vnd < 0
                            ? theme.danger
                            : theme.success,
                      },
                    ]}
                  >
                    {budget.estimated_remaining_vnd !== null
                      ? budget.estimated_remaining_vnd < 0
                        ? `-${formatCurrencyVnd(Math.abs(budget.estimated_remaining_vnd), '0 VND')}`
                        : formatCurrencyVnd(budget.estimated_remaining_vnd, '0 VND')
                      : '—'}
                  </Text>
                </View>
              </View>

              {/* Estimated Breakdown */}
              <View style={{ gap: 4, marginTop: 4 }}>
                <Text style={[styles.miniHead, { color: theme.muted }]}>
                  Dự toán: Lưu trú {formatCurrencyVnd(budget.stay_estimated_vnd, '0 VND')} · Di chuyển{' '}
                  {formatCurrencyVnd(budget.transport_estimated_vnd, '0 VND')} · Ăn uống{' '}
                  {formatCurrencyVnd(budget.food_estimated_vnd, '0 VND')} · Hoạt động{' '}
                  {formatCurrencyVnd(budget.activities_estimated_vnd, '0 VND')}
                </Text>
                {budget.remaining_budget_vnd !== null && budget.actual_spent_vnd > 0 && (
                  <Text style={[styles.miniHead, { color: theme.inkSecondary }]}>
                    Còn lại theo thực chi: {formatCurrencyVnd(Math.max(0, budget.remaining_budget_vnd), '0 VND')}
                  </Text>
                )}
              </View>
            </View>

            {/* Quick Add Expense */}
            <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
              <View style={styles.cardHeaderRow}>
                <View style={[styles.cardIconBox, { backgroundColor: theme.paletteMist }]}>
                  <AppIcon name="plusCircle" size={16} color={theme.primary} weight="fill" />
                </View>
                <Text style={[styles.cardTitle, { color: theme.ink }]}>Ghi nhanh khoản chi thực tế</Text>
              </View>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                {(Object.keys(EXPENSE_CAT_LABELS) as ExpenseCategoryV3[]).map(cat => {
                  const active = expenseCategory === cat;
                  return (
                    <Pressable
                      key={cat}
                      onPress={() => setExpenseCategory(cat)}
                      style={[
                        styles.miniChip,
                        {
                          backgroundColor: active ? theme.primary : theme.bg,
                          borderColor: active ? theme.primary : theme.border,
                        },
                      ]}
                    >
                      <Text style={[styles.miniChipText, { color: active ? '#FFFFFF' : theme.ink }]}>
                        {EXPENSE_CAT_LABELS[cat]}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>

              <View style={{ flexDirection: 'row', gap: 8 }}>
                <TextInput
                  value={expenseTitle}
                  onChangeText={setExpenseTitle}
                  placeholder="Nội dung chi (vd: Ăn trưa bún bò)"
                  placeholderTextColor={theme.muted}
                  style={[styles.input, { flex: 1.4, backgroundColor: theme.bg, borderColor: theme.border, color: theme.ink }]}
                />
                <TextInput
                  value={expenseAmount}
                  onChangeText={setExpenseAmount}
                  keyboardType="numeric"
                  placeholder="Số tiền (VNĐ)"
                  placeholderTextColor={theme.muted}
                  style={[styles.input, { flex: 1, backgroundColor: theme.bg, borderColor: theme.border, color: theme.ink }]}
                />
              </View>

              <ActionButton
                label="Ghi nhận khoản chi"
                icon="plusCircle"
                loading={busyAction}
                onPress={() => void handleAddExpense()}
              />
            </View>

            {/* Expense List */}
            <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
              <View style={styles.cardHeaderRow}>
                <View style={[styles.cardIconBox, { backgroundColor: theme.paletteMist }]}>
                  <AppIcon name="list" size={16} color={theme.primary} weight="bold" />
                </View>
                <Text style={[styles.cardTitle, { color: theme.ink }]}>
                  Lịch sử chi tiêu ({activeTrip.expenses.length})
                </Text>
              </View>
              {activeTrip.expenses.length === 0 ? (
                <Text style={[styles.emptyDaySub, { color: theme.muted }]}>
                  Chưa có khoản chi nào được ghi nhận. Bạn cũng có thể nhắn Trợ lý AI: &ldquo;Vừa ăn
                  trưa hết 150k&rdquo;.
                </Text>
              ) : (
                activeTrip.expenses.map(ex => (
                  <View key={ex.expense_id} style={[styles.listRow, { borderTopColor: theme.border }]}>
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text style={[styles.rowTitle, { color: theme.ink }]}>{ex.title}</Text>
                      <Text style={[styles.rowSub, { color: theme.muted }]}>
                        {EXPENSE_CAT_LABELS[ex.category]}
                        {ex.day_number ? ` · Ngày ${ex.day_number}` : ''}
                      </Text>
                    </View>
                    <Text style={[styles.rowAmount, { color: theme.ink }]}>
                      {formatCurrencyVnd(ex.amount_vnd, '0 VND')}
                    </Text>
                    <Pressable
                      onPress={() =>
                        void deleteExpenseV3(activeTrip.trip_id, ex.expense_id).then(setActiveTrip)
                      }
                      hitSlop={8}
                    >
                      <AppIcon name="trash" size={16} color={theme.muted} weight="regular" />
                    </Pressable>
                  </View>
                ))
              )}
            </View>
          </View>
        )}
      </ScrollView>

      {/* Trip Switcher Modal */}
      <Modal visible={switcherOpen} animationType="slide" transparent onRequestClose={() => setSwitcherOpen(false)}>
        <View style={[styles.backdrop, { backgroundColor: theme.scrim }]}>
          <View style={[styles.sheet, { backgroundColor: theme.bg, borderColor: theme.border }]}>
            <View style={[styles.handle, { backgroundColor: theme.borderStrong }]} />
            <View style={styles.sheetHeader}>
              <Text style={[styles.sheetTitle, { color: theme.ink }]}>Chuyến đi của tôi ({trips.length})</Text>
              <Pressable
                onPress={() => setSwitcherOpen(false)}
                accessibilityRole="button"
                accessibilityLabel="Đóng danh sách chuyến đi"
                style={[styles.sheetCloseBtn, { backgroundColor: theme.surface, borderColor: theme.border }]}
              >
                <AppIcon name="close" size={18} color={theme.ink} weight="bold" />
              </Pressable>
            </View>

            <ScrollView contentContainerStyle={{ gap: 8, paddingBottom: 16 }}>
              {trips.map(t => {
                const active = t.trip_id === activeTrip.trip_id;
                return (
                  <View
                    key={t.trip_id}
                    style={[
                      styles.switcherRow,
                      {
                        backgroundColor: active ? theme.primarySoft : theme.surface,
                        borderColor: active ? theme.primary : theme.border,
                      },
                    ]}
                  >
                    <Pressable
                      onPress={() => {
                        void selectTrip(t.trip_id);
                        setSelectedDay(1);
                        setSwitcherOpen(false);
                      }}
                      style={{ flex: 1, gap: 2 }}
                    >
                      <Text style={[styles.rowTitle, { color: active ? theme.primary : theme.ink }]}>
                        {t.title}
                      </Text>
                      <Text style={[styles.rowSub, { color: theme.muted }]}>
                        {t.destination_name} · {t.start_date} → {t.end_date} · {t.total_items ?? 0} điểm
                      </Text>
                    </Pressable>
                    <View style={styles.switcherActions}>
                      <Pressable
                        onPress={() => {
                          setSwitcherOpen(false);
                          setRenamingTrip({
                            trip_id: t.trip_id,
                            title: t.title,
                            destination_name: t.destination_name,
                            start_date: t.start_date,
                            end_date: t.end_date,
                          });
                        }}
                        accessibilityRole="button"
                        accessibilityLabel={`Đổi tên ${t.title}`}
                        style={[
                          styles.switcherIconBtn,
                          { backgroundColor: theme.paletteIce, borderColor: theme.primaryBorder },
                        ]}
                      >
                        <AppIcon name="pencil" size={14} color={theme.primary} weight="fill" />
                      </Pressable>
                      <Pressable
                        onPress={() => void handleDeleteTrip(t.trip_id)}
                        accessibilityRole="button"
                        accessibilityLabel={`Xóa ${t.title}`}
                        style={[
                          styles.switcherIconBtn,
                          { backgroundColor: theme.dangerSoft, borderColor: theme.dangerBorder },
                        ]}
                      >
                        <AppIcon name="trash" size={14} color={theme.danger} weight="fill" />
                      </Pressable>
                    </View>
                  </View>
                );
              })}

              <ActionButton
                label="Tạo chuyến đi mới"
                icon="plus"
                onPress={() => {
                  setSwitcherOpen(false);
                  setWizardOpen(true);
                }}
              />
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* Smart In-Place Add Stop Modal (Search + Day Suggestions + AI Tradeoff Preview) */}
      <SmartAddStopModal
        visible={quickAddOpen}
        trip={activeTrip}
        initialDayNumber={selectedDay}
        onClose={() => setQuickAddOpen(false)}
        onAdded={(updatedTrip, dayNum, msg) => {
          setActiveTrip(updatedTrip);
          setSelectedDay(dayNum);
          void refreshTrips(updatedTrip.trip_id);
          showToast(msg);
        }}
      />

      <RenameTripModal
        visible={Boolean(renamingTrip)}
        trip={renamingTrip}
        onClose={() => setRenamingTrip(null)}
        onRename={handleRenameTrip}
      />

      <TripWizardModal
        visible={wizardOpen}
        initialDestination={activeDestination}
        onClose={() => setWizardOpen(false)}
        onCreated={t => {
          setActiveTrip(t);
          setSelectedDay(1);
          setTab('ITINERARY');
        }}
      />

      <EditItemSheet
        visible={Boolean(editingItem)}
        tripId={activeTrip.trip_id}
        item={editingItem}
        currentDayNumber={selectedDay}
        days={activeTrip.days}
        onClose={() => setEditingItem(null)}
        onUpdated={t => {
          setActiveTrip(t);
          showToast('Đã cập nhật điểm dừng.');
        }}
      />

      <SmartReplanSheet
        visible={replanOpen}
        tripId={activeTrip.trip_id}
        dayNumber={selectedDay}
        onClose={() => setReplanOpen(false)}
        onApplied={t => {
          setActiveTrip(t);
          showToast('Đã áp dụng lịch trình mới.');
        }}
      />

      <VerifiedCheckinModal
        visible={Boolean(checkinItem)}
        tripId={activeTrip.trip_id}
        item={checkinItem}
        onClose={() => setCheckinItem(null)}
        onSuccess={(updatedTrip, feedbackMsg) => {
          setActiveTrip(updatedTrip);
          showToast(feedbackMsg);
        }}
        onQueuedOffline={msg => {
          setOfflineQueueCount(c => c + 1);
          showToast(msg);
        }}
      />

      <TripCompletionModal
        visible={completionOpen}
        trip={activeTrip}
        onClose={() => setCompletionOpen(false)}
        onCompleted={completedTrip => {
          setActiveTrip(completedTrip);
          void refreshTrips(completedTrip.trip_id);
          void refreshPassport();
          showToast('Đã chốt chuyến đi & cập nhật Nhật ký!');
        }}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, minHeight: 0, overflow: 'hidden' },
  mainScroll: { flex: 1, minHeight: 0 },
  emptyHost: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.xl,
    gap: 10,
  },
  emptyIconBox: {
    width: 76,
    height: 76,
    borderRadius: radius.xl,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  emptyHeading: {
    fontSize: 21,
    fontFamily: fonts.sansBold,
  },
  emptySub: {
    fontSize: 13.5,
    fontFamily: fonts.sans,
    textAlign: 'center',
    lineHeight: 20,
    maxWidth: 360,
  },
  header: {
    borderBottomWidth: 1,
    paddingHorizontal: spacing.md,
    paddingTop: 10,
    paddingBottom: 10,
    gap: 10,
  },
  headerTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    maxWidth: 760,
    width: '100%',
    alignSelf: 'center',
  },
  tripSwitcherBtn: {
    flex: 1,
  },
  tripTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  headerTitle: {
    fontSize: surfaceMetrics.screenTitleSize,
    lineHeight: surfaceMetrics.screenTitleLineHeight,
    fontFamily: fonts.sansExtraBold,
    letterSpacing: -0.35,
    flexShrink: 1,
  },
  headerSub: {
    fontSize: 12.5,
    lineHeight: 19,
    fontFamily: fonts.sans,
    marginTop: 3,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexShrink: 0,
  },
  headerRenameBtn: {
    width: 38,
    height: 38,
    borderRadius: surfaceMetrics.controlRadius,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  createPill: {
    height: 38,
    paddingHorizontal: 13,
    borderRadius: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    flexShrink: 0,
  },
  createPillText: {
    color: '#FFFFFF',
    fontSize: 12.5,
    fontFamily: fonts.sansBold,
    includeFontPadding: false,
  },
  segBar: {
    flexDirection: 'row',
    borderRadius: 10,
    borderWidth: 1,
    padding: 3,
    gap: 3,
    maxWidth: 760,
    width: '100%',
    alignSelf: 'center',
  },
  segBtn: {
    flex: 1,
    height: 34,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  segLabel: {
    fontSize: 12,
    includeFontPadding: false,
  },
  toastBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: spacing.md,
    marginTop: 8,
    paddingHorizontal: 13,
    paddingVertical: 11,
    borderRadius: surfaceMetrics.toastRadius,
    borderWidth: 1,
  },
  toastText: {
    flex: 1,
    fontSize: 12.5,
    fontFamily: fonts.sansBold,
  },
  content: {
    padding: spacing.md,
    paddingBottom: 32,
    gap: 18,
    maxWidth: 760,
    width: '100%',
    alignSelf: 'center',
  },
  dayRow: {
    gap: 8,
    paddingRight: 8,
  },
  dayPill: {
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: surfaceMetrics.controlRadius,
    borderWidth: 1,
    gap: 1,
  },
  dayPillTitle: {
    fontSize: 13.5,
    fontFamily: fonts.sansBold,
  },
  dayPillSub: {
    fontSize: 11,
    fontFamily: fonts.sans,
  },
  daySummaryCard: {
    padding: 16,
    borderRadius: surfaceMetrics.cardRadius,
    borderWidth: 1,
    gap: 12,
  },
  daySummaryTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  dayTitle: {
    fontSize: surfaceMetrics.sectionTitleSize,
    lineHeight: surfaceMetrics.sectionTitleLineHeight,
    fontFamily: fonts.sansBold,
  },
  dayMeta: {
    fontSize: 12.5,
    lineHeight: 19,
    fontFamily: fonts.sans,
  },
  dayWeatherPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: surfaceMetrics.chipRadius,
  },
  dayWeatherText: {
    fontSize: 12,
    fontFamily: fonts.monoBold,
  },
  actionRow: {
    gap: 8,
    paddingRight: 6,
  },
  dayActionBtn: {
    height: 34,
    paddingHorizontal: 11,
    borderRadius: 8,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  dayActionText: {
    fontSize: 12,
    fontFamily: fonts.sansBold,
    includeFontPadding: false,
  },
  emptyDayCard: {
    padding: 24,
    borderRadius: surfaceMetrics.cardRadius,
    borderWidth: 1,
    alignItems: 'center',
    gap: 8,
  },
  emptyDayTitle: {
    fontSize: 15,
    fontFamily: fonts.sansBold,
  },
  emptyDaySub: {
    fontSize: 13.5,
    fontFamily: fonts.sans,
    lineHeight: 22,
  },
  linearContainer: {
    gap: 12,
  },
  linearProgressCard: {
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderRadius: surfaceMetrics.controlRadius,
    borderWidth: 1,
    gap: 8,
  },
  linearProgressTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    flexWrap: 'wrap',
  },
  linearProgressLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 1,
  },
  linearProgressSpan: {
    fontSize: 13,
    fontFamily: fonts.monoBold,
  },
  linearProgressCount: {
    fontSize: 12.5,
    fontFamily: fonts.sansSemiBold,
  },
  linearProgressPill: {
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: surfaceMetrics.chipRadius,
  },
  linearProgressPillText: {
    fontSize: 11.5,
    fontFamily: fonts.sansBold,
  },
  linearProgressTrack: {
    height: 4,
    borderRadius: 2,
    overflow: 'hidden',
    width: '100%',
  },
  linearProgressFill: {
    height: '100%',
    borderRadius: 2,
  },
  linearTimelineList: {
    gap: 0,
  },
  linearTimeColSpacer: {
    width: 84,
    marginRight: 10,
    flexShrink: 0,
  },
  linearTransitTimeCol: {
    width: 84,
    marginRight: 10,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  linearTimeCol: {
    width: 84,
    marginRight: 10,
    paddingTop: 12,
    paddingBottom: 12,
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 4,
    flexShrink: 0,
  },
  linearTerminalTimeCol: {
    width: 84,
    marginRight: 10,
    paddingTop: 12,
    alignItems: 'center',
    gap: 2,
    flexShrink: 0,
  },
  linearTimeStart: {
    fontSize: 13.5,
    fontFamily: fonts.monoBold,
    lineHeight: 17,
  },
  linearDwellSpan: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 34,
    gap: 2,
  },
  linearDwellLine: {
    width: 1.5,
    flex: 1,
    minHeight: 6,
    borderRadius: 1,
  },
  linearDwellBadge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: surfaceMetrics.chipRadius,
    borderWidth: 1,
  },
  linearDwellText: {
    fontSize: 10,
    fontFamily: fonts.sansBold,
    includeFontPadding: false,
  },
  linearTimeEnd: {
    fontSize: 12.5,
    fontFamily: fonts.monoBold,
    lineHeight: 16,
  },
  linearTerminalTime: {
    fontSize: 12,
    fontFamily: fonts.sansBold,
    lineHeight: 16,
  },
  linearRailCol: {
    width: 30,
    alignItems: 'center',
    flexShrink: 0,
  },
  linearRailSegFill: {
    flex: 1,
    width: 2,
    minHeight: 8,
  },
  linearRailTop: {
    width: 2,
    height: 16,
  },
  linearRailBottom: {
    flex: 1,
    width: 2,
    minHeight: 14,
  },
  linearTransitRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
  },
  linearTransitDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    borderWidth: 1,
  },
  linearTransitBody: {
    flex: 1,
    marginLeft: 10,
    paddingVertical: 5,
    justifyContent: 'center',
  },
  linearTransitChip: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: surfaceMetrics.chipRadius,
    borderWidth: 1,
  },
  linearTransitText: {
    fontSize: 11.5,
    fontFamily: fonts.sansSemiBold,
  },
  linearPeriodRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
  },
  linearPeriodDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    borderWidth: 2,
  },
  linearPeriodBody: {
    flex: 1,
    marginLeft: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 7,
  },
  linearPeriodPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: surfaceMetrics.chipRadius,
    borderWidth: 1,
  },
  linearPeriodText: {
    fontSize: 10.5,
    fontFamily: fonts.sansExtraBold,
    letterSpacing: 0.55,
  },
  linearPeriodRule: {
    flex: 1,
    height: 1,
  },
  linearStopRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
  },
  linearNode: {
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  linearCard: {
    flex: 1,
    marginLeft: 10,
    padding: 14,
    borderRadius: surfaceMetrics.cardRadius,
    borderWidth: 1,
    gap: 10,
  },
  linearCardBody: {
    gap: 6,
  },
  linearInlineTimePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: surfaceMetrics.chipRadius,
    borderWidth: 1,
  },
  linearInlineTimeText: {
    fontSize: 11,
    fontFamily: fonts.monoBold,
  },
  linearInlineDash: {
    width: 8,
    height: 1.5,
    borderRadius: 1,
  },
  linearInlineDwellChip: {
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: surfaceMetrics.chipRadius,
  },
  linearInlineDwellText: {
    fontSize: 10,
    fontFamily: fonts.sansBold,
  },
  linearAddrRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  stopDetailCaret: {
    marginLeft: 'auto',
    alignSelf: 'center',
  },
  stayDetailLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  orderNum: {
    color: '#FFFFFF',
    fontSize: 12,
    fontFamily: fonts.monoBold,
  },
  stopTopLine: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  stopCatPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: surfaceMetrics.chipRadius,
  },
  stopCatText: {
    fontSize: 10.5,
    fontFamily: fonts.sansBold,
  },
  stopCost: {
    fontSize: 12,
    fontFamily: fonts.monoBold,
  },
  codePill: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: radius.sm,
  },
  codeText: {
    fontSize: 10.5,
    fontFamily: fonts.monoBold,
  },
  stopTitle: {
    fontSize: 15.5,
    fontFamily: fonts.sansBold,
    lineHeight: 23,
  },
  stopAddr: {
    fontSize: 12.5,
    lineHeight: 19,
    fontFamily: fonts.sans,
  },
  stopNote: {
    fontSize: 12.5,
    fontFamily: fonts.sans,
    lineHeight: 21,
  },
  stopControls: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: 8,
  },
  miniCtrl: {
    height: 32,
    paddingHorizontal: 10,
    borderRadius: 8,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
  },
  miniCtrlText: {
    fontSize: 11.5,
    fontFamily: fonts.sansSemiBold,
    includeFontPadding: false,
  },
  orderArrows: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  arrowBtn: {
    width: 32,
    height: 32,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  mapActionsBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  mapChipBtn: {
    flex: 1,
    height: 40,
    paddingHorizontal: 12,
    borderRadius: 10,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  mapChipText: {
    fontSize: 12.5,
    fontFamily: fonts.sansBold,
    includeFontPadding: false,
  },
  mapLoader: {
    height: 300,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  routeSummaryBar: {
    padding: 13,
    borderRadius: radius.md,
    borderWidth: 1,
    gap: 2,
  },
  routeSummaryTitle: {
    fontSize: 14,
    fontFamily: fonts.sansBold,
  },
  routeSummaryMeta: {
    fontSize: 12.5,
    fontFamily: fonts.monoBold,
  },
  sectionLabel: {
    fontSize: 14,
    fontFamily: fonts.sansBold,
  },
  essentialRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 11,
    borderRadius: radius.md,
    borderWidth: 1,
  },
  essName: {
    fontSize: 13.5,
    fontFamily: fonts.sansBold,
  },
  essSub: {
    fontSize: 12,
    fontFamily: fonts.sans,
  },
  card: {
    padding: 16,
    borderRadius: surfaceMetrics.cardRadius,
    borderWidth: 1,
    gap: 12,
  },
  cardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  cardIconBox: {
    width: surfaceMetrics.iconBoxSize,
    height: surfaceMetrics.iconBoxSize,
    borderRadius: surfaceMetrics.iconBoxRadius,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  cardTitle: {
    fontSize: surfaceMetrics.sectionTitleSize,
    lineHeight: surfaceMetrics.sectionTitleLineHeight,
    fontFamily: fonts.sansBold,
  },
  stayName: {
    fontSize: 15,
    fontFamily: fonts.sansBold,
  },
  stayAddr: {
    fontSize: 12.5,
    fontFamily: fonts.sans,
  },
  stayPrice: {
    fontSize: 13.5,
    fontFamily: fonts.monoBold,
    marginTop: 2,
  },
  linkAction: {
    fontSize: 13,
    fontFamily: fonts.sansBold,
  },
  inlineForm: {
    padding: 12,
    borderRadius: radius.md,
    borderWidth: 1,
    gap: 8,
  },
  miniChip: {
    height: 32,
    paddingHorizontal: 10,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  miniChipText: {
    fontSize: 12,
    fontFamily: fonts.sansSemiBold,
    includeFontPadding: false,
  },
  input: {
    minHeight: surfaceMetrics.inputHeight,
    borderRadius: surfaceMetrics.controlRadius,
    borderWidth: 1,
    paddingHorizontal: 12,
    fontSize: 13.5,
    fontFamily: fonts.sans,
  },
  squareAddBtn: {
    width: surfaceMetrics.inputHeight,
    height: surfaceMetrics.inputHeight,
    borderRadius: surfaceMetrics.controlRadius,
    alignItems: 'center',
    justifyContent: 'center',
  },
  listRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingTop: 10,
    borderTopWidth: 1,
  },
  checkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingTop: 10,
    borderTopWidth: 1,
  },
  rowTitle: {
    fontSize: 14,
    fontFamily: fonts.sansSemiBold,
  },
  rowSub: {
    fontSize: 12,
    fontFamily: fonts.sans,
  },
  rowAmount: {
    fontSize: 13,
    fontFamily: fonts.monoBold,
  },
  statusChip: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: surfaceMetrics.chipRadius,
  },
  statusChipText: {
    fontSize: 11.5,
    fontFamily: fonts.sansBold,
  },
  kpiGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  kpiBox: {
    width: '47.5%',
    flexGrow: 1,
    padding: 11,
    borderRadius: radius.md,
    gap: 3,
  },
  kpiLabel: {
    fontSize: 11.5,
    fontFamily: fonts.sans,
  },
  kpiValue: {
    fontSize: 16,
    fontFamily: fonts.monoBold,
  },
  miniHead: {
    fontSize: 12,
    fontFamily: fonts.sans,
    lineHeight: 18,
  },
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
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sheetCloseBtn: {
    width: surfaceMetrics.closeBtnSize,
    height: surfaceMetrics.closeBtnSize,
    borderRadius: surfaceMetrics.controlRadius,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetTitle: {
    fontSize: 18,
    fontFamily: fonts.sansBold,
  },
  switcherRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: surfaceMetrics.tileRadius,
    borderWidth: 1,
  },
  switcherActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 0,
  },
  switcherIconBtn: {
    width: 32,
    height: 32,
    borderRadius: surfaceMetrics.chipRadius,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fixedBadgePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: surfaceMetrics.chipRadius,
  },
  fixedBadgeText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontFamily: fonts.sansExtraBold,
    letterSpacing: 0.4,
  },
  editPillBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    height: 32,
    borderRadius: surfaceMetrics.chipRadius,
    borderWidth: 1,
  },
  editPillText: {
    fontSize: 12,
    fontFamily: fonts.sansBold,
  },
  returnStayCard: {
    flex: 1,
    marginLeft: 10,
    flexDirection: 'row',
    alignItems: 'flex-start',
    padding: 14,
    borderRadius: surfaceMetrics.cardRadius,
    borderWidth: 1,
    borderLeftWidth: 3,
  },
  returnStayTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  flexibleTimePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: surfaceMetrics.chipRadius,
    borderWidth: 1,
  },
  flexibleTimeText: {
    fontSize: 11,
    fontFamily: fonts.sansBold,
  },
  returnPinnedTag: {
    fontSize: 11,
    fontFamily: fonts.sansSemiBold,
  },
  returnStayTitle: {
    fontSize: 14.5,
    fontFamily: fonts.sansBold,
    lineHeight: 20,
  },
  returnStayHint: {
    fontSize: 12,
    fontFamily: fonts.sans,
    lineHeight: 18,
  },
  completionBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 13,
    borderRadius: surfaceMetrics.cardRadius,
    borderWidth: 1,
  },
  completionBannerTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  completionBannerTitle: {
    flex: 1,
    fontSize: 13,
    fontFamily: fonts.sansBold,
  },
  completionBannerSub: {
    fontSize: 12,
    fontFamily: fonts.sans,
    lineHeight: 17,
  },
  completionBannerBtn: {
    paddingHorizontal: 13,
    paddingVertical: 9,
    borderRadius: surfaceMetrics.controlRadius,
  },
  completionBannerBtnText: {
    fontSize: 12,
    fontFamily: fonts.sansBold,
    color: '#FFFFFF',
  },
});
