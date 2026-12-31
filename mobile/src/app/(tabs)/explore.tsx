import { router, useIsFocused, useLocalSearchParams, type RelativePathString } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { LiveJourneyMap } from '@/components/map/LiveJourneyMap';
import type { MapRenderMarker } from '@/components/map/leaflet-html';
import { AddToTripSheet } from '@/components/travel/AddToTripSheet';
import { DestinationPickerModal } from '@/components/travel/DestinationPickerModal';
import { PlaceCardV3 } from '@/components/travel/PlaceCardV3';
import { TripWizardModal } from '@/components/travel/TripWizardModal';
import { AppIcon } from '@/components/ui/AppIcon';
import {
  ShimmerSkeleton,
  SpringPressable,
} from '@/components/ui/MotionPrimitives';
import { useTravel } from '@/features/travel/context';
import { useDesktopLayout } from '@/hooks/use-desktop-layout';
import {
  explorePlacesV3,
  type PlaceV3,
} from '@/services/travel-api';
import { useAppTheme } from '@/theme/ThemeProvider';
import { fonts, spacing, surfaceMetrics } from '@/theme/highland';

const CATEGORY_TABS = [
  { id: 'ALL', label: 'Tất cả' },
  { id: 'STAY', label: 'Lưu trú' },
  { id: 'FOOD', label: 'Ẩm thực' },
  { id: 'CAFE', label: 'Cà phê' },
  { id: 'SIGHTSEEING', label: 'Tham quan' },
  { id: 'REST_STOP', label: 'Trạm dừng chân' },
  { id: 'EV_CHARGING', label: 'Trạm sạc EV' },
  { id: 'FUEL', label: 'Cây xăng' },
  { id: 'REPAIR', label: 'Sửa xe' },
  { id: 'MEDICAL', label: 'Y tế' },
  { id: 'RENTAL', label: 'Thuê xe' },
];

type SortKey = 'recommended' | 'rating' | 'price_asc' | 'price_desc' | 'distance';
const SORT_LABELS: Record<SortKey, string> = {
  recommended: 'Liên quan',
  rating: 'Đánh giá cao',
  price_asc: 'Giá thấp → cao',
  price_desc: 'Giá cao → thấp',
  distance: 'Gần trung tâm',
};
const SORT_ORDER: SortKey[] = ['recommended', 'rating', 'price_asc', 'price_desc', 'distance'];

function parseSortParam(raw?: string): SortKey {
  if (raw && (SORT_ORDER as string[]).includes(raw)) {
    return raw as SortKey;
  }
  return 'recommended';
}

export default function ExploreMapScreen() {
  const params = useLocalSearchParams<{ category?: string; q?: string; sort?: string }>();
  const isFocused = useIsFocused();
  const { theme } = useAppTheme();
  const {
    isDesktop,
    contentMaxWidth,
    exploreSidebarWidth,
    floatingDockClearance,
  } = useDesktopLayout();
  const { activeDestination, setActiveDestination } = useTravel();

  const [viewMode, setViewMode] = useState<'LIST' | 'MAP'>('MAP');
  const [category, setCategory] = useState<string>(params.category || 'ALL');
  const [query, setQuery] = useState<string>(params.q || '');
  const [openNowOnly, setOpenNowOnly] = useState(false);
  const [indoorOnly, setIndoorOnly] = useState(false);
  const [budgetFriendly, setBudgetFriendly] = useState(false);
  const [sortBy, setSortBy] = useState<SortKey>(() => parseSortParam(params.sort));

  const [places, setPlaces] = useState<PlaceV3[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [sourceMode, setSourceMode] = useState('CURATED');
  const [loading, setLoading] = useState(true);
  const [selectedPlaceId, setSelectedPlaceId] = useState<string | null>(null);

  const [destModalOpen, setDestModalOpen] = useState(false);
  const [addTarget, setAddTarget] = useState<PlaceV3 | null>(null);
  const [wizardOpen, setWizardOpen] = useState(false);
  const [toast, setToast] = useState('');

  const [prevCatParam, setPrevCatParam] = useState(params.category);
  const [prevQParam, setPrevQParam] = useState(params.q);
  const [prevSortParam, setPrevSortParam] = useState(params.sort);
  if (params.category !== prevCatParam) {
    setPrevCatParam(params.category);
    if (params.category) {
      setCategory(params.category);
      setViewMode('LIST');
    }
  }
  if (params.q !== prevQParam) {
    setPrevQParam(params.q);
    if (params.q) setQuery(params.q);
  }
  if (params.sort !== prevSortParam) {
    setPrevSortParam(params.sort);
    if (params.sort) setSortBy(parseSortParam(params.sort));
  }

  const fetchPlaces = useCallback(async () => {
    setLoading(true);
    try {
      const res = await explorePlacesV3({
        destination_id: activeDestination.destination_id,
        category: category === 'ALL' ? undefined : category,
        q: query.trim() || undefined,
        open_now: openNowOnly || undefined,
        environment: indoorOnly ? 'INDOOR' : undefined,
        max_price: budgetFriendly ? 150_000 : undefined,
        include_en_route: true,
        sort: sortBy,
        lat: activeDestination.center_lat || activeDestination.lat,
        lng: activeDestination.center_lng || activeDestination.lng,
        limit: 1500,
      });
      setPlaces(res.places);
      setTotalCount(typeof res.total === 'number' ? res.total : res.places.length);
      setSourceMode(res.source_mode);
      setSelectedPlaceId(prev => prev && res.places.some(p => p.place_id === prev) ? prev : null);
    } catch {
      setPlaces([]);
      setTotalCount(0);
    } finally {
      setLoading(false);
    }
  }, [
    activeDestination,
    category,
    query,
    openNowOnly,
    indoorOnly,
    budgetFriendly,
    sortBy,
  ]);

  useEffect(() => {
    const t = setTimeout(() => void fetchPlaces(), 220);
    return () => clearTimeout(t);
  }, [fetchPlaces]);

  const mapMarkers: MapRenderMarker[] = useMemo(
    () =>
      places
        .filter(p => Number.isFinite(p.lat) && Number.isFinite(p.lng) && (p.lat !== 0 || p.lng !== 0))
        .map(p => ({
          id: p.place_id,
          name: p.name,
          lat: p.lat,
          lng: p.lng,
          category: p.subcategory || p.category,
          subtitle: p.address,
        })),
    [places]
  );

  const selectedPlace = useMemo(
    () => places.find(p => p.place_id === selectedPlaceId) ?? null,
    [places, selectedPlaceId]
  );

  function cycleSort() {
    const idx = SORT_ORDER.indexOf(sortBy);
    setSortBy(SORT_ORDER[(idx + 1) % SORT_ORDER.length]);
  }

  function showToast(msg: string) {
    setToast(msg);
    setTimeout(() => setToast(prev => (prev === msg ? '' : prev)), 3600);
  }

  return (
    <SafeAreaView edges={['top']} style={[styles.screen, { backgroundColor: theme.bg }]}>
      {/* Sticky Top Control Bar */}
      <View style={[styles.topControls, { backgroundColor: theme.surface, borderBottomColor: theme.border }]}>
        <View style={[styles.topControlsInner, { maxWidth: isDesktop ? 1360 : contentMaxWidth }]}>
          <View style={styles.screenHeaderRow}>
            <View style={styles.screenHeaderLeft}>
              <Text accessibilityRole="header" style={[styles.screenTitle, { color: theme.ink }]}>
                Bản đồ
              </Text>
              <Text numberOfLines={1} style={[styles.screenSub, { color: theme.muted }]}>
                Khám phá trực quan tại {activeDestination.name}
              </Text>
            </View>
            <View
              style={[
                styles.headerCountBadge,
                { backgroundColor: theme.paletteIce, borderColor: theme.border },
              ]}
            >
              <AppIcon name="map" size={13} color={theme.primary} weight="fill" />
              <Text style={[styles.headerCountText, { color: theme.primary }]}>
                {totalCount} địa điểm
              </Text>
            </View>
          </View>

          <View style={styles.searchRow}>
            <Pressable
              onPress={() => setDestModalOpen(true)}
              style={[styles.destBtn, { backgroundColor: theme.primarySoft, borderColor: theme.primaryBorder }]}
            >
              <AppIcon name="pin" size={14} color={theme.primary} weight="fill" />
              <Text style={[styles.destBtnText, { color: theme.primary }]} numberOfLines={1}>
                {activeDestination.name}
              </Text>
              <AppIcon name="caretDown" size={12} color={theme.primary} weight="bold" />
            </Pressable>

            <View style={[styles.searchInputWrap, { backgroundColor: theme.bg, borderColor: theme.border }]}>
              <Pressable
                onPress={() =>
                  router.push({
                    pathname: '/search' as RelativePathString,
                    params: {
                      q: query || undefined,
                      category: category === 'ALL' ? undefined : category,
                      sort: sortBy,
                    },
                  })
                }
                accessibilityRole="search"
                accessibilityLabel="Mở trang tìm kiếm chuyên biệt"
                style={styles.searchTriggerInner}
              >
                <AppIcon name="search" size={16} color={theme.primary} weight="bold" />
                <Text
                  numberOfLines={1}
                  style={[styles.searchInput, { color: query ? theme.ink : theme.muted }]}
                >
                  {query || 'Tìm điểm đến, quán ăn, khách sạn...'}
                </Text>
              </Pressable>
              {!!query && (
                <Pressable onPress={() => setQuery('')} hitSlop={6} accessibilityLabel="Xóa bộ lọc từ khóa">
                  <AppIcon name="close" size={15} color={theme.muted} weight="bold" />
                </Pressable>
              )}
            </View>

            {!isDesktop && (
              <Pressable
                onPress={() => setViewMode(m => (m === 'MAP' ? 'LIST' : 'MAP'))}
                accessibilityRole="button"
                accessibilityLabel={viewMode === 'MAP' ? 'Xem dạng danh sách' : 'Xem dạng bản đồ'}
                style={[styles.modeBtn, { backgroundColor: theme.primary }]}
              >
                <AppIcon name={viewMode === 'MAP' ? 'list' : 'map'} size={17} color="#FFFFFF" weight="bold" />
              </Pressable>
            )}
          </View>

          {/* Category Pills */}
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
            {CATEGORY_TABS.map(tab => {
              const active = category === tab.id;
              return (
                <SpringPressable
                  key={tab.id}
                  variant="chip"
                  onPress={() => setCategory(tab.id)}
                  style={[
                    styles.catChip,
                    {
                      backgroundColor: active ? theme.primary : theme.bg,
                      borderColor: active ? theme.primary : theme.border,
                    },
                  ]}
                >
                  <Text style={[styles.catChipText, { color: active ? theme.onPrimary : theme.ink }]}>
                    {tab.label}
                  </Text>
                </SpringPressable>
              );
            })}
          </ScrollView>

          {/* Filter & Sort Pills */}
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
            <SpringPressable
              variant="chip"
              onPress={cycleSort}
              style={[styles.filterChip, { backgroundColor: theme.bg, borderColor: theme.border }]}
            >
              <AppIcon name="sliders" size={13} color={theme.primary} weight="fill" />
              <Text style={[styles.filterChipText, { color: theme.ink }]}>{SORT_LABELS[sortBy]}</Text>
            </SpringPressable>

            <SpringPressable
              variant="chip"
              onPress={() => setOpenNowOnly(v => !v)}
              style={[
                styles.filterChip,
                {
                  backgroundColor: openNowOnly ? theme.primarySoft : theme.bg,
                  borderColor: openNowOnly ? theme.primary : theme.border,
                },
              ]}
            >
              <AppIcon name="clock" size={13} color={openNowOnly ? theme.primary : theme.muted} weight="fill" />
              <Text style={[styles.filterChipText, { color: openNowOnly ? theme.primary : theme.ink }]}>
                Đang mở cửa
              </Text>
            </SpringPressable>

            <SpringPressable
              variant="chip"
              onPress={() => setIndoorOnly(v => !v)}
              style={[
                styles.filterChip,
                {
                  backgroundColor: indoorOnly ? theme.primarySoft : theme.bg,
                  borderColor: indoorOnly ? theme.primary : theme.border,
                },
              ]}
            >
              <AppIcon name="umbrella" size={13} color={indoorOnly ? theme.primary : theme.muted} weight="fill" />
              <Text style={[styles.filterChipText, { color: indoorOnly ? theme.primary : theme.ink }]}>
                Trong nhà
              </Text>
            </SpringPressable>

            <SpringPressable
              variant="chip"
              onPress={() => setBudgetFriendly(v => !v)}
              style={[
                styles.filterChip,
                {
                  backgroundColor: budgetFriendly ? theme.primarySoft : theme.bg,
                  borderColor: budgetFriendly ? theme.primary : theme.border,
                },
              ]}
            >
              <AppIcon name="tag" size={13} color={budgetFriendly ? theme.primary : theme.muted} weight="fill" />
              <Text style={[styles.filterChipText, { color: budgetFriendly ? theme.primary : theme.ink }]}>
                ≤ 150k
              </Text>
            </SpringPressable>
          </ScrollView>
        </View>
      </View>

      {!!toast && (
        <View style={[styles.toastBar, { backgroundColor: theme.successSoft, borderColor: theme.successBorder }]}>
          <AppIcon name="checkCircle" size={16} color={theme.success} weight="fill" />
          <Text style={[styles.toastText, { color: theme.success }]}>{toast}</Text>
        </View>
      )}

      {isDesktop ? (
        /* Desktop Split Workspace: Left Scrollable List + Right Live Map */
        <View style={styles.desktopSplitWrap}>
          <View
            style={[
              styles.desktopListPane,
              {
                width: exploreSidebarWidth,
                backgroundColor: theme.bg,
                borderRightColor: theme.border,
              },
            ]}
          >
            <ScrollView
              style={styles.scrollPane}
              showsVerticalScrollIndicator={false}
              contentContainerStyle={[
                styles.desktopListContent,
                { paddingBottom: floatingDockClearance },
              ]}
            >
              <View style={styles.listMetaRow}>
                <Text style={[styles.listCount, { color: theme.ink }]}>
                  {loading
                    ? 'Đang tìm kiếm...'
                    : `${totalCount} địa điểm tại ${activeDestination.name}`}
                </Text>
                <Text style={[styles.sourceTag, { color: theme.muted }]}>
                  {sourceMode === 'CURATED' ? 'Tuyển chọn' : 'Trực tuyến'}
                </Text>
              </View>

              {loading ? (
                <View style={{ gap: 10 }}>
                  <ShimmerSkeleton height={96} borderRadius={14} />
                  <ShimmerSkeleton height={96} borderRadius={14} />
                  <ShimmerSkeleton height={96} borderRadius={14} />
                </View>
              ) : places.length === 0 ? (
                <View style={[styles.emptyCard, { backgroundColor: theme.surface, borderColor: theme.border }]}>
                  <AppIcon name="search" size={28} color={theme.muted} weight="duotone" />
                  <Text style={[styles.emptyTitle, { color: theme.ink }]}>
                    Chưa có địa điểm khớp bộ lọc
                  </Text>
                  <Text style={[styles.emptySub, { color: theme.muted }]}>
                    Thử bỏ bớt bộ lọc Đang mở cửa / Trong nhà hoặc đổi từ khóa tìm kiếm.
                  </Text>
                </View>
              ) : (
                places.slice(0, 80).map(place => (
                  <PlaceCardV3
                    key={place.place_id}
                    place={place}
                    horizontal
                    selected={selectedPlaceId === place.place_id}
                    onPress={() => router.push(`/place/${encodeURIComponent(place.place_id)}`)}
                    onAddPress={() => setAddTarget(place)}
                  />
                ))
              )}
            </ScrollView>
          </View>

          <View style={styles.desktopMapPane}>
            {isFocused ? (
              <LiveJourneyMap
                fillContainer
                center={{
                  lat: activeDestination.center_lat || activeDestination.lat,
                  lng: activeDestination.center_lng || activeDestination.lng,
                }}
                markers={mapMarkers}
                showMarkerPopups={false}
                selectedId={selectedPlaceId}
                onSelectMarker={id => setSelectedPlaceId(id)}
              />
            ) : (
              <View style={[styles.mapInactivePlaceholder, { backgroundColor: theme.surfaceMuted, borderColor: theme.border }]} />
            )}

            <View style={[styles.mapCountPill, { backgroundColor: theme.surface, borderColor: theme.border }]}>
              {loading ? (
                <ActivityIndicator size="small" color={theme.primary} />
              ) : (
                <Text style={[styles.mapCountText, { color: theme.ink }]}>
                  {totalCount} địa điểm · {sourceMode === 'CURATED' ? 'Tuyển chọn' : 'Khám phá trực tuyến'}
                </Text>
              )}
            </View>

            {selectedPlace && (
              <View style={[styles.bottomCardHost, styles.bottomCardHostDesktop]}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Đóng thông tin địa điểm"
                  onPress={() => setSelectedPlaceId(null)}
                  style={[styles.closePlace, { backgroundColor: theme.surface, borderColor: theme.border }]}
                >
                  <AppIcon name="close" size={18} color={theme.ink} />
                </Pressable>
                <PlaceCardV3
                  place={selectedPlace}
                  horizontal
                  selected
                  onPress={() => router.push(`/place/${encodeURIComponent(selectedPlace.place_id)}`)}
                  onAddPress={() => setAddTarget(selectedPlace)}
                />
              </View>
            )}
          </View>
        </View>
      ) : viewMode === 'MAP' ? (
        <View style={styles.mapContainer}>
          {isFocused ? (
            <LiveJourneyMap
              fillContainer
              center={{
                lat: activeDestination.center_lat || activeDestination.lat,
                lng: activeDestination.center_lng || activeDestination.lng,
              }}
              markers={mapMarkers}
              showMarkerPopups={false}
              selectedId={selectedPlaceId}
              onSelectMarker={id => setSelectedPlaceId(id)}
            />
          ) : (
            <View style={[styles.mapInactivePlaceholder, { backgroundColor: theme.surfaceMuted, borderColor: theme.border }]} />
          )}

          {/* Floating Result Pill */}
          <View style={[styles.mapCountPill, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            {loading ? (
              <ActivityIndicator size="small" color={theme.primary} />
            ) : (
              <Text style={[styles.mapCountText, { color: theme.ink }]}>
                {totalCount} địa điểm · {sourceMode === 'CURATED' ? 'Tuyển chọn' : 'Trực tuyến OSM'}
              </Text>
            )}
          </View>

          {/* Native Google Maps-style Bottom Preview Card */}
          {selectedPlace && (
            <View style={styles.bottomCardHost}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Đóng thông tin địa điểm"
                onPress={() => setSelectedPlaceId(null)}
                style={[styles.closePlace, { backgroundColor: theme.surface, borderColor: theme.border }]}
              >
                <AppIcon name="close" size={18} color={theme.ink} />
              </Pressable>
              <PlaceCardV3
                place={selectedPlace}
                horizontal
                selected
                onPress={() => router.push(`/place/${encodeURIComponent(selectedPlace.place_id)}`)}
                onAddPress={() => setAddTarget(selectedPlace)}
              />
            </View>
          )}
        </View>
      ) : (
        <ScrollView
          style={styles.scrollPane}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.listContent}
        >
          <View style={styles.listMetaRow}>
            <Text style={[styles.listCount, { color: theme.ink }]}>
              {loading
                ? 'Đang tìm kiếm...'
                : `${totalCount} địa điểm tại ${activeDestination.name}`}
            </Text>
            <Text style={[styles.sourceTag, { color: theme.muted }]}>
              {sourceMode === 'CURATED' ? 'Dữ liệu tuyển chọn' : 'Khám phá trực tuyến'}
            </Text>
          </View>

          {loading ? (
            <View style={{ gap: 12 }}>
              <ShimmerSkeleton height={210} borderRadius={16} />
              <ShimmerSkeleton height={210} borderRadius={16} />
              <ShimmerSkeleton height={210} borderRadius={16} />
            </View>
          ) : places.length === 0 ? (
            <View style={[styles.emptyCard, { backgroundColor: theme.surface, borderColor: theme.border }]}>
              <AppIcon name="search" size={30} color={theme.muted} weight="duotone" />
              <Text style={[styles.emptyTitle, { color: theme.ink }]}>
                Chưa có địa điểm khớp bộ lọc
              </Text>
              <Text style={[styles.emptySub, { color: theme.muted }]}>
                Thử bỏ bớt bộ lọc Đang mở cửa / Trong nhà hoặc đổi từ khóa tìm kiếm.
              </Text>
            </View>
          ) : (
            places.map(place => (
              <PlaceCardV3
                key={place.place_id}
                place={place}
                onPress={() => router.push(`/place/${encodeURIComponent(place.place_id)}`)}
                onAddPress={() => setAddTarget(place)}
              />
            ))
          )}
        </ScrollView>
      )}

      <DestinationPickerModal
        visible={destModalOpen}
        selectedId={activeDestination.destination_id}
        onSelect={d => setActiveDestination(d)}
        onClose={() => setDestModalOpen(false)}
      />

      <AddToTripSheet
        visible={Boolean(addTarget)}
        place={addTarget}
        onClose={() => setAddTarget(null)}
        onAdded={(_, msg) => showToast(msg)}
        onRequestNewTrip={() => setWizardOpen(true)}
      />

      <TripWizardModal
        visible={wizardOpen}
        initialDestination={activeDestination}
        onClose={() => setWizardOpen(false)}
        onCreated={() => router.push('/(tabs)/trip')}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, minHeight: 0, overflow: 'hidden' },
  scrollPane: { flex: 1, minHeight: 0 },
  topControls: {
    borderBottomWidth: 1,
    paddingHorizontal: spacing.md,
    paddingTop: 10,
    paddingBottom: 10,
  },
  topControlsInner: {
    width: '100%',
    alignSelf: 'center',
    gap: 8,
  },
  screenHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  screenHeaderLeft: {
    flex: 1,
    gap: 1,
  },
  screenTitle: {
    fontSize: surfaceMetrics.screenTitleSize,
    lineHeight: surfaceMetrics.screenTitleLineHeight,
    fontFamily: fonts.sansExtraBold,
    letterSpacing: -0.35,
  },
  screenSub: {
    fontSize: 12.5,
    lineHeight: 18,
    fontFamily: fonts.sans,
  },
  headerCountBadge: {
    height: 30,
    paddingHorizontal: 10,
    borderRadius: surfaceMetrics.chipRadius,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    flexShrink: 0,
  },
  headerCountText: {
    fontSize: 12,
    fontFamily: fonts.sansBold,
    includeFontPadding: false,
  },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    width: '100%',
  },
  desktopSplitWrap: {
    flex: 1,
    minHeight: 0,
    flexDirection: 'row',
    overflow: 'hidden',
  },
  desktopListPane: {
    borderRightWidth: 1,
    flexShrink: 0,
    minHeight: 0,
    overflow: 'hidden',
  },
  desktopListContent: {
    padding: 12,
    gap: 10,
  },
  desktopMapPane: {
    flex: 1,
    minHeight: 0,
    padding: 10,
    position: 'relative',
    overflow: 'hidden',
  },
  mapInactivePlaceholder: {
    flex: 1,
    borderRadius: 16,
    borderWidth: 1,
  },
  destBtn: {
    height: 40,
    paddingHorizontal: 11,
    borderRadius: 10,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    maxWidth: 136,
  },
  destBtnText: {
    fontSize: 12.5,
    fontFamily: fonts.sansBold,
    includeFontPadding: false,
  },
  searchInputWrap: {
    flex: 1,
    height: 40,
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 11,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  searchTriggerInner: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  searchInput: {
    flex: 1,
    fontSize: 13.5,
    fontFamily: fonts.sans,
    includeFontPadding: false,
  },
  modeBtn: {
    width: 40,
    height: 40,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipRow: {
    gap: 7,
    paddingRight: 8,
  },
  catChip: {
    height: 32,
    paddingHorizontal: 12,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  catChipText: {
    fontSize: 12.5,
    fontFamily: fonts.sansSemiBold,
    includeFontPadding: false,
  },
  filterChip: {
    height: 32,
    paddingHorizontal: 10,
    borderRadius: 8,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
  },
  filterChipText: {
    fontSize: 12,
    fontFamily: fonts.sansSemiBold,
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
  mapContainer: {
    flex: 1,
    minHeight: 0,
    padding: spacing.sm,
    position: 'relative',
    overflow: 'hidden',
  },
  mapCountPill: {
    position: 'absolute',
    top: 16,
    left: 18,
    height: 32,
    paddingHorizontal: 11,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  mapCountText: {
    fontSize: 12,
    fontFamily: fonts.sansBold,
    includeFontPadding: false,
  },
  closePlace: {
    alignSelf: 'flex-end',
    alignItems: 'center',
    justifyContent: 'center',
    width: 36,
    height: 36,
    borderRadius: 10,
    borderWidth: 1,
    marginBottom: 6,
  },
  bottomCardHost: {
    position: 'absolute',
    left: spacing.md,
    right: spacing.md,
    bottom: spacing.md,
    maxWidth: 640,
    alignSelf: 'center',
  },
  bottomCardHostDesktop: {
    bottom: 72,
    maxWidth: 520,
  },
  listContent: {
    padding: spacing.md,
    paddingBottom: 28,
    gap: 12,
    maxWidth: 760,
    width: '100%',
    alignSelf: 'center',
  },
  listMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  listCount: {
    fontSize: 13.5,
    fontFamily: fonts.sansBold,
  },
  sourceTag: {
    fontSize: 12,
    fontFamily: fonts.sans,
  },
  centerBox: {
    paddingVertical: 40,
    alignItems: 'center',
  },
  emptyCard: {
    padding: 28,
    borderRadius: surfaceMetrics.cardRadius,
    borderWidth: 1,
    alignItems: 'center',
    gap: 8,
  },
  emptyTitle: {
    fontSize: 15,
    fontFamily: fonts.sansBold,
  },
  emptySub: {
    fontSize: 13,
    fontFamily: fonts.sans,
    textAlign: 'center',
    lineHeight: 19,
  },
});
