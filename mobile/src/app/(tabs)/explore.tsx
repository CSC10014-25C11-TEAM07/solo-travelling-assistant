import { router, useLocalSearchParams, type RelativePathString } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { LiveJourneyMap } from '@/components/map/LiveJourneyMap';
import type { MapRenderMarker } from '@/components/map/leaflet-html';
import { AddToTripSheet } from '@/components/travel/AddToTripSheet';
import { DestinationPickerModal } from '@/components/travel/DestinationPickerModal';
import { PlaceCardV3 } from '@/components/travel/PlaceCardV3';
import { TripWizardModal } from '@/components/travel/TripWizardModal';
import { AppIcon } from '@/components/ui/AppIcon';
import { useTravel } from '@/features/travel/context';
import {
  explorePlacesV3,
  type PlaceV3,
} from '@/services/travel-api';
import { useAppTheme } from '@/theme/ThemeProvider';
import { fonts, radius, spacing } from '@/theme/highland';

const BASE_CATEGORY_TABS = [
  { id: 'ALL', label: 'Tất cả' },
  { id: 'STAY', label: 'Lưu trú' },
  { id: 'FOOD', label: 'Ẩm thực' },
  { id: 'CAFE', label: 'Cà phê' },
  { id: 'SIGHTSEEING', label: 'Tham quan' },
  { id: 'UTILITY', label: 'Tiện ích' },
];
const CORRIDOR_TAB = { id: 'EN_ROUTE', label: 'Dọc tuyến' };

type SortKey = 'recommended' | 'rating' | 'price_asc' | 'distance';
const SORT_LABELS: Record<SortKey, string> = {
  recommended: 'Đề xuất',
  rating: 'Đánh giá cao',
  price_asc: 'Giá thấp → cao',
  distance: 'Gần trung tâm',
};
const SORT_ORDER: SortKey[] = ['recommended', 'rating', 'price_asc', 'distance'];

export default function ExploreMapScreen() {
  const params = useLocalSearchParams<{ category?: string; q?: string }>();
  const { theme } = useAppTheme();
  const { height: winHeight } = useWindowDimensions();
  const { activeDestination, setActiveDestination } = useTravel();

  const [viewMode, setViewMode] = useState<'LIST' | 'MAP'>('MAP');
  const [category, setCategory] = useState<string>(params.category || 'ALL');
  const [query, setQuery] = useState<string>(params.q || '');
  const [openNowOnly, setOpenNowOnly] = useState(false);
  const [indoorOnly, setIndoorOnly] = useState(false);
  const [budgetFriendly, setBudgetFriendly] = useState(false);
  const [sortBy, setSortBy] = useState<SortKey>('recommended');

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

  const categoryTabs = useMemo(
    () =>
      activeDestination.destination_id === 'dalat'
        ? [...BASE_CATEGORY_TABS, CORRIDOR_TAB]
        : BASE_CATEGORY_TABS,
    [activeDestination.destination_id]
  );

  const [prevDestId, setPrevDestId] = useState(activeDestination.destination_id);
  if (activeDestination.destination_id !== prevDestId) {
    setPrevDestId(activeDestination.destination_id);
    if (category === 'EN_ROUTE' && activeDestination.destination_id !== 'dalat') {
      setCategory('ALL');
    }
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
        include_en_route: category === 'EN_ROUTE' ? true : undefined,
        sort: sortBy,
        lat: activeDestination.center_lat || activeDestination.lat,
        lng: activeDestination.center_lng || activeDestination.lng,
        limit: 1000,
      });
      setPlaces(res.places);
      setTotalCount(typeof res.total === 'number' ? res.total : res.places.length);
      setSourceMode(res.source_mode);
      if (res.places.length > 0) {
        setSelectedPlaceId(prev =>
          prev && res.places.some(p => p.place_id === prev) ? prev : res.places[0].place_id
        );
      } else {
        setSelectedPlaceId(null);
      }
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
          category: p.category,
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

  const mapHeight = Math.max(380, winHeight - 285);

  return (
    <SafeAreaView edges={['top']} style={[styles.screen, { backgroundColor: theme.bg }]}>
      {/* Sticky Top Control Bar */}
      <View style={[styles.topControls, { backgroundColor: theme.surface, borderBottomColor: theme.border }]}>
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

          <Pressable
            onPress={() => setViewMode(m => (m === 'MAP' ? 'LIST' : 'MAP'))}
            accessibilityRole="button"
            accessibilityLabel={viewMode === 'MAP' ? 'Xem dạng danh sách' : 'Xem dạng bản đồ'}
            style={[styles.modeBtn, { backgroundColor: theme.primary }]}
          >
            <AppIcon name={viewMode === 'MAP' ? 'list' : 'map'} size={17} color="#FFFFFF" weight="bold" />
          </Pressable>
        </View>

        {/* Category Pills */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
          {categoryTabs.map(tab => {
            const active = category === tab.id;
            return (
              <Pressable
                key={tab.id}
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
              </Pressable>
            );
          })}
        </ScrollView>

        {/* Filter & Sort Pills */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
          <Pressable
            onPress={cycleSort}
            style={[styles.filterChip, { backgroundColor: theme.bg, borderColor: theme.border }]}
          >
            <AppIcon name="sliders" size={13} color={theme.primary} weight="duotone" />
            <Text style={[styles.filterChipText, { color: theme.ink }]}>{SORT_LABELS[sortBy]}</Text>
          </Pressable>

          <Pressable
            onPress={() => setOpenNowOnly(v => !v)}
            style={[
              styles.filterChip,
              {
                backgroundColor: openNowOnly ? theme.primarySoft : theme.bg,
                borderColor: openNowOnly ? theme.primary : theme.border,
              },
            ]}
          >
            <AppIcon name="clock" size={13} color={openNowOnly ? theme.primary : theme.muted} weight="duotone" />
            <Text style={[styles.filterChipText, { color: openNowOnly ? theme.primary : theme.ink }]}>
              Đang mở cửa
            </Text>
          </Pressable>

          <Pressable
            onPress={() => setIndoorOnly(v => !v)}
            style={[
              styles.filterChip,
              {
                backgroundColor: indoorOnly ? theme.primarySoft : theme.bg,
                borderColor: indoorOnly ? theme.primary : theme.border,
              },
            ]}
          >
            <AppIcon name="umbrella" size={13} color={indoorOnly ? theme.primary : theme.muted} weight="duotone" />
            <Text style={[styles.filterChipText, { color: indoorOnly ? theme.primary : theme.ink }]}>
              Trong nhà
            </Text>
          </Pressable>

          <Pressable
            onPress={() => setBudgetFriendly(v => !v)}
            style={[
              styles.filterChip,
              {
                backgroundColor: budgetFriendly ? theme.primarySoft : theme.bg,
                borderColor: budgetFriendly ? theme.primary : theme.border,
              },
            ]}
          >
            <AppIcon name="tag" size={13} color={budgetFriendly ? theme.primary : theme.muted} weight="duotone" />
            <Text style={[styles.filterChipText, { color: budgetFriendly ? theme.primary : theme.ink }]}>
              ≤ 150k
            </Text>
          </Pressable>
        </ScrollView>
      </View>

      {!!toast && (
        <View style={[styles.toastBar, { backgroundColor: theme.successSoft, borderColor: theme.successBorder }]}>
          <AppIcon name="checkCircle" size={16} color={theme.success} weight="fill" />
          <Text style={[styles.toastText, { color: theme.success }]}>{toast}</Text>
        </View>
      )}

      {viewMode === 'MAP' ? (
        <View style={styles.mapContainer}>
          <LiveJourneyMap
            height={mapHeight}
            center={{
              lat: activeDestination.center_lat || activeDestination.lat,
              lng: activeDestination.center_lng || activeDestination.lng,
            }}
            markers={mapMarkers}
            selectedId={selectedPlaceId}
            onSelectMarker={id => setSelectedPlaceId(id)}
          />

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
          showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.listContent}
        >
          <View style={styles.listMetaRow}>
            <Text style={[styles.listCount, { color: theme.ink }]}>
              {loading
                ? 'Đang tìm kiếm...'
                : category === 'EN_ROUTE'
                  ? `${totalCount} điểm dọc tuyến TP.HCM ⇄ Đà Lạt`
                  : `${totalCount} địa điểm tại ${activeDestination.name}`}
            </Text>
            <Text style={[styles.sourceTag, { color: theme.muted }]}>
              {sourceMode === 'CURATED' ? 'Dữ liệu tuyển chọn' : 'Khám phá trực tuyến'}
            </Text>
          </View>

          {loading ? (
            <View style={styles.centerBox}>
              <ActivityIndicator size="small" color={theme.primary} />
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
  screen: { flex: 1 },
  topControls: {
    borderBottomWidth: 1,
    paddingHorizontal: spacing.md,
    paddingTop: 10,
    paddingBottom: 10,
    gap: 8,
  },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    maxWidth: 760,
    width: '100%',
    alignSelf: 'center',
  },
  destBtn: {
    minHeight: 42,
    paddingHorizontal: 10,
    borderRadius: radius.md,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    maxWidth: 128,
  },
  destBtnText: {
    fontSize: 12.5,
    fontFamily: fonts.sansBold,
  },
  searchInputWrap: {
    flex: 1,
    minHeight: 42,
    borderRadius: radius.md,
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
    paddingVertical: 8,
  },
  modeBtn: {
    width: 42,
    height: 42,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipRow: {
    gap: 7,
    paddingRight: 8,
  },
  catChip: {
    minHeight: 33,
    paddingHorizontal: 12,
    borderRadius: radius.pill,
    borderWidth: 1,
    justifyContent: 'center',
  },
  catChipText: {
    fontSize: 12.5,
    fontFamily: fonts.sansSemiBold,
  },
  filterChip: {
    minHeight: 31,
    paddingHorizontal: 10,
    borderRadius: radius.pill,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  filterChipText: {
    fontSize: 12,
    fontFamily: fonts.sansSemiBold,
  },
  toastBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: spacing.md,
    marginTop: 8,
    padding: 11,
    borderRadius: radius.md,
    borderWidth: 1,
  },
  toastText: {
    flex: 1,
    fontSize: 12.5,
    fontFamily: fonts.sansBold,
  },
  mapContainer: {
    flex: 1,
    padding: spacing.sm,
    position: 'relative',
  },
  mapCountPill: {
    position: 'absolute',
    top: 18,
    left: 20,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: radius.pill,
    borderWidth: 1,
  },
  mapCountText: {
    fontSize: 12,
    fontFamily: fonts.sansBold,
  },
  bottomCardHost: {
    position: 'absolute',
    left: spacing.md,
    right: spacing.md,
    bottom: spacing.md,
    maxWidth: 640,
    alignSelf: 'center',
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
    borderRadius: radius.lg,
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
