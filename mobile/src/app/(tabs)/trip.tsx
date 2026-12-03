import { Image } from 'expo-image';
import * as Location from 'expo-location';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { LiveJourneyMap } from '@/components/map/LiveJourneyMap';
import { PlanBuilderModal } from '@/components/v2/PlanBuilderModal';
import { QuickAdaptSheet } from '@/components/v2/QuickAdaptSheet';
import { markDone } from '@/features/plan/api';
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
import { formatVnd, highland, PHASE_META } from '@/theme/highland';

export default function TripAndLiveMapScreen() {
  const { enriched, setEnriched, refreshTrip, demoSimEnabled, setDemoSimEnabled } = useAssistant();
  const [segment, setSegment] = useState<'MAP' | 'TIMELINE' | 'RECAP'>('MAP');
  const [selectedDay, setSelectedDay] = useState(1);
  const [mapData, setMapData] = useState<MapData | null>(null);
  const [mapLoading, setMapLoading] = useState(false);
  const [simProgress, setSimProgress] = useState(0.0);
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

  // Recap & Journal state
  const [recap, setRecap] = useState<TripRecap | null>(null);
  const [jPlace, setJPlace] = useState('');
  const [jNote, setJNote] = useState('');
  const [jCost, setJCost] = useState('');
  const [jMood, setJMood] = useState<'AMAZING' | 'GREAT' | 'TIRED' | 'RAINY'>('AMAZING');
  const [savingJournal, setSavingJournal] = useState(false);

  const itinerary = enriched?.itinerary ?? null;

  useFocusEffect(
    useCallback(() => {
      void refreshTrip();
    }, [refreshTrip])
  );

  const loadMap = useCallback(
    async (dayNum: number) => {
      if (!itinerary) return;
      setMapLoading(true);
      try {
        const data = await getMapData(itinerary.itinerary_id, dayNum);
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
    [itinerary]
  );

  const effectiveDay = itinerary ? Math.min(selectedDay, itinerary.days.length) : 1;

  useEffect(() => {
    if (!itinerary) return;
    let active = true;
    getMapData(itinerary.itinerary_id, effectiveDay)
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
  }, [itinerary, effectiveDay]);

  useEffect(() => {
    if (segment === 'RECAP' && itinerary) {
      getTripRecap(itinerary.itinerary_id)
        .then(setRecap)
        .catch(() => null);
    }
  }, [segment, itinerary]);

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
              selectedDay
            );
            setDemoSimEnabled(false);
            await loadMap(selectedDay);
          },
          () => setSafetyMsg('Trình duyệt chưa cấp quyền GPS — bạn có thể bật chế độ Mô phỏng Demo để thử ngay!')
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
        selectedDay
      );
      setDemoSimEnabled(false);
      await loadMap(selectedDay);
    } catch {
      setSafetyMsg('Không đọc được GPS hiện tại. Hãy bật chế độ Mô phỏng để trình diễn!');
    }
  }

  async function runSimulator(
    progress: number,
    injectEvent: 'NONE' | 'RAIN_BAOLOC' | 'TRAFFIC_PRENN' | 'FATIGUE' | 'RAIN_DALAT' = 'NONE'
  ) {
    if (!itinerary) return;
    setSimProgress(progress);
    setDemoSimEnabled(true);
    try {
      const res = await simulateRide(itinerary.itinerary_id, {
        enabled: true,
        progress,
        day_number: selectedDay,
        inject_event: injectEvent,
      });
      setProactiveAlert(res.proactive_alert);
      await loadMap(selectedDay);
      await refreshTrip();
    } catch {
      // ignore transient error
    }
  }

  async function handleMarkDone(activityId: string) {
    if (!itinerary || busyActivityId) return;
    setBusyActivityId(activityId);
    try {
      await markDone(itinerary.itinerary_id, activityId, itinerary.version);
      await refreshTrip();
      await loadMap(selectedDay);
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
          selectedDay === 1
            ? 'Đang đi tuyến QL20 / Đèo Bảo Lộc lên Đà Lạt'
            : `Đang khám phá Đà Lạt · Ngày ${selectedDay}`,
      });
      setSafetyMsg(
        action === 'START'
          ? '🛡️ Đã bật Safety Check-in 45 phút! Đang mở chia sẻ tọa độ cho người thân.'
          : action === 'CHECK_IN'
            ? '✓ Đã xác nhận bạn an toàn (Checked-in)!'
            : 'Đã tắt hẹn giờ an toàn.'
      );
      if (action === 'START') {
        try {
          await Share.share({ message: res.share_message });
        } catch {
          // web Share fallback: display share text clearly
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
        place_name: jPlace.trim() || `Ngày ${selectedDay} · Đà Lạt`,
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
      <SafeAreaView style={s.screen} edges={['top']}>
        <View style={s.emptyWrap}>
          <Text style={s.emptyEmoji}>🗺️</Text>
          <Text style={s.emptyTitle}>Chưa có hành trình đang chạy</Text>
          <Text style={s.emptyDesc}>
            Tạo lịch trình TP.HCM ⇄ Đà Lạt cùng Trợ lý AI để mở Bản đồ Live Tracking, 1-Tap ADAPT và
            Safety Check-in.
          </Text>
          <Pressable onPress={() => setPlanOpen(true)} style={s.primaryBtn}>
            <Text style={s.primaryBtnText}>✨ Tạo lịch trình AI ngay</Text>
          </Pressable>
        </View>
        <PlanBuilderModal
          visible={planOpen}
          onClose={() => setPlanOpen(false)}
          onConfirmed={confirmed => setEnriched(confirmed)}
        />
      </SafeAreaView>
    );
  }

  const activeDayObj = itinerary.days.find(d => d.day_number === selectedDay) ?? itinerary.days[0];
  const activeActivities = (activeDayObj?.activities ?? []).filter(
    a => a.status === 'PENDING' || a.status === 'DONE'
  );
  const phase = PHASE_META[enriched?.tracking?.current_phase || 'PREP'] ?? PHASE_META.PREP;

  return (
    <SafeAreaView style={s.screen} edges={['top']}>
      <View style={s.container}>
        {/* Top Header + Segment Switcher */}
        <View style={s.header}>
          <View style={s.headerRow}>
            <View style={{ flex: 1 }}>
              <Text style={s.eyebrow}>
                {phase.label.toUpperCase()} · v{itinerary.version}
              </Text>
              <Text style={s.title} numberOfLines={1}>
                {enriched?.metadata?.title || 'Hành trình Đà Lạt'}
              </Text>
            </View>
            <Pressable
              onPress={() => {
                setAdaptScenario(null);
                setAdaptOpen(true);
              }}
              style={s.topAdaptBtn}
            >
              <Text style={s.topAdaptText}>⚡ ADAPT</Text>
            </Pressable>
          </View>

          <View style={s.segmentBar}>
            {(
              [
                { id: 'MAP', label: '🗺️ Bản đồ Live' },
                { id: 'TIMELINE', label: '🗓️ Lịch trình' },
                { id: 'RECAP', label: '📖 Nhật ký' },
              ] as const
            ).map(tab => (
              <Pressable
                key={tab.id}
                onPress={() => setSegment(tab.id)}
                style={[s.segmentItem, segment === tab.id && s.segmentActive]}
              >
                <Text style={[s.segmentText, segment === tab.id && s.segmentTextActive]}>
                  {tab.label}
                </Text>
              </Pressable>
            ))}
          </View>

          {segment !== 'RECAP' && (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.dayRow}>
              {itinerary.days.map(d => {
                const active = d.day_number === selectedDay;
                return (
                  <Pressable
                    key={d.day_id}
                    onPress={() => {
                      setSelectedDay(d.day_number);
                      setProactiveAlert(null);
                    }}
                    style={[s.dayPill, active && s.dayPillActive]}
                  >
                    <Text style={[s.dayPillText, active && { color: '#FFF' }]}>
                      Ngày {d.day_number} · {d.date.slice(5)}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          )}
        </View>

        <ScrollView contentContainerStyle={s.scrollBody} showsVerticalScrollIndicator={false}>
          {segment === 'MAP' && (
            <>
              {/* Proactive Alert Banner from Simulator / Weather */}
              {proactiveAlert && (
                <Pressable
                  onPress={() => {
                    setAdaptScenario(proactiveAlert.scenario);
                    setAdaptOpen(true);
                  }}
                  style={s.alertBanner}
                >
                  <View style={{ flex: 1, gap: 3 }}>
                    <Text style={s.alertTitle}>{proactiveAlert.title}</Text>
                    <Text style={s.alertMsg}>{proactiveAlert.message}</Text>
                  </View>
                  <View style={s.alertActionPill}>
                    <Text style={s.alertActionText}>⚡ Đổi ngay</Text>
                  </View>
                </Pressable>
              )}

              {/* Map Box + Corner Demo Toggle */}
              <View style={{ position: 'relative' }}>
                {mapLoading && !mapData ? (
                  <View style={s.mapPlaceholder}>
                    <ActivityIndicator color={highland.pine} size="large" />
                    <Text style={s.muted}>Đang tải bản đồ & tuyến OSRM…</Text>
                  </View>
                ) : (
                  <LiveJourneyMap
                    height={330}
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
                        name: `⛽ ${u.name}`,
                        lat: u.lat,
                        lng: u.lng,
                        category: 'UTILITY',
                        subtitle: `Trạm kỹ thuật gần bạn (${u.distance_km ?? '?'}km)`,
                      })),
                    ]}
                    routeCoords={mapData?.route.coordinates}
                    alternateCoords={previewOpt?.alternate_polyline ?? null}
                    riderPosition={mapData?.rider_position ?? null}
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
                        router.push(`/place/${id}`);
                      }
                    }}
                  />
                )}

                {/* Corner Toggle: Demo Simulator vs Real GPS */}
                <View style={s.mapOverlayControls}>
                  <Pressable
                    onPress={() => setDemoSimEnabled(!demoSimEnabled)}
                    style={[s.mapPillBtn, demoSimEnabled && s.mapPillBtnActive]}
                  >
                    <Text style={[s.mapPillText, demoSimEnabled && { color: '#FFF' }]}>
                      🎮 {demoSimEnabled ? 'Đang Mô phỏng' : 'Mô phỏng'}
                    </Text>
                  </Pressable>
                  {!demoSimEnabled && (
                    <Pressable onPress={() => void handleRealGps()} style={s.mapPillBtn}>
                      <Text style={s.mapPillText}>📍 GPS thật</Text>
                    </Pressable>
                  )}
                </View>
              </View>

              {/* Demo Ride Simulator Controls (only shown when toggled ON) */}
              {demoSimEnabled && (
                <View style={s.simPanel}>
                  <Text style={s.simTitle}>🎮 Demo Ride Simulator (Thuyết trình trong lớp)</Text>
                  <Text style={s.simSub}>
                    Tua vị trí xe máy dọc tuyến Ngày {selectedDay} và kích hoạt thử sự cố thực tế:
                  </Text>
                  <View style={s.simRow}>
                    {[
                      { p: 0.0, label: '0% Xuất phát' },
                      { p: 0.3, label: '30% Giữa chặng' },
                      { p: 0.55, label: '55% Đèo Bảo Lộc' },
                      { p: 0.85, label: '85% Đèo Prenn' },
                      { p: 1.0, label: '100% Đích' },
                    ].map(step => (
                      <Pressable
                        key={step.p}
                        onPress={() => void runSimulator(step.p, 'NONE')}
                        style={[
                          s.simChip,
                          Math.abs(simProgress - step.p) < 0.05 && s.simChipActive,
                        ]}
                      >
                        <Text
                          style={[
                            s.simChipText,
                            Math.abs(simProgress - step.p) < 0.05 && { color: '#FFF' },
                          ]}
                        >
                          {step.label}
                        </Text>
                      </Pressable>
                    ))}
                  </View>
                  <Text style={[s.simSub, { marginTop: 4, fontWeight: '700', color: highland.ink }]}>
                    Kích hoạt tình huống khẩn cấp 1 chạm:
                  </Text>
                  <View style={s.simRow}>
                    <Pressable
                      onPress={() => void runSimulator(0.55, 'RAIN_BAOLOC')}
                      style={s.eventChip}
                    >
                      <Text style={s.eventChipText}>🌧️ Mưa Đèo Bảo Lộc</Text>
                    </Pressable>
                    <Pressable
                      onPress={() => void runSimulator(0.85, 'TRAFFIC_PRENN')}
                      style={s.eventChip}
                    >
                      <Text style={s.eventChipText}>🚧 Kẹt Đèo Prenn</Text>
                    </Pressable>
                    <Pressable
                      onPress={() => void runSimulator(0.45, 'RAIN_DALAT')}
                      style={s.eventChip}
                    >
                      <Text style={s.eventChipText}>🌧️ Mưa Đà Lạt</Text>
                    </Pressable>
                    <Pressable
                      onPress={() => void runSimulator(simProgress, 'FATIGUE')}
                      style={s.eventChip}
                    >
                      <Text style={s.eventChipText}>😴 Mệt cần nghỉ</Text>
                    </Pressable>
                  </View>
                </View>
              )}

              {/* Next Stop Live Card + Google Maps Turn-by-Turn Motorbike Link */}
              <View style={s.card}>
                <View style={s.cardHead}>
                  <Text style={s.cardTitle}>
                    📍 Chặng tiếp theo · {mapData?.route.distance_km ?? 0} km hôm nay
                  </Text>
                </View>
                {selectedDay === 1 && mapData?.origin?.name ? (
                  <View style={{ backgroundColor: highland.pineSoft, padding: 9, borderRadius: 10, gap: 2 }}>
                    <Text style={{ fontSize: 12, fontWeight: '800', color: highland.pine }}>
                      🛵 Xuất phát từ: {mapData.origin.name}
                    </Text>
                    {!!mapData.origin.exit_tip && (
                      <Text style={{ fontSize: 11, color: highland.inkSecondary }}>
                        {mapData.origin.exit_tip}
                      </Text>
                    )}
                  </View>
                ) : null}
                {mapData?.next_stop ? (
                  <View style={{ gap: 8 }}>
                    <Text style={s.nextName}>{mapData.next_stop.name}</Text>
                    <Text style={s.muted}>
                      Khung giờ {mapData.next_stop.time} · Cách vị trí hiện tại{' '}
                      <Text style={{ fontWeight: '800', color: highland.pine }}>
                        {mapData.next_stop.distance_km} km (~{mapData.next_stop.eta_minutes} phút)
                      </Text>
                    </Text>
                    <View style={s.nextActions}>
                      <Pressable
                        disabled={busyActivityId === mapData.next_stop.activity_id}
                        onPress={() => void handleMarkDone(mapData.next_stop!.activity_id)}
                        style={[s.primaryBtn, { flex: 1, paddingVertical: 11 }]}
                      >
                        <Text style={s.primaryBtnText}>
                          {busyActivityId === mapData.next_stop.activity_id
                            ? 'Đang lưu…'
                            : '✓ Check-in đã xong'}
                        </Text>
                      </Pressable>
                      {!!mapData.google_maps_dir_url && (
                        <Pressable
                          onPress={() => void Linking.openURL(mapData.google_maps_dir_url!)}
                          style={[s.secondaryBtn, { paddingVertical: 11 }]}
                        >
                          <Text style={s.secondaryBtnText}>🧭 Google Maps</Text>
                        </Pressable>
                      )}
                    </View>
                  </View>
                ) : (
                  <View style={{ gap: 8 }}>
                    <Text style={s.muted}>
                      🎉 Bạn đã hoàn thành toàn bộ điểm dừng của Ngày {selectedDay}!
                    </Text>
                    {!!mapData?.google_maps_dir_url && (
                      <Pressable
                        onPress={() => void Linking.openURL(mapData.google_maps_dir_url!)}
                        style={s.secondaryBtn}
                      >
                        <Text style={s.secondaryBtnText}>🧭 Mở toàn tuyến Ngày {selectedDay} trên Google Maps</Text>
                      </Pressable>
                    )}
                  </View>
                )}
              </View>

              {/* 1-Tap ADAPT Quick Dock + Solo Safety Timer */}
              <View style={s.card}>
                <Text style={s.cardTitle}>⚡ Gặp sự cố trên đường? Đổi lịch chỉ 1 chạm</Text>
                <View style={s.simRow}>
                  {(
                    [
                      { id: 'RAIN', label: '🌧️ Mưa' },
                      { id: 'FATIGUE', label: '😴 Mệt' },
                      { id: 'TRAFFIC_INCIDENT', label: '🚧 Kẹt xe' },
                      { id: 'VEHICLE_FUEL', label: '⛽ Xăng/Sửa xe' },
                      { id: 'CUSTOM_AI', label: '💬 Hỏi AI' },
                    ] as const
                  ).map(btn => (
                    <Pressable
                      key={btn.id}
                      onPress={() => {
                        setAdaptScenario(btn.id);
                        setAdaptOpen(true);
                      }}
                      style={s.quickAdaptChip}
                    >
                      <Text style={s.quickAdaptChipText}>{btn.label}</Text>
                    </Pressable>
                  ))}
                </View>
              </View>

              {/* Solo Safety Check-in Card */}
              <View style={[s.card, { backgroundColor: highland.pineSoft, borderColor: '#C4E4DC' }]}>
                <View style={s.cardHead}>
                  <Text style={[s.cardTitle, { color: highland.pine }]}>
                    🛡️ Solo Safety Check-in (Báo bình an cho người thân)
                  </Text>
                </View>
                <Text style={s.muted}>
                  {enriched?.tracking?.safety_checkin_active
                    ? `Đang bật hẹn giờ an toàn: ${enriched.tracking.safety_checkin_note}`
                    : 'Bật trước khi lên Đèo Bảo Lộc / Đèo Prenn để chia sẻ tọa độ Google Maps trực tiếp cho người thân.'}
                </Text>
                <View style={s.nextActions}>
                  {!enriched?.tracking?.safety_checkin_active ? (
                    <Pressable
                      disabled={safetyBusy}
                      onPress={() => void handleSafetyTimer('START')}
                      style={[s.primaryBtn, { flex: 1, paddingVertical: 11 }]}
                    >
                      <Text style={s.primaryBtnText}>🛡️ Bật Check-in 45p & Gửi tọa độ</Text>
                    </Pressable>
                  ) : (
                    <>
                      <Pressable
                        disabled={safetyBusy}
                        onPress={() => void handleSafetyTimer('CHECK_IN')}
                        style={[s.primaryBtn, { flex: 1, paddingVertical: 11, backgroundColor: highland.success }]}
                      >
                        <Text style={s.primaryBtnText}>✓ Tôi đã an toàn!</Text>
                      </Pressable>
                      <Pressable
                        disabled={safetyBusy}
                        onPress={() => void handleSafetyTimer('CANCEL')}
                        style={s.secondaryBtn}
                      >
                        <Text style={s.secondaryBtnText}>Hủy</Text>
                      </Pressable>
                    </>
                  )}
                </View>
                {!!safetyMsg && <Text style={s.safetyFeedback}>{safetyMsg}</Text>}
              </View>
            </>
          )}

          {segment === 'TIMELINE' && (
            <>
              <View style={s.themeCard}>
                <Text style={s.themeDay}>
                  Ngày {activeDayObj.day_number} · {activeDayObj.date}
                  {activeDayObj.distance_km ? ` · 🛵 ~${activeDayObj.distance_km} km` : ''}
                </Text>
                <Text style={s.themeTitle}>{activeDayObj.theme || 'Khám phá Đà Lạt'}</Text>
                {!!activeDayObj.google_maps_dir_url && (
                  <Pressable
                    onPress={() => void Linking.openURL(activeDayObj.google_maps_dir_url!)}
                    style={{
                      marginTop: 6,
                      alignSelf: 'flex-start',
                      backgroundColor: 'rgba(255,255,255,0.18)',
                      paddingHorizontal: 10,
                      paddingVertical: 6,
                      borderRadius: 10,
                    }}
                  >
                    <Text style={{ color: '#FFF', fontSize: 12, fontWeight: '700' }}>
                      🧭 Mở chỉ đường xe máy trên Google Maps ›
                    </Text>
                  </Pressable>
                )}
              </View>

              {activeActivities.map(act => {
                const isDone = act.status === 'DONE';
                const isTravel = act.type === 'TRAVEL';
                return (
                  <View
                    key={act.activity_id}
                    style={[s.timelineCard, isDone && { opacity: 0.72, borderColor: highland.success }]}
                  >
                    <View style={s.tlTop}>
                      <Text style={s.tlTime}>
                        {act.start_time} – {act.end_time}
                      </Text>
                      <View
                        style={[
                          s.tlBadge,
                          isDone
                            ? { backgroundColor: highland.successSoft }
                            : act.type === 'REST'
                              ? { backgroundColor: highland.warningSoft }
                              : isTravel
                                ? { backgroundColor: highland.infoSoft }
                                : { backgroundColor: highland.pineSoft },
                        ]}
                      >
                        <Text
                          style={[
                            s.tlBadgeText,
                            isDone
                              ? { color: highland.success }
                              : act.type === 'REST'
                                ? { color: highland.warning }
                                : isTravel
                                  ? { color: highland.info }
                                  : { color: highland.pine },
                          ]}
                        >
                          {isDone
                            ? '✓ Đã xong'
                            : act.type === 'REST'
                              ? 'Nghỉ ngơi'
                              : isTravel
                                ? 'Di chuyển'
                                : 'Tham quan'}
                        </Text>
                      </View>
                    </View>

                    <View style={s.tlMainRow}>
                      {act.place?.image_url ? (
                        <Image source={{ uri: act.place.image_url }} contentFit="cover" style={s.tlThumb} />
                      ) : null}
                      <View style={{ flex: 1, gap: 4 }}>
                        <Pressable
                          onPress={() => act.place_id && router.push(`/place/${act.place_id}`)}
                        >
                          <Text style={s.tlName}>{act.name}</Text>
                        </Pressable>
                        {!!act.place?.solo_tips && (
                          <Text style={s.tlTip} numberOfLines={2}>
                            💡 {act.place.solo_tips}
                          </Text>
                        )}
                      </View>
                    </View>

                    {!isDone && (
                      <View style={s.tlActions}>
                        <Pressable
                          disabled={busyActivityId === act.activity_id}
                          onPress={() => void handleMarkDone(act.activity_id)}
                          style={s.doneChip}
                        >
                          <Text style={s.doneChipText}>
                            {busyActivityId === act.activity_id ? 'Đang lưu…' : '✓ Đánh dấu đã xong'}
                          </Text>
                        </Pressable>
                        {act.place_id && (
                          <Pressable
                            onPress={() => router.push(`/place/${act.place_id}`)}
                            style={s.detailChip}
                          >
                            <Text style={s.detailChipText}>Chi tiết ›</Text>
                          </Pressable>
                        )}
                      </View>
                    )}
                  </View>
                );
              })}

              <Pressable
                onPress={() => {
                  setAdaptScenario(null);
                  setAdaptOpen(true);
                }}
                style={[s.primaryBtn, { backgroundColor: highland.accent }]}
              >
                <Text style={s.primaryBtnText}>⚡ 1-Tap ADAPT cho Ngày {selectedDay}</Text>
              </Pressable>
            </>
          )}

          {segment === 'RECAP' && (
            <>
              <View style={s.recapHero}>
                <Text style={s.recapEyebrow}>📖 HỘ CHIẾU HÀNH TRÌNH (POLARSTEPS STYLE)</Text>
                <Text style={s.recapTitle}>{recap?.title || enriched?.metadata?.title}</Text>
                <View style={s.recapStats}>
                  <View style={s.recapStat}>
                    <Text style={s.recapVal}>{recap?.estimated_distance_km ?? 620} km</Text>
                    <Text style={s.recapLbl}>Tổng quãng đường</Text>
                  </View>
                  <View style={s.recapStat}>
                    <Text style={s.recapVal}>{recap?.progress_pct ?? 0}%</Text>
                    <Text style={s.recapLbl}>Hoàn thành</Text>
                  </View>
                  <View style={s.recapStat}>
                    <Text style={s.recapVal}>{formatVnd(recap?.actual_spent_vnd || 0)}</Text>
                    <Text style={s.recapLbl}>Đã chi thực tế</Text>
                  </View>
                </View>
              </View>

              <View style={s.card}>
                <Text style={s.cardTitle}>✍️ Ghi nhanh nhật ký & chi tiêu chặng này</Text>
                <TextInput
                  value={jPlace}
                  onChangeText={setJPlace}
                  placeholder="Địa điểm (VD: Đỉnh Đèo Bảo Lộc / Tiệm Cà Phê Túi Mơ To)"
                  placeholderTextColor={highland.muted}
                  style={s.input}
                />
                <TextInput
                  value={jNote}
                  onChangeText={setJNote}
                  placeholder="Cảm nhận của bạn lúc này…"
                  placeholderTextColor={highland.muted}
                  multiline
                  style={[s.input, { minHeight: 70, textAlignVertical: 'top' }]}
                />
                <TextInput
                  value={jCost}
                  onChangeText={setJCost}
                  placeholder="Chi phí (VNĐ, VD: 85000)"
                  placeholderTextColor={highland.muted}
                  keyboardType="numeric"
                  style={s.input}
                />
                <View style={s.simRow}>
                  {(
                    [
                      { id: 'AMAZING', label: '🤩 Quá đỉnh' },
                      { id: 'GREAT', label: '😊 Rất chill' },
                      { id: 'RAINY', label: '🌧️ Mưa thơ' },
                      { id: 'TIRED', label: '😮‍💨 Hơi mệt' },
                    ] as const
                  ).map(m => (
                    <Pressable
                      key={m.id}
                      onPress={() => setJMood(m.id)}
                      style={[s.simChip, jMood === m.id && s.simChipActive]}
                    >
                      <Text style={[s.simChipText, jMood === m.id && { color: '#FFF' }]}>
                        {m.label}
                      </Text>
                    </Pressable>
                  ))}
                </View>
                <Pressable
                  disabled={savingJournal || !jNote.trim()}
                  onPress={() => void handleSaveJournal()}
                  style={[s.primaryBtn, (!jNote.trim() || savingJournal) && { opacity: 0.5 }]}
                >
                  <Text style={s.primaryBtnText}>
                    {savingJournal ? 'Đang lưu…' : '+ Lưu vào Nhật ký chuyến đi'}
                  </Text>
                </Pressable>
              </View>

              {(recap?.journal_entries ?? []).map(entry => (
                <View key={entry.entry_id} style={s.card}>
                  <View style={s.cardHead}>
                    <Text style={s.cardTitle}>{entry.place_name || 'Kỷ niệm Đà Lạt'}</Text>
                    {entry.actual_cost_vnd > 0 && (
                      <Text style={{ fontSize: 12, fontWeight: '800', color: highland.accent }}>
                        {formatVnd(entry.actual_cost_vnd)}
                      </Text>
                    )}
                  </View>
                  <Text style={s.muted}>{entry.note}</Text>
                </View>
              ))}
            </>
          )}
        </ScrollView>
      </View>

      <QuickAdaptSheet
        visible={adaptOpen}
        onClose={() => {
          setAdaptOpen(false);
          setPreviewOpt(null);
        }}
        itineraryId={itinerary.itinerary_id}
        dayNumber={selectedDay}
        baseVersion={itinerary.version}
        currentLat={mapData?.rider_position.lat}
        currentLng={mapData?.rider_position.lng}
        initialScenario={adaptScenario}
        onPreviewOption={setPreviewOpt}
        onApplied={updated => {
          setEnriched(updated);
          setProactiveAlert(null);
          void loadMap(selectedDay);
        }}
      />
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: highland.bg },
  container: { flex: 1, width: '100%', maxWidth: 740, alignSelf: 'center' },
  emptyWrap: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 28, gap: 12 },
  emptyEmoji: { fontSize: 48 },
  emptyTitle: { fontSize: 22, fontWeight: '900', color: highland.ink, textAlign: 'center' },
  emptyDesc: { fontSize: 14, color: highland.muted, textAlign: 'center', lineHeight: 20, maxWidth: 360 },
  header: {
    backgroundColor: highland.surface,
    borderBottomWidth: 1,
    borderColor: highland.border,
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 10,
    gap: 10,
  },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  eyebrow: { fontSize: 10, fontWeight: '800', color: highland.pine, letterSpacing: 0.6 },
  title: { fontSize: 19, fontWeight: '900', color: highland.ink },
  topAdaptBtn: {
    backgroundColor: highland.accent,
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderRadius: 12,
  },
  topAdaptText: { color: '#FFF', fontSize: 12, fontWeight: '900' },
  segmentBar: {
    flexDirection: 'row',
    backgroundColor: highland.surfaceMuted,
    borderRadius: 14,
    padding: 4,
    gap: 4,
  },
  segmentItem: { flex: 1, paddingVertical: 8, borderRadius: 10, alignItems: 'center' },
  segmentActive: { backgroundColor: highland.surface },
  segmentText: { fontSize: 12, fontWeight: '700', color: highland.muted },
  segmentTextActive: { color: highland.pine, fontWeight: '800' },
  dayRow: { gap: 8 },
  dayPill: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: highland.bg,
    borderWidth: 1,
    borderColor: highland.border,
  },
  dayPillActive: { backgroundColor: highland.pine, borderColor: highland.pine },
  dayPillText: { fontSize: 12, fontWeight: '700', color: highland.ink },
  scrollBody: { padding: 16, gap: 14, paddingBottom: 32 },
  alertBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: highland.dangerSoft,
    borderWidth: 1.5,
    borderColor: highland.danger,
    borderRadius: 16,
    padding: 13,
  },
  alertTitle: { fontSize: 14, fontWeight: '900', color: highland.danger },
  alertMsg: { fontSize: 12, color: highland.ink, lineHeight: 17 },
  alertActionPill: { backgroundColor: highland.danger, paddingHorizontal: 11, paddingVertical: 8, borderRadius: 10 },
  alertActionText: { color: '#FFF', fontSize: 12, fontWeight: '800' },
  mapPlaceholder: {
    height: 330,
    borderRadius: 20,
    backgroundColor: highland.surface,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  mapOverlayControls: {
    position: 'absolute',
    top: 12,
    right: 12,
    flexDirection: 'row',
    gap: 6,
  },
  mapPillBtn: {
    backgroundColor: 'rgba(255,255,255,0.94)',
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: highland.border,
  },
  mapPillBtnActive: { backgroundColor: highland.accent, borderColor: highland.accent },
  mapPillText: { fontSize: 12, fontWeight: '800', color: highland.ink },
  simPanel: {
    backgroundColor: highland.surface,
    borderRadius: 18,
    padding: 14,
    borderWidth: 1.5,
    borderColor: highland.accent,
    gap: 8,
  },
  simTitle: { fontSize: 14, fontWeight: '900', color: highland.accentDark },
  simSub: { fontSize: 12, color: highland.muted },
  simRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  simChip: {
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 10,
    backgroundColor: highland.surfaceMuted,
  },
  simChipActive: { backgroundColor: highland.pine },
  simChipText: { fontSize: 12, fontWeight: '700', color: highland.ink },
  eventChip: {
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 10,
    backgroundColor: highland.dangerSoft,
    borderWidth: 1,
    borderColor: '#F3C5C1',
  },
  eventChipText: { fontSize: 12, fontWeight: '800', color: highland.danger },
  card: {
    backgroundColor: highland.surface,
    borderRadius: 18,
    padding: 15,
    borderWidth: 1,
    borderColor: highland.border,
    gap: 9,
  },
  cardHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  cardTitle: { fontSize: 15, fontWeight: '800', color: highland.ink },
  nextName: { fontSize: 17, fontWeight: '900', color: highland.pine },
  muted: { fontSize: 13, color: highland.muted, lineHeight: 19 },
  nextActions: { flexDirection: 'row', gap: 8, marginTop: 2 },
  primaryBtn: { backgroundColor: highland.pine, paddingVertical: 14, paddingHorizontal: 16, borderRadius: 14, alignItems: 'center' },
  primaryBtnText: { color: '#FFF', fontSize: 14, fontWeight: '800' },
  secondaryBtn: { backgroundColor: highland.surface, borderWidth: 1, borderColor: highland.border, paddingHorizontal: 16, paddingVertical: 11, borderRadius: 14, justifyContent: 'center' },
  secondaryBtnText: { color: highland.ink, fontSize: 13, fontWeight: '700' },
  quickAdaptChip: {
    backgroundColor: highland.accentSoft,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#F6C8B2',
  },
  quickAdaptChipText: { color: highland.accentDark, fontSize: 13, fontWeight: '800' },
  safetyFeedback: {
    backgroundColor: highland.surface,
    padding: 10,
    borderRadius: 10,
    fontSize: 12,
    color: highland.inkSecondary,
    lineHeight: 17,
  },
  themeCard: { backgroundColor: highland.pine, borderRadius: 18, padding: 15, gap: 3 },
  themeDay: { color: '#BCE0D5', fontSize: 12, fontWeight: '700' },
  themeTitle: { color: '#FFF', fontSize: 17, fontWeight: '800' },
  timelineCard: {
    backgroundColor: highland.surface,
    borderRadius: 18,
    padding: 14,
    borderWidth: 1,
    borderColor: highland.border,
    gap: 10,
  },
  tlTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  tlTime: { fontSize: 13, fontWeight: '900', color: highland.pine },
  tlBadge: { paddingHorizontal: 9, paddingVertical: 3, borderRadius: 8 },
  tlBadgeText: { fontSize: 11, fontWeight: '800' },
  tlMainRow: { flexDirection: 'row', gap: 12, alignItems: 'center' },
  tlThumb: { width: 58, height: 58, borderRadius: 12, backgroundColor: highland.surfaceMuted },
  tlName: { fontSize: 15, fontWeight: '800', color: highland.ink },
  tlTip: { fontSize: 12, color: highland.muted, lineHeight: 17 },
  tlActions: { flexDirection: 'row', gap: 8 },
  doneChip: { backgroundColor: highland.pineSoft, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10 },
  doneChipText: { color: highland.pine, fontSize: 12, fontWeight: '800' },
  detailChip: { backgroundColor: highland.surfaceMuted, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10 },
  detailChipText: { color: highland.ink, fontSize: 12, fontWeight: '700' },
  recapHero: { backgroundColor: highland.pine, borderRadius: 22, padding: 18, gap: 10 },
  recapEyebrow: { color: '#FFE4D6', fontSize: 11, fontWeight: '800' },
  recapTitle: { color: '#FFF', fontSize: 21, fontWeight: '900' },
  recapStats: { flexDirection: 'row', gap: 8 },
  recapStat: { flex: 1, backgroundColor: 'rgba(255,255,255,0.14)', borderRadius: 14, padding: 11, alignItems: 'center' },
  recapVal: { color: '#FFF', fontSize: 17, fontWeight: '900' },
  recapLbl: { color: '#CFE8E0', fontSize: 11, marginTop: 2 },
  input: {
    backgroundColor: highland.bg,
    borderWidth: 1,
    borderColor: highland.border,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: highland.ink,
  },
});
