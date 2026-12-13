import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Linking,
  Modal,
  Platform,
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
import { useDesktopLayout } from '@/hooks/use-desktop-layout';
import { getCachedPlaceSnapshot } from '@/services/place-cache';
import {
  fetchPlaceDetailV3,
  formatPriceRangeV3,
  type PlaceV3,
} from '@/services/travel-api';
import { useAppTheme } from '@/theme/ThemeProvider';
import { fonts, getCategoryMeta, primitives, spacing, surfaceMetrics } from '@/theme/highland';
import { getDesktopHeroFitMode, optimizePreviewImageUrl } from '@/utils/image-url';

const ENV_LABELS: Record<string, string> = {
  INDOOR: 'Trong nhà (có mái che)',
  OUTDOOR: 'Ngoài trời',
  MIXED: 'Trong nhà & Ngoài trời',
};

export default function PlaceDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { theme } = useAppTheme();
  const { isDesktop, detailMaxWidth, contentMaxWidth, height: winHeight } = useDesktopLayout();
  const { savedPlaceIds, toggleSavePlace } = useTravel();

  const [fetchedPlace, setFetchedPlace] = useState<PlaceV3 | null>(null);
  const [nearby, setNearby] = useState<PlaceV3[]>([]);
  const [loadedId, setLoadedId] = useState<string>('');
  const [error, setError] = useState('');
  const [addSheetOpen, setAddSheetOpen] = useState(false);
  const [wizardOpen, setWizardOpen] = useState(false);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [heroDims, setHeroDims] = useState<{ uri: string; width: number; height: number } | null>(null);
  const [toast, setToast] = useState('');

  const placeKey = id ? String(id) : '';
  const cachedPlace = useMemo(
    () => (placeKey ? getCachedPlaceSnapshot(placeKey) : null),
    [placeKey]
  );
  const resolvedPlace = (fetchedPlace && fetchedPlace.place_id === placeKey ? fetchedPlace : null) ?? cachedPlace;
  const loading = Boolean(placeKey) && loadedId !== placeKey && !resolvedPlace;

  useEffect(() => {
    if (!placeKey) return;
    let mounted = true;
    fetchPlaceDetailV3(placeKey)
      .then(res => {
        if (!mounted) return;
        setFetchedPlace(res.place);
        setNearby(res.nearby);
        setError('');
        setLoadedId(placeKey);
      })
      .catch(e => {
        if (!mounted) return;
        if (cachedPlace) {
          setFetchedPlace(cachedPlace);
          setNearby([]);
          setError('');
        } else {
          setError(e instanceof Error ? e.message : 'Không tải được thông tin địa điểm.');
        }
        setLoadedId(placeKey);
      });
    return () => {
      mounted = false;
    };
  }, [placeKey, cachedPlace]);

  useEffect(() => {
    if (!lightboxOpen || Platform.OS !== 'web' || typeof window === 'undefined') return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setLightboxOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [lightboxOpen]);

  if (loading) {
    return (
      <SafeAreaView style={[styles.centerScreen, { backgroundColor: theme.bg }]}>
        <ActivityIndicator size="large" color={theme.primary} />
      </SafeAreaView>
    );
  }

  if (error || !resolvedPlace) {
    return (
      <SafeAreaView style={[styles.centerScreen, { backgroundColor: theme.bg }]}>
        <AppIcon name="warning" size={34} color={theme.danger} weight="fill" />
        <Text style={[styles.errTitle, { color: theme.ink }]}>
          {error || 'Không tìm thấy địa điểm'}
        </Text>
        <ActionButton label="Quay lại" icon="arrowLeft" variant="secondary" onPress={() => router.back()} />
      </SafeAreaView>
    );
  }

  const place = resolvedPlace;
  const catMap = getCategoryMeta(theme);
  const cat = catMap[place.subcategory || place.category] ?? catMap[place.category] ?? catMap.SIGHTSEEING;
  const resolvedImage = optimizePreviewImageUrl(resolveAssetUrl(place.image_url), {
    isDesktop,
    variant: 'hero',
  });
  const activeDims = resolvedImage && heroDims?.uri === resolvedImage ? heroDims : null;
  const heroFitMode = isDesktop
    ? getDesktopHeroFitMode(activeDims?.width, activeDims?.height)
    : 'cover';
  const desktopHeroMaxHeight = Math.min(600, Math.max(380, Math.round(winHeight * 0.64)));
  const isSaved = savedPlaceIds.has(place.place_id);
  const priceLabel = formatPriceRangeV3(
    place.price_min_vnd,
    place.price_max_vnd,
    place.category === 'STAY' ? '/đêm' : ''
  );

  return (
    <SafeAreaView edges={['bottom']} style={[styles.screen, { backgroundColor: theme.bg }]}>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scrollContent}>
        {/* Full-Landscape Hero Image (clickable to inspect uncropped HD view) */}
        <View style={[isDesktop && styles.heroStageDesktop]}>
          <View
            testID="hover-zoom-card"
            style={[
              styles.heroWrap,
              isDesktop && [
                styles.heroWrapDesktop,
                { maxWidth: contentMaxWidth, maxHeight: desktopHeroMaxHeight, borderColor: theme.border },
              ],
              { backgroundColor: theme.surfaceMuted },
            ]}
          >
            <Pressable
              onPress={() => resolvedImage && setLightboxOpen(true)}
              disabled={!resolvedImage}
              accessibilityRole={resolvedImage ? 'button' : undefined}
              accessibilityLabel={`Xem toàn màn hình ảnh ${place.name}`}
              style={StyleSheet.absoluteFill}
            >
              {resolvedImage ? (
                <View testID="hover-zoom-media-subtle" style={StyleSheet.absoluteFill} pointerEvents="none">
                  {heroFitMode === 'contain-ambient' && (
                    <Image
                      source={{ uri: resolvedImage }}
                      contentFit="cover"
                      contentPosition="center"
                      blurRadius={26}
                      style={[StyleSheet.absoluteFill, styles.heroAmbientBlur]}
                    />
                  )}
                  <Image
                    source={{ uri: resolvedImage }}
                    contentFit={heroFitMode === 'contain-ambient' ? 'contain' : 'cover'}
                    contentPosition="center"
                    transition={220}
                    onLoad={event => {
                      const w = event.source?.width;
                      const h = event.source?.height;
                      if (w > 0 && h > 0) {
                        setHeroDims({ uri: resolvedImage, width: w, height: h });
                      }
                    }}
                    style={StyleSheet.absoluteFill}
                  />
                </View>
              ) : (
                <View style={[StyleSheet.absoluteFill, styles.fallbackHero, { backgroundColor: cat.bg }]}>
                  <AppIcon name={cat.icon} size={52} color={cat.color} weight="fill" />
                </View>
              )}
            </Pressable>

            <SafeAreaView edges={['top']} style={styles.heroControls} pointerEvents="box-none">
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
                  size={19}
                  color={isSaved ? primitives.coral600 : 'rgba(239, 243, 255, 0.72)'}
                  weight="fill"
                />
              </Pressable>
            </SafeAreaView>

            {resolvedImage ? (
              <Pressable
                onPress={() => setLightboxOpen(true)}
                accessibilityRole="button"
                accessibilityLabel="Xem ảnh gốc toàn màn hình"
                style={({ pressed }) => [styles.heroExpandPill, pressed && { opacity: 0.85 }]}
              >
                <AppIcon name="eye" size={14} color="#FFFFFF" weight="bold" />
                <Text style={styles.heroExpandText}>Xem toàn ảnh</Text>
              </Pressable>
            ) : null}
          </View>
        </View>

        <View
          style={[
            styles.body,
            {
              maxWidth: detailMaxWidth,
              paddingHorizontal: isDesktop ? spacing.lg : spacing.md,
            },
          ]}
        >
          {!!toast && (
            <View style={[styles.toastBar, { backgroundColor: theme.successSoft, borderColor: theme.successBorder }]}>
              <AppIcon name="checkCircle" size={16} color={theme.success} weight="fill" />
              <Text style={[styles.toastText, { color: theme.success }]}>{toast}</Text>
            </View>
          )}

          {/* Badges */}
          <View style={styles.badgeRow}>
            <View style={[styles.pill, { backgroundColor: cat.bg }]}>
              <AppIcon name={cat.icon} size={13} color={cat.color} weight="fill" />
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
              <AppIcon name="pin" size={16} color={theme.primary} weight="fill" />
              <Text style={[styles.addrText, { color: theme.inkSecondary }]}>{place.address}</Text>
            </Pressable>
          )}

          {/* 2x2 Key Facts Grid */}
          <View style={styles.factsGrid}>
            <View style={[styles.factBox, { backgroundColor: theme.surface, borderColor: theme.border }]}>
              <View style={styles.factHeadRow}>
                <AppIcon name="wallet" size={13} color={theme.primary} weight="fill" />
                <Text style={[styles.factLabel, { color: theme.muted }]}>Mức giá tham khảo</Text>
              </View>
              <Text style={[styles.factValue, { color: theme.primary }]}>{priceLabel}</Text>
            </View>
            <View style={[styles.factBox, { backgroundColor: theme.surface, borderColor: theme.border }]}>
              <View style={styles.factHeadRow}>
                <AppIcon name="clock" size={13} color={theme.paletteSteel} weight="fill" />
                <Text style={[styles.factLabel, { color: theme.muted }]}>Giờ mở cửa</Text>
              </View>
              <Text style={[styles.factValue, { color: theme.ink }]}>
                {place.opening_hours?.open
                  ? `${place.opening_hours.open} – ${place.opening_hours.close}`
                  : 'Linh hoạt'}
              </Text>
            </View>
            <View style={[styles.factBox, { backgroundColor: theme.surface, borderColor: theme.border }]}>
              <View style={styles.factHeadRow}>
                <AppIcon name="gauge" size={13} color={theme.paletteSteel} weight="fill" />
                <Text style={[styles.factLabel, { color: theme.muted }]}>Thời lượng gợi ý</Text>
              </View>
              <Text style={[styles.factValue, { color: theme.ink }]}>
                {place.visit_duration_minutes ? `~${place.visit_duration_minutes} phút` : '60 – 90 phút'}
              </Text>
            </View>
            <View style={[styles.factBox, { backgroundColor: theme.surface, borderColor: theme.border }]}>
              <View style={styles.factHeadRow}>
                <AppIcon name="compass" size={13} color={theme.paletteSteel} weight="fill" />
                <Text style={[styles.factLabel, { color: theme.muted }]}>Không gian</Text>
              </View>
              <Text style={[styles.factValue, { color: theme.ink }]}>
                {ENV_LABELS[place.environment] || 'Kết hợp'}
              </Text>
            </View>
          </View>

          {/* Highlights */}
          {place.highlights?.length > 0 && (
            <View style={[styles.infoCard, { backgroundColor: theme.surface, borderColor: theme.border }]}>
              <View style={styles.cardHeadRow}>
                <View style={[styles.cardIconBox, { backgroundColor: theme.paletteMist }]}>
                  <AppIcon name="sparkle" size={16} color={theme.primary} weight="fill" />
                </View>
                <Text style={[styles.cardHeading, { color: theme.ink }]}>Điểm nổi bật</Text>
              </View>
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
                <View style={[styles.cardIconBox, { backgroundColor: theme.warningSoft }]}>
                  <AppIcon name="bulb" size={16} color={theme.warning} weight="fill" />
                </View>
                <Text style={[styles.cardHeading, { color: theme.ink }]}>Kinh nghiệm hữu ích</Text>
              </View>
              <Text style={[styles.bodyText, { color: theme.inkSecondary }]}>{place.tips}</Text>
            </View>
          )}

          {/* Warnings */}
          {place.warnings?.length > 0 && (
            <View style={[styles.warnCard, { backgroundColor: theme.warningSoft, borderColor: theme.warningBorder }]}>
              <View style={styles.cardHeadRow}>
                <View style={[styles.cardIconBox, { backgroundColor: theme.surface }]}>
                  <AppIcon name="warning" size={16} color={theme.warning} weight="fill" />
                </View>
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
                <AppIcon name="navigate" size={16} color={theme.primary} weight="fill" />
                <Text style={[styles.extBtnText, { color: theme.ink }]}>Google Maps</Text>
              </Pressable>
            )}
            {!!place.website_url && (
              <Pressable
                onPress={() => void Linking.openURL(place.website_url!)}
                style={[styles.extBtn, { backgroundColor: theme.surface, borderColor: theme.border }]}
              >
                <AppIcon name="globe" size={16} color={theme.primary} weight="fill" />
                <Text style={[styles.extBtnText, { color: theme.ink }]}>Website</Text>
              </Pressable>
            )}
            {!!place.phone && (
              <Pressable
                onPress={() => void Linking.openURL(`tel:${place.phone}`)}
                style={[styles.extBtn, { backgroundColor: theme.surface, borderColor: theme.border }]}
              >
                <AppIcon name="phone" size={16} color={theme.primary} weight="fill" />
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
        <View style={[styles.bottomBarInner, { maxWidth: detailMaxWidth }]}>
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

      {/* Full-Resolution Landscape Lightbox Modal */}
      {resolvedImage ? (
        <Modal
          visible={lightboxOpen}
          transparent
          animationType="fade"
          onRequestClose={() => setLightboxOpen(false)}
        >
          <View style={styles.lightboxBackdrop}>
            <Pressable
              onPress={() => setLightboxOpen(false)}
              accessibilityRole="button"
              accessibilityLabel="Đóng chế độ xem ảnh"
              style={StyleSheet.absoluteFill}
            />
            <View style={styles.lightboxHeader} pointerEvents="box-none">
              <Text numberOfLines={1} style={styles.lightboxTitle}>
                {place.name}
              </Text>
              <Pressable
                onPress={() => setLightboxOpen(false)}
                accessibilityRole="button"
                accessibilityLabel="Đóng xem ảnh toàn màn hình"
                style={({ pressed }) => [styles.lightboxCloseBtn, pressed && { opacity: 0.85 }]}
              >
                <AppIcon name="close" size={20} color="#FFFFFF" weight="bold" />
              </Pressable>
            </View>
            <View style={styles.lightboxStage} pointerEvents="none">
              <Image
                source={{ uri: resolvedImage }}
                contentFit="contain"
                contentPosition="center"
                transition={180}
                style={styles.lightboxImage}
              />
            </View>
            {!!place.address && (
              <View style={styles.lightboxFooter} pointerEvents="none">
                <AppIcon name="pin" size={14} color={theme.paletteAzure} weight="fill" />
                <Text numberOfLines={1} style={styles.lightboxCaption}>
                  {place.address}
                </Text>
              </View>
            )}
          </View>
        </Modal>
      ) : null}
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
  heroStageDesktop: {
    width: '100%',
    paddingHorizontal: spacing.lg,
    paddingTop: 14,
  },
  heroWrap: {
    width: '100%',
    height: 270,
    position: 'relative',
    overflow: 'hidden',
  },
  heroWrapDesktop: {
    height: undefined,
    aspectRatio: 16 / 9,
    alignSelf: 'center',
    borderRadius: surfaceMetrics.cardRadius,
    borderWidth: 1,
  },
  fallbackHero: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroAmbientBlur: {
    opacity: 0.72,
    transform: [{ scale: 1.08 }],
  },
  heroControls: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingTop: 12,
    zIndex: 2,
  },
  heroBtn: {
    width: 38,
    height: 38,
    borderRadius: 10,
    backgroundColor: 'rgba(7, 37, 73, 0.76)',
    borderWidth: 1,
    borderColor: 'rgba(158, 202, 225, 0.36)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroExpandPill: {
    position: 'absolute',
    right: 14,
    bottom: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    height: 34,
    paddingHorizontal: 11,
    borderRadius: 10,
    backgroundColor: 'rgba(7, 37, 73, 0.78)',
    borderWidth: 1,
    borderColor: 'rgba(158, 202, 225, 0.36)',
    zIndex: 2,
  },
  heroExpandText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontFamily: fonts.sansSemiBold,
    includeFontPadding: false,
  },
  lightboxBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(7, 37, 73, 0.94)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing.lg,
  },
  lightboxHeader: {
    position: 'absolute',
    top: 18,
    left: 24,
    right: 24,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    zIndex: 3,
  },
  lightboxTitle: {
    flex: 1,
    color: '#FFFFFF',
    fontSize: 16,
    fontFamily: fonts.sansBold,
  },
  lightboxCloseBtn: {
    width: 38,
    height: 38,
    borderRadius: 10,
    backgroundColor: 'rgba(255, 255, 255, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.24)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  lightboxStage: {
    width: '94%',
    height: '80%',
    maxWidth: 1440,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 2,
  },
  lightboxImage: {
    width: '100%',
    height: '100%',
  },
  lightboxFooter: {
    position: 'absolute',
    bottom: 20,
    left: 24,
    right: 24,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    zIndex: 3,
  },
  lightboxCaption: {
    color: 'rgba(255, 255, 255, 0.84)',
    fontSize: 13,
    fontFamily: fonts.sans,
  },
  body: {
    padding: spacing.md,
    gap: 18,
    maxWidth: 740,
    width: '100%',
    alignSelf: 'center',
  },
  toastBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 13,
    paddingVertical: 11,
    borderRadius: surfaceMetrics.toastRadius,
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
    justifyContent: 'center',
    gap: 5,
    height: 28,
    paddingHorizontal: 10,
    borderRadius: 8,
  },
  pillText: {
    fontSize: 12,
    fontFamily: fonts.sansBold,
    includeFontPadding: false,
  },
  title: {
    fontSize: 25,
    fontFamily: fonts.sansExtraBold,
    letterSpacing: -0.4,
    lineHeight: 35,
  },
  addrRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 7,
  },
  addrText: {
    flex: 1,
    fontSize: 14,
    fontFamily: fonts.sans,
    lineHeight: 23,
  },
  factsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  factBox: {
    width: '47.5%',
    flexGrow: 1,
    padding: 13,
    borderRadius: surfaceMetrics.tileRadius,
    borderWidth: 1,
    gap: 5,
  },
  factHeadRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  factLabel: {
    fontSize: 11.5,
    fontFamily: fonts.sansSemiBold,
  },
  factValue: {
    fontSize: 14,
    fontFamily: fonts.sansBold,
  },
  infoCard: {
    padding: 16,
    borderRadius: surfaceMetrics.cardRadius,
    borderWidth: 1,
    gap: 12,
  },
  warnCard: {
    padding: 16,
    borderRadius: surfaceMetrics.cardRadius,
    borderWidth: 1,
    gap: 10,
  },
  cardHeadRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  cardIconBox: {
    width: surfaceMetrics.iconBoxSize,
    height: surfaceMetrics.iconBoxSize,
    borderRadius: surfaceMetrics.iconBoxRadius,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  cardHeading: {
    fontSize: surfaceMetrics.sectionTitleSize,
    lineHeight: surfaceMetrics.sectionTitleLineHeight,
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
    justifyContent: 'center',
    gap: 5,
    height: 28,
    paddingHorizontal: 10,
    borderRadius: 8,
  },
  highlightText: {
    fontSize: 12,
    fontFamily: fonts.sansSemiBold,
    includeFontPadding: false,
  },
  bodyText: {
    fontSize: 14,
    fontFamily: fonts.sans,
    lineHeight: 23,
  },
  linksRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  extBtn: {
    height: 40,
    paddingHorizontal: 13,
    borderRadius: 10,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
  },
  extBtnText: {
    fontSize: 13,
    fontFamily: fonts.sansSemiBold,
    includeFontPadding: false,
  },
  sectionTitle: {
    fontSize: 20,
    lineHeight: 28,
    fontFamily: fonts.sansExtraBold,
    letterSpacing: -0.3,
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
