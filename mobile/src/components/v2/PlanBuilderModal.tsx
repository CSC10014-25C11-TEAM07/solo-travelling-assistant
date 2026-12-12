import * as Location from 'expo-location';
import { useCallback, useEffect, useMemo, useState } from 'react';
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

import { AppIcon } from '@/components/ui/AppIcon';
import {
  ActionButton,
  RefreshPillButton,
  cardShadow,
  type AppIconName,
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
  fonts,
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

function formatShortDate(iso: string): string {
  const parts = iso.split('-');
  if (parts.length !== 3) return iso;
  return `${parts[2]}/${parts[1]}`;
}

function avgPlacePrice(place?: Partial<RichPlace> | null): number {
  if (!place) return 0;
  const pmin = place.price_min_vnd ?? 0;
  const pmax = place.price_max_vnd ?? pmin;
  return Math.round((pmin + pmax) / 2);
}

/** Deterministic non-mutating shuffle for "Làm mới" suggestion controls. */
function shuffleWithSeed<T>(items: T[], seed: number): T[] {
  if (seed <= 0 || items.length <= 1) return items;
  const copy = [...items];
  let s = (seed * 2654435761) >>> 0;
  for (let i = copy.length - 1; i > 0; i--) {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    const j = s % (i + 1);
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return copy;
}

const DEFAULT_ORIGIN: HcmcOrigin = {
  id: 'HCMC-Q1',
  name: 'Quận 1 · Trung tâm TP.HCM',
  lat: 10.7798,
  lng: 106.699,
  exit_tip: 'Đi qua Hầm Thủ Thiêm / Xa lộ Hà Nội → Cầu Đồng Nai; tránh giờ cao điểm 07:00–08:30.',
};

const INTEREST_OPTIONS: { id: string; label: string; icon: AppIconName }[] = [
  { id: 'nature', label: 'Thiên nhiên', icon: 'leaf' },
  { id: 'coffee', label: 'Cafe', icon: 'coffee' },
  { id: 'food', label: 'Ẩm thực', icon: 'food' },
  { id: 'culture', label: 'Văn hóa', icon: 'book' },
  { id: 'chill', label: 'Chữa lành', icon: 'drop' },
  { id: 'photo', label: 'Check-in', icon: 'camera' },
];

const PACE_OPTIONS: {
  id: 'RELAXED' | 'BALANCED' | 'PACKED';
  label: string;
  desc: string;
  icon: AppIconName;
}[] = [
  { id: 'RELAXED', label: 'Thong thả', desc: '3 điểm/ngày', icon: 'leaf' },
  { id: 'BALANCED', label: 'Cân bằng', desc: '4–5 điểm/ngày', icon: 'sliders' },
  { id: 'PACKED', label: 'Dày đặc', desc: '6 điểm/ngày', icon: 'bolt' },
];

const SWAP_PAGE_SIZE = 6;

export function PlanBuilderModal({
  visible,
  onClose,
  onConfirmed,
}: {
  visible: boolean;
  onClose: () => void;
  onConfirmed: (enriched: EnrichedTrip) => void;
}) {
  const { profile, selectedStayId, selectedStayName, selectedStayPlace, setSelectedStay } =
    useAssistant();
  const { theme } = useAppTheme();
  const s = useMemo(() => createStyles(theme), [theme]);
  const diffMap = useMemo(() => getDifficultyMeta(theme), [theme]);

  const [step, setStep] = useState<1 | 2 | 3>(1);

  // Catalog & presets
  const [origins, setOrigins] = useState<HcmcOrigin[]>([DEFAULT_ORIGIN]);
  const [guidePresets, setGuidePresets] = useState<GuidePreset[]>([]);
  const [prepTips, setPrepTips] = useState<DalatPrepTip[]>([]);
  const [budgetChips, setBudgetChips] = useState<number[]>([1500000, 2500000, 3500000, 5000000]);
  const [staysCatalog, setStaysCatalog] = useState<RichPlace[]>([]);
  const [spotsCatalog, setSpotsCatalog] = useState<RichPlace[]>([]);
  const [catalogLoaded, setCatalogLoaded] = useState(false);

  // Step 1 core inputs
  const [origin, setOrigin] = useState<HcmcOrigin>(DEFAULT_ORIGIN);
  const [originQuery, setOriginQuery] = useState('');
  const [originResults, setOriginResults] = useState<GeocodeResult[]>([]);
  const [originSearching, setOriginSearching] = useState(false);
  const [gpsBusy, setGpsBusy] = useState(false);

  const [daysCount, setDaysCount] = useState(3);
  const [departureDate, setDepartureDate] = useState(addDaysIso(2));
  const [departureTime, setDepartureTime] = useState('05:30');
  const [budgetInput, setBudgetInput] = useState('2500000');
  const [showBudgetCustom, setShowBudgetCustom] = useState(false);
  const [tripPace, setTripPace] = useState<'RELAXED' | 'BALANCED' | 'PACKED'>('BALANCED');
  const [huntClouds, setHuntClouds] = useState(false);
  const [minRest, setMinRest] = useState(60);
  const [interests, setInterests] = useState<string[]>(
    profile?.travel_styles?.length ? profile.travel_styles.slice(0, 4) : ['nature', 'coffee', 'food']
  );
  const [guidePresetId, setGuidePresetId] = useState<string | null>(null);

  // Step 1 Progressive Disclosure drawers & tooltips
  const [originSheetOpen, setOriginSheetOpen] = useState(false);
  const [scheduleSheetOpen, setScheduleSheetOpen] = useState(false);
  const [advancedSheetOpen, setAdvancedSheetOpen] = useState(false);
  const [showTimeTip, setShowTimeTip] = useState(false);

  // Step 2 segmented tabs + stay & spots state
  const [step2Tab, setStep2Tab] = useState<'STAY' | 'SPOTS'>('STAY');
  const [stayMode, setStayMode] = useState<'AUTO' | 'CATALOG' | 'CUSTOM'>(
    selectedStayId ? 'CATALOG' : 'AUTO'
  );
  const [chosenStayId, setChosenStayId] = useState<string | null>(selectedStayId);
  const [staySearch, setStaySearch] = useState('');
  const [stayShuffleSeed, setStayShuffleSeed] = useState(0);
  const [stayPreview, setStayPreview] = useState<RichPlace | null>(null);
  const [customStayName, setCustomStayName] = useState('');
  const [customStayAddr, setCustomStayAddr] = useState('');
  const [customStayPrice, setCustomStayPrice] = useState('450000');
  const [customStayCoords, setCustomStayCoords] = useState<{ lat: number; lng: number }>({
    lat: 11.9408,
    lng: 108.4451,
  });
  const [stayGeoResults, setStayGeoResults] = useState<GeocodeResult[]>([]);
  const [stayGeoBusy, setStayGeoBusy] = useState(false);

  const [mustVisitIds, setMustVisitIds] = useState<string[]>([]);
  const [spotCategory, setSpotCategory] = useState<'ALL' | 'COFFEE' | 'FOOD' | 'SIGHTSEEING'>('ALL');
  const [spotSearch, setSpotSearch] = useState('');
  const [spotShuffleSeed, setSpotShuffleSeed] = useState(0);

  // Step 3 Studio state
  const [draft, setDraft] = useState<(EnrichedTrip & { draft_id: string }) | null>(null);
  const [activeDayNum, setActiveDayNum] = useState(1);
  const [showBudgetDetail, setShowBudgetDetail] = useState(false);
  const [showWeatherTip, setShowWeatherTip] = useState(false);
  const [showWarningsDetail, setShowWarningsDetail] = useState(false);
  const [showPrepTips, setShowPrepTips] = useState(false);
  const [busy, setBusy] = useState(false);
  const [editBusy, setEditBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState('');
  const [changeNotice, setChangeNotice] = useState('');

  // Step 3 Progressive Disclosure sheets (Action menu / Swap / Add)
  const [actionMenuAct, setActionMenuAct] = useState<{
    dayNumber: number;
    activityId: string;
    name: string;
    mapsUrl?: string | null;
  } | null>(null);
  const [swapTarget, setSwapTarget] = useState<{
    dayNumber: number;
    activityId: string;
    activityName: string;
  } | null>(null);
  const [swapAlts, setSwapAlts] = useState<RichPlace[]>([]);
  const [swapPage, setSwapPage] = useState(0);
  const [swapLoading, setSwapLoading] = useState(false);

  const [addDayNumber, setAddDayNumber] = useState<number | null>(null);
  const [addTab, setAddTab] = useState<'CATALOG' | 'SEARCH_REAL'>('CATALOG');
  const [addSearch, setAddSearch] = useState('');
  const [addShuffleSeed, setAddShuffleSeed] = useState(0);
  const [addGeoResults, setAddGeoResults] = useState<GeocodeResult[]>([]);
  const [addGeoBusy, setAddGeoBusy] = useState(false);
  const [addCustomCat, setAddCustomCat] = useState<'COFFEE' | 'FOOD' | 'SIGHTSEEING'>('COFFEE');
  const [addCustomPrice, setAddCustomPrice] = useState('65000');

  const populateCustomStayFromPlace = useCallback((place: Partial<RichPlace> | null | undefined) => {
    if (!place) return;
    if (place.name) setCustomStayName(place.name);
    if (place.address) setCustomStayAddr(place.address);
    const avgPrice = avgPlacePrice(place);
    const rounded = avgPrice > 0 ? Math.round(avgPrice / 10000) * 10000 : 450000;
    setCustomStayPrice(String(Math.max(100000, rounded)));
    if (typeof place.lat === 'number' && typeof place.lng === 'number') {
      setCustomStayCoords({ lat: place.lat, lng: place.lng });
    }
  }, []);

  useEffect(() => {
    if (!visible || catalogLoaded) return;
    let active = true;
    Promise.all([
      getPlanPresets().catch(() => null),
      fetchRichPlaces({ category: 'STAY', limit: 300 }).catch(() => null),
      fetchRichPlaces({ limit: 1500 }).catch(() => null),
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

  // Feedback #3 & #4: Sync Explore-selected stay into Step 2 & auto-fill Custom Stay fields
  const syncStayKey =
    visible && selectedStayId
      ? `${selectedStayId}|${staysCatalog.some(st => st.place_id === selectedStayId) ? 'cat' : 'ctx'}`
      : '';
  const [lastSyncedStayKey, setLastSyncedStayKey] = useState('');
  if (!visible && lastSyncedStayKey) {
    setLastSyncedStayKey('');
  } else if (syncStayKey && syncStayKey !== lastSyncedStayKey) {
    setLastSyncedStayKey(syncStayKey);
    setChosenStayId(selectedStayId);
    setStayMode('CATALOG');
    const matched = staysCatalog.find(st => st.place_id === selectedStayId) ?? selectedStayPlace;
    if (matched) {
      populateCustomStayFromPlace(matched);
    } else if (selectedStayName) {
      setCustomStayName(prev => prev || selectedStayName);
    }
  }

  const activeChosenStayObj = useMemo<Partial<RichPlace> | null>(() => {
    if (!chosenStayId) return null;
    return (
      staysCatalog.find(st => st.place_id === chosenStayId) ??
      (selectedStayPlace?.place_id === chosenStayId ? selectedStayPlace : null) ??
      (selectedStayId === chosenStayId && selectedStayName
        ? { place_id: chosenStayId, name: selectedStayName }
        : null)
    );
  }, [chosenStayId, staysCatalog, selectedStayId, selectedStayName, selectedStayPlace]);

  const budgetVnd = Math.max(500000, Number(budgetInput.replace(/[^0-9]/g, '')) || 2500000);
  const nights = Math.max(1, daysCount - 1);
  // Match backend average nightly cap accurately
  const suggestedNightlyCap = Math.max(200000, Math.round((budgetVnd * 0.42) / nights / 10000) * 10000);

  const filteredStays = useMemo(() => {
    const q = staySearch.trim().toLowerCase();
    const list = staysCatalog.filter(st => {
      if (!q) return true;
      return `${st.name} ${st.address} ${st.solo_tips}`.toLowerCase().includes(q);
    });
    const ranked = [...list].sort((a, b) => {
      const aFit = avgPlacePrice(a) <= suggestedNightlyCap ? 1 : 0;
      const bFit = avgPlacePrice(b) <= suggestedNightlyCap ? 1 : 0;
      if (aFit !== bFit) return bFit - aFit;
      return b.rating - a.rating;
    });
    const pinned = chosenStayId ? ranked.find(st => st.place_id === chosenStayId) : undefined;
    const rest = pinned ? ranked.filter(st => st.place_id !== pinned.place_id) : ranked;
    const orderedRest = stayShuffleSeed > 0 ? shuffleWithSeed(rest, stayShuffleSeed) : rest;
    return pinned ? [pinned, ...orderedRest] : orderedRest;
  }, [staysCatalog, staySearch, suggestedNightlyCap, chosenStayId, stayShuffleSeed]);

  const filteredSpots = useMemo(() => {
    const q = spotSearch.trim().toLowerCase();
    const matched = spotsCatalog.filter(sp => {
      if (spotCategory !== 'ALL' && sp.category !== spotCategory) return false;
      if (!q) return true;
      return `${sp.name} ${sp.address} ${sp.solo_tips}`.toLowerCase().includes(q);
    });
    return spotShuffleSeed > 0 ? shuffleWithSeed(matched, spotShuffleSeed) : matched;
  }, [spotsCatalog, spotCategory, spotSearch, spotShuffleSeed]);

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

  const addableCatalogPool = useMemo(() => {
    const q = addSearch.trim().toLowerCase();
    return spotsCatalog
      .filter(sp => !usedDraftPlaceIds.has(sp.place_id))
      .filter(sp => (!q ? true : `${sp.name} ${sp.address}`.toLowerCase().includes(q)));
  }, [spotsCatalog, usedDraftPlaceIds, addSearch]);

  const addableCatalogSpots = useMemo(() => {
    const ordered =
      addShuffleSeed > 0
        ? shuffleWithSeed(addableCatalogPool, addShuffleSeed)
        : addableCatalogPool;
    return ordered.slice(0, 10);
  }, [addableCatalogPool, addShuffleSeed]);

  const visibleSwapAlts = useMemo(() => {
    if (swapAlts.length <= SWAP_PAGE_SIZE) {
      return swapPage > 0 ? shuffleWithSeed(swapAlts, swapPage) : swapAlts;
    }
    const start = (swapPage * SWAP_PAGE_SIZE) % swapAlts.length;
    const batch: RichPlace[] = [];
    for (let i = 0; i < Math.min(SWAP_PAGE_SIZE, swapAlts.length); i++) {
      batch.push(swapAlts[(start + i) % swapAlts.length]);
    }
    return batch;
  }, [swapAlts, swapPage]);

  function resetAndClose() {
    setDraft(null);
    setStep(1);
    setError('');
    setChangeNotice('');
    setOriginSheetOpen(false);
    setScheduleSheetOpen(false);
    setAdvancedSheetOpen(false);
    setStayPreview(null);
    setActionMenuAct(null);
    setSwapTarget(null);
    setAddDayNumber(null);
    onClose();
  }

  function handleSelectStayMode(nextMode: 'AUTO' | 'CATALOG' | 'CUSTOM') {
    setStayMode(nextMode);
    if (nextMode === 'CUSTOM' && !customStayName.trim() && activeChosenStayObj) {
      populateCustomStayFromPlace(activeChosenStayObj);
    }
  }

  function handleToggleCatalogStay(st: RichPlace) {
    const isSame = chosenStayId === st.place_id;
    if (isSame) {
      setChosenStayId(null);
      setSelectedStay(null, null, null);
    } else {
      setChosenStayId(st.place_id);
      setSelectedStay(st.place_id, st.name, st);
      populateCustomStayFromPlace(st);
    }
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
                name: `GPS (${pos.coords.latitude.toFixed(3)}, ${pos.coords.longitude.toFixed(3)})`,
                lat: Number(pos.coords.latitude.toFixed(5)),
                lng: Number(pos.coords.longitude.toFixed(5)),
                exit_tip: 'Tính tuyến trực tiếp từ tọa độ GPS hiện tại ra QL1A → QL20.',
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
          setError('Chưa có quyền GPS. Bạn có thể bấm "Đổi" để chọn khu vực.');
          return;
        }
        const loc = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
        setOrigin({
          name: `GPS (${loc.coords.latitude.toFixed(3)}, ${loc.coords.longitude.toFixed(3)})`,
          lat: Number(loc.coords.latitude.toFixed(5)),
          lng: Number(loc.coords.longitude.toFixed(5)),
          exit_tip: 'Tính tuyến trực tiếp từ tọa độ GPS hiện tại ra QL1A → QL20.',
        });
      }
      setOriginSheetOpen(false);
    } catch {
      setError('Không lấy được GPS lúc này. Hãy chọn nhanh quận/huyện.');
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
      setError('Ngày khởi hành cần dạng YYYY-MM-DD (VD: 2026-12-07).');
      return;
    }
    if (stayMode === 'CUSTOM' && customStayName.trim().length < 2) {
      setError('Vui lòng nhập tên nơi lưu trú hoặc chuyển sang "AI chọn giúp".');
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
                Number(customStayPrice.replace(/[^0-9]/g, '')) || 450000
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
      setActiveDayNum((res.itinerary?.days?.length ?? 0) >= 2 ? 2 : 1);
      setShowBudgetDetail(false);
      setShowWarningsDetail(false);
      setShowWeatherTip(false);
      setStep(3);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không thể tạo bản nháp lịch trình.');
    } finally {
      setBusy(false);
    }
  }

  async function handleOpenSwap(dayNumber: number, activityId: string, activityName: string) {
    if (!draft) return;
    setActionMenuAct(null);
    setSwapTarget({ dayNumber, activityId, activityName });
    setSwapLoading(true);
    setSwapAlts([]);
    setSwapPage(0);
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
      setActionMenuAct(null);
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
        const matched = staysCatalog.find(st => st.place_id === confirmed.metadata?.stay_place_id);
        setSelectedStay(
          confirmed.metadata.stay_place_id,
          confirmed.metadata.stay_place_name,
          matched ?? null
        );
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
  const activePreset = guidePresets.find(p => p.id === guidePresetId) ?? null;
  const paceLabel = PACE_OPTIONS.find(p => p.id === tripPace)?.label ?? 'Cân bằng';
  const originShort = origin.name.split('·')[0].trim();

  const stayTabSummary =
    stayMode === 'AUTO'
      ? 'AI chọn'
      : stayMode === 'CUSTOM'
        ? customStayName.trim() || 'Tự nhập'
        : activeChosenStayObj?.name
          ? '1 đã chọn'
          : 'Danh sách';

  const shownStays = filteredStays.slice(0, 10);
  const shownSpots = filteredSpots.slice(0, 14);
  const draftDays = draft?.itinerary?.days ?? [];
  const selectedDraftDay =
    draftDays.find(d => d.day_number === activeDayNum) ?? draftDays[0] ?? null;
  const isSelectedReturnDay =
    selectedDraftDay != null && selectedDraftDay.day_number === draftDays.length;

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={resetAndClose}>
      <View style={s.backdrop}>
        <View style={[s.sheet, cardShadow(theme)]}>
          <View style={s.handle} />

          {/* Clean Minimal Sticky Header + 3-Segment Progress Bar */}
          <View style={s.header}>
            {step > 1 ? (
              <Pressable
                onPress={() => {
                  setError('');
                  setStep(step === 3 ? 2 : 1);
                }}
                accessibilityRole="button"
                accessibilityLabel="Quay lại bước trước"
                style={({ pressed }) => [s.iconBtn, pressed && { opacity: 0.72 }]}
              >
                <AppIcon name="arrowLeft" size={18} color={theme.ink} weight="bold" />
              </Pressable>
            ) : (
              <View style={s.iconBtnSpacer} />
            )}

            <View style={{ flex: 1, alignItems: 'center' }}>
              <Text accessibilityRole="header" style={s.title} numberOfLines={1}>
                {step === 1
                  ? 'Tạo chuyến đi'
                  : step === 2
                    ? 'Chỗ ở & Điểm ghé'
                    : 'Xem & Chỉnh lịch'}
              </Text>
            </View>

            <Pressable
              onPress={resetAndClose}
              accessibilityRole="button"
              accessibilityLabel="Đóng"
              style={({ pressed }) => [s.iconBtn, pressed && { opacity: 0.72 }]}
            >
              <AppIcon name="close" size={18} color={theme.ink} weight="bold" />
            </Pressable>
          </View>

          {/* Slim 3-Step Indicator (clickable for completed steps) */}
          <View style={s.progressRow}>
            {([1, 2, 3] as const).map(num => {
              const filled = step >= num;
              const canJump = num < 3 || !!draft;
              return (
                <Pressable
                  key={num}
                  disabled={!canJump}
                  onPress={() => canJump && setStep(num)}
                  style={[s.progressBarSeg, filled && { backgroundColor: theme.pine }]}
                  accessibilityLabel={`Bước ${num}`}
                />
              );
            })}
            <Text style={s.stepCounter}>Bước {step}/3</Text>
          </View>

          {/* ==================== MAIN WORKSPACE ==================== */}
          <ScrollView
            style={{ flex: 1 }}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={s.body}
          >
            {/* ==================== STEP 1: SINGLE CLEAN SCREEN ==================== */}
            {step === 1 && (
              <>
                {/* 1. Origin Row */}
                <View style={s.section}>
                  <Text style={s.sectionLabel}>XUẤT PHÁT</Text>
                  <View style={s.rowBetween}>
                    <Pressable
                      onPress={() => setOriginSheetOpen(true)}
                      style={s.originSummaryPress}
                    >
                      <AppIcon name="pin" size={18} color={theme.pine} weight="duotone" />
                      <Text style={s.valueText} numberOfLines={1}>
                        {originShort}
                      </Text>
                    </Pressable>
                    <View style={s.inlineActions}>
                      <Pressable
                        disabled={gpsBusy}
                        onPress={() => void handleDetectOriginGps()}
                        style={s.ghostChip}
                      >
                        <AppIcon name="gps" size={14} color={theme.pine} weight="duotone" />
                        <Text style={s.ghostChipText}>{gpsBusy ? '…' : 'GPS'}</Text>
                      </Pressable>
                      <Pressable
                        onPress={() => setOriginSheetOpen(true)}
                        style={s.ghostChip}
                      >
                        <Text style={s.ghostChipText}>Đổi</Text>
                        <AppIcon name="caretRight" size={13} color={theme.muted} weight="bold" />
                      </Pressable>
                    </View>
                  </View>
                </View>

                <View style={s.divider} />

                {/* 2. Duration, Date & Departure Time */}
                <View style={s.section}>
                  <Text style={s.sectionLabel}>THỜI GIAN</Text>
                  <View style={s.chipRow}>
                    {[2, 3, 4, 5].map(n => {
                      const active = daysCount === n;
                      return (
                        <Pressable
                          key={n}
                          onPress={() => setDaysCount(n)}
                          style={[s.pill, active && s.pillActive]}
                        >
                          <Text style={[s.pillText, active && s.pillTextActive]}>
                            {n}N{n - 1}Đ
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>

                  <View style={s.metaTriggerRow}>
                    <Pressable
                      onPress={() => setScheduleSheetOpen(true)}
                      style={s.metaSelectBtn}
                    >
                      <AppIcon name="calendar" size={15} color={theme.pine} weight="duotone" />
                      <Text style={s.metaSelectLabel}>Ngày</Text>
                      <Text style={s.metaSelectVal}>{formatShortDate(departureDate)}</Text>
                      <AppIcon name="caretDown" size={13} color={theme.muted} weight="bold" />
                    </Pressable>

                    <Pressable
                      onPress={() => setScheduleSheetOpen(true)}
                      style={s.metaSelectBtn}
                    >
                      <AppIcon name="clock" size={15} color={theme.pine} weight="duotone" />
                      <Text style={s.metaSelectLabel}>Giờ</Text>
                      <Text style={s.metaSelectVal}>{departureTime}</Text>
                      <AppIcon name="caretDown" size={13} color={theme.muted} weight="bold" />
                    </Pressable>

                    <Pressable
                      onPress={() => setShowTimeTip(v => !v)}
                      accessibilityLabel="Gợi ý giờ xuất phát"
                      style={[s.infoIconBtn, showTimeTip && { borderColor: theme.pine }]}
                    >
                      <AppIcon name="info" size={16} color={theme.pine} weight="duotone" />
                    </Pressable>
                  </View>

                  {showTimeTip && (
                    <Text style={s.tooltipText}>
                      Khuyên xuất phát 05:00–06:00 để qua Đèo Bảo Lộc mát mẻ trước mưa chiều.
                    </Text>
                  )}
                </View>

                <View style={s.divider} />

                {/* 3. Budget */}
                <View style={s.section}>
                  <View style={s.rowBetween}>
                    <Text style={s.sectionLabel}>NGÂN SÁCH DỰ KIẾN</Text>
                    <Text style={s.metricAccent}>{formatVnd(budgetVnd)}</Text>
                  </View>
                  <View style={s.chipRow}>
                    {budgetChips.map(val => {
                      const active = budgetVnd === val;
                      return (
                        <Pressable
                          key={val}
                          onPress={() => {
                            setBudgetInput(String(val));
                            setShowBudgetCustom(false);
                          }}
                          style={[s.pill, active && s.pillActive]}
                        >
                          <Text style={[s.pillText, active && s.pillTextActive]}>
                            {(val / 1000000).toFixed(1).replace('.0', '')}tr
                          </Text>
                        </Pressable>
                      );
                    })}
                    <Pressable
                      onPress={() => setShowBudgetCustom(v => !v)}
                      style={[s.pill, showBudgetCustom && s.pillActive]}
                    >
                      <Text style={[s.pillText, showBudgetCustom && s.pillTextActive]}>
                        Số khác
                      </Text>
                    </Pressable>
                  </View>
                  {showBudgetCustom && (
                    <TextInput
                      value={budgetInput}
                      onChangeText={v => setBudgetInput(v.replace(/[^0-9]/g, ''))}
                      keyboardType="numeric"
                      placeholder="Nhập ngân sách VNĐ (VD: 2500000)"
                      placeholderTextColor={theme.muted}
                      style={s.input}
                    />
                  )}
                </View>

                <View style={s.divider} />

                {/* 4. Experience Interests + Cloud Hunting */}
                <View style={s.section}>
                  <Text style={s.sectionLabel}>GU TRẢI NGHIỆM</Text>
                  <View style={s.chipRow}>
                    {INTEREST_OPTIONS.map(item => {
                      const active = interests.includes(item.id);
                      return (
                        <Pressable
                          key={item.id}
                          onPress={() => toggleInterest(item.id)}
                          style={[s.pill, active && s.pillActive]}
                        >
                          <AppIcon
                            name={item.icon}
                            size={14}
                            color={active ? theme.onPine : theme.muted}
                            weight={active ? 'fill' : 'duotone'}
                          />
                          <Text style={[s.pillText, active && s.pillTextActive]}>{item.label}</Text>
                        </Pressable>
                      );
                    })}
                    <Pressable
                      onPress={() => setHuntClouds(v => !v)}
                      style={[s.pill, huntClouds && s.pillActive]}
                    >
                      <AppIcon
                        name="sun"
                        size={14}
                        color={huntClouds ? theme.onPine : theme.muted}
                        weight={huntClouds ? 'fill' : 'duotone'}
                      />
                      <Text style={[s.pillText, huntClouds && s.pillTextActive]}>
                        Săn mây 05:15
                      </Text>
                    </Pressable>
                  </View>
                </View>

                <View style={s.divider} />

                {/* 5. Single Progressive Disclosure Row for Advanced Settings */}
                <Pressable
                  onPress={() => setAdvancedSheetOpen(true)}
                  style={s.drawerTriggerRow}
                  accessibilityRole="button"
                >
                  <AppIcon name="sliders" size={17} color={theme.pine} weight="duotone" />
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={s.drawerTriggerTitle}>Tùy chỉnh nâng cao</Text>
                    <Text style={s.drawerTriggerSub} numberOfLines={1}>
                      {paceLabel} · Nghỉ ≥{minRest}p
                      {activePreset ? ` · ${activePreset.title.replace(/^[^\wÀ-ỹ]+/, '')}` : ''}
                    </Text>
                  </View>
                  <AppIcon name="caretRight" size={15} color={theme.muted} weight="bold" />
                </Pressable>
              </>
            )}

            {/* ==================== STEP 2: 2 CLEAN TABS (STAY | SPOTS) ==================== */}
            {step === 2 && (
              <>
                {/* Segmented Tab Switcher */}
                <View style={s.segmentedBar}>
                  <Pressable
                    onPress={() => setStep2Tab('STAY')}
                    style={[s.segTab, step2Tab === 'STAY' && s.segTabActive]}
                  >
                    <AppIcon
                      name="home"
                      size={15}
                      color={step2Tab === 'STAY' ? theme.pine : theme.muted}
                      weight={step2Tab === 'STAY' ? 'duotone' : 'regular'}
                    />
                    <Text
                      style={[s.segTabText, step2Tab === 'STAY' && s.segTabTextActive]}
                      numberOfLines={1}
                    >
                      Lưu trú · {stayTabSummary}
                    </Text>
                  </Pressable>

                  <Pressable
                    onPress={() => setStep2Tab('SPOTS')}
                    style={[s.segTab, step2Tab === 'SPOTS' && s.segTabActive]}
                  >
                    <AppIcon
                      name="pushPin"
                      size={15}
                      color={step2Tab === 'SPOTS' ? theme.pine : theme.muted}
                      weight={step2Tab === 'SPOTS' ? 'duotone' : 'regular'}
                    />
                    <Text
                      style={[s.segTabText, step2Tab === 'SPOTS' && s.segTabTextActive]}
                      numberOfLines={1}
                    >
                      Điểm ghé ({mustVisitIds.length})
                    </Text>
                  </Pressable>
                </View>

                {/* TAB A: STAY */}
                {step2Tab === 'STAY' && (
                  <View style={s.section}>
                    <View style={s.chipRow}>
                      {(
                        [
                          { id: 'AUTO', label: 'AI chọn giúp' },
                          { id: 'CATALOG', label: `Danh sách (${staysCatalog.length})` },
                          { id: 'CUSTOM', label: 'Tự nhập' },
                        ] as const
                      ).map(m => (
                        <Pressable
                          key={m.id}
                          onPress={() => handleSelectStayMode(m.id)}
                          style={[s.pill, stayMode === m.id && s.pillActive]}
                        >
                          <Text style={[s.pillText, stayMode === m.id && s.pillTextActive]}>
                            {m.label}
                          </Text>
                        </Pressable>
                      ))}
                    </View>

                    {stayMode === 'AUTO' && (
                      <View style={s.summarySurface}>
                        <View style={s.rowBetween}>
                          <View style={s.inlineRow}>
                            <AppIcon name="sparkle" size={16} color={theme.pine} weight="duotone" />
                            <Text style={s.valueText}>AI tự chọn theo ngân sách</Text>
                          </View>
                          <Text style={s.monoSmall}>≤ {formatVnd(suggestedNightlyCap)}/đêm</Text>
                        </View>
                        <Text style={s.mutedText}>
                          Tự lọc chỗ ở thực tế vừa ví ({nights} đêm), dễ chạy xe máy và không lặp
                          lại chuyến gần nhất.
                        </Text>
                      </View>
                    )}

                    {stayMode === 'CUSTOM' && (
                      <View style={{ gap: 10 }}>
                        {activeChosenStayObj?.name && (
                          <View style={s.inlineNoticeRow}>
                            <AppIcon name="checkCircle" size={14} color={theme.pine} weight="fill" />
                            <Text style={s.inlineNoticeText} numberOfLines={1}>
                              {customStayName.trim() === activeChosenStayObj.name
                                ? `Đã điền từ "${activeChosenStayObj.name}"`
                                : `Lấy thông tin "${activeChosenStayObj.name}"?`}
                            </Text>
                            {customStayName.trim() !== activeChosenStayObj.name && (
                              <Pressable
                                onPress={() => populateCustomStayFromPlace(activeChosenStayObj)}
                              >
                                <Text style={s.inlineLink}>Điền lại</Text>
                              </Pressable>
                            )}
                          </View>
                        )}
                        <TextInput
                          value={customStayName}
                          onChangeText={setCustomStayName}
                          placeholder="Tên homestay / khách sạn đã đặt"
                          placeholderTextColor={theme.muted}
                          style={s.input}
                        />
                        <View style={s.searchRow}>
                          <TextInput
                            value={customStayAddr}
                            onChangeText={setCustomStayAddr}
                            placeholder="Địa chỉ tại Đà Lạt"
                            placeholderTextColor={theme.muted}
                            style={[s.input, { flex: 1 }]}
                            onSubmitEditing={() => void handleSearchCustomStay()}
                          />
                          <Pressable
                            disabled={stayGeoBusy}
                            onPress={() => void handleSearchCustomStay()}
                            style={s.inlineActionBtn}
                          >
                            <Text style={s.inlineActionBtnText}>
                              {stayGeoBusy ? '…' : 'Định vị'}
                            </Text>
                          </Pressable>
                        </View>
                        {stayGeoResults.length > 0 && (
                          <View style={s.flatList}>
                            {stayGeoResults.map((r, i) => (
                              <Pressable
                                key={i}
                                onPress={() => {
                                  if (!customStayName.trim()) setCustomStayName(r.name);
                                  setCustomStayAddr(r.address);
                                  setCustomStayCoords({ lat: r.lat, lng: r.lng });
                                  setStayGeoResults([]);
                                }}
                                style={s.geoRow}
                              >
                                <Text style={s.rowTitle} numberOfLines={1}>
                                  {r.name}
                                </Text>
                                <Text style={s.mutedText} numberOfLines={1}>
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
                          placeholder="Giá phòng mỗi đêm (VNĐ)"
                          placeholderTextColor={theme.muted}
                          style={s.input}
                        />
                      </View>
                    )}

                    {stayMode === 'CATALOG' && (
                      <View style={{ gap: 10 }}>
                        <View style={s.searchRow}>
                          <View style={[s.searchInputWrap, { flex: 1 }]}>
                            <AppIcon name="search" size={16} color={theme.muted} weight="duotone" />
                            <TextInput
                              value={staySearch}
                              onChangeText={setStaySearch}
                              placeholder="Tìm homestay, khu vực…"
                              placeholderTextColor={theme.muted}
                              style={s.searchBareInput}
                            />
                          </View>
                          {staysCatalog.length > 1 && (
                            <RefreshPillButton
                              compact
                              label="Đổi gợi ý"
                              onPress={() => setStayShuffleSeed(v => v + 1)}
                            />
                          )}
                        </View>

                        {/* Flat Hairline Stay List (NO nested card borders!) */}
                        <View style={s.flatList}>
                          {shownStays.map((st, idx) => {
                            const selected = chosenStayId === st.place_id;
                            const avg = avgPlacePrice(st);
                            const fitsBudget = avg <= suggestedNightlyCap;
                            const diff = diffMap[st.road_difficulty] ?? diffMap.EASY;
                            return (
                              <View
                                key={st.place_id}
                                style={[
                                  s.flatRow,
                                  idx > 0 && s.flatRowBorder,
                                  selected && s.flatRowSelected,
                                ]}
                              >
                                <Pressable
                                  onPress={() => setStayPreview(st)}
                                  style={{ flex: 1, minWidth: 0, gap: 3 }}
                                >
                                  <View style={s.inlineRow}>
                                    <Text style={s.rowTitle} numberOfLines={1}>
                                      {st.name}
                                    </Text>
                                    <AppIcon
                                      name="star"
                                      size={11}
                                      color={theme.accentDark}
                                      weight="fill"
                                    />
                                    <Text style={s.monoRating}>{st.rating.toFixed(1)}</Text>
                                  </View>
                                  <View style={s.inlineRow}>
                                    <View
                                      style={[
                                        s.statusDot,
                                        {
                                          backgroundColor: fitsBudget
                                            ? theme.success
                                            : theme.warning,
                                        },
                                      ]}
                                    />
                                    <Text style={s.rowMeta} numberOfLines={1}>
                                      ~{formatVnd(avg)}/đêm · {diff.label}
                                      {st.dist_to_center_km != null
                                        ? ` · ${st.dist_to_center_km}km`
                                        : ''}
                                    </Text>
                                  </View>
                                </Pressable>

                                <Pressable
                                  onPress={() => setStayPreview(st)}
                                  accessibilityLabel={`Chi tiết ${st.name}`}
                                  style={s.moreBtn}
                                >
                                  <AppIcon name="info" size={16} color={theme.muted} weight="duotone" />
                                </Pressable>

                                <Pressable
                                  onPress={() => handleToggleCatalogStay(st)}
                                  style={[s.selectPill, selected && s.selectPillActive]}
                                >
                                  <Text
                                    style={[
                                      s.selectPillText,
                                      selected && { color: theme.onPine },
                                    ]}
                                  >
                                    {selected ? 'Đã chọn' : 'Chọn'}
                                  </Text>
                                </Pressable>
                              </View>
                            );
                          })}
                        </View>
                      </View>
                    )}
                  </View>
                )}

                {/* TAB B: MUST-VISIT SPOTS */}
                {step2Tab === 'SPOTS' && (
                  <View style={s.section}>
                    {mustVisitIds.length > 0 && (
                      <View style={s.chipRow}>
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
                              <AppIcon name="close" size={11} color={theme.onPine} weight="bold" />
                            </Pressable>
                          );
                        })}
                        <Pressable onPress={() => setMustVisitIds([])} style={s.clearTagBtn}>
                          <Text style={[s.inlineLink, { color: theme.danger }]}>Xóa hết</Text>
                        </Pressable>
                      </View>
                    )}

                    <View style={s.searchRow}>
                      <View style={[s.searchInputWrap, { flex: 1 }]}>
                        <AppIcon name="search" size={16} color={theme.muted} weight="duotone" />
                        <TextInput
                          value={spotSearch}
                          onChangeText={setSpotSearch}
                          placeholder="Tìm cafe, quán ăn, điểm ghé…"
                          placeholderTextColor={theme.muted}
                          style={s.searchBareInput}
                        />
                      </View>
                      {filteredSpots.length > 1 && (
                        <RefreshPillButton
                          compact
                          label="Đổi gợi ý"
                          onPress={() => setSpotShuffleSeed(v => v + 1)}
                        />
                      )}
                    </View>

                    <View style={s.chipRow}>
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
                          style={[s.pill, spotCategory === c.id && s.pillActive]}
                        >
                          <Text style={[s.pillText, spotCategory === c.id && s.pillTextActive]}>
                            {c.label}
                          </Text>
                        </Pressable>
                      ))}
                    </View>

                    <View style={s.flatList}>
                      {shownSpots.map((sp, idx) => {
                        const picked = mustVisitIds.includes(sp.place_id);
                        const avg = avgPlacePrice(sp);
                        const diff = diffMap[sp.road_difficulty] ?? diffMap.EASY;
                        return (
                          <View
                            key={sp.place_id}
                            style={[
                              s.flatRow,
                              idx > 0 && s.flatRowBorder,
                              picked && s.flatRowSelected,
                            ]}
                          >
                            <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                              <Text style={s.rowTitle} numberOfLines={1}>
                                {sp.name}
                              </Text>
                              <Text style={s.rowMeta} numberOfLines={1}>
                                {avg > 0 ? `~${formatVnd(avg)}` : 'Miễn phí'} · {diff.label}
                              </Text>
                            </View>
                            {!!sp.google_maps_url && (
                              <Pressable
                                onPress={() => void Linking.openURL(sp.google_maps_url!)}
                                accessibilityLabel={`Mở bản đồ ${sp.name}`}
                                style={s.moreBtn}
                              >
                                <AppIcon name="map" size={16} color={theme.muted} weight="duotone" />
                              </Pressable>
                            )}
                            <Pressable
                              onPress={() => toggleMustVisit(sp.place_id)}
                              style={[s.selectPill, picked && s.selectPillActive]}
                            >
                              <Text style={[s.selectPillText, picked && { color: theme.onPine }]}>
                                {picked ? 'Đã thêm' : '+ Thêm'}
                              </Text>
                            </Pressable>
                          </View>
                        );
                      })}
                    </View>
                  </View>
                )}
              </>
            )}

            {/* ==================== STEP 3: TOP SUMMARY + DAY TABS TIMELINE ==================== */}
            {step === 3 && draft && (
              <>
                {/* Single Clean Top Summary Surface (Hero + Budget + Weather + Inline Warning) */}
                <View style={s.summarySurface}>
                  <View style={s.rowBetween}>
                    <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                      <Text style={s.summaryTitle} numberOfLines={1}>
                        {draft.metadata?.title || `Đà Lạt ${daysCount}N${nights}Đ`}
                      </Text>
                      <Text style={s.rowMeta} numberOfLines={1}>
                        {draft.metadata?.stay_place_name} · ~{budgetInfo?.total_distance_km ?? 620} km
                      </Text>
                    </View>
                    {draft.weather?.summary ? (
                      <Pressable
                        onPress={() => setShowWeatherTip(v => !v)}
                        style={s.weatherPill}
                      >
                        <AppIcon name="cloudSun" size={14} color={theme.info} weight="duotone" />
                        <Text style={s.weatherPillText}>
                          {draft.weather.dalat_temp_min_c ?? 14}° · {draft.weather.dalat_rain_prob_pct ?? 40}%
                        </Text>
                      </Pressable>
                    ) : null}
                  </View>

                  {showWeatherTip && draft.weather?.summary && (
                    <Text style={s.tooltipText}>{draft.weather.summary}</Text>
                  )}

                  {/* Integrated Live Budget Bar */}
                  <Pressable
                    onPress={() => setShowBudgetDetail(v => !v)}
                    style={{ gap: 6, marginTop: 4 }}
                  >
                    <View style={s.rowBetween}>
                      <View style={s.inlineRow}>
                        <Text style={s.sectionLabel}>NGÂN SÁCH</Text>
                        <AppIcon
                          name={showBudgetDetail ? 'caretUp' : 'caretDown'}
                          size={12}
                          color={theme.muted}
                          weight="bold"
                        />
                      </View>
                      <Text style={[s.monoMetric, { color: budgetColor }]}>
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
                  </Pressable>

                  {showBudgetDetail && (
                    <View style={s.budgetBreakdownRow}>
                      <Text style={s.breakdownItem}>Phòng {formatVnd(budgetInfo?.stay_vnd)}</Text>
                      <Text style={s.breakdownItem}>Xăng {formatVnd(budgetInfo?.fuel_vnd)}</Text>
                      <Text style={s.breakdownItem}>Ăn {formatVnd(budgetInfo?.food_vnd)}</Text>
                      <Text style={s.breakdownItem}>
                        Cafe/Vé {formatVnd(budgetInfo?.tickets_coffee_vnd)}
                      </Text>
                    </View>
                  )}

                  {/* Compact 1-Line Warning Strip (never competes with bottom Primary CTA!) */}
                  {warnings.length > 0 && (
                    <View style={s.warningStrip}>
                      <Pressable
                        onPress={() => setShowWarningsDetail(v => !v)}
                        style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6 }}
                      >
                        <AppIcon name="warning" size={15} color={theme.warning} weight="fill" />
                        <Text style={s.warningStripText} numberOfLines={1}>
                          {warnings[0].title}
                          {warnings.length > 1 ? ` (+${warnings.length - 1})` : ''}
                        </Text>
                      </Pressable>
                      <Pressable
                        disabled={editBusy}
                        onPress={() => void handleEditMutation({ action: 'AUTO_OPTIMIZE' })}
                        style={s.optimizeInlineBtn}
                      >
                        <Text style={s.optimizeInlineText}>
                          {editBusy ? 'Đang tối ưu…' : 'Tối ưu ngay ›'}
                        </Text>
                      </Pressable>
                    </View>
                  )}

                  {showWarningsDetail && warnings.length > 0 && (
                    <View style={{ gap: 4, paddingTop: 2 }}>
                      {warnings.map((w, idx) => (
                        <Text key={idx} style={s.mutedText}>
                          • {w.title}: {w.detail}
                        </Text>
                      ))}
                    </View>
                  )}
                </View>

                {!!changeNotice && (
                  <View style={s.inlineNoticeRow}>
                    <AppIcon name="checkCircle" size={15} color={theme.success} weight="fill" />
                    <Text style={[s.inlineNoticeText, { color: theme.success }]}>
                      {changeNotice}
                    </Text>
                  </View>
                )}

                {/* Day Tabs (Only 1 Day Displayed at a Time!) */}
                <View style={s.dayTabsRow}>
                  {draftDays.map(day => {
                    const active = day.day_number === selectedDraftDay?.day_number;
                    return (
                      <Pressable
                        key={day.day_id}
                        onPress={() => setActiveDayNum(day.day_number)}
                        style={[s.dayTab, active && s.dayTabActive]}
                      >
                        <Text style={[s.dayTabText, active && s.dayTabTextActive]}>
                          Ngày {day.day_number}
                        </Text>
                        <Text style={[s.dayTabDate, active && { color: theme.pine }]}>
                          {formatShortDate(day.date)}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>

                {/* Active Day Workspace — Flat Hairline Timeline */}
                {selectedDraftDay && (
                  <View style={{ gap: 10 }}>
                    <View style={s.rowBetween}>
                      <Text style={s.monoSmall}>
                        {selectedDraftDay.distance_km ?? 0} km · ~
                        {selectedDraftDay.travel_minutes ?? 0}p chạy xe
                      </Text>
                      <View style={s.inlineActions}>
                        {!!selectedDraftDay.google_maps_dir_url && (
                          <Pressable
                            onPress={() =>
                              void Linking.openURL(selectedDraftDay.google_maps_dir_url!)
                            }
                            style={s.ghostChip}
                          >
                            <AppIcon name="navigate" size={13} color={theme.pine} weight="duotone" />
                            <Text style={s.ghostChipText}>Maps</Text>
                          </Pressable>
                        )}
                        {!isSelectedReturnDay && (
                          <Pressable
                            disabled={editBusy}
                            onPress={() => {
                              setAddDayNumber(selectedDraftDay.day_number);
                              setAddSearch('');
                              setAddShuffleSeed(0);
                              setAddGeoResults([]);
                            }}
                            style={s.ghostChip}
                          >
                            <AppIcon name="plus" size={13} color={theme.pine} weight="bold" />
                            <Text style={s.ghostChipText}>Thêm điểm</Text>
                          </Pressable>
                        )}
                      </View>
                    </View>

                    <View style={s.timelineList}>
                      {selectedDraftDay.activities
                        .filter(a => a.type !== 'TRAVEL')
                        .map((a, idx, arr) => {
                          const isVisit = a.type === 'VISIT';
                          const isLast = idx === arr.length - 1;
                          const avg = avgPlacePrice(a.place);
                          return (
                            <View key={a.activity_id} style={s.tlRow}>
                              <Text style={s.tlTime}>{a.start_time}</Text>

                              <View style={s.tlRailCol}>
                                <View
                                  style={[
                                    s.tlDot,
                                    {
                                      backgroundColor: isVisit ? theme.pine : theme.warning,
                                    },
                                  ]}
                                />
                                {!isLast && <View style={s.tlLine} />}
                              </View>

                              <Pressable
                                disabled={!isVisit || editBusy}
                                onPress={() =>
                                  isVisit &&
                                  setActionMenuAct({
                                    dayNumber: selectedDraftDay.day_number,
                                    activityId: a.activity_id,
                                    name: a.name,
                                    mapsUrl: a.place?.google_maps_url,
                                  })
                                }
                                style={[s.tlContent, !isLast && s.tlContentDivider]}
                              >
                                <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                                  <Text style={s.rowTitle} numberOfLines={2}>
                                    {a.name}
                                  </Text>
                                  <Text style={s.rowMeta} numberOfLines={1}>
                                    {a.type === 'REST'
                                      ? 'Nghỉ chân'
                                      : a.place?.category === 'COFFEE'
                                        ? 'Cà phê'
                                        : a.place?.category === 'FOOD'
                                          ? 'Ẩm thực'
                                          : a.place?.category === 'STAY'
                                            ? 'Lưu trú'
                                            : 'Tham quan'}
                                    {a.place
                                      ? avg > 0
                                        ? ` · ~${formatVnd(avg)}`
                                        : ' · Miễn phí'
                                      : ''}
                                    {a.place?.road_difficulty === 'STEEP_PASS' ? ' · Dốc gắt' : ''}
                                  </Text>
                                </View>

                                {isVisit && (
                                  <View style={s.moreBtn}>
                                    <Text style={s.moreDots}>⋯</Text>
                                  </View>
                                )}
                              </Pressable>
                            </View>
                          );
                        })}
                    </View>
                  </View>
                )}
              </>
            )}

            {!!error && (
              <View accessibilityRole="alert" style={s.errorRow}>
                <AppIcon name="warning" size={16} color={theme.danger} weight="fill" />
                <Text style={s.errorText}>{error}</Text>
              </View>
            )}
          </ScrollView>

          {/* ==================== STICKY SINGLE PRIMARY CTA FOOTER ==================== */}
          <View style={s.footer}>
            {step === 1 && (
              <ActionButton
                label="Tiếp tục: Chỗ ở"
                icon="arrowRight"
                variant="primary"
                onPress={() => {
                  setError('');
                  setStep(2);
                }}
              />
            )}
            {step === 2 && (
              <ActionButton
                label={busy ? 'Đang tạo lịch trình…' : 'Tạo lịch trình AI'}
                icon="sparkle"
                variant="primary"
                loading={busy}
                onPress={() => void handleGenerateDraft()}
              />
            )}
            {step === 3 && draft && (
              <ActionButton
                label={confirming ? 'Đang kích hoạt…' : 'Xác nhận & Bắt đầu đi'}
                icon="checkCircle"
                variant="primary"
                loading={confirming}
                disabled={editBusy}
                onPress={() => void handleConfirm()}
              />
            )}
          </View>
        </View>
      </View>

      {/* ==================== DRAWER 1: ORIGIN PICKER ==================== */}
      <Modal
        visible={originSheetOpen}
        animationType="slide"
        transparent
        onRequestClose={() => setOriginSheetOpen(false)}
      >
        <View style={s.subBackdrop}>
          <View style={s.subSheet}>
            <View style={s.rowBetween}>
              <Text style={s.subSheetTitle}>Chọn điểm xuất phát</Text>
              <Pressable onPress={() => setOriginSheetOpen(false)} style={s.iconBtn}>
                <AppIcon name="close" size={17} color={theme.ink} weight="bold" />
              </Pressable>
            </View>
            <View style={s.searchRow}>
              <TextInput
                value={originQuery}
                onChangeText={setOriginQuery}
                placeholder="Tìm địa chỉ (VD: ĐH Bách Khoa, Hàng Xanh…)"
                placeholderTextColor={theme.muted}
                style={[s.input, { flex: 1 }]}
                onSubmitEditing={() => void handleSearchOrigin()}
              />
              <Pressable
                disabled={originSearching}
                onPress={() => void handleSearchOrigin()}
                style={s.inlineActionBtn}
              >
                <Text style={s.inlineActionBtnText}>{originSearching ? '…' : 'Tìm'}</Text>
              </Pressable>
            </View>
            {originResults.length > 0 && (
              <View style={s.flatList}>
                {originResults.map((r, idx) => (
                  <Pressable
                    key={`${r.lat}-${r.lng}-${idx}`}
                    onPress={() => {
                      setOrigin({
                        name: r.name,
                        lat: r.lat,
                        lng: r.lng,
                        exit_tip: r.exit_tip || 'Lộ trình xe máy ra QL1A → Dầu Giây → QL20.',
                      });
                      setOriginResults([]);
                      setOriginQuery('');
                      setOriginSheetOpen(false);
                    }}
                    style={s.geoRow}
                  >
                    <Text style={s.rowTitle} numberOfLines={1}>
                      {r.name}
                    </Text>
                    <Text style={s.mutedText} numberOfLines={1}>
                      {r.address}
                    </Text>
                  </Pressable>
                ))}
              </View>
            )}
            <ScrollView style={{ maxHeight: 260 }} showsVerticalScrollIndicator={false}>
              <View style={s.chipRow}>
                {origins.map(hub => {
                  const active = origin.name === hub.name;
                  return (
                    <Pressable
                      key={hub.id || hub.name}
                      onPress={() => {
                        setOrigin(hub);
                        setOriginSheetOpen(false);
                      }}
                      style={[s.pill, active && s.pillActive]}
                    >
                      <Text style={[s.pillText, active && s.pillTextActive]}>
                        {hub.name.split('·')[0].trim()}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* ==================== DRAWER 2: DATE & TIME PICKER ==================== */}
      <Modal
        visible={scheduleSheetOpen}
        animationType="slide"
        transparent
        onRequestClose={() => setScheduleSheetOpen(false)}
      >
        <View style={s.subBackdrop}>
          <View style={s.subSheet}>
            <View style={s.rowBetween}>
              <Text style={s.subSheetTitle}>Ngày & Giờ xuất phát</Text>
              <Pressable onPress={() => setScheduleSheetOpen(false)} style={s.iconBtn}>
                <AppIcon name="close" size={17} color={theme.ink} weight="bold" />
              </Pressable>
            </View>
            <Text style={s.sectionLabel}>NGÀY KHỞI HÀNH</Text>
            <View style={s.chipRow}>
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
                    style={[s.pill, active && s.pillActive]}
                  >
                    <Text style={[s.pillText, active && s.pillTextActive]}>
                      {opt.label} ({formatShortDate(iso)})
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

            <Text style={[s.sectionLabel, { marginTop: 6 }]}>GIỜ XUẤT PHÁT</Text>
            <View style={s.chipRow}>
              {['04:30', '05:00', '05:30', '06:00', '07:00', '08:00'].map(t => (
                <Pressable
                  key={t}
                  onPress={() => setDepartureTime(t)}
                  style={[s.pill, departureTime === t && s.pillActive]}
                >
                  <Text
                    style={[
                      s.pillText,
                      { fontFamily: fonts.monoBold },
                      departureTime === t && s.pillTextActive,
                    ]}
                  >
                    {t}
                  </Text>
                </Pressable>
              ))}
            </View>

            <ActionButton
              label="Xong"
              variant="primary"
              onPress={() => setScheduleSheetOpen(false)}
            />
          </View>
        </View>
      </Modal>

      {/* ==================== DRAWER 3: ADVANCED OPTIONS & PRESETS ==================== */}
      <Modal
        visible={advancedSheetOpen}
        animationType="slide"
        transparent
        onRequestClose={() => setAdvancedSheetOpen(false)}
      >
        <View style={s.subBackdrop}>
          <View style={[s.subSheet, { maxHeight: '84%' }]}>
            <View style={s.rowBetween}>
              <Text style={s.subSheetTitle}>Tùy chỉnh nâng cao</Text>
              <Pressable onPress={() => setAdvancedSheetOpen(false)} style={s.iconBtn}>
                <AppIcon name="close" size={17} color={theme.ink} weight="bold" />
              </Pressable>
            </View>
            <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ gap: 18 }}>
              <View style={s.section}>
                <Text style={s.sectionLabel}>NHỊP ĐỘ CHUYẾN ĐI</Text>
                <Text style={s.mutedText}>
                  Điều chỉnh số điểm tham quan mỗi ngày tại Đà Lạt (Thảnh thơi: 3 điểm · Cân bằng: 5 điểm · Khám phá nhiều: 6 điểm).
                </Text>
                <View style={s.chipRow}>
                  {PACE_OPTIONS.map(p => {
                    const active = tripPace === p.id;
                    return (
                      <Pressable
                        key={p.id}
                        onPress={() => setTripPace(p.id)}
                        style={[s.pill, active && s.pillActive]}
                      >
                        <Text style={[s.pillText, active && s.pillTextActive]}>
                          {p.label} · {p.desc}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              <View style={s.section}>
                <Text style={s.sectionLabel}>NGHỈ TỐI THIỂU MỖI NGÀY</Text>
                <Text style={s.mutedText}>
                  Tổng thời gian nghỉ trưa/nghỉ dọc QL20 tối thiểu để tránh mỏi tay lái khi đi một mình.
                </Text>
                <View style={s.chipRow}>
                  {[45, 60, 90, 120].map(m => (
                    <Pressable
                      key={m}
                      onPress={() => setMinRest(m)}
                      style={[s.pill, minRest === m && s.pillActive]}
                    >
                      <Text style={[s.pillText, minRest === m && s.pillTextActive]}>≥ {m}p</Text>
                    </Pressable>
                  ))}
                </View>
              </View>

              {guidePresets.length > 0 && (
                <View style={s.section}>
                  <Text style={s.sectionLabel}>CHỌN NHANH CHỦ ĐỀ MẪU</Text>
                  <View style={s.flatList}>
                    <Pressable
                      onPress={() => applyGuidePreset(null)}
                      style={[s.flatRow, guidePresetId === null && s.flatRowSelected]}
                    >
                      <View style={{ flex: 1 }}>
                        <Text style={s.rowTitle}>Tự thiết kế tự do</Text>
                        <Text style={s.rowMeta}>AI tự gợi ý đa dạng theo gu & ngân sách</Text>
                      </View>
                      {guidePresetId === null && (
                        <AppIcon name="checkCircle" size={18} color={theme.pine} weight="fill" />
                      )}
                    </Pressable>
                    {guidePresets.map(pr => {
                      const active = guidePresetId === pr.id;
                      return (
                        <Pressable
                          key={pr.id}
                          onPress={() => applyGuidePreset(pr)}
                          style={[s.flatRow, s.flatRowBorder, active && s.flatRowSelected]}
                        >
                          <View style={{ flex: 1 }}>
                            <Text style={s.rowTitle}>{pr.title}</Text>
                            <Text style={s.rowMeta} numberOfLines={1}>
                              {pr.subtitle}
                            </Text>
                          </View>
                          {active && (
                            <AppIcon name="checkCircle" size={18} color={theme.pine} weight="fill" />
                          )}
                        </Pressable>
                      );
                    })}
                  </View>
                </View>
              )}

              {prepTips.length > 0 && (
                <View style={s.section}>
                  <Pressable
                    onPress={() => setShowPrepTips(v => !v)}
                    accessibilityRole="button"
                    style={[s.rowBetween, { paddingVertical: 6 }]}
                  >
                    <Text style={s.sectionLabel}>
                      LƯU Ý AN TOÀN XE MÁY ({prepTips.length} mục)
                    </Text>
                    <Text style={[s.rowMeta, { color: theme.pine }]}>
                      {showPrepTips ? 'Thu gọn' : 'Xem nhanh'}
                    </Text>
                  </Pressable>
                  {showPrepTips &&
                    prepTips.map((tip, idx) => (
                      <View key={idx} style={{ gap: 2, paddingLeft: 4 }}>
                        <Text style={s.rowTitle}>{tip.title}</Text>
                        <Text style={s.mutedText}>{tip.detail}</Text>
                      </View>
                    ))}
                </View>
              )}
            </ScrollView>
            <ActionButton
              label="Áp dụng"
              variant="primary"
              onPress={() => setAdvancedSheetOpen(false)}
            />
          </View>
        </View>
      </Modal>

      {/* ==================== DRAWER 4: STAY QUICK PREVIEW ==================== */}
      <Modal
        visible={!!stayPreview}
        animationType="slide"
        transparent
        onRequestClose={() => setStayPreview(null)}
      >
        <View style={s.subBackdrop}>
          {stayPreview && (
            <View style={s.subSheet}>
              <View style={s.rowBetween}>
                <Text style={s.subSheetTitle} numberOfLines={1}>
                  {stayPreview.name}
                </Text>
                <Pressable onPress={() => setStayPreview(null)} style={s.iconBtn}>
                  <AppIcon name="close" size={17} color={theme.ink} weight="bold" />
                </Pressable>
              </View>
              <Text style={s.mutedText}>{stayPreview.address}</Text>
              <Text style={s.monoSmall}>
                {formatPriceRange(stayPreview.price_min_vnd, stayPreview.price_max_vnd)}/đêm · ★{' '}
                {stayPreview.rating.toFixed(1)}
              </Text>
              {!!stayPreview.solo_tips && <Text style={s.mutedText}>{stayPreview.solo_tips}</Text>}
              <View style={s.chipRow}>
                {!!stayPreview.google_maps_url && (
                  <Pressable
                    onPress={() => void Linking.openURL(stayPreview.google_maps_url!)}
                    style={s.ghostChip}
                  >
                    <AppIcon name="map" size={14} color={theme.pine} weight="duotone" />
                    <Text style={s.ghostChipText}>Google Maps</Text>
                  </Pressable>
                )}
                {!!stayPreview.website_url && (
                  <Pressable
                    onPress={() => void Linking.openURL(stayPreview.website_url!)}
                    style={s.ghostChip}
                  >
                    <AppIcon name="globe" size={14} color={theme.pine} weight="duotone" />
                    <Text style={s.ghostChipText}>Website</Text>
                  </Pressable>
                )}
                {!!stayPreview.fanpage_url && (
                  <Pressable
                    onPress={() => void Linking.openURL(stayPreview.fanpage_url!)}
                    style={s.ghostChip}
                  >
                    <AppIcon name="facebook" size={14} color={theme.pine} weight="duotone" />
                    <Text style={s.ghostChipText}>Fanpage</Text>
                  </Pressable>
                )}
              </View>
              <ActionButton
                label={chosenStayId === stayPreview.place_id ? 'Bỏ chọn nơi này' : 'Chọn nơi lưu trú này'}
                variant="primary"
                onPress={() => {
                  handleToggleCatalogStay(stayPreview);
                  setStayPreview(null);
                }}
              />
            </View>
          )}
        </View>
      </Modal>

      {/* ==================== DRAWER 5: ACTIVITY ⋯ ACTION MENU ==================== */}
      <Modal
        visible={!!actionMenuAct}
        animationType="fade"
        transparent
        onRequestClose={() => setActionMenuAct(null)}
      >
        <View style={s.subBackdrop}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => setActionMenuAct(null)}
            accessibilityLabel="Đóng menu thao tác"
          />
          {actionMenuAct && (
            <View style={s.subSheet}>
              <Text style={s.subSheetTitle} numberOfLines={2}>
                {actionMenuAct.name}
              </Text>
              <View style={s.flatList}>
                {!!actionMenuAct.mapsUrl && (
                  <Pressable
                    onPress={() => {
                      const url = actionMenuAct.mapsUrl!;
                      setActionMenuAct(null);
                      void Linking.openURL(url);
                    }}
                    style={s.actionSheetRow}
                  >
                    <AppIcon name="map" size={18} color={theme.pine} weight="duotone" />
                    <Text style={s.actionSheetText}>Mở trên Google Maps</Text>
                  </Pressable>
                )}
                <Pressable
                  onPress={() =>
                    void handleOpenSwap(
                      actionMenuAct.dayNumber,
                      actionMenuAct.activityId,
                      actionMenuAct.name
                    )
                  }
                  style={[s.actionSheetRow, s.flatRowBorder]}
                >
                  <AppIcon name="swap" size={18} color={theme.pine} weight="duotone" />
                  <Text style={s.actionSheetText}>Đổi sang điểm khác</Text>
                </Pressable>
                <Pressable
                  onPress={() =>
                    void handleEditMutation({
                      action: 'REMOVE',
                      day_number: actionMenuAct.dayNumber,
                      activity_id: actionMenuAct.activityId,
                    })
                  }
                  style={[s.actionSheetRow, s.flatRowBorder]}
                >
                  <AppIcon name="trash" size={18} color={theme.danger} weight="duotone" />
                  <Text style={[s.actionSheetText, { color: theme.danger }]}>
                    Bỏ khỏi Ngày {actionMenuAct.dayNumber}
                  </Text>
                </Pressable>
              </View>
            </View>
          )}
        </View>
      </Modal>

      {/* ==================== DRAWER 6: SWAP ALTERNATIVES ==================== */}
      <Modal
        visible={!!swapTarget}
        animationType="slide"
        transparent
        onRequestClose={() => setSwapTarget(null)}
      >
        <View style={s.subBackdrop}>
          {swapTarget && (
            <View style={[s.subSheet, { maxHeight: '78%' }]}>
              <View style={s.rowBetween}>
                <Text style={s.subSheetTitle} numberOfLines={1}>
                  Đổi: {swapTarget.activityName}
                </Text>
                <View style={s.inlineActions}>
                  {swapAlts.length > 1 && (
                    <RefreshPillButton
                      compact
                      label="Đổi gợi ý"
                      onPress={() => setSwapPage(v => v + 1)}
                    />
                  )}
                  <Pressable onPress={() => setSwapTarget(null)} style={s.iconBtn}>
                    <AppIcon name="close" size={17} color={theme.ink} weight="bold" />
                  </Pressable>
                </View>
              </View>
              {swapLoading ? (
                <ActivityIndicator color={theme.pine} style={{ marginVertical: 24 }} />
              ) : visibleSwapAlts.length === 0 ? (
                <Text style={s.mutedText}>Không còn điểm thay thế gần khu vực này.</Text>
              ) : (
                <ScrollView showsVerticalScrollIndicator={false}>
                  <View style={s.flatList}>
                    {visibleSwapAlts.map((alt, idx) => (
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
                        style={[s.flatRow, idx > 0 && s.flatRowBorder]}
                      >
                        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                          <Text style={s.rowTitle} numberOfLines={1}>
                            {alt.name}
                          </Text>
                          <Text style={s.rowMeta} numberOfLines={1}>
                            {alt.distance_km ?? '?'}km (~{alt.eta_minutes ?? '?'}p) ·{' '}
                            {avgPlacePrice(alt) > 0 ? `~${formatVnd(avgPlacePrice(alt))}` : 'Miễn phí'}
                          </Text>
                        </View>
                        <Text style={s.inlineLink}>Chọn đổi</Text>
                      </Pressable>
                    ))}
                  </View>
                </ScrollView>
              )}
            </View>
          )}
        </View>
      </Modal>

      {/* ==================== DRAWER 7: ADD PLACE TO DAY ==================== */}
      <Modal
        visible={addDayNumber !== null}
        animationType="slide"
        transparent
        onRequestClose={() => setAddDayNumber(null)}
      >
        <View style={s.subBackdrop}>
          {addDayNumber !== null && (
            <View style={[s.subSheet, { maxHeight: '82%' }]}>
              <View style={s.rowBetween}>
                <Text style={s.subSheetTitle}>Thêm vào Ngày {addDayNumber}</Text>
                <Pressable onPress={() => setAddDayNumber(null)} style={s.iconBtn}>
                  <AppIcon name="close" size={17} color={theme.ink} weight="bold" />
                </Pressable>
              </View>

              <View style={s.rowBetween}>
                <View style={s.chipRow}>
                  <Pressable
                    onPress={() => setAddTab('CATALOG')}
                    style={[s.pill, addTab === 'CATALOG' && s.pillActive]}
                  >
                    <Text style={[s.pillText, addTab === 'CATALOG' && s.pillTextActive]}>
                      Danh mục
                    </Text>
                  </Pressable>
                  <Pressable
                    onPress={() => setAddTab('SEARCH_REAL')}
                    style={[s.pill, addTab === 'SEARCH_REAL' && s.pillActive]}
                  >
                    <Text style={[s.pillText, addTab === 'SEARCH_REAL' && s.pillTextActive]}>
                      Tìm OSM
                    </Text>
                  </Pressable>
                </View>
                {addTab === 'CATALOG' && addableCatalogPool.length > 1 && (
                  <RefreshPillButton
                    compact
                    label="Đổi gợi ý"
                    onPress={() => setAddShuffleSeed(v => v + 1)}
                  />
                )}
              </View>

              <View style={s.searchRow}>
                <TextInput
                  value={addSearch}
                  onChangeText={setAddSearch}
                  placeholder={
                    addTab === 'CATALOG'
                      ? 'Tìm quán cafe, quán ăn…'
                      : 'Nhập địa điểm thật ở Đà Lạt…'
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
                    style={s.inlineActionBtn}
                  >
                    <Text style={s.inlineActionBtnText}>{addGeoBusy ? '…' : 'Tìm'}</Text>
                  </Pressable>
                )}
              </View>

              <ScrollView showsVerticalScrollIndicator={false}>
                {addTab === 'CATALOG' ? (
                  <View style={s.flatList}>
                    {addableCatalogSpots.map((sp, idx) => (
                      <Pressable
                        key={sp.place_id}
                        disabled={editBusy}
                        onPress={() =>
                          void handleEditMutation({
                            action: 'ADD',
                            day_number: addDayNumber,
                            new_place_id: sp.place_id,
                          })
                        }
                        style={[s.flatRow, idx > 0 && s.flatRowBorder]}
                      >
                        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                          <Text style={s.rowTitle} numberOfLines={1}>
                            {sp.name}
                          </Text>
                          <Text style={s.rowMeta} numberOfLines={1}>
                            {avgPlacePrice(sp) > 0 ? `~${formatVnd(avgPlacePrice(sp))}` : 'Miễn phí'} ·{' '}
                            {sp.address}
                          </Text>
                        </View>
                        <Text style={s.inlineLink}>+ Thêm</Text>
                      </Pressable>
                    ))}
                  </View>
                ) : (
                  <View style={{ gap: 10 }}>
                    <View style={s.chipRow}>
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
                          style={[s.pill, addCustomCat === c.id && s.pillActive]}
                        >
                          <Text style={[s.pillText, addCustomCat === c.id && s.pillTextActive]}>
                            {c.label}
                          </Text>
                        </Pressable>
                      ))}
                    </View>
                    <TextInput
                      value={addCustomPrice}
                      onChangeText={v => setAddCustomPrice(v.replace(/[^0-9]/g, ''))}
                      keyboardType="numeric"
                      placeholder="Chi phí dự kiến (VNĐ)"
                      placeholderTextColor={theme.muted}
                      style={s.input}
                    />
                    <View style={s.flatList}>
                      {addGeoResults.map((r, i) => (
                        <Pressable
                          key={i}
                          disabled={editBusy}
                          onPress={() =>
                            void handleEditMutation({
                              action: 'ADD',
                              day_number: addDayNumber,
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
                          style={[s.flatRow, i > 0 && s.flatRowBorder]}
                        >
                          <View style={{ flex: 1, minWidth: 0 }}>
                            <Text style={s.rowTitle} numberOfLines={1}>
                              {r.name}
                            </Text>
                            <Text style={s.rowMeta} numberOfLines={1}>
                              {r.address}
                            </Text>
                          </View>
                          <Text style={s.inlineLink}>+ Thêm</Text>
                        </Pressable>
                      ))}
                    </View>
                  </View>
                )}
              </ScrollView>
            </View>
          )}
        </View>
      </Modal>
    </Modal>
  );
}

const createStyles = (t: AppPalette) => {
  const hairline = t.isDark ? 'rgba(182, 224, 216, 0.12)' : 'rgba(10, 77, 70, 0.10)';
  const surfaceBg = t.isDark ? '#0F2120' : '#FFFFFF';
  const canvasBg = t.isDark ? '#071313' : '#F4FAF8';

  return StyleSheet.create({
    backdrop: { flex: 1, backgroundColor: t.scrim, justifyContent: 'flex-end' },
    sheet: {
      backgroundColor: canvasBg,
      borderTopLeftRadius: radius.xxl,
      borderTopRightRadius: radius.xxl,
      borderTopWidth: 1,
      borderColor: hairline,
      height: '92%',
      maxHeight: '94%',
      width: '100%',
      maxWidth: 680,
      alignSelf: 'center',
      overflow: 'hidden',
    },
    handle: {
      width: 40,
      height: 4,
      borderRadius: 2,
      backgroundColor: t.borderStrong,
      alignSelf: 'center',
      marginTop: 10,
      marginBottom: 4,
    },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: 16,
      paddingVertical: 8,
      gap: 8,
    },
    title: {
      fontSize: 20,
      fontFamily: fonts.serifBold,
      color: t.ink,
      letterSpacing: -0.3,
    },
    iconBtn: {
      width: 40,
      height: 40,
      borderRadius: radius.pill,
      backgroundColor: surfaceBg,
      borderWidth: 1,
      borderColor: hairline,
      alignItems: 'center',
      justifyContent: 'center',
    },
    iconBtnSpacer: { width: 40, height: 40 },
    progressRow: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: 16,
      paddingBottom: 12,
      gap: 6,
    },
    progressBarSeg: {
      flex: 1,
      height: 3.5,
      borderRadius: 2,
      backgroundColor: hairline,
    },
    stepCounter: {
      fontSize: 11,
      fontFamily: fonts.monoBold,
      color: t.muted,
      marginLeft: 6,
      fontVariant: ['tabular-nums'],
    },
    body: {
      paddingHorizontal: 16,
      paddingTop: 8,
      paddingBottom: 24,
      gap: 20,
    },
    section: { gap: 12 },
    sectionLabel: {
      fontSize: 11,
      fontFamily: fonts.sansBold,
      color: t.muted,
      letterSpacing: 0.8,
    },
    divider: {
      height: 1,
      backgroundColor: hairline,
    },
    rowBetween: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 10,
    },
    inlineRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      flexShrink: 1,
    },
    inlineActions: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      flexShrink: 0,
    },
    originSummaryPress: {
      flex: 1,
      minWidth: 0,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingVertical: 4,
    },
    valueText: {
      fontSize: 15,
      fontFamily: fonts.sansSemiBold,
      color: t.ink,
      flexShrink: 1,
    },
    mutedText: {
      fontSize: 12.5,
      fontFamily: fonts.sans,
      color: t.muted,
      lineHeight: 18,
    },
    metricAccent: {
      fontSize: 16,
      fontFamily: fonts.monoBold,
      color: t.pine,
      fontVariant: ['tabular-nums'],
    },
    monoMetric: {
      fontSize: 13.5,
      fontFamily: fonts.monoBold,
      fontVariant: ['tabular-nums'],
    },
    monoSmall: {
      fontSize: 12,
      fontFamily: fonts.mono,
      color: t.muted,
      fontVariant: ['tabular-nums'],
    },
    monoRating: {
      fontSize: 11.5,
      fontFamily: fonts.monoBold,
      color: t.accentDark,
      fontVariant: ['tabular-nums'],
    },
    chipRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 8,
    },
    pill: {
      minHeight: 38,
      paddingHorizontal: 13,
      paddingVertical: 8,
      borderRadius: radius.pill,
      backgroundColor: surfaceBg,
      borderWidth: 1,
      borderColor: hairline,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
    },
    pillActive: {
      backgroundColor: t.pine,
      borderColor: t.pine,
    },
    pillText: {
      fontSize: 13,
      fontFamily: fonts.sansSemiBold,
      color: t.ink,
    },
    pillTextActive: {
      color: t.onPine,
      fontFamily: fonts.sansBold,
    },
    ghostChip: {
      minHeight: 34,
      paddingHorizontal: 10,
      borderRadius: radius.pill,
      backgroundColor: surfaceBg,
      borderWidth: 1,
      borderColor: hairline,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
    },
    ghostChipText: {
      fontSize: 12,
      fontFamily: fonts.sansSemiBold,
      color: t.ink,
    },
    metaTriggerRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    metaSelectBtn: {
      flex: 1,
      minHeight: 44,
      paddingHorizontal: 12,
      borderRadius: radius.md,
      backgroundColor: surfaceBg,
      borderWidth: 1,
      borderColor: hairline,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
    },
    metaSelectLabel: {
      fontSize: 12,
      fontFamily: fonts.sans,
      color: t.muted,
    },
    metaSelectVal: {
      fontSize: 13,
      fontFamily: fonts.monoBold,
      color: t.ink,
      marginLeft: 'auto',
      fontVariant: ['tabular-nums'],
    },
    infoIconBtn: {
      width: 44,
      height: 44,
      borderRadius: radius.md,
      backgroundColor: surfaceBg,
      borderWidth: 1,
      borderColor: hairline,
      alignItems: 'center',
      justifyContent: 'center',
    },
    tooltipText: {
      fontSize: 12,
      fontFamily: fonts.sans,
      color: t.info,
      backgroundColor: t.infoSoft,
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderRadius: radius.sm,
      lineHeight: 17,
    },
    drawerTriggerRow: {
      minHeight: 52,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      paddingVertical: 4,
    },
    drawerTriggerTitle: {
      fontSize: 14,
      fontFamily: fonts.sansSemiBold,
      color: t.ink,
    },
    drawerTriggerSub: {
      fontSize: 12,
      fontFamily: fonts.sans,
      color: t.muted,
      marginTop: 1,
    },
    segmentedBar: {
      flexDirection: 'row',
      backgroundColor: surfaceBg,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: hairline,
      padding: 4,
      gap: 4,
    },
    segTab: {
      flex: 1,
      minHeight: 40,
      borderRadius: radius.sm,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      paddingHorizontal: 8,
    },
    segTabActive: {
      backgroundColor: t.pineSoft,
    },
    segTabText: {
      fontSize: 13,
      fontFamily: fonts.sansSemiBold,
      color: t.muted,
    },
    segTabTextActive: {
      color: t.pine,
      fontFamily: fonts.sansBold,
    },
    summarySurface: {
      backgroundColor: surfaceBg,
      borderRadius: radius.lg,
      padding: 16,
      borderWidth: 1,
      borderColor: hairline,
      gap: 10,
    },
    summaryTitle: {
      fontSize: 17,
      fontFamily: fonts.serifBold,
      color: t.ink,
    },
    weatherPill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      paddingHorizontal: 9,
      paddingVertical: 5,
      borderRadius: radius.pill,
      backgroundColor: t.infoSoft,
    },
    weatherPillText: {
      fontSize: 11.5,
      fontFamily: fonts.monoBold,
      color: t.info,
      fontVariant: ['tabular-nums'],
    },
    meterTrack: {
      height: 6,
      borderRadius: 4,
      backgroundColor: hairline,
      overflow: 'hidden',
    },
    meterFill: {
      height: '100%',
      borderRadius: 4,
    },
    budgetBreakdownRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 10,
      paddingTop: 2,
    },
    breakdownItem: {
      fontSize: 11.5,
      fontFamily: fonts.mono,
      color: t.muted,
      fontVariant: ['tabular-nums'],
    },
    warningStrip: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 8,
      paddingTop: 8,
      borderTopWidth: 1,
      borderTopColor: hairline,
    },
    warningStripText: {
      flex: 1,
      fontSize: 12.5,
      fontFamily: fonts.sansSemiBold,
      color: t.warning,
    },
    optimizeInlineBtn: {
      paddingVertical: 4,
      paddingHorizontal: 8,
    },
    optimizeInlineText: {
      fontSize: 12.5,
      fontFamily: fonts.sansBold,
      color: t.pine,
    },
    dayTabsRow: {
      flexDirection: 'row',
      gap: 8,
    },
    dayTab: {
      flex: 1,
      minHeight: 46,
      borderRadius: radius.md,
      backgroundColor: surfaceBg,
      borderWidth: 1,
      borderColor: hairline,
      alignItems: 'center',
      justifyContent: 'center',
      paddingVertical: 6,
    },
    dayTabActive: {
      borderColor: t.pine,
      backgroundColor: t.pineSoft,
    },
    dayTabText: {
      fontSize: 13,
      fontFamily: fonts.sansBold,
      color: t.muted,
    },
    dayTabTextActive: {
      color: t.pine,
    },
    dayTabDate: {
      fontSize: 11,
      fontFamily: fonts.mono,
      color: t.muted,
      fontVariant: ['tabular-nums'],
    },
    timelineList: {
      paddingTop: 4,
    },
    tlRow: {
      flexDirection: 'row',
      alignItems: 'stretch',
      gap: 10,
    },
    tlTime: {
      width: 44,
      paddingTop: 12,
      fontSize: 12,
      fontFamily: fonts.monoBold,
      color: t.muted,
      fontVariant: ['tabular-nums'],
    },
    tlRailCol: {
      width: 14,
      alignItems: 'center',
    },
    tlDot: {
      width: 9,
      height: 9,
      borderRadius: 5,
      marginTop: 16,
    },
    tlLine: {
      width: 1.5,
      flex: 1,
      backgroundColor: hairline,
      marginTop: 4,
    },
    tlContent: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingVertical: 11,
      minHeight: 54,
    },
    tlContentDivider: {
      borderBottomWidth: 1,
      borderBottomColor: hairline,
    },
    flatList: {
      gap: 0,
    },
    flatRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      paddingVertical: 12,
      paddingHorizontal: 4,
      minHeight: 56,
    },
    flatRowBorder: {
      borderTopWidth: 1,
      borderTopColor: hairline,
    },
    flatRowSelected: {
      backgroundColor: t.pineSoft,
      borderRadius: radius.md,
      paddingHorizontal: 10,
    },
    rowTitle: {
      fontSize: 14.5,
      fontFamily: fonts.sansSemiBold,
      color: t.ink,
      flexShrink: 1,
    },
    rowMeta: {
      fontSize: 12,
      fontFamily: fonts.sans,
      color: t.muted,
      flexShrink: 1,
    },
    statusDot: {
      width: 7,
      height: 7,
      borderRadius: 4,
    },
    moreBtn: {
      width: 34,
      height: 34,
      borderRadius: radius.pill,
      alignItems: 'center',
      justifyContent: 'center',
    },
    moreDots: {
      fontSize: 18,
      color: t.muted,
      fontWeight: '700',
    },
    selectPill: {
      minHeight: 34,
      paddingHorizontal: 12,
      borderRadius: radius.pill,
      borderWidth: 1,
      borderColor: t.pine,
      justifyContent: 'center',
    },
    selectPillActive: {
      backgroundColor: t.pine,
    },
    selectPillText: {
      fontSize: 12,
      fontFamily: fonts.sansBold,
      color: t.pine,
    },
    selectedTag: {
      backgroundColor: t.pine,
      paddingHorizontal: 10,
      paddingVertical: 6,
      borderRadius: radius.pill,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
    },
    selectedTagText: {
      color: t.onPine,
      fontSize: 12,
      fontFamily: fonts.sansBold,
    },
    clearTagBtn: {
      justifyContent: 'center',
      paddingHorizontal: 6,
    },
    inlineLink: {
      fontSize: 12.5,
      fontFamily: fonts.sansBold,
      color: t.pine,
    },
    searchRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    searchInputWrap: {
      minHeight: 42,
      paddingHorizontal: 12,
      borderRadius: radius.md,
      backgroundColor: surfaceBg,
      borderWidth: 1,
      borderColor: hairline,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    searchBareInput: {
      flex: 1,
      fontSize: 13.5,
      fontFamily: fonts.sans,
      color: t.ink,
      paddingVertical: 8,
    },
    input: {
      minHeight: 44,
      paddingHorizontal: 12,
      paddingVertical: 10,
      borderRadius: radius.md,
      backgroundColor: surfaceBg,
      borderWidth: 1,
      borderColor: hairline,
      fontSize: 13.5,
      fontFamily: fonts.sans,
      color: t.ink,
    },
    inlineActionBtn: {
      minHeight: 44,
      paddingHorizontal: 14,
      borderRadius: radius.md,
      backgroundColor: t.pine,
      justifyContent: 'center',
    },
    inlineActionBtnText: {
      fontSize: 13,
      fontFamily: fonts.sansBold,
      color: t.onPine,
    },
    geoRow: {
      paddingVertical: 10,
      borderBottomWidth: 1,
      borderBottomColor: hairline,
      gap: 2,
    },
    inlineNoticeRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingVertical: 4,
    },
    inlineNoticeText: {
      flex: 1,
      fontSize: 12.5,
      fontFamily: fonts.sansSemiBold,
      color: t.pine,
    },
    errorRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingVertical: 8,
    },
    errorText: {
      flex: 1,
      fontSize: 13,
      fontFamily: fonts.sansSemiBold,
      color: t.danger,
    },
    footer: {
      paddingHorizontal: 16,
      paddingTop: 10,
      paddingBottom: 18,
      borderTopWidth: 1,
      borderTopColor: hairline,
      backgroundColor: canvasBg,
    },
    subBackdrop: {
      flex: 1,
      backgroundColor: t.scrim,
      justifyContent: 'flex-end',
    },
    subSheet: {
      backgroundColor: surfaceBg,
      borderTopLeftRadius: radius.xxl,
      borderTopRightRadius: radius.xxl,
      borderTopWidth: 1,
      borderColor: hairline,
      paddingHorizontal: 18,
      paddingTop: 16,
      paddingBottom: 24,
      gap: 14,
      width: '100%',
      maxWidth: 680,
      alignSelf: 'center',
    },
    subSheetTitle: {
      flex: 1,
      fontSize: 17,
      fontFamily: fonts.serifBold,
      color: t.ink,
    },
    actionSheetRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      paddingVertical: 14,
    },
    actionSheetText: {
      fontSize: 15,
      fontFamily: fonts.sansSemiBold,
      color: t.ink,
    },
  });
};
