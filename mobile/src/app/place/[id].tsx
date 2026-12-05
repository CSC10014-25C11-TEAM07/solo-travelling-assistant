import { Ionicons } from '@expo/vector-icons';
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
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  ActionButton,
  IconBadge,
  SectionHeader,
  ThemeToggleButton,
  cardShadow,
  type IoniconName,
} from '@/components/ui/travel-primitives';
import { PlaceCard } from '@/components/v2/PlaceCard';
import { useAssistant } from '@/features/v2/context';
import { addPlaceToTrip, fetchPlaceDetail, type RichPlace } from '@/services/v2-api';
import { useAppTheme } from '@/theme/ThemeProvider';
import {
  formatPriceRange,
  getCategoryMeta,
  getDifficultyMeta,
  radius,
  spacing,
} from '@/theme/highland';

export default function PlaceDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { enriched, setEnriched, setSelectedStay, selectedStayId } = useAssistant();
  const { theme } = useAppTheme();
  const insets = useSafeAreaInsets();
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
      setFeedback(`Đã chọn "${place.name}" làm điểm lưu trú cho chuyến đi.`);
      return;
    }

    if (!enriched?.itinerary) {
      setFeedback('Bạn chưa có lịch trình hiện hành — hãy vào Trợ lý AI hoặc Trang chủ để tạo lịch nhé!');
      return;
    }
    setBusy(true);
    try {
      const targetDay = enriched.itinerary.days.length >= 2 ? 2 : 1;
      const updated = await addPlaceToTrip(enriched.itinerary.itinerary_id, place.place_id, targetDay);
      setEnriched(updated);
      setFeedback(`Đã thêm "${place.name}" vào Ngày ${targetDay} của lịch trình.`);
    } catch (e) {
      setFeedback(e instanceof Error ? e.message : 'Chưa thể thêm vào lịch.');
    } finally {
      setBusy(false);
    }
  }

  if (loading) {
    return (
      <SafeAreaView style={[styles.center, { backgroundColor: theme.bg }]}>
        <ActivityIndicator color={theme.pine} size="large" />
      </SafeAreaView>
    );
  }

  if (!place) {
    return (
      <SafeAreaView style={[styles.center, { backgroundColor: theme.bg }]}>
        <IconBadge name="alert-circle-outline" color={theme.muted} bg={theme.surfaceMuted} size="lg" />
        <Text style={[styles.title, { color: theme.ink }]}>Không tìm thấy địa điểm</Text>
        <ActionButton label="Quay lại" icon="arrow-back" onPress={() => router.back()} />
      </SafeAreaView>
    );
  }

  const catMap = getCategoryMeta(theme);
  const diffMap = getDifficultyMeta(theme);
  const cat = catMap[place.category] ?? catMap.SIGHTSEEING;
  const diff = diffMap[place.road_difficulty] ?? diffMap.EASY;
  const isChosenStay = selectedStayId === place.place_id;

  const envLabel =
    place.environment === 'INDOOR'
      ? 'Trong nhà'
      : place.environment === 'OUTDOOR'
        ? 'Ngoài trời'
        : 'Trong & Ngoài trời';
  const envIcon: IoniconName =
    place.environment === 'INDOOR'
      ? 'umbrella-outline'
      : place.environment === 'OUTDOOR'
        ? 'sunny-outline'
        : 'partly-sunny-outline';

  return (
    <View style={[styles.screen, { backgroundColor: theme.bg }]}>
      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: Math.max(insets.bottom, 24) + 16 }]}
        showsVerticalScrollIndicator={false}
      >
        {/* Full-bleed Hero Photography */}
        <View style={[styles.heroWrap, { backgroundColor: theme.surfaceMuted }]}>
          {place.image_url ? (
            <Image source={{ uri: place.image_url }} contentFit="cover" style={StyleSheet.absoluteFill} />
          ) : (
            <View style={[StyleSheet.absoluteFill, { backgroundColor: cat.bg, alignItems: 'center', justifyContent: 'center' }]}>
              <Ionicons name={cat.icon as IoniconName} size={48} color={cat.color} />
            </View>
          )}

          {/* Top Floating Controls */}
          <View style={[styles.floatingTopBar, { top: Math.max(insets.top, 12) + 4 }]}>
            <Pressable
              onPress={() => router.back()}
              accessibilityRole="button"
              accessibilityLabel="Quay lại"
              style={({ pressed }) => [
                styles.floatingBack,
                { backgroundColor: theme.floatingBg, borderColor: theme.border, opacity: pressed ? 0.8 : 1 },
              ]}
            >
              <Ionicons name="arrow-back" size={18} color={theme.ink} />
              <Text style={[styles.floatingBackText, { color: theme.ink }]}>Quay lại</Text>
            </Pressable>
            <ThemeToggleButton />
          </View>

          <View style={[styles.heroBadge, { backgroundColor: theme.floatingDarkBg }]}>
            <Ionicons name={cat.icon as IoniconName} size={13} color="#FFFFFF" />
            <Text style={styles.heroBadgeText}>{cat.label}</Text>
            <View style={styles.heroBadgeDot} />
            <Ionicons name="star" size={12} color="#FBBF24" />
            <Text style={[styles.heroBadgeText, { fontVariant: ['tabular-nums'] }]}>
              {place.rating.toFixed(1)}
            </Text>
          </View>
        </View>

        {/* Overlapping Editorial Sheet Body */}
        <View style={[styles.bodySheet, { backgroundColor: theme.bg }]}>
          <View style={{ gap: 6 }}>
            <Text accessibilityRole="header" style={[styles.title, { color: theme.ink }]}>
              {place.name}
            </Text>
            <View style={styles.addressRow}>
              <Ionicons
                name="location-outline"
                size={15}
                color={theme.pine}
                style={{ marginTop: 2 }}
                accessibilityElementsHidden
                importantForAccessibility="no"
              />
              <Text style={[styles.address, { color: theme.muted }]}>
                {place.address}
                {place.dist_to_center_km !== undefined
                  ? ` · Cách Chợ Đà Lạt ~${place.dist_to_center_km} km`
                  : ''}
              </Text>
            </View>
          </View>

          {/* 2x2 Bento Quick Facts */}
          <View style={styles.factsGrid}>
            <View style={[styles.factTile, { backgroundColor: theme.surface, borderColor: theme.border }]}>
              <IconBadge name="pricetag-outline" color={theme.pine} bg={theme.pineSoft} size="sm" />
              <Text style={[styles.factLabel, { color: theme.muted }]}>Mức giá</Text>
              <Text style={[styles.factVal, { color: theme.ink }]} numberOfLines={1}>
                {formatPriceRange(place.price_min_vnd, place.price_max_vnd)}
                {place.category === 'STAY' ? '/đêm' : ''}
              </Text>
            </View>
            <View style={[styles.factTile, { backgroundColor: theme.surface, borderColor: theme.border }]}>
              <IconBadge name={diff.icon as IoniconName} color={diff.color} bg={diff.bg} size="sm" />
              <Text style={[styles.factLabel, { color: theme.muted }]}>Độ khó đường</Text>
              <Text style={[styles.factVal, { color: theme.ink }]} numberOfLines={1}>
                {diff.label}
              </Text>
            </View>
            <View style={[styles.factTile, { backgroundColor: theme.surface, borderColor: theme.border }]}>
              <IconBadge name={envIcon} color={theme.info} bg={theme.infoSoft} size="sm" />
              <Text style={[styles.factLabel, { color: theme.muted }]}>Không gian</Text>
              <Text style={[styles.factVal, { color: theme.ink }]} numberOfLines={1}>
                {envLabel}
              </Text>
            </View>
            <View style={[styles.factTile, { backgroundColor: theme.surface, borderColor: theme.border }]}>
              <IconBadge name="time-outline" color={theme.accentDark} bg={theme.accentSoft} size="sm" />
              <Text style={[styles.factLabel, { color: theme.muted }]}>Giờ mở cửa</Text>
              <Text style={[styles.factVal, { color: theme.ink }]} numberOfLines={1}>
                {place.opening_hours
                  ? `${place.opening_hours.open} – ${place.opening_hours.close}`
                  : 'Cả ngày'}
              </Text>
            </View>
          </View>

          {/* Official External Links */}
          {(place.website_url || place.fanpage_url || place.phone) && (
            <View style={styles.pillsRow}>
              {!!place.website_url && (
                <Pressable
                  onPress={() => void Linking.openURL(place.website_url!)}
                  accessibilityRole="link"
                  style={[styles.extPill, { backgroundColor: theme.infoSoft, borderColor: theme.infoBorder }]}
                >
                  <Ionicons name="globe-outline" size={15} color={theme.info} />
                  <Text style={[styles.extPillText, { color: theme.info }]}>Website</Text>
                </Pressable>
              )}
              {!!place.fanpage_url && (
                <Pressable
                  onPress={() => void Linking.openURL(place.fanpage_url!)}
                  accessibilityRole="link"
                  style={[styles.extPill, { backgroundColor: theme.infoSoft, borderColor: theme.infoBorder }]}
                >
                  <Ionicons name="logo-facebook" size={15} color={theme.info} />
                  <Text style={[styles.extPillText, { color: theme.info }]}>Fanpage</Text>
                </Pressable>
              )}
              {!!place.phone && (
                <Pressable
                  onPress={() => void Linking.openURL(`tel:${place.phone!.replace(/\s+/g, '')}`)}
                  accessibilityRole="link"
                  style={[styles.extPill, { backgroundColor: theme.pineSoft, borderColor: theme.pineBorder }]}
                >
                  <Ionicons name="call-outline" size={15} color={theme.pine} />
                  <Text style={[styles.extPillText, { color: theme.pine }]}>{place.phone}</Text>
                </Pressable>
              )}
            </View>
          )}

          {!!place.social_highlights?.length && (
            <View
              style={[
                styles.card,
                { backgroundColor: theme.surface, borderColor: theme.border },
                cardShadow(theme),
              ]}
            >
              <SectionHeader
                icon="sparkles-outline"
                iconColor={theme.accentDark}
                iconBg={theme.accentSoft}
                title="Trải nghiệm nổi bật từ cộng đồng"
              />
              {place.social_highlights.map((h, i) => (
                <View key={i} style={styles.bulletRow}>
                  <View style={[styles.bulletDot, { backgroundColor: theme.pine }]} />
                  <Text style={[styles.bullet, { color: theme.inkSecondary }]}>{h}</Text>
                </View>
              ))}
            </View>
          )}

          {!!place.solo_tips && (
            <View
              style={[
                styles.card,
                { backgroundColor: theme.pineSoft, borderColor: theme.pineBorder },
              ]}
            >
              <SectionHeader
                icon="bulb-outline"
                iconColor={theme.pine}
                iconBg={theme.surface}
                title="Mẹo riêng cho người đi một mình"
              />
              <Text style={[styles.bodyText, { color: theme.ink }]}>{place.solo_tips}</Text>
            </View>
          )}

          {!!place.warnings?.length && (
            <View
              style={[
                styles.card,
                { backgroundColor: theme.warningSoft, borderColor: theme.warningBorder },
              ]}
            >
              <SectionHeader
                icon="warning-outline"
                iconColor={theme.warning}
                iconBg={theme.surface}
                title="Lưu ý cần biết"
              />
              {place.warnings.map((w, i) => (
                <View key={i} style={styles.bulletRow}>
                  <View style={[styles.bulletDot, { backgroundColor: theme.warning }]} />
                  <Text style={[styles.bullet, { color: theme.ink }]}>{w}</Text>
                </View>
              ))}
            </View>
          )}

          {!!feedback && (
            <View
              style={[
                styles.feedbackBox,
                { backgroundColor: theme.successSoft, borderColor: theme.successBorder },
              ]}
            >
              <Ionicons name="checkmark-circle" size={18} color={theme.success} />
              <Text style={[styles.feedbackText, { color: theme.success }]}>{feedback}</Text>
            </View>
          )}

          <View style={styles.actions}>
            <ActionButton
              label={
                busy
                  ? 'Đang cập nhật…'
                  : place.category === 'STAY'
                    ? isChosenStay
                      ? 'Đang là điểm lưu trú của bạn'
                      : 'Chọn làm Homestay lưu trú'
                    : 'Thêm vào lịch trình hiện tại'
              }
              icon={
                place.category === 'STAY'
                  ? isChosenStay
                    ? 'checkmark-circle'
                    : 'home-outline'
                  : 'add-circle-outline'
              }
              variant="primary"
              loading={busy}
              onPress={() => void handlePrimaryAction()}
            />
            <ActionButton
              label="Mở địa điểm & chỉ đường Google Maps"
              icon="navigate-outline"
              variant="secondary"
              onPress={() =>
                void Linking.openURL(
                  place.google_maps_url || `https://maps.google.com/?q=${place.lat},${place.lng}`
                )
              }
            />
          </View>

          {nearby.length > 0 && (
            <View style={{ gap: 12, marginTop: spacing.xs }}>
              <SectionHeader
                icon="compass-outline"
                iconColor={theme.pine}
                iconBg={theme.pineSoft}
                title="Gần địa điểm này"
              />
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
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.xl,
    gap: spacing.sm,
  },
  content: {
    width: '100%',
    maxWidth: 740,
    alignSelf: 'center',
  },
  heroWrap: {
    width: '100%',
    height: 278,
    position: 'relative',
  },
  floatingTopBar: {
    position: 'absolute',
    left: 14,
    right: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  floatingBack: {
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: radius.pill,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  floatingBackText: {
    fontWeight: '800',
    fontSize: 13,
  },
  heroBadge: {
    position: 'absolute',
    bottom: 34,
    left: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: radius.pill,
  },
  heroBadgeText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '800',
  },
  heroBadgeDot: {
    width: 3,
    height: 3,
    borderRadius: 2,
    backgroundColor: 'rgba(255,255,255,0.55)',
  },
  bodySheet: {
    marginTop: -22,
    borderTopLeftRadius: radius.xxl,
    borderTopRightRadius: radius.xxl,
    padding: spacing.lg,
    gap: spacing.md,
  },
  title: {
    fontSize: 25,
    fontWeight: '900',
    lineHeight: 32,
    letterSpacing: -0.5,
  },
  addressRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 6,
  },
  address: {
    flex: 1,
    fontSize: 14,
    lineHeight: 20,
  },
  factsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  factTile: {
    width: '48%',
    flexGrow: 1,
    borderRadius: radius.lg,
    borderWidth: 1,
    padding: 12,
    gap: 5,
  },
  factLabel: {
    fontSize: 11,
    fontWeight: '700',
    marginTop: 2,
  },
  factVal: {
    fontSize: 13,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  pillsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  extPill: {
    minHeight: 40,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: radius.md,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  extPillText: {
    fontSize: 12,
    fontWeight: '800',
  },
  card: {
    borderRadius: radius.xl,
    padding: spacing.md,
    borderWidth: 1,
    gap: 10,
  },
  bulletRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 9,
  },
  bulletDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    marginTop: 8,
  },
  bullet: {
    flex: 1,
    fontSize: 14,
    lineHeight: 21,
  },
  bodyText: {
    fontSize: 14,
    lineHeight: 21,
  },
  feedbackBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 12,
    borderRadius: radius.md,
    borderWidth: 1,
  },
  feedbackText: {
    flex: 1,
    fontSize: 13,
    fontWeight: '700',
    lineHeight: 19,
  },
  actions: { gap: 10 },
});
