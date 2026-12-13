import { Image } from 'expo-image';
import { router, type Href } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';

import { AddToTripSheet } from '@/components/travel/AddToTripSheet';
import { DestinationInsightsCarousel } from '@/components/travel/DestinationInsightsCarousel';
import { DestinationPickerModal } from '@/components/travel/DestinationPickerModal';
import { DynamicDestinationBackdrop } from '@/components/travel/DynamicDestinationBackdrop';
import { PlaceCardV3 } from '@/components/travel/PlaceCardV3';
import { PosterScrimGradient } from '@/components/travel/PosterScrimGradient';
import { TripWizardModal } from '@/components/travel/TripWizardModal';
import { AppIcon } from '@/components/ui/AppIcon';
import {
  ActionButton,
  WeatherConditionIcon,
} from '@/components/ui/travel-primitives';
import { SocialImportModal } from '@/components/v2/SocialImportModal';
import { resolveAssetUrl } from '@/features/plan/api';
import { useTravel } from '@/features/travel/context';
import { useDesktopLayout } from '@/hooks/use-desktop-layout';
import {
  explorePlacesV3,
  fetchWeatherV3,
  formatCompactVnd,
  formatCurrencyVnd,
  GROUP_LABELS,
  TRANSPORT_LABELS,
  type DestinationWeather,
  type PlaceV3,
} from '@/services/travel-api';
import { useAppTheme } from '@/theme/ThemeProvider';
import { displayFonts, fonts, spacing, surfaceMetrics } from '@/theme/highland';
import { optimizePreviewImageUrl } from '@/utils/image-url';

export default function HomeDiscoveryScreen() {
  const { theme } = useAppTheme();
  const insets = useSafeAreaInsets();
  const { isDesktop, contentMaxWidth, floatingDockClearance, width } = useDesktopLayout();
  const {
    destinations,
    activeDestination,
    setActiveDestination,
    activeTrip,
    refreshAll,
  } = useTravel();

  const [destModalOpen, setDestModalOpen] = useState(false);
  const [wizardOpen, setWizardOpen] = useState(false);
  const [socialOpen, setSocialOpen] = useState(false);
  const [addTarget, setAddTarget] = useState<PlaceV3 | null>(null);
  const [forecastExpanded, setForecastExpanded] = useState(false);
  const [toast, setToast] = useState('');

  const [weather, setWeather] = useState<DestinationWeather | null>(null);
  const [stays, setStays] = useState<PlaceV3[]>([]);
  const [foods, setFoods] = useState<PlaceV3[]>([]);
  const [cafes, setCafes] = useState<PlaceV3[]>([]);
  const [sights, setSights] = useState<PlaceV3[]>([]);
  const [loadedDestId, setLoadedDestId] = useState<string>('');
  const [refreshing, setRefreshing] = useState(false);
  const feedReqIdRef = useRef(0);

  const loadingFeed = loadedDestId !== activeDestination.destination_id;

  const loadDestinationFeed = useCallback(async (destId: string, lat: number, lng: number, name: string) => {
    const reqId = ++feedReqIdRef.current;
    try {
      const [wRes, stayRes, foodRes, cafeRes, sightRes] = await Promise.all([
        fetchWeatherV3({ destination_id: destId, lat, lng, city_name: name, days: 4 }).catch(() => null),
        explorePlacesV3({ destination_id: destId, category: 'STAY', sort: 'rating', limit: 8 }).catch(() => ({ places: [] })),
        explorePlacesV3({ destination_id: destId, category: 'FOOD', sort: 'rating', limit: 8 }).catch(() => ({ places: [] })),
        explorePlacesV3({ destination_id: destId, category: 'CAFE', sort: 'rating', limit: 8 }).catch(() => ({ places: [] })),
        explorePlacesV3({ destination_id: destId, category: 'SIGHTSEEING', sort: 'rating', limit: 8 }).catch(() => ({ places: [] })),
      ]);
      if (reqId !== feedReqIdRef.current) return;
      setWeather(wRes);
      setStays(stayRes.places);
      setFoods(foodRes.places);
      setCafes(cafeRes.places);
      setSights(sightRes.places);
    } finally {
      if (reqId === feedReqIdRef.current) {
        setLoadedDestId(destId);
      }
    }
  }, []);

  useEffect(() => {
    void loadDestinationFeed(
      activeDestination.destination_id,
      activeDestination.center_lat || activeDestination.lat,
      activeDestination.center_lng || activeDestination.lng,
      activeDestination.name
    );
  }, [activeDestination, loadDestinationFeed]);

  async function onRefresh() {
    setRefreshing(true);
    await Promise.all([
      refreshAll(),
      loadDestinationFeed(
        activeDestination.destination_id,
        activeDestination.center_lat || activeDestination.lat,
        activeDestination.center_lng || activeDestination.lng,
        activeDestination.name
      ),
    ]);
    setRefreshing(false);
  }

  function showToast(msg: string) {
    setToast(msg);
    setTimeout(() => setToast(prev => (prev === msg ? '' : prev)), 3600);
  }

  const totalStops = activeTrip?.days.reduce((sum, d) => sum + d.items.length, 0) ?? 0;
  const visitedStops =
    activeTrip?.days.reduce((sum, d) => sum + d.items.filter(i => i.status === 'VISITED').length, 0) ?? 0;
  const topInset = Math.max(insets.top, Platform.OS === 'web' ? 14 : 10);
  const backdropHeight = isDesktop
    ? Math.round(Math.min(Math.max(width * 0.38, 504), 640))
    : topInset + 455;
  const regionSub = [activeDestination.region, activeDestination.country].filter(Boolean).join(' · ');

  return (
    <View style={[styles.screen, { backgroundColor: theme.bg }]}>
      <ScrollView
        style={styles.mainScroll}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void onRefresh()}
            tintColor={theme.primary}
            progressViewOffset={topInset}
          />
        }
        contentContainerStyle={[styles.scrollOuter, { paddingBottom: floatingDockClearance }]}
      >
        {/* Dynamic Full-Bleed Destination Hero Backdrop (changes smoothly with activeDestination) */}
        <DynamicDestinationBackdrop
          imageUrl={activeDestination.hero_image_url}
          destinationKey={activeDestination.destination_id}
          height={backdropHeight}
        />

        <View
          style={[
            styles.contentColumn,
            {
              paddingTop: topInset + (isDesktop ? 14 : 8),
              maxWidth: contentMaxWidth,
              paddingHorizontal: isDesktop ? spacing.xl : spacing.md,
            },
          ]}
        >
          {/* Aesthetic Handwritten Editorial Destination Header */}
          <View style={styles.heroHeaderRow}>
            <Pressable
              onPress={() => setDestModalOpen(true)}
              accessibilityRole="button"
              accessibilityLabel={`Đổi điểm đến, hiện tại là ${activeDestination.name}`}
              style={({ pressed }) => [styles.heroTitleBtn, pressed && { opacity: 0.78 }]}
            >
              <View style={styles.heroRegionRow}>
                <AppIcon name="pin" size={12} color={theme.primary} weight="fill" />
                <Text numberOfLines={1} style={[styles.heroRegion, { color: theme.primary }]}>
                  {regionSub || 'Việt Nam'}
                </Text>
              </View>
              <View style={styles.heroDestRow}>
                <Text
                  numberOfLines={1}
                  testID="hero-handwritten-title"
                  style={[
                    styles.heroDestName,
                    isDesktop && styles.heroDestNameDesktop,
                    { color: theme.ink },
                  ]}
                >
                  {activeDestination.name}
                </Text>
                <View
                  style={[
                    styles.heroCaretPill,
                    isDesktop && styles.heroCaretPillDesktop,
                    { borderColor: theme.borderStrong },
                  ]}
                >
                  <AppIcon name="caretDown" size={12} color={theme.primary} weight="bold" />
                </View>
              </View>
              <View style={styles.heroInkFlourish} pointerEvents="none">
                <Svg
                  width={isDesktop ? 92 : 70}
                  height={8}
                  viewBox="0 0 92 8"
                  fill="none"
                >
                  <Path
                    d="M 2 5.6 Q 44 1.2 90 4.8"
                    stroke={theme.primary}
                    strokeOpacity={0.65}
                    strokeWidth={2.2}
                    strokeLinecap="round"
                  />
                </Svg>
              </View>
            </Pressable>
          </View>

          {/* Flat Search Bar + Aligned AI Shortcut */}
          <View style={styles.searchRow}>
            <Pressable
              onPress={() => router.push('/search' as Href)}
              accessibilityRole="search"
              style={({ pressed }) => [
                styles.searchPill,
                {
                  backgroundColor: theme.surface,
                  borderColor: theme.borderStrong,
                  opacity: pressed ? 0.88 : 1,
                },
              ]}
            >
              <AppIcon name="search" size={17} color={theme.primary} weight="bold" />
              <Text numberOfLines={1} style={[styles.searchPlaceholder, { color: theme.muted }]}>
                Tìm địa điểm, món ngon tại {activeDestination.name}...
              </Text>
            </Pressable>

            <Pressable
              onPress={() => router.push('/(tabs)/assistant')}
              accessibilityRole="button"
              accessibilityLabel="Mở Trợ lý du lịch AI"
              style={({ pressed }) => [
                styles.aiShortcutBtn,
                {
                  backgroundColor: theme.primarySoft,
                  borderColor: theme.primaryBorder,
                  opacity: pressed ? 0.84 : 1,
                },
              ]}
            >
              <AppIcon name="sparkle" size={18} color={theme.primary} weight="fill" />
            </Pressable>
          </View>

          {/* Scenic Breathing Window + 10-Second Auto-Swiping General Info & Fun Facts */}
          <View style={[styles.scenicStage, isDesktop && styles.scenicStageDesktop]}>
            <DestinationInsightsCarousel destination={activeDestination} />
          </View>

          {/* Dual Flat Widgets (Weather + Active Trip / Quick Plan) */}
          <View style={styles.dualWidgetRow}>
            {/* Left Flat Widget: Live Weather */}
            <Pressable
              onPress={() => setForecastExpanded(v => !v)}
              accessibilityRole="button"
              accessibilityLabel="Xem dự báo thời tiết chi tiết"
              style={({ pressed }) => [
                styles.frostedWidget,
                {
                  backgroundColor: theme.surface,
                  borderColor: theme.borderStrong,
                  opacity: pressed ? 0.88 : 1,
                },
              ]}
            >
              <View style={styles.widgetTopRow}>
                <WeatherConditionIcon
                  rawIcon={weather?.icon_code}
                  rainProbPct={weather?.rain_prob_pct ?? 20}
                  size={20}
                />
                <Text numberOfLines={1} style={[styles.widgetMicro, { color: theme.inkSecondary }]}>
                  {weather ? weather.condition : 'Thời tiết'}
                </Text>
              </View>

              <View style={styles.widgetBottomMetric}>
                <Text style={[styles.widgetBigNum, { color: theme.ink }]}>
                  {weather ? `${Math.round(weather.current_temp_c)}°C` : '--°'}
                </Text>
                <Text numberOfLines={1} style={[styles.widgetSubMeta, { color: theme.muted }]}>
                  {weather
                    ? `${Math.round(weather.temp_min_c)}°–${Math.round(weather.temp_max_c)}° · ${weather.rain_prob_pct}% mưa`
                    : 'Đang cập nhật...'}
                </Text>
              </View>
            </Pressable>

            {/* Right Flat Widget: Active Trip OR Quick AI Plan */}
            {activeTrip ? (
              <Pressable
                onPress={() => router.push('/(tabs)/trip')}
                accessibilityRole="button"
                accessibilityLabel={`Mở chuyến đi ${activeTrip.title}`}
                style={({ pressed }) => [
                  styles.frostedWidget,
                  {
                    backgroundColor: theme.surface,
                    borderColor: theme.borderStrong,
                    opacity: pressed ? 0.88 : 1,
                  },
                ]}
              >
                <View style={styles.widgetTopRow}>
                  <View style={[styles.widgetTagDot, { backgroundColor: theme.paletteSteel }]} />
                  <Text numberOfLines={1} style={[styles.widgetMicro, { color: theme.primary }]}>
                    {activeTrip.start_date.slice(5)} → {activeTrip.end_date.slice(5)}
                  </Text>
                </View>

                <Text numberOfLines={1} style={[styles.widgetTripTitle, { color: theme.ink }]}>
                  {activeTrip.title}
                </Text>

                <View style={styles.widgetFootRow}>
                  <Text style={[styles.widgetSubMeta, { color: theme.muted }]}>
                    {visitedStops}/{totalStops} điểm
                  </Text>
                  <Text style={[styles.widgetPrice, { color: theme.primary }]}>
                    {formatCompactVnd(activeTrip.budget_summary.total_estimated_vnd, '0 VND')}
                  </Text>
                </View>
              </Pressable>
            ) : (
              <Pressable
                onPress={() => setWizardOpen(true)}
                accessibilityRole="button"
                accessibilityLabel={`Lập lịch trình AI cho ${activeDestination.name}`}
                style={({ pressed }) => [
                  styles.frostedWidget,
                  {
                    backgroundColor: theme.surface,
                    borderColor: theme.borderStrong,
                    opacity: pressed ? 0.88 : 1,
                  },
                ]}
              >
                <View style={styles.widgetTopRow}>
                  <AppIcon name="sparkle" size={16} color={theme.primary} weight="fill" />
                  <Text numberOfLines={1} style={[styles.widgetMicro, { color: theme.primary }]}>
                    Lập lịch 30s
                  </Text>
                </View>

                <Text numberOfLines={1} style={[styles.widgetTripTitle, { color: theme.ink }]}>
                  Đi {activeDestination.name}
                </Text>

                <View style={styles.widgetFootRow}>
                  <Text style={[styles.widgetSubMeta, { color: theme.muted }]}>
                    {activeDestination.avg_daily_budget_vnd
                      ? `~${formatCompactVnd(activeDestination.avg_daily_budget_vnd)}/ngày`
                      : 'Tối ưu AI'}
                  </Text>
                  <AppIcon name="arrowRight" size={15} color={theme.primary} weight="bold" />
                </View>
              </Pressable>
            )}
          </View>

          {/* Expandable 4-Day Weather Forecast Strip */}
          {forecastExpanded && weather?.daily && weather.daily.length > 0 && (
            <View style={[styles.forecastCard, { backgroundColor: theme.surface, borderColor: theme.border }]}>
              <Text style={[styles.forecastAdvisory, { color: theme.inkSecondary }]}>
                {weather.advisory}
              </Text>
              <View style={[styles.weatherForecast, { borderTopColor: theme.border }]}>
                {weather.daily.slice(0, 4).map(d => (
                  <View key={d.date} style={styles.forecastDay}>
                    <Text style={[styles.forecastDate, { color: theme.muted }]}>{d.date.slice(5)}</Text>
                    <WeatherConditionIcon rawIcon={d.icon_code} rainProbPct={d.rain_prob_pct} size={18} />
                    <Text style={[styles.forecastTemp, { color: theme.ink }]}>
                      {Math.round(d.temp_min_c)}°–{Math.round(d.temp_max_c)}°
                    </Text>
                    <Text
                      style={[
                        styles.forecastRain,
                        { color: d.rain_prob_pct >= 50 ? theme.primary : theme.muted },
                      ]}
                    >
                      {d.rain_prob_pct}% mưa
                    </Text>
                  </View>
                ))}
              </View>
            </View>
          )}

          {!!toast && (
            <View style={[styles.toastBar, { backgroundColor: theme.successSoft, borderColor: theme.successBorder }]}>
              <AppIcon name="checkCircle" size={16} color={theme.success} weight="fill" />
              <Text style={[styles.toastText, { color: theme.success }]}>{toast}</Text>
            </View>
          )}

          {/* Interactive Photo Destination Switcher (tap any city to transition background dynamically) */}
          <View style={styles.sectionBlock}>
            <View style={styles.sectionHead}>
              <View style={{ flex: 1 }}>
                <Text
                  accessibilityRole="header"
                  style={[
                    styles.sectionTitle,
                    isDesktop && styles.sectionTitleDesktop,
                    { color: theme.ink },
                  ]}
                >
                  Điểm đến nổi bật
                </Text>
                <Text style={[styles.sectionSub, isDesktop && styles.sectionSubDesktop, { color: theme.muted }]}>
                  Chạm thành phố để đổi không gian khám phá & gợi ý
                </Text>
              </View>
              <Pressable
                onPress={() => setDestModalOpen(true)}
                hitSlop={8}
                accessibilityRole="button"
                style={({ pressed }) => [styles.seeAllBtn, pressed && { opacity: 0.72 }]}
              >
                <Text style={[styles.seeAll, { color: theme.primary }]}>Tìm thêm</Text>
                <AppIcon name="caretRight" size={13} color={theme.primary} weight="bold" />
              </Pressable>
            </View>

            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.destStripScroll}
            >
              {destinations.map(dest => {
                const active = dest.destination_id === activeDestination.destination_id;
                const thumbUri = optimizePreviewImageUrl(resolveAssetUrl(dest.hero_image_url), {
                  isDesktop,
                  variant: 'card',
                });
                const isCurated = dest.catalog_status === 'CURATED';
                const tagText = dest.region || (isCurated ? 'Tuyển chọn' : 'Việt Nam');
                return (
                  <View key={dest.destination_id} style={styles.destCardSlot}>
                    <Pressable
                      testID="hover-zoom-card"
                      onPress={() => setActiveDestination(dest)}
                      accessibilityRole="button"
                      accessibilityState={{ selected: active }}
                      style={({ pressed }) => [
                        styles.destPhotoCard,
                        isDesktop && styles.destPhotoCardDesktop,
                        {
                          backgroundColor: theme.paletteNavy,
                          borderColor: active ? theme.paletteNavy : theme.border,
                          borderWidth: active ? 2 : 1,
                          opacity: pressed ? 0.92 : 1,
                        },
                      ]}
                    >
                      {thumbUri ? (
                        <View testID="hover-zoom-media" style={StyleSheet.absoluteFill} pointerEvents="none">
                          <Image
                            source={{ uri: thumbUri }}
                            contentFit="cover"
                            contentPosition="center"
                            transition={200}
                            style={StyleSheet.absoluteFill}
                          />
                        </View>
                      ) : (
                        <View style={[StyleSheet.absoluteFill, styles.destThumbFallback, { backgroundColor: theme.paletteMist }]}>
                          <AppIcon name="pin" size={24} color={theme.paletteNavy} weight="fill" />
                        </View>
                      )}

                      <PosterScrimGradient id={`dest-${dest.destination_id}`} />

                      <View style={styles.destBannerInner} pointerEvents="none">
                        <View
                          style={[
                            styles.destRegionPill,
                            active && { backgroundColor: theme.paletteNavy },
                          ]}
                        >
                          <Text
                            numberOfLines={1}
                            style={[
                              styles.destRegionPillText,
                              active && { color: '#FFFFFF' },
                            ]}
                          >
                            {tagText}
                          </Text>
                        </View>

                        <Text
                          numberOfLines={1}
                          style={[
                            styles.destChipName,
                            isDesktop && styles.destChipNameDesktop,
                          ]}
                        >
                          {dest.name}
                        </Text>
                      </View>
                    </Pressable>

                    {/* Active downward pointer triangle (Skyscanner-style) */}
                    {active ? (
                      <View
                        pointerEvents="none"
                        style={[styles.destActiveNotch, { borderTopColor: theme.paletteNavy }]}
                      />
                    ) : (
                      <View style={styles.destInactiveNotchSpacer} />
                    )}
                  </View>
                );
              })}
            </ScrollView>
          </View>

          {/* Active Trip Light-Blue Spotlight Card (or Quick Planner Banner) */}
          {activeTrip ? (
            <View style={[styles.tripCard, { backgroundColor: theme.surface, borderColor: theme.primaryBorder }]}>
              <View style={styles.tripCardTop}>
                <View style={[styles.tripBadge, { backgroundColor: theme.primarySoft }]}>
                  <AppIcon name="suitcase" size={13} color={theme.primary} weight="fill" />
                  <Text style={[styles.tripBadgeText, { color: theme.primary }]}>
                    CHUYẾN ĐI ĐANG MỞ
                  </Text>
                </View>
                <Text style={[styles.tripDates, { color: theme.muted }]}>
                  {activeTrip.start_date} → {activeTrip.end_date}
                </Text>
              </View>

              <Text style={[styles.tripTitle, { color: theme.ink }]} numberOfLines={1}>
                {activeTrip.title}
              </Text>
              <Text style={[styles.tripMeta, { color: theme.muted }]}>
                {activeTrip.destination_name} · {TRANSPORT_LABELS[activeTrip.transport_mode]} ·{' '}
                {GROUP_LABELS[activeTrip.travel_group]}
              </Text>

              <View style={styles.tripStatsRow}>
                <View style={[styles.tripStatPill, { backgroundColor: theme.primarySoft }]}>
                  <Text style={[styles.tripStatLabel, { color: theme.inkSecondary }]}>Điểm dừng</Text>
                  <Text style={[styles.tripStatVal, { color: theme.ink }]}>
                    {visitedStops}/{totalStops}
                  </Text>
                </View>
                <View style={[styles.tripStatPill, { backgroundColor: theme.primarySoft }]}>
                  <Text style={[styles.tripStatLabel, { color: theme.inkSecondary }]}>Dự kiến</Text>
                  <Text style={[styles.tripStatVal, { color: theme.primary }]}>
                    {formatCurrencyVnd(activeTrip.budget_summary.total_estimated_vnd, '0 VND')}
                  </Text>
                </View>
                <View style={[styles.tripStatPill, { backgroundColor: theme.primarySoft }]}>
                  <Text style={[styles.tripStatLabel, { color: theme.inkSecondary }]}>Đã chi</Text>
                  <Text style={[styles.tripStatVal, { color: theme.ink }]}>
                    {formatCompactVnd(activeTrip.budget_summary.actual_spent_vnd, '0 VND')}
                  </Text>
                </View>
              </View>

              <View style={styles.tripActions}>
                <ActionButton
                  label="Mở lịch trình"
                  icon="calendar"
                  variant="primary"
                  style={{ flex: 1 }}
                  onPress={() => router.push('/(tabs)/trip')}
                />
                <ActionButton
                  label="Chuyến mới"
                  icon="plus"
                  variant="secondary"
                  onPress={() => setWizardOpen(true)}
                />
              </View>
            </View>
          ) : (
            <View
              style={[
                styles.plannerBanner,
                isDesktop && styles.plannerBannerDesktop,
                { backgroundColor: theme.heroBg, borderColor: theme.primaryBorder },
              ]}
            >
              <View style={{ flex: 1, gap: 6 }}>
                <Text style={[styles.plannerTitle, { color: theme.heroInk }]}>
                  Lên lịch trình {activeDestination.name} trong 30 giây
                </Text>
                <Text style={[styles.plannerSub, { color: theme.heroSub }]}>
                  Tự động gom cụm theo khu vực, kiểm tra giờ mở cửa và ước tính ngân sách thực tế —
                  hoặc để AI lo trọn gói.
                </Text>
              </View>
              <ActionButton
                label="Bắt đầu tạo chuyến đi"
                icon="sparkle"
                variant="heroPrimary"
                onPress={() => setWizardOpen(true)}
              />
            </View>
          )}

          {/* Place Carousels */}
          {loadingFeed ? (
            <View style={styles.loaderWrap}>
              <ActivityIndicator size="small" color={theme.primary} />
              <Text style={[styles.loaderText, { color: theme.muted }]}>
                Đang tải gợi ý tại {activeDestination.name}...
              </Text>
            </View>
          ) : (
            <>
              <PlaceCarouselSection
                title={`Lưu trú nổi bật tại ${activeDestination.name}`}
                subtitle="Khách sạn, homestay & resort đánh giá cao"
                places={stays}
                onSeeAll={() => router.push({ pathname: '/(tabs)/explore', params: { category: 'STAY' } })}
                onSelectPlace={p => router.push(`/place/${encodeURIComponent(p.place_id)}`)}
                onAddPlace={p => setAddTarget(p)}
              />

              <PlaceCarouselSection
                title="Ẩm thực đáng thử"
                subtitle="Quán ăn địa phương & nhà hàng được yêu thích"
                places={foods}
                onSeeAll={() => router.push({ pathname: '/(tabs)/explore', params: { category: 'FOOD' } })}
                onSelectPlace={p => router.push(`/place/${encodeURIComponent(p.place_id)}`)}
                onAddPlace={p => setAddTarget(p)}
              />

              <PlaceCarouselSection
                title="Cà phê & Không gian thư giãn"
                subtitle="Quán view đẹp, làm việc hoặc nghỉ chân"
                places={cafes}
                onSeeAll={() => router.push({ pathname: '/(tabs)/explore', params: { category: 'CAFE' } })}
                onSelectPlace={p => router.push(`/place/${encodeURIComponent(p.place_id)}`)}
                onAddPlace={p => setAddTarget(p)}
              />

              <PlaceCarouselSection
                title="Điểm tham quan & Trải nghiệm"
                subtitle="Danh thắng, thiên nhiên và văn hóa bản địa"
                places={sights}
                onSeeAll={() => router.push({ pathname: '/(tabs)/explore', params: { category: 'SIGHTSEEING' } })}
                onSelectPlace={p => router.push(`/place/${encodeURIComponent(p.place_id)}`)}
                onAddPlace={p => setAddTarget(p)}
              />
            </>
          )}

          {/* Social Review Extractor Card */}
          <Pressable
            onPress={() => setSocialOpen(true)}
            style={[styles.socialBanner, { backgroundColor: theme.surface, borderColor: theme.border }]}
          >
            <View style={[styles.socialIcon, { backgroundColor: theme.primarySoft }]}>
              <AppIcon name="article" size={22} color={theme.primary} weight="duotone" />
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={[styles.socialTitle, { color: theme.ink }]}>
                Thấy địa điểm hay trên Facebook, Threads, TikTok?
              </Text>
              <Text style={[styles.socialSub, { color: theme.muted }]}>
                Dán bài review để AI tự trích xuất, định vị bản đồ và thêm thẳng vào chuyến đi.
              </Text>
            </View>
            <AppIcon name="caretRight" size={18} color={theme.muted} weight="bold" />
          </Pressable>
        </View>
      </ScrollView>

      <DestinationPickerModal
        visible={destModalOpen}
        selectedId={activeDestination.destination_id}
        onSelect={d => setActiveDestination(d)}
        onClose={() => setDestModalOpen(false)}
      />

      <TripWizardModal
        visible={wizardOpen}
        initialDestination={activeDestination}
        onClose={() => setWizardOpen(false)}
        onCreated={() => router.push('/(tabs)/trip')}
      />

      <AddToTripSheet
        visible={Boolean(addTarget)}
        place={addTarget}
        onClose={() => setAddTarget(null)}
        onAdded={(_, msg) => showToast(msg)}
        onRequestNewTrip={() => setWizardOpen(true)}
      />

      <SocialImportModal
        visible={socialOpen}
        onClose={() => setSocialOpen(false)}
        onRequestNewTrip={() => setWizardOpen(true)}
      />
    </View>
  );
}

function PlaceCarouselSection({
  title,
  subtitle,
  places,
  onSeeAll,
  onSelectPlace,
  onAddPlace,
}: {
  title: string;
  subtitle: string;
  places: PlaceV3[];
  onSeeAll: () => void;
  onSelectPlace: (p: PlaceV3) => void;
  onAddPlace: (p: PlaceV3) => void;
}) {
  const { theme } = useAppTheme();
  const { isDesktop } = useDesktopLayout();
  if (places.length === 0) return null;

  return (
    <View style={styles.sectionBlock}>
      <View style={styles.sectionHead}>
        <View style={{ flex: 1 }}>
          <Text
            accessibilityRole="header"
            style={[
              styles.sectionTitle,
              isDesktop && styles.sectionTitleDesktop,
              { color: theme.ink },
            ]}
          >
            {title}
          </Text>
          <Text style={[styles.sectionSub, isDesktop && styles.sectionSubDesktop, { color: theme.muted }]}>
            {subtitle}
          </Text>
        </View>
        <Pressable
          onPress={onSeeAll}
          hitSlop={8}
          accessibilityRole="button"
          style={({ pressed }) => [styles.seeAllBtn, pressed && { opacity: 0.72 }]}
        >
          <Text style={[styles.seeAll, { color: theme.primary }]}>Xem tất cả</Text>
          <AppIcon name="caretRight" size={13} color={theme.primary} weight="bold" />
        </Pressable>
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.hScroll}>
        {places.map(p => (
          <PlaceCardV3
            key={p.place_id}
            place={p}
            compact
            onPress={() => onSelectPlace(p)}
            onAddPress={() => onAddPlace(p)}
          />
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, minHeight: 0, overflow: 'hidden' },
  mainScroll: { flex: 1, minHeight: 0 },
  scrollOuter: {
    position: 'relative',
    paddingBottom: 34,
  },
  contentColumn: {
    paddingHorizontal: spacing.md,
    gap: 22,
    width: '100%',
    maxWidth: 760,
    alignSelf: 'center',
  },
  heroHeaderRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 12,
  },
  heroTitleBtn: {
    alignSelf: 'flex-start',
    maxWidth: '100%',
    gap: 2,
  },
  heroRegionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingLeft: 2,
  },
  heroRegion: {
    fontSize: 11.5,
    lineHeight: 17,
    letterSpacing: 1.6,
    textTransform: 'uppercase',
    fontFamily: fonts.sansBold,
    textShadowColor: 'rgba(239, 243, 255, 0.94)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 6,
  },
  heroDestRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  heroDestName: {
    fontSize: 46,
    fontFamily: displayFonts.handwritten,
    letterSpacing: 0.3,
    lineHeight: 60,
    paddingRight: 4,
    includeFontPadding: false,
    textShadowColor: 'rgba(239, 243, 255, 0.96)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 10,
  },
  heroDestNameDesktop: {
    fontSize: 58,
    lineHeight: 74,
    letterSpacing: 0.5,
    paddingRight: 6,
  },
  heroCaretPill: {
    width: 26,
    height: 26,
    borderRadius: 999,
    borderWidth: 1,
    backgroundColor: 'rgba(255, 255, 255, 0.94)',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
  },
  heroCaretPillDesktop: {
    width: 28,
    height: 28,
    marginTop: 6,
  },
  heroInkFlourish: {
    marginTop: -6,
    paddingLeft: 4,
  },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  searchPill: {
    flex: 1,
    height: 44,
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  searchPlaceholder: {
    flex: 1,
    fontSize: 13.5,
    fontFamily: fonts.sans,
    includeFontPadding: false,
  },
  aiShortcutBtn: {
    width: 44,
    height: 44,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scenicStage: {
    minHeight: 132,
    justifyContent: 'flex-end',
    alignItems: 'flex-start',
    paddingBottom: 2,
  },
  scenicStageDesktop: {
    minHeight: 224,
  },
  dualWidgetRow: {
    flexDirection: 'row',
    gap: 10,
  },
  frostedWidget: {
    flex: 1,
    borderRadius: surfaceMetrics.cardRadius,
    borderWidth: 1,
    padding: 14,
    gap: 8,
    minHeight: 104,
    justifyContent: 'space-between',
  },
  widgetTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  widgetTagDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  widgetMicro: {
    flex: 1,
    fontSize: 11.5,
    fontFamily: fonts.sansSemiBold,
  },
  widgetBottomMetric: {
    gap: 2,
  },
  widgetBigNum: {
    fontSize: 28,
    fontFamily: fonts.monoBold,
    letterSpacing: -0.8,
  },
  widgetTripTitle: {
    fontSize: 15,
    fontFamily: fonts.sansBold,
    letterSpacing: -0.2,
  },
  widgetFootRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
  widgetSubMeta: {
    fontSize: 11.5,
    fontFamily: fonts.sansMedium,
  },
  widgetPrice: {
    fontSize: 12.5,
    fontFamily: fonts.monoBold,
  },
  forecastCard: {
    borderRadius: surfaceMetrics.cardRadius,
    borderWidth: 1,
    padding: 14,
    gap: 10,
  },
  forecastAdvisory: {
    fontSize: 13,
    fontFamily: fonts.sans,
    lineHeight: 21,
  },
  weatherForecast: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    paddingTop: 10,
  },
  forecastDay: {
    alignItems: 'center',
    gap: 3,
    flex: 1,
  },
  forecastDate: {
    fontSize: 11,
    fontFamily: fonts.mono,
  },
  forecastTemp: {
    fontSize: 11.5,
    fontFamily: fonts.monoBold,
  },
  forecastRain: {
    fontSize: 10.5,
    fontFamily: fonts.sansMedium,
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
  destStripScroll: {
    gap: 12,
    paddingRight: 8,
  },
  destCardSlot: {
    alignItems: 'center',
  },
  destPhotoCard: {
    width: 196,
    height: 96,
    borderRadius: 12,
    overflow: 'hidden',
    position: 'relative',
  },
  destPhotoCardDesktop: {
    width: 248,
    height: 112,
  },
  destThumbFallback: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  destBannerInner: {
    flex: 1,
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    padding: 12,
    zIndex: 2,
  },
  destRegionPill: {
    height: 22,
    paddingHorizontal: 8,
    borderRadius: 6,
    backgroundColor: 'rgba(239, 243, 255, 0.92)',
    alignItems: 'center',
    justifyContent: 'center',
    maxWidth: '85%',
  },
  destRegionPillText: {
    fontSize: 11,
    fontFamily: fonts.sansBold,
    color: '#072549',
    includeFontPadding: false,
  },
  destChipName: {
    color: '#FFFFFF',
    fontSize: 17,
    fontFamily: fonts.sansExtraBold,
    letterSpacing: -0.3,
    includeFontPadding: false,
  },
  destChipNameDesktop: {
    fontSize: 20,
    letterSpacing: -0.4,
  },
  destActiveNotch: {
    width: 0,
    height: 0,
    borderLeftWidth: 7,
    borderRightWidth: 7,
    borderTopWidth: 7,
    borderLeftColor: 'transparent',
    borderRightColor: 'transparent',
    marginTop: -1,
  },
  destInactiveNotchSpacer: {
    height: 6,
  },
  tripCard: {
    borderRadius: surfaceMetrics.cardRadius,
    borderWidth: 1,
    padding: 16,
    gap: 10,
  },
  tripCardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  tripBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: surfaceMetrics.chipRadius,
  },
  tripBadgeText: {
    fontSize: 10.5,
    fontFamily: fonts.monoBold,
  },
  tripDates: {
    fontSize: 11.5,
    fontFamily: fonts.mono,
  },
  tripTitle: {
    fontSize: 19,
    lineHeight: 26,
    fontFamily: fonts.sansExtraBold,
    letterSpacing: -0.3,
  },
  tripMeta: {
    fontSize: 13,
    lineHeight: 20,
    fontFamily: fonts.sans,
  },
  tripStatsRow: {
    flexDirection: 'row',
    gap: 8,
  },
  tripStatPill: {
    flex: 1,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: surfaceMetrics.controlRadius,
    gap: 2,
  },
  tripStatLabel: {
    fontSize: 10.5,
    fontFamily: fonts.sans,
  },
  tripStatVal: {
    fontSize: 14,
    fontFamily: fonts.monoBold,
  },
  tripActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 4,
  },
  plannerBanner: {
    borderRadius: surfaceMetrics.cardRadius,
    borderWidth: 1,
    padding: 18,
    gap: 14,
  },
  plannerBannerDesktop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 20,
  },
  seeAllBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    minHeight: 32,
    paddingHorizontal: 4,
  },
  plannerTitle: {
    fontSize: 20,
    lineHeight: 28,
    fontFamily: fonts.sansExtraBold,
    letterSpacing: -0.3,
  },
  plannerSub: {
    fontSize: 13.5,
    fontFamily: fonts.sans,
    lineHeight: 22,
  },
  sectionBlock: {
    gap: 14,
    marginTop: 10,
  },
  sectionHead: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: 12,
  },
  sectionTitle: {
    fontSize: 22,
    lineHeight: 32,
    fontFamily: fonts.sansExtraBold,
    letterSpacing: -0.45,
  },
  sectionTitleDesktop: {
    fontSize: 26,
    lineHeight: 38,
    letterSpacing: -0.55,
  },
  sectionSub: {
    fontSize: 12.5,
    lineHeight: 20,
    fontFamily: fonts.sans,
    marginTop: 4,
  },
  sectionSubDesktop: {
    fontSize: 13.5,
    lineHeight: 22,
    marginTop: 4,
  },
  seeAll: {
    fontSize: 13.5,
    fontFamily: fonts.sansBold,
  },
  hScroll: {
    gap: 12,
    paddingRight: 8,
  },
  loaderWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 24,
  },
  loaderText: {
    fontSize: 13,
    fontFamily: fonts.sans,
  },
  socialBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    borderRadius: surfaceMetrics.cardRadius,
    borderWidth: 1,
  },
  socialIcon: {
    width: 42,
    height: 42,
    borderRadius: surfaceMetrics.controlRadius,
    alignItems: 'center',
    justifyContent: 'center',
  },
  socialTitle: {
    fontSize: 14,
    fontFamily: fonts.sansBold,
  },
  socialSub: {
    fontSize: 12,
    fontFamily: fonts.sans,
    lineHeight: 17,
  },
});
