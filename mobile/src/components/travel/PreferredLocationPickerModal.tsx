import { Image } from 'expo-image';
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
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { PosterScrimGradient } from '@/components/travel/PosterScrimGradient';
import { AppIcon } from '@/components/ui/AppIcon';
import { ActionButton } from '@/components/ui/travel-primitives';
import { resolveAssetUrl } from '@/features/plan/api';
import { useTravel } from '@/features/travel/context';
import { useDesktopLayout } from '@/hooks/use-desktop-layout';
import {
  explorePlacesV3,
  formatCompactVnd,
  geocodeV3,
  type Destination,
  type PlaceV3,
} from '@/services/travel-api';
import { useAppTheme } from '@/theme/ThemeProvider';
import { fonts, spacing, surfaceMetrics, type AppIconName } from '@/theme/highland';
import { optimizePreviewImageUrl } from '@/utils/image-url';
import {
  countSelectedByFilter,
  filterSelectedMustVisit,
  matchesPlaceFilter,
  type PlaceFilterTabId,
} from '@/utils/location-picker';
import { analyzePinBalance } from '@/utils/pin-balance';
import { formatPosterMetaLine, formatShortAreaTag } from '@/utils/poster-card';

export type PreferredStaySelection =
  | { mode: 'AI' }
  | { mode: 'CATALOG'; place: PlaceV3 }
  | {
      mode: 'CUSTOM';
      name: string;
      address: string;
      lat?: number;
      lng?: number;
      price_per_night_vnd: number;
    };

export type PreferredLocationResult = {
  stay: PreferredStaySelection;
  mustVisitPlaces: PlaceV3[];
};

const MAX_MUST_VISIT = 10;

const PLACE_FILTER_TABS: { id: PlaceFilterTabId; label: string; icon: AppIconName }[] = [
  { id: 'ALL', label: 'Tất cả', icon: 'compass' },
  { id: 'SIGHTSEEING', label: 'Tham quan', icon: 'camera' },
  { id: 'FOOD', label: 'Ẩm thực', icon: 'food' },
  { id: 'CAFE', label: 'Cà phê', icon: 'coffee' },
  { id: 'SAVED', label: 'Đã lưu', icon: 'heart' },
];

type GeocodeHit = {
  place_id: string;
  name: string;
  address: string;
  lat: number;
  lng: number;
  google_maps_url: string;
};

export function PreferredLocationPickerModal({
  visible,
  destination,
  pickerMode = 'BOTH',
  initialTab = 'STAY',
  initialStay,
  initialMustVisit,
  numDays = 3,
  interests,
  visitDays,
  onConfirm,
  onClose,
}: {
  visible: boolean;
  destination: Destination;
  pickerMode?: 'STAY' | 'PLACES' | 'BOTH';
  initialTab?: 'STAY' | 'PLACES';
  initialStay: PreferredStaySelection;
  initialMustVisit: PlaceV3[];
  numDays?: number;
  interests?: string[];
  visitDays?: Record<string, number>;
  onConfirm: (result: PreferredLocationResult) => void;
  onClose: () => void;
}) {
  const { theme } = useAppTheme();
  const insets = useSafeAreaInsets();
  const { isDesktop } = useDesktopLayout();
  const { savedPlaces } = useTravel();

  const resolvedInitialTab: 'STAY' | 'PLACES' =
    pickerMode === 'STAY' ? 'STAY' : pickerMode === 'PLACES' ? 'PLACES' : initialTab;
  const [tab, setTab] = useState<'STAY' | 'PLACES'>(resolvedInitialTab);
  const activeTab: 'STAY' | 'PLACES' =
    pickerMode === 'STAY' ? 'STAY' : pickerMode === 'PLACES' ? 'PLACES' : tab;

  // Stay state
  const [staySelection, setStaySelection] = useState<PreferredStaySelection>(initialStay);
  const [stayQuery, setStayQuery] = useState('');
  const [stayResults, setStayResults] = useState<PlaceV3[]>([]);
  const [stayGeoHits, setStayGeoHits] = useState<GeocodeHit[]>([]);
  const [stayLoading, setStayLoading] = useState(false);
  const [customExpanded, setCustomExpanded] = useState(false);
  const [customName, setCustomName] = useState('');
  const [customAddress, setCustomAddress] = useState('');
  const [customPrice, setCustomPrice] = useState('650000');

  // Must-visit places state
  const [mustVisit, setMustVisit] = useState<PlaceV3[]>(initialMustVisit);
  const [placeQuery, setPlaceQuery] = useState('');
  const [placeFilter, setPlaceFilter] = useState<(typeof PLACE_FILTER_TABS)[number]['id']>('ALL');
  const [placeResults, setPlaceResults] = useState<PlaceV3[]>([]);
  const [placeLoading, setPlaceLoading] = useState(false);
  const [loadedPlaceKey, setLoadedPlaceKey] = useState('');

  const [prevVisible, setPrevVisible] = useState(false);
  if (visible !== prevVisible) {
    setPrevVisible(visible);
    if (visible) {
      setTab(resolvedInitialTab);
      setStaySelection(initialStay);
      setMustVisit(initialMustVisit);
      setStayQuery('');
      setPlaceQuery('');
      setPlaceFilter('ALL');
      setStayGeoHits([]);
      if (initialStay.mode === 'CUSTOM') {
        setCustomExpanded(true);
        setCustomName(initialStay.name);
        setCustomAddress(initialStay.address);
        setCustomPrice(
          Number.isFinite(initialStay.price_per_night_vnd)
            ? String(Math.max(0, initialStay.price_per_night_vnd))
            : '650000'
        );
      } else {
        setCustomExpanded(false);
        setCustomName('');
        setCustomAddress('');
        setCustomPrice('650000');
      }
    }
  }

  const pinBalanceWarnings = useMemo(
    () =>
      analyzePinBalance({
        places: mustVisit,
        numDays,
        visitDays: visitDays || {},
        interests: interests || [],
      }),
    [mustVisit, numDays, visitDays, interests]
  );

  // Fetch stays (curated + OSM search)
  useEffect(() => {
    if (!visible || activeTab !== 'STAY') return;
    let cancelled = false;
    const trimmed = stayQuery.trim();
    const timer = setTimeout(() => {
      setStayLoading(true);
      const centerLat = destination.center_lat || destination.lat;
      const centerLng = destination.center_lng || destination.lng;
      const catalogReq = explorePlacesV3({
        destination_id: destination.destination_id,
        category: 'STAY',
        q: trimmed || undefined,
        sort: 'rating',
        limit: 300,
      })
        .then(r => r.places)
        .catch(() => [] as PlaceV3[]);

      const geoReq =
        trimmed.length >= 2
          ? geocodeV3(`${trimmed}, ${destination.name}`, centerLat, centerLng)
              .then(r => r.results || [])
              .catch(() => [] as GeocodeHit[])
          : Promise.resolve([] as GeocodeHit[]);

      Promise.all([catalogReq, geoReq])
        .then(([places, geos]) => {
          if (cancelled) return;
          setStayResults(places);
          const existingNames = new Set(places.map(p => p.name.trim().toLowerCase()));
          setStayGeoHits(geos.filter(g => !existingNames.has(g.name.trim().toLowerCase())).slice(0, 5));
        })
        .finally(() => {
          if (!cancelled) setStayLoading(false);
        });
    }, trimmed ? 280 : 0);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [
    visible,
    activeTab,
    stayQuery,
    destination.destination_id,
    destination.name,
    destination.center_lat,
    destination.center_lng,
    destination.lat,
    destination.lng,
  ]);

  const placeFetchKey = `${destination.destination_id}|${placeQuery.trim()}`;
  const isPlaceListLoading =
    activeTab === 'PLACES' &&
    placeFilter !== 'SAVED' &&
    (placeLoading || loadedPlaceKey !== placeFetchKey);

  // Fetch all must-visit candidate places once per destination/search query; filter tabs instantaneously in-memory
  useEffect(() => {
    if (!visible || activeTab !== 'PLACES') return;
    let cancelled = false;
    const trimmed = placeQuery.trim();
    const reqKey = placeFetchKey;
    const timer = setTimeout(() => {
      setPlaceLoading(true);
      explorePlacesV3({
        destination_id: destination.destination_id,
        q: trimmed || undefined,
        include_en_route: false,
        sort: 'rating',
        limit: 1000,
      })
        .then(res => {
          if (cancelled) return;
          setPlaceResults(res.places.filter(p => p.category !== 'STAY' && p.category !== 'UTILITY'));
          setLoadedPlaceKey(reqKey);
        })
        .catch(() => {
          if (!cancelled) {
            setPlaceResults([]);
            setLoadedPlaceKey(reqKey);
          }
        })
        .finally(() => {
          if (!cancelled) setPlaceLoading(false);
        });
    }, trimmed ? 260 : 0);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [visible, activeTab, placeQuery, destination.destination_id, placeFetchKey]);

  // Pair stays into balanced 2-column rows for a crisp visual grid across all screen widths
  const stayGridRows = useMemo(() => {
    const rows: [PlaceV3, PlaceV3 | null][] = [];
    for (let i = 0; i < stayResults.length; i += 2) {
      rows.push([stayResults[i], stayResults[i + 1] ?? null]);
    }
    return rows;
  }, [stayResults]);

  const savedForDestination = useMemo(() => {
    const q = placeQuery.trim().toLowerCase();
    return savedPlaces
      .map(s => s.place)
      .filter((p): p is PlaceV3 => Boolean(p && p.destination_id === destination.destination_id && p.category !== 'STAY'))
      .filter(p => !q || p.name.toLowerCase().includes(q) || (p.address || '').toLowerCase().includes(q));
  }, [savedPlaces, destination.destination_id, placeQuery]);

  const savedPlaceIds = useMemo(
    () =>
      new Set(
        savedPlaces
          .map(s => s.place)
          .filter((p): p is PlaceV3 => Boolean(p && p.destination_id === destination.destination_id && p.category !== 'STAY'))
          .map(p => p.place_id)
      ),
    [savedPlaces, destination.destination_id]
  );

  const selectedCounts = useMemo(
    () => countSelectedByFilter(mustVisit, savedPlaceIds),
    [mustVisit, savedPlaceIds]
  );

  const filteredSelectedMustVisit = useMemo(
    () => filterSelectedMustVisit(mustVisit, placeFilter, savedPlaceIds),
    [mustVisit, placeFilter, savedPlaceIds]
  );

  const activeFilterLabel =
    PLACE_FILTER_TABS.find(ft => ft.id === placeFilter)?.label || 'Tất cả';

  const displayedPlaces = useMemo(
    () =>
      placeFilter === 'SAVED'
        ? savedForDestination
        : placeResults.filter(p => matchesPlaceFilter(p, placeFilter, savedPlaceIds)),
    [placeFilter, savedForDestination, placeResults, savedPlaceIds]
  );
  const mustVisitIds = useMemo(() => new Set(mustVisit.map(p => p.place_id)), [mustVisit]);

  function toggleMustVisit(place: PlaceV3) {
    setMustVisit(prev => {
      if (prev.some(p => p.place_id === place.place_id)) {
        return prev.filter(p => p.place_id !== place.place_id);
      }
      if (prev.length >= MAX_MUST_VISIT) return prev;
      return [...prev, place];
    });
  }

  function parseStayPriceInput(raw: string): number {
    const digits = raw.replace(/[^\d]/g, '');
    if (!digits) return 650_000;
    return Math.max(0, Number(digits));
  }

  function applyCustomStay() {
    if (!customName.trim()) return;
    const parsedPrice = parseStayPriceInput(customPrice);
    setStaySelection({
      mode: 'CUSTOM',
      name: customName.trim(),
      address: customAddress.trim() || destination.name,
      price_per_night_vnd: parsedPrice,
    });
    setCustomExpanded(false);
  }

  function handleConfirm() {
    let finalStay = staySelection;
    if (customExpanded && customName.trim()) {
      const parsedPrice = parseStayPriceInput(customPrice);
      finalStay = {
        mode: 'CUSTOM',
        name: customName.trim(),
        address: customAddress.trim() || destination.name,
        price_per_night_vnd: parsedPrice,
      };
    }
    onConfirm({
      stay: finalStay,
      mustVisitPlaces: mustVisit,
    });
    onClose();
  }

  const headerTitle =
    pickerMode === 'STAY'
      ? 'Chọn nơi lưu trú'
      : pickerMode === 'PLACES'
        ? 'Chọn điểm muốn ghé'
        : 'Chọn địa điểm mong muốn';

  const headerSubtitle =
    pickerMode === 'STAY'
      ? `${destination.name} · Tìm khách sạn, homestay hoặc khu vực lưu trú`
      : pickerMode === 'PLACES'
        ? `${destination.name} · Chọn tối đa ${MAX_MUST_VISIT} điểm tham quan, quán ăn, cà phê ưu tiên`
        : `${destination.name} · Tìm nơi lưu trú hoặc điểm nhất định muốn ghé`;

  const confirmButtonLabel =
    pickerMode === 'STAY'
      ? 'Xác nhận lưu trú'
      : pickerMode === 'PLACES'
        ? 'Xác nhận điểm ghé'
        : 'Xác nhận';

  function renderStayGridCard(st: PlaceV3) {
    const selected = staySelection.mode === 'CATALOG' && staySelection.place.place_id === st.place_id;
    const imgUri = optimizePreviewImageUrl(resolveAssetUrl(st.image_url), {
      isDesktop,
      variant: 'card',
    });
    const areaTag = formatShortAreaTag(st.area, st.address, destination.name);
    const priceLabel = st.price_min_vnd > 0 ? `${formatCompactVnd(st.price_min_vnd)}/đêm` : 'Giá linh hoạt';
    const metaLine = formatPosterMetaLine({ rating: st.rating, priceLabel });

    return (
      <Pressable
        key={st.place_id}
        testID="hover-zoom-card"
        onPress={() => {
          setStaySelection({ mode: 'CATALOG', place: st });
          setCustomExpanded(false);
        }}
        accessibilityRole="button"
        accessibilityState={{ selected }}
        accessibilityLabel={`${st.name}, ${st.price_min_vnd > 0 ? `${formatCompactVnd(st.price_min_vnd)} một đêm` : 'giá linh hoạt'}`}
        style={({ pressed }) => [
          styles.stayGridCard,
          {
            backgroundColor: theme.paletteNavy,
            borderColor: selected ? theme.paletteNavy : theme.border,
            borderWidth: selected ? 2.5 : 1,
            opacity: pressed ? 0.93 : 1,
          },
        ]}
      >
        {imgUri ? (
          <View testID="hover-zoom-media" style={StyleSheet.absoluteFill} pointerEvents="none">
            <Image
              source={{ uri: imgUri }}
              contentFit="cover"
              contentPosition="center"
              transition={200}
              style={StyleSheet.absoluteFill}
            />
          </View>
        ) : (
          <View style={[StyleSheet.absoluteFill, styles.stayFallback, { backgroundColor: theme.paletteMist }]}>
            <AppIcon name="home" size={32} color={theme.paletteNavy} weight="fill" />
          </View>
        )}

        <PosterScrimGradient id={`stay-${st.place_id}`} />

        {/* Top Row: Crisp White Rating Pill + Selection Circle */}
        <View style={styles.stayTopRow} pointerEvents="none">
          <View style={styles.ratingOverlayBadge}>
            <AppIcon name="home" size={11} color={theme.paletteNavy} weight="fill" />
            <Text style={[styles.ratingOverlayText, { color: theme.paletteNavy }]}>
              {st.rating > 0 ? `${st.rating.toFixed(1)} ★` : 'Lưu trú'}
            </Text>
          </View>

          <View
            style={[
              styles.selectOverlayBadge,
              selected
                ? { backgroundColor: theme.paletteNavy, borderColor: '#FFFFFF' }
                : { backgroundColor: '#FFFFFF', borderColor: theme.paletteSky },
            ]}
          >
            {selected && <AppIcon name="check" size={13} color="#FFFFFF" weight="bold" />}
          </View>
        </View>

        <View style={styles.stayPosterBottom} pointerEvents="none">
          <View style={styles.stayAreaChip}>
            <Text numberOfLines={1} style={styles.stayAreaChipText}>
              {areaTag}
            </Text>
          </View>
          <Text numberOfLines={2} style={styles.stayGridTitle}>
            {st.name}
          </Text>
          <Text numberOfLines={1} style={styles.stayGridPrice}>
            {metaLine || priceLabel}
          </Text>
        </View>
      </Pressable>
    );
  }

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={[styles.backdrop, { backgroundColor: theme.scrim }]}>
        <View
          style={[
            styles.sheet,
            {
              backgroundColor: theme.bg,
              borderColor: theme.border,
              marginTop: Math.max(insets.top + 12, 32),
              maxWidth: isDesktop ? 820 : 660,
            },
          ]}
        >
          <View style={[styles.handle, { backgroundColor: theme.borderStrong }]} />

          {/* Header */}
          <View style={styles.header}>
            <View style={{ flex: 1 }}>
              <Text accessibilityRole="header" style={[styles.title, { color: theme.ink }]}>
                {headerTitle}
              </Text>
              <Text style={[styles.subtitle, { color: theme.muted }]} numberOfLines={1}>
                {headerSubtitle}
              </Text>
            </View>
            <Pressable
              onPress={onClose}
              accessibilityRole="button"
              accessibilityLabel={`Đóng ${headerTitle.toLowerCase()}`}
              style={[styles.closeBtn, { backgroundColor: theme.surface, borderColor: theme.border }]}
            >
              <AppIcon name="close" size={18} color={theme.ink} weight="bold" />
            </Pressable>
          </View>

          {/* Two-Tab Switcher (only shown when explicitly opened in unified BOTH mode) */}
          {pickerMode === 'BOTH' && (
            <View style={[styles.segmentBar, { backgroundColor: theme.surfaceMuted, borderColor: theme.border }]}>
              <Pressable
                onPress={() => setTab('STAY')}
                style={[
                  styles.segmentBtn,
                  activeTab === 'STAY' && { backgroundColor: theme.surface, borderColor: theme.border },
                ]}
              >
                <AppIcon
                  name="home"
                  size={15}
                  color={activeTab === 'STAY' ? theme.primary : theme.muted}
                  weight={activeTab === 'STAY' ? 'duotone' : 'regular'}
                />
                <Text style={[styles.segmentText, { color: activeTab === 'STAY' ? theme.primary : theme.muted }]}>
                  Nơi lưu trú / Khu vực
                </Text>
              </Pressable>
              <Pressable
                onPress={() => setTab('PLACES')}
                style={[
                  styles.segmentBtn,
                  activeTab === 'PLACES' && { backgroundColor: theme.surface, borderColor: theme.border },
                ]}
              >
                <AppIcon
                  name="pin"
                  size={15}
                  color={activeTab === 'PLACES' ? theme.primary : theme.muted}
                  weight={activeTab === 'PLACES' ? 'duotone' : 'regular'}
                />
                <Text style={[styles.segmentText, { color: activeTab === 'PLACES' ? theme.primary : theme.muted }]}>
                  Điểm muốn ghé {mustVisit.length > 0 ? `(${mustVisit.length})` : ''}
                </Text>
              </Pressable>
            </View>
          )}

          {activeTab === 'STAY' ? (
            <>
              {/* Search Stay / Area */}
              <View style={[styles.searchBox, { backgroundColor: theme.surface, borderColor: theme.border }]}>
                <AppIcon name="search" size={18} color={theme.muted} weight="duotone" />
                <TextInput
                  value={stayQuery}
                  onChangeText={setStayQuery}
                  placeholder={`Tìm khách sạn, homestay, khu vực tại ${destination.name}...`}
                  placeholderTextColor={theme.muted}
                  style={[styles.searchInput, { color: theme.ink }]}
                />
                {stayLoading ? (
                  <ActivityIndicator size="small" color={theme.primary} />
                ) : stayQuery ? (
                  <Pressable onPress={() => setStayQuery('')} hitSlop={8}>
                    <AppIcon name="close" size={16} color={theme.muted} weight="bold" />
                  </Pressable>
                ) : null}
              </View>

              <ScrollView
                style={styles.mainScroll}
                showsVerticalScrollIndicator={false}
                contentContainerStyle={styles.listContent}
              >
                {/* AI Auto Stay Option */}
                <Pressable
                  onPress={() => {
                    setStaySelection({ mode: 'AI' });
                    setCustomExpanded(false);
                  }}
                  style={[
                    styles.cardRow,
                    {
                      backgroundColor: staySelection.mode === 'AI' ? theme.primarySoft : theme.surface,
                      borderColor: staySelection.mode === 'AI' ? theme.primary : theme.border,
                    },
                  ]}
                >
                  <View style={[styles.iconCircle, { backgroundColor: theme.primarySoft }]}>
                    <AppIcon name="sparkle" size={18} color={theme.primary} weight="duotone" />
                  </View>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={[styles.rowTitle, { color: theme.ink }]}>AI tự chọn nơi lưu trú phù hợp</Text>
                    <Text style={[styles.rowSub, { color: theme.muted }]}>
                      Tự động chọn khách sạn / homestay đánh giá cao và cân đối theo ngân sách của bạn
                    </Text>
                  </View>
                  {staySelection.mode === 'AI' && (
                    <AppIcon name="checkCircle" size={20} color={theme.primary} weight="fill" />
                  )}
                </Pressable>

                {/* Manual / Custom Stay Accordion */}
                <View
                  style={[
                    styles.customBox,
                    {
                      backgroundColor: theme.surface,
                      borderColor:
                        customExpanded || staySelection.mode === 'CUSTOM' ? theme.primary : theme.border,
                    },
                  ]}
                >
                  <Pressable onPress={() => setCustomExpanded(v => !v)} style={styles.customHeader}>
                    <View style={[styles.iconCircle, { backgroundColor: theme.surfaceMuted }]}>
                      <AppIcon name="pencil" size={16} color={theme.primary} weight="duotone" />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.rowTitle, { color: theme.ink }]}>
                        {staySelection.mode === 'CUSTOM'
                          ? staySelection.name
                          : 'Nhập tên / địa chỉ chỗ ở bạn muốn'}
                      </Text>
                      <Text style={[styles.rowSub, { color: theme.muted }]} numberOfLines={1}>
                        {staySelection.mode === 'CUSTOM'
                          ? `${staySelection.address} · ${formatCompactVnd(staySelection.price_per_night_vnd, '0 VND')}/đêm`
                          : 'Dùng khi bạn đã đặt phòng hoặc muốn nhập một địa điểm riêng'}
                      </Text>
                    </View>
                    <AppIcon
                      name={customExpanded ? 'caretUp' : 'caretDown'}
                      size={16}
                      color={theme.muted}
                      weight="bold"
                    />
                  </Pressable>

                  {customExpanded && (
                    <View style={styles.customFields}>
                      <TextInput
                        value={customName}
                        onChangeText={setCustomName}
                        placeholder="Tên khách sạn / Homestay / Khu vực *"
                        placeholderTextColor={theme.muted}
                        style={[
                          styles.fieldInput,
                          { backgroundColor: theme.bg, borderColor: theme.border, color: theme.ink },
                        ]}
                      />
                      <View style={styles.twoCol}>
                        <TextInput
                          value={customAddress}
                          onChangeText={setCustomAddress}
                          placeholder="Địa chỉ (không bắt buộc)"
                          placeholderTextColor={theme.muted}
                          style={[
                            styles.fieldInput,
                            { flex: 1.4, backgroundColor: theme.bg, borderColor: theme.border, color: theme.ink },
                          ]}
                        />
                        <TextInput
                          value={customPrice}
                          onChangeText={setCustomPrice}
                          keyboardType="numeric"
                          placeholder="Giá/đêm (VNĐ)"
                          placeholderTextColor={theme.muted}
                          style={[
                            styles.fieldInput,
                            { flex: 1, backgroundColor: theme.bg, borderColor: theme.border, color: theme.ink },
                          ]}
                        />
                      </View>
                      <ActionButton
                        label="Áp dụng địa điểm này"
                        icon="check"
                        variant="secondary"
                        disabled={!customName.trim()}
                        onPress={applyCustomStay}
                      />
                    </View>
                  )}
                </View>

                {/* Visual 2-Column Image Grid for Accommodation Suggestions */}
                {stayResults.length > 0 && (
                  <View style={styles.gridSection}>
                    <Text style={[styles.sectionHeading, { color: theme.muted }]}>
                      GỢI Ý LƯU TRÚ TẠI {destination.name.toUpperCase()} ({stayResults.length})
                    </Text>
                    {stayGridRows.map(([left, right]) => (
                      <View key={left.place_id} style={styles.stayGridRow}>
                        {renderStayGridCard(left)}
                        {right ? renderStayGridCard(right) : <View style={styles.stayGridSpacer} />}
                      </View>
                    ))}
                  </View>
                )}

                {/* Live Geocode Results (any hotel/area on map) */}
                {stayGeoHits.length > 0 && (
                  <>
                    <Text style={[styles.sectionHeading, { color: theme.muted }]}>
                      KẾT QUẢ TÌM KIẾM BẢN ĐỒ (OPENSTREETMAP)
                    </Text>
                    {stayGeoHits.map(hit => {
                      const selected =
                        staySelection.mode === 'CUSTOM' &&
                        staySelection.name === hit.name &&
                        staySelection.lat === hit.lat;
                      return (
                        <Pressable
                          key={hit.place_id}
                          onPress={() => {
                            setStaySelection({
                              mode: 'CUSTOM',
                              name: hit.name,
                              address: hit.address || destination.name,
                              lat: hit.lat,
                              lng: hit.lng,
                              price_per_night_vnd: 650_000,
                            });
                            setCustomExpanded(false);
                          }}
                          style={[
                            styles.cardRow,
                            {
                              backgroundColor: selected ? theme.primarySoft : theme.surface,
                              borderColor: selected ? theme.primary : theme.border,
                            },
                          ]}
                        >
                          <View style={[styles.iconCircle, { backgroundColor: theme.surfaceMuted }]}>
                            <AppIcon name="pin" size={17} color={theme.primary} weight="duotone" />
                          </View>
                          <View style={{ flex: 1, gap: 2 }}>
                            <Text numberOfLines={1} style={[styles.rowTitle, { color: theme.ink }]}>
                              {hit.name}
                            </Text>
                            <Text numberOfLines={1} style={[styles.rowSub, { color: theme.muted }]}>
                              {hit.address || destination.name}
                            </Text>
                          </View>
                          {selected ? (
                            <AppIcon name="checkCircle" size={20} color={theme.primary} weight="fill" />
                          ) : (
                            <AppIcon name="plusCircle" size={20} color={theme.muted} weight="regular" />
                          )}
                        </Pressable>
                      );
                    })}
                  </>
                )}

                {!stayLoading && stayResults.length === 0 && stayGeoHits.length === 0 && !!stayQuery.trim() && (
                  <Text style={[styles.emptyHint, { color: theme.muted }]}>
                    Chưa tìm thấy &ldquo;{stayQuery.trim()}&rdquo; trong danh sách. Bạn có thể bấm mục nhập thủ công phía trên để thêm trực tiếp.
                  </Text>
                )}
              </ScrollView>
            </>
          ) : (
            <>
              {/* Search Must-Visit Places */}
              <View style={[styles.searchBox, { backgroundColor: theme.surface, borderColor: theme.border }]}>
                <AppIcon name="search" size={18} color={theme.muted} weight="duotone" />
                <TextInput
                  value={placeQuery}
                  onChangeText={setPlaceQuery}
                  placeholder={`Tìm điểm tham quan, quán ăn, cà phê tại ${destination.name}...`}
                  placeholderTextColor={theme.muted}
                  style={[styles.searchInput, { color: theme.ink }]}
                />
                {isPlaceListLoading ? (
                  <ActivityIndicator size="small" color={theme.primary} />
                ) : placeQuery ? (
                  <Pressable onPress={() => setPlaceQuery('')} hitSlop={8}>
                    <AppIcon name="close" size={16} color={theme.muted} weight="bold" />
                  </Pressable>
                ) : null}
              </View>

              {/* Non-collapsing Category Filter Bar (fixes vertical squishing/clipping on native & web) */}
              <View style={styles.filterBarWrap}>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  style={styles.horizontalStrip}
                  contentContainerStyle={styles.filterRow}
                >
                  {PLACE_FILTER_TABS.map(ft => {
                    const active = placeFilter === ft.id;
                    const count = selectedCounts[ft.id];
                    const chipBg = active ? theme.primary : theme.surface;
                    const chipBorder = active ? theme.primary : theme.border;
                    const chipFg = active ? theme.onPrimary : theme.ink;
                    const chipIconFg = active ? theme.onPrimary : theme.muted;
                    return (
                      <Pressable
                        key={`${ft.id}-${active ? 'on' : 'off'}`}
                        onPress={() => setPlaceFilter(ft.id)}
                        accessibilityRole="button"
                        accessibilityState={{ selected: active }}
                        style={[
                          styles.filterChip,
                          {
                            backgroundColor: chipBg,
                            borderColor: chipBorder,
                          },
                        ]}
                      >
                        <AppIcon
                          name={ft.icon}
                          size={14}
                          color={chipIconFg}
                          weight={active ? 'fill' : 'regular'}
                        />
                        <Text
                          numberOfLines={1}
                          style={[styles.filterText, { color: chipFg }]}
                        >
                          {count > 0 ? `${ft.label} (${count})` : ft.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </ScrollView>
              </View>

              {/* Category-Scoped Selected Must-Visit Pills */}
              {mustVisit.length > 0 && (
                <View style={[styles.selectedSection, { borderBottomColor: theme.border }]}>
                  {filteredSelectedMustVisit.length > 0 ? (
                    <>
                      <Text style={[styles.selectedCaption, { color: theme.muted }]}>
                        {placeFilter === 'ALL'
                          ? `Đã chọn (${mustVisit.length}/${MAX_MUST_VISIT}) · Chạm để bỏ chọn`
                          : `Đã chọn trong ${activeFilterLabel} (${filteredSelectedMustVisit.length}/${mustVisit.length}) · Chạm để bỏ chọn`}
                      </Text>
                      <View style={styles.selectedBarWrap}>
                        <ScrollView
                          horizontal
                          showsHorizontalScrollIndicator={false}
                          style={styles.horizontalStrip}
                          contentContainerStyle={styles.selectedStrip}
                        >
                          {filteredSelectedMustVisit.map(p => (
                            <Pressable
                              key={p.place_id}
                              onPress={() => toggleMustVisit(p)}
                              accessibilityRole="button"
                              accessibilityLabel={`Bỏ chọn ${p.name}`}
                              style={[
                                styles.selectedPill,
                                { backgroundColor: theme.primarySoft, borderColor: theme.primary },
                              ]}
                            >
                              <Text numberOfLines={1} style={[styles.selectedPillText, { color: theme.primary }]}>
                                {p.name}
                              </Text>
                              <AppIcon name="close" size={12} color={theme.primary} weight="bold" />
                            </Pressable>
                          ))}
                        </ScrollView>
                      </View>
                    </>
                  ) : (
                    <Text style={[styles.selectedEmptyCatHint, { color: theme.muted }]}>
                      Chưa chọn điểm nào trong mục {activeFilterLabel} (đang chọn {mustVisit.length} điểm ở mục khác).
                    </Text>
                  )}

                  {pinBalanceWarnings.length > 0 && (
                    <View style={styles.pinWarningStack}>
                      {pinBalanceWarnings.map(w => {
                        const isHigh = w.severity === 'HIGH';
                        return (
                          <View
                            key={w.code}
                            style={[
                              styles.pinWarningBox,
                              {
                                backgroundColor: isHigh ? theme.dangerSoft : theme.warningSoft,
                                borderColor: isHigh ? theme.dangerBorder : theme.warningBorder,
                              },
                            ]}
                          >
                            <AppIcon
                              name="warning"
                              size={14}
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
              )}

              <ScrollView
                style={styles.mainScroll}
                showsVerticalScrollIndicator={false}
                contentContainerStyle={styles.listContent}
              >
                {isPlaceListLoading && displayedPlaces.length === 0 ? (
                  <View style={styles.listLoadingWrap}>
                    <ActivityIndicator size="small" color={theme.primary} />
                    <Text style={[styles.emptyHint, { color: theme.muted, paddingVertical: 8 }]}>
                      Đang tải địa điểm {activeFilterLabel.toLowerCase()}...
                    </Text>
                  </View>
                ) : (
                  displayedPlaces.map(place => {
                  const picked = mustVisitIds.has(place.place_id);
                  const reachedLimit = !picked && mustVisit.length >= MAX_MUST_VISIT;
                  const imgUri = optimizePreviewImageUrl(resolveAssetUrl(place.image_url), {
                    isDesktop,
                    variant: 'thumb',
                  });
                  return (
                    <Pressable
                      key={place.place_id}
                      testID="hover-zoom-card"
                      disabled={reachedLimit}
                      onPress={() => toggleMustVisit(place)}
                      style={[
                        styles.cardRow,
                        {
                          backgroundColor: picked ? theme.primarySoft : theme.surface,
                          borderColor: picked ? theme.primary : theme.border,
                          opacity: reachedLimit ? 0.5 : 1,
                        },
                      ]}
                    >
                      <View
                        style={[
                          styles.placeThumb,
                          isDesktop && styles.placeThumbDesktop,
                          { backgroundColor: theme.surfaceMuted },
                        ]}
                      >
                        {imgUri ? (
                          <View testID="hover-zoom-media" style={StyleSheet.absoluteFill} pointerEvents="none">
                            <Image
                              source={{ uri: imgUri }}
                              contentFit="cover"
                              contentPosition="center"
                              transition={180}
                              style={StyleSheet.absoluteFill}
                            />
                          </View>
                        ) : (
                          <AppIcon
                            name={
                              place.category === 'FOOD'
                                ? 'food'
                                : place.category === 'CAFE'
                                  ? 'coffee'
                                  : 'camera'
                            }
                            size={19}
                            color={theme.primary}
                            weight="duotone"
                          />
                        )}
                      </View>
                      <View style={{ flex: 1, gap: 2 }}>
                        <Text numberOfLines={1} style={[styles.rowTitle, { color: theme.ink }]}>
                          {place.name}
                        </Text>
                        <Text numberOfLines={1} style={[styles.rowSub, { color: theme.muted }]}>
                          {place.address || destination.name}
                        </Text>
                        <Text style={[styles.priceMeta, { color: theme.muted }]}>
                          ★ {place.rating.toFixed(1)}
                          {place.price_min_vnd > 0 ? ` · từ ${formatCompactVnd(place.price_min_vnd)}` : ' · Miễn phí'}
                        </Text>
                      </View>
                      <AppIcon
                        name={picked ? 'checkCircle' : 'plusCircle'}
                        size={21}
                        color={picked ? theme.primary : theme.muted}
                        weight={picked ? 'fill' : 'regular'}
                      />
                    </Pressable>
                  );
                })
                )}

                {!isPlaceListLoading && displayedPlaces.length === 0 && (
                  <Text style={[styles.emptyHint, { color: theme.muted }]}>
                    {placeFilter === 'SAVED'
                      ? `Bạn chưa lưu địa điểm nào tại ${destination.name}.`
                      : 'Không tìm thấy địa điểm phù hợp. Thử từ khóa khác nhé!'}
                  </Text>
                )}
              </ScrollView>
            </>
          )}

          {/* Sticky Footer */}
          <View
            style={[
              styles.footer,
              {
                borderTopColor: theme.border,
                paddingBottom: Math.max(insets.bottom, 14),
              },
            ]}
          >
            <View style={{ flex: 1, gap: 2 }}>
              {pickerMode === 'STAY' ? (
                <>
                  <Text numberOfLines={1} style={[styles.footerTitle, { color: theme.ink }]}>
                    {staySelection.mode === 'AI'
                      ? 'Lưu trú: AI tự chọn'
                      : staySelection.mode === 'CATALOG'
                        ? staySelection.place.name
                        : staySelection.name}
                  </Text>
                  <Text style={[styles.footerSub, { color: theme.muted }]}>
                    {staySelection.mode === 'AI'
                      ? 'AI tự chọn nơi lưu trú phù hợp ngân sách'
                      : 'Nơi lưu trú sẽ được cố định cho chuyến đi'}
                  </Text>
                </>
              ) : pickerMode === 'PLACES' ? (
                <>
                  <Text numberOfLines={1} style={[styles.footerTitle, { color: theme.ink }]}>
                    {mustVisit.length > 0
                      ? `Đã chọn ${mustVisit.length}/${MAX_MUST_VISIT} điểm muốn ghé`
                      : 'Chưa chọn điểm ưu tiên'}
                  </Text>
                  <Text style={[styles.footerSub, { color: theme.muted }]}>
                    {mustVisit.length > 0
                      ? 'AI sẽ ưu tiên xếp đủ tất cả địa điểm bạn đã chọn'
                      : 'Hoặc để trống để AI tự gợi ý tuyến hợp lý nhất'}
                  </Text>
                </>
              ) : (
                <>
                  <Text numberOfLines={1} style={[styles.footerTitle, { color: theme.ink }]}>
                    {staySelection.mode === 'AI'
                      ? 'Lưu trú: AI tự chọn'
                      : `Lưu trú: ${staySelection.mode === 'CATALOG' ? staySelection.place.name : staySelection.name}`}
                  </Text>
                  <Text style={[styles.footerSub, { color: theme.muted }]}>
                    {mustVisit.length > 0
                      ? `${mustVisit.length} địa điểm ưu tiên ghé thăm`
                      : 'Chưa ghim điểm tham quan riêng (AI tự chọn tối ưu)'}
                  </Text>
                </>
              )}
            </View>
            <Pressable onPress={handleConfirm} style={[styles.confirmBtn, { backgroundColor: theme.primary }]}>
              <Text style={[styles.confirmBtnText, { color: theme.onPrimary }]}>{confirmButtonLabel}</Text>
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
    borderTopWidth: 1,
    paddingHorizontal: spacing.md,
    paddingTop: 10,
    width: '100%',
    maxWidth: 660,
    alignSelf: 'center',
    gap: 10,
  },
  handle: {
    width: 42,
    height: 4,
    borderRadius: 2,
    alignSelf: 'center',
    flexShrink: 0,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    flexShrink: 0,
  },
  title: {
    fontSize: 19,
    fontFamily: fonts.sansBold,
    letterSpacing: -0.3,
  },
  subtitle: {
    fontSize: 12,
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
  segmentBar: {
    flexDirection: 'row',
    padding: 3,
    borderRadius: surfaceMetrics.controlRadius,
    borderWidth: 1,
    gap: 3,
    flexShrink: 0,
  },
  segmentBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 9,
    borderRadius: surfaceMetrics.chipRadius,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  segmentText: {
    fontSize: 12.5,
    fontFamily: fonts.sansBold,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderRadius: surfaceMetrics.controlRadius,
    paddingHorizontal: 12,
    minHeight: surfaceMetrics.inputHeight,
    flexShrink: 0,
  },
  searchInput: {
    flex: 1,
    fontSize: 13.5,
    fontFamily: fonts.sans,
    paddingVertical: 8,
  },
  filterBarWrap: {
    flexShrink: 0,
    minHeight: 40,
    justifyContent: 'center',
  },
  selectedSection: {
    flexShrink: 0,
    gap: 6,
    paddingBottom: 10,
    marginBottom: 2,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  selectedCaption: {
    fontSize: 11.5,
    fontFamily: fonts.sansSemiBold,
  },
  selectedEmptyCatHint: {
    fontSize: 12,
    fontFamily: fonts.sans,
    paddingVertical: 2,
  },
  selectedBarWrap: {
    flexShrink: 0,
    minHeight: 38,
    justifyContent: 'center',
  },
  horizontalStrip: {
    flexGrow: 0,
    flexShrink: 0,
  },
  filterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 2,
    paddingRight: 8,
  },
  filterChip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    height: 34,
    paddingHorizontal: 12,
    borderRadius: surfaceMetrics.chipRadius,
    borderWidth: 1,
    flexShrink: 0,
  },
  filterText: {
    fontSize: 12.5,
    fontFamily: fonts.sansSemiBold,
    includeFontPadding: false,
  },
  selectedStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 2,
    paddingRight: 8,
  },
  selectedPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: surfaceMetrics.chipHeight,
    paddingHorizontal: 10,
    borderRadius: surfaceMetrics.chipRadius,
    borderWidth: 1,
    maxWidth: 200,
    flexShrink: 0,
  },
  selectedPillText: {
    fontSize: 12,
    fontFamily: fonts.sansSemiBold,
  },
  mainScroll: {
    flex: 1,
  },
  listContent: {
    gap: 10,
    paddingBottom: 20,
  },
  listLoadingWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 28,
    gap: 6,
  },
  sectionHeading: {
    fontSize: 11,
    fontFamily: fonts.monoBold,
    letterSpacing: 0.4,
    marginTop: 4,
  },
  gridSection: {
    gap: 10,
  },
  stayGridRow: {
    flexDirection: 'row',
    gap: 10,
  },
  stayGridSpacer: {
    flex: 1,
  },
  stayGridCard: {
    flex: 1,
    aspectRatio: 4 / 5,
    borderRadius: surfaceMetrics.cardRadius,
    overflow: 'hidden',
    position: 'relative',
  },
  stayFallback: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  stayTopRow: {
    position: 'absolute',
    top: 10,
    left: 10,
    right: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
    zIndex: 2,
  },
  ratingOverlayBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    height: 24,
    paddingHorizontal: 8,
    borderRadius: 8,
    backgroundColor: '#FFFFFF',
  },
  ratingOverlayText: {
    fontSize: 10.5,
    fontFamily: fonts.sansExtraBold,
    includeFontPadding: false,
  },
  selectOverlayBadge: {
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stayPosterBottom: {
    position: 'absolute',
    left: 10,
    right: 10,
    bottom: 10,
    gap: 5,
    zIndex: 2,
  },
  stayAreaChip: {
    alignSelf: 'flex-start',
    height: 20,
    paddingHorizontal: 7,
    borderRadius: 6,
    backgroundColor: 'rgba(239, 243, 255, 0.92)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  stayAreaChipText: {
    fontSize: 10.5,
    fontFamily: fonts.sansBold,
    color: '#072549',
    includeFontPadding: false,
  },
  stayGridTitle: {
    color: '#FFFFFF',
    fontSize: 14.5,
    fontFamily: fonts.sansExtraBold,
    lineHeight: 19,
  },
  stayGridPrice: {
    color: 'rgba(239, 243, 255, 0.92)',
    fontSize: 11.5,
    fontFamily: fonts.sansSemiBold,
    includeFontPadding: false,
  },
  cardRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: surfaceMetrics.cardRadius,
    borderWidth: 1,
  },
  iconCircle: {
    width: 38,
    height: 38,
    borderRadius: surfaceMetrics.controlRadius,
    alignItems: 'center',
    justifyContent: 'center',
  },
  placeThumb: {
    width: 52,
    height: 52,
    borderRadius: surfaceMetrics.controlRadius,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  placeThumbDesktop: {
    width: 96,
    height: 58,
  },
  rowTitle: {
    fontSize: 14,
    fontFamily: fonts.sansBold,
  },
  rowSub: {
    fontSize: 12,
    fontFamily: fonts.sans,
  },
  priceMeta: {
    fontSize: 11.5,
    fontFamily: fonts.monoBold,
    marginTop: 1,
  },
  customBox: {
    borderRadius: surfaceMetrics.cardRadius,
    borderWidth: 1,
    padding: 12,
    gap: 10,
  },
  customHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  customFields: {
    gap: 8,
    paddingTop: 4,
  },
  fieldInput: {
    minHeight: surfaceMetrics.inputHeight,
    borderRadius: surfaceMetrics.controlRadius,
    borderWidth: 1,
    paddingHorizontal: 12,
    fontSize: 13.5,
    fontFamily: fonts.sans,
  },
  twoCol: {
    flexDirection: 'row',
    gap: 8,
  },
  emptyHint: {
    fontSize: 13,
    fontFamily: fonts.sans,
    textAlign: 'center',
    paddingVertical: 24,
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderTopWidth: 1,
    paddingTop: 12,
    flexShrink: 0,
  },
  footerTitle: {
    fontSize: 13,
    fontFamily: fonts.sansBold,
  },
  footerSub: {
    fontSize: 11.5,
    fontFamily: fonts.sans,
  },
  confirmBtn: {
    paddingHorizontal: 18,
    paddingVertical: 11,
    borderRadius: surfaceMetrics.controlRadius,
    minHeight: surfaceMetrics.inputHeight,
    justifyContent: 'center',
    alignItems: 'center',
  },
  confirmBtnText: {
    fontSize: 14,
    fontFamily: fonts.sansBold,
  },
  pinWarningStack: {
    gap: 6,
    marginTop: 8,
  },
  pinWarningBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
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
