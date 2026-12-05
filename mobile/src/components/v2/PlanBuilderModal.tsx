import { Ionicons } from '@expo/vector-icons';
import * as Location from 'expo-location';
import { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import {
  ActionButton,
  BadgePill,
  cardShadow,
  type IoniconName,
} from '@/components/ui/travel-primitives';
import { useAssistant } from '@/features/v2/context';
import {
  confirmPlanV2,
  editPlanActivity,
  fetchRichPlaces,
  generatePlanV2,
  geocodePlace,
  getActivityAlternatives,
  getPlanPresets,
  type CustomStayInput,
  type DalatPrepTip,
  type EnrichedTrip,
  type GeocodeResult,
  type GuidePreset,
  type HcmcOrigin,
  type RichPlace,
} from '@/services/v2-api';
import { useAppTheme } from '@/theme/ThemeProvider';
import {
  formatPriceRange,
  formatVnd,
  getDifficultyMeta,
  radius,
  type AppPalette,
} from '@/theme/highland';

function addDaysIso(offsetDays: number): string {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function addDaysFromIso(iso: string, add: number): string {
  const parts = iso.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return addDaysIso(add);
  const d = new Date(parts[0], parts[1] - 1, parts[2] + add);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

const DEFAULT_ORIGIN: HcmcOrigin = {
  id: 'HCMC-Q1',
  name: 'Quận 1 · Trung tâm TP.HCM',
  lat: 10.7798,
  lng: 106.699,
  exit_tip: 'Đi qua Hầm Thủ Thiêm / Xa lộ Hà Nội → Cầu Đồng Nai; tránh giờ cao điểm 07:00–08:30.',
};

const INTEREST_OPTIONS: { id: string; label: string; icon: IoniconName }[] = [
  { id: 'nature', label: 'Thiên nhiên', icon: 'leaf-outline' },
  { id: 'coffee', label: 'Cafe săn mây', icon: 'cafe-outline' },
  { id: 'food', label: 'Ẩm thực nóng', icon: 'restaurant-outline' },
  { id: 'culture', label: 'Văn hóa', icon: 'business-outline' },
  { id: 'chill', label: 'Chữa lành', icon: 'water-outline' },
  { id: 'photo', label: 'Check-in', icon: 'camera-outline' },
];

const PACE_OPTIONS: {
  id: 'RELAXED' | 'BALANCED' | 'PACKED';
  label: string;
  desc: string;
  icon: IoniconName;
}[] = [
  { id: 'RELAXED', label: 'Thong thả', desc: '3 điểm/ngày', icon: 'leaf-outline' },
  { id: 'BALANCED', label: 'Cân bằng', desc: '4–5 điểm/ngày', icon: 'options-outline' },
  { id: 'PACKED', label: 'Khám phá nhiều', desc: '6 điểm/ngày', icon: 'flash-outline' },
];

export function PlanBuilderModal({
  visible,
  onClose,
  onConfirmed,
}: {
  visible: boolean;
  onClose: () => void;
  onConfirmed: (enriched: EnrichedTrip) => void;
}) {
  const { profile, selectedStayId, setSelectedStay } = useAssistant();
  const { theme } = useAppTheme();
  const s = useMemo(() => createStyles(theme), [theme]);
  const diffMap = useMemo(() => getDifficultyMeta(theme), [theme]);

  const [step, setStep] = useState<1 | 2 | 3>(1);

  const [origins, setOrigins] = useState<HcmcOrigin[]>([DEFAULT_ORIGIN]);
  const [guidePresets, setGuidePresets] = useState<GuidePreset[]>([]);
  const [prepTips, setPrepTips] = useState<DalatPrepTip[]>([]);
  const [budgetChips, setBudgetChips] = useState<number[]>([1500000, 2500000, 3500000, 5000000]);
  const [staysCatalog, setStaysCatalog] = useState<RichPlace[]>([]);
  const [spotsCatalog, setSpotsCatalog] = useState<RichPlace[]>([]);
  const [catalogLoaded, setCatalogLoaded] = useState(false);

  const [origin, setOrigin] = useState<HcmcOrigin>(DEFAULT_ORIGIN);
  const [originQuery, setOriginQuery] = useState('');
  const [originResults, setOriginResults] = useState<GeocodeResult[]>([]);
  const [originSearching, setOriginSearching] = useState(false);
  const [gpsBusy, setGpsBusy] = useState(false);

  const [daysCount, setDaysCount] = useState(3);
  const [departureDate, setDepartureDate] = useState(addDaysIso(2));
  const [departureTime, setDepartureTime] = useState('05:30');
  const [budgetInput, setBudgetInput] = useState('2500000');
  const [tripPace, setTripPace] = useState<'RELAXED' | 'BALANCED' | 'PACKED'>('BALANCED');
  const [huntClouds, setHuntClouds] = useState(false);
  const [minRest, setMinRest] = useState(60);
  const [interests, setInterests] = useState<string[]>(
    profile?.travel_styles?.length ? profile.travel_styles.slice(0, 4) : ['nature', 'coffee', 'food']
  );
  const [guidePresetId, setGuidePresetId] = useState<string | null>(null);
  const [showPrepTips, setShowPrepTips] = useState(false);

  const [stayMode, setStayMode] = useState<'CATALOG' | 'CUSTOM' | 'AUTO'>('CATALOG');
  const [chosenStayId, setChosenStayId] = useState<string | null>(selectedStayId);
  const [staySearch, setStaySearch] = useState('');
  const [customStayName, setCustomStayName] = useState('');
  const [customStayAddr, setCustomStayAddr] = useState('');
  const [customStayPrice, setCustomStayPrice] = useState('550000');
  const [customStayCoords, setCustomStayCoords] = useState<{ lat: number; lng: number }>({
    lat: 11.9408,
    lng: 108.4451,
  });
  const [stayGeoResults, setStayGeoResults] = useState<GeocodeResult[]>([]);
  const [stayGeoBusy, setStayGeoBusy] = useState(false);

  const [mustVisitIds, setMustVisitIds] = useState<string[]>([]);
  const [spotCategory, setSpotCategory] = useState<'ALL' | 'COFFEE' | 'FOOD' | 'SIGHTSEEING'>('ALL');
  const [spotSearch, setSpotSearch] = useState('');

  const [draft, setDraft] = useState<(EnrichedTrip & { draft_id: string }) | null>(null);
  const [busy, setBusy] = useState(false);
  const [editBusy, setEditBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState('');
  const [changeNotice, setChangeNotice] = useState('');

  const [swapTarget, setSwapTarget] = useState<{
    dayNumber: number;
    activityId: string;
    activityName: string;
  } | null>(null);
  const [swapAlts, setSwapAlts] = useState<RichPlace[]>([]);
  const [swapLoading, setSwapLoading] = useState(false);

  const [addDayNumber, setAddDayNumber] = useState<number | null>(null);
  const [addTab, setAddTab] = useState<'CATALOG' | 'SEARCH_REAL'>('CATALOG');
  const [addSearch, setAddSearch] = useState('');
  const [addGeoResults, setAddGeoResults] = useState<GeocodeResult[]>([]);
  const [addGeoBusy, setAddGeoBusy] = useState(false);
  const [addCustomCat, setAddCustomCat] = useState<'COFFEE' | 'FOOD' | 'SIGHTSEEING'>('COFFEE');
  const [addCustomPrice, setAddCustomPrice] = useState('65000');

  useEffect(() => {
    if (!visible || catalogLoaded) return;
    let active = true;
    Promise.all([
      getPlanPresets().catch(() => null),
      fetchRichPlaces({ category: 'STAY', limit: 30 }).catch(() => null),
      fetchRichPlaces({ limit: 90 }).catch(() => null),
    ]).then(([presetsRes, staysRes, allRes]) => {
      if (!active) return;
      if (presetsRes) {
        if (presetsRes.hcmc_origins?.length) setOrigins(presetsRes.hcmc_origins);
        if (presetsRes.guide_presets?.length) setGuidePresets(presetsRes.guide_presets);
        if (presetsRes.dalat_prep_tips?.length) setPrepTips(presetsRes.dalat_prep_tips);
        if (presetsRes.budget_chips_vnd?.length) setBudgetChips(presetsRes.budget_chips_vnd);
      }
      if (staysRes?.places) setStaysCatalog(staysRes.places);
      if (allRes?.places) {
        setSpotsCatalog(
          allRes.places.filter(
            p =>
              (p.category === 'COFFEE' || p.category === 'FOOD' || p.category === 'SIGHTSEEING') &&
              p.area !== 'EN_ROUTE'
          )
        );
      }
      setCatalogLoaded(true);
    });
    return () => {
      active = false;
    };
  }, [visible, catalogLoaded]);

  const budgetVnd = Math.max(500000, Number(budgetInput.replace(/[^0-9]/g, '')) || 2500000);
  const nights = Math.max(1, daysCount - 1);
  const suggestedNightlyCap = Math.round((budgetVnd * 0.4) / nights / 10000) * 10000;

  const filteredStays = useMemo(() => {
    const q = staySearch.trim().toLowerCase();
    const list = staysCatalog.filter(st => {
      if (!q) return true;
      return `${st.name} ${st.address} ${st.solo_tips}`.toLowerCase().includes(q);
    });
    return [...list].sort((a, b) => {
      const aFit = a.price_min_vnd <= suggestedNightlyCap ? 1 : 0;
      const bFit = b.price_min_vnd <= suggestedNightlyCap ? 1 : 0;
      if (aFit !== bFit) return bFit - aFit;
      return b.rating - a.rating;
    });
  }, [staysCatalog, staySearch, suggestedNightlyCap]);

  const filteredSpots = useMemo(() => {
    const q = spotSearch.trim().toLowerCase();
    return spotsCatalog.filter(sp => {
      if (spotCategory !== 'ALL' && sp.category !== spotCategory) return false;
      if (!q) return true;
      return `${sp.name} ${sp.address} ${sp.solo_tips}`.toLowerCase().includes(q);
    });
  }, [spotsCatalog, spotCategory, spotSearch]);

  const usedDraftPlaceIds = useMemo(() => {
    const ids = new Set<string>();
    for (const d of draft?.itinerary?.days ?? []) {
      for (const a of d.activities) {
        if (a.place_id && (a.status === 'PENDING' || a.status === 'DONE')) {
          ids.add(a.place_id);
        }
      }
    }
    return ids;
  }, [draft]);

  const addableCatalogSpots = useMemo(() => {
    const q = addSearch.trim().toLowerCase();
    return spotsCatalog
      .filter(sp => !usedDraftPlaceIds.has(sp.place_id))
      .filter(sp => (!q ? true : `${sp.name} ${sp.address}`.toLowerCase().includes(q)))
      .slice(0, 14);
  }, [spotsCatalog, usedDraftPlaceIds, addSearch]);

  function resetAndClose() {
    setDraft(null);
    setStep(1);
    setError('');
    setChangeNotice('');
    setSwapTarget(null);
    setAddDayNumber(null);
    onClose();
  }

  function toggleInterest(id: string) {
    setInterests(prev =>
      prev.includes(id) ? (prev.length > 1 ? prev.filter(x => x !== id) : prev) : [...prev, id]
    );
  }

  function toggleMustVisit(placeId: string) {
    setMustVisitIds(prev => {
      if (prev.includes(placeId)) return prev.filter(x => x !== placeId);
      if (prev.length >= 10) return prev;
      return [...prev, placeId];
    });
  }

  function applyGuidePreset(preset: GuidePreset | null) {
    if (!preset) {
      setGuidePresetId(null);
      return;
    }
    setGuidePresetId(preset.id);
    setTripPace(preset.recommended_pace);
    setHuntClouds(preset.hunt_clouds);
    setInterests(preset.interests);
    setMustVisitIds(preset.place_ids.slice(0, 6));
  }

  async function handleDetectOriginGps() {
    setGpsBusy(true);
    setError('');
    try {
      if (Platform.OS === 'web' && typeof navigator !== 'undefined' && navigator.geolocation) {
        await new Promise<void>((resolve, reject) => {
          navigator.geolocation.getCurrentPosition(
            pos => {
              setOrigin({
                name: `Vị trí GPS của tôi (${pos.coords.latitude.toFixed(4)}, ${pos.coords.longitude.toFixed(4)})`,
                lat: Number(pos.coords.latitude.toFixed(5)),
                lng: Number(pos.coords.longitude.toFixed(5)),
                exit_tip:
                  'Hệ thống sẽ tính tuyến đường từ đúng tọa độ GPS hiện tại của bạn ra QL1A → Dầu Giây → QL20.',
              });
              resolve();
            },
            err => reject(err),
            { timeout: 8000 }
          );
        });
      } else {
        const { status } = await Location.requestForegroundPermissionsAsync();
        if (status !== 'granted') {
          setError(
            'Chưa được cấp quyền GPS. Hãy chọn quận/huyện TP.HCM hoặc tìm địa chỉ cụ thể bên dưới.'
          );
          return;
        }
        const loc = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
        setOrigin({
          name: `Vị trí GPS của tôi (${loc.coords.latitude.toFixed(4)}, ${loc.coords.longitude.toFixed(4)})`,
          lat: Number(loc.coords.latitude.toFixed(5)),
          lng: Number(loc.coords.longitude.toFixed(5)),
          exit_tip:
            'Hệ thống sẽ tính tuyến đường từ đúng tọa độ GPS hiện tại của bạn ra QL1A → Dầu Giây → QL20.',
        });
      }
    } catch {
      setError('Không lấy được GPS lúc này. Bạn có thể chọn nhanh khu vực TP.HCM hoặc gõ tên đường để tìm!');
    } finally {
      setGpsBusy(false);
    }
  }

  async function handleSearchOrigin() {
    if (originQuery.trim().length < 2) return;
    setOriginSearching(true);
    try {
      const res = await geocodePlace(originQuery.trim(), 'HCMC');
      setOriginResults(res.results);
    } catch {
      setOriginResults([]);
    } finally {
      setOriginSearching(false);
    }
  }

  async function handleSearchCustomStay() {
    if (customStayAddr.trim().length < 2 && customStayName.trim().length < 2) return;
    setStayGeoBusy(true);
    try {
      const q = customStayAddr.trim() || customStayName.trim();
      const res = await geocodePlace(q, 'DALAT');
      setStayGeoResults(res.results);
    } catch {
      setStayGeoResults([]);
    } finally {
      setStayGeoBusy(false);
    }
  }

  async function handleSearchAddRealPlace() {
    if (addSearch.trim().length < 2) return;
    setAddGeoBusy(true);
    try {
      const res = await geocodePlace(addSearch.trim(), 'DALAT');
      setAddGeoResults(res.results);
    } catch {
      setAddGeoResults([]);
    } finally {
      setAddGeoBusy(false);
    }
  }

  async function handleGenerateDraft() {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(departureDate)) {
      setError('Ngày khởi hành cần đúng định dạng YYYY-MM-DD (VD: 2026-12-06).');
      return;
    }
    if (stayMode === 'CUSTOM' && customStayName.trim().length < 2) {
      setError(
        'Vui lòng nhập tên nơi lưu trú bạn đã đặt hoặc chuyển sang chọn từ danh sách xác thực.'
      );
      return;
    }

    setBusy(true);
    setError('');
    setChangeNotice('');
    try {
      const ret = addDaysFromIso(departureDate, daysCount - 1);
      const customStayPayload: CustomStayInput | null =
        stayMode === 'CUSTOM'
          ? {
              name: customStayName.trim(),
              address: customStayAddr.trim() || 'Đà Lạt, Lâm Đồng',
              lat: customStayCoords.lat,
              lng: customStayCoords.lng,
              price_per_night_vnd: Math.max(
                100000,
                Number(customStayPrice.replace(/[^0-9]/g, '')) || 500000
              ),
            }
          : null;

      const res = await generatePlanV2({
        departure_date: departureDate,
        return_date: ret,
        departure_time: departureTime,
        interests,
        min_rest_minutes: minRest,
        stay_place_id: stayMode === 'CATALOG' ? chosenStayId : null,
        custom_stay: customStayPayload,
        must_include_place_ids: mustVisitIds,
        budget_vnd: budgetVnd,
        origin_name: origin.name,
        origin_lat: origin.lat,
        origin_lng: origin.lng,
        origin_exit_tip: origin.exit_tip ?? null,
        trip_pace: tripPace,
        hunt_clouds: huntClouds,
        guide_preset_id: guidePresetId,
        use_rider_profile: true,
      });
      setDraft(res);
      setStep(3);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không thể tạo bản nháp lịch trình.');
    } finally {
      setBusy(false);
    }
  }

  async function handleOpenSwap(dayNumber: number, activityId: string, activityName: string) {
    if (!draft) return;
    setSwapTarget({ dayNumber, activityId, activityName });
    setSwapLoading(true);
    setSwapAlts([]);
    try {
      const res = await getActivityAlternatives(draft.draft_id, activityId, dayNumber);
      setSwapAlts(res.alternatives);
    } catch {
      setSwapAlts([]);
    } finally {
      setSwapLoading(false);
    }
  }

  async function handleEditMutation(payload: Parameters<typeof editPlanActivity>[1]) {
    if (!draft || editBusy) return;
    setEditBusy(true);
    setError('');
    try {
      const updated = await editPlanActivity(draft.draft_id, payload);
      setDraft({ ...updated, draft_id: draft.draft_id });
      setChangeNotice(updated.change_summary);
      setSwapTarget(null);
      setAddDayNumber(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không thể chỉnh sửa lịch trình.');
    } finally {
      setEditBusy(false);
    }
  }

  async function handleConfirm() {
    if (!draft) return;
    setConfirming(true);
    setError('');
    try {
      const confirmed = await confirmPlanV2(draft.draft_id);
      if (confirmed.metadata?.stay_place_id) {
        setSelectedStay(confirmed.metadata.stay_place_id, confirmed.metadata.stay_place_name);
      }
      resetAndClose();
      onConfirmed(confirmed);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không thể xác nhận lịch trình.');
    } finally {
      setConfirming(false);
    }
  }

  const budgetInfo = draft?.metadata?.estimated_budget;
  const warnings = draft?.metadata?.warnings ?? [];
  const budgetPct = Math.min(100, budgetInfo?.utilization_pct ?? 0);
  const budgetColor =
    budgetInfo?.budget_status === 'OVER_BUDGET'
      ? theme.danger
      : budgetInfo?.budget_status === 'NEAR_LIMIT'
        ? theme.warning
        : theme.success;

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={resetAndClose}>
      <View style={s.backdrop}>
        <View style={[s.sheet, cardShadow(theme)]}>
          <View style={s.handle} />

          {/* Header */}
          <View style={s.header}>
            <View style={{ flex: 1, gap: 2 }}>
              <View style={s.eyebrowRow}>
                <Ionicons name="sparkles" size={13} color={theme.accentDark} />
                <Text style={s.eyebrow}>STUDIO LẬP KẾ HOẠCH ĐÀ LẠT · AI CO-PILOT</Text>
              </View>
              <Text accessibilityRole="header" style={s.title}>
                {step === 1
                  ? 'Bước 1: Chuẩn bị & Xuất phát'
                  : step === 2
                    ? 'Bước 2: Lưu trú & Điểm muốn đi'
                    : 'Bước 3: Chỉnh sửa & Tối ưu'}
              </Text>
            </View>
            <Pressable
              onPress={resetAndClose}
              accessibilityRole="button"
              accessibilityLabel="Đóng Studio lập kế hoạch"
              style={({ pressed }) => [s.closeBtn, pressed && { opacity: 0.78 }]}
            >
              <Ionicons name="close" size={18} color={theme.ink} />
            </Pressable>
          </View>

          {/* 3-Step Stepper */}
          <View style={s.stepper}>
            {[
              { num: 1 as const, label: '1. Chuẩn bị' },
              { num: 2 as const, label: '2. Chỗ ở & Điểm' },
              { num: 3 as const, label: '3. Studio chỉnh' },
            ].map(st => {
              const active = step === st.num;
              const passed = step > st.num;
              const clickable = st.num < 3 || !!draft;
              return (
                <Pressable
                  key={st.num}
                  disabled={!clickable}
                  onPress={() => clickable && setStep(st.num)}
                  style={[
                    s.stepPill,
                    active && s.stepPillActive,
                    passed && s.stepPillDone,
                  ]}
                >
                  {passed && <Ionicons name="checkmark" size={13} color={theme.pine} />}
                  <Text
                    style={[
                      s.stepText,
                      active && s.stepTextActive,
                      passed && s.stepTextDone,
                    ]}
                  >
                    {st.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={s.body}>
            {/* ==================== STEP 1 ==================== */}
            {step === 1 && (
              <>
                {profile?.ai_memory_summary ? (
                  <View style={s.memoryBox}>
                    <View style={s.inlineTitleRow}>
                      <Ionicons name="hardware-chip-outline" size={14} color={theme.pine} />
                      <Text style={s.memoryTitle}>Hồ sơ Tay lái đang áp dụng</Text>
                    </View>
                    <Text style={s.memorySub}>{profile.ai_memory_summary}</Text>
                  </View>
                ) : null}

                {/* Dynamic Origin Picker */}
                <View style={s.card}>
                  <View style={s.rowBetween}>
                    <View style={s.inlineTitleRow}>
                      <Ionicons name="location-outline" size={16} color={theme.pine} />
                      <Text style={s.label}>Điểm xuất phát (TP.HCM & lân cận)</Text>
                    </View>
                    <Pressable
                      disabled={gpsBusy}
                      onPress={() => void handleDetectOriginGps()}
                      style={s.gpsBtn}
                    >
                      <Ionicons name="locate-outline" size={14} color={theme.info} />
                      <Text style={s.gpsBtnText}>{gpsBusy ? 'Định vị…' : 'Lấy GPS'}</Text>
                    </Pressable>
                  </View>

                  <View style={s.originBanner}>
                    <View style={s.inlineTitleRow}>
                      <Ionicons name="checkmark-circle" size={15} color={theme.pine} />
                      <Text style={s.originChosenName}>{origin.name}</Text>
                    </View>
                    {!!origin.exit_tip && (
                      <Text style={s.originTip}>Lộ trình thoát cửa ngõ: {origin.exit_tip}</Text>
                    )}
                  </View>

                  <View style={s.searchRow}>
                    <TextInput
                      value={originQuery}
                      onChangeText={setOriginQuery}
                      placeholder="Tìm địa chỉ cụ thể (VD: ĐH Bách Khoa, Hàng Xanh…)"
                      placeholderTextColor={theme.muted}
                      style={[s.input, { flex: 1 }]}
                      onSubmitEditing={() => void handleSearchOrigin()}
                    />
                    <Pressable
                      disabled={originSearching}
                      onPress={() => void handleSearchOrigin()}
                      style={s.searchBtn}
                    >
                      <Text style={s.searchBtnText}>{originSearching ? '…' : 'Tìm'}</Text>
                    </Pressable>
                  </View>

                  {originResults.length > 0 && (
                    <View style={s.geoList}>
                      {originResults.map((r, idx) => (
                        <Pressable
                          key={`${r.lat}-${r.lng}-${idx}`}
                          onPress={() => {
                            setOrigin({
                              name: r.name,
                              lat: r.lat,
                              lng: r.lng,
                              exit_tip:
                                r.exit_tip ||
                                'Lộ trình xe máy sẽ dẫn trực tiếp từ địa chỉ này ra QL1A → Dầu Giây → QL20.',
                            });
                            setOriginResults([]);
                            setOriginQuery('');
                          }}
                          style={s.geoItem}
                        >
                          <Text style={s.geoTitle} numberOfLines={1}>
                            {r.name}
                          </Text>
                          <Text style={s.geoAddr} numberOfLines={1}>
                            {r.address}
                          </Text>
                        </Pressable>
                      ))}
                    </View>
                  )}

                  <Text style={s.subLabel}>Hoặc chọn nhanh cửa ngõ / khu vực tại TP.HCM:</Text>
                  <View style={s.row}>
                    {origins.map(hub => {
                      const active = origin.name === hub.name;
                      return (
                        <Pressable
                          key={hub.id || hub.name}
                          onPress={() => setOrigin(hub)}
                          style={[s.chip, active && s.chipActive]}
                        >
                          <Text style={[s.chipText, active && s.chipTextActive]}>
                            {hub.name.split('·')[0].trim()}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>

                {/* Duration, Date & Time */}
                <View style={s.card}>
                  <View style={s.inlineTitleRow}>
                    <Ionicons name="calendar-outline" size={16} color={theme.pine} />
                    <Text style={s.label}>Thời gian & Giờ xuất phát</Text>
                  </View>
                  <View style={s.row}>
                    {[2, 3, 4, 5].map(n => (
                      <Pressable
                        key={n}
                        onPress={() => setDaysCount(n)}
                        style={[s.chip, daysCount === n && s.chipActive]}
                      >
                        <Text style={[s.chipText, daysCount === n && s.chipTextActive]}>
                          {n}N{n - 1}Đ
                        </Text>
                      </Pressable>
                    ))}
                  </View>

                  <Text style={s.subLabel}>Ngày khởi hành (chọn nhanh hoặc nhập YYYY-MM-DD):</Text>
                  <View style={s.row}>
                    {[
                      { offset: 1, label: 'Ngày mai' },
                      { offset: 2, label: '2 ngày nữa' },
                      { offset: 5, label: 'Cuối tuần' },
                    ].map(opt => {
                      const iso = addDaysIso(opt.offset);
                      const active = departureDate === iso;
                      return (
                        <Pressable
                          key={opt.offset}
                          onPress={() => setDepartureDate(iso)}
                          style={[s.chip, active && s.chipActive]}
                        >
                          <Text style={[s.chipText, active && s.chipTextActive]}>
                            {opt.label} ({iso.slice(5)})
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                  <TextInput
                    value={departureDate}
                    onChangeText={setDepartureDate}
                    placeholder="YYYY-MM-DD"
                    placeholderTextColor={theme.muted}
                    style={s.input}
                  />

                  <Text style={s.subLabel}>
                    Giờ khởi hành (khuyên 05:00–06:00 để qua Đèo Bảo Lộc trước mưa chiều):
                  </Text>
                  <View style={s.row}>
                    {['04:30', '05:00', '05:30', '06:00', '07:00', '08:00'].map(t => (
                      <Pressable
                        key={t}
                        onPress={() => setDepartureTime(t)}
                        style={[s.chip, departureTime === t && s.chipActive]}
                      >
                        <Text style={[s.chipText, departureTime === t && s.chipTextActive]}>{t}</Text>
                      </Pressable>
                    ))}
                  </View>
                </View>

                {/* Explicit VND Budget */}
                <View style={s.card}>
                  <View style={s.rowBetween}>
                    <View style={s.inlineTitleRow}>
                      <Ionicons name="wallet-outline" size={16} color={theme.pine} />
                      <Text style={s.label}>Tổng ngân sách chuyến đi (VNĐ)</Text>
                    </View>
                    <Text style={s.budgetHighlight}>{formatVnd(budgetVnd)}</Text>
                  </View>
                  <TextInput
                    value={budgetInput}
                    onChangeText={v => setBudgetInput(v.replace(/[^0-9]/g, ''))}
                    keyboardType="numeric"
                    placeholder="Nhập tổng tiền VNĐ (VD: 2500000)"
                    placeholderTextColor={theme.muted}
                    style={s.input}
                  />
                  <View style={s.row}>
                    {budgetChips.map(val => {
                      const active = budgetVnd === val;
                      return (
                        <Pressable
                          key={val}
                          onPress={() => setBudgetInput(String(val))}
                          style={[s.chip, active && s.chipActive]}
                        >
                          <Text style={[s.chipText, active && s.chipTextActive]}>
                            {(val / 1000000).toFixed(1).replace('.0', '')} triệu
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                  <Text style={s.budgetHint}>
                    Phân bổ gợi ý cho {daysCount}N{nights}Đ: Phòng ≤{' '}
                    <Text style={{ fontWeight: '800', color: theme.pine }}>
                      {formatVnd(suggestedNightlyCap)}/đêm
                    </Text>{' '}
                    · Xăng xe máy ~{formatVnd(210000)} · Ăn uống & Cafe còn ~
                    {formatVnd(Math.max(300000, budgetVnd - suggestedNightlyCap * nights - 210000))}.
                  </Text>
                </View>

                {/* Pace, Cloud Hunting & Presets */}
                <View style={s.card}>
                  <View style={s.inlineTitleRow}>
                    <Ionicons name="leaf-outline" size={16} color={theme.pine} />
                    <Text style={s.label}>Nhịp độ & Phong cách khám phá Đà Lạt</Text>
                  </View>
                  <View style={s.row}>
                    {PACE_OPTIONS.map(p => {
                      const active = tripPace === p.id;
                      return (
                        <Pressable
                          key={p.id}
                          onPress={() => setTripPace(p.id)}
                          style={[s.chip, active && s.chipActive]}
                        >
                          <Ionicons
                            name={p.icon}
                            size={14}
                            color={active ? theme.onPine : theme.muted}
                          />
                          <Text style={[s.chipText, active && s.chipTextActive]}>
                            {p.label} ({p.desc})
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>

                  <Pressable
                    onPress={() => setHuntClouds(v => !v)}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: huntClouds }}
                    style={[s.toggleRow, huntClouds && s.toggleRowActive]}
                  >
                    <Ionicons
                      name={huntClouds ? 'checkbox' : 'square-outline'}
                      size={20}
                      color={huntClouds ? theme.pine : theme.muted}
                    />
                    <Text style={[s.toggleText, huntClouds && { color: theme.pine }]}>
                      Lịch trình Săn mây sáng sớm (khởi hành 05:15 tại Đà Lạt)
                    </Text>
                  </Pressable>

                  <Text style={s.subLabel}>Gu trải nghiệm ưu tiên:</Text>
                  <View style={s.row}>
                    {INTEREST_OPTIONS.map(item => {
                      const active = interests.includes(item.id);
                      return (
                        <Pressable
                          key={item.id}
                          onPress={() => toggleInterest(item.id)}
                          style={[s.chip, active && s.chipActive]}
                        >
                          <Ionicons
                            name={item.icon}
                            size={14}
                            color={active ? theme.onPine : theme.muted}
                          />
                          <Text style={[s.chipText, active && s.chipTextActive]}>{item.label}</Text>
                        </Pressable>
                      );
                    })}
                  </View>

                  <Text style={s.subLabel}>Nghỉ tối thiểu mỗi ngày:</Text>
                  <View style={s.row}>
                    {[45, 60, 90, 120].map(m => (
                      <Pressable
                        key={m}
                        onPress={() => setMinRest(m)}
                        style={[s.chip, minRest === m && s.chipActive]}
                      >
                        <Text style={[s.chipText, minRest === m && s.chipTextActive]}>
                          Nghỉ ≥ {m}p
                        </Text>
                      </Pressable>
                    ))}
                  </View>

                  {guidePresets.length > 0 && (
                    <>
                      <Text style={[s.label, { marginTop: 6 }]}>
                        Chưa biết đi đâu? Chọn nhanh Cẩm nang Đà Lạt mẫu:
                      </Text>
                      <Pressable
                        onPress={() => applyGuidePreset(null)}
                        style={[s.presetCard, guidePresetId === null && s.presetCardActive]}
                      >
                        <Text style={s.presetTitle}>Tự thiết kế tự do theo ý tôi</Text>
                        <Text style={s.presetDesc}>
                          Bạn tự chọn Homestay & các điểm muốn đi ở Bước 2 hoặc để AI đề xuất mới.
                        </Text>
                      </Pressable>
                      {guidePresets.map(pr => (
                        <Pressable
                          key={pr.id}
                          onPress={() => applyGuidePreset(pr)}
                          style={[s.presetCard, guidePresetId === pr.id && s.presetCardActive]}
                        >
                          <Text style={s.presetTitle}>{pr.title}</Text>
                          <Text style={s.presetDesc}>{pr.subtitle}</Text>
                        </Pressable>
                      ))}
                    </>
                  )}
                </View>

                {/* Collapsible Prep Tips */}
                {prepTips.length > 0 && (
                  <View style={s.card}>
                    <Pressable onPress={() => setShowPrepTips(v => !v)} style={s.rowBetween}>
                      <View style={s.inlineTitleRow}>
                        <Ionicons name="book-outline" size={16} color={theme.pine} />
                        <Text style={s.label}>
                          Cẩm nang đi xe máy Đà Lạt ({prepTips.length} lưu ý)
                        </Text>
                      </View>
                      <Ionicons
                        name={showPrepTips ? 'chevron-up' : 'chevron-down'}
                        size={18}
                        color={theme.pine}
                      />
                    </Pressable>
                    {showPrepTips &&
                      prepTips.map((tip, idx) => (
                        <View key={idx} style={s.tipItem}>
                          <Text style={s.tipTitle}>{tip.title}</Text>
                          <Text style={s.tipDetail}>{tip.detail}</Text>
                        </View>
                      ))}
                  </View>
                )}

                {!!error && (
                  <View accessibilityRole="alert" style={s.errorBox}>
                    <Ionicons name="alert-circle-outline" size={18} color={theme.danger} />
                    <Text style={s.errorText}>{error}</Text>
                  </View>
                )}

                <ActionButton
                  label="Tiếp tục: Chọn Lưu trú & Điểm muốn đi"
                  icon="arrow-forward"
                  variant="primary"
                  onPress={() => {
                    setError('');
                    setStep(2);
                  }}
                />
              </>
            )}

            {/* ==================== STEP 2 ==================== */}
            {step === 2 && (
              <>
                <View style={s.card}>
                  <View style={s.inlineTitleRow}>
                    <Ionicons name="home-outline" size={16} color={theme.pine} />
                    <Text style={s.label}>Chọn nơi lưu trú tại Đà Lạt ({nights} đêm)</Text>
                  </View>
                  <Text style={s.subLabel}>
                    Dữ liệu 100% có thật kèm link Google Maps / Website / Fanpage để bạn tự kiểm
                    chứng giá & phòng trước khi đặt.
                  </Text>

                  <View style={s.row}>
                    {(
                      [
                        { id: 'CATALOG', label: `Danh sách thực (${staysCatalog.length})` },
                        { id: 'CUSTOM', label: 'Tự nhập chỗ đã đặt' },
                        { id: 'AUTO', label: 'AI chọn giúp' },
                      ] as const
                    ).map(tab => (
                      <Pressable
                        key={tab.id}
                        onPress={() => setStayMode(tab.id)}
                        style={[s.chip, stayMode === tab.id && s.chipActive]}
                      >
                        <Text style={[s.chipText, stayMode === tab.id && s.chipTextActive]}>
                          {tab.label}
                        </Text>
                      </Pressable>
                    ))}
                  </View>

                  {stayMode === 'AUTO' && (
                    <View style={s.infoBox}>
                      <Text style={s.infoBoxText}>
                        AI sẽ chọn nơi lưu trú thực tế tại Đà Lạt có giá ≤{' '}
                        {formatVnd(suggestedNightlyCap)}/đêm, phù hợp tay lái của bạn và gần các
                        điểm tham quan. Bạn vẫn có thể đổi lại ở Bước 3.
                      </Text>
                    </View>
                  )}

                  {stayMode === 'CUSTOM' && (
                    <View style={{ gap: 8, marginTop: 4 }}>
                      <TextInput
                        value={customStayName}
                        onChangeText={setCustomStayName}
                        placeholder="Tên homestay / khách sạn bạn đã đặt (VD: Nhà Của Gió)"
                        placeholderTextColor={theme.muted}
                        style={s.input}
                      />
                      <View style={s.searchRow}>
                        <TextInput
                          value={customStayAddr}
                          onChangeText={setCustomStayAddr}
                          placeholder="Địa chỉ tại Đà Lạt để định vị bản đồ…"
                          placeholderTextColor={theme.muted}
                          style={[s.input, { flex: 1 }]}
                          onSubmitEditing={() => void handleSearchCustomStay()}
                        />
                        <Pressable
                          disabled={stayGeoBusy}
                          onPress={() => void handleSearchCustomStay()}
                          style={s.searchBtn}
                        >
                          <Text style={s.searchBtnText}>{stayGeoBusy ? '…' : 'Định vị'}</Text>
                        </Pressable>
                      </View>
                      {stayGeoResults.length > 0 && (
                        <View style={s.geoList}>
                          {stayGeoResults.map((r, i) => (
                            <Pressable
                              key={i}
                              onPress={() => {
                                if (!customStayName.trim()) setCustomStayName(r.name);
                                setCustomStayAddr(r.address);
                                setCustomStayCoords({ lat: r.lat, lng: r.lng });
                                setStayGeoResults([]);
                              }}
                              style={s.geoItem}
                            >
                              <Text style={s.geoTitle}>{r.name}</Text>
                              <Text style={s.geoAddr} numberOfLines={1}>
                                {r.address}
                              </Text>
                            </Pressable>
                          ))}
                        </View>
                      )}
                      <TextInput
                        value={customStayPrice}
                        onChangeText={v => setCustomStayPrice(v.replace(/[^0-9]/g, ''))}
                        keyboardType="numeric"
                        placeholder="Giá phòng mỗi đêm (VNĐ, VD: 550000)"
                        placeholderTextColor={theme.muted}
                        style={s.input}
                      />
                      <Text style={s.subLabel}>
                        Tọa độ neo bản đồ: {customStayCoords.lat.toFixed(4)},{' '}
                        {customStayCoords.lng.toFixed(4)}
                      </Text>
                    </View>
                  )}

                  {stayMode === 'CATALOG' && (
                    <View style={{ gap: 8, marginTop: 4 }}>
                      <TextInput
                        value={staySearch}
                        onChangeText={setStaySearch}
                        placeholder="Tìm theo tên hoặc khu vực (VD: Hồ Xuân Hương, Hostel, Colline…)"
                        placeholderTextColor={theme.muted}
                        style={s.input}
                      />
                      {filteredStays.slice(0, 16).map(st => {
                        const selected = chosenStayId === st.place_id;
                        const fitsBudget = st.price_min_vnd <= suggestedNightlyCap;
                        const diff = diffMap[st.road_difficulty] ?? diffMap.EASY;
                        return (
                          <View
                            key={st.place_id}
                            style={[s.stayCard, selected && s.stayCardSelected]}
                          >
                            <View style={s.rowBetween}>
                              <Text style={s.stayName} numberOfLines={1}>
                                {st.name}
                              </Text>
                              <View style={s.ratingRow}>
                                <Ionicons name="star" size={12} color={theme.accentDark} />
                                <Text style={s.stayRating}>{st.rating.toFixed(1)}</Text>
                              </View>
                            </View>
                            <Text style={s.stayAddr} numberOfLines={2}>
                              {st.address}
                              {st.dist_to_center_km ? ` · Cách Chợ ĐL ~${st.dist_to_center_km}km` : ''}
                            </Text>
                            <View style={s.row}>
                              <BadgePill
                                label={`${formatPriceRange(st.price_min_vnd, st.price_max_vnd)}/đêm ${
                                  fitsBudget ? '· Vừa ngân sách' : '· Hơi cao'
                                }`}
                                color={fitsBudget ? theme.success : theme.warning}
                                bg={fitsBudget ? theme.successSoft : theme.warningSoft}
                              />
                              <BadgePill label={diff.label} color={diff.color} bg={diff.bg} />
                            </View>
                            <View style={s.linkActions}>
                              {!!st.google_maps_url && (
                                <Pressable
                                  onPress={() => void Linking.openURL(st.google_maps_url!)}
                                  style={s.linkChip}
                                >
                                  <Ionicons name="map-outline" size={13} color={theme.ink} />
                                  <Text style={s.linkChipText}>Maps</Text>
                                </Pressable>
                              )}
                              {!!st.website_url && (
                                <Pressable
                                  onPress={() => void Linking.openURL(st.website_url!)}
                                  style={s.linkChip}
                                >
                                  <Ionicons name="globe-outline" size={13} color={theme.ink} />
                                  <Text style={s.linkChipText}>Web</Text>
                                </Pressable>
                              )}
                              {!!st.fanpage_url && (
                                <Pressable
                                  onPress={() => void Linking.openURL(st.fanpage_url!)}
                                  style={s.linkChip}
                                >
                                  <Ionicons name="logo-facebook" size={13} color={theme.ink} />
                                  <Text style={s.linkChipText}>Page</Text>
                                </Pressable>
                              )}
                              <Pressable
                                onPress={() => setChosenStayId(selected ? null : st.place_id)}
                                style={[s.selectStayBtn, selected && s.selectStayBtnActive]}
                              >
                                <Text
                                  style={[s.selectStayText, selected && { color: theme.onPine }]}
                                >
                                  {selected ? 'Đã chọn' : 'Chọn nơi này'}
                                </Text>
                              </Pressable>
                            </View>
                          </View>
                        );
                      })}
                    </View>
                  )}
                </View>

                {/* Must-Visit Picker */}
                <View style={s.card}>
                  <View style={s.rowBetween}>
                    <View style={s.inlineTitleRow}>
                      <Ionicons name="pin-outline" size={16} color={theme.pine} />
                      <Text style={s.label}>Các điểm MUỐN ghé ({mustVisitIds.length}/10)</Text>
                    </View>
                    {mustVisitIds.length > 0 && (
                      <Pressable onPress={() => setMustVisitIds([])} hitSlop={8}>
                        <Text style={{ fontSize: 12, color: theme.danger, fontWeight: '700' }}>
                          Bỏ chọn hết
                        </Text>
                      </Pressable>
                    )}
                  </View>
                  <Text style={s.subLabel}>
                    Chọn trước quán cafe, món ngon, điểm tham quan yêu thích (hoặc bỏ trống để AI tự
                    gợi ý theo cẩm nang).
                  </Text>

                  {mustVisitIds.length > 0 && (
                    <View style={s.row}>
                      {mustVisitIds.map(pid => {
                        const found = spotsCatalog.find(p => p.place_id === pid);
                        if (!found) return null;
                        return (
                          <Pressable
                            key={pid}
                            onPress={() => toggleMustVisit(pid)}
                            style={s.selectedTag}
                          >
                            <Text style={s.selectedTagText}>{found.name}</Text>
                            <Ionicons name="close" size={13} color={theme.onPine} />
                          </Pressable>
                        );
                      })}
                    </View>
                  )}

                  <View style={s.row}>
                    {(
                      [
                        { id: 'ALL', label: 'Tất cả' },
                        { id: 'COFFEE', label: 'Cafe' },
                        { id: 'FOOD', label: 'Ẩm thực' },
                        { id: 'SIGHTSEEING', label: 'Tham quan' },
                      ] as const
                    ).map(c => (
                      <Pressable
                        key={c.id}
                        onPress={() => setSpotCategory(c.id)}
                        style={[s.chip, spotCategory === c.id && s.chipActive]}
                      >
                        <Text style={[s.chipText, spotCategory === c.id && s.chipTextActive]}>
                          {c.label}
                        </Text>
                      </Pressable>
                    ))}
                  </View>

                  <TextInput
                    value={spotSearch}
                    onChangeText={setSpotSearch}
                    placeholder="Tìm quán cafe, quán ăn, điểm check-in Đà Lạt…"
                    placeholderTextColor={theme.muted}
                    style={s.input}
                  />

                  <View style={{ gap: 6 }}>
                    {filteredSpots.slice(0, 15).map(sp => {
                      const picked = mustVisitIds.includes(sp.place_id);
                      const diff = diffMap[sp.road_difficulty] ?? diffMap.EASY;
                      return (
                        <View key={sp.place_id} style={[s.spotRow, picked && s.spotRowPicked]}>
                          <View style={{ flex: 1, gap: 2 }}>
                            <Text style={s.spotName} numberOfLines={1}>
                              {sp.name}
                            </Text>
                            <Text style={s.spotMeta} numberOfLines={1}>
                              {formatPriceRange(sp.price_min_vnd, sp.price_max_vnd)} · {diff.label}
                            </Text>
                          </View>
                          {!!sp.google_maps_url && (
                            <Pressable
                              onPress={() => void Linking.openURL(sp.google_maps_url!)}
                              accessibilityLabel={`Xem ${sp.name} trên bản đồ`}
                              style={s.miniMapBtn}
                            >
                              <Ionicons name="map-outline" size={15} color={theme.ink} />
                            </Pressable>
                          )}
                          <Pressable
                            onPress={() => toggleMustVisit(sp.place_id)}
                            style={[s.miniAddBtn, picked && s.miniAddBtnActive]}
                          >
                            <Text style={[s.miniAddText, picked && { color: theme.onPine }]}>
                              {picked ? 'Đã chọn' : '+ Chọn'}
                            </Text>
                          </Pressable>
                        </View>
                      );
                    })}
                  </View>
                </View>

                {!!error && (
                  <View accessibilityRole="alert" style={s.errorBox}>
                    <Ionicons name="alert-circle-outline" size={18} color={theme.danger} />
                    <Text style={s.errorText}>{error}</Text>
                  </View>
                )}

                <ActionButton
                  label={
                    busy
                      ? 'Đang tính tuyến đường & gom cụm địa điểm…'
                      : 'Tạo bản nháp & Mở Studio chỉnh sửa'
                  }
                  icon="sparkles-outline"
                  variant="primary"
                  loading={busy}
                  onPress={() => void handleGenerateDraft()}
                />
                <ActionButton
                  label="Quay lại Bước 1 (Xuất phát & Ngân sách)"
                  icon="arrow-back"
                  variant="secondary"
                  onPress={() => setStep(1)}
                />
              </>
            )}

            {/* ==================== STEP 3 ==================== */}
            {step === 3 && draft && (
              <>
                <View style={s.draftHero}>
                  <Text style={s.draftTitle}>{draft.metadata?.title}</Text>
                  <Text style={s.draftSummary}>{draft.metadata?.ai_summary}</Text>
                  <View style={s.statsRow}>
                    <View style={s.statPill}>
                      <Ionicons name="location-outline" size={12} color={theme.heroInk} />
                      <Text style={s.statVal}>
                        {draft.metadata?.origin?.name?.split('·')[0].trim() || 'TP.HCM'}
                      </Text>
                    </View>
                    <View style={s.statPill}>
                      <Ionicons name="home-outline" size={12} color={theme.heroInk} />
                      <Text style={s.statVal}>{draft.metadata?.stay_place_name}</Text>
                    </View>
                    <View style={s.statPill}>
                      <Ionicons name="speedometer-outline" size={12} color={theme.heroInk} />
                      <Text style={s.statVal}>~{budgetInfo?.total_distance_km ?? 620} km</Text>
                    </View>
                  </View>
                </View>

                {/* Live Budget Meter */}
                <View style={s.card}>
                  <View style={s.rowBetween}>
                    <View style={s.inlineTitleRow}>
                      <Ionicons name="wallet-outline" size={16} color={theme.pine} />
                      <Text style={s.label}>Kiểm soát ngân sách thực tế</Text>
                    </View>
                    <Text
                      style={{
                        fontSize: 14,
                        fontWeight: '800',
                        color: budgetColor,
                        fontVariant: ['tabular-nums'],
                      }}
                    >
                      {formatVnd(budgetInfo?.total_vnd)} /{' '}
                      {formatVnd(budgetInfo?.budget_vnd || budgetVnd)}
                    </Text>
                  </View>
                  <View style={s.meterTrack}>
                    <View
                      style={[
                        s.meterFill,
                        { width: `${budgetPct}%`, backgroundColor: budgetColor },
                      ]}
                    />
                  </View>
                  <View style={s.row}>
                    <Text style={s.budgetChip}>Phòng: {formatVnd(budgetInfo?.stay_vnd)}</Text>
                    <Text style={s.budgetChip}>Xăng: {formatVnd(budgetInfo?.fuel_vnd)}</Text>
                    <Text style={s.budgetChip}>Ăn: {formatVnd(budgetInfo?.food_vnd)}</Text>
                    <Text style={s.budgetChip}>
                      Cafe/Vé: {formatVnd(budgetInfo?.tickets_coffee_vnd)}
                    </Text>
                  </View>
                </View>

                {/* Warnings + 1-Tap Auto-Optimize */}
                {warnings.length > 0 && (
                  <View style={s.warningCard}>
                    <View style={s.inlineTitleRow}>
                      <Ionicons name="warning-outline" size={16} color={theme.warning} />
                      <Text style={s.warningHead}>
                        Phát hiện {warnings.length} điểm cần lưu ý trong lịch trình
                      </Text>
                    </View>
                    {warnings.map((w, idx) => (
                      <View key={`${w.code}-${idx}`} style={s.warningItem}>
                        <Text style={s.warningTitle}>• {w.title}</Text>
                        <Text style={s.warningDetail}>{w.detail}</Text>
                      </View>
                    ))}
                    <ActionButton
                      label={
                        editBusy
                          ? 'Đang tối ưu lộ trình…'
                          : 'Tự động tối ưu đường gần nhất'
                      }
                      icon="flash-outline"
                      variant="accent"
                      loading={editBusy}
                      onPress={() => void handleEditMutation({ action: 'AUTO_OPTIMIZE' })}
                    />
                  </View>
                )}

                {!!changeNotice && (
                  <View style={s.noticeBanner}>
                    <Ionicons name="checkmark-circle" size={16} color={theme.success} />
                    <Text style={s.noticeText}>{changeNotice}</Text>
                  </View>
                )}

                {draft.weather?.summary && (
                  <View style={s.weatherStrip}>
                    <Ionicons name="partly-sunny-outline" size={16} color={theme.info} />
                    <Text style={s.weatherText}>{draft.weather.summary}</Text>
                  </View>
                )}

                {/* Day-by-Day Cards */}
                {draft.itinerary?.days.map(day => {
                  const isReturnDay = day.day_number === (draft.itinerary?.days.length ?? 0);
                  return (
                    <View key={day.day_id} style={s.dayPreviewCard}>
                      <View style={s.rowBetween}>
                        <Text style={[s.dayHead, { flex: 1 }]}>
                          Ngày {day.day_number} ({day.date})
                        </Text>
                        <Text style={s.dayMetric}>
                          {day.distance_km ?? 0}km · ~{day.travel_minutes ?? 0}p
                        </Text>
                      </View>
                      <Text style={s.dayTheme}>{day.theme}</Text>

                      {!!day.google_maps_dir_url && (
                        <Pressable
                          onPress={() => void Linking.openURL(day.google_maps_dir_url!)}
                          style={s.gmapsBtn}
                        >
                          <Ionicons name="navigate-outline" size={14} color={theme.info} />
                          <Text style={s.gmapsBtnText}>
                            Xem tuyến xe máy Ngày {day.day_number} trên Google Maps
                          </Text>
                        </Pressable>
                      )}

                      {day.activities
                        .filter(a => a.type !== 'TRAVEL')
                        .map(a => {
                          const isVisit = a.type === 'VISIT';
                          return (
                            <View key={a.activity_id} style={s.studioActCard}>
                              <View style={s.actRow}>
                                <Text style={s.actTime}>{a.start_time}</Text>
                                <View style={{ flex: 1, gap: 2 }}>
                                  <View style={s.inlineTitleRow}>
                                    <Ionicons
                                      name={a.type === 'REST' ? 'cafe-outline' : 'location-outline'}
                                      size={14}
                                      color={a.type === 'REST' ? theme.warning : theme.pine}
                                    />
                                    <Text style={s.actName} numberOfLines={2}>
                                      {a.name}
                                    </Text>
                                  </View>
                                  {a.place && (
                                    <Text style={s.actSub}>
                                      {formatPriceRange(a.place.price_min_vnd, a.place.price_max_vnd)}
                                      {a.place.road_difficulty === 'STEEP_PASS'
                                        ? ' · Đường dốc gắt'
                                        : ''}
                                    </Text>
                                  )}
                                </View>
                              </View>

                              {isVisit && (
                                <View style={s.actEditRow}>
                                  {!!a.place?.google_maps_url && (
                                    <Pressable
                                      onPress={() => void Linking.openURL(a.place!.google_maps_url!)}
                                      style={s.actEditBtn}
                                    >
                                      <Ionicons name="map-outline" size={13} color={theme.ink} />
                                      <Text style={s.actEditText}>Maps</Text>
                                    </Pressable>
                                  )}
                                  <Pressable
                                    disabled={editBusy}
                                    onPress={() =>
                                      void handleOpenSwap(day.day_number, a.activity_id, a.name)
                                    }
                                    style={s.actEditBtn}
                                  >
                                    <Ionicons name="swap-horizontal-outline" size={13} color={theme.ink} />
                                    <Text style={s.actEditText}>Đổi điểm</Text>
                                  </Pressable>
                                  <Pressable
                                    disabled={editBusy}
                                    onPress={() =>
                                      void handleEditMutation({
                                        action: 'REMOVE',
                                        day_number: day.day_number,
                                        activity_id: a.activity_id,
                                      })
                                    }
                                    style={[
                                      s.actEditBtn,
                                      {
                                        borderColor: theme.dangerBorder,
                                        backgroundColor: theme.dangerSoft,
                                      },
                                    ]}
                                  >
                                    <Ionicons name="trash-outline" size={13} color={theme.danger} />
                                    <Text style={[s.actEditText, { color: theme.danger }]}>Bỏ</Text>
                                  </Pressable>
                                </View>
                              )}
                            </View>
                          );
                        })}

                      {!isReturnDay && (
                        <Pressable
                          disabled={editBusy}
                          onPress={() => {
                            setAddDayNumber(addDayNumber === day.day_number ? null : day.day_number);
                            setAddSearch('');
                            setAddGeoResults([]);
                          }}
                          style={s.addDayBtn}
                        >
                          <Ionicons
                            name={addDayNumber === day.day_number ? 'chevron-up' : 'add-circle-outline'}
                            size={15}
                            color={theme.pine}
                          />
                          <Text style={s.addDayBtnText}>
                            {addDayNumber === day.day_number
                              ? 'Đóng bảng thêm điểm'
                              : `Thêm điểm vào Ngày ${day.day_number}`}
                          </Text>
                        </Pressable>
                      )}

                      {addDayNumber === day.day_number && (
                        <View style={s.inlineDrawer}>
                          <View style={s.row}>
                            <Pressable
                              onPress={() => setAddTab('CATALOG')}
                              style={[s.chip, addTab === 'CATALOG' && s.chipActive]}
                            >
                              <Text style={[s.chipText, addTab === 'CATALOG' && s.chipTextActive]}>
                                Danh mục Đà Lạt
                              </Text>
                            </Pressable>
                            <Pressable
                              onPress={() => setAddTab('SEARCH_REAL')}
                              style={[s.chip, addTab === 'SEARCH_REAL' && s.chipActive]}
                            >
                              <Text
                                style={[s.chipText, addTab === 'SEARCH_REAL' && s.chipTextActive]}
                              >
                                Tìm địa chỉ thật (OSM)
                              </Text>
                            </Pressable>
                          </View>

                          <View style={s.searchRow}>
                            <TextInput
                              value={addSearch}
                              onChangeText={setAddSearch}
                              placeholder={
                                addTab === 'CATALOG'
                                  ? 'Lọc quán cafe, món ăn, điểm check-in…'
                                  : 'Nhập tên địa điểm thật ở Đà Lạt (VD: Đồi Đa Phú)…'
                              }
                              placeholderTextColor={theme.muted}
                              style={[s.input, { flex: 1 }]}
                              onSubmitEditing={() =>
                                addTab === 'SEARCH_REAL' && void handleSearchAddRealPlace()
                              }
                            />
                            {addTab === 'SEARCH_REAL' && (
                              <Pressable
                                disabled={addGeoBusy}
                                onPress={() => void handleSearchAddRealPlace()}
                                style={s.searchBtn}
                              >
                                <Text style={s.searchBtnText}>{addGeoBusy ? '…' : 'Tìm'}</Text>
                              </Pressable>
                            )}
                          </View>

                          {addTab === 'CATALOG' ? (
                            <View style={{ gap: 6 }}>
                              {addableCatalogSpots.map(sp => (
                                <Pressable
                                  key={sp.place_id}
                                  disabled={editBusy}
                                  onPress={() =>
                                    void handleEditMutation({
                                      action: 'ADD',
                                      day_number: day.day_number,
                                      new_place_id: sp.place_id,
                                    })
                                  }
                                  style={s.altRow}
                                >
                                  <View style={{ flex: 1 }}>
                                    <Text style={s.spotName}>{sp.name}</Text>
                                    <Text style={s.spotMeta}>
                                      {formatPriceRange(sp.price_min_vnd, sp.price_max_vnd)} ·{' '}
                                      {sp.address}
                                    </Text>
                                  </View>
                                  <Text style={s.altChoose}>+ Thêm</Text>
                                </Pressable>
                              ))}
                            </View>
                          ) : (
                            <View style={{ gap: 6 }}>
                              <View style={s.row}>
                                {(
                                  [
                                    { id: 'COFFEE', label: 'Cafe' },
                                    { id: 'FOOD', label: 'Ăn uống' },
                                    { id: 'SIGHTSEEING', label: 'Tham quan' },
                                  ] as const
                                ).map(c => (
                                  <Pressable
                                    key={c.id}
                                    onPress={() => setAddCustomCat(c.id)}
                                    style={[s.chip, addCustomCat === c.id && s.chipActive]}
                                  >
                                    <Text
                                      style={[
                                        s.chipText,
                                        addCustomCat === c.id && s.chipTextActive,
                                      ]}
                                    >
                                      {c.label}
                                    </Text>
                                  </Pressable>
                                ))}
                              </View>
                              <TextInput
                                value={addCustomPrice}
                                onChangeText={v => setAddCustomPrice(v.replace(/[^0-9]/g, ''))}
                                keyboardType="numeric"
                                placeholder="Chi phí dự kiến tại đây (VNĐ, VD: 65000)"
                                placeholderTextColor={theme.muted}
                                style={s.input}
                              />
                              {addGeoResults.map((r, i) => (
                                <Pressable
                                  key={i}
                                  disabled={editBusy}
                                  onPress={() =>
                                    void handleEditMutation({
                                      action: 'ADD',
                                      day_number: day.day_number,
                                      custom_place: {
                                        name: r.name,
                                        address: r.address,
                                        lat: r.lat,
                                        lng: r.lng,
                                        category: addCustomCat,
                                        price_vnd:
                                          Number(addCustomPrice.replace(/[^0-9]/g, '')) || 60000,
                                      },
                                    })
                                  }
                                  style={s.altRow}
                                >
                                  <View style={{ flex: 1 }}>
                                    <Text style={s.spotName}>{r.name}</Text>
                                    <Text style={s.spotMeta} numberOfLines={1}>
                                      {r.address}
                                    </Text>
                                  </View>
                                  <Text style={s.altChoose}>+ Thêm</Text>
                                </Pressable>
                              ))}
                            </View>
                          )}
                        </View>
                      )}
                    </View>
                  );
                })}

                {/* Swap Alternatives */}
                {swapTarget && (
                  <View style={s.swapBox}>
                    <View style={s.rowBetween}>
                      <Text style={[s.label, { flex: 1 }]}>
                        {`Đổi "${swapTarget.activityName}" (Ngày ${swapTarget.dayNumber})`}
                      </Text>
                      <Pressable onPress={() => setSwapTarget(null)} hitSlop={8}>
                        <Ionicons name="close" size={18} color={theme.muted} />
                      </Pressable>
                    </View>
                    {swapLoading ? (
                      <ActivityIndicator color={theme.pine} />
                    ) : swapAlts.length === 0 ? (
                      <Text style={s.subLabel}>Không còn điểm thay thế gần khu vực này.</Text>
                    ) : (
                      swapAlts.map(alt => (
                        <Pressable
                          key={alt.place_id}
                          disabled={editBusy}
                          onPress={() =>
                            void handleEditMutation({
                              action: 'SWAP',
                              day_number: swapTarget.dayNumber,
                              activity_id: swapTarget.activityId,
                              new_place_id: alt.place_id,
                            })
                          }
                          style={s.altRow}
                        >
                          <View style={{ flex: 1 }}>
                            <Text style={s.spotName}>{alt.name}</Text>
                            <Text style={s.spotMeta}>
                              Cách {alt.distance_km ?? '?'}km (~{alt.eta_minutes ?? '?'}p) ·{' '}
                              {formatPriceRange(alt.price_min_vnd, alt.price_max_vnd)}
                            </Text>
                          </View>
                          <Text style={s.altChoose}>Chọn đổi</Text>
                        </Pressable>
                      ))
                    )}
                  </View>
                )}

                {!!error && (
                  <View accessibilityRole="alert" style={s.errorBox}>
                    <Ionicons name="alert-circle-outline" size={18} color={theme.danger} />
                    <Text style={s.errorText}>{error}</Text>
                  </View>
                )}

                <ActionButton
                  label={
                    confirming
                      ? 'Đang kích hoạt hành trình…'
                      : 'Xác nhận & Kích hoạt Live Tracking'
                  }
                  icon="checkmark-circle-outline"
                  variant="primary"
                  loading={confirming}
                  disabled={editBusy}
                  onPress={() => void handleConfirm()}
                />
                <ActionButton
                  label="Quay lại Bước 2 (Đổi chỗ ở / Điểm muốn đi)"
                  icon="arrow-back"
                  variant="secondary"
                  onPress={() => setStep(2)}
                />
              </>
            )}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const createStyles = (t: AppPalette) =>
  StyleSheet.create({
    backdrop: { flex: 1, backgroundColor: t.scrim, justifyContent: 'flex-end' },
    sheet: {
      backgroundColor: t.bg,
      borderTopLeftRadius: radius.xxl,
      borderTopRightRadius: radius.xxl,
      borderTopWidth: 1,
      borderColor: t.border,
      maxHeight: '94%',
      paddingHorizontal: 16,
      paddingTop: 10,
      paddingBottom: 22,
      width: '100%',
      maxWidth: 720,
      alignSelf: 'center',
    },
    handle: {
      width: 44,
      height: 5,
      borderRadius: 3,
      backgroundColor: t.borderStrong,
      alignSelf: 'center',
      marginBottom: 8,
    },
    header: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 10 },
    eyebrowRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
    eyebrow: { fontSize: 11, fontWeight: '800', color: t.accentDark, letterSpacing: 0.6 },
    title: { fontSize: 19, fontWeight: '900', color: t.ink, letterSpacing: -0.3 },
    closeBtn: {
      width: 42,
      height: 42,
      borderRadius: radius.pill,
      backgroundColor: t.surface,
      borderWidth: 1,
      borderColor: t.border,
      alignItems: 'center',
      justifyContent: 'center',
    },
    stepper: { flexDirection: 'row', gap: 6, marginBottom: 12 },
    stepPill: {
      flex: 1,
      minHeight: 38,
      borderRadius: radius.md,
      backgroundColor: t.surfaceMuted,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 4,
    },
    stepPillActive: { backgroundColor: t.pine },
    stepPillDone: { backgroundColor: t.pineSoft, borderWidth: 1, borderColor: t.pineBorder },
    stepText: { fontSize: 12, fontWeight: '700', color: t.muted },
    stepTextActive: { color: t.onPine, fontWeight: '800' },
    stepTextDone: { color: t.pine, fontWeight: '800' },
    body: { gap: 12, paddingBottom: 28 },
    inlineTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 },
    memoryBox: {
      backgroundColor: t.pineSoft,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: t.pineBorder,
      borderLeftWidth: 4,
      borderLeftColor: t.pine,
      padding: 12,
      gap: 3,
    },
    memoryTitle: { fontSize: 12, fontWeight: '800', color: t.pine },
    memorySub: { fontSize: 13, color: t.ink, lineHeight: 19 },
    card: {
      backgroundColor: t.surface,
      borderRadius: radius.xl,
      padding: 15,
      borderWidth: 1,
      borderColor: t.border,
      gap: 9,
    },
    label: { fontSize: 14, fontWeight: '800', color: t.ink, flexShrink: 1 },
    subLabel: { fontSize: 12, color: t.muted, lineHeight: 18 },
    row: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
    rowBetween: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 8,
    },
    chip: {
      minHeight: 38,
      paddingHorizontal: 11,
      paddingVertical: 7,
      borderRadius: radius.sm,
      backgroundColor: t.surfaceMuted,
      borderWidth: 1,
      borderColor: t.border,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
    },
    chipActive: { backgroundColor: t.pine, borderColor: t.pine },
    chipText: { fontSize: 12, fontWeight: '700', color: t.ink },
    chipTextActive: { color: t.onPine },
    input: {
      backgroundColor: t.surfaceSubtle,
      borderWidth: 1,
      borderColor: t.border,
      borderRadius: radius.md,
      paddingHorizontal: 12,
      paddingVertical: 10,
      fontSize: 13,
      color: t.ink,
      minHeight: 44,
    },
    searchRow: { flexDirection: 'row', gap: 8, alignItems: 'center' },
    searchBtn: {
      minHeight: 44,
      backgroundColor: t.pine,
      paddingHorizontal: 15,
      borderRadius: radius.md,
      justifyContent: 'center',
    },
    searchBtnText: { color: t.onPine, fontWeight: '800', fontSize: 13 },
    gpsBtn: {
      minHeight: 36,
      backgroundColor: t.infoSoft,
      borderWidth: 1,
      borderColor: t.infoBorder,
      paddingHorizontal: 10,
      borderRadius: radius.sm,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
    },
    gpsBtnText: { color: t.info, fontWeight: '800', fontSize: 12 },
    originBanner: {
      backgroundColor: t.pineSoft,
      borderWidth: 1,
      borderColor: t.pineBorder,
      borderRadius: radius.md,
      padding: 11,
      gap: 4,
    },
    originChosenName: { fontSize: 13, fontWeight: '800', color: t.pine, flexShrink: 1 },
    originTip: { fontSize: 12, color: t.inkSecondary, lineHeight: 17 },
    geoList: {
      backgroundColor: t.surfaceSubtle,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: t.border,
      overflow: 'hidden',
    },
    geoItem: { padding: 11, borderBottomWidth: 1, borderBottomColor: t.border, gap: 2 },
    geoTitle: { fontSize: 13, fontWeight: '700', color: t.ink },
    geoAddr: { fontSize: 11, color: t.muted },
    budgetHighlight: {
      fontSize: 16,
      fontWeight: '900',
      color: t.pine,
      fontVariant: ['tabular-nums'],
    },
    budgetHint: {
      fontSize: 12,
      color: t.inkSecondary,
      lineHeight: 18,
      backgroundColor: t.surfaceSubtle,
      padding: 10,
      borderRadius: radius.sm,
    },
    toggleRow: {
      minHeight: 44,
      padding: 11,
      borderRadius: radius.md,
      backgroundColor: t.surfaceMuted,
      borderWidth: 1,
      borderColor: t.border,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    toggleRowActive: { backgroundColor: t.pineSoft, borderColor: t.pineBorder },
    toggleText: { flex: 1, fontSize: 13, fontWeight: '700', color: t.ink },
    presetCard: {
      padding: 12,
      borderRadius: radius.md,
      backgroundColor: t.surfaceSubtle,
      borderWidth: 1,
      borderColor: t.border,
      gap: 3,
    },
    presetCardActive: { backgroundColor: t.pineSoft, borderColor: t.pine, borderWidth: 1.5 },
    presetTitle: { fontSize: 13, fontWeight: '800', color: t.ink },
    presetDesc: { fontSize: 12, color: t.muted, lineHeight: 17 },
    tipItem: {
      backgroundColor: t.surfaceSubtle,
      borderRadius: radius.md,
      padding: 11,
      gap: 3,
    },
    tipTitle: { fontSize: 13, fontWeight: '800', color: t.ink },
    tipDetail: { fontSize: 12, color: t.muted, lineHeight: 18 },
    infoBox: {
      backgroundColor: t.pineSoft,
      borderWidth: 1,
      borderColor: t.pineBorder,
      borderRadius: radius.md,
      padding: 12,
    },
    infoBoxText: { fontSize: 12, color: t.pine, lineHeight: 18, fontWeight: '600' },
    stayCard: {
      backgroundColor: t.surfaceSubtle,
      borderRadius: radius.md,
      padding: 12,
      borderWidth: 1,
      borderColor: t.border,
      gap: 7,
    },
    stayCardSelected: { borderColor: t.pine, borderWidth: 2, backgroundColor: t.pineSoft },
    stayName: { fontSize: 14, fontWeight: '800', color: t.ink, flex: 1 },
    ratingRow: { flexDirection: 'row', alignItems: 'center', gap: 3 },
    stayRating: {
      fontSize: 12,
      fontWeight: '800',
      color: t.accentDark,
      fontVariant: ['tabular-nums'],
    },
    stayAddr: { fontSize: 12, color: t.muted, lineHeight: 17 },
    linkActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, alignItems: 'center', marginTop: 2 },
    linkChip: {
      minHeight: 36,
      paddingHorizontal: 10,
      borderRadius: radius.sm,
      backgroundColor: t.surface,
      borderWidth: 1,
      borderColor: t.border,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
    },
    linkChipText: { fontSize: 11, fontWeight: '700', color: t.ink },
    selectStayBtn: {
      marginLeft: 'auto',
      minHeight: 36,
      paddingHorizontal: 13,
      borderRadius: radius.sm,
      backgroundColor: t.surface,
      borderWidth: 1,
      borderColor: t.pine,
      justifyContent: 'center',
    },
    selectStayBtnActive: { backgroundColor: t.pine },
    selectStayText: { fontSize: 12, fontWeight: '800', color: t.pine },
    selectedTag: {
      backgroundColor: t.pine,
      paddingHorizontal: 10,
      paddingVertical: 6,
      borderRadius: radius.pill,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
    },
    selectedTagText: { color: t.onPine, fontSize: 11, fontWeight: '700' },
    spotRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      backgroundColor: t.surfaceSubtle,
      padding: 10,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: t.border,
    },
    spotRowPicked: { backgroundColor: t.pineSoft, borderColor: t.pine },
    spotName: { fontSize: 13, fontWeight: '700', color: t.ink },
    spotMeta: { fontSize: 11, color: t.muted },
    miniMapBtn: {
      width: 36,
      height: 36,
      borderRadius: radius.sm,
      backgroundColor: t.surface,
      borderWidth: 1,
      borderColor: t.border,
      alignItems: 'center',
      justifyContent: 'center',
    },
    miniAddBtn: {
      minHeight: 36,
      paddingHorizontal: 11,
      borderRadius: radius.sm,
      backgroundColor: t.surface,
      borderWidth: 1,
      borderColor: t.pine,
      justifyContent: 'center',
    },
    miniAddBtnActive: { backgroundColor: t.pine },
    miniAddText: { fontSize: 11, fontWeight: '800', color: t.pine },
    errorBox: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      backgroundColor: t.dangerSoft,
      borderColor: t.dangerBorder,
      borderWidth: 1,
      padding: 11,
      borderRadius: radius.md,
    },
    errorText: { flex: 1, color: t.danger, fontSize: 13, fontWeight: '600' },
    draftHero: {
      backgroundColor: t.heroBg,
      borderColor: t.heroBorder,
      borderWidth: 1,
      borderRadius: radius.xl,
      padding: 16,
      gap: 6,
    },
    draftTitle: { color: t.heroInk, fontSize: 18, fontWeight: '900' },
    draftSummary: { color: t.heroSub, fontSize: 12, lineHeight: 18 },
    statsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 4 },
    statPill: {
      backgroundColor: t.heroSurface,
      paddingHorizontal: 9,
      paddingVertical: 5,
      borderRadius: radius.sm,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
    },
    statVal: { color: t.heroInk, fontSize: 11, fontWeight: '700' },
    meterTrack: {
      height: 9,
      borderRadius: 6,
      backgroundColor: t.surfaceMuted,
      overflow: 'hidden',
    },
    meterFill: { height: '100%', borderRadius: 6 },
    budgetChip: {
      fontSize: 11,
      fontWeight: '700',
      color: t.inkSecondary,
      backgroundColor: t.surfaceSubtle,
      paddingHorizontal: 9,
      paddingVertical: 5,
      borderRadius: radius.sm,
      fontVariant: ['tabular-nums'],
    },
    warningCard: {
      backgroundColor: t.warningSoft,
      borderRadius: radius.lg,
      padding: 14,
      borderWidth: 1,
      borderColor: t.warningBorder,
      gap: 8,
    },
    warningHead: { fontSize: 13, fontWeight: '800', color: t.warning, flexShrink: 1 },
    warningItem: { gap: 2 },
    warningTitle: { fontSize: 12, fontWeight: '800', color: t.ink },
    warningDetail: { fontSize: 12, color: t.inkSecondary, lineHeight: 17 },
    noticeBanner: {
      backgroundColor: t.successSoft,
      borderColor: t.successBorder,
      borderWidth: 1,
      padding: 11,
      borderRadius: radius.md,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    noticeText: { flex: 1, color: t.success, fontSize: 12, fontWeight: '700' },
    weatherStrip: {
      backgroundColor: t.infoSoft,
      borderColor: t.infoBorder,
      borderWidth: 1,
      borderRadius: radius.md,
      padding: 11,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    weatherText: { flex: 1, color: t.info, fontSize: 12, fontWeight: '600', lineHeight: 17 },
    dayPreviewCard: {
      backgroundColor: t.surface,
      borderRadius: radius.lg,
      padding: 14,
      borderWidth: 1,
      borderColor: t.border,
      gap: 8,
    },
    dayHead: { fontSize: 14, fontWeight: '800', color: t.pine },
    dayMetric: {
      fontSize: 11,
      fontWeight: '800',
      color: t.accentDark,
      fontVariant: ['tabular-nums'],
    },
    dayTheme: { fontSize: 12, color: t.muted },
    gmapsBtn: {
      minHeight: 38,
      backgroundColor: t.infoSoft,
      borderColor: t.infoBorder,
      borderWidth: 1,
      paddingHorizontal: 10,
      borderRadius: radius.sm,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
    },
    gmapsBtnText: { color: t.info, fontSize: 12, fontWeight: '800' },
    studioActCard: { backgroundColor: t.surfaceSubtle, borderRadius: radius.md, padding: 11, gap: 7 },
    actRow: { flexDirection: 'row', gap: 8, alignItems: 'flex-start' },
    actTime: {
      width: 44,
      fontSize: 12,
      fontWeight: '800',
      color: t.accentDark,
      fontVariant: ['tabular-nums'],
    },
    actName: { fontSize: 13, fontWeight: '700', color: t.ink, flexShrink: 1 },
    actSub: { fontSize: 11, color: t.muted },
    actEditRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginLeft: 52 },
    actEditBtn: {
      minHeight: 34,
      paddingHorizontal: 10,
      borderRadius: radius.sm,
      backgroundColor: t.surface,
      borderWidth: 1,
      borderColor: t.border,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
    },
    actEditText: { fontSize: 11, fontWeight: '700', color: t.ink },
    addDayBtn: {
      minHeight: 40,
      borderRadius: radius.md,
      borderWidth: 1,
      borderStyle: 'dashed',
      borderColor: t.pine,
      backgroundColor: t.pineSoft,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
    },
    addDayBtnText: { fontSize: 12, fontWeight: '800', color: t.pine },
    inlineDrawer: {
      backgroundColor: t.surfaceSubtle,
      borderRadius: radius.md,
      padding: 10,
      borderWidth: 1,
      borderColor: t.pineBorder,
      gap: 8,
    },
    swapBox: {
      backgroundColor: t.surface,
      borderRadius: radius.lg,
      padding: 14,
      borderWidth: 1.5,
      borderColor: t.accent,
      gap: 8,
    },
    altRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      backgroundColor: t.surfaceSubtle,
      padding: 11,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: t.border,
    },
    altChoose: { fontSize: 12, fontWeight: '800', color: t.pine },
  });
