import { Ionicons } from '@expo/vector-icons';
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
import { SafeAreaView } from 'react-native-safe-area-context';

import {
  ActionButton,
  BadgePill,
  IconBadge,
  SectionHeader,
  ThemeToggleButton,
  WeatherConditionIcon,
  cardShadow,
  type IoniconName,
} from '@/components/ui/travel-primitives';
import { PlanBuilderModal } from '@/components/v2/PlanBuilderModal';
import { QuickAdaptSheet } from '@/components/v2/QuickAdaptSheet';
import { SocialImportModal } from '@/components/v2/SocialImportModal';
import { useAssistant } from '@/features/v2/context';
import { toggleChecklistItem, type ChecklistItem } from '@/services/v2-api';
import { useAppTheme } from '@/theme/ThemeProvider';
import {
  formatVnd,
  getPhaseMeta,
  radius,
  spacing,
} from '@/theme/highland';

const CHECKLIST_CAT_META: Record<string, { label: string; icon: IoniconName }> = {
  VEHICLE: { label: 'Xe máy đi đèo', icon: 'speedometer-outline' },
  GEAR: { label: 'Trang bị & Thời tiết', icon: 'umbrella-outline' },
  STAY_DOCS: { label: 'Lưu trú & Giấy tờ', icon: 'bed-outline' },
  SAFETY: { label: 'An toàn đi một mình', icon: 'shield-checkmark-outline' },
};

export default function HomeHubScreen() {
  const { profile, enriched, setEnriched, refreshAll, loading } = useAssistant();
  const { theme } = useAppTheme();
  const [planOpen, setPlanOpen] = useState(false);
  const [adaptOpen, setAdaptOpen] = useState(false);
  const [socialOpen, setSocialOpen] = useState(false);
  const [showAllChecklist, setShowAllChecklist] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);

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

  const shortcuts: {
    label: string;
    icon: IoniconName;
    color: string;
    bg: string;
    onPress: () => void;
  }[] = [
    {
      label: 'Homestay',
      icon: 'home-outline',
      color: theme.catStay,
      bg: theme.catStaySoft,
      onPress: () => router.push('/(tabs)/explore?cat=STAY'),
    },
    {
      label: 'Cafe chill',
      icon: 'cafe-outline',
      color: theme.catCoffee,
      bg: theme.catCoffeeSoft,
      onPress: () => router.push('/(tabs)/explore?cat=COFFEE'),
    },
    {
      label: 'Ẩm thực',
      icon: 'restaurant-outline',
      color: theme.catFood,
      bg: theme.catFoodSoft,
      onPress: () => router.push('/(tabs)/explore?cat=FOOD'),
    },
    {
      label: 'Dán Review',
      icon: 'document-text-outline',
      color: theme.accentDark,
      bg: theme.accentSoft,
      onPress: () => setSocialOpen(true),
    },
  ];

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: theme.bg }]} edges={['top']}>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {/* Editorial Top Greeting Bar */}
        <View style={styles.topRow}>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={[styles.eyebrow, { color: theme.pine }]}>
              SOLO TRAVELLING · ĐÀ LẠT
            </Text>
            <Text accessibilityRole="header" style={[styles.greeting, { color: theme.ink }]}>
              {profile?.display_name ? `Chào ${profile.display_name}` : 'Trợ lý phượt Đà Lạt'}
            </Text>
          </View>
          <View style={styles.topActions}>
            <ThemeToggleButton />
            <Pressable
              onPress={() => router.push('/(tabs)/assistant')}
              accessibilityRole="button"
              accessibilityLabel="Mở Trợ lý AI"
              style={({ pressed }) => [
                styles.aiMiniBtn,
                {
                  backgroundColor: theme.accentSoft,
                  borderColor: theme.accentBorder,
                  opacity: pressed ? 0.8 : 1,
                },
              ]}
            >
              <Ionicons
                name="sparkles"
                size={15}
                color={theme.accentDark}
                accessibilityElementsHidden
                importantForAccessibility="no"
              />
              <Text style={[styles.aiMiniText, { color: theme.accentDark }]}>Hỏi AI</Text>
            </Pressable>
          </View>
        </View>

        {/* AI Rider Memory Pill */}
        <Pressable
          onPress={() => router.push('/(tabs)/profile')}
          accessibilityRole="button"
          accessibilityLabel="Mở và chỉnh sửa Hồ sơ tay lái AI"
          style={({ pressed }) => [
            styles.memoryPill,
            {
              backgroundColor: theme.surface,
              borderColor: theme.border,
              opacity: pressed ? 0.86 : 1,
            },
            cardShadow(theme),
          ]}
        >
          <IconBadge name="hardware-chip-outline" color={theme.pine} bg={theme.pineSoft} size="sm" />
          <View style={{ flex: 1, gap: 1 }}>
            <Text style={[styles.memoryLabel, { color: theme.muted }]}>Hồ sơ tay lái AI</Text>
            <Text style={[styles.memoryText, { color: theme.ink }]} numberOfLines={1}>
              {profile?.ai_memory_summary || 'Chưa thiết lập — chạm để AI hiểu xe & gu của bạn'}
            </Text>
          </View>
          <Ionicons
            name="chevron-forward"
            size={18}
            color={theme.pine}
            accessibilityElementsHidden
            importantForAccessibility="no"
          />
        </Pressable>

        {loading && !enriched ? (
          <View
            style={[
              styles.loadingCard,
              { backgroundColor: theme.surface, borderColor: theme.border },
            ]}
          >
            <ActivityIndicator color={theme.pine} />
            <Text style={[styles.muted, { color: theme.muted }]}>
              Đang đồng bộ hành trình & thời tiết thực tế…
            </Text>
          </View>
        ) : !itinerary ? (
          /* EMPTY STATE: Atmospheric Travel Hero Card */
          <View
            style={[
              styles.heroCard,
              { backgroundColor: theme.heroBg, borderColor: theme.heroBorder },
              cardShadow(theme),
            ]}
          >
            <View style={[styles.heroOrb, { borderColor: theme.heroBorder }]} pointerEvents="none" />
            <View style={[styles.heroBadge, { backgroundColor: theme.heroBadgeBg }]}>
              <Ionicons
                name="sparkles"
                size={13}
                color={theme.heroBadgeText}
                accessibilityElementsHidden
                importantForAccessibility="no"
              />
              <Text style={[styles.heroBadgeText, { color: theme.heroBadgeText }]}>
                AI CO-PILOT SẴN SÀNG
              </Text>
            </View>

            <Text style={[styles.heroTitle, { color: theme.heroInk }]}>
              Lên kế hoạch TP.HCM ⇄ Đà Lạt chuẩn gu & an toàn đổ đèo
            </Text>
            <Text style={[styles.heroSub, { color: theme.heroSub }]}>
              Kho 87+ địa điểm thật (16 homestay, 20 cafe săn mây, 18 quán ăn nóng, 8 trạm xăng &
              cứu hộ QL20) kết hợp dự báo thời tiết thực và 1-Tap ADAPT.
            </Text>

            <View style={styles.heroActions}>
              <ActionButton
                label="Tạo lịch trình AI (2–5 ngày)"
                icon="sparkles-outline"
                variant="heroPrimary"
                onPress={() => setPlanOpen(true)}
              />
              <ActionButton
                label="Chat để AI tư vấn trước"
                icon="chatbubble-ellipses-outline"
                variant="heroSecondary"
                onPress={() => router.push('/(tabs)/assistant')}
              />
            </View>
          </View>
        ) : (
          /* ACTIVE TRIP LIFECYCLE MISSION CARD */
          <View
            style={[
              styles.heroCard,
              { backgroundColor: theme.heroBg, borderColor: theme.heroBorder },
              cardShadow(theme),
            ]}
          >
            <View style={[styles.heroOrb, { borderColor: theme.heroBorder }]} pointerEvents="none" />

            <View style={styles.phaseRow}>
              <BadgePill
                icon={phase.icon as IoniconName}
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

            <View style={styles.heroMetaRow}>
              <View style={styles.heroMetaItem}>
                <Ionicons
                  name="calendar-outline"
                  size={14}
                  color={theme.heroSub}
                  accessibilityElementsHidden
                  importantForAccessibility="no"
                />
                <Text style={[styles.heroMetaText, { color: theme.heroSub }]}>
                  {itinerary.departure_date} → {itinerary.return_date} ({itinerary.days.length}N)
                </Text>
              </View>
              {meta?.origin?.name ? (
                <View style={styles.heroMetaItem}>
                  <Ionicons
                    name="location-outline"
                    size={14}
                    color={theme.heroSub}
                    accessibilityElementsHidden
                    importantForAccessibility="no"
                  />
                  <Text style={[styles.heroMetaText, { color: theme.heroSub }]}>
                    {meta.origin.name.split('·')[0].trim()}
                  </Text>
                </View>
              ) : null}
              {meta?.stay_place_name ? (
                <View style={styles.heroMetaItem}>
                  <Ionicons
                    name="home-outline"
                    size={14}
                    color={theme.heroSub}
                    accessibilityElementsHidden
                    importantForAccessibility="no"
                  />
                  <Text style={[styles.heroMetaText, { color: theme.heroSub }]}>
                    {meta.stay_place_name}
                  </Text>
                </View>
              ) : null}
            </View>

            {/* Progress bar */}
            <View style={styles.progressWrap}>
              <View style={styles.progressMeta}>
                <Text style={[styles.progressLabel, { color: theme.heroSub }]}>
                  Tiến độ: {doneCount}/{allActivities.length} chặng
                </Text>
                <Text style={[styles.progressPct, { color: theme.heroInk }]}>{progressPct}%</Text>
              </View>
              <View style={[styles.progressTrack, { backgroundColor: theme.heroSurface }]}>
                <View
                  style={[
                    styles.progressFill,
                    { width: `${progressPct}%`, backgroundColor: theme.accent },
                  ]}
                />
              </View>
            </View>

            {/* Bento 2-Tile Budget Summary */}
            {!!meta?.estimated_budget?.total_vnd && (
              <View style={styles.budgetGrid}>
                <View style={[styles.budgetTile, { backgroundColor: theme.heroSurface }]}>
                  <Text style={[styles.budgetTileLabel, { color: theme.heroSub }]}>
                    Dự kiến chi phí
                  </Text>
                  <Text style={[styles.budgetTileVal, { color: theme.heroInk }]}>
                    {formatVnd(meta.estimated_budget.total_vnd)}
                    {meta.budget_vnd ? ` / ${formatVnd(meta.budget_vnd)}` : ''}
                  </Text>
                </View>
                <View style={[styles.budgetTile, { backgroundColor: theme.heroSurface }]}>
                  <Text style={[styles.budgetTileLabel, { color: theme.heroSub }]}>
                    Xăng · Lưu trú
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
                icon="map-outline"
                variant="heroPrimary"
                onPress={() => router.push('/(tabs)/trip')}
                style={{ flex: 1 }}
              />
              <ActionButton
                label="1-Tap ADAPT"
                icon="flash-outline"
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
              <Ionicons
                name="add-circle-outline"
                size={15}
                color={theme.heroSub}
                accessibilityElementsHidden
                importantForAccessibility="no"
              />
              <Text style={[styles.newPlanLinkText, { color: theme.heroSub }]}>
                Tạo chuyến đi mới khác
              </Text>
            </Pressable>
          </View>
        )}

        {/* 4-Column Bento Discovery Shortcuts */}
        <View style={styles.shortcutRow}>
          {shortcuts.map(sc => (
            <Pressable
              key={sc.label}
              onPress={sc.onPress}
              accessibilityRole="button"
              accessibilityLabel={sc.label}
              style={({ pressed }) => [
                styles.shortcutCard,
                {
                  backgroundColor: theme.surface,
                  borderColor: theme.border,
                  opacity: pressed ? 0.82 : 1,
                },
                cardShadow(theme),
              ]}
            >
              <IconBadge name={sc.icon} color={sc.color} bg={sc.bg} size="md" />
              <Text style={[styles.shortcutLabel, { color: theme.ink }]} numberOfLines={1}>
                {sc.label}
              </Text>
            </Pressable>
          ))}
        </View>

        {/* Real Corridor Weather Forecast (Open-Meteo) */}
        {weather && (
          <View
            style={[
              styles.sectionCard,
              { backgroundColor: theme.surface, borderColor: theme.border },
              cardShadow(theme),
            ]}
          >
            <SectionHeader
              icon="partly-sunny-outline"
              iconColor={theme.info}
              iconBg={theme.infoSoft}
              title="Thời tiết dọc tuyến QL20"
              right={
                <BadgePill
                  icon={weather.source === 'OPEN_METEO_LIVE' ? 'radio-outline' : 'cloud-outline'}
                  label={weather.source === 'OPEN_METEO_LIVE' ? 'Live' : 'Dự báo'}
                  color={theme.success}
                  bg={theme.successSoft}
                />
              }
            />
            <Text style={[styles.muted, { color: theme.muted }]}>{weather.summary}</Text>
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
                        backgroundColor: theme.surfaceSubtle,
                        borderColor: highRain ? theme.dangerBorder : theme.border,
                      },
                    ]}
                  >
                    <WeatherConditionIcon rawIcon={cp.icon} rainProbPct={cp.rain_prob_pct} size={24} />
                    <Text style={[styles.weatherName, { color: theme.ink }]} numberOfLines={1}>
                      {cp.name}
                    </Text>
                    <Text style={[styles.weatherTemp, { color: theme.pine }]}>
                      {cp.temp_min_c}° – {cp.temp_max_c}°C
                    </Text>
                    <View
                      style={[
                        styles.rainBadge,
                        {
                          backgroundColor: highRain ? theme.dangerSoft : theme.infoSoft,
                        },
                      ]}
                    >
                      <Ionicons
                        name="water-outline"
                        size={11}
                        color={highRain ? theme.danger : theme.info}
                        accessibilityElementsHidden
                        importantForAccessibility="no"
                      />
                      <Text
                        style={[
                          styles.weatherRain,
                          { color: highRain ? theme.danger : theme.info },
                        ]}
                      >
                        Mưa {cp.rain_prob_pct}%
                      </Text>
                    </View>
                  </View>
                );
              })}
            </ScrollView>
          </View>
        )}

        {/* Pre-Trip Preparation Checklist */}
        {checklist.length > 0 && (
          <View
            style={[
              styles.sectionCard,
              { backgroundColor: theme.surface, borderColor: theme.border },
              cardShadow(theme),
            ]}
          >
            <SectionHeader
              icon="shield-checkmark-outline"
              iconColor={theme.pine}
              iconBg={theme.pineSoft}
              title="Chuẩn bị trước chuyến đi"
              subtitle={`Cá nhân hóa theo xe máy & thời tiết · ${checklistDone}/${checklist.length} xong`}
              right={
                <Pressable
                  onPress={() => setShowAllChecklist(v => !v)}
                  accessibilityRole="button"
                  hitSlop={8}
                  style={styles.expandBtn}
                >
                  <Text style={[styles.expandLink, { color: theme.pine }]}>
                    {showAllChecklist ? 'Thu gọn' : 'Tất cả'}
                  </Text>
                </Pressable>
              }
            />

            {(showAllChecklist ? checklist : checklist.slice(0, 5)).map(item => {
              const catInfo = CHECKLIST_CAT_META[item.category] ?? {
                label: item.category,
                icon: 'checkbox-outline' as IoniconName,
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
                      <Ionicons
                        name="checkmark"
                        size={15}
                        color={theme.onPine}
                        accessibilityElementsHidden
                        importantForAccessibility="no"
                      />
                    ) : null}
                  </View>
                  <View style={{ flex: 1, gap: 3 }}>
                    <View style={styles.checkCatRow}>
                      <Ionicons
                        name={catInfo.icon}
                        size={12}
                        color={theme.accentDark}
                        accessibilityElementsHidden
                        importantForAccessibility="no"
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
          </View>
        )}
      </ScrollView>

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
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: {
    padding: spacing.md,
    gap: spacing.md,
    paddingBottom: spacing.xxl,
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
  eyebrow: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.9,
  },
  greeting: {
    fontSize: 25,
    fontWeight: '900',
    letterSpacing: -0.6,
  },
  topActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  aiMiniBtn: {
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: radius.pill,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  aiMiniText: {
    fontWeight: '800',
    fontSize: 13,
  },
  memoryPill: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: radius.lg,
    paddingHorizontal: 12,
    paddingVertical: 11,
    borderWidth: 1,
    gap: 10,
    minHeight: 54,
  },
  memoryLabel: {
    fontSize: 11,
    fontWeight: '700',
  },
  memoryText: {
    fontSize: 13,
    fontWeight: '700',
  },
  loadingCard: {
    borderRadius: radius.xl,
    borderWidth: 1,
    padding: spacing.xl,
    alignItems: 'center',
    gap: 10,
  },
  heroCard: {
    borderRadius: radius.xxl,
    borderWidth: 1,
    padding: spacing.lg,
    gap: spacing.sm,
    overflow: 'hidden',
    position: 'relative',
  },
  heroOrb: {
    position: 'absolute',
    top: -60,
    right: -48,
    width: 184,
    height: 184,
    borderRadius: 92,
    borderWidth: 1.5,
    opacity: 0.45,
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
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  phaseRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: spacing.xs,
  },
  versionChip: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: radius.pill,
  },
  versionTag: {
    fontSize: 11,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  heroTitle: {
    fontSize: 22,
    fontWeight: '900',
    lineHeight: 28,
    letterSpacing: -0.4,
  },
  heroSub: {
    fontSize: 13,
    lineHeight: 20,
  },
  heroMetaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  heroMetaItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  heroMetaText: {
    fontSize: 12,
    fontWeight: '600',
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
    fontWeight: '700',
  },
  progressPct: {
    fontSize: 13,
    fontWeight: '900',
    fontVariant: ['tabular-nums'],
  },
  progressTrack: {
    height: 8,
    borderRadius: 4,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: 4,
  },
  budgetGrid: {
    flexDirection: 'row',
    gap: spacing.xs,
  },
  budgetTile: {
    flex: 1,
    borderRadius: radius.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 3,
  },
  budgetTileLabel: {
    fontSize: 11,
    fontWeight: '600',
  },
  budgetTileVal: {
    fontSize: 13,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  heroActions: {
    gap: spacing.xs,
    marginTop: spacing.xxs,
  },
  heroActionsRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: spacing.xxs,
  },
  newPlanLink: {
    minHeight: 40,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
  },
  newPlanLinkText: {
    fontSize: 12,
    fontWeight: '700',
  },
  shortcutRow: {
    flexDirection: 'row',
    gap: 10,
  },
  shortcutCard: {
    flex: 1,
    borderRadius: radius.lg,
    paddingVertical: 14,
    paddingHorizontal: 6,
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    minHeight: 88,
    justifyContent: 'center',
  },
  shortcutLabel: {
    fontSize: 12,
    fontWeight: '800',
  },
  sectionCard: {
    borderRadius: radius.xl,
    padding: spacing.md,
    borderWidth: 1,
    gap: spacing.sm,
  },
  muted: {
    fontSize: 13,
    lineHeight: 19,
  },
  weatherRow: {
    gap: 10,
    paddingVertical: 2,
  },
  weatherChip: {
    width: 136,
    borderRadius: radius.md,
    padding: 12,
    borderWidth: 1,
    gap: 5,
  },
  weatherName: {
    fontSize: 13,
    fontWeight: '800',
  },
  weatherTemp: {
    fontSize: 14,
    fontWeight: '900',
    fontVariant: ['tabular-nums'],
  },
  rainBadge: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: radius.pill,
  },
  weatherRain: {
    fontSize: 11,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  expandBtn: {
    minHeight: 36,
    justifyContent: 'center',
    paddingHorizontal: 6,
  },
  expandLink: {
    fontSize: 12,
    fontWeight: '800',
  },
  checkRow: {
    flexDirection: 'row',
    gap: 12,
    paddingVertical: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    alignItems: 'flex-start',
    minHeight: 48,
  },
  checkbox: {
    width: 24,
    height: 24,
    borderRadius: 8,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  checkCatRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  checkCat: {
    fontSize: 11,
    fontWeight: '700',
  },
  checkTitle: {
    fontSize: 14,
    fontWeight: '700',
    lineHeight: 20,
  },
  checkTitleDone: {
    textDecorationLine: 'line-through',
  },
  checkReason: {
    fontSize: 12,
    lineHeight: 17,
  },
});
