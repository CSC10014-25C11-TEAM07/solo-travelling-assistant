import * as Location from 'expo-location';
import { useEffect, useState } from 'react';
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

import { DestinationPickerModal } from './DestinationPickerModal';
import {
  PreferredLocationPickerModal,
  type PreferredStaySelection,
} from './PreferredLocationPickerModal';
import {
  TravelDateRangeModal,
  addDaysIso,
  diffDaysIso,
  formatDurationLabel,
  formatViFullDate,
  toIsoDate,
} from './TravelDateRangeModal';
import { LiveJourneyMap } from '@/components/map/LiveJourneyMap';
import { AppIcon } from '@/components/ui/AppIcon';
import { ActionButton } from '@/components/ui/travel-primitives';
import { useTravel } from '@/features/travel/context';
import {
  createManualTripV3,
  estimateTripBudgetV3,
  formatCompactVnd,
  formatCurrencyVnd,
  generateTripV3,
  geocodeV3,
  reverseGeocodeV3,
  GROUP_LABELS,
  INTEREST_OPTIONS,
  PACE_LABELS,
  TRANSPORT_LABELS,
  type Destination,
  type PlaceV3,
  type TransportMode,
  type TravelGroup,
  type TripBudgetEstimateV3,
  type TripDetailV3,
  type TripOrigin,
  type TripPace,
  type TripWizardPrefillV3,
} from '@/services/travel-api';
import { useAppTheme } from '@/theme/ThemeProvider';
import { fonts, spacing, surfaceMetrics, type AppIconName } from '@/theme/highland';
import { analyzePinBalance, mergePinWarnings } from '@/utils/pin-balance';
import {
  computeEstimatedTripSchedule,
  getDefaultDepartureInputs,
  isValidClockTime,
} from '@/utils/trip-schedule-calc';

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
const MIN_BUDGET_VND = 200_000;
const TIME_RE = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;

type OriginPreset = { id: string; name: string; short: string; lat: number; lng: number };

const ORIGIN_CITY_PRESETS: OriginPreset[] = [
  { id: 'hcmc', name: 'TP. Hồ Chí Minh', short: 'TP.HCM', lat: 10.7769, lng: 106.7009 },
  { id: 'bienhoa', name: 'Biên Hòa · Đồng Nai', short: 'Biên Hòa', lat: 10.9574, lng: 106.8427 },
  { id: 'vungtau', name: 'Vũng Tàu', short: 'Vũng Tàu', lat: 10.346, lng: 107.0843 },
  { id: 'nhatrang', name: 'Nha Trang', short: 'Nha Trang', lat: 12.2388, lng: 109.1967 },
  { id: 'phanthiet', name: 'Phan Thiết', short: 'Phan Thiết', lat: 10.9289, lng: 108.1021 },
  { id: 'cantho', name: 'Cần Thơ', short: 'Cần Thơ', lat: 10.0452, lng: 105.7469 },
  { id: 'danang', name: 'Đà Nẵng', short: 'Đà Nẵng', lat: 16.0544, lng: 108.2022 },
  { id: 'hanoi', name: 'Hà Nội', short: 'Hà Nội', lat: 21.0285, lng: 105.8542 },
];

function approxRoadKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  const straightKm = 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(straightKm * 1.3);
}

function defaultOriginForProfile(homeCity?: string | null): OriginPreset {
  const low = (homeCity || '').toLowerCase();
  const matched = ORIGIN_CITY_PRESETS.find(
    o => low.includes(o.short.toLowerCase()) || low.includes(o.name.toLowerCase())
  );
  return matched || ORIGIN_CITY_PRESETS[0];
}

function parseDigits(raw: string): number {
  const digits = raw.replace(/[^\d]/g, '');
  return digits ? Number(digits) : 0;
}

function formatDigitsInput(raw: string): string {
  const digits = raw.replace(/[^\d]/g, '');
  if (!digits) return '';
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

const BUDGET_TIER_SHORT: Record<string, string> = {
  BUDGET: 'Tiết kiệm',
  MODERATE: 'Cân bằng',
  COMFORT: 'Thoải mái',
  LUXURY: 'Cao cấp',
};

const STAY_STYLE_SHORT: Record<string, string> = {
  HOTEL: 'Khách sạn',
  HOMESTAY: 'Homestay',
  RESORT: 'Resort',
  HOSTEL: 'Hostel',
};

function normalizeProfileInterests(raw?: string[]): string[] {
  const valid = new Set(INTEREST_OPTIONS.map(o => o.id));
  const out = (raw || [])
    .map(s => (s === 'coffee' ? 'cafe' : s))
    .filter(s => valid.has(s));
  return out.length > 0 ? Array.from(new Set(out)).slice(0, 6) : ['nature', 'food', 'cafe'];
}

export function TripWizardModal({
  visible,
  initialDestination,
  initialPrefill,
  onClose,
  onCreated,
}: {
  visible: boolean;
  initialDestination?: Destination;
  initialPrefill?: TripWizardPrefillV3 | null;
  onClose: () => void;
  onCreated: (trip: TripDetailV3) => void;
}) {
  const { theme } = useAppTheme();
  const { activeDestination, destinations, profile, setActiveTrip, refreshTrips } = useTravel();

  const [step, setStep] = useState<1 | 2>(1);
  const [destPickerOpen, setDestPickerOpen] = useState(false);
  const [dateModalOpen, setDateModalOpen] = useState(false);
  const [locationPickerTab, setLocationPickerTab] = useState<'STAY' | 'PLACES' | null>(null);

  const [destination, setDestination] = useState<Destination>(initialDestination || activeDestination);

  // Traveloka-style date range state (pure initializer for React Compiler)
  const [defaultStartDate] = useState(() => toIsoDate(new Date(Date.now() + 86_400_000)));
  const [startDate, setStartDate] = useState(defaultStartDate);
  const [endDate, setEndDate] = useState(() => addDaysIso(defaultStartDate, 2));

  const [transport, setTransport] = useState<TransportMode>(profile?.default_transport || 'FLIGHT');
  const [group, setGroup] = useState<TravelGroup>(profile?.default_group || 'SOLO');
  const [pace, setPace] = useState<TripPace>(profile?.preferred_pace || 'BALANCED');
  const [interests, setInterests] = useState<string[]>(['nature', 'food', 'cafe']);

  // Budget state: defaults automatically to dynamic AI Cost Preview; manual entry required only when overriding
  const [budgetMode, setBudgetMode] = useState<'AI' | 'MANUAL'>('AI');
  const [customBudgetText, setCustomBudgetText] = useState('');
  const [budgetError, setBudgetError] = useState('');
  const [aiEstimate, setAiEstimate] = useState<TripBudgetEstimateV3 | null>(null);
  const [loadedEstimateKey, setLoadedEstimateKey] = useState('');
  const [aiEstimateErr, setAiEstimateErr] = useState('');

  // Upgraded Preferred Location Selector (Stay + Must-Visit Places) — strictly preserved, never overwritten by AI
  const [staySelection, setStaySelection] = useState<PreferredStaySelection>({ mode: 'AI' });
  const [mustVisitPlaces, setMustVisitPlaces] = useState<PlaceV3[]>([]);
  const [visitDays, setVisitDays] = useState<Record<string, number>>({});
  const [checkIn, setCheckIn] = useState('14:00');
  const [checkOut, setCheckOut] = useState('12:00');
  const [adultsText, setAdultsText] = useState('2');
  const [childrenText, setChildrenText] = useState('1');
  const [customOrigin, setCustomOrigin] = useState<TripOrigin | null>(null);
  const [originQuery, setOriginQuery] = useState('');
  const [originResults, setOriginResults] = useState<TripOrigin[]>([]);
  const [originError, setOriginError] = useState('');
  const [originBusy, setOriginBusy] = useState(false);
  const [pickOriginOnMap, setPickOriginOnMap] = useState(false);

  // Schedule Input -> Output state (real user departure inputs; estimated arrival/return computed dynamically)
  const initialScheduleDefaults = getDefaultDepartureInputs(
    profile?.default_transport || 'FLIGHT',
    profile?.daily_rhythm
  );
  const [includeRoadLeg, setIncludeRoadLeg] = useState(
    () =>
      (initialDestination || activeDestination).destination_id === 'dalat' &&
      (profile?.default_transport === 'CAR' || profile?.default_transport === 'MOTORBIKE')
  );
  const [selectedOrigin, setSelectedOrigin] = useState<OriginPreset>(() =>
    defaultOriginForProfile(profile?.home_city)
  );
  const [originDepartureTime, setOriginDepartureTime] = useState(initialScheduleDefaults.originDepartureTime);
  const [returnDepartureTime, setReturnDepartureTime] = useState(initialScheduleDefaults.returnDepartureTime);
  const [hasEditedScheduleInputs, setHasEditedScheduleInputs] = useState(false);
  const [manualScheduleOverride, setManualScheduleOverride] = useState(false);
  const [manualArrivalTime, setManualArrivalTime] = useState('');
  const [manualDepartureTime, setManualDepartureTime] = useState('');
  const [preferEvCharging, setPreferEvCharging] = useState(false);

  const [busyMode, setBusyMode] = useState<'AI' | 'MANUAL' | null>(null);
  const [error, setError] = useState('');

  const [prevVisible, setPrevVisible] = useState(false);
  if (visible !== prevVisible) {
    setPrevVisible(visible);
    if (visible) {
      const prefillDest = initialPrefill?.destination_id
        ? destinations.find(d => d.destination_id === initialPrefill.destination_id)
        : undefined;
      const nextDest = prefillDest || initialDestination || activeDestination;
      const nextTransport = initialPrefill?.transport_mode || profile?.default_transport || transport;
      const nextGroup = initialPrefill?.travel_group || profile?.default_group || group;
      const nextPace = initialPrefill?.pace || profile?.preferred_pace || pace;
      const nextInterests = initialPrefill?.interests?.length
        ? normalizeProfileInterests(initialPrefill.interests)
        : normalizeProfileInterests(profile?.travel_styles);
      const nextStart = initialPrefill?.start_date || defaultStartDate;
      const prefillSpan = initialPrefill?.days_count
        ? Math.max(1, Math.min(14, initialPrefill.days_count))
        : null;
      const nextEnd =
        initialPrefill?.end_date ||
        (prefillSpan ? addDaysIso(nextStart, prefillSpan - 1) : addDaysIso(nextStart, 2));
      const nextManualBudget =
        initialPrefill?.budget_vnd && initialPrefill.budget_vnd >= MIN_BUDGET_VND
          ? initialPrefill.budget_vnd
          : null;
      const homeCityStr = (profile?.home_city || '').trim();
      const matchedPreset = ORIGIN_CITY_PRESETS.find(
        o =>
          homeCityStr.toLowerCase().includes(o.short.toLowerCase()) ||
          homeCityStr.toLowerCase().includes(o.name.toLowerCase())
      );

      setStep(1);
      setError('');
      setBudgetError('');
      setAiEstimateErr('');
      setDestination(nextDest);
      setStartDate(nextStart);
      setEndDate(nextEnd);
      setBudgetMode(nextManualBudget ? 'MANUAL' : 'AI');
      setCustomBudgetText(nextManualBudget ? formatDigitsInput(String(nextManualBudget)) : '');
      setAiEstimate(null);
      setLoadedEstimateKey('');
      const nextScheduleDefaults = getDefaultDepartureInputs(nextTransport, profile?.daily_rhythm);
      setStaySelection({ mode: 'AI' });
      setMustVisitPlaces([]);
      setVisitDays({});
      setCheckIn('14:00');
      setCheckOut('12:00');
      setAdultsText(nextGroup === 'FRIENDS' ? '3' : '2');
      setChildrenText('1');
      setCustomOrigin(null);
      setOriginQuery(!matchedPreset && homeCityStr ? homeCityStr : '');
      setOriginResults([]);
      setOriginError('');
      setPickOriginOnMap(false);
      setSelectedOrigin(matchedPreset || defaultOriginForProfile(profile?.home_city));
      setOriginDepartureTime(nextScheduleDefaults.originDepartureTime);
      setReturnDepartureTime(nextScheduleDefaults.returnDepartureTime);
      setHasEditedScheduleInputs(false);
      setManualScheduleOverride(false);
      setManualArrivalTime('');
      setManualDepartureTime('');
      setPreferEvCharging(false);
      setIncludeRoadLeg(
        nextDest.destination_id === 'dalat' &&
          (nextTransport === 'CAR' || nextTransport === 'MOTORBIKE')
      );
      setTransport(nextTransport);
      setGroup(nextGroup);
      setPace(nextPace);
      setInterests(nextInterests);
    }
  }

  const numDays = Math.max(1, diffDaysIso(startDate, endDate) + 1);
  const isRoadTransport = transport === 'CAR' || transport === 'MOTORBIKE';
  const destLat = destination.center_lat || destination.lat;
  const destLng = destination.center_lng || destination.lng;
  const validOriginPresets = ORIGIN_CITY_PRESETS.filter(
    o => approxRoadKm(o.lat, o.lng, destLat, destLng) >= 25
  );
  const effectiveOrigin =
    validOriginPresets.find(o => o.id === selectedOrigin.id) ||
    validOriginPresets[0] ||
    ORIGIN_CITY_PRESETS[0];
  const selectedDeparture = customOrigin ?? effectiveOrigin;
  const activeOrigin = transport !== 'LOCAL_ONLY' ? selectedDeparture : customOrigin;
  const roadDistanceKm = selectedDeparture
    ? approxRoadKm(selectedDeparture.lat, selectedDeparture.lng, destLat, destLng)
    : 0;

  const parsedManualBudget = parseDigits(customBudgetText);
  const interestKey = interests.join(',');
  const mustIdsKey = mustVisitPlaces.map(p => p.place_id).join(',');
  const validVisitDays: Record<string, number> = Object.fromEntries(
    mustVisitPlaces
      .map(p => p.place_id)
      .filter(id => visitDays[id] >= 1 && visitDays[id] <= numDays)
      .map(id => [id, visitDays[id]])
  );
  const visitDaysKey = Object.entries(validVisitDays)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([id, d]) => `${id}:${d}`)
    .join(',');
  const instantPinWarnings = analyzePinBalance({
    places: mustVisitPlaces,
    numDays,
    visitDays: validVisitDays,
    interests,
  });
  const stayKey =
    staySelection.mode === 'AI'
      ? 'AI'
      : staySelection.mode === 'CATALOG'
        ? `CAT:${staySelection.place.place_id}`
        : `CUST:${staySelection.name}:${staySelection.price_per_night_vnd}`;
  const originKey = activeOrigin ? [activeOrigin.name, activeOrigin.lat, activeOrigin.lng].join(':') : 'NONE';

  const activeOriginName = activeOrigin?.name ?? '';
  const activeOriginLat = activeOrigin?.lat ?? null;
  const activeOriginLng = activeOrigin?.lng ?? null;
  const adults = group === 'SOLO' ? 1 : group === 'COUPLE' ? 2 : parseDigits(adultsText);
  const children = group === 'FAMILY' ? parseDigits(childrenText) : 0;
  const validParty = adults >= (group === 'FRIENDS' ? 2 : 1) && adults <= 30 && children <= 20;
  const stayHours =
    numDays > 1
      ? {
          check_in: checkIn.trim() || '14:00',
          check_out: checkOut.trim() || '12:00',
        }
      : undefined;

  const departureFieldMeta = getDefaultDepartureInputs(transport, profile?.daily_rhythm);
  const computedSchedule = computeEstimatedTripSchedule({
    destination: { name: destination.name, lat: destLat, lng: destLng },
    daysCount: numDays,
    transportMode: transport,
    origin:
      transport !== 'LOCAL_ONLY' && activeOriginName && activeOriginLat !== null && activeOriginLng !== null
        ? { name: activeOriginName, lat: activeOriginLat, lng: activeOriginLng }
        : null,
    originDepartureTime,
    returnDepartureTime,
    includeRoadTripLeg: isRoadTransport && includeRoadLeg,
    preferEvCharging,
    checkInTime: numDays > 1 ? checkIn : null,
    checkOutTime: numDays > 1 ? checkOut : null,
  });

  const effectiveArrivalTime =
    manualScheduleOverride && isValidClockTime(manualArrivalTime)
      ? manualArrivalTime.trim()
      : computedSchedule.estimated_arrival_time;
  const effectiveDepartureTime =
    manualScheduleOverride && isValidClockTime(manualDepartureTime)
      ? manualDepartureTime.trim()
      : computedSchedule.planner_departure_time;

  const estimateKey = `${destination.destination_id}|${startDate}|${endDate}|${transport}|${group}|${pace}|${interestKey}|${stayKey}|${mustIdsKey}|${visitDaysKey}|${originKey}|${adults}|${children}|${originDepartureTime}|${returnDepartureTime}|${includeRoadLeg ? 1 : 0}|${preferEvCharging ? 1 : 0}|${checkIn}|${checkOut}`;
  const aiEstimateLoading = visible && step === 2 && loadedEstimateKey !== estimateKey;
  const activePinWarnings = mergePinWarnings(
    instantPinWarnings,
    !aiEstimateLoading ? aiEstimate?.pin_warnings : undefined
  );

  // Always calculate live AI cost preview on Step 2 from ALL independent prior selections (debounced, without modifying them)
  useEffect(() => {
    if (!visible || step !== 2 || !validParty) return;
    let cancelled = false;
    const reqKey = estimateKey;

    const stayPlaceId = staySelection.mode === 'CATALOG' ? staySelection.place.place_id : null;
    const customStayPayload =
      staySelection.mode === 'CUSTOM'
        ? {
            name: staySelection.name,
            address: staySelection.address || destination.name,
            lat: staySelection.lat,
            lng: staySelection.lng,
            price_per_night_vnd: Number.isFinite(staySelection.price_per_night_vnd)
              ? Math.max(0, staySelection.price_per_night_vnd)
              : 650_000,
          }
        : null;

    const timer = setTimeout(() => {
      estimateTripBudgetV3({
        destination_id: destination.destination_id,
        destination_name: destination.name,
        destination_lat: destination.center_lat || destination.lat,
        destination_lng: destination.center_lng || destination.lng,
        start_date: startDate,
        end_date: endDate,
        transport_mode: transport,
        travel_group: group,
        party: { adults, children },
        pace,
        interests: interestKey ? interestKey.split(',') : ['nature', 'food', 'cafe'],
        stay_place_id: stayPlaceId,
        custom_stay: customStayPayload,
        must_include_place_ids: mustIdsKey ? mustIdsKey.split(',') : [],
        must_include_places: mustVisitPlaces,
        must_visit_days: visitDaysKey
          ? Object.fromEntries(
              visitDaysKey
                .split(',')
                .filter(Boolean)
                .map(entry => {
                  const sep = entry.lastIndexOf(':');
                  return [entry.slice(0, sep), Number(entry.slice(sep + 1))] as const;
                })
            )
          : {},
        origin:
          activeOriginName && activeOriginLat !== null && activeOriginLng !== null
            ? { name: activeOriginName, lat: activeOriginLat, lng: activeOriginLng }
            : null,
        origin_departure_time: isValidClockTime(originDepartureTime) ? originDepartureTime.trim() : undefined,
        return_departure_time: isValidClockTime(returnDepartureTime) ? returnDepartureTime.trim() : undefined,
        include_road_trip_leg: isRoadTransport && includeRoadLeg,
        prefer_ev_charging: preferEvCharging,
        stay_hours:
          numDays > 1 && isValidClockTime(checkIn) && isValidClockTime(checkOut)
            ? { check_in: checkIn.trim(), check_out: checkOut.trim() }
            : undefined,
      })
        .then(est => {
          if (cancelled) return;
          setAiEstimate(est);
          setAiEstimateErr('');
          setLoadedEstimateKey(reqKey);
        })
        .catch(e => {
          if (cancelled) return;
          setAiEstimate(null);
          setAiEstimateErr(
            e instanceof Error
              ? e.message
              : 'Chưa thể ước tính chi phí lúc này. Hệ thống sẽ tự tính khi bạn tạo chuyến đi.'
          );
          setLoadedEstimateKey(reqKey);
        });
    }, 220);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [
    visible,
    step,
    estimateKey,
    destination.destination_id,
    destination.name,
    destination.center_lat,
    destination.center_lng,
    destination.lat,
    destination.lng,
    startDate,
    endDate,
    transport,
    group,
    pace,
    interestKey,
    staySelection,
    mustIdsKey,
    visitDaysKey,
    mustVisitPlaces,
    activeOriginName,
    activeOriginLat,
    activeOriginLng,
    adults,
    children,
    validParty,
    originDepartureTime,
    returnDepartureTime,
    isRoadTransport,
    includeRoadLeg,
    preferEvCharging,
    numDays,
    checkIn,
    checkOut,
  ]);

  function handleSelectDestination(nextDest: Destination) {
    if (nextDest.destination_id !== destination.destination_id) {
      setStaySelection({ mode: 'AI' });
      setMustVisitPlaces([]);
    }
    setDestination(nextDest);
  }

  function toggleInterest(id: string) {
    setInterests(prev =>
      prev.includes(id) ? (prev.length > 1 ? prev.filter(x => x !== id) : prev) : [...prev, id]
    );
  }

  function handleBudgetTextChange(val: string) {
    setCustomBudgetText(formatDigitsInput(val));
    setBudgetError('');
    setError('');
    setBudgetMode('MANUAL');
  }

  function handleUseAiBudget() {
    // Strictly select AI budget estimate only — NEVER overwrite dates, accommodation, or locations.
    setBudgetError('');
    setError('');
    setBudgetMode('AI');
  }

  function handleOverrideBudget() {
    setBudgetError('');
    setError('');
    setBudgetMode('MANUAL');
  }

  async function resolveAndSetCustomOrigin(lat: number, lng: number, fallbackLabel: string) {
    const coordLabel = `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
    setCustomOrigin({ name: fallbackLabel, address: `Tọa độ ${coordLabel}`, lat, lng });
    try {
      const { result } = await reverseGeocodeV3(lat, lng);
      setCustomOrigin({
        name: (result.name || fallbackLabel).slice(0, 120),
        address: (result.address || `Tọa độ ${coordLabel}`).slice(0, 240),
        lat,
        lng,
      });
    } catch {
      // Keep coordinates fallback already displayed to user
    }
  }

  async function findOrigin(useGps: boolean) {
    setOriginError('');
    setOriginResults([]);
    setOriginBusy(true);
    try {
      if (useGps) {
        const permission = await Location.requestForegroundPermissionsAsync();
        if (!permission.granted) throw new Error('Bạn có thể nhập địa chỉ hoặc chọn vị trí ngay trên bản đồ.');
        const { coords } = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
        await resolveAndSetCustomOrigin(coords.latitude, coords.longitude, 'Vị trí GPS hiện tại');
        setPickOriginOnMap(true);
      } else {
        const query = originQuery.trim().replace(/\s+/g, ' ').normalize('NFC');
        if (query.length < 2) throw new Error('Nhập địa chỉ cần tìm. Bạn có thể thêm tên quận và tỉnh.');
        const { results } = await geocodeV3(query, effectiveOrigin.lat, effectiveOrigin.lng, {
          city: effectiveOrigin.name,
          bounded: true,
        });
        if (!results.length) throw new Error('Chưa tìm thấy địa chỉ. Hãy thêm tên phường, tỉnh hoặc chọn trên bản đồ.');
        setOriginResults(results);
      }
    } catch (e) {
      setOriginError(e instanceof Error ? e.message : 'Chưa tìm được vị trí xuất phát.');
    } finally {
      setOriginBusy(false);
    }
  }

  function validateStep1(): boolean {
    setError('');
    if (!TIME_RE.test(originDepartureTime.trim()) || !TIME_RE.test(returnDepartureTime.trim())) {
      setError('Giờ khởi hành đi và về cần theo định dạng HH:MM (ví dụ 06:00 và 13:30).');
      return false;
    }
    if (!validParty) {
      setError('Nhập từ 1 đến 30 người lớn (nhóm bạn từ 2 người) và tối đa 20 trẻ em.');
      return false;
    }
    if (numDays < 1 || numDays > 14) {
      setError('Chuyến đi hỗ trợ từ 1 đến 14 ngày.');
      return false;
    }
    return true;
  }

  async function handleCreate(mode: 'AI' | 'MANUAL') {
    setError('');
    setBudgetError('');

    if (stayHours && [stayHours.check_in, stayHours.check_out].some(time => time && !TIME_RE.test(time))) {
      setError('Nhập giờ nhận và trả phòng theo dạng HH:MM, ví dụ 14:00 và 12:00.');
      return;
    }

    if (
      manualScheduleOverride &&
      (!TIME_RE.test(manualArrivalTime.trim()) || !TIME_RE.test(manualDepartureTime.trim()))
    ) {
      setError('Giờ đến và giờ rời điểm đến tự chỉnh cần theo dạng HH:MM (ví dụ 10:30 và 15:00).');
      return;
    }

    const usingManualOverride = budgetMode === 'MANUAL';
    if (usingManualOverride) {
      if (!customBudgetText.trim() || parsedManualBudget < MIN_BUDGET_VND) {
        setBudgetError(
          'Vui lòng nhập ngân sách tự chọn tối thiểu 200.000 đ, hoặc chọn dùng mức dự toán ở trên.'
        );
        return;
      }
    }

    setBusyMode(mode);
    try {
      const budgetToSend = usingManualOverride
        ? parsedManualBudget
        : (aiEstimate?.recommended_budget_vnd ?? null);

      // Always strictly honor the user's prior stay & must-visit location selections
      const stayPlaceId = staySelection.mode === 'CATALOG' ? staySelection.place.place_id : null;
      const customStay =
        staySelection.mode === 'CUSTOM'
          ? {
              name: staySelection.name,
              address: staySelection.address || destination.name,
              lat: staySelection.lat,
              lng: staySelection.lng,
              price_per_night_vnd: Number.isFinite(staySelection.price_per_night_vnd)
                ? Math.max(0, staySelection.price_per_night_vnd)
                : 650_000,
            }
          : null;
      const mustIds = mustVisitPlaces.map(p => p.place_id);

      let trip: TripDetailV3;
      if (mode === 'AI') {
        trip = await generateTripV3({
          destination_id: destination.destination_id,
          destination_name: destination.name,
          destination_lat: destination.center_lat || destination.lat,
          destination_lng: destination.center_lng || destination.lng,
          start_date: startDate,
          end_date: endDate,
          arrival_time: effectiveArrivalTime,
          departure_time: effectiveDepartureTime,
          transport_mode: transport,
          travel_group: group,
          party: { adults, children },
          stay_hours: stayHours,
          pace,
          interests,
          budget_vnd: budgetToSend,
          ai_suggested_budget: !usingManualOverride,
          stay_place_id: stayPlaceId,
          custom_stay: customStay,
          must_include_place_ids: mustIds,
          must_include_places: mustVisitPlaces,
          origin: activeOrigin,
          must_visit_days: Object.fromEntries(
            mustIds
              .filter(id => visitDays[id] >= 1 && visitDays[id] <= numDays)
              .map(id => [id, visitDays[id]])
          ),
          include_road_trip_leg: isRoadTransport && includeRoadLeg && !manualScheduleOverride,
          origin_departure_time: originDepartureTime.trim() || '06:00',
          prefer_ev_charging: preferEvCharging,
        });
      } else {
        trip = await createManualTripV3({
          destination_id: destination.destination_id,
          destination_name: destination.name,
          destination_lat: destination.center_lat || destination.lat,
          destination_lng: destination.center_lng || destination.lng,
          start_date: startDate,
          end_date: endDate,
          arrival_time: effectiveArrivalTime,
          departure_time: effectiveDepartureTime,
          transport_mode: transport,
          travel_group: group,
          party: { adults, children },
          stay_hours: stayHours,
          budget_vnd: budgetToSend,
          origin: activeOrigin,
          stay_place_id: stayPlaceId,
          custom_stay: customStay,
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

  const stayDisplayTitle =
    staySelection.mode === 'AI'
      ? 'AI tự chọn nơi lưu trú phù hợp'
      : staySelection.mode === 'CATALOG'
        ? staySelection.place.name
        : staySelection.name;

  const stayDisplaySub =
    staySelection.mode === 'AI'
      ? 'Nhấn để tìm kiếm khách sạn, homestay hoặc khu vực mong muốn'
      : staySelection.mode === 'CATALOG'
        ? `${formatCompactVnd(staySelection.place.price_min_vnd)}/đêm · ★ ${staySelection.place.rating.toFixed(1)} · ${staySelection.place.address || destination.name}`
        : `${formatCompactVnd(staySelection.price_per_night_vnd, '0 VND')}/đêm · ${staySelection.address || destination.name}`;

  const activeBudgetDisplay =
    budgetMode === 'MANUAL' && parsedManualBudget >= MIN_BUDGET_VND
      ? formatCompactVnd(parsedManualBudget)
      : aiEstimate
        ? formatCompactVnd(aiEstimate.recommended_budget_vnd)
        : '';

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={[styles.backdrop, { backgroundColor: theme.scrim }]}>
        <View style={[styles.sheet, { backgroundColor: theme.bg, borderColor: theme.border }]}>
          <View style={[styles.handle, { backgroundColor: theme.borderStrong }]} />

          {/* Header */}
          <View style={styles.header}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.stepTag, { color: theme.primary }]}>
                BƯỚC {step} / 2 · {step === 1 ? 'THÔNG TIN CHUYẾN ĐI' : 'PHONG CÁCH, ĐỊA ĐIỂM & NGÂN SÁCH'}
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
                {(initialPrefill || profile) && (
                  <View
                    style={[
                      styles.prefillBanner,
                      {
                        backgroundColor: theme.primarySoft,
                        borderColor: theme.primaryBorder,
                      },
                    ]}
                  >
                    <AppIcon
                      name={initialPrefill ? 'sparkle' : 'check'}
                      size={15}
                      color={theme.primary}
                      weight="fill"
                    />
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text style={[styles.prefillTitle, { color: theme.ink }]}>
                        {initialPrefill
                          ? 'Đã tự động điền từ yêu cầu Trợ lý AI'
                          : 'Đã tự động điền sẵn từ Hồ sơ du lịch'}
                      </Text>
                      <Text style={[styles.prefillSub, { color: theme.inkSecondary }]} numberOfLines={2}>
                        {[
                          TRANSPORT_LABELS[transport],
                          GROUP_LABELS[group],
                          profile?.budget_tier ? `Ngân sách ${BUDGET_TIER_SHORT[profile.budget_tier] || 'Cân bằng'}` : null,
                          profile?.preferred_stay_style ? STAY_STYLE_SHORT[profile.preferred_stay_style] || profile.preferred_stay_style : null,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </Text>
                    </View>
                  </View>
                )}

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

                {/* Traveloka-Style Time / Duration Selector */}
                <View style={styles.fieldGroup}>
                  <View style={styles.labelRow}>
                    <Text style={[styles.label, { color: theme.ink }]}>Thời gian</Text>
                    <View style={[styles.durationPill, { backgroundColor: theme.primarySoft }]}>
                      <Text style={[styles.durationPillText, { color: theme.primary }]}>
                        {formatDurationLabel(numDays)}
                      </Text>
                    </View>
                  </View>

                  <Pressable
                    onPress={() => setDateModalOpen(true)}
                    accessibilityRole="button"
                    accessibilityLabel="Chọn ngày đi và ngày về trên lịch"
                    style={({ pressed }) => [
                      styles.travelokaDateCard,
                      {
                        backgroundColor: theme.surface,
                        borderColor: theme.border,
                        opacity: pressed ? 0.92 : 1,
                      },
                    ]}
                  >
                    <View style={styles.dateCol}>
                      <View style={styles.dateColHead}>
                        <AppIcon name="calendar" size={14} color={theme.primary} weight="duotone" />
                        <Text style={[styles.dateColLabel, { color: theme.muted }]}>Ngày đi</Text>
                      </View>
                      <Text numberOfLines={1} style={[styles.dateColVal, { color: theme.ink }]}>
                        {formatViFullDate(startDate)}
                      </Text>
                    </View>

                    <View style={[styles.dateDivider, { backgroundColor: theme.border }]} />

                    <View style={styles.dateCol}>
                      <View style={styles.dateColHead}>
                        <AppIcon name="calendar" size={14} color={theme.primary} weight="duotone" />
                        <Text style={[styles.dateColLabel, { color: theme.muted }]}>Ngày về</Text>
                      </View>
                      <Text numberOfLines={1} style={[styles.dateColVal, { color: theme.ink }]}>
                        {formatViFullDate(endDate)}
                      </Text>
                    </View>
                  </Pressable>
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
                          onPress={() => {
                            setTransport(opt.id);
                            if (!hasEditedScheduleInputs) {
                              const nextDef = getDefaultDepartureInputs(opt.id, profile?.daily_rhythm);
                              setOriginDepartureTime(nextDef.originDepartureTime);
                              setReturnDepartureTime(nextDef.returnDepartureTime);
                            }
                            if (
                              destination.destination_id === 'dalat' &&
                              (opt.id === 'MOTORBIKE' || opt.id === 'CAR')
                            ) {
                              setIncludeRoadLeg(true);
                            }
                          }}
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
                            weight="fill"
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

                {(group === 'FRIENDS' || group === 'FAMILY') && (
                  <View style={styles.twoCol}>
                    <View style={{ flex: 1, gap: 4 }}>
                      <Text style={[styles.miniLabel, { color: theme.muted }]}>Số người lớn</Text>
                      <TextInput
                        accessibilityLabel="Số người lớn"
                        placeholder="Ví dụ: 2"
                        placeholderTextColor={theme.muted}
                        keyboardType="number-pad"
                        value={adultsText}
                        onChangeText={setAdultsText}
                        maxLength={2}
                        style={[
                          styles.textInput,
                          { backgroundColor: theme.surface, color: theme.ink, borderColor: theme.border },
                        ]}
                      />
                    </View>
                    {group === 'FAMILY' && (
                      <View style={{ flex: 1, gap: 4 }}>
                        <Text style={[styles.miniLabel, { color: theme.muted }]}>Số trẻ em</Text>
                        <TextInput
                          accessibilityLabel="Số trẻ em"
                          placeholder="Ví dụ: 1"
                          placeholderTextColor={theme.muted}
                          keyboardType="number-pad"
                          value={childrenText}
                          onChangeText={setChildrenText}
                          maxLength={2}
                          style={[
                            styles.textInput,
                            { backgroundColor: theme.surface, color: theme.ink, borderColor: theme.border },
                          ]}
                        />
                      </View>
                    )}
                  </View>
                )}

                {transport !== 'LOCAL_ONLY' && (
                  <View style={styles.fieldGroup}>
                        <View style={{ gap: 6 }}>
                          <Text style={[styles.miniLabel, { color: theme.muted }]}>Điểm xuất phát</Text>
                          <View style={styles.chipRow}>
                            {validOriginPresets.map(orig => {
                              const active = !customOrigin && effectiveOrigin?.id === orig.id;
                              return (
                                <Pressable
                                  key={orig.id}
                                  onPress={() => {
                                    setSelectedOrigin(orig);
                                    setCustomOrigin(null);
                                    setOriginResults([]);
                                    setOriginError('');
                                    setPickOriginOnMap(false);
                                  }}
                                  style={[
                                    styles.chip,
                                    {
                                      backgroundColor: active ? theme.primarySoft : theme.surface,
                                      borderColor: active ? theme.primary : theme.border,
                                    },
                                  ]}
                                >
                                  <Text
                                    style={[
                                      styles.chipText,
                                      { color: active ? theme.primary : theme.ink },
                                    ]}
                                  >
                                    {orig.short}
                                  </Text>
                                </Pressable>
                              );
                            })}
                          </View>
                        </View>

                    {/* Visible Selected Origin Summary Card */}
                    <View
                      style={[
                        styles.originSelectedCard,
                        { backgroundColor: theme.surface, borderColor: customOrigin ? theme.primary : theme.border },
                      ]}
                    >
                      <View style={[styles.iconBox, { backgroundColor: theme.primarySoft }]}>
                        <AppIcon name="pin" size={16} color={theme.primary} weight="fill" />
                      </View>
                      <View style={{ flex: 1, gap: 2 }}>
                        <Text numberOfLines={1} style={[styles.originSelectedTitle, { color: theme.ink }]}>
                          {selectedDeparture.name}
                        </Text>
                        <Text numberOfLines={2} style={[styles.originSelectedSub, { color: theme.muted }]}>
                          {customOrigin?.address
                            ? `${customOrigin.address} · (${selectedDeparture.lat.toFixed(4)}, ${selectedDeparture.lng.toFixed(4)})`
                            : `Cách ${destination.name} khoảng ${roadDistanceKm} km`}
                        </Text>
                      </View>
                      {customOrigin && (
                        <Pressable
                          accessibilityLabel="Đặt lại điểm xuất phát mặc định"
                          onPress={() => {
                            setCustomOrigin(null);
                            setOriginError('');
                          }}
                          hitSlop={8}
                        >
                          <AppIcon name="close" size={16} color={theme.muted} weight="bold" />
                        </Pressable>
                      )}
                    </View>

                    <TextInput
                      accessibilityLabel="Tìm địa chỉ xuất phát"
                      placeholder={`Tìm địa chỉ trong ${effectiveOrigin.short} (hoặc nhập kèm tên tỉnh)...`}
                      placeholderTextColor={theme.muted}
                      value={originQuery}
                      onChangeText={value => { setOriginQuery(value); setOriginResults([]); }}
                      style={[
                        styles.textInput,
                        { backgroundColor: theme.surface, color: theme.ink, borderColor: theme.border },
                      ]}
                    />
                    <View style={styles.chipRow}>
                      <ActionButton label="Tìm địa chỉ" disabled={originBusy} onPress={() => void findOrigin(false)} />
                      <ActionButton label="GPS" variant="secondary" disabled={originBusy} onPress={() => void findOrigin(true)} />
                      <ActionButton label={pickOriginOnMap ? 'Đóng bản đồ' : 'Chọn trên bản đồ'} variant="secondary" onPress={() => setPickOriginOnMap(v => !v)} />
                    </View>
                    {originBusy && <ActivityIndicator color={theme.primary} />}
                    {!!originError && <Text style={{ color: theme.danger }}>{originError}</Text>}
                    {originResults.length > 0 && (
                      <View style={[styles.originResultsBox, { backgroundColor: theme.surface, borderColor: theme.border }]}>
                        {originResults.map((result, idx) => (
                          <Pressable
                            key={idx}
                            accessibilityRole="button"
                            onPress={() => {
                              setCustomOrigin({
                                ...result,
                                name: result.name.slice(0, 120),
                                address: result.address?.slice(0, 240),
                              });
                              setOriginResults([]);
                              setOriginError('');
                              setPickOriginOnMap(true);
                            }}
                            style={[
                              styles.originResultRow,
                              idx > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border },
                            ]}
                          >
                            <AppIcon name="pin" size={15} color={theme.primary} weight="fill" />
                            <View style={{ flex: 1 }}>
                              <Text numberOfLines={1} style={[styles.originResultName, { color: theme.ink }]}>
                                {result.name}
                              </Text>
                              <Text numberOfLines={2} style={[styles.originResultAddr, { color: theme.muted }]}>
                                {result.address}
                              </Text>
                            </View>
                          </Pressable>
                        ))}
                      </View>
                    )}
                    {pickOriginOnMap && (
                      <View style={{ gap: 6 }}>
                        <Text style={[styles.originSelectedSub, { color: theme.muted }]}>
                          Chạm vào vị trí xuất phát trên bản đồ — ghim sao sẽ hiển thị ngay địa chỉ đã chọn.
                        </Text>
                        <LiveJourneyMap
                          height={255}
                          markers={[]}
                          center={selectedDeparture}
                          highlightPosition={{
                            lat: selectedDeparture.lat,
                            lng: selectedDeparture.lng,
                            name: selectedDeparture.name,
                          }}
                          onSelectPoint={point => {
                            setOriginError('');
                            void resolveAndSetCustomOrigin(point.lat, point.lng, 'Điểm xuất phát trên bản đồ');
                          }}
                        />
                      </View>
                    )}
                  </View>
                )}

                {/* User's Real Departure Inputs — Placed AFTER Destination, Dates, Transport & Origin */}
                <View style={styles.fieldGroup}>
                  <Text style={[styles.label, { color: theme.ink }]}>
                    {transport === 'LOCAL_ONLY' ? 'Khung giờ khám phá của bạn' : 'Giờ khởi hành của bạn'}
                  </Text>
                  <View style={styles.twoCol}>
                    <View style={{ flex: 1, gap: 4 }}>
                      <Text style={[styles.miniLabel, { color: theme.muted }]}>
                        {departureFieldMeta.outboundLabel}
                      </Text>
                      <TextInput
                        accessibilityLabel={departureFieldMeta.outboundLabel}
                        value={originDepartureTime}
                        onChangeText={val => {
                          setOriginDepartureTime(val);
                          setHasEditedScheduleInputs(true);
                        }}
                        placeholder={departureFieldMeta.originDepartureTime}
                        placeholderTextColor={theme.muted}
                        style={[
                          styles.textInput,
                          { backgroundColor: theme.surface, borderColor: theme.border, color: theme.ink },
                        ]}
                      />
                    </View>
                    <View style={{ flex: 1, gap: 4 }}>
                      <Text style={[styles.miniLabel, { color: theme.muted }]}>
                        {departureFieldMeta.returnLabel}
                      </Text>
                      <TextInput
                        accessibilityLabel={departureFieldMeta.returnLabel}
                        value={returnDepartureTime}
                        onChangeText={val => {
                          setReturnDepartureTime(val);
                          setHasEditedScheduleInputs(true);
                        }}
                        placeholder={departureFieldMeta.returnDepartureTime}
                        placeholderTextColor={theme.muted}
                        style={[
                          styles.textInput,
                          { backgroundColor: theme.surface, borderColor: theme.border, color: theme.ink },
                        ]}
                      />
                    </View>
                  </View>
                  <Text style={[styles.scheduleInputHint, { color: theme.muted }]}>
                    {transport === 'LOCAL_ONLY'
                      ? 'Hệ thống dùng khung giờ này kết hợp giờ nhận/trả phòng ở Bước 2 để tính lịch trình phù hợp.'
                      : 'Giờ đến và giờ về dự kiến sẽ được hệ thống tự động tính ở Bước 2 dựa trên điểm xuất phát, phương tiện và giờ nhận/trả phòng.'}
                  </Text>
                </View>

                {isRoadTransport && (
                  <View
                    style={[
                      styles.roadTripCard,
                      {
                        backgroundColor: theme.surface,
                        borderColor: includeRoadLeg ? theme.primaryBorder : theme.border,
                      },
                    ]}
                  >
                    <Pressable
                      onPress={() => setIncludeRoadLeg(v => !v)}
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked: includeRoadLeg }}
                      style={styles.roadTripHeader}
                    >
                      <AppIcon
                        name={includeRoadLeg ? 'checkSquare' : 'square'}
                        size={20}
                        color={includeRoadLeg ? theme.primary : theme.muted}
                        weight={includeRoadLeg ? 'fill' : 'regular'}
                      />
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.toggleTitle, { color: theme.ink }]}>
                          Lập các điểm dừng chân dọc tuyến (Đi & Về)
                        </Text>
                        <Text style={[styles.toggleSub, { color: theme.muted }]}>
                          Tự động sắp trạm dừng chân, ăn nhẹ & nghỉ ngơi dọc đường đến {destination.name}
                        </Text>
                      </View>
                    </Pressable>

                    {includeRoadLeg && (
                      <View style={styles.roadTripBody}>
                        <Pressable
                          onPress={() => setPreferEvCharging(v => !v)}
                          accessibilityRole="checkbox"
                          accessibilityState={{ checked: preferEvCharging }}
                          style={[
                            styles.evChipBtn,
                            {
                              backgroundColor: preferEvCharging ? theme.primarySoft : theme.bg,
                              borderColor: preferEvCharging ? theme.primary : theme.border,
                            },
                          ]}
                        >
                          <AppIcon
                            name="bolt"
                            size={16}
                            color={preferEvCharging ? theme.primary : theme.muted}
                            weight={preferEvCharging ? 'fill' : 'regular'}
                          />
                          <Text
                            numberOfLines={1}
                            style={[
                              styles.evChipText,
                              { color: preferEvCharging ? theme.primary : theme.ink },
                            ]}
                          >
                            Ưu tiên chèn trạm sạc xe điện (EV) dọc tuyến
                          </Text>
                        </Pressable>

                        <View
                          style={[
                            styles.roadSummaryBox,
                            { backgroundColor: theme.primarySoft, borderColor: theme.primaryBorder },
                          ]}
                        >
                          <AppIcon name="navigate" size={14} color={theme.primary} weight="duotone" />
                          <Text style={[styles.roadSummaryText, { color: theme.primary }]}>
                            {selectedDeparture.name} → {destination.name} (~{roadDistanceKm} km): tự động chèn 2–3 điểm
                            dừng chân dọc tuyến{preferEvCharging ? ' (có trạm sạc VinFast)' : ''} ở Ngày 1 & Ngày về, mở
                            thẳng Google Maps dẫn đường từng chặng.
                          </Text>
                        </View>
                      </View>
                    )}
                  </View>
                )}

                {!!error && (
                  <View style={[styles.errBox, { backgroundColor: theme.dangerSoft, borderColor: theme.dangerBorder }]}>
                    <AppIcon name="warning" size={16} color={theme.danger} weight="duotone" />
                    <Text style={[styles.errText, { color: theme.danger }]}>{error}</Text>
                  </View>
                )}

                <ActionButton
                  label="Tiếp tục: Địa điểm & Ngân sách"
                  icon="arrowRight"
                  onPress={() => {
                    if (validateStep1()) setStep(2);
                  }}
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

                {/* Section 1: Stay / Accommodation Picker (Dedicated Stay-Only Modal) */}
                <View style={styles.fieldGroup}>
                  <Text style={[styles.label, { color: theme.ink }]}>Nơi lưu trú</Text>
                  <Pressable
                    onPress={() => setLocationPickerTab('STAY')}
                    accessibilityRole="button"
                    accessibilityLabel="Chọn nơi lưu trú"
                    style={[
                      styles.pickerRow,
                      {
                        backgroundColor: theme.surface,
                        borderColor: staySelection.mode !== 'AI' ? theme.primary : theme.border,
                      },
                    ]}
                  >
                    <View style={[styles.iconBox, { backgroundColor: theme.catStaySoft }]}>
                      <AppIcon name="home" size={18} color={theme.catStay} weight="duotone" />
                    </View>
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text style={[styles.miniLabel, { color: theme.muted }]}>
                        Khách sạn / Homestay / Khu vực
                      </Text>
                      <Text numberOfLines={1} style={[styles.pickerMain, { color: theme.ink }]}>
                        {stayDisplayTitle}
                      </Text>
                      <Text numberOfLines={1} style={[styles.pickerSub, { color: theme.muted }]}>
                        {stayDisplaySub}
                      </Text>
                    </View>
                    <Text style={[styles.changeLink, { color: theme.primary }]}>Chọn</Text>
                  </Pressable>

                  {numDays > 1 && (
                    <View style={{ gap: 6 }}>
                      <View style={styles.twoCol}>
                        <View style={{ flex: 1, gap: 4 }}>
                          <Text style={[styles.miniLabel, { color: theme.muted }]}>Giờ nhận phòng (Check-in)</Text>
                          <TextInput
                            accessibilityLabel="Giờ nhận phòng"
                            placeholder="14:00"
                            placeholderTextColor={theme.muted}
                            value={checkIn}
                            onChangeText={setCheckIn}
                            style={[
                              styles.textInput,
                              { backgroundColor: theme.surface, color: theme.ink, borderColor: theme.border },
                            ]}
                          />
                        </View>
                        <View style={{ flex: 1, gap: 4 }}>
                          <Text style={[styles.miniLabel, { color: theme.muted }]}>Giờ trả phòng (Check-out)</Text>
                          <TextInput
                            accessibilityLabel="Giờ trả phòng"
                            placeholder="12:00"
                            placeholderTextColor={theme.muted}
                            value={checkOut}
                            onChangeText={setCheckOut}
                            style={[
                              styles.textInput,
                              { backgroundColor: theme.surface, color: theme.ink, borderColor: theme.border },
                            ]}
                          />
                        </View>
                      </View>
                      <Text style={[styles.scheduleInputHint, { color: theme.muted }]}>
                        Mặc định chuẩn khách sạn (14:00 / 12:00) — bạn có thể chỉnh nếu nhận phòng sớm hoặc trả muộn.
                      </Text>
                    </View>
                  )}
                </View>

                {/* Section 2: Must-Visit Places Picker (Dedicated Places-Only Modal) */}
                <View style={styles.fieldGroup}>
                  <Text style={[styles.label, { color: theme.ink }]}>
                    Điểm muốn ghé ({mustVisitPlaces.length}/10)
                  </Text>
                  <View
                    style={[
                      styles.mustVisitCard,
                      { backgroundColor: theme.surface, borderColor: theme.border },
                    ]}
                  >
                    <View style={styles.mustVisitHeader}>
                      <View style={{ flex: 1, gap: 1 }}>
                        <Text style={[styles.miniLabel, { color: theme.muted }]}>
                          Địa điểm ưu tiên ghé thăm
                        </Text>
                        <Text style={[styles.pickerSub, { color: theme.muted }]}>
                          Chọn các điểm tham quan, quán ăn, cà phê bạn muốn chắc chắn có trong lịch
                        </Text>
                      </View>
                      <Pressable
                        onPress={() => setLocationPickerTab('PLACES')}
                        accessibilityRole="button"
                        accessibilityLabel="Tìm điểm muốn ghé"
                        style={[styles.addSpotBtn, { backgroundColor: theme.primarySoft }]}
                      >
                        <AppIcon name="search" size={14} color={theme.primary} weight="bold" />
                        <Text style={[styles.addSpotBtnText, { color: theme.primary }]}>Tìm điểm</Text>
                      </Pressable>
                    </View>

                    {mustVisitPlaces.length > 0 && (
                      <View style={styles.chipRow}>
                        {mustVisitPlaces.map(p => {
                          const assignedDay =
                            visitDays[p.place_id] >= 1 && visitDays[p.place_id] <= numDays
                              ? visitDays[p.place_id]
                              : 0;
                          return (
                            <View key={p.place_id} style={styles.fieldGroup}>
                              <View style={[styles.pinnedChip, { backgroundColor: theme.primarySoft, borderColor: theme.primaryBorder }]}>
                                <Text numberOfLines={1} style={[styles.pinnedChipText, { color: theme.primary }]}>{p.name}</Text>
                                <Pressable
                                  accessibilityLabel={'Bỏ ' + p.name}
                                  onPress={() => {
                                    setMustVisitPlaces(prev => prev.filter(x => x.place_id !== p.place_id));
                                    setVisitDays(prev => {
                                      const next = { ...prev };
                                      delete next[p.place_id];
                                      return next;
                                    });
                                  }}
                                >
                                  <AppIcon name="close" size={16} color={theme.primary} weight="bold" />
                                </Pressable>
                              </View>
                              <Pressable
                                accessibilityRole="button"
                                accessibilityLabel={'Chọn ngày cho ' + p.name}
                                onPress={() =>
                                  setVisitDays(prev => {
                                    const cur =
                                      prev[p.place_id] >= 1 && prev[p.place_id] <= numDays
                                        ? prev[p.place_id]
                                        : 0;
                                    return { ...prev, [p.place_id]: (cur + 1) % (numDays + 1) };
                                  })
                                }
                              >
                                <Text style={{ color: theme.primary }}>
                                  {assignedDay ? 'Ngày ' + assignedDay : 'Tự xếp ngày'} · Đổi ngày
                                </Text>
                              </Pressable>
                            </View>
                          );
                        })}
                      </View>
                    )}

                    {activePinWarnings.length > 0 && (
                      <View style={styles.pinWarningStack}>
                        {activePinWarnings.map(w => {
                          const isHigh = w.severity === 'HIGH';
                          return (
                            <View
                              key={w.code}
                              style={[
                                styles.pinWarningCard,
                                {
                                  backgroundColor: isHigh ? theme.dangerSoft : theme.warningSoft,
                                  borderColor: isHigh ? theme.dangerBorder : theme.warningBorder,
                                },
                              ]}
                            >
                              <AppIcon
                                name="warning"
                                size={15}
                                color={isHigh ? theme.danger : theme.warning}
                                weight="fill"
                              />
                              <View style={{ flex: 1, gap: 2 }}>
                                <Text
                                  style={[
                                    styles.pinWarningTitle,
                                    { color: isHigh ? theme.danger : theme.warning },
                                  ]}
                                >
                                  {w.title}
                                </Text>
                                <Text style={[styles.pinWarningDetail, { color: theme.inkSecondary }]}>
                                  {w.detail}
                                </Text>
                              </View>
                            </View>
                          );
                        })}
                      </View>
                    )}
                  </View>
                </View>

                {/* Calculated Output Card: Estimated Arrival & Return Schedule */}
                <View style={styles.fieldGroup}>
                  <View style={styles.labelRow}>
                    <Text style={[styles.label, { color: theme.ink }]}>Khung giờ đến & về dự kiến</Text>
                    <View
                      style={[
                        styles.budgetStatusBadge,
                        {
                          backgroundColor: manualScheduleOverride ? theme.warningSoft : theme.primarySoft,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.budgetStatusText,
                          { color: manualScheduleOverride ? theme.warning : theme.primary },
                        ]}
                      >
                        {manualScheduleOverride ? 'Tự chỉnh theo vé' : 'Tự động tính'}
                      </Text>
                    </View>
                  </View>

                  <View
                    style={[
                      styles.scheduleOutputCard,
                      {
                        backgroundColor: theme.surface,
                        borderColor: manualScheduleOverride ? theme.warning : theme.primaryBorder,
                      },
                    ]}
                  >
                    {/* Outbound Arrival Output */}
                    <View style={[styles.scheduleLegRow, { borderBottomColor: theme.border }]}>
                      <View style={[styles.scheduleLegBadge, { backgroundColor: theme.primarySoft }]}>
                        <AppIcon name="clock" size={14} color={theme.primary} weight="fill" />
                      </View>
                      <View style={{ flex: 1, gap: 2 }}>
                        <View style={styles.scheduleLegHead}>
                          <Text style={[styles.miniLabel, { color: theme.muted }]}>
                            {transport === 'LOCAL_ONLY'
                              ? `Bắt đầu khám phá Ngày 1`
                              : `Giờ đến ${destination.name} dự kiến (Ngày 1)`}
                          </Text>
                          <Text style={[styles.scheduleTimeVal, { color: theme.primary }]}>
                            {effectiveArrivalTime}
                            {!manualScheduleOverride && computedSchedule.estimated_arrival_day_offset > 0
                              ? ' (+1 ngày)'
                              : ''}
                          </Text>
                        </View>
                        <Text style={[styles.scheduleLegDetail, { color: theme.inkSecondary }]}>
                          {manualScheduleOverride
                            ? `Đang dùng giờ đến cố định bạn nhập (${effectiveArrivalTime}).`
                            : computedSchedule.outbound_breakdown}
                        </Text>
                      </View>
                    </View>

                    {/* Return Output */}
                    <View style={[styles.scheduleLegRow, styles.scheduleLegRowLast]}>
                      <View style={[styles.scheduleLegBadge, { backgroundColor: theme.surfaceMuted }]}>
                        <AppIcon name="navigate" size={14} color={theme.primary} weight="fill" />
                      </View>
                      <View style={{ flex: 1, gap: 2 }}>
                        <View style={styles.scheduleLegHead}>
                          <Text style={[styles.miniLabel, { color: theme.muted }]}>
                            {transport === 'LOCAL_ONLY' ? 'Giờ kết thúc Ngày cuối' : 'Giờ về dự kiến (Ngày cuối)'}
                          </Text>
                          <Text style={[styles.scheduleTimeVal, { color: theme.ink }]}>
                            {manualScheduleOverride
                              ? `Rời ${destination.name} ${effectiveDepartureTime}`
                              : transport === 'LOCAL_ONLY'
                                ? computedSchedule.planner_departure_time
                                : `${computedSchedule.planner_departure_time} → ${computedSchedule.estimated_return_home_time}${computedSchedule.estimated_return_day_offset > 0 ? ' (+1 ngày)' : ''}`}
                          </Text>
                        </View>
                        <Text style={[styles.scheduleLegDetail, { color: theme.inkSecondary }]}>
                          {manualScheduleOverride
                            ? `Đang dùng giờ rời ${destination.name} cố định bạn nhập (${effectiveDepartureTime}).`
                            : transport === 'LOCAL_ONLY'
                              ? computedSchedule.return_breakdown
                              : `Rời ${destination.name} ${computedSchedule.planner_departure_time} → Về đến ${computedSchedule.origin_name} ~${computedSchedule.estimated_return_home_time} · ${computedSchedule.return_breakdown}`}
                        </Text>
                      </View>
                    </View>

                    {!manualScheduleOverride && !!computedSchedule.stay_hint && (
                      <View
                        style={[
                          styles.scheduleHintPill,
                          { backgroundColor: theme.primarySoft, borderColor: theme.primaryBorder },
                        ]}
                      >
                        <AppIcon name="home" size={13} color={theme.primary} weight="fill" />
                        <Text style={[styles.scheduleHintText, { color: theme.primary }]}>
                          {computedSchedule.stay_hint}
                        </Text>
                      </View>
                    )}

                    {!manualScheduleOverride &&
                      computedSchedule.warnings.map((w, idx) => (
                        <View
                          key={idx}
                          style={[
                            styles.scheduleHintPill,
                            { backgroundColor: theme.warningSoft, borderColor: theme.warning },
                          ]}
                        >
                          <AppIcon name="warning" size={13} color={theme.warning} weight="fill" />
                          <Text style={[styles.scheduleHintText, { color: theme.warning }]}>{w}</Text>
                        </View>
                      ))}

                    {/* Subtle Optional Override for Travelers with Fixed Tickets */}
                    <View style={[styles.scheduleOverrideFoot, { borderTopColor: theme.border }]}>
                      {!manualScheduleOverride ? (
                        <Pressable
                          onPress={() => {
                            setManualArrivalTime(computedSchedule.estimated_arrival_time);
                            setManualDepartureTime(computedSchedule.planner_departure_time);
                            setManualScheduleOverride(true);
                          }}
                          accessibilityRole="button"
                          style={styles.scheduleOverrideBtn}
                        >
                          <AppIcon name="pencil" size={13} color={theme.muted} weight="bold" />
                          <Text style={[styles.scheduleOverrideText, { color: theme.muted }]}>
                            Đã có vé cố định? Tự chỉnh giờ đến / rời
                          </Text>
                        </Pressable>
                      ) : (
                        <View style={{ gap: 8 }}>
                          <View style={styles.labelRow}>
                            <Text style={[styles.miniLabel, { color: theme.ink }]}>
                              Nhập giờ cố định theo vé của bạn
                            </Text>
                            <Pressable
                              onPress={() => setManualScheduleOverride(false)}
                              accessibilityRole="button"
                            >
                              <Text style={[styles.switchManualLink, { color: theme.primary }]}>
                                Dùng lại giờ tự tính
                              </Text>
                            </Pressable>
                          </View>
                          <View style={styles.twoCol}>
                            <View style={{ flex: 1, gap: 4 }}>
                              <Text style={[styles.miniLabel, { color: theme.muted }]}>
                                Giờ đến {destination.name}
                              </Text>
                              <TextInput
                                accessibilityLabel="Giờ đến cố định theo vé"
                                value={manualArrivalTime}
                                onChangeText={setManualArrivalTime}
                                placeholder="10:30"
                                placeholderTextColor={theme.muted}
                                style={[
                                  styles.textInput,
                                  { backgroundColor: theme.bg, borderColor: theme.border, color: theme.ink },
                                ]}
                              />
                            </View>
                            <View style={{ flex: 1, gap: 4 }}>
                              <Text style={[styles.miniLabel, { color: theme.muted }]}>
                                Giờ rời {destination.name}
                              </Text>
                              <TextInput
                                accessibilityLabel="Giờ rời điểm đến cố định theo vé"
                                value={manualDepartureTime}
                                onChangeText={setManualDepartureTime}
                                placeholder="15:00"
                                placeholderTextColor={theme.muted}
                                style={[
                                  styles.textInput,
                                  { backgroundColor: theme.bg, borderColor: theme.border, color: theme.ink },
                                ]}
                              />
                            </View>
                          </View>
                        </View>
                      )}
                    </View>
                  </View>
                </View>

                {/* Budget — Very Bottom of Form: Live Dynamic AI Cost Preview (Default) + Optional Manual Override (Zero Presets) */}
                <View style={styles.fieldGroup}>
                  <View style={styles.labelRow}>
                    <Text style={[styles.label, { color: theme.ink }]}>Ngân sách dự kiến</Text>
                    <View
                      style={[
                        styles.budgetStatusBadge,
                        {
                          backgroundColor: budgetMode === 'AI' ? theme.primarySoft : theme.surfaceMuted,
                        },
                      ]}
                    >
                      <Text style={[styles.budgetStatusText, { color: theme.primary }]}>
                        {budgetMode === 'AI' ? 'Mặc định · Dự toán' : 'Tự nhập ghi đè'}
                      </Text>
                    </View>
                  </View>

                  {/* Always-Live Dynamic AI Cost Preview Card (strictly calculates from prior choices without changing them) */}
                  <Pressable
                    onPress={budgetMode === 'MANUAL' ? handleUseAiBudget : undefined}
                    style={[
                      styles.aiEstimateCard,
                      {
                        backgroundColor: budgetMode === 'AI' ? theme.primarySoft : theme.surface,
                        borderColor: budgetMode === 'AI' ? theme.primary : theme.border,
                      },
                    ]}
                  >
                    <View style={styles.aiEstimateTop}>
                      <View style={styles.aiBadgeRow}>
                        <AppIcon
                          name="sparkle"
                          size={15}
                          color={theme.primary}
                          weight={budgetMode === 'AI' ? 'fill' : 'duotone'}
                        />
                        <Text style={[styles.aiBadgeLabel, { color: theme.primary }]}>
                          {budgetMode === 'AI'
                            ? aiEstimate?.source === 'AI_LLM_CALIBRATED'
                              ? 'DỰ TOÁN AI HIỆU CHỈNH · ĐANG ÁP DỤNG'
                              : 'DỰ TOÁN CHI PHÍ · ĐANG ÁP DỤNG'
                            : 'DỰ TOÁN CHI PHÍ (THAM KHẢO)'}
                        </Text>
                      </View>
                      {budgetMode === 'MANUAL' ? (
                        <Text style={[styles.switchManualLink, { color: theme.primary }]}>Dùng mức này</Text>
                      ) : (
                        <AppIcon name="checkCircle" size={18} color={theme.primary} weight="fill" />
                      )}
                    </View>

                    {aiEstimateLoading ? (
                      <View style={styles.aiLoadingRow}>
                        <ActivityIndicator size="small" color={theme.primary} />
                        <Text style={[styles.aiLoadingText, { color: theme.inkSecondary }]}>
                          Đang tính dự toán theo lựa chọn tại {destination.name} ({formatDurationLabel(numDays)})...
                        </Text>
                      </View>
                    ) : aiEstimate ? (
                      <>
                        {!!aiEstimate.quantities && (
                          <Text style={{ color: theme.muted }}>
                            Tổng nhóm · {aiEstimate.quantities.adults} người lớn · {aiEstimate.quantities.children} trẻ em
                            {aiEstimate.nights > 0 ? ' · Ước tính ' + aiEstimate.quantities.rooms + ' phòng' : ''}
                          </Text>
                        )}
                        <View style={styles.aiAmountRow}>
                          <Text style={[styles.aiAmountBig, { color: theme.ink }]}>
                            {formatCurrencyVnd(aiEstimate.recommended_budget_vnd)}
                          </Text>
                          <Text style={[styles.aiAmountRange, { color: theme.muted }]}>
                            ({formatCompactVnd(aiEstimate.range_min_vnd)} –{' '}
                            {formatCompactVnd(aiEstimate.range_max_vnd)})
                          </Text>
                        </View>

                        <View style={styles.breakdownGrid}>
                          {aiEstimate.breakdown.stay_vnd > 0 && (
                            <View style={[styles.breakdownPill, { backgroundColor: theme.surface, borderColor: theme.border }]}>
                              <Text style={[styles.breakdownLabel, { color: theme.muted }]}>Lưu trú</Text>
                              <Text style={[styles.breakdownVal, { color: theme.ink }]}>
                                {formatCompactVnd(aiEstimate.breakdown.stay_vnd, '0 VND')}
                              </Text>
                            </View>
                          )}
                          <View style={[styles.breakdownPill, { backgroundColor: theme.surface, borderColor: theme.border }]}>
                            <Text style={[styles.breakdownLabel, { color: theme.muted }]}>Di chuyển</Text>
                            <Text style={[styles.breakdownVal, { color: theme.ink }]}>
                              {formatCompactVnd(aiEstimate.breakdown.transport_vnd, '0 VND')}
                            </Text>
                          </View>
                          <View style={[styles.breakdownPill, { backgroundColor: theme.surface, borderColor: theme.border }]}>
                            <Text style={[styles.breakdownLabel, { color: theme.muted }]}>Ăn uống</Text>
                            <Text style={[styles.breakdownVal, { color: theme.ink }]}>
                              {formatCompactVnd(aiEstimate.breakdown.food_vnd, '0 VND')}
                            </Text>
                          </View>
                          <View style={[styles.breakdownPill, { backgroundColor: theme.surface, borderColor: theme.border }]}>
                            <Text style={[styles.breakdownLabel, { color: theme.muted }]}>Tham quan</Text>
                            <Text style={[styles.breakdownVal, { color: theme.ink }]}>
                              {formatCompactVnd(aiEstimate.breakdown.activities_vnd, '0 VND')}
                            </Text>
                          </View>
                          <View style={[styles.breakdownPill, { backgroundColor: theme.surface, borderColor: theme.border }]}>
                            <Text style={[styles.breakdownLabel, { color: theme.muted }]}>Dự phòng</Text>
                            <Text style={[styles.breakdownVal, { color: theme.ink }]}>
                              {formatCompactVnd(aiEstimate.breakdown.buffer_vnd, '0 VND')}
                            </Text>
                          </View>
                        </View>

                        <Text style={[styles.aiExplainText, { color: theme.inkSecondary }]}>
                          {aiEstimate.explanation} Mức này dựa trên số người, phương tiện và các lựa chọn của bạn.
                        </Text>
                      </>
                    ) : (
                      <Text style={[styles.aiExplainText, { color: theme.inkSecondary }]}>
                        {aiEstimateErr ||
                          'Hệ thống sẽ tự động ước tính ngân sách tối ưu dựa trên các lựa chọn của bạn.'}
                      </Text>
                    )}
                  </Pressable>

                  {/* Optional Manual Budget Override (Mandatory input ONLY when overriding AI default; zero presets) */}
                  {budgetMode === 'AI' ? (
                    <Pressable
                      onPress={handleOverrideBudget}
                      accessibilityRole="button"
                      accessibilityLabel="Tự nhập ngân sách riêng để ghi đè dự toán AI"
                      style={({ pressed }) => [
                        styles.overrideToggleBtn,
                        {
                          backgroundColor: theme.surface,
                          borderColor: theme.border,
                          opacity: pressed ? 0.88 : 1,
                        },
                      ]}
                    >
                      <AppIcon name="pencil" size={15} color={theme.primary} weight="duotone" />
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.overrideToggleTitle, { color: theme.ink }]}>
                          Tự nhập ngân sách khác (tùy chọn)
                        </Text>
                        <Text style={[styles.overrideToggleSub, { color: theme.muted }]}>
                          Nếu không nhập, hệ thống mặc định áp dụng mức dự toán phía trên
                        </Text>
                      </View>
                      <AppIcon name="caretRight" size={15} color={theme.muted} weight="bold" />
                    </Pressable>
                  ) : (
                    <View style={styles.manualOverrideBox}>
                      <View style={styles.labelRow}>
                        <Text style={[styles.miniLabel, { color: theme.ink }]}>
                          Ngân sách tự nhập <Text style={{ color: theme.danger }}>*</Text>
                        </Text>
                        <Pressable onPress={handleUseAiBudget} hitSlop={8}>
                          <Text style={[styles.switchManualLink, { color: theme.primary }]}>
                            Quay lại mặc định AI
                          </Text>
                        </Pressable>
                      </View>

                      <View
                        style={[
                          styles.budgetInputWrap,
                          {
                            backgroundColor: theme.surface,
                            borderColor: budgetError ? theme.danger : theme.primary,
                          },
                        ]}
                      >
                        <AppIcon
                          name="wallet"
                          size={18}
                          color={budgetError ? theme.danger : theme.primary}
                          weight="duotone"
                        />
                        <TextInput
                          value={customBudgetText}
                          onChangeText={handleBudgetTextChange}
                          keyboardType="numeric"
                          placeholder="Nhập ngân sách cụ thể (VD: 5.000.000)"
                          placeholderTextColor={theme.muted}
                          accessibilityLabel="Nhập ngân sách tự chọn bằng VNĐ"
                          style={[styles.budgetInput, { color: theme.ink }]}
                        />
                        <Text style={[styles.currencyTag, { color: theme.muted }]}>VNĐ</Text>
                      </View>

                      {!!budgetError && (
                        <Text style={[styles.inlineErr, { color: theme.danger }]}>{budgetError}</Text>
                      )}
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
                    label={
                      busyMode === 'AI'
                        ? 'Đang lập lịch tối ưu tuyến...'
                        : `Tạo lịch trình thông minh${activeBudgetDisplay ? ` · ${activeBudgetDisplay}` : ''}`
                    }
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
        onSelect={handleSelectDestination}
        onClose={() => setDestPickerOpen(false)}
      />

      <TravelDateRangeModal
        visible={dateModalOpen}
        initialStartDate={startDate}
        initialEndDate={endDate}
        onConfirm={(s, e) => {
          setStartDate(s);
          setEndDate(e);
        }}
        onClose={() => setDateModalOpen(false)}
      />

      <PreferredLocationPickerModal
        visible={locationPickerTab !== null}
        destination={destination}
        pickerMode={locationPickerTab ?? 'STAY'}
        initialTab={locationPickerTab ?? 'STAY'}
        initialStay={staySelection}
        initialMustVisit={mustVisitPlaces}
        numDays={numDays}
        interests={interests}
        visitDays={validVisitDays}
        onConfirm={({ stay, mustVisitPlaces: picked }) => {
          setStaySelection(stay);
          setMustVisitPlaces(picked);
        }}
        onClose={() => setLocationPickerTab(null)}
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
    borderTopLeftRadius: surfaceMetrics.sheetRadius,
    borderTopRightRadius: surfaceMetrics.sheetRadius,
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
    width: 36,
    height: 36,
    borderRadius: 10,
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
    gap: 8,
  },
  label: {
    fontSize: 14,
    fontFamily: fonts.sansBold,
  },
  miniLabel: {
    fontSize: 11.5,
    fontFamily: fonts.sansSemiBold,
  },
  budgetStatusBadge: {
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: surfaceMetrics.chipRadius,
  },
  budgetStatusText: {
    fontSize: 11,
    fontFamily: fonts.sansBold,
  },
  durationPill: {
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: surfaceMetrics.chipRadius,
  },
  durationPillText: {
    fontSize: 11.5,
    fontFamily: fonts.monoBold,
  },
  travelokaDateCard: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: surfaceMetrics.cardRadius,
    borderWidth: 1,
    paddingVertical: 12,
    paddingHorizontal: 14,
    gap: 12,
  },
  dateCol: {
    flex: 1,
    gap: 4,
  },
  dateColHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  dateColLabel: {
    fontSize: 11.5,
    fontFamily: fonts.sansSemiBold,
  },
  dateColVal: {
    fontSize: 13.5,
    fontFamily: fonts.sansBold,
  },
  dateDivider: {
    width: 1,
    alignSelf: 'stretch',
    marginVertical: 2,
  },
  pickerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderRadius: surfaceMetrics.controlRadius,
    borderWidth: 1,
  },
  iconBox: {
    width: surfaceMetrics.iconBoxSize,
    height: surfaceMetrics.iconBoxSize,
    borderRadius: surfaceMetrics.iconBoxRadius,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pickerMain: {
    fontSize: 14.5,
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
    minHeight: 34,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: surfaceMetrics.chipRadius,
    borderWidth: 1,
    justifyContent: 'center',
  },
  chipText: {
    fontSize: 12.5,
    fontFamily: fonts.sansSemiBold,
  },
  twoCol: {
    flexDirection: 'row',
    gap: 8,
  },
  textInput: {
    minHeight: surfaceMetrics.inputHeight,
    borderRadius: surfaceMetrics.controlRadius,
    borderWidth: 1,
    paddingHorizontal: 12,
    fontSize: 13.5,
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
    borderRadius: surfaceMetrics.controlRadius,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingHorizontal: 6,
  },
  tileText: {
    fontSize: 11.5,
    fontFamily: fonts.sansSemiBold,
  },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: surfaceMetrics.controlRadius,
    borderWidth: 1,
  },
  toggleTitle: {
    fontSize: 13.5,
    fontFamily: fonts.sansBold,
  },
  toggleSub: {
    fontSize: 12,
    fontFamily: fonts.sans,
    marginTop: 1,
  },
  paceCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: surfaceMetrics.controlRadius,
    borderWidth: 1,
  },
  paceTitle: {
    fontSize: 14,
    fontFamily: fonts.sansBold,
  },
  paceDesc: {
    fontSize: 12,
    fontFamily: fonts.sans,
    marginTop: 2,
  },
  aiEstimateCard: {
    borderRadius: surfaceMetrics.cardRadius,
    borderWidth: 1.5,
    padding: 14,
    gap: 10,
  },
  aiEstimateTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  aiBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flex: 1,
  },
  aiBadgeLabel: {
    fontSize: 10.5,
    fontFamily: fonts.monoBold,
    letterSpacing: 0.3,
  },
  switchManualLink: {
    fontSize: 12.5,
    fontFamily: fonts.sansBold,
  },
  aiLoadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 6,
  },
  aiLoadingText: {
    flex: 1,
    fontSize: 12.5,
    fontFamily: fonts.sans,
  },
  aiAmountRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    flexWrap: 'wrap',
    gap: 8,
  },
  aiAmountBig: {
    fontSize: 22,
    fontFamily: fonts.monoBold,
    letterSpacing: -0.4,
  },
  aiAmountRange: {
    fontSize: 12,
    fontFamily: fonts.sansMedium,
  },
  breakdownGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  breakdownPill: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: surfaceMetrics.chipRadius,
    borderWidth: 1,
    gap: 1,
  },
  breakdownLabel: {
    fontSize: 10.5,
    fontFamily: fonts.sans,
  },
  breakdownVal: {
    fontSize: 12,
    fontFamily: fonts.monoBold,
  },
  aiExplainText: {
    fontSize: 12,
    fontFamily: fonts.sans,
    lineHeight: 17,
  },
  overrideToggleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: surfaceMetrics.controlRadius,
    borderWidth: 1,
  },
  overrideToggleTitle: {
    fontSize: 13,
    fontFamily: fonts.sansBold,
  },
  overrideToggleSub: {
    fontSize: 11.5,
    fontFamily: fonts.sans,
    marginTop: 1,
  },
  manualOverrideBox: {
    gap: 6,
  },
  budgetInputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 46,
    borderRadius: surfaceMetrics.controlRadius,
    borderWidth: 1.5,
    paddingHorizontal: 12,
  },
  budgetInput: {
    flex: 1,
    fontSize: 15,
    fontFamily: fonts.monoBold,
    paddingVertical: 10,
  },
  currencyTag: {
    fontSize: 12.5,
    fontFamily: fonts.monoBold,
  },
  inlineErr: {
    fontSize: 12,
    fontFamily: fonts.sansMedium,
  },
  mustVisitCard: {
    borderRadius: surfaceMetrics.controlRadius,
    borderWidth: 1,
    padding: 12,
    gap: 10,
  },
  mustVisitHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  addSpotBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: surfaceMetrics.chipRadius,
  },
  addSpotBtnText: {
    fontSize: 12,
    fontFamily: fonts.sansBold,
  },
  pinnedChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: surfaceMetrics.chipRadius,
    borderWidth: 1,
    maxWidth: 210,
  },
  pinnedChipText: {
    fontSize: 12,
    fontFamily: fonts.sansSemiBold,
  },
  errBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 12,
    borderRadius: surfaceMetrics.controlRadius,
    borderWidth: 1,
  },
  errText: {
    flex: 1,
    fontSize: 12.5,
    fontFamily: fonts.sansMedium,
  },
  ctaStack: {
    gap: 10,
    paddingTop: 4,
  },
  backBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 8,
  },
  backBtnText: {
    fontSize: 13,
    fontFamily: fonts.sansSemiBold,
  },
  roadTripCard: {
    borderRadius: surfaceMetrics.controlRadius,
    borderWidth: 1,
    padding: 12,
    gap: 10,
  },
  roadTripHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  roadTripBody: {
    gap: 10,
    paddingTop: 4,
  },
  evChipBtn: {
    minHeight: 42,
    borderRadius: surfaceMetrics.controlRadius,
    borderWidth: 1,
    paddingHorizontal: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  evChipText: {
    fontSize: 12,
    fontFamily: fonts.sansSemiBold,
  },
  roadSummaryBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    padding: 10,
    borderRadius: surfaceMetrics.controlRadius,
    borderWidth: 1,
  },
  roadSummaryText: {
    flex: 1,
    fontSize: 11.5,
    fontFamily: fonts.sansMedium,
    lineHeight: 16,
  },
  originSelectedCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 10,
    borderRadius: surfaceMetrics.controlRadius,
    borderWidth: 1,
  },
  originSelectedTitle: {
    fontSize: 13,
    fontFamily: fonts.sansSemiBold,
  },
  originSelectedSub: {
    fontSize: 11.5,
    fontFamily: fonts.sans,
    lineHeight: 16,
  },
  originResultsBox: {
    borderRadius: surfaceMetrics.controlRadius,
    borderWidth: 1,
    overflow: 'hidden',
  },
  originResultRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 9,
  },
  originResultName: {
    fontSize: 12.5,
    fontFamily: fonts.sansSemiBold,
  },
  originResultAddr: {
    fontSize: 11.5,
    fontFamily: fonts.sans,
    lineHeight: 15,
  },
  prefillBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    padding: 12,
    borderRadius: surfaceMetrics.controlRadius,
    borderWidth: 1,
  },
  prefillTitle: {
    fontSize: 13,
    fontFamily: fonts.sansBold,
  },
  prefillSub: {
    fontSize: 12,
    fontFamily: fonts.sansMedium,
    lineHeight: 17,
  },
  scheduleInputHint: {
    fontSize: 11.5,
    fontFamily: fonts.sans,
    lineHeight: 16,
  },
  scheduleOutputCard: {
    borderRadius: surfaceMetrics.cardRadius,
    borderWidth: 1.5,
    padding: 13,
    gap: 10,
  },
  scheduleLegRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    paddingBottom: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  scheduleLegRowLast: {
    paddingBottom: 0,
    borderBottomWidth: 0,
  },
  scheduleLegBadge: {
    width: 30,
    height: 30,
    borderRadius: surfaceMetrics.chipRadius,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  scheduleLegHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 6,
  },
  scheduleTimeVal: {
    fontSize: 14,
    fontFamily: fonts.monoBold,
  },
  scheduleLegDetail: {
    fontSize: 12,
    fontFamily: fonts.sans,
    lineHeight: 17,
  },
  scheduleHintPill: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 7,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: surfaceMetrics.controlRadius,
    borderWidth: 1,
  },
  scheduleHintText: {
    flex: 1,
    fontSize: 11.5,
    fontFamily: fonts.sansMedium,
    lineHeight: 16,
  },
  scheduleOverrideFoot: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 10,
  },
  scheduleOverrideBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-start',
    paddingVertical: 2,
  },
  scheduleOverrideText: {
    fontSize: 12,
    fontFamily: fonts.sansSemiBold,
  },
  pinWarningStack: {
    gap: 8,
    marginTop: 4,
  },
  pinWarningCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 9,
    borderRadius: surfaceMetrics.controlRadius,
    borderWidth: 1,
  },
  pinWarningTitle: {
    fontSize: 12,
    fontFamily: fonts.sansBold,
    lineHeight: 16,
  },
  pinWarningDetail: {
    fontSize: 11.5,
    fontFamily: fonts.sans,
    lineHeight: 16,
  },
});
