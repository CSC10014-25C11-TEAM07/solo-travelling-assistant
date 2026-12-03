import { useCallback, useEffect, useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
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
import { PlaceCard } from '@/components/v2/PlaceCard';
import { SocialImportModal } from '@/components/v2/SocialImportModal';
import { useAssistant } from '@/features/v2/context';
import { fetchRichPlaces, type RichPlace } from '@/services/v2-api';
import { highland } from '@/theme/highland';

const CATEGORIES = [
  { id: '', label: 'Tất cả' },
  { id: 'STAY', label: '🏡 Lưu trú' },
  { id: 'COFFEE', label: '☕ Cafe' },
  { id: 'FOOD', label: '🍲 Ẩm thực' },
  { id: 'SIGHTSEEING', label: '🌲 Tham quan' },
  { id: 'EN_ROUTE_REST', label: '🛣️ Trạm QL20' },
  { id: 'UTILITY', label: '⛽ Cứu hộ' },
];

export default function ExploreScreen() {
  const params = useLocalSearchParams<{ cat?: string }>();
  const { selectedStayId, setSelectedStay } = useAssistant();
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

  return (
    <SafeAreaView style={s.screen} edges={['top']}>
      <View style={s.container}>
        {/* Header & Search */}
        <View style={s.topHeader}>
          <View style={{ flex: 1 }}>
            <Text style={s.eyebrow}>KHO DỮ LIỆU ĐÀ LẠT & QL20</Text>
            <Text style={s.title}>Khám phá ({places.length})</Text>
          </View>
          <Pressable onPress={() => setSocialOpen(true)} style={s.importBtn}>
            <Text style={s.importText}>📋 Dán Review</Text>
          </Pressable>
        </View>

        <View style={s.searchRow}>
          <TextInput
            value={search}
            onChangeText={setSearch}
            placeholder="Tìm homestay, cafe săn mây, lẩu gà lá é, nhà thờ…"
            placeholderTextColor={highland.muted}
            style={s.searchInput}
          />
          <Pressable
            onPress={() => setViewMode(v => (v === 'LIST' ? 'MAP' : 'LIST'))}
            style={s.modeToggle}
          >
            <Text style={s.modeToggleText}>{viewMode === 'LIST' ? '🗺️ Bản đồ' : '☰ Danh sách'}</Text>
          </Pressable>
        </View>

        {/* Category Filter Chips */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.chipsRow}>
          {CATEGORIES.map(c => {
            const active = category === c.id;
            return (
              <Pressable
                key={c.id || 'ALL'}
                onPress={() => setCategory(c.id)}
                style={[s.chip, active && s.chipActive]}
              >
                <Text style={[s.chipText, active && { color: '#FFF' }]}>{c.label}</Text>
              </Pressable>
            );
          })}
        </ScrollView>

        {/* Smart secondary toggles */}
        <View style={s.togglesRow}>
          <Pressable
            onPress={() => setIndoorOnly(v => !v)}
            style={[s.filterToggle, indoorOnly && s.filterToggleActive]}
          >
            <Text style={[s.filterToggleText, indoorOnly && { color: highland.pine }]}>
              {indoorOnly ? '✓ ' : ''}☔ Chỉ điểm trong nhà (tránh mưa)
            </Text>
          </Pressable>
          <Pressable
            onPress={() => setEasyOnly(v => !v)}
            style={[s.filterToggle, easyOnly && s.filterToggleActive]}
          >
            <Text style={[s.filterToggleText, easyOnly && { color: highland.pine }]}>
              {easyOnly ? '✓ ' : ''}🏍️ Đường dễ cho tay lái mới
            </Text>
          </Pressable>
        </View>

        {loading ? (
          <View style={s.center}>
            <ActivityIndicator color={highland.pine} size="large" />
          </View>
        ) : viewMode === 'MAP' ? (
          <View style={{ flex: 1, paddingHorizontal: 16, paddingBottom: 12 }}>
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
          <ScrollView contentContainerStyle={s.listBody} showsVerticalScrollIndicator={false}>
            {places.length === 0 ? (
              <View style={s.emptyBox}>
                <Text style={s.emptyText}>Không tìm thấy địa điểm khớp bộ lọc hiện tại.</Text>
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
                              ? '✓ Đang chọn làm điểm lưu trú'
                              : '🏡 Chọn làm Homestay cho chuyến đi',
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

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: highland.bg },
  container: { flex: 1, width: '100%', maxWidth: 740, alignSelf: 'center' },
  topHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 8,
    gap: 10,
  },
  eyebrow: { fontSize: 11, fontWeight: '800', color: highland.pine, letterSpacing: 0.7 },
  title: { fontSize: 24, fontWeight: '900', color: highland.ink },
  importBtn: {
    backgroundColor: highland.accentSoft,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#F5C4AE',
  },
  importText: { color: highland.accentDark, fontSize: 12, fontWeight: '800' },
  searchRow: { flexDirection: 'row', gap: 8, paddingHorizontal: 16, marginBottom: 10 },
  searchInput: {
    flex: 1,
    backgroundColor: highland.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: highland.border,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 14,
    color: highland.ink,
  },
  modeToggle: {
    backgroundColor: highland.pine,
    paddingHorizontal: 13,
    borderRadius: 14,
    justifyContent: 'center',
  },
  modeToggleText: { color: '#FFF', fontSize: 13, fontWeight: '800' },
  chipsRow: { paddingHorizontal: 16, gap: 8, paddingBottom: 8 },
  chip: {
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: highland.surface,
    borderWidth: 1,
    borderColor: highland.border,
  },
  chipActive: { backgroundColor: highland.pine, borderColor: highland.pine },
  chipText: { fontSize: 13, fontWeight: '700', color: highland.ink },
  togglesRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: 16, paddingBottom: 10 },
  filterToggle: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
    backgroundColor: highland.surface,
    borderWidth: 1,
    borderColor: highland.border,
  },
  filterToggleActive: { backgroundColor: highland.pineSoft, borderColor: highland.pine },
  filterToggleText: { fontSize: 12, fontWeight: '700', color: highland.muted },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  listBody: { paddingHorizontal: 16, gap: 14, paddingBottom: 28 },
  emptyBox: { backgroundColor: highland.surface, borderRadius: 16, padding: 24, alignItems: 'center' },
  emptyText: { color: highland.muted, fontSize: 14 },
});
