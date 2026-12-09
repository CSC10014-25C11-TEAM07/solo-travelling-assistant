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

import { AddToTripSheet } from '@/components/travel/AddToTripSheet';
import { PlaceCardV3 } from '@/components/travel/PlaceCardV3';
import { TripWizardModal } from '@/components/travel/TripWizardModal';
import { AppIcon } from '@/components/ui/AppIcon';
import { ActionButton } from '@/components/ui/travel-primitives';
import { resolveAssetUrl } from '@/features/plan/api';
import { useTravel } from '@/features/travel/context';
import {
  fetchPlaceDetailV3,
  formatPriceRangeV3,
  type PlaceV3,
} from '@/services/travel-api';
import { useAppTheme } from '@/theme/ThemeProvider';
import { fonts, getCategoryMeta, radius, spacing } from '@/theme/highland';

const ENV_LABELS: Record<string, string> = {
  INDOOR: 'Trong nhà (có mái che)',
  OUTDOOR: 'Ngoài trời',
  MIXED: 'Trong nhà & Ngoài trời',
};

export default function PlaceDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { theme } = useAppTheme();
  const { savedPlaceIds, toggleSavePlace } = useTravel();

  const [place, setPlace] = useState<PlaceV3 | null>(null);
  const [nearby, setNearby] = useState<PlaceV3[]>([]);
  const [loadedId, setLoadedId] = useState<string>('');
  const [error, setError] = useState('');
  const [addSheetOpen, setAddSheetOpen] = useState(false);
  const [wizardOpen, setWizardOpen] = useState(false);
  const [toast, setToast] = useState('');

  const placeKey = id ? String(id) : '';
  const loading = Boolean(placeKey) && loadedId !== placeKey;

  useEffect(() => {
    if (!placeKey) return;
    let mounted = true;
    fetchPlaceDetailV3(placeKey)
      .then(res => {
        if (!mounted) return;
        setPlace(res.place);
        setNearby(res.nearby);
        setError('');
        setLoadedId(placeKey);
      })
      .catch(e => {
        if (!mounted) return;
        setError(e instanceof Error ? e.message : 'Không tải được thông tin địa điểm.');
        setLoadedId(placeKey);
      });
    return () => {
      mounted = false;
    };
  }, [placeKey]);

  if (loading) {
    return (
      <SafeAreaView style={[styles.centerScreen, { backgroundColor: theme.bg }]}>
        <ActivityIndicator size="large" color={theme.primary} />
      </SafeAreaView>
    );
  }

  if (error || !place) {
    return (
      <SafeAreaView style={[styles.centerScreen, { backgroundColor: theme.bg }]}>
        <AppIcon name="warning" size={34} color={theme.danger} weight="duotone" />
        <Text style={[styles.errTitle, { color: theme.ink }]}>
          {error || 'Không tìm thấy địa điểm'}
        </Text>
        <ActionButton label="Quay lại" icon="arrowLeft" variant="secondary" onPress={() => router.back()} />
      </SafeAreaView>
    );
  }

  const catMap = getCategoryMeta(theme);
  const cat = catMap[place.subcategory || place.category] ?? catMap[place.category] ?? catMap.SIGHTSEEING;
  const resolvedImage = resolveAssetUrl(place.image_url);
  const isSaved = savedPlaceIds.has(place.place_id);
  const priceLabel = formatPriceRangeV3(
    place.price_min_vnd,
    place.price_max_vnd,
    place.category === 'STAY' ? '/đêm' : ''
  );

  return (
    <SafeAreaView edges={['bottom']} style={[styles.screen, { backgroundColor: theme.bg }]}>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scrollContent}>
        {/* Hero Image */}
        <View style={[styles.heroWrap, { backgroundColor: theme.surfaceMuted }]}>
          {resolvedImage ? (
            <Image source={{ uri: resolvedImage }} contentFit="cover" transition={220} style={StyleSheet.absoluteFill} />
          ) : (
            <View style={[StyleSheet.absoluteFill, styles.fallbackHero, { backgroundColor: cat.bg }]}>
              <AppIcon name={cat.icon} size={52} color={cat.color} weight="duotone" />
            </View>
          )}

          <SafeAreaView edges={['top']} style={styles.heroControls}>
            <Pressable
              onPress={() => router.back()}
              accessibilityRole="button"
              accessibilityLabel="Quay lại"
              style={styles.heroBtn}
            >
              <AppIcon name="arrowLeft" size={20} color="#FFFFFF" weight="bold" />
            </Pressable>

            <Pressable
              onPress={() => void toggleSavePlace(place)}
              accessibilityRole="button"
              accessibilityLabel={isSaved ? 'Bỏ lưu địa điểm' : 'Lưu địa điểm'}
              style={styles.heroBtn}
            >
              <AppIcon
                name="heart"
                size={20}
                color={isSaved ? '#FF6B6B' : '#FFFFFF'}
                weight={isSaved ? 'fill' : 'regular'}
              />
            </Pressable>
          </SafeAreaView>
        </View>

        <View style={styles.body}>
          {!!toast && (
            <View style={[styles.toastBar, { backgroundColor: theme.successSoft, borderColor: theme.successBorder }]}>
              <AppIcon name="checkCircle" size={16} color={theme.success} weight="fill" />
              <Text style={[styles.toastText, { color: theme.success }]}>{toast}</Text>
            </View>
          )}

          {/* Badges */}
          <View style={styles.badgeRow}>
            <View style={[styles.pill, { backgroundColor: cat.bg }]}>
              <AppIcon name={cat.icon} size={13} color={cat.color} weight="duotone" />
              <Text style={[styles.pillText, { color: cat.color }]}>{cat.label}</Text>
            </View>

            {place.rating > 0 && (
              <View style={[styles.pill, { backgroundColor: theme.warningSoft }]}>
                <AppIcon name="star" size={13} color={theme.warning} weight="fill" />
                <Text style={[styles.pillText, { color: theme.warning }]}>{place.rating.toFixed(1)}</Text>
              </View>
            )}

            {place.is_open_now !== undefined && (
              <View
                style={[
                  styles.pill,
                  { backgroundColor: place.is_open_now ? theme.successSoft : theme.dangerSoft },
                ]}
              >
                <Text
                  style={[
                    styles.pillText,
                    { color: place.is_open_now ? theme.success : theme.danger },
                  ]}
                >
                  {place.is_open_now ? 'Đang mở cửa' : 'Đang đóng cửa'}
                </Text>
              </View>
            )}
          </View>

          <Text accessibilityRole="header" style={[styles.title, { color: theme.ink }]}>
            {place.name}
          </Text>

          {!!place.address && (
            <Pressable
              onPress={() => place.google_maps_url && void Linking.openURL(place.google_maps_url)}
              style={styles.addrRow}
            >
              <AppIcon name="pin" size={16} color={theme.primary} weight="duotone" />
              <Text style={[styles.addrText, { color: theme.inkSecondary }]}>{place.address}</Text>
            </Pressable>
          )}

          {/* 2x2 Key Facts Grid */}
          <View style={styles.factsGrid}>
            <View style={[styles.factBox, { backgroundColor: theme.surface, borderColor: theme.border }]}>
              <Text style={[styles.factLabel, { color: theme.muted }]}>Mức giá tham khảo</Text>
              <Text style={[styles.factValue, { color: theme.primary }]}>{priceLabel}</Text>
            </View>
            <View style={[styles.factBox, { backgroundColor: theme.surface, borderColor: theme.border }]}>
              <Text style={[styles.factLabel, { color: theme.muted }]}>Giờ mở cửa</Text>
              <Text style={[styles.factValue, { color: theme.ink }]}>
                {place.opening_hours?.open
                  ? `${place.opening_hours.open} – ${place.opening_hours.close}`
                  : 'Linh hoạt'}
              </Text>
            </View>
            <View style={[styles.factBox, { backgroundColor: theme.surface, borderColor: theme.border }]}>
              <Text style={[styles.factLabel, { color: theme.muted }]}>Thời lượng gợi ý</Text>
              <Text style={[styles.factValue, { color: theme.ink }]}>
                {place.visit_duration_minutes ? `~${place.visit_duration_minutes} phút` : '60 – 90 phút'}
              </Text>
            </View>
            <View style={[styles.factBox, { backgroundColor: theme.surface, borderColor: theme.border }]}>
              <Text style={[styles.factLabel, { color: theme.muted }]}>Không gian</Text>
              <Text style={[styles.factValue, { color: theme.ink }]}>
                {ENV_LABELS[place.environment] || 'Kết hợp'}
              </Text>
            </View>
          </View>

          {/* Highlights */}
          {place.highlights?.length > 0 && (
            <View style={[styles.infoCard, { backgroundColor: theme.surface, borderColor: theme.border }]}>
              <Text style={[styles.cardHeading, { color: theme.ink }]}>Điểm nổi bật</Text>
              <View style={styles.tagWrap}>
                {place.highlights.map((h, i) => (
                  <View key={i} style={[styles.highlightTag, { backgroundColor: theme.primarySoft }]}>
                    <AppIcon name="check" size={12} color={theme.primary} weight="bold" />
                    <Text style={[styles.highlightText, { color: theme.primary }]}>{h}</Text>
                  </View>
                ))}
              </View>
            </View>
          )}

          {/* Practical Tips */}
          {!!place.tips && (
            <View style={[styles.infoCard, { backgroundColor: theme.surface, borderColor: theme.border }]}>
              <View style={styles.cardHeadRow}>
                <AppIcon name="bulb" size={18} color={theme.warning} weight="duotone" />
                <Text style={[styles.cardHeading, { color: theme.ink }]}>Kinh nghiệm hữu ích</Text>
              </View>
              <Text style={[styles.bodyText, { color: theme.inkSecondary }]}>{place.tips}</Text>
            </View>
          )}

          {/* Warnings */}
          {place.warnings?.length > 0 && (
            <View style={[styles.warnCard, { backgroundColor: theme.warningSoft, borderColor: theme.warningBorder }]}>
              <View style={styles.cardHeadRow}>
                <AppIcon name="warning" size={18} color={theme.warning} weight="duotone" />
                <Text style={[styles.cardHeading, { color: theme.warning }]}>Lưu ý trước khi đi</Text>
              </View>
              {place.warnings.map((w, i) => (
                <Text key={i} style={[styles.bodyText, { color: theme.ink }]}>
                  • {w}
                </Text>
              ))}
            </View>
          )}

          {/* External Links */}
          <View style={styles.linksRow}>
            {!!place.google_maps_url && (
              <Pressable
                onPress={() => void Linking.openURL(place.google_maps_url)}
                style={[styles.extBtn, { backgroundColor: theme.surface, borderColor: theme.border }]}
              >
                <AppIcon name="navigate" size={16} color={theme.primary} weight="duotone" />
                <Text style={[styles.extBtnText, { color: theme.ink }]}>Google Maps</Text>
              </Pressable>
            )}
            {!!place.website_url && (
              <Pressable
                onPress={() => void Linking.openURL(place.website_url!)}
                style={[styles.extBtn, { backgroundColor: theme.surface, borderColor: theme.border }]}
              >
                <AppIcon name="globe" size={16} color={theme.primary} weight="duotone" />
                <Text style={[styles.extBtnText, { color: theme.ink }]}>Website</Text>
              </Pressable>
            )}
            {!!place.phone && (
              <Pressable
                onPress={() => void Linking.openURL(`tel:${place.phone}`)}
                style={[styles.extBtn, { backgroundColor: theme.surface, borderColor: theme.border }]}
              >
                <AppIcon name="phone" size={16} color={theme.primary} weight="duotone" />
                <Text style={[styles.extBtnText, { color: theme.ink }]}>{place.phone}</Text>
              </Pressable>
            )}
          </View>

          {/* Nearby Places */}
          {nearby.length > 0 && (
            <View style={{ gap: 10, marginTop: 4 }}>
              <Text style={[styles.sectionTitle, { color: theme.ink }]}>Địa điểm lân cận</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 12 }}>
                {nearby.map(n => (
                  <PlaceCardV3
                    key={n.place_id}
                    place={n}
                    compact
                    onPress={() => router.push(`/place/${encodeURIComponent(n.place_id)}`)}
                  />
                ))}
              </ScrollView>
            </View>
          )}
        </View>
      </ScrollView>

      {/* Sticky Bottom Action Bar */}
      <View style={[styles.bottomBar, { backgroundColor: theme.surface, borderTopColor: theme.border }]}>
        <View style={styles.bottomBarInner}>
          <View style={{ flex: 1 }}>
            <Text style={[styles.bottomPriceLabel, { color: theme.muted }]}>Mức giá</Text>
            <Text style={[styles.bottomPrice, { color: theme.primary }]} numberOfLines={1}>
              {priceLabel}
            </Text>
          </View>
          <ActionButton
            label={place.category === 'STAY' ? 'Chọn làm nơi lưu trú' : 'Thêm vào chuyến đi'}
            icon={place.category === 'STAY' ? 'home' : 'plusCircle'}
            onPress={() => setAddSheetOpen(true)}
          />
        </View>
      </View>

      <AddToTripSheet
        visible={addSheetOpen}
        place={place}
        onClose={() => setAddSheetOpen(false)}
        onAdded={(_, msg) => setToast(msg)}
        onRequestNewTrip={() => setWizardOpen(true)}
      />

      <TripWizardModal
        visible={wizardOpen}
        onClose={() => setWizardOpen(false)}
        onCreated={() => router.push('/(tabs)/trip')}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  centerScreen: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.lg,
    gap: 12,
  },
  errTitle: {
    fontSize: 16,
    fontFamily: fonts.sansBold,
    textAlign: 'center',
  },
  scrollContent: {
    paddingBottom: 28,
  },
  heroWrap: {
    width: '100%',
    height: 270,
    position: 'relative',
  },
  fallbackHero: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroControls: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.md,
    paddingTop: 10,
  },
  heroBtn: {
    width: 42,
    height: 42,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(15, 23, 42, 0.56)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  body: {
    padding: spacing.md,
    gap: 14,
    maxWidth: 740,
    width: '100%',
    alignSelf: 'center',
  },
  toastBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 12,
    borderRadius: radius.md,
    borderWidth: 1,
  },
  toastText: {
    flex: 1,
    fontSize: 13,
    fontFamily: fonts.sansBold,
  },
  badgeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.pill,
  },
  pillText: {
    fontSize: 12,
    fontFamily: fonts.sansBold,
  },
  title: {
    fontSize: 24,
    fontFamily: fonts.sansExtraBold,
    letterSpacing: -0.4,
    lineHeight: 31,
  },
  addrRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 7,
  },
  addrText: {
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
  factBox: {
    width: '47.5%',
    flexGrow: 1,
    padding: 12,
    borderRadius: radius.md,
    borderWidth: 1,
    gap: 3,
  },
  factLabel: {
    fontSize: 11.5,
    fontFamily: fonts.sans,
  },
  factValue: {
    fontSize: 14,
    fontFamily: fonts.sansBold,
  },
  infoCard: {
    padding: 14,
    borderRadius: radius.lg,
    borderWidth: 1,
    gap: 8,
  },
  warnCard: {
    padding: 14,
    borderRadius: radius.lg,
    borderWidth: 1,
    gap: 6,
  },
  cardHeadRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  cardHeading: {
    fontSize: 15,
    fontFamily: fonts.sansBold,
  },
  tagWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
  },
  highlightTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radius.pill,
  },
  highlightText: {
    fontSize: 12,
    fontFamily: fonts.sansSemiBold,
  },
  bodyText: {
    fontSize: 13.5,
    fontFamily: fonts.sans,
    lineHeight: 20,
  },
  linksRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  extBtn: {
    minHeight: 40,
    paddingHorizontal: 13,
    borderRadius: radius.md,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  extBtnText: {
    fontSize: 13,
    fontFamily: fonts.sansSemiBold,
  },
  sectionTitle: {
    fontSize: 17,
    fontFamily: fonts.sansBold,
  },
  bottomBar: {
    borderTopWidth: 1,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    alignItems: 'center',
  },
  bottomBarInner: {
    width: '100%',
    maxWidth: 740,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  bottomPriceLabel: {
    fontSize: 11,
    fontFamily: fonts.sans,
  },
  bottomPrice: {
    fontSize: 16,
    fontFamily: fonts.monoBold,
  },
});
