import { router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AddToTripSheet } from '@/components/travel/AddToTripSheet';
import { DestinationPickerModal } from '@/components/travel/DestinationPickerModal';
import { PlaceCardV3 } from '@/components/travel/PlaceCardV3';
import { TripWizardModal } from '@/components/travel/TripWizardModal';
import { AppIcon } from '@/components/ui/AppIcon';
import {
  ActionButton,
  ThemeToggleButton,
  WeatherConditionIcon,
} from '@/components/ui/travel-primitives';
import { SocialImportModal } from '@/components/v2/SocialImportModal';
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

const QUICK_CATEGORIES: { id: string; label: string; icon: AppIconName }[] = [
  { id: 'STAY', label: 'Lưu trú', icon: 'home' },
  { id: 'FOOD', label: 'Ẩm thực', icon: 'food' },
  { id: 'CAFE', label: 'Cà phê', icon: 'coffee' },
  { id: 'SIGHTSEEING', label: 'Tham quan', icon: 'camera' },
  { id: 'UTILITY', label: 'Tiện ích', icon: 'shield' },
];

export default function HomeDiscoveryScreen() {
  const { theme } = useAppTheme();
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
  const [toast, setToast] = useState('');

  const [weather, setWeather] = useState<DestinationWeather | null>(null);
  const [stays, setStays] = useState<PlaceV3[]>([]);
  const [foods, setFoods] = useState<PlaceV3[]>([]);
  const [cafes, setCafes] = useState<PlaceV3[]>([]);
  const [sights, setSights] = useState<PlaceV3[]>([]);
  const [loadedDestId, setLoadedDestId] = useState<string>('');
  const [refreshing, setRefreshing] = useState(false);

  const loadingFeed = loadedDestId !== activeDestination.destination_id;

  const loadDestinationFeed = useCallback(async (destId: string, lat: number, lng: number, name: string) => {
    try {
      const [wRes, stayRes, foodRes, cafeRes, sightRes] = await Promise.all([
        fetchWeatherV3({ destination_id: destId, lat, lng, city_name: name, days: 4 }).catch(() => null),
        explorePlacesV3({ destination_id: destId, category: 'STAY', sort: 'rating', limit: 8 }).catch(() => ({ places: [] })),
        explorePlacesV3({ destination_id: destId, category: 'FOOD', sort: 'rating', limit: 8 }).catch(() => ({ places: [] })),
        explorePlacesV3({ destination_id: destId, category: 'CAFE', sort: 'rating', limit: 8 }).catch(() => ({ places: [] })),
        explorePlacesV3({ destination_id: destId, category: 'SIGHTSEEING', sort: 'rating', limit: 8 }).catch(() => ({ places: [] })),
      ]);
      setWeather(wRes);
      setStays(stayRes.places);
      setFoods(foodRes.places);
      setCafes(cafeRes.places);
      setSights(sightRes.places);
    } finally {
      setLoadedDestId(destId);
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

  return (
    <SafeAreaView edges={['top']} style={[styles.screen, { backgroundColor: theme.bg }]}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void onRefresh()} tintColor={theme.primary} />}
        contentContainerStyle={styles.scrollContent}
      >
        {/* Commercial Header Bar */}
        <View style={styles.headerBar}>
          <Pressable
            onPress={() => setDestModalOpen(true)}
            accessibilityRole="button"
            accessibilityLabel="Đổi điểm đến"
            style={[styles.destPill, { backgroundColor: theme.surface, borderColor: theme.border }]}
          >
            <AppIcon name="pin" size={16} color={theme.primary} weight="fill" />
            <View>
              <Text style={[styles.destLabel, { color: theme.muted }]}>Điểm đến</Text>
              <View style={styles.destValueRow}>
                <Text style={[styles.destValue, { color: theme.ink }]}>{activeDestination.name}</Text>
                <AppIcon name="caretDown" size={14} color={theme.ink} weight="bold" />
              </View>
            </View>
          </Pressable>

          <View style={styles.headerRight}>
            <Pressable
              onPress={() => setWizardOpen(true)}
              accessibilityRole="button"
              style={[styles.newTripBtn, { backgroundColor: theme.primary }]}
            >
              <AppIcon name="plus" size={15} color="#FFFFFF" weight="bold" />
              <Text style={styles.newTripBtnText}>Tạo chuyến</Text>
            </Pressable>
            <ThemeToggleButton compact />
          </View>
        </View>

        {/* Search Trigger Bar */}
        <Pressable
          onPress={() => router.push({ pathname: '/(tabs)/explore', params: { focusSearch: '1' } })}
          accessibilityRole="search"
          style={[styles.searchBar, { backgroundColor: theme.surface, borderColor: theme.border }]}
        >
          <AppIcon name="search" size={18} color={theme.primary} weight="bold" />
          <Text numberOfLines={1} style={[styles.searchPlaceholder, { color: theme.muted }]}>
            Tìm khách sạn, quán ăn, điểm tham quan tại {activeDestination.name}...
          </Text>
          <View style={[styles.mapShortcut, { backgroundColor: theme.primarySoft }]}>
            <AppIcon name="map" size={15} color={theme.primary} weight="duotone" />
          </View>
        </Pressable>

        {/* Quick Category Row */}
        <View style={styles.catGrid}>
          {QUICK_CATEGORIES.map(c => (
            <Pressable
              key={c.id}
              onPress={() => router.push({ pathname: '/(tabs)/explore', params: { category: c.id } })}
              style={({ pressed }) => [styles.catTile, pressed && { opacity: 0.78 }]}
            >
              <View style={[styles.catCircle, { backgroundColor: theme.surface, borderColor: theme.border }]}>
                <AppIcon name={c.icon} size={21} color={theme.primary} weight="duotone" />
              </View>
              <Text style={[styles.catLabel, { color: theme.ink }]} numberOfLines={1}>
                {c.label}
              </Text>
            </Pressable>
          ))}
        </View>

        {!!toast && (
          <View style={[styles.toastBar, { backgroundColor: theme.successSoft, borderColor: theme.successBorder }]}>
            <AppIcon name="checkCircle" size={16} color={theme.success} weight="fill" />
            <Text style={[styles.toastText, { color: theme.success }]}>{toast}</Text>
          </View>
        )}

        {/* Active Trip Spotlight OR Trip Planner CTA */}
        {activeTrip ? (
          <View style={[styles.tripCard, { backgroundColor: theme.heroBg }]}>
            <View style={styles.tripCardTop}>
              <View style={[styles.tripBadge, { backgroundColor: theme.heroBadgeBg }]}>
                <AppIcon name="suitcase" size={13} color={theme.heroBadgeText} weight="fill" />
                <Text style={[styles.tripBadgeText, { color: theme.heroBadgeText }]}>
                  CHUYẾN ĐI ĐANG MỞ
                </Text>
              </View>
              <Text style={[styles.tripDates, { color: theme.heroSub }]}>
                {activeTrip.start_date} → {activeTrip.end_date}
              </Text>
            </View>

            <Text style={[styles.tripTitle, { color: theme.heroInk }]} numberOfLines={1}>
              {activeTrip.title}
            </Text>
            <Text style={[styles.tripMeta, { color: theme.heroSub }]}>
              {activeTrip.destination_name} · {TRANSPORT_LABELS[activeTrip.transport_mode]} ·{' '}
              {GROUP_LABELS[activeTrip.travel_group]}
            </Text>

            <View style={styles.tripStatsRow}>
              <View style={[styles.tripStatPill, { backgroundColor: theme.heroSurface }]}>
                <Text style={[styles.tripStatLabel, { color: theme.heroSub }]}>Điểm dừng</Text>
                <Text style={[styles.tripStatVal, { color: theme.heroInk }]}>
                  {visitedStops}/{totalStops}
                </Text>
              </View>
              <View style={[styles.tripStatPill, { backgroundColor: theme.heroSurface }]}>
                <Text style={[styles.tripStatLabel, { color: theme.heroSub }]}>Dự kiến</Text>
                <Text style={[styles.tripStatVal, { color: theme.heroInk }]}>
                  {formatCompactVnd(activeTrip.budget_summary.total_estimated_vnd)}
                </Text>
              </View>
              <View style={[styles.tripStatPill, { backgroundColor: theme.heroSurface }]}>
                <Text style={[styles.tripStatLabel, { color: theme.heroSub }]}>Đã chi</Text>
                <Text style={[styles.tripStatVal, { color: theme.heroInk }]}>
                  {formatCompactVnd(activeTrip.budget_summary.actual_spent_vnd)}
                </Text>
              </View>
            </View>

            <View style={styles.tripActions}>
              <ActionButton
                label="Mở lịch trình"
                icon="calendar"
                variant="heroPrimary"
                style={{ flex: 1 }}
                onPress={() => router.push('/(tabs)/trip')}
              />
              <ActionButton
                label="Chuyến mới"
                icon="plus"
                variant="heroSecondary"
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
                Tự động gom cụm theo khu vực, kiểm tra giờ mở cửa và cân đối ngân sách thực tế —
                hoặc tự xếp theo ý muốn.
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

        {/* Live Weather Strip */}
        {weather && (
          <View style={[styles.weatherCard, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            <View style={styles.weatherLeft}>
              <WeatherConditionIcon
                rawIcon={weather.icon_code}
                rainProbPct={weather.rain_prob_pct}
                size={30}
              />
              <View style={{ flex: 1 }}>
                <View style={styles.weatherTopLine}>
                  <Text style={[styles.weatherTemp, { color: theme.ink }]}>
                    {Math.round(weather.current_temp_c)}°C
                  </Text>
                  <Text style={[styles.weatherCity, { color: theme.inkSecondary }]}>
                    {weather.city_name} · {weather.condition}
                  </Text>
                </View>
                <Text style={[styles.weatherAdv, { color: theme.muted }]} numberOfLines={2}>
                  {weather.advisory}
                </Text>
              </View>
            </View>

            {weather.daily?.length > 0 && (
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
            )}
          </View>
        )}

        {/* Popular Destinations Strip */}
        <View style={styles.sectionBlock}>
          <View style={styles.sectionHead}>
            <View>
              <Text style={[styles.sectionTitle, { color: theme.ink }]}>Điểm đến phổ biến</Text>
              <Text style={[styles.sectionSub, { color: theme.muted }]}>
                Chạm để đổi thành phố khám phá & lập lịch
              </Text>
            </View>
            <Pressable onPress={() => setDestModalOpen(true)}>
              <Text style={[styles.seeAll, { color: theme.primary }]}>Tìm thêm</Text>
            </Pressable>
          </View>

          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.hScroll}>
            {destinations.map(dest => {
              const active = dest.destination_id === activeDestination.destination_id;
              return (
                <Pressable
                  key={dest.destination_id}
                  onPress={() => setActiveDestination(dest)}
                  style={[
                    styles.destChipCard,
                    {
                      backgroundColor: active ? theme.primarySoft : theme.surface,
                      borderColor: active ? theme.primary : theme.border,
                    },
                  ]}
                >
                  <View style={styles.destChipTop}>
                    <Text style={[styles.destChipName, { color: active ? theme.primary : theme.ink }]}>
                      {dest.name}
                    </Text>
                    {dest.catalog_status === 'CURATED' && (
                      <View style={[styles.curatedDot, { backgroundColor: theme.primary }]} />
                    )}
                  </View>
                  <Text numberOfLines={1} style={[styles.destChipRegion, { color: theme.muted }]}>
                    {dest.region}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        </View>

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
          <View style={[styles.socialIcon, { backgroundColor: theme.accentSoft }]}>
            <AppIcon name="article" size={22} color={theme.accent} weight="duotone" />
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
    </SafeAreaView>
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
  scrollContent: {
    padding: spacing.md,
    paddingBottom: 32,
    gap: 18,
    width: '100%',
    maxWidth: 760,
    alignSelf: 'center',
  },
  headerBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  destPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: radius.lg,
    borderWidth: 1,
  },
  destLabel: {
    fontSize: 10.5,
    fontFamily: fonts.sansMedium,
  },
  destValueRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  destValue: {
    fontSize: 15,
    fontFamily: fonts.sansBold,
  },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  newTripBtn: {
    minHeight: 42,
    paddingHorizontal: 13,
    borderRadius: radius.pill,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  newTripBtnText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontFamily: fonts.sansBold,
  },
  searchBar: {
    minHeight: 50,
    borderRadius: radius.lg,
    borderWidth: 1,
    paddingLeft: 14,
    paddingRight: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  searchPlaceholder: {
    flex: 1,
    fontSize: 13.5,
    fontFamily: fonts.sans,
  },
  mapShortcut: {
    width: 34,
    height: 34,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  catGrid: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 6,
  },
  catTile: {
    flex: 1,
    alignItems: 'center',
    gap: 6,
  },
  catCircle: {
    width: 52,
    height: 52,
    borderRadius: radius.lg,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  catLabel: {
    fontSize: 11.5,
    fontFamily: fonts.sansSemiBold,
    textAlign: 'center',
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
  tripCard: {
    borderRadius: radius.xl,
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
  weatherCard: {
    borderRadius: radius.lg,
    borderWidth: 1,
    padding: 14,
    gap: 12,
  },
  weatherLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  weatherTopLine: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 8,
    flexWrap: 'wrap',
  },
  weatherTemp: {
    fontSize: 22,
    fontFamily: fonts.monoBold,
  },
  weatherCity: {
    fontSize: 13.5,
    fontFamily: fonts.sansBold,
  },
  weatherAdv: {
    fontSize: 12,
    fontFamily: fonts.sans,
    lineHeight: 17,
    marginTop: 2,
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
  destChipCard: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: radius.md,
    borderWidth: 1,
    minWidth: 124,
    gap: 2,
  },
  destChipTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  destChipName: {
    fontSize: 14,
    fontFamily: fonts.sansBold,
  },
  curatedDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  destChipRegion: {
    fontSize: 11.5,
    fontFamily: fonts.sans,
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
