import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Keyboard,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppIcon } from '@/components/ui/AppIcon';
import { resolveAssetUrl } from '@/features/plan/api';
import { useTravel } from '@/features/travel/context';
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
import { fonts, getCategoryMeta, radius, spacing, type AppIconName } from '@/theme/highland';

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

function pairItems<T>(items: T[]): [T, T | null][] {
  const rows: [T, T | null][] = [];
  for (let i = 0; i < items.length; i += 2) {
    rows.push([items[i], items[i + 1] ?? null]);
  }
  return rows;
}

export default function SearchEngineScreen() {
  const params = useLocalSearchParams<{ q?: string; category?: string }>();
  const { theme } = useAppTheme();
  const { activeDestination } = useTravel();

  const initialCat: SearchCategoryId = SEARCH_CATEGORIES.some(c => c.id === params.category)
    ? (params.category as SearchCategoryId)
    : 'ALL';

  const [query, setQuery] = useState(params.q || '');
  const [category, setCategory] = useState<SearchCategoryId>(initialCat);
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
      sort: 'rating',
      lat: activeDestination.center_lat || activeDestination.lat,
      lng: activeDestination.center_lng || activeDestination.lng,
      limit: 16,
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
        sort: 'recommended',
        lat: activeDestination.center_lat || activeDestination.lat,
        lng: activeDestination.center_lng || activeDestination.lng,
        limit: 24,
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

  const suggestedPlaceRows = useMemo(() => pairItems(suggestedPlaces.slice(0, 16)), [suggestedPlaces]);
  const matchedPlaceRows = useMemo(() => pairItems(matchedPlaces), [matchedPlaces]);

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
      },
    });
  }

  function renderPlaceGridCard(place: PlaceV3) {
    const imgUri = resolveAssetUrl(place.image_url);
    const cat = catMetaMap[place.subcategory || place.category] ?? catMetaMap[place.category] ?? catMetaMap.SIGHTSEEING;
    const priceLabel = formatPriceRangeV3(
      place.price_min_vnd,
      place.price_max_vnd,
      place.category === 'STAY' ? '/đêm' : ''
    );

    return (
      <Pressable
        key={place.place_id}
        onPress={() => void handleSelectPlace(place)}
        accessibilityRole="button"
        accessibilityLabel={`${place.name}, ${cat.short}`}
        style={({ pressed }) => [
          styles.placeGridCard,
          {
            backgroundColor: theme.surface,
            borderColor: theme.border,
            opacity: pressed ? 0.92 : 1,
          },
        ]}
      >
        <View style={[styles.placeGridMedia, { backgroundColor: theme.surfaceMuted }]}>
          {imgUri ? (
            <Image
              source={{ uri: imgUri }}
              contentFit="cover"
              transition={200}
              style={StyleSheet.absoluteFill}
            />
          ) : (
            <View style={[StyleSheet.absoluteFill, styles.fallbackMedia, { backgroundColor: cat.bg }]}>
              <AppIcon name={cat.icon} size={26} color={cat.color} weight="duotone" />
            </View>
          )}

          {place.rating > 0 && (
            <View style={styles.ratingOverlay}>
              <AppIcon name="star" size={11} color="#FBBF24" weight="fill" />
              <Text style={styles.ratingOverlayText}>{place.rating.toFixed(1)}</Text>
            </View>
          )}

          <View style={[styles.catOverlay, { backgroundColor: 'rgba(255, 255, 255, 0.92)' }]}>
            <Text style={[styles.catOverlayText, { color: cat.color }]} numberOfLines={1}>
              {cat.short}
            </Text>
          </View>
        </View>

        <View style={styles.placeGridBody}>
          <Text numberOfLines={2} style={[styles.placeGridTitle, { color: theme.ink }]}>
            {place.name}
          </Text>
          <Text numberOfLines={1} style={[styles.placeGridAddr, { color: theme.muted }]}>
            {place.address || activeDestination.name}
          </Text>
          <Text numberOfLines={1} style={[styles.placeGridPrice, { color: theme.primary }]}>
            {priceLabel}
          </Text>
        </View>
      </Pressable>
    );
  }

  return (
    <SafeAreaView edges={['top', 'bottom']} style={[styles.screen, { backgroundColor: theme.bg }]}>
      {/* Sticky Dedicated Search Header */}
      <View style={[styles.headerSurface, { backgroundColor: theme.surface, borderBottomColor: theme.border }]}>
        <View style={styles.headerInner}>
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

          {/* Active Location Context Indicator */}
          <View style={styles.locationContextRow}>
            <View style={[styles.locationPill, { backgroundColor: theme.primarySoft, borderColor: theme.primaryBorder }]}>
              <AppIcon name="pin" size={13} color={theme.primary} weight="fill" />
              <Text numberOfLines={1} style={[styles.locationPillText, { color: theme.primary }]}>
                Đang tìm tại {activeDestination.name}
                {activeDestination.region ? ` · ${activeDestination.region}` : ''}
              </Text>
            </View>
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
                      color={active ? '#FFFFFF' : theme.muted}
                      weight={active ? 'fill' : 'regular'}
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
        contentContainerStyle={styles.scrollContent}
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

              {loadingSuggestions ? (
                <View style={styles.loaderBox}>
                  <ActivityIndicator size="small" color={theme.primary} />
                  <Text style={[styles.loaderText, { color: theme.muted }]}>
                    Đang tải gợi ý hình ảnh tại {activeDestination.name}...
                  </Text>
                </View>
              ) : suggestedPlaceRows.length > 0 ? (
                <View style={styles.gridRows}>
                  {suggestedPlaceRows.map(([left, right]) => (
                    <View key={left.place_id} style={styles.gridRow}>
                      {renderPlaceGridCard(left)}
                      {right ? renderPlaceGridCard(right) : <View style={styles.gridSpacer} />}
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
                    <View style={styles.gridRows}>
                      {matchedPlaceRows.map(([left, right]) => (
                        <View key={left.place_id} style={styles.gridRow}>
                          {renderPlaceGridCard(left)}
                          {right ? renderPlaceGridCard(right) : <View style={styles.gridSpacer} />}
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
    gap: 10,
  },
  backBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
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
    minHeight: 44,
    borderRadius: radius.pill,
    borderWidth: 1.5,
    paddingHorizontal: 14,
  },
  textInput: {
    flex: 1,
    fontSize: 14,
    fontFamily: fonts.sans,
    paddingVertical: 8,
  },
  clearCircle: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  locationContextRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  locationPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radius.pill,
    borderWidth: 1,
  },
  locationPillText: {
    fontSize: 11.5,
    fontFamily: fonts.sansBold,
  },
  filterBarWrap: {
    flexShrink: 0,
    minHeight: 40,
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
    height: 36,
    paddingHorizontal: 13,
    borderRadius: radius.pill,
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
    gap: 18,
    width: '100%',
    maxWidth: 760,
    alignSelf: 'center',
  },
  historyCard: {
    borderRadius: radius.xl,
    borderWidth: 1,
    padding: 14,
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
    width: 32,
    height: 32,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  sectionTitle: {
    fontSize: 15.5,
    fontFamily: fonts.sansBold,
    letterSpacing: -0.2,
  },
  sectionSub: {
    fontSize: 11.5,
    fontFamily: fonts.sans,
    marginTop: 1,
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
    borderRadius: radius.pill,
    borderWidth: 1,
    paddingLeft: 11,
    paddingRight: 6,
    minHeight: 36,
    maxWidth: '100%',
  },
  historyChipMain: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 6,
    paddingRight: 6,
    flexShrink: 1,
  },
  historyChipText: {
    fontSize: 12.5,
    fontFamily: fonts.sansSemiBold,
    maxWidth: 210,
  },
  historyChipRemove: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyHistoryWrap: {
    gap: 10,
  },
  emptyHistoryHint: {
    fontSize: 12.5,
    fontFamily: fonts.sans,
    lineHeight: 18,
  },
  starterChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: radius.pill,
    borderWidth: 1,
  },
  starterChipText: {
    fontSize: 12,
    fontFamily: fonts.sansSemiBold,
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
    borderRadius: radius.lg,
    borderWidth: 1,
    overflow: 'hidden',
    shadowColor: '#0F243D',
    shadowOpacity: 0.06,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 2,
  },
  placeGridMedia: {
    height: 118,
    width: '100%',
    position: 'relative',
    overflow: 'hidden',
  },
  ratingOverlay: {
    position: 'absolute',
    top: 8,
    left: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(15, 36, 61, 0.72)',
  },
  ratingOverlayText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontFamily: fonts.monoBold,
  },
  catOverlay: {
    position: 'absolute',
    top: 8,
    right: 8,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: radius.pill,
    maxWidth: 84,
  },
  catOverlayText: {
    fontSize: 10,
    fontFamily: fonts.sansBold,
  },
  placeGridBody: {
    padding: 10,
    gap: 3,
  },
  placeGridTitle: {
    fontSize: 13,
    fontFamily: fonts.sansBold,
    lineHeight: 17,
    minHeight: 34,
  },
  placeGridAddr: {
    fontSize: 11,
    fontFamily: fonts.sans,
  },
  placeGridPrice: {
    fontSize: 12,
    fontFamily: fonts.monoBold,
    marginTop: 2,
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
    borderRadius: radius.xl,
    borderWidth: 1,
    padding: 22,
    alignItems: 'center',
    gap: 10,
  },
  emptyIconCircle: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyTitle: {
    fontSize: 15.5,
    fontFamily: fonts.sansBold,
    textAlign: 'center',
  },
  emptySub: {
    fontSize: 12.5,
    fontFamily: fonts.sans,
    textAlign: 'center',
    lineHeight: 18,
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
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: radius.pill,
    borderWidth: 1,
  },
  emptyActionText: {
    fontSize: 13,
    fontFamily: fonts.sansBold,
  },
  mapCtaBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    minHeight: 48,
    borderRadius: radius.pill,
    paddingHorizontal: 18,
    marginTop: 4,
    shadowColor: '#006EC7',
    shadowOpacity: 0.22,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 3,
  },
  mapCtaText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontFamily: fonts.sansBold,
  },
});
