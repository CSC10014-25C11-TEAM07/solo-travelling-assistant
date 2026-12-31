import { router } from 'expo-router';
import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import Animated, { FadeIn, ZoomIn } from 'react-native-reanimated';

import { AchievementCrestSvg } from '@/components/travel/AchievementCrestSvg';
import { PassportStampSvg } from '@/components/travel/PassportStampSvg';
import { AppIcon } from '@/components/ui/AppIcon';
import { SpringPressable } from '@/components/ui/MotionPrimitives';
import { useTravel } from '@/features/travel/context';
import {
  completeTripV3,
  fetchCompletionPreviewV3,
  formatCompactVnd,
  updateProfileV3,
  type AchievementProgressV3,
  type PassportStampV3,
  type TripCompletionPreviewV3,
  type TripCompletionRecordV3,
  type TripDetailV3,
} from '@/services/travel-api';
import { useAppTheme } from '@/theme/ThemeProvider';
import { fonts, radius, spacing, surfaceMetrics } from '@/theme/highland';
import {
  getAchievementTierMeta,
  getVerificationTierMeta,
  mergeUserMoodTags,
  normalizeCustomMoodTag,
} from '@/utils/trip-completion';

type TripCompletionModalProps = {
  visible: boolean;
  trip: TripDetailV3 | null;
  onClose: () => void;
  onCompleted: (trip: TripDetailV3) => void;
};

type StepIndex = 1 | 2 | 3;

export function TripCompletionModal({
  visible,
  trip,
  onClose,
  onCompleted,
}: TripCompletionModalProps) {
  const { theme } = useAppTheme();
  const { profile, setProfile } = useTravel();

  const [step, setStep] = useState<StepIndex>(1);
  const [previewLoadedKey, setPreviewLoadedKey] = useState('');
  const [previewData, setPreviewData] = useState<TripCompletionPreviewV3 | null>(null);
  const [error, setError] = useState('');

  // Step 2 reflection & per-user custom tags
  const [rating, setRating] = useState<number>(5);
  const [moodTag, setMoodTag] = useState<string>('Trọn vẹn');
  const [addingTag, setAddingTag] = useState(false);
  const [newTagInput, setNewTagInput] = useState('');
  const [savingTag, setSavingTag] = useState(false);
  const [highlightId, setHighlightId] = useState<string | null>(null);
  const [reflectionNote, setReflectionNote] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Step 3 ceremony result
  const [result, setResult] = useState<{
    completion: TripCompletionRecordV3;
    stamp: PassportStampV3 | null;
    newlyUnlocked: AchievementProgressV3[];
    tierUpgraded: AchievementProgressV3[];
  } | null>(null);

  const [hydratedKey, setHydratedKey] = useState('');
  const sessionKey =
    visible && trip ? `${trip.trip_id}:${trip.status}:${trip.checkins?.length ?? 0}` : '';
  const loadingPreview = Boolean(sessionKey) && previewLoadedKey !== sessionKey;

  if (!visible && hydratedKey) {
    setHydratedKey('');
  } else if (sessionKey && sessionKey !== hydratedKey && trip) {
    setHydratedKey(sessionKey);
    setStep(1);
    setError('');
    setResult(null);
    setAddingTag(false);
    setNewTagInput('');
    setRating(trip.completion?.overall_rating ?? 5);
    setMoodTag(trip.completion?.mood_tag || 'Trọn vẹn');
    setReflectionNote(trip.completion?.reflection_note || '');
    setHighlightId(trip.completion?.highlight_item_id || null);
  }

  useEffect(() => {
    if (!sessionKey || !trip) return;
    let active = true;
    fetchCompletionPreviewV3(trip.trip_id)
      .then(data => {
        if (!active) return;
        setPreviewData(data);
        setError('');
        if (!trip.completion?.highlight_item_id && data.visited_choices.length > 0) {
          setHighlightId(data.visited_choices[0].item_id);
        }
      })
      .catch(e => {
        if (!active) return;
        setError(e instanceof Error ? e.message : 'Không tải được tóm tắt chuyến đi.');
      })
      .finally(() => {
        if (active) setPreviewLoadedKey(sessionKey);
      });
    return () => {
      active = false;
    };
  }, [sessionKey, trip]);

  const moodTagBundle = useMemo(
    () => mergeUserMoodTags(profile?.custom_mood_tags, moodTag),
    [profile?.custom_mood_tags, moodTag]
  );

  const customTagLowSet = useMemo(
    () => new Set(moodTagBundle.custom.map(t => t.toLowerCase())),
    [moodTagBundle.custom]
  );

  async function handleAddCustomTag() {
    const clean = normalizeCustomMoodTag(newTagInput);
    if (!clean) return;
    setMoodTag(clean);
    setNewTagInput('');
    setAddingTag(false);

    const existing = profile?.custom_mood_tags ?? [];
    if (existing.some(t => t.toLowerCase() === clean.toLowerCase())) return;
    const updatedList = [clean, ...existing].slice(0, 20);
    setSavingTag(true);
    try {
      const updatedProf = await updateProfileV3({ custom_mood_tags: updatedList });
      setProfile(updatedProf);
    } catch {
      // Tag still selected locally and will also persist on trip completion
    } finally {
      setSavingTag(false);
    }
  }

  async function handleRemoveCustomTag(tagToRemove: string) {
    const existing = profile?.custom_mood_tags ?? [];
    const nextList = existing.filter(t => t.toLowerCase() !== tagToRemove.toLowerCase());
    if (moodTag.toLowerCase() === tagToRemove.toLowerCase()) {
      setMoodTag('Trọn vẹn');
    }
    try {
      const updatedProf = await updateProfileV3({ custom_mood_tags: nextList });
      setProfile(updatedProf);
    } catch {
      // ignore transient errors
    }
  }

  async function handleFinalizeTrip() {
    if (!trip) return;
    setSubmitting(true);
    setError('');
    try {
      const res = await completeTripV3(trip.trip_id, {
        overall_rating: rating,
        mood_tag: moodTag,
        highlight_item_id: highlightId,
        reflection_note: reflectionNote.trim(),
        generate_ai_memoir: true,
      });
      setResult({
        completion: res.completion,
        stamp: res.stamp,
        newlyUnlocked: res.newly_unlocked,
        tierUpgraded: res.tier_upgraded,
      });
      onCompleted(res.trip);
      setStep(3);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Chưa thể chốt chuyến đi lúc này.');
    } finally {
      setSubmitting(false);
    }
  }

  if (!trip) return null;

  const preview = previewData?.preview ?? null;
  const activeTier = result?.completion.verification_tier ?? preview?.verification_tier ?? 'SELF_LOGGED';
  const tierMeta = getVerificationTierMeta(activeTier);
  const allAwardEvents = [
    ...(result?.newlyUnlocked ?? []),
    ...(result?.tierUpgraded ?? []),
  ];

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={[styles.backdrop, { backgroundColor: theme.scrim }]}>
        <View style={[styles.sheet, { backgroundColor: theme.surface, borderColor: theme.border }]}>
          {/* Header */}
          <View style={[styles.header, { borderBottomColor: theme.border }]}>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={[styles.kicker, { color: theme.primary }]}>
                HOÀN THÀNH CHUYẾN ĐI · {step}/3
              </Text>
              <Text numberOfLines={1} style={[styles.title, { color: theme.ink }]}>
                {step === 1
                  ? 'Nhìn lại Hành trình'
                  : step === 2
                    ? 'Lưu giữ Cảm xúc'
                    : 'Đã Lưu vào Nhật ký'}
              </Text>
            </View>
            <Pressable
              onPress={onClose}
              style={[styles.closeBtn, { backgroundColor: theme.bg, borderColor: theme.border }]}
              accessibilityRole="button"
              accessibilityLabel="Đóng"
            >
              <AppIcon name="close" size={16} color={theme.ink} weight="bold" />
            </Pressable>
          </View>

          {/* Progress Step Bar */}
          <View style={styles.stepDots}>
            {[1, 2, 3].map(n => (
              <View
                key={n}
                style={[
                  styles.stepBar,
                  { backgroundColor: n <= step ? theme.primary : theme.border },
                ]}
              />
            ))}
          </View>

          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.body}>
            {loadingPreview && (
              <View style={styles.loadingWrap}>
                <ActivityIndicator size="large" color={theme.primary} />
                <Text style={[styles.loadingText, { color: theme.muted }]}>
                  Đang tổng hợp hành trình của bạn...
                </Text>
              </View>
            )}

            {!!error && (
              <View
                style={[
                  styles.errorCard,
                  { backgroundColor: theme.dangerSoft, borderColor: theme.dangerBorder },
                ]}
              >
                <Text style={[styles.errorText, { color: theme.danger }]}>{error}</Text>
              </View>
            )}

            {/* ==================== STEP 1: CLEAN EDITORIAL SUMMARY ==================== */}
            {!loadingPreview && step === 1 && preview && (
              <Animated.View entering={FadeIn.duration(200)} style={styles.stepContent}>
                <View style={[styles.heroSummary, { backgroundColor: theme.bg, borderColor: theme.border }]}>
                  <View style={styles.heroTopRow}>
                    <View style={{ flex: 1, gap: 4 }}>
                      <Text style={[styles.heroDest, { color: theme.primary }]}>
                        {trip.destination_name}
                      </Text>
                      <Text numberOfLines={2} style={[styles.heroTripTitle, { color: theme.ink }]}>
                        {trip.title}
                      </Text>
                      <Text style={[styles.heroDates, { color: theme.muted }]}>
                        {trip.days.length} ngày · {trip.start_date} → {trip.end_date}
                      </Text>
                    </View>
                    {previewData?.stamp_preview && (
                      <PassportStampSvg
                        code={previewData.stamp_preview.destination_code}
                        destinationName={trip.destination_name}
                        tier={activeTier}
                        shape={previewData.stamp_preview.shape}
                        motif={previewData.stamp_preview.motif}
                        accent={previewData.stamp_preview.accent}
                        size={74}
                      />
                    )}
                  </View>

                  <View style={styles.metricsRow}>
                    <View style={[styles.metricTile, { backgroundColor: theme.surface, borderColor: theme.border }]}>
                      <Text style={[styles.metricLabel, { color: theme.muted }]}>Điểm đã ghé</Text>
                      <Text style={[styles.metricVal, { color: theme.ink }]}>
                        {preview.visited_stops_count}/{preview.total_meaningful_stops}
                      </Text>
                    </View>
                    <View style={[styles.metricTile, { backgroundColor: theme.surface, borderColor: theme.border }]}>
                      <Text style={[styles.metricLabel, { color: theme.muted }]}>Quãng đường</Text>
                      <Text style={[styles.metricVal, { color: theme.ink }]}>
                        {preview.verified_distance_km > 0 ? `${preview.verified_distance_km} km` : '—'}
                      </Text>
                    </View>
                    <View style={[styles.metricTile, { backgroundColor: theme.surface, borderColor: theme.border }]}>
                      <Text style={[styles.metricLabel, { color: theme.muted }]}>Thực chi</Text>
                      <Text style={[styles.metricVal, { color: theme.ink }]}>
                        {preview.actual_spent_vnd > 0
                          ? formatCompactVnd(preview.actual_spent_vnd)
                          : 'Chưa ghi'}
                      </Text>
                    </View>
                  </View>
                </View>

                {/* Single Calm Status Note — Zero Technical Thresholds or Anti-Cheat Jargon */}
                <View
                  style={[
                    styles.statusNoteCard,
                    { backgroundColor: tierMeta.softBg, borderColor: tierMeta.border },
                  ]}
                >
                  <View style={[styles.statusIconWrap, { backgroundColor: `${tierMeta.accent}18` }]}>
                    <AppIcon
                      name={activeTier === 'VERIFIED' ? 'shield' : 'book'}
                      size={18}
                      color={tierMeta.accent}
                      weight="fill"
                    />
                  </View>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={[styles.statusNoteTitle, { color: tierMeta.accent }]}>
                      {tierMeta.title}
                    </Text>
                    <Text style={[styles.statusNoteSub, { color: theme.inkSecondary }]}>
                      {tierMeta.subtitle}
                    </Text>
                  </View>
                </View>
              </Animated.View>
            )}

            {/* ==================== STEP 2: REFLECTION & PER-USER CUSTOM TAGS ==================== */}
            {!loadingPreview && step === 2 && (
              <Animated.View entering={FadeIn.duration(200)} style={styles.stepContent}>
                <View style={styles.fieldBlock}>
                  <Text style={[styles.sectionLabel, { color: theme.ink }]}>
                    Bạn đánh giá chuyến đi này thế nào?
                  </Text>
                  <View style={styles.starsRow}>
                    {[1, 2, 3, 4, 5].map(n => (
                      <SpringPressable
                        key={n}
                        variant="chip"
                        onPress={() => setRating(n)}
                        accessibilityLabel={`${n} sao`}
                        style={[
                          styles.starBtn,
                          {
                            backgroundColor: n <= rating ? '#FEF9C3' : theme.bg,
                            borderColor: n <= rating ? '#EAB308' : theme.border,
                          },
                        ]}
                      >
                        <AppIcon
                          name="star"
                          size={22}
                          color={n <= rating ? '#CA8A04' : theme.muted}
                          weight={n <= rating ? 'fill' : 'regular'}
                        />
                      </SpringPressable>
                    ))}
                  </View>
                </View>

                {/* Compact Per-User Custom Mood Tags Rail */}
                <View style={styles.fieldBlock}>
                  <View style={styles.labelHeaderRow}>
                    <Text style={[styles.sectionLabel, { color: theme.ink }]}>Cảm xúc đọng lại</Text>
                    <Pressable
                      onPress={() => setAddingTag(v => !v)}
                      accessibilityRole="button"
                      style={styles.addTagToggleBtn}
                    >
                      <AppIcon
                        name={addingTag ? 'close' : 'plus'}
                        size={12}
                        color={theme.primary}
                        weight="bold"
                      />
                      <Text style={[styles.addTagToggleText, { color: theme.primary }]}>
                        {addingTag ? 'Đóng' : 'Thêm thẻ'}
                      </Text>
                    </Pressable>
                  </View>

                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={styles.horizontalRail}
                  >
                    {moodTagBundle.all.map(tag => {
                      const active = moodTag.toLowerCase() === tag.toLowerCase();
                      const isCustom = customTagLowSet.has(tag.toLowerCase());
                      return (
                        <Pressable
                          key={tag}
                          onPress={() => setMoodTag(tag)}
                          accessibilityRole="button"
                          accessibilityState={{ selected: active }}
                          style={[
                            styles.railChip,
                            {
                              backgroundColor: active ? theme.primary : theme.bg,
                              borderColor: active ? theme.primary : theme.border,
                            },
                          ]}
                        >
                          <Text
                            numberOfLines={1}
                            style={[
                              styles.railChipText,
                              { color: active ? '#FFFFFF' : theme.inkSecondary },
                            ]}
                          >
                            {tag}
                          </Text>
                          {isCustom && active && (
                            <Pressable
                              onPress={() => void handleRemoveCustomTag(tag)}
                              hitSlop={6}
                              accessibilityRole="button"
                              accessibilityLabel={`Xóa thẻ ${tag}`}
                              style={styles.chipRemoveBtn}
                            >
                              <AppIcon name="close" size={11} color="#FFFFFF" weight="bold" />
                            </Pressable>
                          )}
                        </Pressable>
                      );
                    })}
                  </ScrollView>

                  {addingTag && (
                    <Animated.View entering={FadeIn.duration(160)} style={styles.customTagInputRow}>
                      <TextInput
                        value={newTagInput}
                        onChangeText={setNewTagInput}
                        onSubmitEditing={() => void handleAddCustomTag()}
                        placeholder="VD: Chữa lành, Mưa lãng mạn..."
                        placeholderTextColor={theme.muted}
                        maxLength={28}
                        autoFocus
                        style={[
                          styles.customTagInput,
                          { backgroundColor: theme.bg, borderColor: theme.primaryBorder, color: theme.ink },
                        ]}
                      />
                      <Pressable
                        onPress={() => void handleAddCustomTag()}
                        disabled={savingTag || !normalizeCustomMoodTag(newTagInput)}
                        style={[
                          styles.customTagSaveBtn,
                          {
                            backgroundColor: theme.primary,
                            opacity: savingTag || !normalizeCustomMoodTag(newTagInput) ? 0.55 : 1,
                          },
                        ]}
                      >
                        <Text style={styles.customTagSaveText}>Lưu</Text>
                      </Pressable>
                    </Animated.View>
                  )}
                </View>

                {(previewData?.visited_choices?.length ?? 0) > 0 && (
                  <View style={styles.fieldBlock}>
                    <Text style={[styles.sectionLabel, { color: theme.ink }]}>
                      Điểm dừng ấn tượng nhất
                    </Text>
                    <ScrollView
                      horizontal
                      showsHorizontalScrollIndicator={false}
                      contentContainerStyle={styles.horizontalRail}
                    >
                      {previewData!.visited_choices.slice(0, 12).map(ch => {
                        const active = highlightId === ch.item_id;
                        return (
                          <Pressable
                            key={ch.item_id}
                            onPress={() => setHighlightId(ch.item_id)}
                            style={[
                              styles.railChip,
                              {
                                backgroundColor: active ? theme.primarySoft : theme.bg,
                                borderColor: active ? theme.primary : theme.border,
                              },
                            ]}
                          >
                            <Text
                              numberOfLines={1}
                              style={[
                                styles.railChipText,
                                { color: active ? theme.primary : theme.inkSecondary },
                              ]}
                            >
                              {ch.title}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </ScrollView>
                  </View>
                )}

                <View style={styles.fieldBlock}>
                  <Text style={[styles.sectionLabel, { color: theme.ink }]}>
                    Ghi chú kỷ niệm (tùy chọn)
                  </Text>
                  <TextInput
                    value={reflectionNote}
                    onChangeText={setReflectionNote}
                    multiline
                    numberOfLines={3}
                    maxLength={800}
                    placeholder="Điều gì khiến bạn nhớ nhất ở chuyến đi này?"
                    placeholderTextColor={theme.muted}
                    style={[
                      styles.textArea,
                      { backgroundColor: theme.bg, borderColor: theme.border, color: theme.ink },
                    ]}
                  />
                </View>
              </Animated.View>
            )}

            {/* ==================== STEP 3: STAMP DROP & UNLOCKED AWARDS ==================== */}
            {step === 3 && result && (
              <View style={styles.ceremonyWrap}>
                <Animated.View entering={ZoomIn.springify().damping(14)} style={styles.stampDropBox}>
                  <PassportStampSvg
                    code={
                      result.stamp?.destination_code ||
                      previewData?.stamp_preview.destination_code ||
                      'TRV'
                    }
                    destinationName={trip.destination_name}
                    dateText={result.completion.completed_at}
                    tier={result.completion.verification_tier}
                    shape={result.stamp?.shape || previewData?.stamp_preview.shape || 'CIRCLE'}
                    motif={result.stamp?.motif || previewData?.stamp_preview.motif || 'COMPASS'}
                    accent={result.stamp?.accent || previewData?.stamp_preview.accent || '#08519C'}
                    tripsCount={result.stamp?.completed_trips_count || 1}
                    size={132}
                  />
                </Animated.View>

                <View
                  style={[
                    styles.sealBadge,
                    { backgroundColor: tierMeta.softBg, borderColor: tierMeta.border },
                  ]}
                >
                  <Text style={[styles.sealBadgeText, { color: tierMeta.accent }]}>
                    {tierMeta.shortBadge}
                  </Text>
                </View>

                <Text style={[styles.personaHeadline, { color: theme.ink }]}>
                  {result.completion.persona_title_vi}
                </Text>

                {!!result.completion.ai_recap_vi && (
                  <View style={[styles.memoirBox, { backgroundColor: theme.bg, borderColor: theme.border }]}>
                    <Text style={[styles.memoirQuote, { color: theme.inkSecondary }]}>
                      “{result.completion.ai_recap_vi}”
                    </Text>
                  </View>
                )}

                {allAwardEvents.length > 0 && (
                  <View style={styles.awardsBlock}>
                    <Text style={[styles.sectionLabel, { color: theme.ink }]}>
                      Thành tựu vừa mở khóa ({allAwardEvents.length})
                    </Text>
                    {allAwardEvents.map(a => {
                      const tMeta = getAchievementTierMeta(a.tier);
                      return (
                        <View
                          key={a.achievement_id}
                          style={[
                            styles.awardRow,
                            { backgroundColor: theme.bg, borderColor: tMeta.border },
                          ]}
                        >
                          <AchievementCrestSvg tier={a.tier} icon={a.icon} size={46} />
                          <View style={{ flex: 1, gap: 2 }}>
                            <Text style={[styles.awardTitle, { color: theme.ink }]}>
                              {a.title_vi}
                            </Text>
                            <Text style={[styles.awardSub, { color: tMeta.accent }]}>
                              Hạng {tMeta.label} · {a.progress_value} {a.unit_vi}
                            </Text>
                          </View>
                        </View>
                      );
                    })}
                  </View>
                )}
              </View>
            )}
          </ScrollView>

          {/* Footer Navigation */}
          <View style={[styles.footer, { borderTopColor: theme.border }]}>
            {step === 1 && (
              <>
                <Pressable
                  onPress={onClose}
                  style={[styles.secondaryBtn, { borderColor: theme.border, backgroundColor: theme.bg }]}
                >
                  <Text style={[styles.secondaryBtnText, { color: theme.inkSecondary }]}>Để sau</Text>
                </Pressable>
                <SpringPressable
                  variant="button"
                  onPress={() => setStep(2)}
                  disabled={loadingPreview || !preview}
                  style={[styles.primaryBtn, { backgroundColor: theme.primary }]}
                >
                  <Text style={styles.primaryBtnText}>Tiếp tục</Text>
                  <AppIcon name="arrowRight" size={15} color="#FFFFFF" weight="bold" />
                </SpringPressable>
              </>
            )}

            {step === 2 && (
              <>
                <Pressable
                  onPress={() => setStep(1)}
                  disabled={submitting}
                  style={[styles.secondaryBtn, { borderColor: theme.border, backgroundColor: theme.bg }]}
                >
                  <Text style={[styles.secondaryBtnText, { color: theme.inkSecondary }]}>Quay lại</Text>
                </Pressable>
                <SpringPressable
                  variant="button"
                  onPress={() => void handleFinalizeTrip()}
                  disabled={submitting}
                  loading={submitting}
                  style={[styles.primaryBtn, { backgroundColor: theme.primary }]}
                >
                  {submitting ? (
                    <ActivityIndicator size="small" color="#FFFFFF" />
                  ) : (
                    <>
                      <AppIcon name="medal" size={16} color="#FFFFFF" weight="fill" />
                      <Text style={styles.primaryBtnText}>Hoàn thành & Lưu kỷ niệm</Text>
                    </>
                  )}
                </SpringPressable>
              </>
            )}

            {step === 3 && (
              <>
                <Pressable
                  onPress={() => {
                    onClose();
                    router.push('/passport' as never);
                  }}
                  style={[styles.secondaryBtn, { borderColor: theme.border, backgroundColor: theme.bg }]}
                >
                  <Text style={[styles.secondaryBtnText, { color: theme.primary }]}>Nhật ký</Text>
                </Pressable>
                <Pressable
                  onPress={() => {
                    onClose();
                    router.push(`/trip-recap/${trip.trip_id}` as never);
                  }}
                  style={[styles.primaryBtn, { backgroundColor: theme.primary }]}
                >
                  <AppIcon name="book" size={16} color="#FFFFFF" weight="fill" />
                  <Text style={styles.primaryBtnText}>Xem Nhật ký Chuyến đi</Text>
                </Pressable>
              </>
            )}
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing.md,
  },
  sheet: {
    width: '100%',
    maxWidth: 560,
    maxHeight: '90%',
    borderTopLeftRadius: surfaceMetrics.sheetRadius,
    borderTopRightRadius: surfaceMetrics.sheetRadius,
    borderBottomLeftRadius: surfaceMetrics.sheetRadius,
    borderBottomRightRadius: surfaceMetrics.sheetRadius,
    borderWidth: 1,
    overflow: 'hidden',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    padding: spacing.md,
    borderBottomWidth: 1,
  },
  kicker: {
    fontFamily: fonts.sansBold,
    fontSize: 10,
    letterSpacing: 1.1,
  },
  title: {
    fontFamily: fonts.sansBold,
    fontSize: 17,
  },
  closeBtn: {
    width: surfaceMetrics.closeBtnSize,
    height: surfaceMetrics.closeBtnSize,
    borderRadius: surfaceMetrics.controlRadius,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepDots: {
    flexDirection: 'row',
    gap: 6,
    paddingHorizontal: spacing.md,
    paddingTop: 10,
  },
  stepBar: {
    flex: 1,
    height: 4,
    borderRadius: radius.pill,
  },
  body: {
    padding: spacing.md,
    gap: spacing.md,
  },
  loadingWrap: {
    alignItems: 'center',
    paddingVertical: spacing.xl,
    gap: spacing.sm,
  },
  loadingText: {
    fontFamily: fonts.sansMedium,
    fontSize: 13,
  },
  errorCard: {
    borderRadius: surfaceMetrics.controlRadius,
    borderWidth: 1,
    padding: spacing.sm,
  },
  errorText: {
    fontFamily: fonts.sansMedium,
    fontSize: 12,
  },
  stepContent: {
    gap: spacing.md,
  },
  heroSummary: {
    borderRadius: surfaceMetrics.cardRadius,
    borderWidth: 1,
    padding: spacing.md,
    gap: spacing.md,
  },
  heroTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  heroDest: {
    fontFamily: fonts.sansBold,
    fontSize: 11,
    textTransform: 'uppercase',
    letterSpacing: 0.9,
  },
  heroTripTitle: {
    fontFamily: fonts.sansExtraBold,
    fontSize: 18,
    lineHeight: 23,
  },
  heroDates: {
    fontFamily: fonts.sansMedium,
    fontSize: 12.5,
  },
  metricsRow: {
    flexDirection: 'row',
    gap: 8,
  },
  metricTile: {
    flex: 1,
    borderRadius: surfaceMetrics.tileRadius,
    borderWidth: 1,
    paddingVertical: 10,
    paddingHorizontal: 10,
    gap: 3,
  },
  metricLabel: {
    fontFamily: fonts.sansMedium,
    fontSize: 11,
  },
  metricVal: {
    fontFamily: fonts.sansExtraBold,
    fontSize: 15,
  },
  statusNoteCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderRadius: surfaceMetrics.cardRadius,
    borderWidth: 1,
    padding: 14,
  },
  statusIconWrap: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
  statusNoteTitle: {
    fontFamily: fonts.sansBold,
    fontSize: 14,
  },
  statusNoteSub: {
    fontFamily: fonts.sans,
    fontSize: 12.5,
    lineHeight: 18,
  },
  fieldBlock: {
    gap: 8,
  },
  labelHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  sectionLabel: {
    fontFamily: fonts.sansBold,
    fontSize: 13.5,
  },
  addTagToggleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 4,
    paddingHorizontal: 6,
  },
  addTagToggleText: {
    fontFamily: fonts.sansBold,
    fontSize: 12.5,
  },
  starsRow: {
    flexDirection: 'row',
    gap: 10,
  },
  starBtn: {
    width: 46,
    height: 46,
    borderRadius: surfaceMetrics.controlRadius,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  horizontalRail: {
    gap: 8,
    paddingVertical: 1,
  },
  railChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 13,
    height: surfaceMetrics.chipHeight,
    borderRadius: radius.pill,
    borderWidth: 1,
  },
  railChipText: {
    fontFamily: fonts.sansSemiBold,
    fontSize: 12.5,
  },
  chipRemoveBtn: {
    width: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: 'rgba(255,255,255,0.24)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  customTagInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 2,
  },
  customTagInput: {
    flex: 1,
    height: 40,
    borderRadius: surfaceMetrics.controlRadius,
    borderWidth: 1,
    paddingHorizontal: 12,
    fontFamily: fonts.sans,
    fontSize: 13,
  },
  customTagSaveBtn: {
    height: 40,
    paddingHorizontal: 16,
    borderRadius: surfaceMetrics.controlRadius,
    alignItems: 'center',
    justifyContent: 'center',
  },
  customTagSaveText: {
    fontFamily: fonts.sansBold,
    fontSize: 13,
    color: '#FFFFFF',
  },
  textArea: {
    borderWidth: 1,
    borderRadius: surfaceMetrics.controlRadius,
    padding: 12,
    minHeight: 84,
    textAlignVertical: 'top',
    fontFamily: fonts.sans,
    fontSize: 13.5,
  },
  ceremonyWrap: {
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.xs,
  },
  stampDropBox: {
    paddingVertical: 4,
  },
  sealBadge: {
    paddingHorizontal: 14,
    paddingVertical: 5,
    borderRadius: radius.pill,
    borderWidth: 1,
  },
  sealBadgeText: {
    fontFamily: fonts.sansBold,
    fontSize: 12,
  },
  personaHeadline: {
    fontFamily: fonts.sansExtraBold,
    fontSize: 20,
    textAlign: 'center',
  },
  memoirBox: {
    width: '100%',
    borderRadius: surfaceMetrics.cardRadius,
    borderWidth: 1,
    padding: spacing.md,
  },
  memoirQuote: {
    fontFamily: fonts.sans,
    fontSize: 13.5,
    lineHeight: 21,
  },
  awardsBlock: {
    width: '100%',
    gap: 8,
  },
  awardRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    padding: 10,
    borderRadius: surfaceMetrics.cardRadius,
    borderWidth: 1,
  },
  awardTitle: {
    fontFamily: fonts.sansBold,
    fontSize: 13.5,
  },
  awardSub: {
    fontFamily: fonts.sansSemiBold,
    fontSize: 11.5,
  },
  footer: {
    flexDirection: 'row',
    gap: spacing.sm,
    padding: spacing.md,
    borderTopWidth: 1,
  },
  secondaryBtn: {
    paddingHorizontal: 16,
    height: surfaceMetrics.inputHeight,
    borderRadius: surfaceMetrics.controlRadius,
    borderWidth: 1,
    justifyContent: 'center',
  },
  secondaryBtnText: {
    fontFamily: fonts.sansSemiBold,
    fontSize: 13,
  },
  primaryBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    height: surfaceMetrics.inputHeight,
    borderRadius: surfaceMetrics.controlRadius,
  },
  primaryBtnText: {
    fontFamily: fonts.sansBold,
    fontSize: 14,
    color: '#FFFFFF',
  },
});
