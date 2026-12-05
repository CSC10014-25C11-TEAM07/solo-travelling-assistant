import { Image } from 'expo-image';
import * as Location from 'expo-location';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  LiquidGlassCard,
  LiquidGlassPressable,
  SylvanScene,
} from '@/components/glass/LiquidGlass';
import { LiveJourneyMap } from '@/components/map/LiveJourneyMap';
import { AppIcon } from '@/components/ui/AppIcon';
import {
  ActionButton,
  BadgePill,
  IconBadge,
  SectionHeader,
} from '@/components/ui/travel-primitives';
import { PlanBuilderModal } from '@/components/v2/PlanBuilderModal';
import { QuickAdaptSheet } from '@/components/v2/QuickAdaptSheet';
import { markDone, resolveAssetUrl } from '@/features/plan/api';
import { useAssistant } from '@/features/v2/context';
import {
  addJournalEntry,
  getMapData,
  getTripRecap,
  manageSafetyTimer,
  simulateRide,
  updateLiveLocation,
  type MapData,
  type QuickAdaptOption,
  type QuickAdaptScenario,
  type TripRecap,
} from '@/services/v2-api';
import { useAppTheme } from '@/theme/ThemeProvider';
import {
  fonts,
  formatVnd,
  getPhaseMeta,
  radius,
  spacing,
  type AppIconName,
} from '@/theme/highland';

const QUICK_ADAPT_BUTTONS: { id: QuickAdaptScenario; label: string; icon: AppIconName }[] = [
  { id: 'RAIN', label: 'Mưa', icon: 'rain' },
  { id: 'FATIGUE', label: 'Mệt / Nghỉ', icon: 'coffee' },
  { id: 'TRAFFIC_INCIDENT', label: 'Kẹt đèo', icon: 'warning' },
  { id: 'VEHICLE_FUEL', label: 'Xăng / Sửa xe', icon: 'wrench' },
  { id: 'CUSTOM_AI', label: 'Hỏi AI', icon: 'chat' },
];

const MOOD_OPTIONS: {
  id: 'AMAZING' | 'GREAT' | 'RAINY' | 'TIRED';
  label: string;
  icon: AppIconName;
}[] = [
  { id: 'AMAZING', label: 'Quá đỉnh', icon: 'star' },
  { id: 'GREAT', label: 'Rất chill', icon: 'smile' },
  { id: 'RAINY', label: 'Mưa thơ', icon: 'rain' },
  { id: 'TIRED', label: 'Hơi mệt', icon: 'coffee' },
];

export default function TripAndLiveMapScreen() {
  const { enriched, setEnriched, refreshTrip, demoSimEnabled, setDemoSimEnabled } = useAssistant();
  const { theme } = useAppTheme();
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const [segment, setSegment] = useState<'MAP' | 'TIMELINE' | 'RECAP'>('MAP');
  const [selectedDay, setSelectedDay] = useState(1);
  const [mapData, setMapData] = useState<MapData | null>(null);
  const [mapLoading, setMapLoading] = useState(false);
  const [mapInteracting, setMapInteracting] = useState(false);
  const [focusRider, setFocusRider] = useState(false);
  const [mapFullscreen, setMapFullscreen] = useState(false);
  const [simProgress, setSimProgress] = useState(0.0);
  const [simBusyKey, setSimBusyKey] = useState<string | null>(null);
  const [activeSimEvent, setActiveSimEvent] = useState<
    'NONE' | 'RAIN_BAOLOC' | 'TRAFFIC_PRENN' | 'FATIGUE' | 'RAIN_DALAT'
  >('NONE');
  const [simError, setSimError] = useState('');
  const [proactiveAlert, setProactiveAlert] = useState<{
    scenario: QuickAdaptScenario;
    title: string;
    message: string;
  } | null>(null);

  const [adaptOpen, setAdaptOpen] = useState(false);
  const [adaptScenario, setAdaptScenario] = useState<QuickAdaptScenario | null>(null);
  const [previewOpt, setPreviewOpt] = useState<QuickAdaptOption | null>(null);
  const [planOpen, setPlanOpen] = useState(false);

  const [busyActivityId, setBusyActivityId] = useState<string | null>(null);
  const [safetyMsg, setSafetyMsg] = useState('');
  const [safetyBusy, setSafetyBusy] = useState(false);

  const [recap, setRecap] = useState<TripRecap | null>(null);
  const [jPlace, setJPlace] = useState('');
  const [jNote, setJNote] = useState('');
  const [jCost, setJCost] = useState('');
  const [jMood, setJMood] = useState<'AMAZING' | 'GREAT' | 'TIRED' | 'RAINY'>('AMAZING');
  const [savingJournal, setSavingJournal] = useState(false);

  const itinerary = enriched?.itinerary ?? null;
  const itineraryId = itinerary?.itinerary_id ?? null;
  const itineraryVersion = itinerary?.version ?? 0;

  useFocusEffect(
    useCallback(() => {
      void refreshTrip();
    }, [refreshTrip])
  );

  const loadMap = useCallback(
    async (dayNum: number) => {
      if (!itineraryId) return;
      setMapLoading(true);
      try {
        const data = await getMapData(itineraryId, dayNum);
        setMapData(data);
        if (data.tracking?.simulation_progress) {
          setSimProgress(data.tracking.simulation_progress);
        }
      } catch {
        // preserve previous map if transient error
      } finally {
        setMapLoading(false);
      }
    },
    [itineraryId]
  );

  const effectiveDay = itinerary ? Math.min(selectedDay, itinerary.days.length) : 1;

  // Re-fetch live map & Google Maps URL immediately whenever itinerary version changes (ADAPT / Check-in)!
  useEffect(() => {
    if (!itineraryId) return;
    let active = true;
    getMapData(itineraryId, effectiveDay)
      .then(data => {
        if (!active) return;
        setMapData(data);
        if (data.tracking?.simulation_progress) {
          setSimProgress(data.tracking.simulation_progress);
        }
      })
      .catch(() => null);
    return () => {
      active = false;
    };
  }, [itineraryId, itineraryVersion, effectiveDay]);

  useEffect(() => {
    if (segment === 'RECAP' && itineraryId) {
      getTripRecap(itineraryId)
        .then(setRecap)
        .catch(() => null);
    }
  }, [segment, itineraryId, itineraryVersion]);

  async function handleRealGps() {
    if (!itinerary) return;
    try {
      if (Platform.OS === 'web' && typeof navigator !== 'undefined' && navigator.geolocation) {
        navigator.geolocation.getCurrentPosition(
          async pos => {
            await updateLiveLocation(
              itinerary.itinerary_id,
              pos.coords.latitude,
              pos.coords.longitude,
              effectiveDay
            );
            setDemoSimEnabled(false);
            setFocusRider(true);
            await loadMap(effectiveDay);
          },
          () =>
            setSafetyMsg(
              'Trình duyệt chưa cấp quyền GPS — bạn có thể bật chế độ Mô phỏng Demo để thử ngay!'
            )
        );
        return;
      }
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') {
        setSafetyMsg('Chưa có quyền truy cập GPS. Bạn có thể dùng nút Mô phỏng Demo ở góc bản đồ!');
        return;
      }
      const loc = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      await updateLiveLocation(
        itinerary.itinerary_id,
        loc.coords.latitude,
        loc.coords.longitude,
        effectiveDay
      );
      setDemoSimEnabled(false);
      setFocusRider(true);
      await loadMap(effectiveDay);
    } catch {
      setSafetyMsg('Không đọc được GPS hiện tại. Hãy bật chế độ Mô phỏng để trình diễn!');
    }
  }

  async function runSimulator(
    progress: number,
    injectEvent: 'NONE' | 'RAIN_BAOLOC' | 'TRAFFIC_PRENN' | 'FATIGUE' | 'RAIN_DALAT' = 'NONE'
  ) {
    if (!itinerary || simBusyKey) return;
    const key = injectEvent === 'NONE' ? `prog-${progress}` : injectEvent;
    const fallbackScenarioMap: Record<
      Exclude<typeof injectEvent, 'NONE'>,
      QuickAdaptScenario
    > = {
      RAIN_BAOLOC: 'RAIN',
      TRAFFIC_PRENN: 'TRAFFIC_INCIDENT',
      RAIN_DALAT: 'RAIN',
      FATIGUE: 'FATIGUE',
    };

    setSimBusyKey(key);
    setSimError('');
    setSimProgress(progress);
    setActiveSimEvent(injectEvent);
    setDemoSimEnabled(true);
    setFocusRider(true);

    try {
      const res = await simulateRide(itinerary.itinerary_id, {
        enabled: true,
        progress,
        day_number: effectiveDay,
        inject_event: injectEvent,
      });
      setProactiveAlert(res.proactive_alert);
      await loadMap(effectiveDay);
      await refreshTrip();
      if (injectEvent !== 'NONE') {
        const nextScenario = res.proactive_alert?.scenario ?? fallbackScenarioMap[injectEvent];
        setAdaptScenario(nextScenario);
        setAdaptOpen(true);
      }
    } catch (e) {
      setSimError(
        e instanceof Error
          ? e.message
          : 'Không kết nối được máy chủ mô phỏng — vẫn mở 1-Tap ADAPT ngay.'
      );
      if (injectEvent !== 'NONE') {
        setAdaptScenario(fallbackScenarioMap[injectEvent]);
        setAdaptOpen(true);
      }
    } finally {
      setSimBusyKey(null);
    }
  }

  async function handleMarkDone(activityId: string) {
    if (!itinerary || busyActivityId) return;
    setBusyActivityId(activityId);
    try {
      await markDone(itinerary.itinerary_id, activityId, itinerary.version);
      await refreshTrip();
      await loadMap(effectiveDay);
    } finally {
      setBusyActivityId(null);
    }
  }

  async function handleSafetyTimer(action: 'START' | 'CHECK_IN' | 'CANCEL') {
    if (!itinerary || safetyBusy) return;
    setSafetyBusy(true);
    try {
      const res = await manageSafetyTimer(itinerary.itinerary_id, {
        action,
        duration_minutes: 45,
        checkpoint_note:
          effectiveDay === 1
            ? 'Đang đi tuyến QL20 / Đèo Bảo Lộc lên Đà Lạt'
            : `Đang khám phá Đà Lạt · Ngày ${effectiveDay}`,
      });
      setSafetyMsg(
        action === 'START'
          ? 'Đã bật Safety Check-in 45 phút! Đang mở chia sẻ tọa độ cho người thân.'
          : action === 'CHECK_IN'
            ? 'Đã xác nhận bạn an toàn (Checked-in)!'
            : 'Đã tắt hẹn giờ an toàn.'
      );
      if (action === 'START') {
        try {
          await Share.share({ message: res.share_message });
        } catch {
          setSafetyMsg(res.share_message);
        }
      }
      await refreshTrip();
    } finally {
      setSafetyBusy(false);
    }
  }

  async function handleSaveJournal() {
    if (!itinerary || !jNote.trim() || savingJournal) return;
    setSavingJournal(true);
    try {
      await addJournalEntry(itinerary.itinerary_id, {
        place_name: jPlace.trim() || `Ngày ${effectiveDay} · Đà Lạt`,
        note: jNote.trim(),
        mood: jMood,
        actual_cost_vnd: Number(jCost.replace(/[^0-9]/g, '')) || 0,
      });
      setJPlace('');
      setJNote('');
      setJCost('');
      const updatedRecap = await getTripRecap(itinerary.itinerary_id);
      setRecap(updatedRecap);
    } finally {
      setSavingJournal(false);
    }
  }

  if (!itinerary) {
    return (
      <SylvanScene>
        <SafeAreaView style={styles.screen} edges={['top']}>
          <View style={styles.emptyWrap}>
            <LiquidGlassCard variant="surface" contentStyle={styles.emptyCard}>
              <IconBadge name="map" color={theme.pine} bg={theme.pineSoft} size="lg" />
              <Text accessibilityRole="header" style={[styles.emptyTitle, { color: theme.ink }]}>
                Chưa có hành trình đang chạy
              </Text>
              <Text style={[styles.emptyDesc, { color: theme.muted }]}>
                Tạo lịch trình TP.HCM ⇄ Đà Lạt cùng Trợ lý AI để mở Bản đồ Live Tracking, 1-Tap
                ADAPT và Safety Check-in.
              </Text>
              <ActionButton
                label="Tạo lịch trình AI ngay"
                icon="sparkle"
                variant="primary"
                onPress={() => setPlanOpen(true)}
                style={{ minWidth: 240 }}
              />
            </LiquidGlassCard>
          </View>
          <PlanBuilderModal
            visible={planOpen}
            onClose={() => setPlanOpen(false)}
            onConfirmed={confirmed => setEnriched(confirmed)}
          />
        </SafeAreaView>
      </SylvanScene>
    );
  }

  const activeDayObj = itinerary.days.find(d => d.day_number === effectiveDay) ?? itinerary.days[0];
  const activeActivities = (activeDayObj?.activities ?? []).filter(
    a => a.status === 'PENDING' || a.status === 'DONE'
  );
  const phaseMap = getPhaseMeta(theme);
  const phase = phaseMap[enriched?.tracking?.current_phase || 'PREP'] ?? phaseMap.PREP;
  const syncedMapsUrl = mapData?.google_maps_dir_url || activeDayObj?.google_maps_dir_url || null;

  return (
    <SylvanScene>
      <SafeAreaView style={styles.screen} edges={['top']}>
        <View style={styles.container}>
          {/* Liquid Glass Sticky Header + Segment Switcher */}
          <View style={styles.headerOuter}>
            <LiquidGlassCard variant="surface" borderRadius={radius.xl} contentStyle={styles.header}>
              <View style={styles.headerRow}>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={[styles.eyebrow, { color: theme.pine }]}>
                    {phase.label.toUpperCase()} · v{itinerary.version}
                  </Text>
                  <Text
                    accessibilityRole="header"
                    style={[styles.title, { color: theme.ink }]}
                    numberOfLines={1}
                  >
                    {enriched?.metadata?.title || 'Hành trình Đà Lạt'}
                  </Text>
                </View>
                <LiquidGlassPressable
                  onPress={() => {
                    setAdaptScenario(null);
                    setAdaptOpen(true);
                  }}
                  accessibilityRole="button"
                  accessibilityLabel="Mở 1-Tap ADAPT điều chỉnh lịch trình"
                  style={[styles.topAdaptBtn, { backgroundColor: theme.accent }]}
                >
                  <AppIcon name="bolt" size={15} color={theme.onAccent} weight="fill" />
                  <Text style={[styles.topAdaptText, { color: theme.onAccent }]}>ADAPT</Text>
                </LiquidGlassPressable>
              </View>

              <View
                style={[
                  styles.segmentBar,
                  { backgroundColor: theme.glassInset, borderColor: theme.border },
                ]}
                accessibilityRole="tablist"
              >
                {(
                  [
                    { id: 'MAP', label: 'Bản đồ Live', icon: 'map' as AppIconName },
                    { id: 'TIMELINE', label: 'Lịch trình', icon: 'calendar' as AppIconName },
                    { id: 'RECAP', label: 'Nhật ký', icon: 'book' as AppIconName },
                  ] as const
                ).map(tab => {
                  const active = segment === tab.id;
                  return (
                    <Pressable
                      key={tab.id}
                      onPress={() => setSegment(tab.id)}
                      accessibilityRole="tab"
                      accessibilityState={{ selected: active }}
                      style={[
                        styles.segmentItem,
                        active && {
                          backgroundColor: theme.surfaceElevated,
                          borderColor: theme.glassRimTop,
                        },
                      ]}
                    >
                      <AppIcon
                        name={tab.icon}
                        size={15}
                        color={active ? theme.pine : theme.muted}
                        weight={active ? 'duotone' : 'regular'}
                      />
                      <Text
                        style={[
                          styles.segmentText,
                          {
                            color: active ? theme.pine : theme.muted,
                            fontFamily: active ? fonts.sansBold : fonts.sansSemiBold,
                          },
                        ]}
                      >
                        {tab.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              {segment !== 'RECAP' && (
                <View style={styles.dayRowWrap}>
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={styles.dayRow}
                  >
                    {itinerary.days.map(d => {
                      const active = d.day_number === effectiveDay;
                      return (
                        <Pressable
                          key={d.day_id}
                          onPress={() => {
                            setSelectedDay(d.day_number);
                            setProactiveAlert(null);
                            setActiveSimEvent('NONE');
                            setFocusRider(false);
                          }}
                          accessibilityRole="button"
                          accessibilityState={{ selected: active }}
                          style={[
                            styles.dayPill,
                            {
                              backgroundColor: active ? theme.pine : theme.glassInset,
                              borderColor: active ? theme.pine : theme.border,
                            },
                          ]}
                        >
                          <Text
                            style={[
                              styles.dayPillText,
                              { color: active ? theme.onPine : theme.ink },
                            ]}
                          >
                            Ngày {d.day_number} · {d.date.slice(5)}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </ScrollView>
                </View>
              )}
            </LiquidGlassCard>
          </View>

          <ScrollView
            scrollEnabled={!mapInteracting}
            contentContainerStyle={[
              styles.scrollBody,
              { paddingBottom: Math.max(insets.bottom, 16) + 104 },
            ]}
            showsVerticalScrollIndicator={false}
          >
            {segment === 'MAP' && (
              <>
                {proactiveAlert && (
                  <LiquidGlassPressable
                    onPress={() => {
                      setAdaptScenario(proactiveAlert.scenario);
                      setAdaptOpen(true);
                    }}
                    accessibilityRole="alert"
                  >
                    <LiquidGlassCard
                      variant="tinted"
                      tintBg={theme.dangerSoft}
                      tintBorder={theme.danger}
                      borderRadius={radius.lg}
                      contentStyle={styles.alertBanner}
                    >
                      <IconBadge name="warning" color={theme.danger} bg={theme.surfaceElevated} size="sm" />
                      <View style={{ flex: 1, gap: 2 }}>
                        <Text style={[styles.alertTitle, { color: theme.danger }]}>
                          {proactiveAlert.title}
                        </Text>
                        <Text style={[styles.alertMsg, { color: theme.ink }]}>
                          {proactiveAlert.message}
                        </Text>
                      </View>
                      <View style={[styles.alertActionPill, { backgroundColor: theme.dangerSolid }]}>
                        <AppIcon name="bolt" size={13} color={theme.onDangerSolid} weight="fill" />
                        <Text style={[styles.alertActionText, { color: theme.onDangerSolid }]}>
                          Đổi ngay
                        </Text>
                      </View>
                    </LiquidGlassCard>
                  </LiquidGlassPressable>
                )}

                {/* Glass-Framed Live Map Window (OSM & Satellite ONLY) */}
                <LiquidGlassCard variant="surface" borderRadius={radius.xl} contentStyle={styles.mapFrame}>
                  <View style={{ position: 'relative' }}>
                    {mapLoading && !mapData ? (
                      <View style={[styles.mapPlaceholder, { backgroundColor: theme.surfaceSubtle }]}>
                        <ActivityIndicator color={theme.pine} size="large" />
                        <Text style={[styles.muted, { color: theme.muted }]}>
                          Đang tải bản đồ & tuyến OSRM…
                        </Text>
                      </View>
                    ) : (
                      <LiveJourneyMap
                        height={388}
                        markers={[
                          ...(mapData?.markers ?? []).map(m => ({
                            id: m.place_id || m.marker_id,
                            name: m.name,
                            lat: m.lat,
                            lng: m.lng,
                            category: m.category,
                            status: m.status,
                            subtitle: `${m.time}${m.solo_tips ? ` · ${m.solo_tips}` : ''}`,
                          })),
                          ...(mapData?.nearby_utilities ?? []).slice(0, 2).map(u => ({
                            id: u.place_id,
                            name: u.name,
                            lat: u.lat,
                            lng: u.lng,
                            category: 'UTILITY',
                            subtitle: `Trạm kỹ thuật gần bạn (${u.distance_km ?? '?'}km)`,
                          })),
                        ]}
                        routeCoords={mapData?.route.coordinates}
                        alternateCoords={previewOpt?.alternate_polyline ?? null}
                        riderPosition={mapData?.rider_position ?? null}
                        focusRider={focusRider}
                        highlightPosition={
                          previewOpt?.highlight_place
                            ? {
                                lat: previewOpt.highlight_place.lat,
                                lng: previewOpt.highlight_place.lng,
                                name: previewOpt.highlight_place.name,
                              }
                            : null
                        }
                        onInteractChange={setMapInteracting}
                        onSelectMarker={id => {
                          if (!id.startsWith('start') && !id.startsWith('end') && !id.startsWith('stay-')) {
                            router.push(`/place/${id}`);
                          }
                        }}
                      />
                    )}

                    {/* Floating Glass Map Controls */}
                    <View style={styles.mapOverlayControls}>
                      <Pressable
                        onPress={() => setDemoSimEnabled(!demoSimEnabled)}
                        accessibilityRole="button"
                        accessibilityState={{ selected: demoSimEnabled }}
                        style={[
                          styles.mapPillBtn,
                          {
                            backgroundColor: demoSimEnabled ? theme.accent : theme.floatingBg,
                            borderColor: demoSimEnabled ? theme.accent : theme.border,
                          },
                        ]}
                      >
                        <AppIcon
                          name="gamepad"
                          size={14}
                          color={demoSimEnabled ? theme.onAccent : theme.ink}
                          weight="duotone"
                        />
                        <Text
                          style={[
                            styles.mapPillText,
                            { color: demoSimEnabled ? theme.onAccent : theme.ink },
                          ]}
                        >
                          {demoSimEnabled ? 'Đang Mô phỏng' : 'Mô phỏng'}
                        </Text>
                      </Pressable>
                      {!demoSimEnabled && (
                        <Pressable
                          onPress={() => void handleRealGps()}
                          accessibilityRole="button"
                          style={[
                            styles.mapPillBtn,
                            { backgroundColor: theme.floatingBg, borderColor: theme.border },
                          ]}
                        >
                          <AppIcon name="gps" size={14} color={theme.pine} weight="duotone" />
                          <Text style={[styles.mapPillText, { color: theme.ink }]}>GPS thật</Text>
                        </Pressable>
                      )}
                      <Pressable
                        onPress={() => {
                          setMapInteracting(false);
                          setMapFullscreen(true);
                        }}
                        accessibilityRole="button"
                        accessibilityLabel="Mở bản đồ toàn màn hình"
                        style={[
                          styles.mapPillBtn,
                          { backgroundColor: theme.floatingBg, borderColor: theme.border },
                        ]}
                      >
                        <AppIcon name="map" size={14} color={theme.pine} weight="duotone" />
                        <Text style={[styles.mapPillText, { color: theme.ink }]}>Mở rộng</Text>
                      </Pressable>
                    </View>
                  </View>
                </LiquidGlassCard>

                {/* Demo Ride Simulator */}
                {demoSimEnabled && (
                  <LiquidGlassCard
                    variant="surface"
                    tintBorder={theme.accent}
                    contentStyle={styles.card}
                  >
                    <SectionHeader
                      icon="gamepad"
                      iconColor={theme.accentDark}
                      iconBg={theme.accentSoft}
                      title="Demo Ride Simulator"
                      subtitle={`Tua vị trí xe máy Ngày ${effectiveDay} & kích hoạt tình huống thử nghiệm`}
                    />
                    <View style={styles.simRow}>
                      {[
                        { p: 0.0, label: '0% Xuất phát' },
                        { p: 0.3, label: '30% Giữa chặng' },
                        { p: 0.55, label: '55% Đèo Bảo Lộc' },
                        { p: 0.85, label: '85% Đèo Prenn' },
                        { p: 1.0, label: '100% Đích' },
                      ].map(step => {
                        const busyThis = simBusyKey === `prog-${step.p}`;
                        const active =
                          activeSimEvent === 'NONE' && Math.abs(simProgress - step.p) < 0.05;
                        return (
                          <Pressable
                            key={step.p}
                            disabled={!!simBusyKey}
                            onPress={() => void runSimulator(step.p, 'NONE')}
                            style={[
                              styles.simChip,
                              {
                                backgroundColor: active ? theme.pine : theme.glassInset,
                                borderColor: active ? theme.pine : theme.border,
                                opacity: simBusyKey && !busyThis ? 0.6 : 1,
                              },
                            ]}
                          >
                            {busyThis && (
                              <ActivityIndicator
                                size="small"
                                color={active ? theme.onPine : theme.pine}
                              />
                            )}
                            <Text
                              style={[
                                styles.simChipText,
                                { color: active ? theme.onPine : theme.ink },
                              ]}
                            >
                              {step.label}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>

                    <Text style={[styles.simSubTitle, { color: theme.ink }]}>
                      Kích hoạt tình huống khẩn cấp 1 chạm (mở thẳng 1-Tap ADAPT):
                    </Text>
                    <View style={styles.simRow}>
                      {[
                        { p: 0.55, ev: 'RAIN_BAOLOC' as const, label: 'Mưa Đèo Bảo Lộc', icon: 'rain' as AppIconName },
                        { p: 0.85, ev: 'TRAFFIC_PRENN' as const, label: 'Kẹt Đèo Prenn', icon: 'warning' as AppIconName },
                        { p: 0.45, ev: 'RAIN_DALAT' as const, label: 'Mưa Đà Lạt', icon: 'rain' as AppIconName },
                        { p: simProgress, ev: 'FATIGUE' as const, label: 'Mệt cần nghỉ', icon: 'coffee' as AppIconName },
                      ].map(ev => {
                        const busyThis = simBusyKey === ev.ev;
                        const active = activeSimEvent === ev.ev;
                        return (
                          <Pressable
                            key={ev.ev}
                            disabled={!!simBusyKey}
                            onPress={() => void runSimulator(ev.p, ev.ev)}
                            style={[
                              styles.eventChip,
                              {
                                backgroundColor: active ? theme.dangerSolid : theme.dangerSoft,
                                borderColor: active ? theme.dangerSolid : theme.dangerBorder,
                                opacity: simBusyKey && !busyThis ? 0.6 : 1,
                              },
                            ]}
                          >
                            {busyThis ? (
                              <ActivityIndicator
                                size="small"
                                color={active ? theme.onDangerSolid : theme.danger}
                              />
                            ) : (
                              <AppIcon
                                name={ev.icon}
                                size={14}
                                color={active ? theme.onDangerSolid : theme.danger}
                                weight="duotone"
                              />
                            )}
                            <Text
                              style={[
                                styles.eventChipText,
                                { color: active ? theme.onDangerSolid : theme.danger },
                              ]}
                            >
                              {ev.label}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>

                    {!!simError && (
                      <Text style={[styles.muted, { color: theme.danger }]}>{simError}</Text>
                    )}

                    {/* Inline active emergency alert right inside Demo Ride card so it's always visible! */}
                    {proactiveAlert && (
                      <Pressable
                        onPress={() => {
                          setAdaptScenario(proactiveAlert.scenario);
                          setAdaptOpen(true);
                        }}
                        accessibilityRole="alert"
                        style={[
                          styles.inlineSimAlert,
                          { backgroundColor: theme.dangerSoft, borderColor: theme.danger },
                        ]}
                      >
                        <View style={{ flex: 1, gap: 3 }}>
                          <Text style={[styles.alertTitle, { color: theme.danger }]}>
                            {proactiveAlert.title}
                          </Text>
                          <Text style={[styles.alertMsg, { color: theme.ink }]}>
                            {proactiveAlert.message}
                          </Text>
                        </View>
                        <View style={[styles.alertActionPill, { backgroundColor: theme.dangerSolid }]}>
                          <AppIcon name="bolt" size={13} color={theme.onDangerSolid} weight="fill" />
                          <Text style={[styles.alertActionText, { color: theme.onDangerSolid }]}>
                            Đổi ngay
                          </Text>
                        </View>
                      </Pressable>
                    )}
                  </LiquidGlassCard>
                )}

                {/* Flighty Next Stop Telemetry Glass Card */}
                <LiquidGlassCard variant="surface" contentStyle={styles.card}>
                  <SectionHeader
                    icon="navigate"
                    iconColor={theme.pine}
                    iconBg={theme.pineSoft}
                    title="Chặng tiếp theo"
                    serif
                    right={
                      <BadgePill
                        icon="gauge"
                        mono
                        label={`${mapData?.route.distance_km ?? activeDayObj.distance_km ?? 0} KM`}
                        color={theme.pine}
                        bg={theme.pineSoft}
                      />
                    }
                  />

                  {effectiveDay === 1 && mapData?.origin?.name ? (
                    <View
                      style={[
                        styles.originNote,
                        { backgroundColor: theme.pineSoft, borderColor: theme.pineBorder },
                      ]}
                    >
                      <Text style={[styles.originNoteTitle, { color: theme.pine }]}>
                        Xuất phát từ: {mapData.origin.name}
                      </Text>
                      {!!mapData.origin.exit_tip && (
                        <Text style={[styles.originNoteSub, { color: theme.inkSecondary }]}>
                          {mapData.origin.exit_tip}
                        </Text>
                      )}
                    </View>
                  ) : null}

                  {mapData?.next_stop ? (
                    <View style={{ gap: 10 }}>
                      <Text style={[styles.nextName, { color: theme.ink }]}>
                        {mapData.next_stop.name}
                      </Text>
                      <View style={styles.nextMetaRow}>
                        <BadgePill
                          icon="clock"
                          mono
                          label={mapData.next_stop.time}
                          color={theme.inkSecondary}
                          bg={theme.surfaceMuted}
                        />
                        <BadgePill
                          icon="pin"
                          mono
                          label={`${mapData.next_stop.distance_km} KM · ~${mapData.next_stop.eta_minutes}P`}
                          color={theme.pine}
                          bg={theme.pineSoft}
                        />
                      </View>
                      <View style={styles.nextActions}>
                        <ActionButton
                          label={
                            busyActivityId === mapData.next_stop.activity_id
                              ? 'Đang lưu…'
                              : 'Check-in đã xong'
                          }
                          icon="checkCircle"
                          variant="primary"
                          loading={busyActivityId === mapData.next_stop.activity_id}
                          onPress={() => void handleMarkDone(mapData.next_stop!.activity_id)}
                          style={{ flex: 1 }}
                        />
                        {!!syncedMapsUrl && (
                          <ActionButton
                            label="Google Maps"
                            icon="navigate"
                            variant="secondary"
                            onPress={() => void Linking.openURL(syncedMapsUrl)}
                          />
                        )}
                      </View>
                    </View>
                  ) : (
                    <View style={{ gap: 10 }}>
                      <Text style={[styles.muted, { color: theme.muted }]}>
                        Bạn đã hoàn thành toàn bộ điểm dừng của Ngày {effectiveDay}.
                      </Text>
                      {!!syncedMapsUrl && (
                        <ActionButton
                          label={`Mở toàn tuyến Ngày ${effectiveDay} trên Google Maps`}
                          icon="navigate"
                          variant="secondary"
                          onPress={() => void Linking.openURL(syncedMapsUrl)}
                        />
                      )}
                    </View>
                  )}
                </LiquidGlassCard>

                {/* 1-Tap ADAPT Quick Dock */}
                <LiquidGlassCard variant="surface" contentStyle={styles.card}>
                  <SectionHeader
                    icon="bolt"
                    iconColor={theme.accentDark}
                    iconBg={theme.accentSoft}
                    title="Gặp sự cố trên đường? Đổi lịch 1 chạm"
                  />
                  <View style={styles.simRow}>
                    {QUICK_ADAPT_BUTTONS.map(btn => (
                      <LiquidGlassPressable
                        key={btn.id}
                        onPress={() => {
                          setAdaptScenario(btn.id);
                          setAdaptOpen(true);
                        }}
                        accessibilityRole="button"
                        style={[
                          styles.quickAdaptChip,
                          {
                            backgroundColor: theme.accentSoft,
                            borderColor: theme.accentBorder,
                          },
                        ]}
                      >
                        <AppIcon name={btn.icon} size={15} color={theme.accentDark} weight="duotone" />
                        <Text style={[styles.quickAdaptChipText, { color: theme.accentDark }]}>
                          {btn.label}
                        </Text>
                      </LiquidGlassPressable>
                    ))}
                  </View>
                </LiquidGlassCard>

                {/* Solo Safety Check-in Glass Card */}
                <LiquidGlassCard
                  variant="tinted"
                  tintBg={theme.pineSoft}
                  tintBorder={theme.pineBorder}
                  contentStyle={styles.card}
                >
                  <SectionHeader
                    icon="shield"
                    iconColor={theme.pine}
                    iconBg={theme.surfaceElevated}
                    title="Solo Safety Check-in"
                    subtitle="Báo bình an & chia sẻ tọa độ cho người thân"
                  />
                  <Text style={[styles.muted, { color: theme.inkSecondary }]}>
                    {enriched?.tracking?.safety_checkin_active
                      ? `Đang bật hẹn giờ an toàn: ${enriched.tracking.safety_checkin_note}`
                      : 'Bật trước khi lên Đèo Bảo Lộc / Đèo Prenn để gửi tọa độ Google Maps trực tiếp cho người thân.'}
                  </Text>
                  <View style={styles.nextActions}>
                    {!enriched?.tracking?.safety_checkin_active ? (
                      <ActionButton
                        label="Bật Check-in 45p & Gửi tọa độ"
                        icon="shield"
                        variant="primary"
                        loading={safetyBusy}
                        onPress={() => void handleSafetyTimer('START')}
                        style={{ flex: 1 }}
                      />
                    ) : (
                      <>
                        <ActionButton
                          label="Tôi đã an toàn!"
                          icon="checkCircle"
                          variant="primary"
                          loading={safetyBusy}
                          onPress={() => void handleSafetyTimer('CHECK_IN')}
                          style={{ flex: 1, backgroundColor: theme.successSolid }}
                        />
                        <ActionButton
                          label="Hủy"
                          variant="secondary"
                          disabled={safetyBusy}
                          onPress={() => void handleSafetyTimer('CANCEL')}
                        />
                      </>
                    )}
                  </View>
                  {!!safetyMsg && (
                    <View
                      style={[
                        styles.safetyFeedbackBox,
                        { backgroundColor: theme.surfaceElevated, borderColor: theme.border },
                      ]}
                    >
                      <Text style={[styles.safetyFeedback, { color: theme.inkSecondary }]}>
                        {safetyMsg}
                      </Text>
                    </View>
                  )}
                </LiquidGlassCard>
              </>
            )}

            {segment === 'TIMELINE' && (
              <>
                {/* Day Theme Canopy Glass Hero */}
                <LiquidGlassCard variant="canopy" contentStyle={styles.themeCard}>
                  <Text style={[styles.themeDay, { color: theme.heroSub }]}>
                    NGÀY {activeDayObj.day_number} · {activeDayObj.date}
                    {activeDayObj.distance_km ? ` · ~${activeDayObj.distance_km} KM` : ''}
                  </Text>
                  <Text style={[styles.themeTitle, { color: theme.heroInk }]}>
                    {activeDayObj.theme || 'Khám phá Đà Lạt'}
                  </Text>
                  {!!syncedMapsUrl && (
                    <Pressable
                      onPress={() => void Linking.openURL(syncedMapsUrl)}
                      accessibilityRole="link"
                      style={({ pressed }) => [
                        styles.themeMapBtn,
                        { backgroundColor: theme.heroSurface, opacity: pressed ? 0.8 : 1 },
                      ]}
                    >
                      <AppIcon name="navigate" size={14} color={theme.heroInk} weight="duotone" />
                      <Text style={[styles.themeMapBtnText, { color: theme.heroInk }]}>
                        Mở chỉ đường xe máy chuẩn lịch trên Google Maps
                      </Text>
                      <AppIcon name="caretRight" size={14} color={theme.heroInk} weight="bold" />
                    </Pressable>
                  )}
                </LiquidGlassCard>

                {/* Glowing Vertical Pine Timeline */}
                <View style={styles.timelineWrap}>
                  {activeActivities.map((act, idx) => {
                    const isDone = act.status === 'DONE';
                    const isTravel = act.type === 'TRAVEL';
                    const isRest = act.type === 'REST';
                    const isLast = idx === activeActivities.length - 1;
                    const resolvedThumb = resolveAssetUrl(act.place?.image_url);

                    const nodeColor = isDone
                      ? theme.success
                      : isRest
                        ? theme.warning
                        : isTravel
                          ? theme.info
                          : theme.pine;
                    const nodeBg = isDone
                      ? theme.successSoft
                      : isRest
                        ? theme.warningSoft
                        : isTravel
                          ? theme.infoSoft
                          : theme.pineSoft;
                    const nodeIcon: AppIconName = isDone
                      ? 'check'
                      : isRest
                        ? 'coffee'
                        : isTravel
                          ? 'navigate'
                          : 'pin';

                    return (
                      <View key={act.activity_id} style={styles.tlRow}>
                        <View style={styles.tlRail}>
                          <View
                            style={[
                              styles.tlNode,
                              { backgroundColor: nodeBg, borderColor: nodeColor },
                            ]}
                          >
                            <AppIcon
                              name={nodeIcon}
                              size={13}
                              color={nodeColor}
                              weight={isDone ? 'bold' : 'duotone'}
                            />
                          </View>
                          {!isLast && (
                            <View style={[styles.tlStem, { backgroundColor: theme.pineBorder }]} />
                          )}
                        </View>

                        <LiquidGlassCard
                          variant="surface"
                          borderRadius={radius.lg}
                          tintBorder={isDone ? theme.successBorder : undefined}
                          style={[styles.timelineCardWrap, isDone && { opacity: 0.78 }]}
                          contentStyle={styles.timelineCard}
                        >
                          <View style={styles.tlTop}>
                            <Text style={[styles.tlTime, { color: theme.pine }]}>
                              {act.start_time} – {act.end_time}
                            </Text>
                            <BadgePill
                              label={
                                isDone
                                  ? 'Đã xong'
                                  : isRest
                                    ? 'Nghỉ ngơi'
                                    : isTravel
                                      ? 'Di chuyển'
                                      : 'Tham quan'
                              }
                              color={nodeColor}
                              bg={nodeBg}
                            />
                          </View>

                          <View style={styles.tlMainRow}>
                            {resolvedThumb ? (
                              <Image
                                source={{ uri: resolvedThumb }}
                                contentFit="cover"
                                style={[styles.tlThumb, { backgroundColor: theme.surfaceMuted }]}
                              />
                            ) : null}
                            <View style={{ flex: 1, gap: 4 }}>
                              <Pressable
                                onPress={() => act.place_id && router.push(`/place/${act.place_id}`)}
                              >
                                <Text style={[styles.tlName, { color: theme.ink }]}>{act.name}</Text>
                              </Pressable>
                              {!!act.place?.solo_tips && (
                                <Text
                                  style={[styles.tlTip, { color: theme.muted }]}
                                  numberOfLines={2}
                                >
                                  {act.place.solo_tips}
                                </Text>
                              )}
                            </View>
                          </View>

                          {!isDone && (
                            <View style={styles.tlActions}>
                              <Pressable
                                disabled={busyActivityId === act.activity_id}
                                onPress={() => void handleMarkDone(act.activity_id)}
                                accessibilityRole="button"
                                style={({ pressed }) => [
                                  styles.doneChip,
                                  {
                                    backgroundColor: theme.pineSoft,
                                    borderColor: theme.pineBorder,
                                    opacity: pressed ? 0.8 : 1,
                                  },
                                ]}
                              >
                                <AppIcon name="checkCircle" size={15} color={theme.pine} weight="duotone" />
                                <Text style={[styles.doneChipText, { color: theme.pine }]}>
                                  {busyActivityId === act.activity_id
                                    ? 'Đang lưu…'
                                    : 'Đánh dấu xong'}
                                </Text>
                              </Pressable>
                              {act.place_id && (
                                <Pressable
                                  onPress={() => router.push(`/place/${act.place_id}`)}
                                  accessibilityRole="button"
                                  style={({ pressed }) => [
                                    styles.detailChip,
                                    {
                                      backgroundColor: theme.glassInset,
                                      borderColor: theme.border,
                                      opacity: pressed ? 0.8 : 1,
                                    },
                                  ]}
                                >
                                  <Text style={[styles.detailChipText, { color: theme.ink }]}>
                                    Chi tiết
                                  </Text>
                                  <AppIcon name="caretRight" size={13} color={theme.muted} weight="bold" />
                                </Pressable>
                              )}
                            </View>
                          )}
                        </LiquidGlassCard>
                      </View>
                    );
                  })}
                </View>

                <ActionButton
                  label={`1-Tap ADAPT cho Ngày ${effectiveDay}`}
                  icon="bolt"
                  variant="accent"
                  onPress={() => {
                    setAdaptScenario(null);
                    setAdaptOpen(true);
                  }}
                />
              </>
            )}

            {segment === 'RECAP' && (
              <>
                <LiquidGlassCard variant="canopy" contentStyle={styles.recapHero}>
                  <View style={styles.recapEyebrowRow}>
                    <AppIcon name="book" size={14} color={theme.heroBadgeText} weight="duotone" />
                    <Text style={[styles.recapEyebrow, { color: theme.heroBadgeText }]}>
                      HỘ CHIẾU HÀNH TRÌNH ĐÀ LẠT
                    </Text>
                  </View>
                  <Text style={[styles.recapTitle, { color: theme.heroInk }]}>
                    {recap?.title || enriched?.metadata?.title}
                  </Text>
                  <View style={styles.recapStats}>
                    <View style={[styles.recapStat, { backgroundColor: theme.heroSurface }]}>
                      <Text style={[styles.recapVal, { color: theme.heroInk }]}>
                        {recap?.estimated_distance_km ?? 620} KM
                      </Text>
                      <Text style={[styles.recapLbl, { color: theme.heroSub }]}>Quãng đường</Text>
                    </View>
                    <View style={[styles.recapStat, { backgroundColor: theme.heroSurface }]}>
                      <Text style={[styles.recapVal, { color: theme.heroInk }]}>
                        {recap?.progress_pct ?? 0}%
                      </Text>
                      <Text style={[styles.recapLbl, { color: theme.heroSub }]}>Hoàn thành</Text>
                    </View>
                    <View style={[styles.recapStat, { backgroundColor: theme.heroSurface }]}>
                      <Text style={[styles.recapVal, { color: theme.heroInk }]}>
                        {formatVnd(recap?.actual_spent_vnd || 0)}
                      </Text>
                      <Text style={[styles.recapLbl, { color: theme.heroSub }]}>Đã chi</Text>
                    </View>
                  </View>
                </LiquidGlassCard>

                <LiquidGlassCard variant="surface" contentStyle={styles.card}>
                  <SectionHeader
                    icon="article"
                    iconColor={theme.pine}
                    iconBg={theme.pineSoft}
                    title="Ghi nhanh nhật ký & chi tiêu"
                    serif
                  />
                  <TextInput
                    value={jPlace}
                    onChangeText={setJPlace}
                    accessibilityLabel="Địa điểm nhật ký"
                    placeholder="Địa điểm (VD: Đỉnh Đèo Bảo Lộc / Tiệm Cà Phê Túi Mơ To)"
                    placeholderTextColor={theme.muted}
                    style={[
                      styles.input,
                      {
                        backgroundColor: theme.glassInset,
                        borderColor: theme.border,
                        color: theme.ink,
                      },
                    ]}
                  />
                  <TextInput
                    value={jNote}
                    onChangeText={setJNote}
                    accessibilityLabel="Cảm nhận hành trình"
                    placeholder="Cảm nhận của bạn lúc này…"
                    placeholderTextColor={theme.muted}
                    multiline
                    style={[
                      styles.input,
                      {
                        backgroundColor: theme.glassInset,
                        borderColor: theme.border,
                        color: theme.ink,
                        minHeight: 78,
                        textAlignVertical: 'top',
                      },
                    ]}
                  />
                  <TextInput
                    value={jCost}
                    onChangeText={setJCost}
                    accessibilityLabel="Chi phí thực tế bằng VNĐ"
                    placeholder="Chi phí (VNĐ, VD: 85000)"
                    placeholderTextColor={theme.muted}
                    keyboardType="numeric"
                    style={[
                      styles.input,
                      {
                        backgroundColor: theme.glassInset,
                        borderColor: theme.border,
                        color: theme.ink,
                      },
                    ]}
                  />
                  <View style={styles.simRow}>
                    {MOOD_OPTIONS.map(m => {
                      const active = jMood === m.id;
                      return (
                        <Pressable
                          key={m.id}
                          onPress={() => setJMood(m.id)}
                          accessibilityRole="button"
                          accessibilityState={{ selected: active }}
                          style={[
                            styles.simChip,
                            {
                              backgroundColor: active ? theme.pine : theme.glassInset,
                              borderColor: active ? theme.pine : theme.border,
                            },
                          ]}
                        >
                          <AppIcon
                            name={m.icon}
                            size={14}
                            color={active ? theme.onPine : theme.muted}
                            weight={active ? 'fill' : 'duotone'}
                          />
                          <Text
                            style={[
                              styles.simChipText,
                              { color: active ? theme.onPine : theme.ink },
                            ]}
                          >
                            {m.label}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                  <ActionButton
                    label={savingJournal ? 'Đang lưu…' : 'Lưu vào Nhật ký chuyến đi'}
                    icon="plusCircle"
                    variant="primary"
                    loading={savingJournal}
                    disabled={!jNote.trim()}
                    onPress={() => void handleSaveJournal()}
                  />
                </LiquidGlassCard>

                {(recap?.journal_entries ?? []).map(entry => (
                  <LiquidGlassCard key={entry.entry_id} variant="surface" contentStyle={styles.card}>
                    <View style={styles.cardHead}>
                      <Text style={[styles.cardTitle, { color: theme.ink, flex: 1 }]}>
                        {entry.place_name || 'Kỷ niệm Đà Lạt'}
                      </Text>
                      {entry.actual_cost_vnd > 0 && (
                        <BadgePill
                          icon="tag"
                          mono
                          label={formatVnd(entry.actual_cost_vnd)}
                          color={theme.accentDark}
                          bg={theme.accentSoft}
                        />
                      )}
                    </View>
                    <Text style={[styles.muted, { color: theme.inkSecondary }]}>{entry.note}</Text>
                  </LiquidGlassCard>
                ))}
              </>
            )}
          </ScrollView>
        </View>

        <Modal
          visible={mapFullscreen}
          animationType="slide"
          onRequestClose={() => setMapFullscreen(false)}
        >
          <SafeAreaView style={[styles.fullMapScreen, { backgroundColor: theme.bg }]} edges={['top', 'bottom']}>
            <View style={[styles.fullMapHeader, { borderBottomColor: theme.border }]}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={[styles.eyebrow, { color: theme.pine }]}>
                  BẢN ĐỒ TOÀN MÀN HÌNH · NGÀY {effectiveDay}
                </Text>
                <Text style={[styles.fullMapTitle, { color: theme.ink }]} numberOfLines={1}>
                  {enriched?.metadata?.title || 'Tuyến đường Đà Lạt'}
                </Text>
              </View>
              <Pressable
                onPress={() => void handleRealGps()}
                accessibilityRole="button"
                style={[styles.mapPillBtn, { backgroundColor: theme.pineSoft, borderColor: theme.pineBorder }]}
              >
                <AppIcon name="gps" size={14} color={theme.pine} weight="duotone" />
                <Text style={[styles.mapPillText, { color: theme.pine }]}>GPS</Text>
              </Pressable>
              <Pressable
                onPress={() => setMapFullscreen(false)}
                accessibilityRole="button"
                accessibilityLabel="Thu gọn bản đồ"
                style={[styles.mapPillBtn, { backgroundColor: theme.surface, borderColor: theme.border }]}
              >
                <AppIcon name="close" size={15} color={theme.ink} weight="bold" />
                <Text style={[styles.mapPillText, { color: theme.ink }]}>Đóng</Text>
              </Pressable>
            </View>
            <View style={{ flex: 1, padding: 10 }}>
              <LiveJourneyMap
                height={Math.max(460, windowHeight - insets.top - insets.bottom - 94)}
                markers={[
                  ...(mapData?.markers ?? []).map(m => ({
                    id: m.place_id || m.marker_id,
                    name: m.name,
                    lat: m.lat,
                    lng: m.lng,
                    category: m.category,
                    status: m.status,
                    subtitle: `${m.time}${m.solo_tips ? ` · ${m.solo_tips}` : ''}`,
                  })),
                  ...(mapData?.nearby_utilities ?? []).slice(0, 2).map(u => ({
                    id: u.place_id,
                    name: u.name,
                    lat: u.lat,
                    lng: u.lng,
                    category: 'UTILITY',
                    subtitle: `Trạm kỹ thuật gần bạn (${u.distance_km ?? '?'}km)`,
                  })),
                ]}
                routeCoords={mapData?.route.coordinates}
                alternateCoords={previewOpt?.alternate_polyline ?? null}
                riderPosition={mapData?.rider_position ?? null}
                focusRider={focusRider}
                highlightPosition={
                  previewOpt?.highlight_place
                    ? {
                        lat: previewOpt.highlight_place.lat,
                        lng: previewOpt.highlight_place.lng,
                        name: previewOpt.highlight_place.name,
                      }
                    : null
                }
                onSelectMarker={id => {
                  if (!id.startsWith('start') && !id.startsWith('end') && !id.startsWith('stay-')) {
                    setMapFullscreen(false);
                    router.push(`/place/${id}`);
                  }
                }}
              />
            </View>
          </SafeAreaView>
        </Modal>

        <QuickAdaptSheet
          visible={adaptOpen}
          onClose={() => {
            setAdaptOpen(false);
            setPreviewOpt(null);
          }}
          itineraryId={itinerary.itinerary_id}
          dayNumber={effectiveDay}
          baseVersion={itinerary.version}
          currentLat={mapData?.rider_position.lat}
          currentLng={mapData?.rider_position.lng}
          initialScenario={adaptScenario}
          onPreviewOption={setPreviewOpt}
          onApplied={updated => {
            setEnriched(updated);
            setProactiveAlert(null);
            setActiveSimEvent('NONE');
            void loadMap(effectiveDay);
          }}
        />
      </SafeAreaView>
    </SylvanScene>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  container: { flex: 1, width: '100%', maxWidth: 740, alignSelf: 'center' },
  emptyWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.xl,
  },
  emptyCard: {
    alignItems: 'center',
    padding: spacing.xl,
    gap: spacing.sm,
    maxWidth: 420,
  },
  emptyTitle: { fontSize: 23, fontFamily: fonts.serifBold, textAlign: 'center' },
  emptyDesc: { fontSize: 14, fontFamily: fonts.sans, textAlign: 'center', lineHeight: 21 },
  headerOuter: {
    paddingHorizontal: spacing.md,
    paddingTop: spacing.xs,
  },
  header: {
    padding: 13,
    gap: 10,
  },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  eyebrow: { fontSize: 10, fontFamily: fonts.monoBold, letterSpacing: 0.6 },
  title: { fontSize: 20, fontFamily: fonts.serifBold, letterSpacing: -0.3 },
  topAdaptBtn: {
    minHeight: 40,
    paddingHorizontal: 13,
    borderRadius: radius.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  topAdaptText: { fontSize: 12, fontFamily: fonts.sansBold },
  segmentBar: {
    flexDirection: 'row',
    borderRadius: radius.md,
    borderWidth: 1,
    padding: 4,
    gap: 4,
  },
  segmentItem: {
    flex: 1,
    minHeight: 40,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: 'transparent',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
  },
  segmentText: { fontSize: 12 },
  dayRowWrap: {
    height: 40,
    justifyContent: 'center',
  },
  dayRow: { gap: 8, alignItems: 'center' },
  dayPill: {
    height: 36,
    paddingHorizontal: 13,
    borderRadius: radius.pill,
    borderWidth: 1,
    justifyContent: 'center',
  },
  dayPillText: { fontSize: 12, fontFamily: fonts.monoBold, fontVariant: ['tabular-nums'] },
  scrollBody: { padding: spacing.md, gap: 14 },
  alertBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 13,
  },
  alertTitle: { fontSize: 14, fontFamily: fonts.sansBold },
  alertMsg: { fontSize: 12, fontFamily: fonts.sans, lineHeight: 18 },
  alertActionPill: {
    minHeight: 38,
    paddingHorizontal: 11,
    borderRadius: radius.sm,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  alertActionText: { fontSize: 12, fontFamily: fonts.sansBold },
  mapFrame: {
    padding: 6,
    overflow: 'hidden',
  },
  mapPlaceholder: {
    height: 388,
    borderRadius: radius.lg,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  mapOverlayControls: {
    position: 'absolute',
    top: 10,
    left: 54,
    right: 10,
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
    gap: 5,
  },
  mapPillBtn: {
    minHeight: 34,
    paddingHorizontal: 10,
    borderRadius: radius.pill,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  mapPillText: { fontSize: 11.5, fontFamily: fonts.sansBold },
  simSubTitle: { fontSize: 12, fontFamily: fonts.sansBold, marginTop: 2 },
  simRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  simChip: {
    minHeight: 38,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: radius.sm,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  simChipText: { fontSize: 12, fontFamily: fonts.sansSemiBold },
  eventChip: {
    minHeight: 38,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: radius.sm,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  eventChipText: { fontSize: 12, fontFamily: fonts.sansBold },
  inlineSimAlert: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: radius.md,
    borderWidth: 1.5,
  },
  fullMapScreen: { flex: 1 },
  fullMapHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: 1,
  },
  fullMapTitle: { fontSize: 16, fontFamily: fonts.serifBold },
  card: {
    padding: spacing.md,
    gap: 10,
  },
  cardHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  cardTitle: { fontSize: 15, fontFamily: fonts.sansBold },
  originNote: {
    padding: 11,
    borderRadius: radius.md,
    borderWidth: 1,
    gap: 3,
  },
  originNoteTitle: { fontSize: 12, fontFamily: fonts.sansBold },
  originNoteSub: { fontSize: 12, fontFamily: fonts.sans, lineHeight: 17 },
  nextName: { fontSize: 19, fontFamily: fonts.serifBold, letterSpacing: -0.2 },
  nextMetaRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  muted: { fontSize: 13, fontFamily: fonts.sans, lineHeight: 19 },
  nextActions: { flexDirection: 'row', gap: 8, marginTop: 2 },
  quickAdaptChip: {
    minHeight: 42,
    paddingHorizontal: 13,
    paddingVertical: 9,
    borderRadius: radius.md,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  quickAdaptChipText: { fontSize: 13, fontFamily: fonts.sansBold },
  safetyFeedbackBox: {
    padding: 10,
    borderRadius: radius.sm,
    borderWidth: 1,
  },
  safetyFeedback: { fontSize: 12, fontFamily: fonts.sans, lineHeight: 18 },
  themeCard: {
    padding: spacing.md,
    gap: 5,
  },
  themeDay: { fontSize: 11.5, fontFamily: fonts.monoBold, fontVariant: ['tabular-nums'] },
  themeTitle: { fontSize: 20, fontFamily: fonts.serifBold, letterSpacing: -0.2 },
  themeMapBtn: {
    marginTop: 6,
    alignSelf: 'flex-start',
    minHeight: 38,
    paddingHorizontal: 12,
    borderRadius: radius.sm,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  themeMapBtnText: { fontSize: 12, fontFamily: fonts.sansBold },
  timelineWrap: { gap: 0 },
  tlRow: { flexDirection: 'row', gap: 10 },
  tlRail: { width: 26, alignItems: 'center' },
  tlNode: {
    width: 26,
    height: 26,
    borderRadius: 13,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 14,
  },
  tlStem: {
    width: 2,
    flex: 1,
    marginTop: 4,
    marginBottom: -14,
  },
  timelineCardWrap: {
    flex: 1,
    marginBottom: 12,
  },
  timelineCard: {
    padding: 14,
    gap: 10,
  },
  tlTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 6 },
  tlTime: { fontSize: 12.5, fontFamily: fonts.monoBold, fontVariant: ['tabular-nums'] },
  tlMainRow: { flexDirection: 'row', gap: 12, alignItems: 'center' },
  tlThumb: { width: 60, height: 60, borderRadius: radius.md },
  tlName: { fontSize: 15, fontFamily: fonts.sansBold, lineHeight: 20 },
  tlTip: { fontSize: 12, fontFamily: fonts.sans, lineHeight: 17 },
  tlActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  doneChip: {
    minHeight: 40,
    paddingHorizontal: 12,
    borderRadius: radius.sm,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  doneChipText: { fontSize: 12, fontFamily: fonts.sansBold },
  detailChip: {
    minHeight: 40,
    paddingHorizontal: 12,
    borderRadius: radius.sm,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  detailChipText: { fontSize: 12, fontFamily: fonts.sansSemiBold },
  recapHero: {
    padding: spacing.lg,
    gap: 10,
  },
  recapEyebrowRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  recapEyebrow: { fontSize: 10.5, fontFamily: fonts.monoBold, letterSpacing: 0.7 },
  recapTitle: { fontSize: 23, fontFamily: fonts.serifBold, letterSpacing: -0.3 },
  recapStats: { flexDirection: 'row', gap: 8 },
  recapStat: {
    flex: 1,
    borderRadius: radius.md,
    padding: 12,
    alignItems: 'center',
    gap: 2,
  },
  recapVal: { fontSize: 16, fontFamily: fonts.monoBold, fontVariant: ['tabular-nums'] },
  recapLbl: { fontSize: 11, fontFamily: fonts.sansSemiBold },
  input: {
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: 13,
    paddingVertical: 11,
    fontSize: 14,
    fontFamily: fonts.sans,
    minHeight: 46,
  },
});
