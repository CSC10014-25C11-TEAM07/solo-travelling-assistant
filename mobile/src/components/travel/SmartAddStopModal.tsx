import { Image } from 'expo-image';
import { useEffect, useMemo, useState } from 'react';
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

import { AppIcon } from '@/components/ui/AppIcon';
import { ActionButton } from '@/components/ui/travel-primitives';
import { resolveAssetUrl } from '@/features/plan/api';
import { useTravel } from '@/features/travel/context';
import {
  addItemToDayV3,
  explorePlacesV3,
  formatCompactVnd,
  previewAddItemToDayV3,
  type AddItemPreviewV3,
  type PlaceV3,
  type TripDetailV3,
} from '@/services/travel-api';
import { useAppTheme } from '@/theme/ThemeProvider';
import { fonts, getCategoryMeta, spacing, surfaceMetrics, type AppIconName } from '@/theme/highland';
import { optimizePreviewImageUrl } from '@/utils/image-url';
import {
  ADD_TIME_PRESETS,
  inspectDayContext,
  isValidHhmm,
  rankSuggestionsForDay,
} from '@/utils/smart-add-stop';

type AddStopFilterTab = 'SUGGESTED' | 'SAVED' | 'FOOD' | 'CAFE' | 'SIGHTSEEING' | 'MANUAL';

const FILTER_TABS: { id: AddStopFilterTab; label: string; icon: AppIconName }[] = [
  { id: 'SUGGESTED', label: 'Gợi ý hợp ngày', icon: 'sparkle' },
  { id: 'SAVED', label: 'Đã lưu', icon: 'heart' },
  { id: 'FOOD', label: 'Ẩm thực', icon: 'food' },
  { id: 'CAFE', label: 'Cà phê', icon: 'coffee' },
  { id: 'SIGHTSEEING', label: 'Tham quan', icon: 'camera' },
  { id: 'MANUAL', label: 'Tự nhập tay', icon: 'pencil' },
];

export function SmartAddStopModal({
  visible,
  trip,
  initialDayNumber,
  onClose,
  onAdded,
}: {
  visible: boolean;
  trip: TripDetailV3 | null;
  initialDayNumber: number;
  onClose: () => void;
  onAdded: (updatedTrip: TripDetailV3, targetDayNumber: number, message: string) => void;
}) {
  const { theme } = useAppTheme();
  const { savedPlaces } = useTravel();
  const catMap = getCategoryMeta(theme);

  const [targetDayNumber, setTargetDayNumber] = useState(initialDayNumber);
  const [activeTab, setActiveTab] = useState<AddStopFilterTab>('SUGGESTED');
  const [query, setQuery] = useState('');
  const [catalogPlaces, setCatalogPlaces] = useState<PlaceV3[]>([]);
  const [loadingList, setLoadingList] = useState(false);

  // Selected catalog place OR manual activity draft
  const [selectedPlace, setSelectedPlace] = useState<PlaceV3 | null>(null);
  const [manualTitle, setManualTitle] = useState('');
  const [manualDuration, setManualDuration] = useState('60');
  const [manualCost, setManualCost] = useState('');
  const [manualNote, setManualNote] = useState('');

  // Time selection & live AI tradeoff preview
  const [timeChoice, setTimeChoice] = useState<string>('AUTO');
  const [customTimeText, setCustomTimeText] = useState('');
  const [previewEntry, setPreviewEntry] = useState<{ key: string; data: AddItemPreviewV3 | null } | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const [prevVisible, setPrevVisible] = useState(false);
  if (visible !== prevVisible) {
    setPrevVisible(visible);
    if (visible) {
      setTargetDayNumber(initialDayNumber);
      setActiveTab('SUGGESTED');
      setQuery('');
      setSelectedPlace(null);
      setManualTitle('');
      setManualDuration('60');
      setManualCost('');
      setManualNote('');
      setTimeChoice('AUTO');
      setCustomTimeText('');
      setPreviewEntry(null);
      setError('');
    }
  }

  const currentDay = useMemo(
    () => trip?.days.find(d => d.day_number === targetDayNumber) ?? trip?.days[0] ?? null,
    [trip, targetDayNumber]
  );

  const existingTripPlaceIds = useMemo(() => {
    const ids = new Set<string>();
    for (const d of trip?.days || []) {
      for (const it of d.items) {
        if (it.place_id && it.status !== 'SKIPPED') ids.add(it.place_id);
      }
    }
    return ids;
  }, [trip]);

  const dayContext = useMemo(() => {
    const fallback = trip
      ? { lat: trip.stay?.lat ?? trip.destination_lat, lng: trip.stay?.lng ?? trip.destination_lng }
      : null;
    return inspectDayContext(currentDay?.items || [], fallback);
  }, [currentDay, trip]);

  // Fetch places in-place for the trip's destination
  useEffect(() => {
    if (!visible || !trip || activeTab === 'MANUAL' || activeTab === 'SAVED') return;
    let cancelled = false;
    const trimmed = query.trim();
    const timer = setTimeout(() => {
      setLoadingList(true);
      const apiCat =
        activeTab === 'FOOD' || activeTab === 'CAFE' || activeTab === 'SIGHTSEEING'
          ? activeTab
          : undefined;
      explorePlacesV3({
        destination_id: trip.destination_id,
        category: apiCat,
        q: trimmed || undefined,
        lat: dayContext.anchorLat ?? trip.destination_lat,
        lng: dayContext.anchorLng ?? trip.destination_lng,
        sort: trimmed ? 'recommended' : 'rating',
        limit: 80,
      })
        .then(res => {
          if (!cancelled) {
            setCatalogPlaces(
              res.places.filter(
                p => p.category !== 'STAY' && p.category !== 'UTILITY' && p.category !== 'EN_ROUTE_REST'
              )
            );
          }
        })
        .catch(() => {
          if (!cancelled) setCatalogPlaces([]);
        })
        .finally(() => {
          if (!cancelled) setLoadingList(false);
        });
    }, trimmed ? 220 : 0);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [
    visible,
    trip,
    activeTab,
    query,
    dayContext.anchorLat,
    dayContext.anchorLng,
  ]);

  const displayedPlaces = useMemo<(PlaceV3 & { _distKm?: number })[]>(() => {
    if (activeTab === 'SAVED') {
      const destId = (trip?.destination_id || '').toLowerCase();
      const qLow = query.trim().toLowerCase();
      const filtered = savedPlaces
        .map(row => row.place)
        .filter((p): p is PlaceV3 => Boolean(p))
        .filter(p => {
          if (p.category === 'STAY') return false;
          if (destId && p.destination_id && p.destination_id.toLowerCase() !== destId) return false;
          if (qLow && !p.name.toLowerCase().includes(qLow) && !(p.address || '').toLowerCase().includes(qLow)) {
            return false;
          }
          return true;
        });
      return rankSuggestionsForDay<PlaceV3>({
        candidates: filtered,
        dayContext,
        existingTripPlaceIds: new Set(),
        limit: 24,
      });
    }
    if (activeTab === 'SUGGESTED' && !query.trim()) {
      return rankSuggestionsForDay<PlaceV3>({
        candidates: catalogPlaces,
        dayContext,
        existingTripPlaceIds,
        limit: 20,
      });
    }
    return rankSuggestionsForDay<PlaceV3>({
      candidates: catalogPlaces,
      dayContext,
      existingTripPlaceIds: query.trim() ? new Set() : existingTripPlaceIds,
      limit: 24,
    });
  }, [activeTab, catalogPlaces, dayContext, existingTripPlaceIds, query, savedPlaces, trip?.destination_id]);

  const effectiveStartTime =
    timeChoice === 'AUTO'
      ? undefined
      : timeChoice === 'CUSTOM'
        ? (isValidHhmm(customTimeText) ? customTimeText.trim() : undefined)
        : timeChoice;

  const parsedManualDur = Math.max(15, Number(manualDuration) || 60);
  const parsedManualCost = Number(manualCost.replace(/[^\d]/g, '')) || 0;
  const isManualMode = activeTab === 'MANUAL';
  const hasPreviewTarget = isManualMode ? manualTitle.trim().length >= 2 : Boolean(selectedPlace);

  const canFetchPreview =
    Boolean(visible && trip && hasPreviewTarget) &&
    !(timeChoice === 'CUSTOM' && customTimeText.trim().length > 0 && !isValidHhmm(customTimeText));
  const previewKey = canFetchPreview
    ? `${trip!.trip_id}|${targetDayNumber}|${isManualMode ? `M:${manualTitle.trim()}:${parsedManualDur}:${parsedManualCost}` : selectedPlace!.place_id}|${effectiveStartTime || 'AUTO'}|${manualNote.trim()}`
    : '';
  const preview = previewKey && previewEntry?.key === previewKey ? previewEntry.data : null;
  const previewLoading = Boolean(previewKey && previewEntry?.key !== previewKey);

  // Live AI Tradeoff Preview whenever target place, day, or time changes
  useEffect(() => {
    if (!canFetchPreview || !trip || !previewKey) {
      return;
    }
    let cancelled = false;
    const timer = setTimeout(() => {
      const payload = isManualMode
        ? {
            title: manualTitle.trim(),
            item_type: 'ACTIVITY' as const,
            start_time: effectiveStartTime,
            duration_minutes: parsedManualDur,
            estimated_cost_vnd: parsedManualCost,
            notes: manualNote.trim(),
          }
        : {
            place_id: selectedPlace!.place_id,
            place_snapshot: selectedPlace!,
            start_time: effectiveStartTime,
            notes: manualNote.trim(),
          };

      previewAddItemToDayV3(trip.trip_id, targetDayNumber, payload)
        .then(res => {
          if (!cancelled) {
            setPreviewEntry({ key: previewKey, data: res });
            setError('');
          }
        })
        .catch(() => {
          if (!cancelled) setPreviewEntry({ key: previewKey, data: null });
        });
    }, 180);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [
    canFetchPreview,
    previewKey,
    trip,
    isManualMode,
    selectedPlace,
    manualTitle,
    parsedManualDur,
    parsedManualCost,
    manualNote,
    targetDayNumber,
    effectiveStartTime,
  ]);

  async function handleConfirmAdd() {
    if (!trip || !hasPreviewTarget) return;
    if (timeChoice === 'CUSTOM' && customTimeText.trim() && !isValidHhmm(customTimeText)) {
      setError('Giờ bắt đầu cần theo định dạng HH:mm (ví dụ 06:00 hoặc 14:30).');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const payload = isManualMode
        ? {
            title: manualTitle.trim(),
            item_type: 'ACTIVITY' as const,
            start_time: effectiveStartTime,
            duration_minutes: parsedManualDur,
            estimated_cost_vnd: parsedManualCost,
            notes: manualNote.trim(),
          }
        : {
            place_id: selectedPlace!.place_id,
            place_snapshot: selectedPlace!,
            start_time: effectiveStartTime,
            notes: manualNote.trim(),
          };
      const res = await addItemToDayV3(trip.trip_id, targetDayNumber, payload);
      const label = isManualMode ? manualTitle.trim() : selectedPlace!.name;
      onAdded(res.trip, targetDayNumber, `Đã thêm «${label}» vào Ngày ${targetDayNumber}.`);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Chưa thể thêm điểm vào lịch trình.');
    } finally {
      setSaving(false);
    }
  }

  if (!trip) return null;

  const isNotFeasible = preview?.status === 'NOT_FEASIBLE';

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={[styles.backdrop, { backgroundColor: theme.scrim }]}>
        <View style={[styles.sheet, { backgroundColor: theme.bg, borderColor: theme.border }]}>
          <View style={[styles.handle, { backgroundColor: theme.borderStrong }]} />

          {/* Header */}
          <View style={styles.header}>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={[styles.title, { color: theme.ink }]}>
                Thêm điểm vào Ngày {targetDayNumber}
              </Text>
              <Text numberOfLines={1} style={[styles.subtitle, { color: theme.primary }]}>
                {dayContext.gapHintLabel}
              </Text>
            </View>
            <Pressable
              onPress={onClose}
              accessibilityRole="button"
              accessibilityLabel="Đóng"
              style={[styles.closeBtn, { backgroundColor: theme.surface, borderColor: theme.border }]}
            >
              <AppIcon name="close" size={18} color={theme.ink} weight="bold" />
            </Pressable>
          </View>

          {/* Non-collapsing Filter / Mode Tabs (prevents vertical squishing on native & web) */}
          <View style={styles.tabBarWrap}>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              style={styles.tabBar}
              contentContainerStyle={styles.tabRow}
            >
              {FILTER_TABS.map(tab => {
                const active = activeTab === tab.id;
                return (
                  <Pressable
                    key={tab.id}
                    onPress={() => {
                      setActiveTab(tab.id);
                      if (tab.id === 'MANUAL') setSelectedPlace(null);
                      setError('');
                    }}
                    style={[
                      styles.tabChip,
                      {
                        backgroundColor: active ? theme.primary : theme.surface,
                        borderColor: active ? theme.primary : theme.border,
                      },
                    ]}
                  >
                    <AppIcon
                      name={tab.icon}
                      size={13}
                      color={active ? theme.onPrimary : theme.primary}
                      weight={active ? 'fill' : 'regular'}
                    />
                    <Text
                      style={[
                        styles.tabChipText,
                        { color: active ? theme.onPrimary : theme.ink },
                      ]}
                    >
                      {tab.label}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>

          {!isManualMode && !selectedPlace && (
            <View style={[styles.searchBox, { backgroundColor: theme.surface, borderColor: theme.borderStrong }]}>
              <AppIcon name="search" size={16} color={theme.primary} weight="bold" />
              <TextInput
                value={query}
                onChangeText={setQuery}
                placeholder={`Tìm quán ăn, cà phê, điểm tham quan tại ${trip.destination_name}...`}
                placeholderTextColor={theme.muted}
                style={[styles.searchInput, { color: theme.ink }]}
              />
              {!!query && (
                <Pressable onPress={() => setQuery('')} hitSlop={6}>
                  <AppIcon name="close" size={15} color={theme.muted} weight="bold" />
                </Pressable>
              )}
            </View>
          )}

          <ScrollView
            style={styles.scrollBody}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={styles.scrollContent}
          >
            {/* STEP 1: Suggestions list (when in place tabs and no place locked yet) */}
            {!isManualMode && !selectedPlace && (
              <>

                {loadingList && displayedPlaces.length === 0 ? (
                  <View style={styles.loadingWrap}>
                    <ActivityIndicator size="small" color={theme.primary} />
                    <Text style={[styles.emptyText, { color: theme.muted }]}>
                      Đang tìm địa điểm phù hợp cho Ngày {targetDayNumber}...
                    </Text>
                  </View>
                ) : displayedPlaces.length === 0 ? (
                  <View style={styles.loadingWrap}>
                    <AppIcon name="compass" size={26} color={theme.muted} />
                    <Text style={[styles.emptyText, { color: theme.muted }]}>
                      {activeTab === 'SAVED'
                        ? `Bạn chưa lưu địa điểm nào tại ${trip.destination_name}.`
                        : 'Không tìm thấy địa điểm khớp từ khóa — bạn có thể chuyển sang tab Tự nhập tay.'}
                    </Text>
                  </View>
                ) : (
                  <View style={{ gap: 8 }}>
                    {displayedPlaces.map(place => {
                      const cMeta = catMap[place.subcategory || place.category] ?? catMap.SIGHTSEEING;
                      const imgUri = optimizePreviewImageUrl(resolveAssetUrl(place.image_url), {
                        variant: 'thumb',
                      });
                      const avgVnd = Math.round(((place.price_min_vnd || 0) + Math.max(place.price_min_vnd || 0, place.price_max_vnd || 0)) / 2);
                      const inTrip = existingTripPlaceIds.has(place.place_id);
                      return (
                        <Pressable
                          key={place.place_id}
                          onPress={() => {
                            setSelectedPlace(place);
                            setTimeChoice('AUTO');
                            setCustomTimeText('');
                            setError('');
                          }}
                          style={[
                            styles.placeRow,
                            { backgroundColor: theme.surface, borderColor: theme.border },
                          ]}
                        >
                          <View style={[styles.thumbWrap, { backgroundColor: cMeta.bg }]}>
                            {imgUri ? (
                              <Image source={{ uri: imgUri }} contentFit="cover" style={StyleSheet.absoluteFill} />
                            ) : (
                              <AppIcon name={cMeta.icon} size={20} color={cMeta.color} weight="fill" />
                            )}
                          </View>
                          <View style={{ flex: 1, gap: 2 }}>
                            <View style={styles.placeTitleRow}>
                              <Text numberOfLines={1} style={[styles.placeName, { color: theme.ink }]}>
                                {place.name}
                              </Text>
                              {inTrip && (
                                <View style={[styles.inTripBadge, { backgroundColor: theme.primarySoft }]}>
                                  <Text style={[styles.inTripBadgeText, { color: theme.primary }]}>Đã có</Text>
                                </View>
                              )}
                            </View>
                            <Text numberOfLines={1} style={[styles.placeMeta, { color: theme.muted }]}>
                              {cMeta.short}
                              {place.opening_hours?.open
                                ? ` · ${place.opening_hours.open}–${place.opening_hours.close}`
                                : ''}
                              {typeof place._distKm === 'number' ? ` · ~${place._distKm} km` : ''}
                            </Text>
                            <View style={styles.placeFootRow}>
                              <Text style={[styles.placeRating, { color: theme.inkSecondary }]}>
                                ★ {Number(place.rating || 4.5).toFixed(1)}
                              </Text>
                              <Text style={[styles.placePrice, { color: theme.primary }]}>
                                {avgVnd > 0 ? `~${formatCompactVnd(avgVnd)}` : 'Miễn phí'}
                              </Text>
                            </View>
                          </View>
                          <View style={[styles.pickArrow, { backgroundColor: theme.primarySoft }]}>
                            <AppIcon name="plus" size={14} color={theme.primary} weight="bold" />
                          </View>
                        </Pressable>
                      );
                    })}
                  </View>
                )}
              </>
            )}

            {/* MANUAL MODE INPUTS */}
            {isManualMode && (
              <View style={{ gap: 10 }}>
                <TextInput
                  value={manualTitle}
                  onChangeText={setManualTitle}
                  placeholder="Tên địa điểm hoặc hoạt động tự do (vd: Mua quà đặc sản)"
                  placeholderTextColor={theme.muted}
                  style={[styles.input, { backgroundColor: theme.surface, borderColor: theme.border, color: theme.ink }]}
                />
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <TextInput
                    value={manualDuration}
                    onChangeText={setManualDuration}
                    keyboardType="numeric"
                    placeholder="Phút (vd: 60)"
                    placeholderTextColor={theme.muted}
                    style={[styles.input, { flex: 1, backgroundColor: theme.surface, borderColor: theme.border, color: theme.ink }]}
                  />
                  <TextInput
                    value={manualCost}
                    onChangeText={setManualCost}
                    keyboardType="numeric"
                    placeholder="Chi phí (VNĐ)"
                    placeholderTextColor={theme.muted}
                    style={[styles.input, { flex: 1.4, backgroundColor: theme.surface, borderColor: theme.border, color: theme.ink }]}
                  />
                </View>
              </View>
            )}

            {/* STEP 2: Selected Place Banner + Time Selector + Live AI Tradeoff Assessment */}
            {selectedPlace && !isManualMode && (
              <View style={[styles.selectedCard, { backgroundColor: theme.surface, borderColor: theme.primaryBorder }]}>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text numberOfLines={1} style={[styles.selectedName, { color: theme.ink }]}>
                    {selectedPlace.name}
                  </Text>
                  <Text numberOfLines={1} style={[styles.placeMeta, { color: theme.muted }]}>
                    {selectedPlace.address}
                    {selectedPlace.opening_hours?.open
                      ? ` · Mở ${selectedPlace.opening_hours.open}–${selectedPlace.opening_hours.close}`
                      : ''}
                  </Text>
                </View>
                <Pressable
                  onPress={() => {
                    setSelectedPlace(null);
                    setPreviewEntry(null);
                    setError('');
                  }}
                  style={[styles.changeBtn, { backgroundColor: theme.primarySoft }]}
                >
                  <Text style={[styles.changeBtnText, { color: theme.primary }]}>Đổi điểm</Text>
                </Pressable>
              </View>
            )}

            {hasPreviewTarget && (
              <>
                <Text style={[styles.sectionLabel, { color: theme.inkSecondary }]}>
                  Khung giờ dự kiến (Ngày {targetDayNumber})
                </Text>
                <View style={styles.timePresetWrap}>
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    style={styles.tabBar}
                    contentContainerStyle={styles.timePresetRow}
                  >
                    {ADD_TIME_PRESETS.map(tp => {
                      const active = timeChoice === tp.id;
                      return (
                        <Pressable
                          key={tp.id}
                          onPress={() => {
                            setTimeChoice(tp.id);
                            setError('');
                          }}
                          style={[
                            styles.timeChip,
                            {
                              backgroundColor: active ? theme.primary : theme.surface,
                              borderColor: active ? theme.primary : theme.border,
                            },
                          ]}
                        >
                          <Text
                            style={[
                              styles.timeChipText,
                              { color: active ? theme.onPrimary : theme.ink },
                            ]}
                          >
                            {tp.label}
                          </Text>
                        </Pressable>
                      );
                    })}
                    <Pressable
                      onPress={() => {
                        setTimeChoice('CUSTOM');
                        if (!customTimeText) setCustomTimeText(preview?.suggested_start_time || '07:00');
                      }}
                      style={[
                        styles.timeChip,
                        {
                          backgroundColor: timeChoice === 'CUSTOM' ? theme.primary : theme.surface,
                          borderColor: timeChoice === 'CUSTOM' ? theme.primary : theme.border,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.timeChipText,
                          { color: timeChoice === 'CUSTOM' ? theme.onPrimary : theme.ink },
                        ]}
                      >
                        Tự nhập giờ
                      </Text>
                    </Pressable>
                  </ScrollView>
                </View>

                {timeChoice === 'CUSTOM' && (
                  <TextInput
                    value={customTimeText}
                    onChangeText={setCustomTimeText}
                    placeholder="Giờ bắt đầu dạng HH:mm (vd: 06:00)"
                    placeholderTextColor={theme.muted}
                    style={[styles.input, { backgroundColor: theme.surface, borderColor: theme.border, color: theme.ink }]}
                  />
                )}

                <TextInput
                  value={manualNote}
                  onChangeText={setManualNote}
                  placeholder="Ghi chú riêng (không bắt buộc)"
                  placeholderTextColor={theme.muted}
                  style={[styles.input, { backgroundColor: theme.surface, borderColor: theme.border, color: theme.ink }]}
                />

                {/* Live AI Tradeoff Verdict Card */}
                <View
                  style={[
                    styles.verdictCard,
                    {
                      backgroundColor:
                        preview?.status === 'NOT_FEASIBLE'
                          ? theme.dangerSoft
                          : preview?.status === 'FEASIBLE_WITH_TRADEOFFS'
                            ? theme.warningSoft
                            : theme.successSoft,
                      borderColor:
                        preview?.status === 'NOT_FEASIBLE'
                          ? theme.dangerBorder
                          : preview?.status === 'FEASIBLE_WITH_TRADEOFFS'
                            ? theme.warningBorder
                            : theme.successBorder,
                    },
                  ]}
                >
                  {previewLoading && !preview ? (
                    <View style={styles.loadingInline}>
                      <ActivityIndicator size="small" color={theme.primary} />
                      <Text style={[styles.verdictExplain, { color: theme.inkSecondary }]}>
                        Trợ lý AI đang phân tích khung giờ, quãng đường và đánh đổi...
                      </Text>
                    </View>
                  ) : preview ? (
                    <>
                      <View style={styles.verdictHead}>
                        <AppIcon
                          name={
                            preview.status === 'NOT_FEASIBLE'
                              ? 'warning'
                              : preview.status === 'FEASIBLE_WITH_TRADEOFFS'
                                ? 'warning'
                                : 'checkCircle'
                          }
                          size={16}
                          color={
                            preview.status === 'NOT_FEASIBLE'
                              ? theme.danger
                              : preview.status === 'FEASIBLE_WITH_TRADEOFFS'
                                ? theme.warning
                                : theme.success
                          }
                          weight="fill"
                        />
                        <Text
                          style={[
                            styles.verdictTitle,
                            {
                              color:
                                preview.status === 'NOT_FEASIBLE'
                                  ? theme.danger
                                  : preview.status === 'FEASIBLE_WITH_TRADEOFFS'
                                    ? theme.warning
                                    : theme.success,
                            },
                          ]}
                        >
                          {preview.verdict_headline}
                        </Text>
                        {previewLoading && <ActivityIndicator size="small" color={theme.primary} />}
                      </View>

                      <Text style={[styles.verdictExplain, { color: theme.ink }]}>
                        {preview.ai_explanation}
                      </Text>

                      {/* Numeric Tradeoff Pills */}
                      {preview.can_add && (
                        <View style={styles.metricRow}>
                          <View style={[styles.metricPill, { backgroundColor: theme.surface, borderColor: theme.border }]}>
                            <AppIcon name="clock" size={12} color={theme.primary} weight="fill" />
                            <Text style={[styles.metricText, { color: theme.ink }]}>
                              {preview.suggested_start_time}–{preview.suggested_end_time}
                            </Text>
                          </View>
                          <View style={[styles.metricPill, { backgroundColor: theme.surface, borderColor: theme.border }]}>
                            <AppIcon name="navigate" size={12} color={theme.primary} weight="fill" />
                            <Text style={[styles.metricText, { color: theme.ink }]}>
                              +{preview.extra_distance_km.toFixed(1)} km (~+{preview.extra_transit_minutes}p)
                            </Text>
                          </View>
                          {preview.estimated_cost_vnd > 0 && (
                            <View style={[styles.metricPill, { backgroundColor: theme.surface, borderColor: theme.border }]}>
                              <AppIcon name="wallet" size={12} color={theme.primary} weight="fill" />
                              <Text style={[styles.metricText, { color: theme.ink }]}>
                                +{formatCompactVnd(preview.estimated_cost_vnd)}
                              </Text>
                            </View>
                          )}
                        </View>
                      )}

                      {/* Specific Tradeoff Bullets */}
                      {preview.tradeoffs.length > 0 && (
                        <View style={{ gap: 4 }}>
                          {preview.tradeoffs.map(tf => (
                            <View key={tf.code} style={styles.tradeoffRow}>
                              <Text style={[styles.tradeoffBullet, { color: theme.warning }]}>•</Text>
                              <Text style={[styles.tradeoffText, { color: theme.inkSecondary }]}>
                                <Text style={{ fontFamily: fonts.sansSemiBold, color: theme.ink }}>
                                  {tf.title}:{' '}
                                </Text>
                                {tf.detail}
                              </Text>
                            </View>
                          ))}
                        </View>
                      )}

                      {/* 1-Tap Quick-Fix Alternatives */}
                      {(preview.alternative_start_time || preview.alternative_day_number) && (
                        <View style={styles.altRow}>
                          {preview.alternative_start_time && (
                            <Pressable
                              onPress={() => {
                                const t = preview.alternative_start_time!;
                                setTimeChoice(ADD_TIME_PRESETS.some(p => p.id === t) ? t : 'CUSTOM');
                                setCustomTimeText(t);
                                setError('');
                              }}
                              style={[styles.altBtn, { backgroundColor: theme.surface, borderColor: theme.primaryBorder }]}
                            >
                              <AppIcon name="clock" size={12} color={theme.primary} weight="bold" />
                              <Text style={[styles.altBtnText, { color: theme.primary }]}>
                                Đổi sang {preview.alternative_start_time}
                              </Text>
                            </Pressable>
                          )}
                          {preview.alternative_day_number && (
                            <Pressable
                              onPress={() => {
                                setTargetDayNumber(preview.alternative_day_number!);
                                setTimeChoice('AUTO');
                                setError('');
                              }}
                              style={[styles.altBtn, { backgroundColor: theme.surface, borderColor: theme.primaryBorder }]}
                            >
                              <AppIcon name="calendar" size={12} color={theme.primary} weight="bold" />
                              <Text style={[styles.altBtnText, { color: theme.primary }]}>
                                Chuyển Ngày {preview.alternative_day_number}
                              </Text>
                            </Pressable>
                          )}
                        </View>
                      )}
                    </>
                  ) : null}
                </View>

                {!!error && (
                  <View style={[styles.errBox, { backgroundColor: theme.dangerSoft, borderColor: theme.dangerBorder }]}>
                    <Text style={[styles.errText, { color: theme.danger }]}>{error}</Text>
                  </View>
                )}

                <ActionButton
                  label={
                    saving
                      ? 'Đang thêm...'
                      : isNotFeasible
                        ? 'Chọn khung giờ hoặc ngày khác'
                        : `Xác nhận thêm vào Ngày ${targetDayNumber}`
                  }
                  icon="plusCircle"
                  loading={saving}
                  disabled={saving || isNotFeasible}
                  onPress={() => void handleConfirmAdd()}
                />
              </>
            )}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  sheet: {
    borderTopLeftRadius: surfaceMetrics.sheetRadius,
    borderTopRightRadius: surfaceMetrics.sheetRadius,
    borderTopWidth: 1,
    maxHeight: '90%',
    paddingHorizontal: spacing.md,
    paddingTop: 10,
    paddingBottom: 24,
    width: '100%',
    maxWidth: 640,
    alignSelf: 'center',
    gap: 10,
  },
  handle: {
    width: 42,
    height: 4,
    borderRadius: 2,
    alignSelf: 'center',
    flexShrink: 0,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flexShrink: 0,
  },
  title: {
    fontSize: 18,
    fontFamily: fonts.sansBold,
  },
  subtitle: {
    fontSize: 12,
    fontFamily: fonts.sansMedium,
  },
  closeBtn: {
    width: surfaceMetrics.closeBtnSize,
    height: surfaceMetrics.closeBtnSize,
    borderRadius: surfaceMetrics.controlRadius,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabBarWrap: {
    flexShrink: 0,
    minHeight: 40,
    justifyContent: 'center',
  },
  tabBar: {
    flexGrow: 0,
    flexShrink: 0,
  },
  tabRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 2,
    paddingRight: 8,
  },
  tabChip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    height: 34,
    paddingHorizontal: 11,
    borderRadius: surfaceMetrics.chipRadius,
    borderWidth: 1,
    flexShrink: 0,
  },
  tabChipText: {
    fontSize: 12.5,
    fontFamily: fonts.sansSemiBold,
  },
  scrollBody: {
    flexShrink: 1,
    flexGrow: 0,
  },
  scrollContent: {
    gap: 10,
    paddingBottom: 8,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: surfaceMetrics.inputHeight,
    borderRadius: surfaceMetrics.controlRadius,
    borderWidth: 1,
    paddingHorizontal: 12,
    flexShrink: 0,
  },
  searchInput: {
    flex: 1,
    fontSize: 13.5,
    fontFamily: fonts.sans,
    paddingVertical: 8,
  },
  loadingWrap: {
    alignItems: 'center',
    paddingVertical: 24,
    gap: 8,
  },
  emptyText: {
    fontSize: 13,
    fontFamily: fonts.sans,
    textAlign: 'center',
    lineHeight: 19,
  },
  placeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 9,
    borderRadius: surfaceMetrics.cardRadius,
    borderWidth: 1,
  },
  thumbWrap: {
    width: 52,
    height: 52,
    borderRadius: 10,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  placeTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  placeName: {
    flex: 1,
    fontSize: 13.5,
    fontFamily: fonts.sansBold,
  },
  inTripBadge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  inTripBadgeText: {
    fontSize: 10.5,
    fontFamily: fonts.sansSemiBold,
  },
  placeMeta: {
    fontSize: 11.5,
    fontFamily: fonts.sans,
  },
  placeFootRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 1,
  },
  placeRating: {
    fontSize: 11.5,
    fontFamily: fonts.sansSemiBold,
  },
  placePrice: {
    fontSize: 11.5,
    fontFamily: fonts.sansBold,
  },
  pickArrow: {
    width: 30,
    height: 30,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  selectedCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 11,
    borderRadius: surfaceMetrics.cardRadius,
    borderWidth: 1.5,
  },
  selectedName: {
    fontSize: 14,
    fontFamily: fonts.sansBold,
  },
  changeBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: surfaceMetrics.chipRadius,
  },
  changeBtnText: {
    fontSize: 12,
    fontFamily: fonts.sansSemiBold,
  },
  sectionLabel: {
    fontSize: 12.5,
    fontFamily: fonts.sansSemiBold,
  },
  timePresetWrap: {
    flexShrink: 0,
    minHeight: 38,
    justifyContent: 'center',
  },
  timePresetRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 2,
    paddingRight: 8,
  },
  timeChip: {
    height: 34,
    justifyContent: 'center',
    paddingHorizontal: 11,
    borderRadius: surfaceMetrics.chipRadius,
    borderWidth: 1,
    flexShrink: 0,
  },
  timeChipText: {
    fontSize: 12,
    fontFamily: fonts.sansSemiBold,
  },
  input: {
    minHeight: surfaceMetrics.inputHeight,
    borderRadius: surfaceMetrics.controlRadius,
    borderWidth: 1,
    paddingHorizontal: 12,
    fontSize: 13.5,
    fontFamily: fonts.sans,
  },
  verdictCard: {
    borderRadius: surfaceMetrics.cardRadius,
    borderWidth: 1,
    padding: 12,
    gap: 8,
  },
  loadingInline: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  verdictHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  verdictTitle: {
    flex: 1,
    fontSize: 13,
    fontFamily: fonts.sansBold,
  },
  verdictExplain: {
    fontSize: 12.5,
    fontFamily: fonts.sans,
    lineHeight: 18,
  },
  metricRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  metricPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    borderWidth: 1,
  },
  metricText: {
    fontSize: 11.5,
    fontFamily: fonts.sansSemiBold,
  },
  tradeoffRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 5,
  },
  tradeoffBullet: {
    fontSize: 13,
    lineHeight: 17,
  },
  tradeoffText: {
    flex: 1,
    fontSize: 12,
    fontFamily: fonts.sans,
    lineHeight: 17,
  },
  altRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 2,
  },
  altBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: surfaceMetrics.chipRadius,
    borderWidth: 1,
  },
  altBtnText: {
    fontSize: 12,
    fontFamily: fonts.sansSemiBold,
  },
  errBox: {
    borderRadius: surfaceMetrics.controlRadius,
    borderWidth: 1,
    padding: 10,
  },
  errText: {
    fontSize: 12.5,
    fontFamily: fonts.sansMedium,
  },
});
