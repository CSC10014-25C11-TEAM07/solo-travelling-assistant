import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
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
  IconBadge,
  RefreshPillButton,
} from '@/components/ui/travel-primitives';
import { PlaceCard } from '@/components/v2/PlaceCard';
import { PlanBuilderModal } from '@/components/v2/PlanBuilderModal';
import { SocialImportModal } from '@/components/v2/SocialImportModal';
import { useAssistant } from '@/features/v2/context';
import { fetchRichPlaces, type RichPlace } from '@/services/v2-api';
import { useAppTheme } from '@/theme/ThemeProvider';
import { fonts, radius, spacing, type AppIconName } from '@/theme/highland';

const CATEGORIES: { id: string; label: string; icon: AppIconName }[] = [
  { id: '', label: 'Tất cả', icon: 'grid' },
  { id: 'STAY', label: 'Lưu trú', icon: 'home' },
  { id: 'COFFEE', label: 'Cafe', icon: 'coffee' },
  { id: 'FOOD', label: 'Ẩm thực', icon: 'food' },
  { id: 'SIGHTSEEING', label: 'Tham quan', icon: 'pine' },
  { id: 'EN_ROUTE_REST', label: 'Trạm QL20', icon: 'signpost' },
  { id: 'UTILITY', label: 'Y tế & Cứu hộ', icon: 'wrench' },
];

function deterministicShuffle<T>(items: T[], seed: number): T[] {
  if (seed === 0 || items.length <= 1) return items;
  const copy = [...items];
  let s = seed * 2654435761;
  for (let i = copy.length - 1; i > 0; i--) {
    s = (s ^ (s << 13)) >>> 0;
    s = (s ^ (s >>> 17)) >>> 0;
    s = (s ^ (s << 5)) >>> 0;
    const j = s % (i + 1);
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return copy;
}

export default function ExploreScreen() {
  const params = useLocalSearchParams<{ cat?: string }>();
  const { selectedStayId, selectedStayName, setSelectedStay, setEnriched } = useAssistant();
  const { theme } = useAppTheme();
  const insets = useSafeAreaInsets();
  const [pickedCat, setPickedCat] = useState<{ param: string | undefined; value: string } | null>(null);
  const category =
    pickedCat && pickedCat.param === params.cat
      ? pickedCat.value
      : params.cat
        ? String(params.cat)
        : '';
  const setCategory = (value: string) => setPickedCat({ param: params.cat, value });
  const [search, setSearch] = useState('');
  const [indoorOnly, setIndoorOnly] = useState(false);
  const [easyOnly, setEasyOnly] = useState(false);
  const [viewMode, setViewMode] = useState<'LIST' | 'MAP'>('LIST');
  const [places, setPlaces] = useState<RichPlace[]>([]);
  const [shuffleSeed, setShuffleSeed] = useState(0);
  const [loading, setLoading] = useState(true);
  const [socialOpen, setSocialOpen] = useState(false);
  const [planOpen, setPlanOpen] = useState(false);
  const [stayNotice, setStayNotice] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchRichPlaces({
        category: category || undefined,
        q: search.trim() || undefined,
        environment: indoorOnly ? 'INDOOR' : undefined,
        road_difficulty: easyOnly ? 'EASY' : undefined,
        limit: 200,
      });
      setPlaces(res.places);
    } catch {
      setPlaces([]);
    } finally {
      setLoading(false);
    }
  }, [category, search, indoorOnly, easyOnly]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void load();
    }, 180);
    return () => clearTimeout(timer);
  }, [load]);

  const displayPlaces = useMemo(
    () => deterministicShuffle(places, shuffleSeed),
    [places, shuffleSeed]
  );

  const hasFilters = Boolean(category || search.trim() || indoorOnly || easyOnly);

  return (
    <SylvanScene>
      <SafeAreaView style={styles.screen} edges={['top']}>
        <View style={styles.container}>
          {/* Editorial Header */}
          <View style={styles.topHeader}>
            <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
              <Text style={[styles.eyebrow, { color: theme.pine }]} numberOfLines={1}>
                KHO DỮ LIỆU ĐÀ LẠT & QL20
              </Text>
              <View style={styles.titleRow}>
                <Text
                  accessibilityRole="header"
                  style={[styles.title, { color: theme.ink }]}
                  numberOfLines={1}
                >
                  Khám phá
                </Text>
                <View style={[styles.countPill, { backgroundColor: theme.pineSoft, borderColor: theme.pineBorder }]}>
                  <Text style={[styles.countText, { color: theme.pine }]}>{places.length}</Text>
                </View>
              </View>
            </View>
            <View style={styles.headerActions}>
              <RefreshPillButton
                compact
                label="Làm mới"
                onPress={() => setShuffleSeed(s => s + 1)}
              />
              <LiquidGlassPressable
                onPress={() => setSocialOpen(true)}
                accessibilityRole="button"
                accessibilityLabel="Dán bài review mạng xã hội"
              >
                <LiquidGlassCard
                  variant="tinted"
                  tintBg={theme.accentSoft}
                  tintBorder={theme.accentBorder}
                  borderRadius={radius.pill}
                  contentStyle={styles.importBtn}
                >
                  <AppIcon name="article" size={14} color={theme.accentDark} weight="duotone" />
                  <Text style={[styles.importText, { color: theme.accentDark }]}>Review</Text>
                </LiquidGlassCard>
              </LiquidGlassPressable>
            </View>
          </View>

          {/* Liquid Glass Search & View Switcher Bar */}
          <View style={styles.searchRow}>
            <LiquidGlassCard
              variant="surface"
              borderRadius={radius.md}
              style={{ flex: 1 }}
              contentStyle={styles.searchShell}
            >
              <AppIcon name="search" size={18} color={theme.muted} weight="duotone" />
              <TextInput
                value={search}
                onChangeText={setSearch}
                accessibilityLabel="Tìm kiếm địa điểm Đà Lạt"
                placeholder="Tìm homestay, cafe săn mây, lẩu gà lá é…"
                placeholderTextColor={theme.muted}
                style={[styles.searchInput, { color: theme.ink }]}
              />
              {search.length > 0 && (
                <Pressable
                  onPress={() => setSearch('')}
                  accessibilityRole="button"
                  accessibilityLabel="Xóa từ khóa tìm kiếm"
                  hitSlop={8}
                >
                  <AppIcon name="close" size={16} color={theme.muted} weight="bold" />
                </Pressable>
              )}
            </LiquidGlassCard>

            <LiquidGlassPressable
              onPress={() => setViewMode(v => (v === 'LIST' ? 'MAP' : 'LIST'))}
              accessibilityRole="button"
              accessibilityLabel={viewMode === 'LIST' ? 'Chuyển sang xem bản đồ' : 'Chuyển sang xem danh sách'}
              style={[styles.modeToggle, { backgroundColor: theme.pine }]}
            >
              <AppIcon
                name={viewMode === 'LIST' ? 'map' : 'list'}
                size={17}
                color={theme.onPine}
                weight="duotone"
              />
              <Text style={[styles.modeToggleText, { color: theme.onPine }]}>
                {viewMode === 'LIST' ? 'Bản đồ' : 'Danh sách'}
              </Text>
            </LiquidGlassPressable>
          </View>

          {/* Category Filter Chips — Fixed non-shrinking wrapper prevents web clipping! */}
          <View style={styles.chipsWrap}>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.chipsRow}
            >
              {CATEGORIES.map(c => {
                const active = category === c.id;
                return (
                  <Pressable
                    key={c.id || 'ALL'}
                    onPress={() => setCategory(c.id)}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    style={({ pressed }) => [
                      styles.chip,
                      {
                        backgroundColor: active ? theme.pine : theme.glassSurface,
                        borderColor: active ? theme.pine : theme.border,
                        opacity: pressed ? 0.82 : 1,
                      },
                    ]}
                  >
                    <AppIcon
                      name={c.icon}
                      size={15}
                      color={active ? theme.onPine : theme.pine}
                      weight={active ? 'fill' : 'duotone'}
                    />
                    <Text
                      style={[
                        styles.chipText,
                        { color: active ? theme.onPine : theme.ink },
                      ]}
                    >
                      {c.label}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>

          {/* Smart secondary toggles */}
          <View style={styles.togglesRow}>
            <Pressable
              onPress={() => setIndoorOnly(v => !v)}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: indoorOnly }}
              style={({ pressed }) => [
                styles.filterToggle,
                {
                  backgroundColor: indoorOnly ? theme.pineSoft : theme.glassSurface,
                  borderColor: indoorOnly ? theme.pine : theme.border,
                  opacity: pressed ? 0.82 : 1,
                },
              ]}
            >
              <AppIcon
                name={indoorOnly ? 'checkCircle' : 'umbrella'}
                size={15}
                color={indoorOnly ? theme.pine : theme.muted}
                weight={indoorOnly ? 'fill' : 'duotone'}
              />
              <Text
                style={[
                  styles.filterToggleText,
                  { color: indoorOnly ? theme.pine : theme.inkSecondary },
                ]}
              >
                Trong nhà (tránh mưa)
              </Text>
            </Pressable>

            <Pressable
              onPress={() => setEasyOnly(v => !v)}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: easyOnly }}
              style={({ pressed }) => [
                styles.filterToggle,
                {
                  backgroundColor: easyOnly ? theme.pineSoft : theme.glassSurface,
                  borderColor: easyOnly ? theme.pine : theme.border,
                  opacity: pressed ? 0.82 : 1,
                },
              ]}
            >
              <AppIcon
                name={easyOnly ? 'checkCircle' : 'shield'}
                size={15}
                color={easyOnly ? theme.pine : theme.muted}
                weight={easyOnly ? 'fill' : 'duotone'}
              />
              <Text
                style={[
                  styles.filterToggleText,
                  { color: easyOnly ? theme.pine : theme.inkSecondary },
                ]}
              >
                Đường dễ (tay lái mới)
              </Text>
            </Pressable>
          </View>

          {/* Persistent Selected Stay Confirmation Banner (Feedback #3) */}
          {(stayNotice || (category === 'STAY' && selectedStayName)) && (
            <View style={{ paddingHorizontal: spacing.md, marginBottom: 8 }}>
              <LiquidGlassCard
                variant="tinted"
                tintBg={theme.pineSoft}
                tintBorder={theme.pineBorder}
                borderRadius={radius.md}
                contentStyle={styles.stayBanner}
              >
                <AppIcon name="checkCircle" size={18} color={theme.pine} weight="fill" />
                <Text style={[styles.stayBannerText, { color: theme.ink }]} numberOfLines={2}>
                  {stayNotice || `Đã chọn lưu trú: ${selectedStayName} (tự điền sẵn khi tạo lịch)`}
                </Text>
                <Pressable
                  onPress={() => setPlanOpen(true)}
                  style={[styles.stayPlanBtn, { backgroundColor: theme.pine }]}
                >
                  <Text style={[styles.stayPlanBtnText, { color: theme.onPine }]}>Lập lịch</Text>
                </Pressable>
              </LiquidGlassCard>
            </View>
          )}

          {loading ? (
            <View style={styles.center}>
              <ActivityIndicator color={theme.pine} size="large" />
            </View>
          ) : viewMode === 'MAP' ? (
            <View style={{ flex: 1, paddingHorizontal: spacing.md, paddingBottom: Math.max(insets.bottom, 16) + 90 }}>
              <LiveJourneyMap
                height={470}
                markers={displayPlaces.slice(0, 60).map(p => ({
                  id: p.place_id,
                  name: p.name,
                  lat: p.lat,
                  lng: p.lng,
                  category: p.category,
                  subtitle: `${p.address} · ★ ${p.rating}`,
                }))}
                onSelectMarker={id => router.push(`/place/${id}`)}
              />
            </View>
          ) : (
            <ScrollView
              contentContainerStyle={[
                styles.listBody,
                { paddingBottom: Math.max(insets.bottom, 16) + 102 },
              ]}
              showsVerticalScrollIndicator={false}
            >
              {displayPlaces.length === 0 ? (
                <LiquidGlassCard variant="surface" contentStyle={styles.emptyBox}>
                  <IconBadge name="search" color={theme.muted} bg={theme.surfaceMuted} size="lg" />
                  <Text style={[styles.emptyTitle, { color: theme.ink }]}>
                    Không tìm thấy địa điểm phù hợp
                  </Text>
                  <Text style={[styles.emptyText, { color: theme.muted }]}>
                    Thử bỏ bớt bộ lọc hoặc đổi từ khóa để xem thêm gợi ý tại Đà Lạt.
                  </Text>
                  {hasFilters && (
                    <Pressable
                      onPress={() => {
                        setCategory('');
                        setSearch('');
                        setIndoorOnly(false);
                        setEasyOnly(false);
                      }}
                      accessibilityRole="button"
                      style={[
                        styles.resetBtn,
                        { backgroundColor: theme.pineSoft, borderColor: theme.pineBorder },
                      ]}
                    >
                      <Text style={[styles.resetBtnText, { color: theme.pine }]}>Đặt lại bộ lọc</Text>
                    </Pressable>
                  )}
                </LiquidGlassCard>
              ) : (
                displayPlaces.map(item => (
                  <PlaceCard
                    key={item.place_id}
                    place={item}
                    selectedStay={selectedStayId === item.place_id}
                    onPress={() => router.push(`/place/${item.place_id}`)}
                    primaryAction={
                      item.category === 'STAY'
                        ? {
                            label:
                              selectedStayId === item.place_id
                                ? 'Đang chọn làm điểm lưu trú'
                                : 'Chọn làm Homestay cho chuyến đi',
                            onPress: () => {
                              setSelectedStay(item.place_id, item.name, item);
                              setStayNotice(
                                `Đã chọn "${item.name}" — tự động điền sẵn trong Studio Lập Kế Hoạch!`
                              );
                            },
                          }
                        : undefined
                    }
                  />
                ))
              )}
            </ScrollView>
          )}
        </View>

        <SocialImportModal
          visible={socialOpen}
          onClose={() => setSocialOpen(false)}
          onImported={() => void load()}
        />

        <PlanBuilderModal
          visible={planOpen}
          onClose={() => setPlanOpen(false)}
          onConfirmed={confirmed => {
            setEnriched(confirmed);
            router.push('/(tabs)/trip');
          }}
        />
      </SafeAreaView>
    </SylvanScene>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  container: { flex: 1, width: '100%', maxWidth: 740, alignSelf: 'center' },
  topHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.md,
    paddingTop: spacing.sm,
    paddingBottom: spacing.xs,
    gap: 8,
  },
  eyebrow: {
    fontSize: 10.5,
    fontFamily: fonts.monoBold,
    letterSpacing: 0.8,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  title: {
    fontSize: 23,
    fontFamily: fonts.serifBold,
    letterSpacing: -0.4,
    flexShrink: 1,
  },
  countPill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: radius.pill,
    borderWidth: 1,
  },
  countText: {
    fontSize: 11.5,
    fontFamily: fonts.monoBold,
    fontVariant: ['tabular-nums'],
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 0,
  },
  importBtn: {
    minHeight: 32,
    paddingHorizontal: 10,
    paddingVertical: 5,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  importText: {
    fontSize: 12,
    fontFamily: fonts.sansBold,
  },
  searchRow: {
    flexDirection: 'row',
    gap: 8,
    paddingHorizontal: spacing.md,
    marginBottom: 10,
  },
  searchShell: {
    minHeight: 46,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    fontFamily: fonts.sans,
    paddingVertical: 10,
  },
  modeToggle: {
    minHeight: 46,
    paddingHorizontal: 14,
    borderRadius: radius.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  modeToggleText: {
    fontSize: 13,
    fontFamily: fonts.sansBold,
  },
  chipsWrap: {
    height: 48,
    flexShrink: 0,
    justifyContent: 'center',
    marginBottom: 4,
  },
  chipsRow: {
    paddingHorizontal: spacing.md,
    gap: 8,
    alignItems: 'center',
  },
  chip: {
    height: 40,
    paddingHorizontal: 13,
    borderRadius: radius.pill,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  chipText: {
    fontSize: 13,
    fontFamily: fonts.sansSemiBold,
  },
  togglesRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    paddingHorizontal: spacing.md,
    paddingBottom: 10,
    flexShrink: 0,
  },
  filterToggle: {
    minHeight: 38,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: radius.sm,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  filterToggleText: {
    fontSize: 12,
    fontFamily: fonts.sansSemiBold,
  },
  stayBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 9,
    gap: 8,
  },
  stayBannerText: {
    flex: 1,
    fontSize: 12,
    fontFamily: fonts.sansSemiBold,
    lineHeight: 17,
  },
  stayPlanBtn: {
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: radius.sm,
  },
  stayPlanBtnText: {
    fontSize: 12,
    fontFamily: fonts.sansBold,
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  listBody: {
    paddingHorizontal: spacing.md,
    gap: 14,
  },
  emptyBox: {
    padding: spacing.xl,
    alignItems: 'center',
    gap: 10,
    marginTop: spacing.xs,
  },
  emptyTitle: {
    fontSize: 16,
    fontFamily: fonts.sansBold,
  },
  emptyText: {
    fontSize: 13,
    fontFamily: fonts.sans,
    textAlign: 'center',
    lineHeight: 19,
  },
  resetBtn: {
    marginTop: 4,
    minHeight: 42,
    paddingHorizontal: 16,
    borderRadius: radius.md,
    borderWidth: 1,
    justifyContent: 'center',
  },
  resetBtnText: {
    fontSize: 13,
    fontFamily: fonts.sansBold,
  },
});
