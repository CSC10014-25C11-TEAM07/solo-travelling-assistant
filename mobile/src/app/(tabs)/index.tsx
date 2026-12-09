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

import { AddToTripSheet } from '@/components/travel/AddToTripSheet';
import { DestinationPickerModal } from '@/components/travel/DestinationPickerModal';
import { DynamicDestinationBackdrop } from '@/components/travel/DynamicDestinationBackdrop';
import { PlaceCardV3 } from '@/components/travel/PlaceCardV3';
import { TripWizardModal } from '@/components/travel/TripWizardModal';
import { AppIcon } from '@/components/ui/AppIcon';
import {
  ActionButton,
  WeatherConditionIcon,
} from '@/components/ui/travel-primitives';
import { SocialImportModal } from '@/components/v2/SocialImportModal';
import { resolveAssetUrl } from '@/features/plan/api';
import { useTravel } from '@/features/travel/context';
import {
  explorePlacesV3,
  fetchWeatherV3,
  formatCompactVnd,
  GROUP_LABELS,
  TRANSPORT_LABELS,
  type DestinationWeather,
  type PlaceV3,
} from '@/services/travel-api';
import { useAppTheme } from '@/theme/ThemeProvider';
import { fonts, radius, spacing, type AppIconName } from '@/theme/highland';

const QUICK_CATEGORIES: {
  id: string;
  label: string;
  sub: string;
  icon: AppIconName;
  tint: string;
  tintBg: string;
}[] = [
  { id: 'STAY', label: 'Lưu trú', sub: 'Khách sạn', icon: 'home', tint: '#006EC7', tintBg: '#E8F4FF' },
  { id: 'FOOD', label: 'Ẩm thực', sub: 'Quán ngon', icon: 'food', tint: '#C2410C', tintBg: '#FFF3EC' },
  { id: 'CAFE', label: 'Cà phê', sub: 'View đẹp', icon: 'coffee', tint: '#9A3412', tintBg: '#FFF5E6' },
  { id: 'SIGHTSEEING', label: 'Tham quan', sub: 'Khám phá', icon: 'camera', tint: '#026AA7', tintBg: '#E6F6FF' },
  { id: 'UTILITY', label: 'Tiện ích', sub: 'Cần thiết', icon: 'shield', tint: '#3B5570', tintBg: '#EDF5FC' },
];

export default function HomeDiscoveryScreen() {
  const { theme } = useAppTheme();
  const insets = useSafeAreaInsets();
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
  const backdropHeight = topInset + 435;
  const regionSub = [activeDestination.region, activeDestination.country].filter(Boolean).join(', ');

  return (
    <View style={[styles.screen, { backgroundColor: theme.bg }]}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void onRefresh()}
            tintColor={theme.primary}
            progressViewOffset={topInset}
          />
        }
        contentContainerStyle={styles.scrollOuter}
      >
        {/* Dynamic Full-Bleed Destination Hero Backdrop (changes smoothly with activeDestination) */}
        <DynamicDestinationBackdrop
          imageUrl={activeDestination.hero_image_url}
          destinationKey={activeDestination.destination_id}
          height={backdropHeight}
        />

        <View style={[styles.contentColumn, { paddingTop: topInset + 8 }]}>
          {/* Editorial Destination Header (AEROFLY style) */}
          <View style={styles.heroHeaderRow}>
            <Pressable
              onPress={() => setDestModalOpen(true)}
              accessibilityRole="button"
              accessibilityLabel={`Đổi điểm đến, hiện tại là ${activeDestination.name}`}
              style={({ pressed }) => [styles.heroTitleBtn, pressed && { opacity: 0.78 }]}
            >
              <Text numberOfLines={1} style={[styles.heroRegion, { color: theme.inkSecondary }]}>
                {regionSub || 'Việt Nam'}
              </Text>
              <View style={styles.heroDestRow}>
                <Text numberOfLines={1} style={[styles.heroDestName, { color: theme.ink }]}>
                  {activeDestination.name}
                </Text>
                <View style={[styles.heroCaretPill, { backgroundColor: 'rgba(255, 255, 255, 0.82)', borderColor: theme.border }]}>
                  <AppIcon name="caretDown" size={14} color={theme.primary} weight="bold" />
                </View>
              </View>
            </Pressable>

            <Pressable
              onPress={() => setWizardOpen(true)}
              accessibilityRole="button"
              accessibilityLabel="Tạo chuyến đi mới"
              style={({ pressed }) => [
                styles.newTripBtn,
                { backgroundColor: theme.primary, opacity: pressed ? 0.9 : 1 },
              ]}
            >
              <AppIcon name="plus" size={15} color="#FFFFFF" weight="bold" />
              <Text style={styles.newTripBtnText}>Tạo chuyến</Text>
            </Pressable>
          </View>

          {/* Frosted Pill Search Bar (AEROFLY center-screen style) */}
          <View style={styles.searchRow}>
            <Pressable
              onPress={() => router.push('/search' as Href)}
              accessibilityRole="search"
              style={({ pressed }) => [
                styles.searchPill,
                {
                  backgroundColor: 'rgba(255, 255, 255, 0.94)',
                  borderColor: theme.border,
                  opacity: pressed ? 0.92 : 1,
                },
              ]}
            >
              <AppIcon name="search" size={18} color={theme.primary} weight="bold" />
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
                  backgroundColor: 'rgba(255, 255, 255, 0.94)',
                  borderColor: theme.border,
                  opacity: pressed ? 0.85 : 1,
                },
              ]}
            >
              <AppIcon name="sparkle" size={19} color={theme.primary} weight="duotone" />
            </Pressable>
          </View>

          {/* Scenic Breathing Window + Floating Destination Badge over Dynamic Photo */}
          <View style={styles.scenicStage}>
            <Pressable
              onPress={() => setDestModalOpen(true)}
              style={[
                styles.floatingDestBadge,
                {
                  backgroundColor: 'rgba(255, 255, 255, 0.92)',
                  borderColor: 'rgba(255, 255, 255, 0.96)',
                },
              ]}
            >
              <AppIcon name="pin" size={14} color={theme.primary} weight="fill" />
              <Text numberOfLines={1} style={[styles.floatingDestBadgeText, { color: theme.ink }]}>
                {activeDestination.catalog_status === 'CURATED'
                  ? `${activeDestination.name} · Dữ liệu chuyên sâu`
                  : `${activeDestination.name} · Khám phá trực tuyến`}
              </Text>
            </Pressable>
          </View>

          {/* Dual Floating Frosted Glass Widgets (Weather + Active Trip / Quick Plan — AEROFLY style) */}
          <View style={styles.dualWidgetRow}>
            {/* Left Frosted Widget: Live Weather */}
            <Pressable
              onPress={() => setForecastExpanded(v => !v)}
              accessibilityRole="button"
              accessibilityLabel="Xem dự báo thời tiết chi tiết"
              style={({ pressed }) => [
                styles.frostedWidget,
                {
                  backgroundColor: 'rgba(255, 255, 255, 0.90)',
                  borderColor: 'rgba(214, 232, 251, 0.95)',
                  opacity: pressed ? 0.92 : 1,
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

            {/* Right Frosted Widget: Active Trip OR Quick AI Plan */}
            {activeTrip ? (
              <Pressable
                onPress={() => router.push('/(tabs)/trip')}
                accessibilityRole="button"
                accessibilityLabel={`Mở chuyến đi ${activeTrip.title}`}
                style={({ pressed }) => [
                  styles.frostedWidget,
                  {
                    backgroundColor: 'rgba(255, 255, 255, 0.90)',
                    borderColor: 'rgba(214, 232, 251, 0.95)',
                    opacity: pressed ? 0.92 : 1,
                  },
                ]}
              >
                <View style={styles.widgetTopRow}>
                  <View style={[styles.widgetTagDot, { backgroundColor: theme.primary }]} />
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
                    backgroundColor: 'rgba(255, 255, 255, 0.90)',
                    borderColor: 'rgba(214, 232, 251, 0.95)',
                    opacity: pressed ? 0.92 : 1,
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

          {/* AEROFLY-Style White Rounded Quick Category Cards */}
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.catRow}
          >
            {QUICK_CATEGORIES.map(c => (
              <Pressable
                key={c.id}
                onPress={() => router.push({ pathname: '/(tabs)/explore', params: { category: c.id } })}
                style={({ pressed }) => [
                  styles.catCard,
                  {
                    backgroundColor: theme.surface,
                    borderColor: theme.border,
                    opacity: pressed ? 0.85 : 1,
                  },
                ]}
              >
                <View style={[styles.catIconBubble, { backgroundColor: c.tintBg }]}>
                  <AppIcon name={c.icon} size={20} color={c.tint} weight="duotone" />
                </View>
                <Text style={[styles.catLabel, { color: theme.ink }]} numberOfLines={1}>
                  {c.label}
                </Text>
                <Text style={[styles.catSub, { color: theme.muted }]} numberOfLines={1}>
                  {c.sub}
                </Text>
              </Pressable>
            ))}
          </ScrollView>

          {/* Interactive Photo Destination Switcher (tap any city to transition background dynamically) */}
          <View style={styles.sectionBlock}>
            <View style={styles.sectionHead}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.sectionTitle, { color: theme.ink }]}>Điểm đến nổi bật</Text>
                <Text style={[styles.sectionSub, { color: theme.muted }]}>
                  Chạm thành phố để đổi không gian khám phá & gợi ý
                </Text>
              </View>
              <Pressable onPress={() => setDestModalOpen(true)} hitSlop={8}>
                <Text style={[styles.seeAll, { color: theme.primary }]}>Tìm thêm</Text>
              </Pressable>
            </View>

            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.hScroll}>
              {destinations.map(dest => {
                const active = dest.destination_id === activeDestination.destination_id;
                const thumbUri = resolveAssetUrl(dest.hero_image_url);
                return (
                  <Pressable
                    key={dest.destination_id}
                    onPress={() => setActiveDestination(dest)}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    style={({ pressed }) => [
                      styles.destPhotoCard,
                      {
                        backgroundColor: theme.surface,
                        borderColor: active ? theme.primary : theme.border,
                        borderWidth: active ? 2 : 1,
                        opacity: pressed ? 0.92 : 1,
                      },
                    ]}
                  >
                    <View style={[styles.destThumbWrap, { backgroundColor: theme.surfaceMuted }]}>
                      {thumbUri ? (
                        <Image
                          source={{ uri: thumbUri }}
                          contentFit="cover"
                          transition={200}
                          style={StyleSheet.absoluteFill}
                        />
                      ) : (
                        <View style={[StyleSheet.absoluteFill, styles.destThumbFallback]}>
                          <AppIcon name="pin" size={20} color={theme.primary} weight="duotone" />
                        </View>
                      )}
                      {active && (
                        <View style={[styles.destActiveBadge, { backgroundColor: theme.primary }]}>
                          <AppIcon name="check" size={11} color="#FFFFFF" weight="bold" />
                        </View>
                      )}
                    </View>
                    <View style={styles.destCardBody}>
                      <Text numberOfLines={1} style={[styles.destChipName, { color: active ? theme.primary : theme.ink }]}>
                        {dest.name}
                      </Text>
                      <Text numberOfLines={1} style={[styles.destChipRegion, { color: theme.muted }]}>
                        {dest.region}
                      </Text>
                    </View>
                  </Pressable>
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
                    {formatCompactVnd(activeTrip.budget_summary.total_estimated_vnd, '0 VND')}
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
            <View style={[styles.plannerBanner, { backgroundColor: theme.heroBg }]}>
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
  if (places.length === 0) return null;

  return (
    <View style={styles.sectionBlock}>
      <View style={styles.sectionHead}>
        <View style={{ flex: 1 }}>
          <Text style={[styles.sectionTitle, { color: theme.ink }]}>{title}</Text>
          <Text style={[styles.sectionSub, { color: theme.muted }]}>{subtitle}</Text>
        </View>
        <Pressable onPress={onSeeAll} hitSlop={8}>
          <Text style={[styles.seeAll, { color: theme.primary }]}>Xem tất cả</Text>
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
  screen: { flex: 1 },
  scrollOuter: {
    position: 'relative',
    paddingBottom: 34,
  },
  contentColumn: {
    paddingHorizontal: spacing.md,
    gap: 16,
    width: '100%',
    maxWidth: 760,
    alignSelf: 'center',
  },
  heroHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  heroTitleBtn: {
    flex: 1,
    gap: 2,
  },
  heroRegion: {
    fontSize: 13,
    fontFamily: fonts.sansSemiBold,
  },
  heroDestRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  heroDestName: {
    fontSize: 30,
    fontFamily: fonts.sansExtraBold,
    letterSpacing: -0.7,
    lineHeight: 36,
  },
  heroCaretPill: {
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  newTripBtn: {
    minHeight: 42,
    paddingHorizontal: 14,
    borderRadius: radius.pill,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    shadowColor: '#006EC7',
    shadowOpacity: 0.24,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 3,
  },
  newTripBtnText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontFamily: fonts.sansBold,
  },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  searchPill: {
    flex: 1,
    minHeight: 48,
    borderRadius: radius.pill,
    borderWidth: 1,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    shadowColor: '#0F243D',
    shadowOpacity: 0.08,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 2,
  },
  searchPlaceholder: {
    flex: 1,
    fontSize: 13.5,
    fontFamily: fonts.sans,
  },
  aiShortcutBtn: {
    width: 48,
    height: 48,
    borderRadius: 24,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#0F243D',
    shadowOpacity: 0.08,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 2,
  },
  scenicStage: {
    minHeight: 112,
    justifyContent: 'flex-end',
    alignItems: 'flex-end',
    paddingBottom: 4,
  },
  floatingDestBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: radius.pill,
    borderWidth: 1,
    shadowColor: '#0F243D',
    shadowOpacity: 0.14,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 3,
  },
  floatingDestBadgeText: {
    fontSize: 12,
    fontFamily: fonts.sansBold,
  },
  dualWidgetRow: {
    flexDirection: 'row',
    gap: 10,
  },
  frostedWidget: {
    flex: 1,
    borderRadius: radius.xl,
    borderWidth: 1,
    padding: 14,
    gap: 8,
    minHeight: 104,
    justifyContent: 'space-between',
    shadowColor: '#0F243D',
    shadowOpacity: 0.08,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 3,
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
    borderRadius: radius.lg,
    borderWidth: 1,
    padding: 14,
    gap: 10,
  },
  forecastAdvisory: {
    fontSize: 12.5,
    fontFamily: fonts.sans,
    lineHeight: 18,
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
    padding: 12,
    borderRadius: radius.md,
    borderWidth: 1,
  },
  toastText: {
    flex: 1,
    fontSize: 13,
    fontFamily: fonts.sansBold,
  },
  catRow: {
    gap: 10,
    paddingVertical: 2,
    paddingRight: 8,
  },
  catCard: {
    width: 96,
    borderRadius: radius.lg,
    borderWidth: 1,
    paddingVertical: 12,
    paddingHorizontal: 8,
    alignItems: 'center',
    gap: 5,
    shadowColor: '#0F243D',
    shadowOpacity: 0.05,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 1,
  },
  catIconBubble: {
    width: 40,
    height: 40,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  catLabel: {
    fontSize: 12.5,
    fontFamily: fonts.sansBold,
    textAlign: 'center',
  },
  catSub: {
    fontSize: 10.5,
    fontFamily: fonts.sans,
    textAlign: 'center',
  },
  destPhotoCard: {
    width: 136,
    borderRadius: radius.lg,
    overflow: 'hidden',
    shadowColor: '#0F243D',
    shadowOpacity: 0.06,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 2,
  },
  destThumbWrap: {
    height: 82,
    width: '100%',
    position: 'relative',
    overflow: 'hidden',
  },
  destThumbFallback: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  destActiveBadge: {
    position: 'absolute',
    top: 6,
    right: 6,
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: '#FFFFFF',
  },
  destCardBody: {
    padding: 9,
    gap: 2,
  },
  destChipName: {
    fontSize: 13.5,
    fontFamily: fonts.sansBold,
  },
  destChipRegion: {
    fontSize: 11,
    fontFamily: fonts.sans,
  },
  tripCard: {
    borderRadius: radius.xl,
    borderWidth: 1,
    padding: 16,
    gap: 10,
    shadowColor: '#006EC7',
    shadowOpacity: 0.07,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 2,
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
    borderRadius: radius.pill,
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
    fontFamily: fonts.sansExtraBold,
    letterSpacing: -0.3,
  },
  tripMeta: {
    fontSize: 12.5,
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
    borderRadius: radius.md,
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
    gap: 10,
    marginTop: 2,
  },
  plannerBanner: {
    borderRadius: radius.xl,
    padding: 18,
    gap: 12,
  },
  plannerTitle: {
    fontSize: 19,
    fontFamily: fonts.sansExtraBold,
    letterSpacing: -0.3,
  },
  plannerSub: {
    fontSize: 13,
    fontFamily: fonts.sans,
    lineHeight: 19,
  },
  sectionBlock: {
    gap: 10,
  },
  sectionHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  sectionTitle: {
    fontSize: 17,
    fontFamily: fonts.sansBold,
    letterSpacing: -0.2,
  },
  sectionSub: {
    fontSize: 12,
    fontFamily: fonts.sans,
    marginTop: 1,
  },
  seeAll: {
    fontSize: 13,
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
    borderRadius: radius.lg,
    borderWidth: 1,
  },
  socialIcon: {
    width: 44,
    height: 44,
    borderRadius: radius.md,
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
