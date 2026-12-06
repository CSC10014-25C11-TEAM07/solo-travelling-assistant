import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Animated, {
  useAnimatedScrollHandler,
  useSharedValue,
} from 'react-native-reanimated';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  LiquidGlassCard,
  LiquidGlassPressable,
  StaggerView,
  SylvanScene,
} from '@/components/glass/LiquidGlass';
import { AppIcon } from '@/components/ui/AppIcon';
import {
  ActionButton,
  BadgePill,
  IconBadge,
  SectionHeader,
  ThemeToggleButton,
  WeatherConditionIcon,
} from '@/components/ui/travel-primitives';
import { PlanBuilderModal } from '@/components/v2/PlanBuilderModal';
import { QuickAdaptSheet } from '@/components/v2/QuickAdaptSheet';
import { SocialImportModal } from '@/components/v2/SocialImportModal';
import { useAssistant } from '@/features/v2/context';
import { toggleChecklistItem, type ChecklistItem } from '@/services/v2-api';
import { useAppTheme } from '@/theme/ThemeProvider';
import {
  fonts,
  formatVnd,
  getPhaseMeta,
  radius,
  spacing,
  type AppIconName,
} from '@/theme/highland';

const CHECKLIST_CAT_META: Record<string, { label: string; icon: AppIconName }> = {
  VEHICLE: { label: 'Xe máy đi đèo', icon: 'gauge' },
  GEAR: { label: 'Trang bị & Thời tiết', icon: 'umbrella' },
  STAY_DOCS: { label: 'Lưu trú & Giấy tờ', icon: 'home' },
  SAFETY: { label: 'An toàn đi một mình', icon: 'shield' },
};

export default function HomeHubScreen() {
  const { profile, enriched, selectedStayName, setEnriched, refreshAll, loading } = useAssistant();
  const { theme } = useAppTheme();
  const insets = useSafeAreaInsets();
  const [planOpen, setPlanOpen] = useState(false);
  const [adaptOpen, setAdaptOpen] = useState(false);
  const [socialOpen, setSocialOpen] = useState(false);
  const [showAllChecklist, setShowAllChecklist] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  const scrollY = useSharedValue(0);
  const onScroll = useAnimatedScrollHandler({
    onScroll: event => {
      scrollY.value = event.contentOffset.y;
    },
  });

  useFocusEffect(
    useCallback(() => {
      void refreshAll();
    }, [refreshAll])
  );

  const itinerary = enriched?.itinerary ?? null;
  const meta = enriched?.metadata;
  const tracking = enriched?.tracking;
  const weather = enriched?.weather;
  const checklist = enriched?.checklist ?? [];
  const phaseMap = getPhaseMeta(theme);
  const phase = phaseMap[tracking?.current_phase || 'PREP'] ?? phaseMap.PREP;

  const allActivities = itinerary
    ? itinerary.days.flatMap(d =>
        d.activities.filter(a => a.status === 'PENDING' || a.status === 'DONE')
      )
    : [];
  const doneCount = allActivities.filter(a => a.status === 'DONE').length;
  const progressPct = allActivities.length
    ? Math.round((doneCount / allActivities.length) * 100)
    : 0;
  const checklistDone = checklist.filter(i => i.is_checked).length;
  const dalatTemp = weather?.dalat_temp_min_c ?? 15;

  async function onToggleChecklist(item: ChecklistItem) {
    if (!itinerary || togglingId) return;
    setTogglingId(item.item_id);
    try {
      const updatedItem = await toggleChecklistItem(
        itinerary.itinerary_id,
        item.item_id,
        !item.is_checked
      );
      setEnriched(
        enriched
          ? {
              ...enriched,
              checklist: (enriched.checklist ?? []).map(c =>
                c.item_id === updatedItem.item_id ? updatedItem : c
              ),
            }
          : null
      );
    } finally {
      setTogglingId(null);
    }
  }

  return (
    <SylvanScene scrollY={scrollY}>
      <SafeAreaView style={styles.screen} edges={['top']}>
        <Animated.ScrollView
          onScroll={onScroll}
          scrollEventThrottle={16}
          contentContainerStyle={[
            styles.content,
            { paddingBottom: Math.max(insets.bottom, 16) + 102 },
          ]}
          showsVerticalScrollIndicator={false}
        >
          {/* Floating Atmospheric Editorial Header */}
          <StaggerView index={0}>
            <View style={styles.topRow}>
              <View style={{ flex: 1, gap: 3 }}>
                <View style={styles.telemetryEyebrowRow}>
                  <AppIcon name="pine" size={13} color={theme.pine} weight="duotone" />
                  <Text style={[styles.eyebrow, { color: theme.pine }]}>
                    ĐÀ LẠT · {dalatTemp}°C · 1,500M
                  </Text>
                </View>
                <Text accessibilityRole="header" style={[styles.greeting, { color: theme.ink }]}>
                  {profile?.display_name ? `Chào ${profile.display_name}` : 'Chào tay lái Đà Lạt'}
                </Text>
              </View>
              <View style={styles.topActions}>
                <ThemeToggleButton />
                <LiquidGlassPressable
                  onPress={() => router.push('/(tabs)/assistant')}
                  accessibilityRole="button"
                  accessibilityLabel="Mở Trợ lý AI"
                >
                  <LiquidGlassCard
                    variant="clear"
                    borderRadius={radius.pill}
                    tintBorder={theme.accentBorder}
                    contentStyle={styles.aiMiniBtn}
                  >
                    <AppIcon name="sparkle" size={15} color={theme.accentDark} weight="duotone" />
                    <Text style={[styles.aiMiniText, { color: theme.accentDark }]}>Hỏi AI</Text>
                  </LiquidGlassCard>
                </LiquidGlassPressable>
              </View>
            </View>
          </StaggerView>

          {/* Compact Liquid Glass Rider Memory Pill */}
          <StaggerView index={1}>
            <LiquidGlassPressable
              onPress={() => router.push('/(tabs)/profile')}
              accessibilityRole="button"
              accessibilityLabel="Mở và chỉnh sửa Hồ sơ tay lái AI"
            >
              <LiquidGlassCard
                variant="surface"
                borderRadius={radius.lg}
                contentStyle={styles.memoryPill}
              >
                <IconBadge name="cpu" color={theme.pine} bg={theme.pineSoft} size="sm" />
                <View style={{ flex: 1, gap: 1 }}>
                  <Text style={[styles.memoryLabel, { color: theme.muted }]}>HỒ SƠ TAY LÁI AI</Text>
                  <Text style={[styles.memoryText, { color: theme.ink }]} numberOfLines={1}>
                    {profile?.ai_memory_summary || 'Chạm để AI ghi nhớ xe máy & gu đổ đèo của bạn'}
                  </Text>
                </View>
                <AppIcon name="caretRight" size={16} color={theme.pine} weight="bold" />
              </LiquidGlassCard>
            </LiquidGlassPressable>
          </StaggerView>

          {/* Canopy Liquid Glass Mission Hero */}
          <StaggerView index={2}>
            {loading && !enriched ? (
              <LiquidGlassCard variant="surface" contentStyle={styles.loadingCard}>
                <ActivityIndicator color={theme.pine} />
                <Text style={[styles.muted, { color: theme.muted }]}>
                  Đang đồng bộ hành trình & thời tiết sương mù…
                </Text>
              </LiquidGlassCard>
            ) : !itinerary ? (
              <LiquidGlassCard variant="canopy" contentStyle={styles.heroCard}>
                <View style={[styles.heroBadge, { backgroundColor: theme.heroBadgeBg }]}>
                  <AppIcon name="sparkle" size={13} color={theme.heroBadgeText} weight="fill" />
                  <Text style={[styles.heroBadgeText, { color: theme.heroBadgeText }]}>
                    AI CO-PILOT · SƯƠNG SỚM ĐÀ LẠT
                  </Text>
                </View>

                <Text style={[styles.heroTitle, { color: theme.heroInk }]}>
                  Lên lịch TP.HCM ⇄ Đà Lạt chuẩn gu & an toàn đổ đèo
                </Text>
                <Text style={[styles.heroSub, { color: theme.heroSub }]}>
                  87 địa điểm thật xác minh (homestay view thông, cafe săn mây, ẩm thực nóng & trạm
                  cứu hộ QL20) kết hợp bản đồ OSRM và 1-Tap ADAPT.
                </Text>

                {selectedStayName ? (
                  <View style={[styles.heroStayHint, { backgroundColor: theme.heroSurface }]}>
                    <AppIcon name="home" size={14} color={theme.heroInk} weight="duotone" />
                    <Text style={[styles.heroStayHintText, { color: theme.heroInk }]} numberOfLines={1}>
                      Đã chọn sẵn lưu trú: {selectedStayName}
                    </Text>
                  </View>
                ) : null}

                <View style={styles.heroActions}>
                  <ActionButton
                    label="Tạo lịch trình AI (2–5 ngày)"
                    icon="sparkle"
                    variant="heroPrimary"
                    onPress={() => setPlanOpen(true)}
                  />
                  <ActionButton
                    label="Chat để AI tư vấn trước"
                    icon="chat"
                    variant="heroSecondary"
                    onPress={() => router.push('/(tabs)/assistant')}
                  />
                </View>
              </LiquidGlassCard>
            ) : (
              <LiquidGlassCard variant="canopy" contentStyle={styles.heroCard}>
                <View style={styles.phaseRow}>
                  <BadgePill
                    icon={phase.icon}
                    label={phase.label}
                    color={phase.color}
                    bg={phase.bg}
                  />
                  <View style={[styles.versionChip, { backgroundColor: theme.heroSurface }]}>
                    <Text style={[styles.versionTag, { color: theme.heroSub }]}>
                      v{itinerary.version}
                    </Text>
                  </View>
                </View>

                <Text style={[styles.heroTitle, { color: theme.heroInk }]}>
                  {meta?.title || 'Hành trình TP.HCM ⇄ Đà Lạt'}
                </Text>

                {/* Flighty Mono Telemetry Strip */}
                <View style={styles.heroMetaRow}>
                  <View style={[styles.monoChip, { backgroundColor: theme.heroSurface }]}>
                    <AppIcon name="calendar" size={13} color={theme.heroSub} weight="duotone" />
                    <Text style={[styles.monoChipText, { color: theme.heroInk }]}>
                      {itinerary.departure_date.slice(5)} → {itinerary.return_date.slice(5)} ({itinerary.days.length}N)
                    </Text>
                  </View>
                  {meta?.estimated_budget?.total_distance_km ? (
                    <View style={[styles.monoChip, { backgroundColor: theme.heroSurface }]}>
                      <AppIcon name="gauge" size={13} color={theme.heroSub} weight="duotone" />
                      <Text style={[styles.monoChipText, { color: theme.heroInk }]}>
                        {meta.estimated_budget.total_distance_km} KM
                      </Text>
                    </View>
                  ) : null}
                  {meta?.stay_place_name ? (
                    <View style={[styles.monoChip, { backgroundColor: theme.heroSurface }]}>
                      <AppIcon name="home" size={13} color={theme.heroSub} weight="duotone" />
                      <Text
                        style={[styles.monoChipText, { color: theme.heroInk }]}
                        numberOfLines={1}
                      >
                        {meta.stay_place_name}
                      </Text>
                    </View>
                  ) : null}
                </View>

                {/* Luminous Progress Bar */}
                <View style={styles.progressWrap}>
                  <View style={styles.progressMeta}>
                    <Text style={[styles.progressLabel, { color: theme.heroSub }]}>
                      Tiến độ hành trình · {doneCount}/{allActivities.length} chặng
                    </Text>
                    <Text style={[styles.progressPct, { color: theme.heroInk }]}>
                      {progressPct}%
                    </Text>
                  </View>
                  <View style={[styles.progressTrack, { backgroundColor: theme.heroSurface }]}>
                    <View
                      style={[
                        styles.progressFill,
                        { width: `${Math.max(progressPct, 3)}%`, backgroundColor: theme.accent },
                      ]}
                    />
                  </View>
                </View>

                {/* Flighty 2-Column Telemetry Tiles */}
                {!!meta?.estimated_budget?.total_vnd && (
                  <View style={styles.budgetGrid}>
                    <View style={[styles.budgetTile, { backgroundColor: theme.heroSurface }]}>
                      <Text style={[styles.budgetTileLabel, { color: theme.heroSub }]}>
                        DỰ KIẾN CHI PHÍ
                      </Text>
                      <Text style={[styles.budgetTileVal, { color: theme.heroInk }]}>
                        {formatVnd(meta.estimated_budget.total_vnd)}
                        {meta.budget_vnd ? ` / ${formatVnd(meta.budget_vnd)}` : ''}
                      </Text>
                    </View>
                    <View style={[styles.budgetTile, { backgroundColor: theme.heroSurface }]}>
                      <Text style={[styles.budgetTileLabel, { color: theme.heroSub }]}>
                        XĂNG · LƯU TRÚ
                      </Text>
                      <Text style={[styles.budgetTileVal, { color: theme.heroInk }]}>
                        {formatVnd(meta.estimated_budget.fuel_vnd)} ·{' '}
                        {formatVnd(meta.estimated_budget.stay_vnd)}
                      </Text>
                    </View>
                  </View>
                )}

                <View style={styles.heroActionsRow}>
                  <ActionButton
                    label="Bản đồ Live"
                    icon="map"
                    variant="heroPrimary"
                    onPress={() => router.push('/(tabs)/trip')}
                    style={{ flex: 1 }}
                  />
                  <ActionButton
                    label="1-Tap ADAPT"
                    icon="bolt"
                    variant="accent"
                    onPress={() => setAdaptOpen(true)}
                    style={{ flex: 1 }}
                  />
                </View>

                <Pressable
                  onPress={() => setPlanOpen(true)}
                  accessibilityRole="button"
                  style={({ pressed }) => [styles.newPlanLink, pressed && { opacity: 0.72 }]}
                >
                  <AppIcon name="plusCircle" size={15} color={theme.heroSub} weight="duotone" />
                  <Text style={[styles.newPlanLinkText, { color: theme.heroSub }]}>
                    Tạo chuyến đi mới khác
                  </Text>
                </Pressable>
              </LiquidGlassCard>
            )}
          </StaggerView>

          {/* Asymmetric Bento Discovery Grid (Variance 8/10: ~1.38:1 + 1:1.38, zero horizontal overflow) */}
          <StaggerView index={3}>
            <View style={styles.bentoStack}>
              {/* Row 1: Wide Homestay + Compact Cafe */}
              <View style={styles.bentoRow}>
                <LiquidGlassPressable
                  onPress={() => router.push('/(tabs)/explore?cat=STAY')}
                  accessibilityRole="button"
                  accessibilityLabel="Khám phá Homestay view rừng thông"
                  style={{ flex: 1.38, minWidth: 0 }}
                >
                  <LiquidGlassCard
                    variant="surface"
                    borderRadius={radius.xl}
                    style={{ flex: 1 }}
                    contentStyle={styles.bentoWide}
                  >
                    <View style={styles.bentoHeader}>
                      <IconBadge name="home" color={theme.catStay} bg={theme.catStaySoft} size="md" />
                      <AppIcon name="arrowRight" size={16} color={theme.muted} weight="bold" />
                    </View>
                    <View style={{ gap: 3 }}>
                      <Text style={[styles.bentoTitle, { color: theme.ink }]} numberOfLines={2}>
                        Homestay rừng thông
                      </Text>
                      <Text style={[styles.bentoSub, { color: theme.muted }]} numberOfLines={2}>
                        {selectedStayName
                          ? `Đang chọn: ${selectedStayName}`
                          : '16 chỗ ở thật có giá chuẩn'}
                      </Text>
                    </View>
                  </LiquidGlassCard>
                </LiquidGlassPressable>

                <LiquidGlassPressable
                  onPress={() => router.push('/(tabs)/explore?cat=COFFEE')}
                  accessibilityRole="button"
                  accessibilityLabel="Khám phá Cafe săn mây"
                  style={{ flex: 1, minWidth: 0 }}
                >
                  <LiquidGlassCard
                    variant="surface"
                    borderRadius={radius.xl}
                    style={{ flex: 1 }}
                    contentStyle={styles.bentoCompact}
                  >
                    <IconBadge name="coffee" color={theme.catCoffee} bg={theme.catCoffeeSoft} size="md" />
                    <View style={{ gap: 2 }}>
                      <Text style={[styles.bentoTitle, { color: theme.ink }]} numberOfLines={2}>
                        Cafe săn mây
                      </Text>
                      <Text style={[styles.bentoMono, { color: theme.pine }]}>20 QUÁN</Text>
                    </View>
                  </LiquidGlassCard>
                </LiquidGlassPressable>
              </View>

              {/* Row 2: Compact Food + Wide Social Review AI */}
              <View style={styles.bentoRow}>
                <LiquidGlassPressable
                  onPress={() => router.push('/(tabs)/explore?cat=FOOD')}
                  accessibilityRole="button"
                  accessibilityLabel="Khám phá Ẩm thực nóng Đà Lạt"
                  style={{ flex: 1, minWidth: 0 }}
                >
                  <LiquidGlassCard
                    variant="surface"
                    borderRadius={radius.xl}
                    style={{ flex: 1 }}
                    contentStyle={styles.bentoCompact}
                  >
                    <IconBadge name="food" color={theme.catFood} bg={theme.catFoodSoft} size="md" />
                    <View style={{ gap: 2 }}>
                      <Text style={[styles.bentoTitle, { color: theme.ink }]} numberOfLines={2}>
                        Ẩm thực nóng
                      </Text>
                      <Text style={[styles.bentoMono, { color: theme.catFood }]}>18 ĐẶC SẢN</Text>
                    </View>
                  </LiquidGlassCard>
                </LiquidGlassPressable>

                <LiquidGlassPressable
                  onPress={() => setSocialOpen(true)}
                  accessibilityRole="button"
                  accessibilityLabel="Dán bài review mạng xã hội để AI trích xuất"
                  style={{ flex: 1.38, minWidth: 0 }}
                >
                  <LiquidGlassCard
                    variant="tinted"
                    tintBg={theme.isDark ? 'rgba(53, 31, 20, 0.72)' : 'rgba(253, 236, 227, 0.80)'}
                    tintBorder={theme.accentBorder}
                    borderRadius={radius.xl}
                    style={{ flex: 1 }}
                    contentStyle={styles.bentoWide}
                  >
                    <View style={styles.bentoHeader}>
                      <IconBadge
                        name="article"
                        color={theme.accentDark}
                        bg={theme.isDark ? 'rgba(242,140,82,0.18)' : '#FFFFFF'}
                        size="md"
                      />
                      <BadgePill
                        icon="sparkle"
                        label="AI TÁCH"
                        color={theme.accentDark}
                        bg={theme.isDark ? 'rgba(242,140,82,0.18)' : 'rgba(255,255,255,0.78)'}
                      />
                    </View>
                    <View style={{ gap: 3 }}>
                      <Text style={[styles.bentoTitle, { color: theme.ink }]} numberOfLines={2}>
                        Dán Review Threads / TikTok
                      </Text>
                      <Text style={[styles.bentoSub, { color: theme.inkSecondary }]} numberOfLines={2}>
                        Tự tách giá, độ dốc & thêm vào lịch
                      </Text>
                    </View>
                  </LiquidGlassCard>
                </LiquidGlassPressable>
              </View>
            </View>
          </StaggerView>

          {/* Apple Weather Frost Strip (Non-truncated station names!) */}
          {weather && (
            <StaggerView index={4}>
              <LiquidGlassCard variant="surface" contentStyle={styles.sectionCard}>
                <SectionHeader
                  icon="cloudSun"
                  iconColor={theme.coolAccent}
                  iconBg={theme.coolAccentSoft}
                  title="Thời tiết dọc tuyến QL20"
                  serif
                  right={
                    <BadgePill
                      icon={weather.source === 'OPEN_METEO_LIVE' ? 'broadcast' : 'cloud'}
                      label={weather.source === 'OPEN_METEO_LIVE' ? 'LIVE' : 'DỰ BÁO'}
                      mono
                      color={theme.success}
                      bg={theme.successSoft}
                    />
                  }
                />
                <Text style={[styles.muted, { color: theme.inkSecondary }]}>{weather.summary}</Text>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.weatherRow}
                >
                  {weather.checkpoints.map(cp => {
                    const highRain = cp.rain_prob_pct >= 50;
                    return (
                      <View
                        key={cp.id}
                        style={[
                          styles.weatherChip,
                          {
                            backgroundColor: theme.glassInset,
                            borderColor: highRain ? theme.dangerBorder : theme.border,
                          },
                        ]}
                      >
                        <View style={styles.weatherChipTop}>
                          <WeatherConditionIcon
                            rawIcon={cp.icon}
                            rainProbPct={cp.rain_prob_pct}
                            size={24}
                          />
                          <View
                            style={[
                              styles.rainBadge,
                              {
                                backgroundColor: highRain ? theme.dangerSoft : theme.coolAccentSoft,
                              },
                            ]}
                          >
                            <AppIcon
                              name="drop"
                              size={11}
                              color={highRain ? theme.danger : theme.coolAccent}
                              weight="fill"
                            />
                            <Text
                              style={[
                                styles.weatherRain,
                                { color: highRain ? theme.danger : theme.coolAccent },
                              ]}
                            >
                              {cp.rain_prob_pct}%
                            </Text>
                          </View>
                        </View>
                        <Text
                          style={[styles.weatherName, { color: theme.ink }]}
                          numberOfLines={2}
                        >
                          {cp.name}
                        </Text>
                        <Text style={[styles.weatherTemp, { color: theme.pine }]}>
                          {cp.temp_min_c}° – {cp.temp_max_c}°C
                        </Text>
                      </View>
                    );
                  })}
                </ScrollView>
              </LiquidGlassCard>
            </StaggerView>
          )}

          {/* Collapsible Pre-Trip Preparation Deck (Default top 3 for Density 5/10) */}
          {checklist.length > 0 && (
            <StaggerView index={5}>
              <LiquidGlassCard variant="surface" contentStyle={styles.sectionCard}>
                <SectionHeader
                  icon="shield"
                  iconColor={theme.pine}
                  iconBg={theme.pineSoft}
                  title="Chuẩn bị trước chuyến đi"
                  subtitle={`Cá nhân hóa theo xe máy · ${checklistDone}/${checklist.length} hoàn tất`}
                  serif
                  right={
                    <Pressable
                      onPress={() => setShowAllChecklist(v => !v)}
                      accessibilityRole="button"
                      hitSlop={8}
                      style={[
                        styles.expandBtn,
                        { backgroundColor: theme.pineSoft, borderColor: theme.pineBorder },
                      ]}
                    >
                      <Text style={[styles.expandLink, { color: theme.pine }]}>
                        {showAllChecklist ? 'Thu gọn' : `Xem ${checklist.length}`}
                      </Text>
                    </Pressable>
                  }
                />

                {(showAllChecklist ? checklist : checklist.slice(0, 3)).map(item => {
                  const catInfo = CHECKLIST_CAT_META[item.category] ?? {
                    label: item.category,
                    icon: 'checkSquare' as AppIconName,
                  };
                  return (
                    <Pressable
                      key={item.item_id}
                      disabled={togglingId === item.item_id}
                      onPress={() => void onToggleChecklist(item)}
                      accessibilityRole="checkbox"
                      accessibilityState={{
                        checked: item.is_checked,
                        disabled: togglingId === item.item_id,
                      }}
                      accessibilityLabel={item.title}
                      style={({ pressed }) => [
                        styles.checkRow,
                        { borderColor: theme.border, opacity: pressed ? 0.78 : 1 },
                      ]}
                    >
                      <View
                        style={[
                          styles.checkbox,
                          {
                            borderColor: item.is_checked ? theme.pine : theme.borderStrong,
                            backgroundColor: item.is_checked ? theme.pine : 'transparent',
                          },
                        ]}
                      >
                        {item.is_checked ? (
                          <AppIcon name="check" size={14} color={theme.onPine} weight="bold" />
                        ) : null}
                      </View>
                      <View style={{ flex: 1, gap: 3 }}>
                        <View style={styles.checkCatRow}>
                          <AppIcon
                            name={catInfo.icon}
                            size={12}
                            color={theme.accentDark}
                            weight="duotone"
                          />
                          <Text style={[styles.checkCat, { color: theme.accentDark }]}>
                            {catInfo.label}
                          </Text>
                        </View>
                        <Text
                          style={[
                            styles.checkTitle,
                            { color: item.is_checked ? theme.muted : theme.ink },
                            item.is_checked && styles.checkTitleDone,
                          ]}
                        >
                          {item.title}
                        </Text>
                        {!!item.reason && (
                          <Text style={[styles.checkReason, { color: theme.muted }]}>
                            {item.reason}
                          </Text>
                        )}
                      </View>
                    </Pressable>
                  );
                })}
              </LiquidGlassCard>
            </StaggerView>
          )}
        </Animated.ScrollView>

        <PlanBuilderModal
          visible={planOpen}
          onClose={() => setPlanOpen(false)}
          onConfirmed={confirmed => {
            setEnriched(confirmed);
            router.push('/(tabs)/trip');
          }}
        />

        <SocialImportModal visible={socialOpen} onClose={() => setSocialOpen(false)} />

        {itinerary && (
          <QuickAdaptSheet
            visible={adaptOpen}
            onClose={() => setAdaptOpen(false)}
            itineraryId={itinerary.itinerary_id}
            dayNumber={tracking?.active_day_number || (itinerary.days.length >= 2 ? 2 : 1)}
            baseVersion={itinerary.version}
            currentLat={tracking?.current_lat}
            currentLng={tracking?.current_lng}
            onApplied={updated => setEnriched(updated)}
          />
        )}
      </SafeAreaView>
    </SylvanScene>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: {
    paddingHorizontal: spacing.md,
    paddingTop: spacing.sm,
    gap: 14,
    width: '100%',
    maxWidth: 740,
    alignSelf: 'center',
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  telemetryEyebrowRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  eyebrow: {
    fontSize: 11,
    fontFamily: fonts.monoBold,
    letterSpacing: 0.7,
    fontVariant: ['tabular-nums'],
  },
  greeting: {
    fontSize: 28,
    fontFamily: fonts.serifBold,
    lineHeight: 35,
    letterSpacing: -0.4,
  },
  topActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  aiMiniBtn: {
    minHeight: 44,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  aiMiniText: {
    fontFamily: fonts.sansBold,
    fontSize: 13,
  },
  memoryPill: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 13,
    paddingVertical: 11,
    gap: 10,
    minHeight: 54,
  },
  memoryLabel: {
    fontSize: 10,
    fontFamily: fonts.monoBold,
    letterSpacing: 0.6,
  },
  memoryText: {
    fontSize: 13,
    fontFamily: fonts.sansSemiBold,
  },
  loadingCard: {
    padding: spacing.xl,
    alignItems: 'center',
    gap: 10,
  },
  heroCard: {
    padding: spacing.lg,
    gap: spacing.sm,
  },
  heroBadge: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: radius.pill,
  },
  heroBadgeText: {
    fontSize: 10.5,
    fontFamily: fonts.monoBold,
    letterSpacing: 0.5,
  },
  phaseRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: spacing.xs,
  },
  versionChip: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radius.pill,
  },
  versionTag: {
    fontSize: 11,
    fontFamily: fonts.monoBold,
    fontVariant: ['tabular-nums'],
  },
  heroTitle: {
    fontSize: 25,
    fontFamily: fonts.serifBold,
    lineHeight: 32,
    letterSpacing: -0.3,
  },
  heroSub: {
    fontSize: 13,
    fontFamily: fonts.sans,
    lineHeight: 20,
  },
  heroStayHint: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 11,
    paddingVertical: 8,
    borderRadius: radius.md,
  },
  heroStayHintText: {
    flex: 1,
    fontSize: 12,
    fontFamily: fonts.sansSemiBold,
  },
  heroMetaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
  },
  monoChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: radius.sm,
  },
  monoChipText: {
    fontSize: 11.5,
    fontFamily: fonts.mono,
    fontVariant: ['tabular-nums'],
  },
  progressWrap: {
    gap: 6,
    marginTop: 2,
  },
  progressMeta: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  progressLabel: {
    fontSize: 12,
    fontFamily: fonts.sansSemiBold,
  },
  progressPct: {
    fontSize: 12,
    fontFamily: fonts.monoBold,
    fontVariant: ['tabular-nums'],
  },
  progressTrack: {
    height: 7,
    borderRadius: radius.pill,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: radius.pill,
  },
  budgetGrid: {
    flexDirection: 'row',
    gap: 10,
  },
  budgetTile: {
    flex: 1,
    borderRadius: radius.md,
    padding: 11,
    gap: 3,
  },
  budgetTileLabel: {
    fontSize: 10,
    fontFamily: fonts.mono,
    letterSpacing: 0.4,
  },
  budgetTileVal: {
    fontSize: 15,
    fontFamily: fonts.monoBold,
    fontVariant: ['tabular-nums'],
  },
  heroActions: {
    gap: 9,
    marginTop: 4,
  },
  heroActionsRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 4,
  },
  newPlanLink: {
    minHeight: 40,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  newPlanLinkText: {
    fontSize: 13,
    fontFamily: fonts.sansBold,
  },
  bentoStack: {
    gap: 10,
  },
  bentoRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: 10,
  },
  bentoWide: {
    flex: 1,
    padding: 14,
    minHeight: 124,
    justifyContent: 'space-between',
    gap: 8,
  },
  bentoCompact: {
    flex: 1,
    padding: 13,
    minHeight: 124,
    justifyContent: 'space-between',
    gap: 8,
  },
  bentoHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
  bentoTitle: {
    fontSize: 15,
    fontFamily: fonts.sansBold,
    letterSpacing: -0.2,
  },
  bentoSub: {
    fontSize: 12,
    fontFamily: fonts.sans,
    lineHeight: 17,
  },
  bentoMono: {
    fontSize: 11,
    fontFamily: fonts.monoBold,
    letterSpacing: 0.4,
  },
  sectionCard: {
    padding: spacing.md,
    gap: 12,
  },
  muted: {
    fontSize: 13,
    fontFamily: fonts.sans,
    lineHeight: 19,
  },
  weatherRow: {
    gap: 10,
    paddingRight: 8,
  },
  weatherChip: {
    width: 162,
    borderRadius: radius.lg,
    borderWidth: 1,
    padding: 12,
    gap: 6,
  },
  weatherChipTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  weatherName: {
    fontSize: 13,
    fontFamily: fonts.sansBold,
    lineHeight: 18,
  },
  weatherTemp: {
    fontSize: 15,
    fontFamily: fonts.monoBold,
    fontVariant: ['tabular-nums'],
  },
  rainBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: radius.pill,
  },
  weatherRain: {
    fontSize: 11,
    fontFamily: fonts.monoBold,
    fontVariant: ['tabular-nums'],
  },
  expandBtn: {
    minHeight: 34,
    paddingHorizontal: 11,
    borderRadius: radius.pill,
    borderWidth: 1,
    justifyContent: 'center',
  },
  expandLink: {
    fontSize: 12,
    fontFamily: fonts.sansBold,
  },
  checkRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 11,
    paddingTop: 11,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  checkbox: {
    width: 24,
    height: 24,
    borderRadius: 8,
    borderWidth: 1.8,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  checkCatRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  checkCat: {
    fontSize: 11,
    fontFamily: fonts.sansBold,
  },
  checkTitle: {
    fontSize: 14,
    fontFamily: fonts.sansBold,
    lineHeight: 20,
  },
  checkTitleDone: {
    textDecorationLine: 'line-through',
  },
  checkReason: {
    fontSize: 12,
    fontFamily: fonts.sans,
    lineHeight: 18,
  },
});
