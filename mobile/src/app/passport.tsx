import { Image } from 'expo-image';
import { router } from 'expo-router';
import React, { useEffect, useMemo, useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AchievementCrestSvg } from '@/components/travel/AchievementCrestSvg';
import { PassportStampSvg } from '@/components/travel/PassportStampSvg';
import { AppIcon } from '@/components/ui/AppIcon';
import { ShimmerSkeleton, SpringPressable } from '@/components/ui/MotionPrimitives';
import { useTravel } from '@/features/travel/context';
import { useDesktopLayout } from '@/hooks/use-desktop-layout';
import {
  fetchPassportV3,
  type PassportSummaryV3,
} from '@/services/travel-api';
import { useAppTheme } from '@/theme/ThemeProvider';
import { fonts, radius, spacing } from '@/theme/highland';
import {
  getAchievementTierMeta,
  getVerificationTierMeta,
} from '@/utils/trip-completion';

type GroupFilter = 'ALL' | 'EXPLORE' | 'EXPERIENCE' | 'SMART';

const GROUP_TABS: { id: GroupFilter; label: string }[] = [
  { id: 'ALL', label: 'Tất cả (12)' },
  { id: 'EXPLORE', label: 'Khám phá' },
  { id: 'EXPERIENCE', label: 'Trải nghiệm' },
  { id: 'SMART', label: 'Thông minh' },
];

export default function TravelPassportScreen() {
  const { theme } = useAppTheme();
  const { isDesktop, contentMaxWidth } = useDesktopLayout();
  const { passportSummary, refreshPassport } = useTravel();

  const [data, setData] = useState<PassportSummaryV3 | null>(passportSummary);
  const [fetchedOnce, setFetchedOnce] = useState(false);
  const [groupFilter, setGroupFilter] = useState<GroupFilter>('ALL');
  const [onlyUnlocked, setOnlyUnlocked] = useState(false);
  const loading = !data && !fetchedOnce;

  useEffect(() => {
    let active = true;
    fetchPassportV3()
      .then(res => {
        if (!active) return;
        setData(res);
        void refreshPassport();
      })
      .catch(() => null)
      .finally(() => {
        if (active) setFetchedOnce(true);
      });
    return () => {
      active = false;
    };
  }, [refreshPassport]);

  const filteredAchievements = useMemo(() => {
    const list = data?.achievements ?? [];
    return list.filter(a => {
      if (groupFilter !== 'ALL' && a.group !== groupFilter) return false;
      if (onlyUnlocked && a.tier === 'LOCKED') return false;
      return true;
    });
  }, [data, groupFilter, onlyUnlocked]);

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: theme.bg }]} edges={['top']}>
      {/* Top Bar */}
      <View style={[styles.topBar, { backgroundColor: theme.surface, borderBottomColor: theme.border }]}>
        <View style={[styles.topInner, { maxWidth: contentMaxWidth }]}>
          <Pressable
            onPress={() => router.back()}
            style={[styles.backBtn, { backgroundColor: theme.bg, borderColor: theme.border }]}
            accessibilityLabel="Quay lại"
          >
            <AppIcon name="arrowLeft" size={18} color={theme.ink} weight="bold" />
          </Pressable>
          <View style={{ flex: 1 }}>
            <Text style={[styles.headerTitle, { color: theme.ink }]}>Nhật ký Hành trình</Text>
            <Text style={[styles.headerSub, { color: theme.muted }]}>
              Con dấu & Bộ sưu tập thành tựu
            </Text>
          </View>
        </View>
      </View>

      {loading && !data ? (
        <View style={[styles.content, { maxWidth: contentMaxWidth, paddingHorizontal: isDesktop ? spacing.xl : spacing.md }]}>
          <ShimmerSkeleton height={164} borderRadius={20} />
          <ShimmerSkeleton height={140} borderRadius={20} />
          <ShimmerSkeleton height={120} borderRadius={20} />
        </View>
      ) : (
        <ScrollView
          showsVerticalScrollIndicator={false}
          contentContainerStyle={[
            styles.content,
            {
              maxWidth: contentMaxWidth,
              paddingHorizontal: isDesktop ? spacing.xl : spacing.md,
            },
          ]}
        >
          {/* Lifetime Travel Stats Hero */}
          <View style={[styles.heroCard, { backgroundColor: theme.paletteNavy }]}>
            <View style={styles.heroTopRow}>
              <View style={{ flex: 1, gap: 4 }}>
                <Text style={styles.heroKicker}>SOLO TRAVELLING · NHẬT KÝ</Text>
                <Text style={styles.heroHeadline}>Dấu chân Hành trình</Text>
                <Text style={styles.heroDesc}>
                  Lưu giữ mọi vùng đất bạn từng đặt chân qua và những dấu mốc đáng nhớ trên mỗi hành trình.
                </Text>
              </View>
              <View style={styles.heroSealCircle}>
                <AppIcon name="medal" size={26} color="#FEF08A" weight="fill" />
              </View>
            </View>

            <View style={styles.statsGrid}>
              <View style={styles.statBox}>
                <Text style={styles.statVal}>{data?.stats.completed_trips_count ?? 0}</Text>
                <Text style={styles.statLbl}>Chuyến đã đi</Text>
              </View>
              <View style={styles.statBox}>
                <Text style={styles.statVal}>{data?.stats.destinations_count ?? 0}</Text>
                <Text style={styles.statLbl}>Điểm đến</Text>
              </View>
              <View style={styles.statBox}>
                <Text style={styles.statVal}>{data?.stats.verified_distance_km ?? 0} km</Text>
                <Text style={styles.statLbl}>Quãng đường</Text>
              </View>
              <View style={styles.statBox}>
                <Text style={styles.statVal}>
                  {data?.stats.unlocked_achievements_count ?? 0}/{data?.stats.total_achievements_count ?? 12}
                </Text>
                <Text style={styles.statLbl}>Thành tựu</Text>
              </View>
            </View>
          </View>

          {/* Passport Stamps Collection */}
          <View style={[styles.sectionCard, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            <View style={styles.sectionHead}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.sectionTitle, { color: theme.ink }]}>
                  Bộ sưu tập Con dấu
                </Text>
                <Text style={[styles.sectionSub, { color: theme.muted }]}>
                  Lưu giữ con dấu cho mọi hành trình bạn đã hoàn thành
                </Text>
              </View>
            </View>

            {!data?.stamps?.length ? (
              <View style={[styles.emptyBox, { backgroundColor: theme.bg, borderColor: theme.border }]}>
                <AppIcon name="globe" size={28} color={theme.paletteAzure} weight="regular" />
                <Text style={[styles.emptyTitle, { color: theme.ink }]}>Chưa có con dấu</Text>
                <Text style={[styles.emptySub, { color: theme.muted }]}>
                  Check-in tại các điểm dừng trong chuyến đi và chốt hành trình để nhận con dấu đầu tiên của bạn.
                </Text>
              </View>
            ) : (
              <View style={styles.stampsGrid}>
                {data.stamps.map(stamp => (
                  <Pressable
                    key={stamp.destination_id}
                    onPress={() => {
                      if (stamp.latest_trip_id) {
                        router.push(`/trip-recap/${stamp.latest_trip_id}` as never);
                      }
                    }}
                    style={[styles.stampTile, { backgroundColor: theme.bg, borderColor: theme.border }]}
                  >
                    <PassportStampSvg
                      code={stamp.destination_code}
                      destinationName={stamp.destination_name}
                      dateText={stamp.last_completed_at}
                      tier={stamp.best_verification_tier}
                      shape={stamp.shape}
                      motif={stamp.motif}
                      accent={stamp.accent}
                      tripsCount={stamp.completed_trips_count}
                      size={112}
                    />
                    <Text numberOfLines={1} style={[styles.stampName, { color: theme.ink }]}>
                      {stamp.destination_name}
                    </Text>
                    <Text style={[styles.stampMeta, { color: theme.muted }]}>
                      {stamp.verified_trips_count > 0
                        ? `${stamp.verified_trips_count} chuyến xác thực`
                        : `${stamp.completed_trips_count} nhật ký`}
                    </Text>
                  </Pressable>
                ))}
              </View>
            )}
          </View>

          {/* 12 Tiered Achievements */}
          <View style={[styles.sectionCard, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            <View style={styles.sectionHead}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.sectionTitle, { color: theme.ink }]}>
                  Bộ sưu tập Thành tựu
                </Text>
                <Text style={[styles.sectionSub, { color: theme.muted }]}>
                  Tự động mở khóa và thăng hạng Đồng · Bạc · Vàng theo các chuyến đi thực tế
                </Text>
              </View>
            </View>

            <View style={styles.filterRow}>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterScroll}>
                {GROUP_TABS.map(t => {
                  const active = groupFilter === t.id;
                  return (
                    <SpringPressable
                      key={t.id}
                      variant="chip"
                      onPress={() => setGroupFilter(t.id)}
                      style={[
                        styles.filterPill,
                        {
                          backgroundColor: active ? theme.primary : theme.bg,
                          borderColor: active ? theme.primary : theme.border,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.filterPillText,
                          { color: active ? '#FFFFFF' : theme.inkSecondary },
                        ]}
                      >
                        {t.label}
                      </Text>
                    </SpringPressable>
                  );
                })}
                <SpringPressable
                  variant="chip"
                  onPress={() => setOnlyUnlocked(v => !v)}
                  style={[
                    styles.filterPill,
                    {
                      backgroundColor: onlyUnlocked ? theme.successSoft : theme.bg,
                      borderColor: onlyUnlocked ? theme.successBorder : theme.border,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.filterPillText,
                      { color: onlyUnlocked ? theme.success : theme.inkSecondary },
                    ]}
                  >
                    Đã mở khóa
                  </Text>
                </SpringPressable>
              </ScrollView>
            </View>

            <View style={styles.achList}>
              {filteredAchievements.length === 0 ? (
                <Text style={[styles.emptySub, { color: theme.muted, textAlign: 'center', paddingVertical: 16 }]}>
                  Chưa có thành tựu nào khớp bộ lọc này.
                </Text>
              ) : (
                filteredAchievements.map(a => {
                  const tMeta = getAchievementTierMeta(a.tier);
                  return (
                    <View
                      key={a.achievement_id}
                      style={[
                        styles.achCard,
                        {
                          backgroundColor: theme.bg,
                          borderColor: a.tier === 'LOCKED' ? theme.border : tMeta.border,
                          opacity: a.tier === 'LOCKED' ? 0.86 : 1,
                        },
                      ]}
                    >
                      <AchievementCrestSvg tier={a.tier} icon={a.icon} size={56} />
                      <View style={{ flex: 1, gap: 5 }}>
                        <View style={styles.achTitleRow}>
                          <Text style={[styles.achTitle, { color: theme.ink }]}>{a.title_vi}</Text>
                          <View style={[styles.tierPill, { backgroundColor: tMeta.bg, borderColor: tMeta.border }]}>
                            <Text style={[styles.tierPillText, { color: tMeta.accent }]}>
                              {tMeta.label}
                            </Text>
                          </View>
                        </View>
                        <Text style={[styles.achDesc, { color: theme.muted }]}>{a.description_vi}</Text>
                        <View style={styles.progressTrackWrap}>
                          <View style={[styles.progressTrack, { backgroundColor: theme.border }]}>
                            <View
                              style={[
                                styles.progressFill,
                                {
                                  width: `${Math.max(4, a.progress_percent)}%`,
                                  backgroundColor:
                                    a.tier === 'GOLD'
                                      ? '#CA8A04'
                                      : a.tier === 'SILVER'
                                        ? '#475569'
                                        : a.tier === 'BRONZE'
                                          ? '#EA580C'
                                          : theme.primary,
                                },
                              ]}
                            />
                          </View>
                          <Text style={[styles.progressText, { color: theme.inkSecondary }]}>
                            {a.progress_value}/{a.next_target_value} {a.unit_vi}
                          </Text>
                        </View>
                      </View>
                    </View>
                  );
                })
              )}
            </View>
          </View>

          {/* Completed Trips Memory Archive */}
          <View style={[styles.sectionCard, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            <Text style={[styles.sectionTitle, { color: theme.ink }]}>
              Kho Nhật ký Chuyến đi ({data?.completed_trips.length ?? 0})
            </Text>

            {!data?.completed_trips.length ? (
              <Text style={[styles.emptySub, { color: theme.muted }]}>
                Các chuyến đi sau khi chốt hoàn thành sẽ được lưu giữ vĩnh viễn tại đây.
              </Text>
            ) : (
              <View style={styles.tripsArchiveList}>
                {data.completed_trips.map(ct => {
                  const vMeta = getVerificationTierMeta(ct.verification_tier);
                  return (
                    <Pressable
                      key={ct.trip_id}
                      onPress={() => router.push(`/trip-recap/${ct.trip_id}` as never)}
                      style={[styles.archiveRow, { backgroundColor: theme.bg, borderColor: theme.border }]}
                    >
                      {ct.cover_image_url ? (
                        <Image
                          source={{ uri: ct.cover_image_url }}
                          style={styles.archiveThumb}
                          contentFit="cover"
                        />
                      ) : (
                        <View style={[styles.archiveThumb, { backgroundColor: theme.paletteMist, alignItems: 'center', justifyContent: 'center' }]}>
                          <AppIcon name="map" size={20} color={theme.paletteNavy} weight="fill" />
                        </View>
                      )}
                      <View style={{ flex: 1, gap: 3 }}>
                        <Text numberOfLines={1} style={[styles.archiveTitle, { color: theme.ink }]}>
                          {ct.trip_title}
                        </Text>
                        <Text style={[styles.archiveMeta, { color: theme.muted }]}>
                          {ct.destination_name} · {ct.start_date} → {ct.end_date}
                        </Text>
                        <View style={styles.archiveTags}>
                          <View style={[styles.smallTag, { backgroundColor: vMeta.softBg, borderColor: vMeta.border }]}>
                            <Text style={[styles.smallTagText, { color: vMeta.accent }]}>
                              {vMeta.shortBadge}
                            </Text>
                          </View>
                          {!!ct.persona_title_vi && (
                            <Text numberOfLines={1} style={[styles.archivePersona, { color: theme.primary }]}>
                              {ct.persona_title_vi}
                            </Text>
                          )}
                        </View>
                      </View>
                      <AppIcon name="caretRight" size={16} color={theme.muted} weight="bold" />
                    </Pressable>
                  );
                })}
              </View>
            )}
          </View>
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  topBar: {
    borderBottomWidth: 1,
    alignItems: 'center',
  },
  topInner: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: 12,
  },
  backBtn: {
    width: 38,
    height: 38,
    borderRadius: radius.pill,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    fontFamily: fonts.sansExtraBold,
    fontSize: 18,
  },
  headerSub: {
    fontFamily: fonts.sans,
    fontSize: 12,
  },
  centerState: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
  },
  mutedText: {
    fontFamily: fonts.sansMedium,
    fontSize: 13,
  },
  content: {
    width: '100%',
    alignSelf: 'center',
    paddingVertical: spacing.md,
    paddingBottom: 48,
    gap: spacing.md,
  },
  heroCard: {
    borderRadius: radius.xl,
    padding: spacing.lg,
    gap: spacing.md,
  },
  heroTopRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
  },
  heroKicker: {
    fontFamily: fonts.sansBold,
    fontSize: 10,
    letterSpacing: 1.3,
    color: '#9ECAE1',
  },
  heroHeadline: {
    fontFamily: fonts.sansExtraBold,
    fontSize: 22,
    color: '#FFFFFF',
  },
  heroDesc: {
    fontFamily: fonts.sans,
    fontSize: 12,
    lineHeight: 18,
    color: '#C6DBEF',
  },
  heroSealCircle: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: 'rgba(255,255,255,0.14)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  statsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  statBox: {
    flex: 1,
    minWidth: 105,
    backgroundColor: 'rgba(255,255,255,0.12)',
    borderRadius: radius.md,
    padding: 10,
    gap: 2,
  },
  statVal: {
    fontFamily: fonts.sansExtraBold,
    fontSize: 18,
    color: '#FFFFFF',
  },
  statLbl: {
    fontFamily: fonts.sansMedium,
    fontSize: 11,
    color: '#C6DBEF',
  },
  sectionCard: {
    borderRadius: radius.xl,
    borderWidth: 1,
    padding: spacing.md,
    gap: spacing.md,
  },
  sectionHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sectionTitle: {
    fontFamily: fonts.sansBold,
    fontSize: 16,
  },
  sectionSub: {
    fontFamily: fonts.sans,
    fontSize: 12,
    marginTop: 2,
  },
  emptyBox: {
    borderRadius: radius.lg,
    borderWidth: 1,
    borderStyle: 'dashed',
    padding: spacing.lg,
    alignItems: 'center',
    gap: 6,
  },
  emptyTitle: {
    fontFamily: fonts.sansBold,
    fontSize: 14,
  },
  emptySub: {
    fontFamily: fonts.sans,
    fontSize: 12,
    lineHeight: 18,
    textAlign: 'center',
  },
  stampsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  stampTile: {
    width: 148,
    borderRadius: radius.lg,
    borderWidth: 1,
    padding: spacing.sm,
    alignItems: 'center',
    gap: 4,
  },
  stampName: {
    fontFamily: fonts.sansBold,
    fontSize: 13,
    marginTop: 2,
  },
  stampMeta: {
    fontFamily: fonts.sansMedium,
    fontSize: 11,
  },
  filterRow: {
    marginHorizontal: -4,
  },
  filterScroll: {
    gap: 7,
    paddingHorizontal: 4,
  },
  filterPill: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: radius.pill,
    borderWidth: 1,
  },
  filterPillText: {
    fontFamily: fonts.sansSemiBold,
    fontSize: 12,
  },
  achList: {
    gap: spacing.sm,
  },
  achCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    padding: 12,
    borderRadius: radius.lg,
    borderWidth: 1,
  },
  achTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
  achTitle: {
    flex: 1,
    fontFamily: fonts.sansBold,
    fontSize: 14,
  },
  tierPill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: radius.pill,
    borderWidth: 1,
  },
  tierPillText: {
    fontFamily: fonts.sansBold,
    fontSize: 10,
  },
  achDesc: {
    fontFamily: fonts.sans,
    fontSize: 12,
    lineHeight: 17,
  },
  progressTrackWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 2,
  },
  progressTrack: {
    flex: 1,
    height: 6,
    borderRadius: radius.pill,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: radius.pill,
  },
  progressText: {
    fontFamily: fonts.sansBold,
    fontSize: 11,
    minWidth: 68,
    textAlign: 'right',
  },
  tripsArchiveList: {
    gap: spacing.sm,
  },
  archiveRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    padding: 10,
    borderRadius: radius.lg,
    borderWidth: 1,
  },
  archiveThumb: {
    width: 60,
    height: 60,
    borderRadius: radius.md,
  },
  archiveTitle: {
    fontFamily: fonts.sansBold,
    fontSize: 14,
  },
  archiveMeta: {
    fontFamily: fonts.sans,
    fontSize: 12,
  },
  archiveTags: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 2,
  },
  smallTag: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: radius.pill,
    borderWidth: 1,
  },
  smallTagText: {
    fontFamily: fonts.sansBold,
    fontSize: 10,
  },
  archivePersona: {
    fontFamily: fonts.sansSemiBold,
    fontSize: 11,
  },
});
