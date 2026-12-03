import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { PlaceCard } from '@/components/v2/PlaceCard';
import { useAssistant } from '@/features/v2/context';
import { addPlaceToTrip, fetchPlaceDetail, type RichPlace } from '@/services/v2-api';
import { CATEGORY_META, DIFFICULTY_META, formatPriceRange, highland } from '@/theme/highland';

export default function PlaceDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { enriched, setEnriched, setSelectedStay, selectedStayId } = useAssistant();
  const [place, setPlace] = useState<RichPlace | null>(null);
  const [nearby, setNearby] = useState<RichPlace[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');

  useEffect(() => {
    if (!id) return;
    let active = true;
    fetchPlaceDetail(String(id))
      .then(res => {
        if (!active) return;
        setPlace(res.place);
        setNearby(res.nearby);
      })
      .catch(() => {
        if (active) setFeedback('Không tải được thông tin địa điểm.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [id]);

  async function handlePrimaryAction() {
    if (!place) return;
    setFeedback('');
    if (place.category === 'STAY') {
      setSelectedStay(place.place_id, place.name);
      if (enriched?.itinerary) {
        setBusy(true);
        try {
          const updated = await addPlaceToTrip(enriched.itinerary.itinerary_id, place.place_id, 1);
          setEnriched(updated);
        } finally {
          setBusy(false);
        }
      }
      setFeedback(`✓ Đã chọn "${place.name}" làm điểm lưu trú cho chuyến đi!`);
      return;
    }

    if (!enriched?.itinerary) {
      setFeedback('Bạn chưa có lịch trình hiện hành — hãy vào tab Trợ lý AI hoặc Trang chủ để tạo lịch nhé!');
      return;
    }
    setBusy(true);
    try {
      const targetDay = enriched.itinerary.days.length >= 2 ? 2 : 1;
      const updated = await addPlaceToTrip(enriched.itinerary.itinerary_id, place.place_id, targetDay);
      setEnriched(updated);
      setFeedback(`✓ Đã thêm "${place.name}" vào Ngày ${targetDay} của lịch trình!`);
    } catch (e) {
      setFeedback(e instanceof Error ? e.message : 'Chưa thể thêm vào lịch.');
    } finally {
      setBusy(false);
    }
  }

  if (loading) {
    return (
      <SafeAreaView style={s.center}>
        <ActivityIndicator color={highland.pine} size="large" />
      </SafeAreaView>
    );
  }

  if (!place) {
    return (
      <SafeAreaView style={s.center}>
        <Text style={s.title}>Không tìm thấy địa điểm</Text>
        <Pressable onPress={() => router.back()} style={s.backBtn}>
          <Text style={s.backBtnText}>← Quay lại</Text>
        </Pressable>
      </SafeAreaView>
    );
  }

  const cat = CATEGORY_META[place.category] ?? CATEGORY_META.SIGHTSEEING;
  const diff = DIFFICULTY_META[place.road_difficulty] ?? DIFFICULTY_META.EASY;
  const isChosenStay = selectedStayId === place.place_id;

  return (
    <SafeAreaView style={s.screen}>
      <ScrollView contentContainerStyle={s.content} showsVerticalScrollIndicator={false}>
        <View style={s.heroWrap}>
          <Image source={{ uri: place.image_url }} contentFit="cover" style={StyleSheet.absoluteFill} />
          <Pressable onPress={() => router.back()} style={s.floatingBack}>
            <Text style={s.floatingBackText}>‹ Quay lại</Text>
          </Pressable>
          <View style={s.heroBadge}>
            <Text style={s.heroBadgeText}>
              {cat.emoji} {cat.label} · ★ {place.rating.toFixed(1)}
            </Text>
          </View>
        </View>

        <View style={s.body}>
          <Text style={s.title}>{place.name}</Text>
          <Text style={s.address}>
            📍 {place.address}
            {place.dist_to_center_km !== undefined
              ? ` · Cách Chợ Đà Lạt ~${place.dist_to_center_km} km`
              : ''}
          </Text>

          {(place.website_url || place.fanpage_url || place.phone) && (
            <View style={s.pillsRow}>
              {!!place.website_url && (
                <Pressable
                  onPress={() => void Linking.openURL(place.website_url!)}
                  style={[s.pill, { backgroundColor: highland.infoSoft }]}
                >
                  <Text style={[s.pillText, { color: highland.info }]}>🌐 Website chính thức</Text>
                </Pressable>
              )}
              {!!place.fanpage_url && (
                <Pressable
                  onPress={() => void Linking.openURL(place.fanpage_url!)}
                  style={[s.pill, { backgroundColor: highland.infoSoft }]}
                >
                  <Text style={[s.pillText, { color: highland.info }]}>📘 Fanpage Facebook</Text>
                </Pressable>
              )}
              {!!place.phone && (
                <Pressable
                  onPress={() => void Linking.openURL(`tel:${place.phone!.replace(/\s+/g, '')}`)}
                  style={[s.pill, { backgroundColor: highland.pineSoft }]}
                >
                  <Text style={[s.pillText, { color: highland.pine }]}>📞 {place.phone}</Text>
                </Pressable>
              )}
            </View>
          )}

          <View style={s.pillsRow}>
            <View style={[s.pill, { backgroundColor: diff.bg }]}>
              <Text style={[s.pillText, { color: diff.color }]}>🏍️ {diff.label}</Text>
            </View>
            <View style={[s.pill, { backgroundColor: highland.pineSoft }]}>
              <Text style={[s.pillText, { color: highland.pine }]}>
                💰 {formatPriceRange(place.price_min_vnd, place.price_max_vnd)}
                {place.category === 'STAY' ? '/đêm' : ''}
              </Text>
            </View>
            <View style={[s.pill, { backgroundColor: highland.infoSoft }]}>
              <Text style={[s.pillText, { color: highland.info }]}>
                {place.environment === 'INDOOR'
                  ? '☔ Trong nhà'
                  : place.environment === 'OUTDOOR'
                    ? '🌤️ Ngoài trời'
                    : '🏡 Trong & Ngoài trời'}
              </Text>
            </View>
            {place.opening_hours && (
              <View style={[s.pill, { backgroundColor: highland.surfaceMuted }]}>
                <Text style={[s.pillText, { color: highland.inkSecondary }]}>
                  🕒 {place.opening_hours.open} – {place.opening_hours.close}
                </Text>
              </View>
            )}
          </View>

          {!!place.social_highlights?.length && (
            <View style={s.card}>
              <Text style={s.sectionTitle}>✨ Trải nghiệm nổi bật từ cộng đồng</Text>
              {place.social_highlights.map((h, i) => (
                <Text key={i} style={s.bullet}>
                  • {h}
                </Text>
              ))}
            </View>
          )}

          {!!place.solo_tips && (
            <View style={[s.card, { backgroundColor: highland.pineSoft, borderColor: '#C5E4DC' }]}>
              <Text style={[s.sectionTitle, { color: highland.pine }]}>
                💡 Mẹo riêng cho người đi một mình bằng xe máy
              </Text>
              <Text style={s.bodyText}>{place.solo_tips}</Text>
            </View>
          )}

          {!!place.warnings?.length && (
            <View style={[s.card, { backgroundColor: highland.warningSoft, borderColor: '#F3DCAA' }]}>
              <Text style={[s.sectionTitle, { color: highland.warning }]}>⚠️ Lưu ý cần biết</Text>
              {place.warnings.map((w, i) => (
                <Text key={i} style={s.bullet}>
                  • {w}
                </Text>
              ))}
            </View>
          )}

          {!!feedback && <Text style={s.feedback}>{feedback}</Text>}

          <View style={s.actions}>
            <Pressable
              disabled={busy}
              onPress={() => void handlePrimaryAction()}
              style={({ pressed }) => [s.primaryBtn, pressed && { opacity: 0.85 }]}
            >
              <Text style={s.primaryBtnText}>
                {busy
                  ? 'Đang cập nhật…'
                  : place.category === 'STAY'
                    ? isChosenStay
                      ? '✓ Đang là điểm lưu trú của bạn'
                      : '🏡 Chọn làm Homestay lưu trú'
                    : '+ Thêm vào lịch trình hiện tại'}
              </Text>
            </Pressable>
            <Pressable
              onPress={() =>
                void Linking.openURL(
                  place.google_maps_url || `https://maps.google.com/?q=${place.lat},${place.lng}`
                )
              }
              style={s.secondaryBtn}
            >
              <Text style={s.secondaryBtnText}>🗺️ Mở địa điểm & chỉ đường trên Google Maps</Text>
            </Pressable>
          </View>

          {nearby.length > 0 && (
            <View style={{ gap: 10, marginTop: 8 }}>
              <Text style={s.sectionTitle}>Gần địa điểm này</Text>
              {nearby.map(item => (
                <PlaceCard
                  key={item.place_id}
                  place={item}
                  onPress={() => router.replace(`/place/${item.place_id}`)}
                />
              ))}
            </View>
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: highland.bg },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: highland.bg, gap: 12 },
  content: { width: '100%', maxWidth: 740, alignSelf: 'center', paddingBottom: 36 },
  heroWrap: { width: '100%', height: 248, backgroundColor: highland.surfaceMuted, position: 'relative' },
  floatingBack: {
    position: 'absolute',
    top: 14,
    left: 14,
    backgroundColor: 'rgba(255,255,255,0.92)',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
  },
  floatingBackText: { color: highland.ink, fontWeight: '800', fontSize: 14 },
  heroBadge: {
    position: 'absolute',
    bottom: 14,
    left: 14,
    backgroundColor: 'rgba(16,36,33,0.85)',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
  },
  heroBadgeText: { color: '#FFF', fontSize: 12, fontWeight: '700' },
  body: { padding: 18, gap: 14 },
  title: { fontSize: 25, fontWeight: '800', color: highland.ink, lineHeight: 31 },
  address: { fontSize: 14, color: highland.muted },
  pillsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  pill: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 10 },
  pillText: { fontSize: 12, fontWeight: '700' },
  card: {
    backgroundColor: highland.surface,
    borderRadius: 18,
    padding: 15,
    borderWidth: 1,
    borderColor: highland.border,
    gap: 6,
  },
  sectionTitle: { fontSize: 15, fontWeight: '800', color: highland.ink },
  bullet: { fontSize: 14, color: highland.inkSecondary, lineHeight: 21 },
  bodyText: { fontSize: 14, color: highland.inkSecondary, lineHeight: 21 },
  feedback: {
    backgroundColor: highland.successSoft,
    color: highland.success,
    padding: 12,
    borderRadius: 12,
    fontSize: 13,
    fontWeight: '700',
  },
  actions: { gap: 10 },
  primaryBtn: { backgroundColor: highland.pine, paddingVertical: 15, borderRadius: 16, alignItems: 'center' },
  primaryBtnText: { color: '#FFF', fontSize: 15, fontWeight: '800' },
  secondaryBtn: {
    backgroundColor: highland.surface,
    borderWidth: 1,
    borderColor: highland.border,
    paddingVertical: 13,
    borderRadius: 14,
    alignItems: 'center',
  },
  secondaryBtnText: { color: highland.ink, fontSize: 14, fontWeight: '700' },
  backBtn: { paddingHorizontal: 16, paddingVertical: 10, borderRadius: 12, backgroundColor: highland.pine },
  backBtnText: { color: '#FFF', fontWeight: '700' },
});
