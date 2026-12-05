import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { LiveJourneyMap } from '@/components/map/LiveJourneyMap';
import {
  IconBadge,
  cardShadow,
  type IoniconName,
} from '@/components/ui/travel-primitives';
import { PlaceCard } from '@/components/v2/PlaceCard';
import { SocialImportModal } from '@/components/v2/SocialImportModal';
import { useAssistant } from '@/features/v2/context';
import { fetchRichPlaces, type RichPlace } from '@/services/v2-api';
import { useAppTheme } from '@/theme/ThemeProvider';
import { radius, spacing } from '@/theme/highland';

const CATEGORIES: { id: string; label: string; icon: IoniconName }[] = [
  { id: '', label: 'Tất cả', icon: 'apps-outline' },
  { id: 'STAY', label: 'Lưu trú', icon: 'home-outline' },
  { id: 'COFFEE', label: 'Cafe', icon: 'cafe-outline' },
  { id: 'FOOD', label: 'Ẩm thực', icon: 'restaurant-outline' },
  { id: 'SIGHTSEEING', label: 'Tham quan', icon: 'leaf-outline' },
  { id: 'EN_ROUTE_REST', label: 'Trạm QL20', icon: 'trail-sign-outline' },
  { id: 'UTILITY', label: 'Cứu hộ', icon: 'construct-outline' },
];

export default function ExploreScreen() {
  const params = useLocalSearchParams<{ cat?: string }>();
  const { selectedStayId, setSelectedStay } = useAssistant();
  const { theme } = useAppTheme();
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
  const [loading, setLoading] = useState(true);
  const [socialOpen, setSocialOpen] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchRichPlaces({
        category: category || undefined,
        q: search.trim() || undefined,
        environment: indoorOnly ? 'INDOOR' : undefined,
        road_difficulty: easyOnly ? 'EASY' : undefined,
        limit: 100,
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

  const hasFilters = Boolean(category || search.trim() || indoorOnly || easyOnly);

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: theme.bg }]} edges={['top']}>
      <View style={styles.container}>
        {/* Header */}
        <View style={styles.topHeader}>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={[styles.eyebrow, { color: theme.pine }]}>KHO DỮ LIỆU ĐÀ LẠT & QL20</Text>
            <View style={styles.titleRow}>
              <Text accessibilityRole="header" style={[styles.title, { color: theme.ink }]}>
                Khám phá
              </Text>
              <View style={[styles.countPill, { backgroundColor: theme.pineSoft }]}>
                <Text style={[styles.countText, { color: theme.pine }]}>{places.length}</Text>
              </View>
            </View>
          </View>
          <Pressable
            onPress={() => setSocialOpen(true)}
            accessibilityRole="button"
            accessibilityLabel="Dán bài review mạng xã hội"
            style={({ pressed }) => [
              styles.importBtn,
              {
                backgroundColor: theme.accentSoft,
                borderColor: theme.accentBorder,
                opacity: pressed ? 0.8 : 1,
              },
            ]}
          >
            <Ionicons
              name="document-text-outline"
              size={16}
              color={theme.accentDark}
              accessibilityElementsHidden
              importantForAccessibility="no"
            />
            <Text style={[styles.importText, { color: theme.accentDark }]}>Dán Review</Text>
          </Pressable>
        </View>

        {/* Search & View Switcher */}
        <View style={styles.searchRow}>
          <View
            style={[
              styles.searchShell,
              { backgroundColor: theme.surface, borderColor: theme.border },
            ]}
          >
            <Ionicons
              name="search-outline"
              size={18}
              color={theme.muted}
              accessibilityElementsHidden
              importantForAccessibility="no"
            />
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
                <Ionicons name="close-circle" size={18} color={theme.muted} />
              </Pressable>
            )}
          </View>

          <Pressable
            onPress={() => setViewMode(v => (v === 'LIST' ? 'MAP' : 'LIST'))}
            accessibilityRole="button"
            accessibilityLabel={viewMode === 'LIST' ? 'Chuyển sang xem bản đồ' : 'Chuyển sang xem danh sách'}
            style={({ pressed }) => [
              styles.modeToggle,
              {
                backgroundColor: theme.pine,
                opacity: pressed ? 0.85 : 1,
              },
            ]}
          >
            <Ionicons
              name={viewMode === 'LIST' ? 'map-outline' : 'list-outline'}
              size={17}
              color={theme.onPine}
              accessibilityElementsHidden
              importantForAccessibility="no"
            />
            <Text style={[styles.modeToggleText, { color: theme.onPine }]}>
              {viewMode === 'LIST' ? 'Bản đồ' : 'Danh sách'}
            </Text>
          </Pressable>
        </View>

        {/* Category Filter Chips */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={{ flexGrow: 0 }}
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
                    backgroundColor: active ? theme.pine : theme.surface,
                    borderColor: active ? theme.pine : theme.border,
                    opacity: pressed ? 0.82 : 1,
                  },
                ]}
              >
                <Ionicons
                  name={c.icon}
                  size={15}
                  color={active ? theme.onPine : theme.muted}
                  accessibilityElementsHidden
                  importantForAccessibility="no"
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

        {/* Smart secondary toggles */}
        <View style={styles.togglesRow}>
          <Pressable
            onPress={() => setIndoorOnly(v => !v)}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: indoorOnly }}
            style={({ pressed }) => [
              styles.filterToggle,
              {
                backgroundColor: indoorOnly ? theme.pineSoft : theme.surface,
                borderColor: indoorOnly ? theme.pine : theme.border,
                opacity: pressed ? 0.82 : 1,
              },
            ]}
          >
            <Ionicons
              name={indoorOnly ? 'checkmark-circle' : 'umbrella-outline'}
              size={15}
              color={indoorOnly ? theme.pine : theme.muted}
              accessibilityElementsHidden
              importantForAccessibility="no"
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
                backgroundColor: easyOnly ? theme.pineSoft : theme.surface,
                borderColor: easyOnly ? theme.pine : theme.border,
                opacity: pressed ? 0.82 : 1,
              },
            ]}
          >
            <Ionicons
              name={easyOnly ? 'checkmark-circle' : 'shield-checkmark-outline'}
              size={15}
              color={easyOnly ? theme.pine : theme.muted}
              accessibilityElementsHidden
              importantForAccessibility="no"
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

        {loading ? (
          <View style={styles.center}>
            <ActivityIndicator color={theme.pine} size="large" />
          </View>
        ) : viewMode === 'MAP' ? (
          <View style={{ flex: 1, paddingHorizontal: spacing.md, paddingBottom: spacing.sm }}>
            <LiveJourneyMap
              height={480}
              markers={places.slice(0, 60).map(p => ({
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
          <ScrollView contentContainerStyle={styles.listBody} showsVerticalScrollIndicator={false}>
            {places.length === 0 ? (
              <View
                style={[
                  styles.emptyBox,
                  { backgroundColor: theme.surface, borderColor: theme.border },
                  cardShadow(theme),
                ]}
              >
                <IconBadge name="search-outline" color={theme.muted} bg={theme.surfaceMuted} size="lg" />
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
                    style={[styles.resetBtn, { backgroundColor: theme.pineSoft, borderColor: theme.pineBorder }]}
                  >
                    <Text style={[styles.resetBtnText, { color: theme.pine }]}>Đặt lại bộ lọc</Text>
                  </Pressable>
                )}
              </View>
            ) : (
              places.map(item => (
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
                          onPress: () => setSelectedStay(item.place_id, item.name),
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
    </SafeAreaView>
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
    gap: 10,
  },
  eyebrow: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.8,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  title: {
    fontSize: 25,
    fontWeight: '900',
    letterSpacing: -0.5,
  },
  countPill: {
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: radius.pill,
  },
  countText: {
    fontSize: 12,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  importBtn: {
    minHeight: 44,
    paddingHorizontal: 13,
    borderRadius: radius.md,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  importText: {
    fontSize: 12,
    fontWeight: '800',
  },
  searchRow: {
    flexDirection: 'row',
    gap: 8,
    paddingHorizontal: spacing.md,
    marginBottom: 10,
  },
  searchShell: {
    flex: 1,
    minHeight: 46,
    borderRadius: radius.md,
    borderWidth: 1,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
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
    fontWeight: '800',
  },
  chipsRow: {
    paddingHorizontal: spacing.md,
    gap: 8,
    paddingBottom: 10,
  },
  chip: {
    minHeight: 40,
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderRadius: radius.pill,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  chipText: {
    fontSize: 13,
    fontWeight: '700',
  },
  togglesRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    paddingHorizontal: spacing.md,
    paddingBottom: 10,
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
    fontWeight: '700',
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  listBody: {
    paddingHorizontal: spacing.md,
    gap: 14,
    paddingBottom: spacing.xl,
  },
  emptyBox: {
    borderRadius: radius.xl,
    borderWidth: 1,
    padding: spacing.xl,
    alignItems: 'center',
    gap: 10,
    marginTop: spacing.xs,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '800',
  },
  emptyText: {
    fontSize: 13,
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
    fontWeight: '800',
  },
});
