import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { LiveJourneyMap } from '@/components/map/LiveJourneyMap';
import type { MapRenderMarker } from '@/components/map/leaflet-html';
import { ShareableTripCard } from '@/components/travel/ShareableTripCard';
import { AppIcon } from '@/components/ui/AppIcon';
import {
  AnimatedHeartButton,
  ShimmerSkeleton,
  SpringPressable,
} from '@/components/ui/MotionPrimitives';
import { useTravel } from '@/features/travel/context';
import { useDesktopLayout } from '@/hooks/use-desktop-layout';
import {
  cloneTripV3,
  fetchTripRecapV3,
  formatCompactVnd,
  type TripRecapV3,
} from '@/services/travel-api';
import { useAppTheme } from '@/theme/ThemeProvider';
import { fonts, radius, spacing } from '@/theme/highland';
import {
  getCheckinMethodMeta,
  getCheckinMoodLabel,
  getVerificationTierMeta,
} from '@/utils/trip-completion';

function defaultCloneStartDate(daysAhead = 14): string {
  const d = new Date();
  d.setDate(d.getDate() + daysAhead);
  return d.toISOString().slice(0, 10);
}

export default function TripRecapScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { theme } = useAppTheme();
  const { isDesktop, contentMaxWidth } = useDesktopLayout();
  const { savedPlaceIds, toggleSavePlace, refreshTrips } = useTravel();

  const [recap, setRecap] = useState<TripRecapV3 | null>(null);
  const [loadedId, setLoadedId] = useState<string>('');
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');
  const tripIdStr = id ? String(id) : '';
  const loading = Boolean(tripIdStr) && loadedId !== tripIdStr;

  // Clone / Remix state
  const [cloneDate, setCloneDate] = useState(() => defaultCloneStartDate(14));
  const [preferFresh, setPreferFresh] = useState(true);
  const [cloning, setCloning] = useState(false);

  function showToast(msg: string) {
    setToast(msg);
    setTimeout(() => setToast(prev => (prev === msg ? '' : prev)), 3600);
  }

  useEffect(() => {
    if (!tripIdStr) return;
    let active = true;
    fetchTripRecapV3(tripIdStr)
      .then(data => {
        if (!active) return;
        setRecap(data);
        setError('');
      })
      .catch(e => {
        if (!active) return;
        setRecap(null);
        setError(e instanceof Error ? e.message : 'Không tải được Nhật ký Chuyến đi.');
      })
      .finally(() => {
        if (active) setLoadedId(tripIdStr);
      });
    return () => {
      active = false;
    };
  }, [tripIdStr]);

  const mapMarkers: MapRenderMarker[] = useMemo(() => {
    if (!recap) return [];
    return recap.footprint_map.stops.map((s, idx) => ({
      id: s.item_id,
      name: s.title,
      lat: s.lat,
      lng: s.lng,
      category: s.item_type,
      order: idx + 1,
      status: 'VISITED',
      subtitle: `Ngày ${s.day_number} · ${s.start_time}`,
    }));
  }, [recap]);

  const routeCoords = useMemo<[number, number][]>(() => {
    if (!recap) return [];
    return recap.footprint_map.stops.map(s => [s.lat, s.lng]);
  }, [recap]);

  async function handleCloneTrip() {
    if (!recap) return;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(cloneDate.trim())) {
      showToast('Ngày khởi hành cần định dạng YYYY-MM-DD (VD: 2026-08-15).');
      return;
    }
    setCloning(true);
    try {
      const res = await cloneTripV3(recap.trip.trip_id, {
        start_date: cloneDate.trim(),
        prefer_fresh_places: preferFresh,
        set_active: true,
      });
      await refreshTrips(res.trip.trip_id);
      showToast(
        res.replaced_count > 0
          ? `Đã tạo hành trình mới với ${res.replaced_count} địa điểm khám phá mới!`
          : 'Đã nhân bản lịch trình thành chuyến đi mới.'
      );
      router.replace('/(tabs)/trip' as never);
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Chưa thể nhân bản chuyến đi.');
    } finally {
      setCloning(false);
    }
  }

  const tierMeta = getVerificationTierMeta(recap?.completion.verification_tier);
  const spendRows = (recap?.plan_vs_actual.categories ?? []).filter(
    c => c.estimated_vnd > 0 || c.actual_vnd > 0
  );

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
            <Text numberOfLines={1} style={[styles.headerTitle, { color: theme.ink }]}>
              {recap?.trip.title || 'Nhật ký Chuyến đi'}
            </Text>
            <Text style={[styles.headerSub, { color: theme.muted }]}>
              {recap
                ? `${recap.trip.destination_name} · ${recap.trip.start_date} → ${recap.trip.end_date}`
                : 'Kho Kỷ niệm vĩnh viễn'}
            </Text>
          </View>
          <Pressable
            onPress={() => router.push('/passport' as never)}
            style={[styles.passportPill, { backgroundColor: theme.primarySoft, borderColor: theme.primaryBorder }]}
          >
            <AppIcon name="medal" size={14} color={theme.primary} weight="fill" />
            <Text style={[styles.passportPillText, { color: theme.primary }]}>Nhật ký</Text>
          </Pressable>
        </View>
      </View>

      {!!toast && (
        <View style={[styles.toastBar, { backgroundColor: theme.successSoft, borderColor: theme.successBorder }]}>
          <AppIcon name="checkCircle" size={15} color={theme.success} weight="fill" />
          <Text style={[styles.toastText, { color: theme.success }]}>{toast}</Text>
        </View>
      )}

      {loading ? (
        <View style={[styles.content, { maxWidth: contentMaxWidth, paddingHorizontal: isDesktop ? spacing.xl : spacing.md }]}>
          <ShimmerSkeleton height={240} borderRadius={20} />
          <ShimmerSkeleton height={150} borderRadius={20} />
          <ShimmerSkeleton height={220} borderRadius={20} />
        </View>
      ) : error || !recap ? (
        <View style={styles.centerState}>
          <AppIcon name="warning" size={32} color={theme.warning} weight="fill" />
          <Text style={[styles.errorHeadline, { color: theme.ink }]}>
            {error || 'Không tìm thấy Nhật ký Chuyến đi'}
          </Text>
          <Pressable
            onPress={() => router.back()}
            style={[styles.retryBtn, { backgroundColor: theme.primary }]}
          >
            <Text style={styles.retryBtnText}>Quay lại</Text>
          </Pressable>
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
          {/* 1. Shareable Souvenir Card (Wrapped × Polarsteps) */}
          <ShareableTripCard
            card={recap.share_card}
            stamp={recap.stamp}
            onFeedback={showToast}
          />

          {/* 2. AI Editorial Memoir & Personal Reflection */}
          <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            <View style={styles.cardHeaderRow}>
              <AppIcon name="book" size={18} color={theme.primary} weight="fill" />
              <Text style={[styles.cardTitle, { color: theme.ink }]}>Biên tập Nhật ký Hành trình</Text>
              {!!recap.completion.overall_rating && (
                <View style={styles.ratingPill}>
                  <AppIcon name="star" size={12} color="#CA8A04" weight="fill" />
                  <Text style={styles.ratingPillText}>{recap.completion.overall_rating}/5</Text>
                </View>
              )}
            </View>

            <Text style={[styles.memoirText, { color: theme.inkSecondary }]}>
              {recap.completion.ai_recap_vi}
            </Text>

            {!!recap.completion.reflection_note && (
              <View style={[styles.reflectionBox, { backgroundColor: theme.bg, borderColor: theme.border }]}>
                <Text style={[styles.reflectionLabel, { color: theme.primary }]}>
                  Ghi chú của bạn{recap.completion.mood_tag ? ` · ${recap.completion.mood_tag}` : ''}
                </Text>
                <Text style={[styles.reflectionBody, { color: theme.ink }]}>
                  “{recap.completion.reflection_note}”
                </Text>
              </View>
            )}

            {/* Subtle Consumer Status Strip */}
            <View style={[styles.verifyBox, { backgroundColor: tierMeta.softBg, borderColor: tierMeta.border }]}>
              <View style={styles.verifyTop}>
                <AppIcon
                  name={recap.completion.verification_tier === 'VERIFIED' ? 'shield' : 'book'}
                  size={15}
                  color={tierMeta.accent}
                  weight="fill"
                />
                <Text style={[styles.verifyTitle, { color: tierMeta.accent }]}>
                  {tierMeta.title}
                </Text>
              </View>
            </View>
          </View>

          {/* 3. Visited-Only Footprint Map */}
          {mapMarkers.length > 0 && (
            <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
              <View style={styles.cardHeaderRow}>
                <AppIcon name="map" size={18} color={theme.primary} weight="fill" />
                <Text style={[styles.cardTitle, { color: theme.ink, flex: 1 }]}>
                  Bản đồ Dấu chân Thực tế
                </Text>
                <Text style={[styles.mapStat, { color: theme.primary }]}>
                  {mapMarkers.length} điểm · {recap.footprint_map.total_km} km
                </Text>
              </View>
              <LiveJourneyMap
                height={270}
                center={{
                  lat: recap.footprint_map.center_lat,
                  lng: recap.footprint_map.center_lng,
                }}
                markers={mapMarkers}
                routeCoords={routeCoords}
                showMarkerPopups
              />
            </View>
          )}

          {/* 4. Memory Photos Gallery (from expo-image-picker check-ins) */}
          {recap.memory_photos.length > 0 && (
            <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
              <View style={styles.cardHeaderRow}>
                <AppIcon name="camera" size={18} color={theme.primary} weight="fill" />
                <Text style={[styles.cardTitle, { color: theme.ink }]}>
                  Khoảnh khắc đã lưu ({recap.memory_photos.length})
                </Text>
              </View>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.photoRow}>
                {recap.memory_photos.map(p => (
                  <View
                    key={`${p.item_id}-${p.photo_url}`}
                    style={[styles.photoCard, { backgroundColor: theme.bg, borderColor: theme.border }]}
                  >
                    <Image source={{ uri: p.photo_url }} style={styles.photoImg} contentFit="cover" />
                    <View style={styles.photoCaption}>
                      <Text numberOfLines={1} style={[styles.photoTitle, { color: theme.ink }]}>
                        {p.title}
                      </Text>
                      <Text numberOfLines={1} style={[styles.photoSub, { color: theme.muted }]}>
                        Ngày {p.day_number}
                        {p.mood ? ` · ${getCheckinMoodLabel(p.mood)}` : ''}
                      </Text>
                    </View>
                  </View>
                ))}
              </ScrollView>
            </View>
          )}

          {/* 5. Plan vs Actual Budget Breakdown */}
          <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            <View style={styles.cardHeaderRow}>
              <AppIcon name="wallet" size={18} color={theme.primary} weight="fill" />
              <Text style={[styles.cardTitle, { color: theme.ink }]}>Kế hoạch vs Thực tế</Text>
            </View>

            <View style={styles.summaryPairRow}>
              <View style={[styles.summaryTile, { backgroundColor: theme.bg, borderColor: theme.border }]}>
                <Text style={[styles.summaryLbl, { color: theme.muted }]}>Hoàn thành</Text>
                <Text style={[styles.summaryVal, { color: theme.ink }]}>
                  {recap.plan_vs_actual.visited_stops_count}/{recap.plan_vs_actual.total_meaningful_stops} điểm
                </Text>
              </View>
              <View style={[styles.summaryTile, { backgroundColor: theme.bg, borderColor: theme.border }]}>
                <Text style={[styles.summaryLbl, { color: theme.muted }]}>Thực chi / Dự toán</Text>
                <Text style={[styles.summaryVal, { color: theme.primary }]}>
                  {recap.plan_vs_actual.actual_spent_vnd > 0
                    ? formatCompactVnd(recap.plan_vs_actual.actual_spent_vnd)
                    : '0đ'}{' '}
                  / {formatCompactVnd(recap.plan_vs_actual.estimated_total_vnd)}
                </Text>
              </View>
            </View>

            {spendRows.length > 0 && (
              <View style={styles.spendList}>
                {spendRows.map(row => {
                  const maxVal = Math.max(row.estimated_vnd, row.actual_vnd, 1);
                  const actualPct = Math.round((row.actual_vnd / maxVal) * 100);
                  return (
                    <View key={row.category} style={styles.spendRow}>
                      <View style={styles.spendRowTop}>
                        <Text style={[styles.spendCat, { color: theme.ink }]}>{row.label_vi}</Text>
                        <Text style={[styles.spendNums, { color: theme.muted }]}>
                          Thực: {formatCompactVnd(row.actual_vnd)} · Dự: {formatCompactVnd(row.estimated_vnd)}
                        </Text>
                      </View>
                      <View style={[styles.spendTrack, { backgroundColor: theme.border }]}>
                        <View
                          style={[
                            styles.spendFill,
                            {
                              width: `${Math.max(row.actual_vnd > 0 ? 6 : 0, actualPct)}%`,
                              backgroundColor:
                                row.estimated_vnd > 0 && row.actual_vnd > row.estimated_vnd * 1.15
                                  ? theme.warning
                                  : theme.primary,
                            },
                          ]}
                        />
                      </View>
                    </View>
                  );
                })}
              </View>
            )}
          </View>

          {/* 6. Visited Memory Timeline by Day */}
          <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            <View style={styles.cardHeaderRow}>
              <AppIcon name="calendar" size={18} color={theme.primary} weight="fill" />
              <Text style={[styles.cardTitle, { color: theme.ink }]}>Dòng thời gian Các điểm Đã ghé</Text>
            </View>

            {recap.timeline_days.map(day => (
              <View key={day.day_number} style={styles.dayGroup}>
                <Text style={[styles.dayHeading, { color: theme.primary }]}>
                  Ngày {day.day_number} · {day.date}
                  {day.zone_label ? ` · ${day.zone_label}` : ''}
                </Text>

                {day.visited_items.length === 0 ? (
                  <Text style={[styles.emptyDay, { color: theme.muted }]}>
                    Không có điểm nào được check-in trong ngày này.
                  </Text>
                ) : (
                  day.visited_items.map(it => {
                    const mMeta = getCheckinMethodMeta(it.method);
                    const isSaved = Boolean(it.place_id && savedPlaceIds.has(it.place_id));
                    return (
                      <View
                        key={it.item_id}
                        style={[
                          styles.stopRow,
                          {
                            backgroundColor: theme.bg,
                            borderColor: it.is_highlight ? '#EAB308' : theme.border,
                          },
                        ]}
                      >
                        <View style={styles.stopRowTop}>
                          <Text style={[styles.stopTime, { color: theme.muted }]}>{it.start_time}</Text>
                          <View
                            style={[
                              styles.methodPill,
                              {
                                backgroundColor:
                                  mMeta.tone === 'verified'
                                    ? theme.successSoft
                                    : mMeta.tone === 'partial'
                                      ? theme.warningSoft
                                      : theme.surface,
                                borderColor:
                                  mMeta.tone === 'verified'
                                    ? theme.successBorder
                                    : mMeta.tone === 'partial'
                                      ? theme.warningBorder
                                      : theme.border,
                              },
                            ]}
                          >
                            <Text
                              style={[
                                styles.methodPillText,
                                {
                                  color:
                                    mMeta.tone === 'verified'
                                      ? theme.success
                                      : mMeta.tone === 'partial'
                                        ? theme.warning
                                        : theme.muted,
                                },
                              ]}
                            >
                              {mMeta.shortLabel}
                            </Text>
                          </View>
                          {it.is_highlight && (
                            <View style={styles.highlightBadge}>
                              <AppIcon name="star" size={11} color="#A16207" weight="fill" />
                              <Text style={styles.highlightBadgeText}>Ấn tượng nhất</Text>
                            </View>
                          )}
                          <View style={{ flex: 1 }} />
                          {!!it.place_id && (
                            <AnimatedHeartButton
                              saved={isSaved}
                              size={16}
                              activeColor="#DC2626"
                              inactiveColor={theme.muted}
                              onPress={() =>
                                void toggleSavePlace({
                                  place_id: it.place_id!,
                                  destination_id: recap.trip.destination_id,
                                  name: it.title,
                                  address: it.address,
                                  image_url: it.image_url,
                                })
                              }
                            />
                          )}
                        </View>

                        <Text style={[styles.stopTitle, { color: theme.ink }]}>{it.title}</Text>
                        {!!it.checkin?.note && (
                          <Text style={[styles.stopNote, { color: theme.inkSecondary }]}>
                            “{it.checkin.note}”
                          </Text>
                        )}
                        {!!it.checkin?.mood && (
                          <Text style={[styles.stopMood, { color: theme.muted }]}>
                            Cảm nhận: {getCheckinMoodLabel(it.checkin.mood)}
                            {it.checkin.actual_cost_vnd > 0
                              ? ` · Chi ${formatCompactVnd(it.checkin.actual_cost_vnd)}`
                              : ''}
                          </Text>
                        )}
                      </View>
                    );
                  })
                )}
              </View>
            ))}
          </View>

          {/* 7. Clone / Remix as Template for Next Trip */}
          <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            <View style={styles.cardHeaderRow}>
              <AppIcon name="sparkle" size={18} color={theme.primary} weight="fill" />
              <Text style={[styles.cardTitle, { color: theme.ink }]}>Dùng lại làm Mẫu cho Chuyến tới</Text>
            </View>
            <Text style={[styles.cloneDesc, { color: theme.muted }]}>
              Tạo nhanh chuyến đi mới từ khung lịch trình này, giữ lại điểm bạn thích nhất và tự động gợi ý các điểm mới chưa từng ghé.
            </Text>

            <View style={styles.cloneRow}>
              <View style={{ flex: 1, gap: 4 }}>
                <Text style={[styles.inputLabel, { color: theme.ink }]}>Ngày khởi hành mới (YYYY-MM-DD)</Text>
                <TextInput
                  value={cloneDate}
                  onChangeText={setCloneDate}
                  placeholder="2026-08-15"
                  placeholderTextColor={theme.muted}
                  style={[styles.input, { backgroundColor: theme.bg, borderColor: theme.border, color: theme.ink }]}
                />
              </View>
            </View>

            <Pressable
              onPress={() => setPreferFresh(v => !v)}
              style={[styles.freshToggle, { backgroundColor: theme.bg, borderColor: theme.border }]}
            >
              <AppIcon
                name={preferFresh ? 'checkSquare' : 'square'}
                size={18}
                color={preferFresh ? theme.primary : theme.muted}
                weight="fill"
              />
              <Text style={[styles.freshToggleText, { color: theme.ink }]}>
                Ưu tiên đổi sang các địa điểm mới chưa từng ghé (giữ điểm ấn tượng nhất)
              </Text>
            </Pressable>

            <SpringPressable
              variant="button"
              onPress={() => void handleCloneTrip()}
              disabled={cloning}
              loading={cloning}
              style={[styles.cloneBtn, { backgroundColor: theme.primary }]}
            >
              {cloning ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <>
                  <AppIcon name="plusCircle" size={16} color="#FFFFFF" weight="fill" />
                  <Text style={styles.cloneBtnText}>Tạo chuyến đi mới từ mẫu này</Text>
                </>
              )}
            </SpringPressable>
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
    fontSize: 16,
  },
  headerSub: {
    fontFamily: fonts.sans,
    fontSize: 12,
  },
  passportPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: radius.pill,
    borderWidth: 1,
  },
  passportPillText: {
    fontFamily: fonts.sansBold,
    fontSize: 12,
  },
  toastBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: spacing.md,
    marginTop: spacing.xs,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: radius.md,
    borderWidth: 1,
  },
  toastText: {
    flex: 1,
    fontFamily: fonts.sansSemiBold,
    fontSize: 12,
  },
  centerState: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.lg,
    gap: spacing.sm,
  },
  mutedText: {
    fontFamily: fonts.sansMedium,
    fontSize: 13,
  },
  errorHeadline: {
    fontFamily: fonts.sansBold,
    fontSize: 15,
    textAlign: 'center',
  },
  retryBtn: {
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: radius.md,
  },
  retryBtnText: {
    fontFamily: fonts.sansBold,
    fontSize: 13,
    color: '#FFFFFF',
  },
  content: {
    width: '100%',
    alignSelf: 'center',
    paddingVertical: spacing.md,
    paddingBottom: 54,
    gap: spacing.md,
  },
  card: {
    borderRadius: radius.xl,
    borderWidth: 1,
    padding: spacing.md,
    gap: spacing.sm,
  },
  cardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  cardTitle: {
    fontFamily: fonts.sansBold,
    fontSize: 15,
  },
  ratingPill: {
    marginLeft: 'auto',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#FEF9C3',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radius.pill,
  },
  ratingPillText: {
    fontFamily: fonts.sansBold,
    fontSize: 11,
    color: '#A16207',
  },
  memoirText: {
    fontFamily: fonts.sans,
    fontSize: 14,
    lineHeight: 22,
  },
  reflectionBox: {
    borderRadius: radius.md,
    borderWidth: 1,
    padding: 12,
    gap: 4,
  },
  reflectionLabel: {
    fontFamily: fonts.sansBold,
    fontSize: 11,
  },
  reflectionBody: {
    fontFamily: fonts.sansMedium,
    fontSize: 13,
    lineHeight: 19,
  },
  verifyBox: {
    borderRadius: radius.md,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  verifyTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  verifyTitle: {
    fontFamily: fonts.sansBold,
    fontSize: 12.5,
    flex: 1,
  },
  mapStat: {
    fontFamily: fonts.sansBold,
    fontSize: 12,
  },
  photoRow: {
    gap: spacing.sm,
  },
  photoCard: {
    width: 184,
    borderRadius: radius.lg,
    borderWidth: 1,
    overflow: 'hidden',
  },
  photoImg: {
    width: '100%',
    height: 126,
  },
  photoCaption: {
    padding: 8,
    gap: 2,
  },
  photoTitle: {
    fontFamily: fonts.sansBold,
    fontSize: 12,
  },
  photoSub: {
    fontFamily: fonts.sans,
    fontSize: 11,
  },
  summaryPairRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  summaryTile: {
    flex: 1,
    borderRadius: radius.md,
    borderWidth: 1,
    padding: 11,
    gap: 3,
  },
  summaryLbl: {
    fontFamily: fonts.sansMedium,
    fontSize: 11,
  },
  summaryVal: {
    fontFamily: fonts.sansExtraBold,
    fontSize: 15,
  },
  spendList: {
    gap: 10,
    marginTop: 4,
  },
  spendRow: {
    gap: 4,
  },
  spendRowTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 8,
  },
  spendCat: {
    fontFamily: fonts.sansSemiBold,
    fontSize: 12,
  },
  spendNums: {
    fontFamily: fonts.sans,
    fontSize: 11,
  },
  spendTrack: {
    height: 6,
    borderRadius: radius.pill,
    overflow: 'hidden',
  },
  spendFill: {
    height: '100%',
    borderRadius: radius.pill,
  },
  dayGroup: {
    gap: 8,
    marginTop: 4,
  },
  dayHeading: {
    fontFamily: fonts.sansBold,
    fontSize: 13,
  },
  emptyDay: {
    fontFamily: fonts.sans,
    fontSize: 12,
  },
  stopRow: {
    borderRadius: radius.md,
    borderWidth: 1,
    padding: 11,
    gap: 4,
  },
  stopRowTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  stopTime: {
    fontFamily: fonts.monoBold,
    fontSize: 11,
  },
  methodPill: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: radius.pill,
    borderWidth: 1,
  },
  methodPillText: {
    fontFamily: fonts.sansBold,
    fontSize: 10,
  },
  highlightBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: '#FEF9C3',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: radius.pill,
  },
  highlightBadgeText: {
    fontFamily: fonts.sansBold,
    fontSize: 10,
    color: '#A16207',
  },
  stopTitle: {
    fontFamily: fonts.sansBold,
    fontSize: 14,
  },
  stopNote: {
    fontFamily: fonts.sans,
    fontSize: 12,
    lineHeight: 18,
  },
  stopMood: {
    fontFamily: fonts.sansMedium,
    fontSize: 11,
  },
  cloneDesc: {
    fontFamily: fonts.sans,
    fontSize: 12,
    lineHeight: 18,
  },
  cloneRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  inputLabel: {
    fontFamily: fonts.sansSemiBold,
    fontSize: 12,
  },
  input: {
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontFamily: fonts.sansMedium,
    fontSize: 13,
  },
  freshToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    padding: 11,
    borderRadius: radius.md,
    borderWidth: 1,
  },
  freshToggleText: {
    flex: 1,
    fontFamily: fonts.sansMedium,
    fontSize: 12,
    lineHeight: 18,
  },
  cloneBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    paddingVertical: 13,
    borderRadius: radius.md,
  },
  cloneBtnText: {
    fontFamily: fonts.sansBold,
    fontSize: 14,
    color: '#FFFFFF',
  },
});
