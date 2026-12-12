import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Keyboard,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { PosterScrimGradient } from '@/components/travel/PosterScrimGradient';
import { AppIcon } from '@/components/ui/AppIcon';
import { resolveAssetUrl } from '@/features/plan/api';
import { useTravel } from '@/features/travel/context';
import { useDesktopLayout } from '@/hooks/use-desktop-layout';
import {
  clearSearchHistory,
  filterHistoryByDestination,
  loadSearchHistory,
  recordSearchHistory,
  removeSearchHistoryItem,
  type SearchHistoryItem,
} from '@/services/search-history';
import {
  explorePlacesV3,
  formatPriceRangeV3,
  type PlaceV3,
} from '@/services/travel-api';
import { useAppTheme } from '@/theme/ThemeProvider';
import { fonts, getCategoryMeta, spacing, surfaceMetrics, type AppIconName } from '@/theme/highland';
import { optimizePreviewImageUrl } from '@/utils/image-url';
import { formatPosterMetaLine, formatShortAreaTag } from '@/utils/poster-card';
import { chunkItems } from '@/utils/responsive';
import {
  SEARCH_SORT_OPTIONS,
  fromApiSortParam,
  getSortOptionMeta,
  sortPlaces,
  toApiSortParam,
  type SearchSortKey,
} from '@/utils/search-sort';

type SearchCategoryId =
  | 'ALL'
  | 'STAY'
  | 'FOOD'
  | 'CAFE'
  | 'SIGHTSEEING'
  | 'REST_STOP'
  | 'EV_CHARGING'
  | 'FUEL'
  | 'REPAIR'
  | 'MEDICAL';

const SEARCH_CATEGORIES: { id: SearchCategoryId; label: string; icon: AppIconName }[] = [
  { id: 'ALL', label: 'Tất cả', icon: 'compass' },
  { id: 'STAY', label: 'Lưu trú', icon: 'home' },
  { id: 'FOOD', label: 'Ẩm thực', icon: 'food' },
  { id: 'CAFE', label: 'Cà phê', icon: 'coffee' },
  { id: 'SIGHTSEEING', label: 'Tham quan', icon: 'camera' },
  { id: 'REST_STOP', label: 'Trạm dừng', icon: 'signpost' },
  { id: 'EV_CHARGING', label: 'Trạm sạc EV', icon: 'bolt' },
  { id: 'FUEL', label: 'Cây xăng', icon: 'fuel' },
  { id: 'REPAIR', label: 'Sửa xe', icon: 'wrench' },
  { id: 'MEDICAL', label: 'Y tế', icon: 'shield' },
];

const GENERIC_STARTER_KEYWORDS = ['Khách sạn', 'Quán ăn ngon', 'Cà phê view đẹp', 'Tham quan'];

export default function SearchEngineScreen() {
  const params = useLocalSearchParams<{ q?: string; category?: string; sort?: string }>();
  const { theme } = useAppTheme();
  const { activeDestination, savedPlaceIds, toggleSavePlace } = useTravel();
  const { isDesktop, contentMaxWidth, searchGridColumns } = useDesktopLayout();

  const initialCat: SearchCategoryId = SEARCH_CATEGORIES.some(c => c.id === params.category)
    ? (params.category as SearchCategoryId)
    : 'ALL';

  const [query, setQuery] = useState(params.q || '');
  const [category, setCategory] = useState<SearchCategoryId>(initialCat);
  const [sortBy, setSortBy] = useState<SearchSortKey>(() => fromApiSortParam(params.sort));
  const [sortSheetOpen, setSortSheetOpen] = useState(false);
  const [history, setHistory] = useState<SearchHistoryItem[]>([]);

  // Contextual place suggestions strictly for the currently selected destination
  const [suggestedPlaces, setSuggestedPlaces] = useState<PlaceV3[]>([]);
  const [loadedSuggestKey, setLoadedSuggestKey] = useState('');

  // Live contextual search results for the currently selected destination
  const [matchedPlaces, setMatchedPlaces] = useState<PlaceV3[]>([]);
  const [matchedTotal, setMatchedTotal] = useState(0);
  const [loadedSearchKey, setLoadedSearchKey] = useState('');

  const trimmedQuery = query.trim();
  const isSearchingMode = trimmedQuery.length > 0;
  const apiSort = toApiSortParam(sortBy);
  const activeSortMeta = useMemo(() => getSortOptionMeta(sortBy), [sortBy]);
  const suggestKey = `${activeDestination.destination_id}|${category}`;
  const searchKey = isSearchingMode
    ? `${activeDestination.destination_id}|${category}|${trimmedQuery.toLowerCase()}`
    : '';

  const loadingSuggestions = !isSearchingMode && loadedSuggestKey !== suggestKey;
  const loadingResults = isSearchingMode && loadedSearchKey !== searchKey;

  // Hydrate persistent recent search history on mount
  useEffect(() => {
    let active = true;
    loadSearchHistory()
      .then(items => {
        if (active) setHistory(items);
      })
      .catch(() => null);
    return () => {
      active = false;
    };
  }, []);

  // Load visual contextual suggestions for the active destination
  useEffect(() => {
    let cancelled = false;
    const reqKey = suggestKey;
    explorePlacesV3({
      destination_id: activeDestination.destination_id,
      category: category === 'ALL' ? undefined : category,
      sort: apiSort,
      lat: activeDestination.center_lat || activeDestination.lat,
      lng: activeDestination.center_lng || activeDestination.lng,
      limit: 40,
    })
      .then(res => {
        if (cancelled) return;
        const keepUtilities =
          category === 'EV_CHARGING' ||
          category === 'FUEL' ||
          category === 'REPAIR' ||
          category === 'MEDICAL' ||
          category === 'REST_STOP';
        setSuggestedPlaces(keepUtilities ? res.places : res.places.filter(p => p.category !== 'UTILITY'));
        setLoadedSuggestKey(reqKey);
      })
      .catch(() => {
        if (cancelled) return;
        setSuggestedPlaces([]);
        setLoadedSuggestKey(reqKey);
      });
    return () => {
      cancelled = true;
    };
  }, [
    suggestKey,
    apiSort,
    activeDestination.destination_id,
    activeDestination.center_lat,
    activeDestination.center_lng,
    activeDestination.lat,
    activeDestination.lng,
    category,
  ]);

  // Debounced live contextual search inside the currently selected destination
  useEffect(() => {
    if (!isSearchingMode) return;
    let cancelled = false;
    const reqKey = searchKey;
    const timer = setTimeout(() => {
      explorePlacesV3({
        destination_id: activeDestination.destination_id,
        category: category === 'ALL' ? undefined : category,
        q: trimmedQuery,
        sort: apiSort,
        lat: activeDestination.center_lat || activeDestination.lat,
        lng: activeDestination.center_lng || activeDestination.lng,
        limit: 60,
      })
        .then(res => {
          if (cancelled) return;
          setMatchedPlaces(res.places);
          setMatchedTotal(typeof res.total === 'number' ? res.total : res.places.length);
          setLoadedSearchKey(reqKey);
        })
        .catch(() => {
          if (cancelled) return;
          setMatchedPlaces([]);
          setMatchedTotal(0);
          setLoadedSearchKey(reqKey);
        });
    }, 240);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [
    isSearchingMode,
    searchKey,
    apiSort,
    trimmedQuery,
    category,
    activeDestination.destination_id,
    activeDestination.center_lat,
    activeDestination.center_lng,
    activeDestination.lat,
    activeDestination.lng,
  ]);

  const catMetaMap = useMemo(() => getCategoryMeta(theme), [theme]);
  const contextualStarterKeywords = useMemo(() => {
    const highlights = (activeDestination.highlights || []).filter(Boolean);
    return highlights.length > 0 ? highlights.slice(0, 6) : GENERIC_STARTER_KEYWORDS;
  }, [activeDestination.highlights]);

  const visibleHistory = useMemo(
    () => filterHistoryByDestination(history, activeDestination.destination_id),
    [history, activeDestination.destination_id]
  );

  const sortedSuggestedPlaces = useMemo(
    () => sortPlaces(suggestedPlaces, sortBy),
    [suggestedPlaces, sortBy]
  );
  const sortedMatchedPlaces = useMemo(
    () => sortPlaces(matchedPlaces, sortBy, trimmedQuery),
    [matchedPlaces, sortBy, trimmedQuery]
  );

  const suggestedPlaceRows = useMemo(
    () => chunkItems(sortedSuggestedPlaces.slice(0, isDesktop ? 24 : 16), searchGridColumns),
    [sortedSuggestedPlaces, isDesktop, searchGridColumns]
  );
  const matchedPlaceRows = useMemo(
    () => chunkItems(sortedMatchedPlaces, searchGridColumns),
    [sortedMatchedPlaces, searchGridColumns]
  );

  async function saveQueryText(text: string) {
    const clean = text.trim();
    if (!clean) return;
    const updated = await recordSearchHistory({
      query: clean,
      kind: 'QUERY',
      subtitle: activeDestination.name,
      destinationId: activeDestination.destination_id,
    });
    setHistory(updated);
  }

  async function handleSelectPlace(place: PlaceV3) {
    Keyboard.dismiss();
    const updated = await recordSearchHistory({
      query: place.name,
      kind: 'PLACE',
      subtitle: activeDestination.name,
      destinationId: place.destination_id,
      placeId: place.place_id,
    });
    setHistory(updated);
    router.push(`/place/${encodeURIComponent(place.place_id)}`);
  }

  async function handleHistoryPress(item: SearchHistoryItem) {
    if (item.kind === 'PLACE' && item.placeId) {
      const updated = await recordSearchHistory({
        query: item.query,
        kind: 'PLACE',
        subtitle: item.subtitle,
        destinationId: item.destinationId,
        placeId: item.placeId,
      });
      setHistory(updated);
      router.push(`/place/${encodeURIComponent(item.placeId)}`);
      return;
    }

    setQuery(item.query);
    await saveQueryText(item.query);
  }

  async function handleRemoveHistory(id: string) {
    const updated = await removeSearchHistoryItem(id);
    setHistory(updated);
  }

  async function handleClearAllHistory() {
    const updated = await clearSearchHistory();
    setHistory(updated);
  }

  async function handleOpenMapWithQuery() {
    Keyboard.dismiss();
    if (trimmedQuery) {
      await saveQueryText(trimmedQuery);
    }
    router.replace({
      pathname: '/(tabs)/explore',
      params: {
        q: trimmedQuery || undefined,
        category: category === 'ALL' ? undefined : category,
        sort: apiSort,
      },
    });
  }

  function renderPlaceGridCard(place: PlaceV3) {
    const imgUri = optimizePreviewImageUrl(resolveAssetUrl(place.image_url), {
      isDesktop,
      variant: 'card',
    });
    const cat = catMetaMap[place.subcategory || place.category] ?? catMetaMap[place.category] ?? catMetaMap.SIGHTSEEING;
    const isSaved = savedPlaceIds.has(place.place_id) || Boolean(place.is_saved);
    const priceLabel = formatPriceRangeV3(
      place.price_min_vnd,
      place.price_max_vnd,
      place.category === 'STAY' ? '/đêm' : ''
    );
    const areaTag = formatShortAreaTag(place.area, place.address, activeDestination.name);
    const metaLine = formatPosterMetaLine({
      rating: place.rating,
      priceLabel,
      distanceKm: place.distance_km,
    });
    const distLabel =
      typeof place.distance_km === 'number' && Number.isFinite(place.distance_km)
        ? place.distance_km < 1
          ? `${Math.round(place.distance_km * 1000)}m`
          : `${place.distance_km.toFixed(1)} km`
        : '';

    return (
      <View
        key={place.place_id}
        testID="hover-zoom-card"
        style={[
          styles.placeGridCard,
          {
            backgroundColor: theme.paletteNavy,
            borderColor: theme.border,
          },
        ]}
      >
        <Pressable
          onPress={() => void handleSelectPlace(place)}
          accessibilityRole="button"
          accessibilityLabel={`${place.name}, ${cat.short}`}
          style={({ pressed }) => [StyleSheet.absoluteFill, pressed && { opacity: 0.93 }]}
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
            <View style={[StyleSheet.absoluteFill, styles.fallbackMedia, { backgroundColor: theme.paletteMist }]}>
              <AppIcon name={cat.icon} size={34} color={theme.paletteNavy} weight="fill" />
            </View>
          )}

          <PosterScrimGradient id={`search-${place.place_id}`} />

          <View style={styles.placeGridBottom} pointerEvents="none">
            <View style={styles.placeGridTagRow}>
              <View style={styles.placeGridChip}>
                <Text numberOfLines={1} style={styles.placeGridChipText}>
                  {areaTag}
                </Text>
              </View>
              {distLabel ? (
                <View style={styles.placeGridChip}>
                  <AppIcon name="pin" size={10} color="#08519C" weight="fill" />
                  <Text numberOfLines={1} style={[styles.placeGridChipText, { color: '#08519C' }]}>
                    {distLabel}
                  </Text>
                </View>
              ) : place.rating > 0 ? (
                <View style={styles.placeGridChip}>
                  <AppIcon name="star" size={10} color="#08519C" weight="fill" />
                  <Text style={[styles.placeGridChipText, { color: '#08519C' }]}>
                    {place.rating.toFixed(1)}
                  </Text>
                </View>
              ) : null}
            </View>

            <Text numberOfLines={2} style={styles.placeGridTitle}>
              {place.name}
            </Text>

            <Text numberOfLines={1} style={styles.placeGridMeta}>
              {metaLine || priceLabel}
            </Text>
          </View>
        </Pressable>

        {/* Top Row: Crisp White Category Badge + Solid White Heart Circle (DOM Sibling) */}
        <View style={styles.placeGridTopRow} pointerEvents="box-none">
          <View style={styles.catOverlay} pointerEvents="none">
            <AppIcon name={cat.icon} size={11} color={theme.paletteNavy} weight="fill" />
            <Text style={[styles.catOverlayText, { color: theme.paletteNavy }]} numberOfLines={1}>
              {cat.short}
            </Text>
          </View>

          <Pressable
            onPress={() => void toggleSavePlace(place)}
            accessibilityRole="button"
            accessibilityLabel={isSaved ? 'Bỏ lưu địa điểm' : 'Lưu địa điểm'}
            hitSlop={6}
            style={({ pressed }) => [
              styles.gridHeartBtn,
              { backgroundColor: theme.surface, opacity: pressed ? 0.84 : 1 },
            ]}
          >
            <AppIcon
              name="heart"
              size={15}
              color={isSaved ? '#E5484D' : theme.paletteSky}
              weight="fill"
            />
          </Pressable>
        </View>
      </View>
    );
  }

  return (
    <SafeAreaView edges={['top', 'bottom']} style={[styles.screen, { backgroundColor: theme.bg }]}>
      {/* Sticky Dedicated Search Header */}
      <View style={[styles.headerSurface, { backgroundColor: theme.surface, borderBottomColor: theme.border }]}>
        <View style={[styles.headerInner, { maxWidth: contentMaxWidth }]}>
          <View style={styles.searchBarRow}>
            <Pressable
              onPress={() => router.back()}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Quay lại"
              style={[styles.backBtn, { backgroundColor: theme.bg, borderColor: theme.border }]}
            >
              <AppIcon name="arrowLeft" size={19} color={theme.ink} weight="bold" />
            </Pressable>

            <View
              style={[
                styles.inputShell,
                {
                  backgroundColor: theme.bg,
                  borderColor: isSearchingMode ? theme.primary : theme.borderStrong,
                },
              ]}
            >
              <AppIcon name="search" size={18} color={theme.primary} weight="bold" />
              <TextInput
                value={query}
                onChangeText={setQuery}
                autoFocus
                returnKeyType="search"
                onSubmitEditing={() => void saveQueryText(query)}
                placeholder={`Tìm khách sạn, quán ăn, điểm đến tại ${activeDestination.name}...`}
                placeholderTextColor={theme.muted}
                accessibilityLabel={`Ô tìm kiếm địa điểm tại ${activeDestination.name}`}
                style={[styles.textInput, { color: theme.ink }]}
              />
              {isSearchingMode && (
                <Pressable
                  onPress={() => setQuery('')}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel="Xóa từ khóa tìm kiếm"
                  style={[styles.clearCircle, { backgroundColor: theme.surfaceMuted }]}
                >
                  <AppIcon name="close" size={13} color={theme.inkSecondary} weight="bold" />
                </Pressable>
              )}
            </View>
          </View>

          {/* Active Location Context + Sort Trigger */}
          <View style={styles.locationContextRow}>
            <View style={[styles.locationPill, { backgroundColor: theme.primarySoft, borderColor: theme.primaryBorder }]}>
              <AppIcon name="pin" size={13} color={theme.primary} weight="fill" />
              <Text numberOfLines={1} style={[styles.locationPillText, { color: theme.primary }]}>
                Đang tìm tại {activeDestination.name}
                {activeDestination.region ? ` · ${activeDestination.region}` : ''}
              </Text>
            </View>

            <Pressable
              onPress={() => setSortSheetOpen(true)}
              accessibilityRole="button"
              accessibilityLabel={`Sắp xếp kết quả: ${activeSortMeta.label}`}
              style={({ pressed }) => [
                styles.sortTriggerBtn,
                {
                  backgroundColor: sortBy === 'relevance' ? theme.bg : theme.primarySoft,
                  borderColor: sortBy === 'relevance' ? theme.borderStrong : theme.primary,
                  opacity: pressed ? 0.85 : 1,
                },
              ]}
            >
              <AppIcon name="sliders" size={13} color={theme.primary} weight="duotone" />
              <Text numberOfLines={1} style={[styles.sortTriggerText, { color: theme.primary }]}>
                {activeSortMeta.shortLabel}
              </Text>
              <AppIcon name="caretDown" size={11} color={theme.primary} weight="bold" />
            </Pressable>
          </View>

          {/* Non-collapsing Category Filter Bar */}
          <View style={styles.filterBarWrap}>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              style={styles.horizontalStrip}
              contentContainerStyle={styles.filterRow}
            >
              {SEARCH_CATEGORIES.map(tab => {
                const active = category === tab.id;
                return (
                  <Pressable
                    key={tab.id}
                    onPress={() => setCategory(tab.id)}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    style={[
                      styles.filterChip,
                      {
                        backgroundColor: active ? theme.primary : theme.bg,
                        borderColor: active ? theme.primary : theme.border,
                      },
                    ]}
                  >
                    <AppIcon
                      name={tab.icon}
                      size={14}
                      color={active ? '#FFFFFF' : theme.paletteSteel}
                      weight="fill"
                    />
                    <Text
                      numberOfLines={1}
                      style={[styles.filterText, { color: active ? '#FFFFFF' : theme.ink }]}
                    >
                      {tab.label}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>
        </View>
      </View>

      {/* Main Scrollable Body */}
      <ScrollView
        style={styles.mainScroll}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          styles.scrollContent,
          { maxWidth: contentMaxWidth, paddingHorizontal: isDesktop ? spacing.xl : spacing.md },
        ]}
      >
        {!isSearchingMode ? (
          <>
            {/* 1. Prominent Recent Search History */}
            <View style={[styles.historyCard, { backgroundColor: theme.surface, borderColor: theme.border }]}>
              <View style={styles.sectionHeaderRow}>
                <View style={styles.sectionTitleGroup}>
                  <View style={[styles.sectionIconBox, { backgroundColor: theme.primarySoft }]}>
                    <AppIcon name="clock" size={16} color={theme.primary} weight="duotone" />
                  </View>
                  <Text style={[styles.sectionTitle, { color: theme.ink }]}>Tìm kiếm gần đây</Text>
                </View>

                {visibleHistory.length > 0 && (
                  <Pressable
                    onPress={() => void handleClearAllHistory()}
                    hitSlop={8}
                    accessibilityRole="button"
                    accessibilityLabel="Xóa toàn bộ lịch sử tìm kiếm"
                  >
                    <Text style={[styles.clearAllText, { color: theme.primary }]}>Xóa tất cả</Text>
                  </Pressable>
                )}
              </View>

              {visibleHistory.length > 0 ? (
                <View style={styles.historyWrap}>
                  {visibleHistory.map(item => (
                    <View
                      key={item.id}
                      style={[
                        styles.historyChip,
                        { backgroundColor: theme.bg, borderColor: theme.border },
                      ]}
                    >
                      <Pressable
                        onPress={() => void handleHistoryPress(item)}
                        style={styles.historyChipMain}
                      >
                        <AppIcon
                          name={item.kind === 'PLACE' ? 'compass' : 'clock'}
                          size={14}
                          color={theme.primary}
                          weight="duotone"
                        />
                        <Text numberOfLines={1} style={[styles.historyChipText, { color: theme.ink }]}>
                          {item.query}
                        </Text>
                      </Pressable>
                      <Pressable
                        onPress={() => void handleRemoveHistory(item.id)}
                        hitSlop={6}
                        accessibilityRole="button"
                        accessibilityLabel={`Xóa ${item.query} khỏi lịch sử`}
                        style={styles.historyChipRemove}
                      >
                        <AppIcon name="close" size={12} color={theme.muted} weight="bold" />
                      </Pressable>
                    </View>
                  ))}
                </View>
              ) : (
                <View style={styles.emptyHistoryWrap}>
                  <Text style={[styles.emptyHistoryHint, { color: theme.muted }]}>
                    Lịch sử tìm kiếm sẽ xuất hiện tại đây. Thử chạm nhanh gợi ý tại {activeDestination.name}:
                  </Text>
                  <View style={styles.historyWrap}>
                    {contextualStarterKeywords.map(keyword => (
                      <Pressable
                        key={keyword}
                        onPress={() => {
                          setQuery(keyword);
                          void saveQueryText(keyword);
                        }}
                        style={[
                          styles.starterChip,
                          { backgroundColor: theme.primarySoft, borderColor: theme.primaryBorder },
                        ]}
                      >
                        <AppIcon name="search" size={12} color={theme.primary} weight="bold" />
                        <Text style={[styles.starterChipText, { color: theme.primary }]}>{keyword}</Text>
                      </Pressable>
                    ))}
                  </View>
                </View>
              )}
            </View>

            {/* 2. Contextual Visual Place Suggestions — 2-Column Photo Grid for Active Location */}
            <View style={styles.gridSection}>
              <View style={styles.sectionHeaderRow}>
                <View style={styles.sectionTitleGroup}>
                  <View style={[styles.sectionIconBox, { backgroundColor: theme.primarySoft }]}>
                    <AppIcon name="sparkle" size={16} color={theme.primary} weight="duotone" />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.sectionTitle, { color: theme.ink }]}>
                      Gợi ý khám phá tại {activeDestination.name}
                    </Text>
                    <Text style={[styles.sectionSub, { color: theme.muted }]}>
                      Địa điểm nổi bật theo vị trí bạn đang chọn
                    </Text>
                  </View>
                </View>
              </View>

              {/* Quick Sort Strip for Contextual Suggestions */}
              <View style={styles.sortBarWrap}>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  style={styles.horizontalStrip}
                  contentContainerStyle={styles.sortRow}
                >
                  {SEARCH_SORT_OPTIONS.map(opt => {
                    const active = sortBy === opt.id;
                    return (
                      <Pressable
                        key={opt.id}
                        onPress={() => setSortBy(opt.id)}
                        accessibilityRole="button"
                        accessibilityState={{ selected: active }}
                        style={[
                          styles.sortChip,
                          {
                            backgroundColor: active ? theme.primarySoft : theme.surface,
                            borderColor: active ? theme.primary : theme.border,
                          },
                        ]}
                      >
                        <Text
                          numberOfLines={1}
                          style={[
                            styles.sortChipText,
                            { color: active ? theme.primary : theme.inkSecondary },
                          ]}
                        >
                          {opt.shortLabel}
                        </Text>
                      </Pressable>
                    );
                  })}
                </ScrollView>
              </View>

              {loadingSuggestions ? (
                <View style={styles.loaderBox}>
                  <ActivityIndicator size="small" color={theme.primary} />
                  <Text style={[styles.loaderText, { color: theme.muted }]}>
                    Đang tải gợi ý hình ảnh tại {activeDestination.name}...
                  </Text>
                </View>
              ) : suggestedPlaceRows.length > 0 ? (
                <View style={styles.gridRows}>
                  {suggestedPlaceRows.map((row, rowIdx) => (
                    <View key={row[0]?.place_id ?? `s-row-${rowIdx}`} style={styles.gridRow}>
                      {row.map((place, colIdx) =>
                        place ? renderPlaceGridCard(place) : <View key={`s-pad-${rowIdx}-${colIdx}`} style={styles.gridSpacer} />
                      )}
                    </View>
                  ))}
                </View>
              ) : (
                <Text style={[styles.emptyHint, { color: theme.muted }]}>
                  Chưa có gợi ý trong danh mục này tại {activeDestination.name}.
                </Text>
              )}
            </View>
          </>
        ) : (
          /* Live Contextual Search Results (2-Column Visual Grid) */
          <>
            {loadingResults ? (
              <View style={styles.loaderBox}>
                <ActivityIndicator size="small" color={theme.primary} />
                <Text style={[styles.loaderText, { color: theme.muted }]}>
                  Đang tìm &ldquo;{trimmedQuery}&rdquo; tại {activeDestination.name}...
                </Text>
              </View>
            ) : (
              <>
                {matchedPlaceRows.length > 0 ? (
                  <View style={styles.gridSection}>
                    <View style={styles.sectionHeaderRow}>
                      <Text style={[styles.resultHeading, { color: theme.muted }]}>
                        KẾT QUẢ TẠI {activeDestination.name.toUpperCase()} ({matchedTotal})
                      </Text>
                      <Pressable onPress={() => void handleOpenMapWithQuery()} hitSlop={8}>
                        <Text style={[styles.clearAllText, { color: theme.primary }]}>Xem trên bản đồ</Text>
                      </Pressable>
                    </View>

                    {/* Standard Sorting System Bar */}
                    <View style={styles.sortBarWrap}>
                      <ScrollView
                        horizontal
                        showsHorizontalScrollIndicator={false}
                        style={styles.horizontalStrip}
                        contentContainerStyle={styles.sortRow}
                      >
                        {SEARCH_SORT_OPTIONS.map(opt => {
                          const active = sortBy === opt.id;
                          return (
                            <Pressable
                              key={opt.id}
                              onPress={() => setSortBy(opt.id)}
                              accessibilityRole="button"
                              accessibilityState={{ selected: active }}
                              style={[
                                styles.sortChip,
                                {
                                  backgroundColor: active ? theme.primarySoft : theme.surface,
                                  borderColor: active ? theme.primary : theme.border,
                                },
                              ]}
                            >
                              <Text
                                numberOfLines={1}
                                style={[
                                  styles.sortChipText,
                                  { color: active ? theme.primary : theme.inkSecondary },
                                ]}
                              >
                                {opt.shortLabel}
                              </Text>
                            </Pressable>
                          );
                        })}
                      </ScrollView>
                    </View>

                    <View style={styles.gridRows}>
                      {matchedPlaceRows.map((row, rowIdx) => (
                        <View key={row[0]?.place_id ?? `m-row-${rowIdx}`} style={styles.gridRow}>
                          {row.map((place, colIdx) =>
                            place ? renderPlaceGridCard(place) : <View key={`m-pad-${rowIdx}-${colIdx}`} style={styles.gridSpacer} />
                          )}
                        </View>
                      ))}
                    </View>

                    <Pressable
                      onPress={() => void handleOpenMapWithQuery()}
                      style={[styles.mapCtaBtn, { backgroundColor: theme.primary }]}
                    >
                      <AppIcon name="map" size={18} color="#FFFFFF" weight="duotone" />
                      <Text style={styles.mapCtaText}>
                        Xem tất cả {matchedTotal} kết quả trên Bản đồ
                      </Text>
                    </Pressable>
                  </View>
                ) : (
                  <View style={[styles.emptyStateCard, { backgroundColor: theme.surface, borderColor: theme.border }]}>
                    <View style={[styles.emptyIconCircle, { backgroundColor: theme.primarySoft }]}>
                      <AppIcon name="search" size={28} color={theme.primary} weight="duotone" />
                    </View>
                    <Text style={[styles.emptyTitle, { color: theme.ink }]}>
                      Chưa tìm thấy &ldquo;{trimmedQuery}&rdquo; tại {activeDestination.name}
                    </Text>
                    <Text style={[styles.emptySub, { color: theme.muted }]}>
                      Thử từ khóa khác, chọn mục &ldquo;Tất cả&rdquo;, hoặc hỏi Trợ lý du lịch AI để được gợi ý chi tiết.
                    </Text>
                    <View style={styles.emptyActions}>
                      {category !== 'ALL' && (
                        <Pressable
                          onPress={() => setCategory('ALL')}
                          style={[styles.emptyActionBtn, { backgroundColor: theme.primarySoft, borderColor: theme.primaryBorder }]}
                        >
                          <Text style={[styles.emptyActionText, { color: theme.primary }]}>Xem tất cả danh mục</Text>
                        </Pressable>
                      )}
                      <Pressable
                        onPress={() => {
                          void saveQueryText(trimmedQuery);
                          router.replace('/(tabs)/assistant');
                        }}
                        style={[styles.emptyActionBtn, { backgroundColor: theme.primary, borderColor: theme.primary }]}
                      >
                        <AppIcon name="sparkle" size={14} color="#FFFFFF" weight="fill" />
                        <Text style={[styles.emptyActionText, { color: '#FFFFFF' }]}>Hỏi Trợ lý AI</Text>
                      </Pressable>
                    </View>
                  </View>
                )}
              </>
            )}
          </>
        )}
      </ScrollView>

      {/* Sort Options Bottom Sheet Modal */}
      <Modal
        visible={sortSheetOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setSortSheetOpen(false)}
      >
        <View style={styles.modalRoot}>
          <Pressable
            style={[StyleSheet.absoluteFill, { backgroundColor: theme.scrim }]}
            onPress={() => setSortSheetOpen(false)}
          />
          <View style={[styles.sortSheet, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            <View style={[styles.sortSheetHandle, { backgroundColor: theme.borderStrong }]} />
            <View style={styles.sortSheetHeader}>
              <Text style={[styles.sortSheetTitle, { color: theme.ink }]}>Sắp xếp kết quả</Text>
              <Pressable
                onPress={() => setSortSheetOpen(false)}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Đóng tùy chọn sắp xếp"
                style={[styles.sortSheetClose, { backgroundColor: theme.surface, borderColor: theme.border }]}
              >
                <AppIcon name="close" size={16} color={theme.ink} weight="bold" />
              </Pressable>
            </View>

            <View style={styles.sortOptionList}>
              {SEARCH_SORT_OPTIONS.map(opt => {
                const active = sortBy === opt.id;
                return (
                  <Pressable
                    key={opt.id}
                    onPress={() => {
                      setSortBy(opt.id);
                      setSortSheetOpen(false);
                    }}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: active }}
                    style={({ pressed }) => [
                      styles.sortOptionRow,
                      {
                        backgroundColor: active ? theme.primarySoft : theme.bg,
                        borderColor: active ? theme.primary : theme.border,
                        opacity: pressed ? 0.88 : 1,
                      },
                    ]}
                  >
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text
                        style={[
                          styles.sortOptionLabel,
                          { color: active ? theme.primary : theme.ink },
                        ]}
                      >
                        {opt.label}
                      </Text>
                      <Text style={[styles.sortOptionDesc, { color: theme.muted }]}>
                        {opt.description}
                      </Text>
                    </View>
                    <View
                      style={[
                        styles.sortRadioDot,
                        {
                          borderColor: active ? theme.primary : theme.borderStrong,
                          backgroundColor: active ? theme.primary : 'transparent',
                        },
                      ]}
                    >
                      {active && <AppIcon name="check" size={12} color="#FFFFFF" weight="bold" />}
                    </View>
                  </Pressable>
                );
              })}
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  headerSurface: {
    borderBottomWidth: 1,
    paddingHorizontal: spacing.md,
    paddingTop: 10,
    paddingBottom: 10,
    flexShrink: 0,
  },
  headerInner: {
    width: '100%',
    maxWidth: 760,
    alignSelf: 'center',
    gap: 8,
  },
  searchBarRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  backBtn: {
    width: 42,
    height: 42,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  inputShell: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    height: 42,
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 12,
  },
  textInput: {
    flex: 1,
    fontSize: 14,
    fontFamily: fonts.sans,
    paddingVertical: 0,
  },
  clearCircle: {
    width: 24,
    height: 24,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  locationContextRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  locationPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    height: 30,
    paddingHorizontal: 10,
    borderRadius: 8,
    borderWidth: 1,
    flexShrink: 1,
  },
  locationPillText: {
    fontSize: 11.5,
    fontFamily: fonts.sansBold,
    includeFontPadding: false,
  },
  sortTriggerBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    height: 30,
    paddingHorizontal: 10,
    borderRadius: 8,
    borderWidth: 1,
    flexShrink: 0,
  },
  sortTriggerText: {
    fontSize: 11.5,
    fontFamily: fonts.sansBold,
    includeFontPadding: false,
  },
  sortBarWrap: {
    flexShrink: 0,
    minHeight: 34,
    justifyContent: 'center',
  },
  sortRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingVertical: 1,
    paddingRight: 8,
  },
  sortChip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    height: 32,
    paddingHorizontal: 11,
    borderRadius: 8,
    borderWidth: 1,
    flexShrink: 0,
  },
  sortChipText: {
    fontSize: 12,
    fontFamily: fonts.sansSemiBold,
    includeFontPadding: false,
  },
  filterBarWrap: {
    flexShrink: 0,
    minHeight: 36,
    justifyContent: 'center',
  },
  horizontalStrip: {
    flexGrow: 0,
    flexShrink: 0,
  },
  filterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingVertical: 1,
    paddingRight: 8,
  },
  filterChip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    height: 34,
    paddingHorizontal: 11,
    borderRadius: 8,
    borderWidth: 1,
    flexShrink: 0,
  },
  filterText: {
    fontSize: 12.5,
    fontFamily: fonts.sansSemiBold,
    includeFontPadding: false,
  },
  mainScroll: {
    flex: 1,
  },
  scrollContent: {
    padding: spacing.md,
    paddingBottom: 32,
    gap: 22,
    width: '100%',
    maxWidth: 760,
    alignSelf: 'center',
  },
  historyCard: {
    borderRadius: surfaceMetrics.cardRadius,
    borderWidth: 1,
    padding: 16,
    gap: 12,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  sectionTitleGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
  },
  sectionIconBox: {
    width: surfaceMetrics.iconBoxSize,
    height: surfaceMetrics.iconBoxSize,
    borderRadius: surfaceMetrics.iconBoxRadius,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  sectionTitle: {
    fontSize: surfaceMetrics.sectionTitleSize,
    lineHeight: surfaceMetrics.sectionTitleLineHeight,
    fontFamily: fonts.sansBold,
    letterSpacing: -0.25,
  },
  sectionSub: {
    fontSize: 12,
    lineHeight: 19,
    fontFamily: fonts.sans,
    marginTop: 2,
  },
  clearAllText: {
    fontSize: 12.5,
    fontFamily: fonts.sansBold,
  },
  historyWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  historyChip: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 8,
    borderWidth: 1,
    paddingLeft: 10,
    paddingRight: 5,
    height: 34,
    maxWidth: '100%',
  },
  historyChipMain: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 4,
    paddingRight: 6,
    flexShrink: 1,
  },
  historyChipText: {
    fontSize: 12.5,
    fontFamily: fonts.sansSemiBold,
    maxWidth: 210,
    includeFontPadding: false,
  },
  historyChipRemove: {
    width: 24,
    height: 24,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyHistoryWrap: {
    gap: 10,
  },
  emptyHistoryHint: {
    fontSize: 13,
    fontFamily: fonts.sans,
    lineHeight: 21,
  },
  starterChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    height: 32,
    paddingHorizontal: 10,
    borderRadius: 8,
    borderWidth: 1,
  },
  starterChipText: {
    fontSize: 12,
    fontFamily: fonts.sansSemiBold,
    includeFontPadding: false,
  },
  gridSection: {
    gap: 12,
  },
  resultHeading: {
    fontSize: 11.5,
    fontFamily: fonts.monoBold,
    letterSpacing: 0.4,
  },
  gridRows: {
    gap: 10,
  },
  gridRow: {
    flexDirection: 'row',
    gap: 10,
  },
  gridSpacer: {
    flex: 1,
  },
  fallbackMedia: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  placeGridCard: {
    flex: 1,
    aspectRatio: 4 / 5,
    borderRadius: surfaceMetrics.cardRadius,
    borderWidth: 1,
    overflow: 'hidden',
    position: 'relative',
  },
  placeGridTopRow: {
    position: 'absolute',
    top: 10,
    left: 10,
    right: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
    zIndex: 3,
  },
  catOverlay: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    height: 24,
    paddingHorizontal: 8,
    borderRadius: 8,
    backgroundColor: '#FFFFFF',
    maxWidth: '68%',
  },
  catOverlayText: {
    fontSize: 10.5,
    fontFamily: fonts.sansExtraBold,
    includeFontPadding: false,
  },
  gridHeartBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  placeGridBottom: {
    position: 'absolute',
    left: 10,
    right: 10,
    bottom: 10,
    gap: 7,
    zIndex: 2,
  },
  placeGridTagRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 4,
  },
  placeGridChip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    height: 20,
    paddingHorizontal: 6,
    borderRadius: 6,
    backgroundColor: 'rgba(239, 243, 255, 0.92)',
    maxWidth: 120,
  },
  placeGridChipText: {
    fontSize: 10.5,
    fontFamily: fonts.sansBold,
    color: '#072549',
    includeFontPadding: false,
  },
  placeGridTitle: {
    color: '#FFFFFF',
    fontSize: 14.5,
    fontFamily: fonts.sansExtraBold,
    lineHeight: 21,
    letterSpacing: -0.2,
  },
  placeGridMeta: {
    color: 'rgba(239, 243, 255, 0.92)',
    fontSize: 11.5,
    lineHeight: 18,
    fontFamily: fonts.sansSemiBold,
    includeFontPadding: false,
  },
  loaderBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 26,
  },
  loaderText: {
    fontSize: 13,
    fontFamily: fonts.sans,
  },
  emptyHint: {
    fontSize: 13,
    fontFamily: fonts.sans,
    textAlign: 'center',
    paddingVertical: 18,
  },
  emptyStateCard: {
    borderRadius: surfaceMetrics.cardRadius,
    borderWidth: 1,
    padding: 22,
    alignItems: 'center',
    gap: 10,
  },
  emptyIconCircle: {
    width: 48,
    height: 48,
    borderRadius: surfaceMetrics.tileRadius,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyTitle: {
    fontSize: 15.5,
    fontFamily: fonts.sansBold,
    textAlign: 'center',
  },
  emptySub: {
    fontSize: 13,
    fontFamily: fonts.sans,
    textAlign: 'center',
    lineHeight: 22,
  },
  emptyActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 8,
    marginTop: 4,
  },
  emptyActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    height: 38,
    paddingHorizontal: 14,
    borderRadius: 10,
    borderWidth: 1,
  },
  emptyActionText: {
    fontSize: 13,
    fontFamily: fonts.sansBold,
    includeFontPadding: false,
  },
  mapCtaBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    height: 44,
    borderRadius: 10,
    paddingHorizontal: 18,
    marginTop: 4,
  },
  mapCtaText: {
    color: '#FFFFFF',
    fontSize: 13.5,
    fontFamily: fonts.sansBold,
    includeFontPadding: false,
  },
  modalRoot: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  sortSheet: {
    borderTopLeftRadius: surfaceMetrics.sheetRadius,
    borderTopRightRadius: surfaceMetrics.sheetRadius,
    borderTopWidth: 1,
    paddingHorizontal: spacing.md,
    paddingTop: 10,
    paddingBottom: 24,
    gap: 14,
    width: '100%',
    maxWidth: 680,
    alignSelf: 'center',
  },
  sortSheetHandle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    alignSelf: 'center',
  },
  sortSheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sortSheetTitle: {
    fontSize: 19,
    fontFamily: fonts.sansBold,
    letterSpacing: -0.3,
  },
  sortSheetClose: {
    width: surfaceMetrics.closeBtnSize,
    height: surfaceMetrics.closeBtnSize,
    borderRadius: surfaceMetrics.controlRadius,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sortOptionList: {
    gap: 8,
  },
  sortOptionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: surfaceMetrics.tileRadius,
    borderWidth: 1,
  },
  sortOptionLabel: {
    fontSize: 14,
    fontFamily: fonts.sansBold,
  },
  sortOptionDesc: {
    fontSize: 12.5,
    fontFamily: fonts.sans,
    lineHeight: 20,
  },
  sortRadioDot: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
});
