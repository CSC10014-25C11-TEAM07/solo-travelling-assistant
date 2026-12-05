import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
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
  LiquidGlassCard,
  LiquidGlassPressable,
  SylvanScene,
} from '@/components/glass/LiquidGlass';
import { AppIcon } from '@/components/ui/AppIcon';
import {
  ActionButton,
  IconBadge,
  RefreshPillButton,
  SectionHeader,
  ThemeToggleButton,
} from '@/components/ui/travel-primitives';
import { PlaceCard } from '@/components/v2/PlaceCard';
import { resolveAssetUrl } from '@/features/plan/api';
import { useAssistant } from '@/features/v2/context';
import { addPlaceToTrip, fetchPlaceDetail, type RichPlace } from '@/services/v2-api';
import { useAppTheme } from '@/theme/ThemeProvider';
import {
  fonts,
  formatPriceRange,
  getCategoryMeta,
  getDifficultyMeta,
  radius,
  spacing,
  type AppIconName,
} from '@/theme/highland';

export default function PlaceDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { enriched, setEnriched, setSelectedStay, selectedStayId } = useAssistant();
  const { theme } = useAppTheme();
  const insets = useSafeAreaInsets();
  const [place, setPlace] = useState<RichPlace | null>(null);
  const [nearby, setNearby] = useState<RichPlace[]>([]);
  const [nearbyOffset, setNearbyOffset] = useState(0);
  const [loadedId, setLoadedId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');
  const loading = Boolean(id) && loadedId !== String(id);

  useEffect(() => {
    if (!id) return;
    const targetId = String(id);
    let active = true;
    fetchPlaceDetail(targetId)
      .then(res => {
        if (!active) return;
        setPlace(res.place);
        setNearby(res.nearby);
        setNearbyOffset(0);
      })
      .catch(() => {
        if (active) setFeedback('Không tải được thông tin địa điểm.');
      })
      .finally(() => {
        if (active) setLoadedId(targetId);
      });
    return () => {
      active = false;
    };
  }, [id]);

  const visibleNearby = useMemo(() => {
    if (nearby.length <= 3) return nearby;
    const out: RichPlace[] = [];
    for (let i = 0; i < 3; i++) {
      out.push(nearby[(nearbyOffset + i) % nearby.length]);
    }
    return out;
  }, [nearby, nearbyOffset]);

  async function handlePrimaryAction() {
    if (!place) return;
    setFeedback('');
    if (place.category === 'STAY') {
      setSelectedStay(place.place_id, place.name, place);
      if (enriched?.itinerary) {
        setBusy(true);
        try {
          const updated = await addPlaceToTrip(enriched.itinerary.itinerary_id, place.place_id, 1);
          setEnriched(updated);
        } finally {
          setBusy(false);
        }
      }
      setFeedback(`Đã chọn "${place.name}" làm điểm lưu trú — tự động điền sẵn trong Studio Lập Kế Hoạch!`);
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
      <SylvanScene>
        <SafeAreaView style={styles.center}>
          <ActivityIndicator color={theme.pine} size="large" />
        </SafeAreaView>
      </SylvanScene>
    );
  }

  if (!place) {
    return (
      <SylvanScene>
        <SafeAreaView style={styles.center}>
          <IconBadge name="warning" color={theme.muted} bg={theme.surfaceMuted} size="lg" />
          <Text style={[styles.title, { color: theme.ink }]}>Không tìm thấy địa điểm</Text>
          <ActionButton label="Quay lại" icon="arrowLeft" onPress={() => router.back()} />
        </SafeAreaView>
      </SylvanScene>
    );
  }

  const catMap = getCategoryMeta(theme);
  const diffMap = getDifficultyMeta(theme);
  const cat = catMap[place.category] ?? catMap.SIGHTSEEING;
  const diff = diffMap[place.road_difficulty] ?? diffMap.EASY;
  const isChosenStay = selectedStayId === place.place_id;
  const resolvedPhoto = resolveAssetUrl(place.image_url);

  const envLabel =
    place.environment === 'INDOOR'
      ? 'Trong nhà'
      : place.environment === 'OUTDOOR'
        ? 'Ngoài trời'
        : 'Trong & Ngoài trời';
  const envIcon: AppIconName =
    place.environment === 'INDOOR'
      ? 'umbrella'
      : place.environment === 'OUTDOOR'
        ? 'sun'
        : 'cloudSun';

  const kmFromHcmc = (place as RichPlace & { km_from_hcmc?: number | null }).km_from_hcmc;

  return (
    <SylvanScene>
      <View style={styles.screen}>
        <ScrollView
          contentContainerStyle={[styles.content, { paddingBottom: Math.max(insets.bottom, 24) + 20 }]}
          showsVerticalScrollIndicator={false}
        >
          {/* Full-bleed Hero Photography */}
          <View style={[styles.heroWrap, { backgroundColor: theme.surfaceMuted }]}>
            {resolvedPhoto ? (
              <Image
                source={{ uri: resolvedPhoto }}
                contentFit="cover"
                transition={220}
                style={StyleSheet.absoluteFill}
              />
            ) : (
              <View style={[StyleSheet.absoluteFill, { backgroundColor: cat.bg, alignItems: 'center', justifyContent: 'center' }]}>
                <AppIcon name={cat.icon} size={52} color={cat.color} weight="duotone" />
              </View>
            )}

            {/* Floating Liquid Glass Top Controls */}
            <View style={[styles.floatingTopBar, { top: Math.max(insets.top, 12) + 4 }]}>
              <LiquidGlassPressable
                onPress={() => router.back()}
                accessibilityRole="button"
                accessibilityLabel="Quay lại"
              >
                <LiquidGlassCard
                  variant="clear"
                  borderRadius={radius.pill}
                  contentStyle={styles.floatingBack}
                >
                  <AppIcon name="arrowLeft" size={18} color={theme.ink} weight="bold" />
                  <Text style={[styles.floatingBackText, { color: theme.ink }]}>Quay lại</Text>
                </LiquidGlassCard>
              </LiquidGlassPressable>
              <ThemeToggleButton />
            </View>

            <View style={[styles.heroBadge, { backgroundColor: theme.floatingDarkBg }]}>
              <AppIcon name={cat.icon} size={13} color="#FFFFFF" weight="duotone" />
              <Text style={styles.heroBadgeText}>{cat.label}</Text>
              <View style={styles.heroBadgeDot} />
              <AppIcon name="star" size={12} color="#FBBF24" weight="fill" />
              <Text style={[styles.heroBadgeText, styles.monoText]}>
                {place.rating.toFixed(1)}
              </Text>
            </View>
          </View>

          {/* Overlapping Editorial Glass Sheet */}
          <View style={styles.bodySheet}>
            <LiquidGlassCard variant="surface" contentStyle={styles.titleCard}>
              <Text accessibilityRole="header" style={[styles.title, { color: theme.ink }]}>
                {place.name}
              </Text>
              <View style={styles.addressRow}>
                <AppIcon name="pin" size={15} color={theme.pine} weight="duotone" />
                <Text style={[styles.address, { color: theme.muted }]}>
                  {place.address}
                  {place.dist_to_center_km != null
                    ? ` · Cách Chợ Đà Lạt ~${place.dist_to_center_km} km`
                    : kmFromHcmc != null && kmFromHcmc > 0
                      ? ` · Cách TP.HCM ~${kmFromHcmc} km trên QL20`
                      : ''}
                </Text>
              </View>
            </LiquidGlassCard>

            {/* 2x2 Bento Quick Facts in Liquid Glass */}
            <View style={styles.factsGrid}>
              <LiquidGlassCard variant="surface" borderRadius={radius.lg} style={styles.factWrap} contentStyle={styles.factTile}>
                <IconBadge name="tag" color={theme.pine} bg={theme.pineSoft} size="sm" />
                <Text style={[styles.factLabel, { color: theme.muted }]}>MỨC GIÁ</Text>
                <Text style={[styles.factVal, styles.monoText, { color: theme.ink }]} numberOfLines={1}>
                  {formatPriceRange(place.price_min_vnd, place.price_max_vnd)}
                  {place.category === 'STAY' ? '/đêm' : ''}
                </Text>
              </LiquidGlassCard>

              <LiquidGlassCard variant="surface" borderRadius={radius.lg} style={styles.factWrap} contentStyle={styles.factTile}>
                <IconBadge name={diff.icon} color={diff.color} bg={diff.bg} size="sm" />
                <Text style={[styles.factLabel, { color: theme.muted }]}>ĐỘ KHÓ ĐƯỜNG</Text>
                <Text style={[styles.factVal, { color: theme.ink }]} numberOfLines={1}>
                  {diff.label}
                </Text>
              </LiquidGlassCard>

              <LiquidGlassCard variant="surface" borderRadius={radius.lg} style={styles.factWrap} contentStyle={styles.factTile}>
                <IconBadge name={envIcon} color={theme.info} bg={theme.infoSoft} size="sm" />
                <Text style={[styles.factLabel, { color: theme.muted }]}>KHÔNG GIAN</Text>
                <Text style={[styles.factVal, { color: theme.ink }]} numberOfLines={1}>
                  {envLabel}
                </Text>
              </LiquidGlassCard>

              <LiquidGlassCard variant="surface" borderRadius={radius.lg} style={styles.factWrap} contentStyle={styles.factTile}>
                <IconBadge name="clock" color={theme.accentDark} bg={theme.accentSoft} size="sm" />
                <Text style={[styles.factLabel, { color: theme.muted }]}>GIỜ MỞ CỬA</Text>
                <Text style={[styles.factVal, styles.monoText, { color: theme.ink }]} numberOfLines={1}>
                  {place.opening_hours
                    ? `${place.opening_hours.open} – ${place.opening_hours.close}`
                    : 'Cả ngày'}
                </Text>
              </LiquidGlassCard>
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
                    <AppIcon name="globe" size={15} color={theme.info} weight="duotone" />
                    <Text style={[styles.extPillText, { color: theme.info }]}>Website</Text>
                  </Pressable>
                )}
                {!!place.fanpage_url && (
                  <Pressable
                    onPress={() => void Linking.openURL(place.fanpage_url!)}
                    accessibilityRole="link"
                    style={[styles.extPill, { backgroundColor: theme.infoSoft, borderColor: theme.infoBorder }]}
                  >
                    <AppIcon name="facebook" size={15} color={theme.info} weight="duotone" />
                    <Text style={[styles.extPillText, { color: theme.info }]}>Fanpage</Text>
                  </Pressable>
                )}
                {!!place.phone && (
                  <Pressable
                    onPress={() => void Linking.openURL(`tel:${place.phone!.replace(/\s+/g, '')}`)}
                    accessibilityRole="link"
                    style={[styles.extPill, { backgroundColor: theme.pineSoft, borderColor: theme.pineBorder }]}
                  >
                    <AppIcon name="phone" size={15} color={theme.pine} weight="duotone" />
                    <Text style={[styles.extPillText, styles.monoText, { color: theme.pine }]}>
                      {place.phone}
                    </Text>
                  </Pressable>
                )}
              </View>
            )}

            {!!place.social_highlights?.length && (
              <LiquidGlassCard variant="surface" contentStyle={styles.card}>
                <SectionHeader
                  icon="sparkle"
                  iconColor={theme.accentDark}
                  iconBg={theme.accentSoft}
                  title="Trải nghiệm nổi bật từ cộng đồng"
                  serif
                />
                {place.social_highlights.map((h, i) => (
                  <View key={i} style={styles.bulletRow}>
                    <View style={[styles.bulletDot, { backgroundColor: theme.pine }]} />
                    <Text style={[styles.bullet, { color: theme.inkSecondary }]}>{h}</Text>
                  </View>
                ))}
              </LiquidGlassCard>
            )}

            {!!place.solo_tips && (
              <LiquidGlassCard
                variant="tinted"
                tintBg={theme.pineSoft}
                tintBorder={theme.pineBorder}
                contentStyle={styles.card}
              >
                <SectionHeader
                  icon="bulb"
                  iconColor={theme.pine}
                  iconBg={theme.surfaceElevated}
                  title="Mẹo riêng cho người đi một mình"
                />
                <Text style={[styles.bodyText, { color: theme.ink }]}>{place.solo_tips}</Text>
              </LiquidGlassCard>
            )}

            {!!place.warnings?.length && (
              <LiquidGlassCard
                variant="tinted"
                tintBg={theme.warningSoft}
                tintBorder={theme.warningBorder}
                contentStyle={styles.card}
              >
                <SectionHeader
                  icon="warning"
                  iconColor={theme.warning}
                  iconBg={theme.surfaceElevated}
                  title="Lưu ý cần biết"
                />
                {place.warnings.map((w, i) => (
                  <View key={i} style={styles.bulletRow}>
                    <View style={[styles.bulletDot, { backgroundColor: theme.warning }]} />
                    <Text style={[styles.bullet, { color: theme.ink }]}>{w}</Text>
                  </View>
                ))}
              </LiquidGlassCard>
            )}

            {!!feedback && (
              <LiquidGlassCard
                variant="tinted"
                tintBg={theme.successSoft}
                tintBorder={theme.successBorder}
                borderRadius={radius.md}
                contentStyle={styles.feedbackBox}
              >
                <AppIcon name="checkCircle" size={18} color={theme.success} weight="fill" />
                <Text style={[styles.feedbackText, { color: theme.success }]}>{feedback}</Text>
              </LiquidGlassCard>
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
                      ? 'checkCircle'
                      : 'home'
                    : 'plusCircle'
                }
                variant="primary"
                loading={busy}
                onPress={() => void handlePrimaryAction()}
              />
              <ActionButton
                label="Mở địa điểm & chỉ đường Google Maps"
                icon="navigate"
                variant="secondary"
                onPress={() =>
                  void Linking.openURL(
                    place.google_maps_url || `https://maps.google.com/?q=${place.lat},${place.lng}`
                  )
                }
              />
            </View>

            {visibleNearby.length > 0 && (
              <View style={{ gap: 12, marginTop: spacing.xs }}>
                <SectionHeader
                  icon="compass"
                  iconColor={theme.pine}
                  iconBg={theme.pineSoft}
                  title="Gần địa điểm này"
                  serif
                  right={
                    nearby.length > 3 ? (
                      <RefreshPillButton
                        compact
                        label="Làm mới"
                        onPress={() => setNearbyOffset(o => (o + 3) % nearby.length)}
                      />
                    ) : undefined
                  }
                />
                {visibleNearby.map(item => (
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
    </SylvanScene>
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
    height: 292,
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
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  floatingBackText: {
    fontFamily: fonts.sansBold,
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
    fontFamily: fonts.sansBold,
  },
  monoText: {
    fontFamily: fonts.monoBold,
    fontVariant: ['tabular-nums'],
  },
  heroBadgeDot: {
    width: 3,
    height: 3,
    borderRadius: 2,
    backgroundColor: 'rgba(255,255,255,0.55)',
  },
  bodySheet: {
    marginTop: -24,
    paddingHorizontal: spacing.md,
    gap: 14,
  },
  titleCard: {
    padding: spacing.md,
    gap: 6,
  },
  title: {
    fontSize: 25,
    fontFamily: fonts.serifBold,
    lineHeight: 32,
    letterSpacing: -0.3,
  },
  addressRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 6,
  },
  address: {
    flex: 1,
    fontSize: 13.5,
    fontFamily: fonts.sans,
    lineHeight: 20,
  },
  factsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  factWrap: {
    width: '48%',
    flexGrow: 1,
  },
  factTile: {
    padding: 13,
    gap: 5,
  },
  factLabel: {
    fontSize: 10,
    fontFamily: fonts.monoBold,
    letterSpacing: 0.4,
    marginTop: 2,
  },
  factVal: {
    fontSize: 13.5,
    fontFamily: fonts.sansBold,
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
    fontFamily: fonts.sansBold,
  },
  card: {
    padding: spacing.md,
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
    fontFamily: fonts.sans,
    lineHeight: 21,
  },
  bodyText: {
    fontSize: 14,
    fontFamily: fonts.sans,
    lineHeight: 21,
  },
  feedbackBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 12,
  },
  feedbackText: {
    flex: 1,
    fontSize: 13,
    fontFamily: fonts.sansBold,
    lineHeight: 19,
  },
  actions: { gap: 10 },
});
