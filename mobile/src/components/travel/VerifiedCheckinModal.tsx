import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import * as Location from 'expo-location';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import Animated, {
  Easing,
  FadeIn,
  FadeOut,
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';

import { AppIcon } from '@/components/ui/AppIcon';
import { SpringPressable } from '@/components/ui/MotionPrimitives';
import { useTravel } from '@/features/travel/context';
import {
  checkinTripItemV3,
  patchTripItemV3,
  updateProfileV3,
  type CheckinMoodV3,
  type TripDetailV3,
  type TripItemV3,
} from '@/services/travel-api';
import { useAppTheme } from '@/theme/ThemeProvider';
import { fonts, radius, spacing, surfaceMetrics } from '@/theme/highland';
import { enqueueOfflineCheckin } from '@/utils/offline-checkin-queue';
import {
  estimateClientGeofenceRadiusMeters,
  formatDistanceMeters,
  haversineMeters,
  mergeCheckinMoodTags,
  normalizeCustomMoodTag,
} from '@/utils/trip-completion';

type VerifiedCheckinModalProps = {
  visible: boolean;
  tripId: string;
  item: TripItemV3 | null;
  onClose: () => void;
  onSuccess: (trip: TripDetailV3, feedbackMsg: string) => void;
  onQueuedOffline?: (msg: string) => void;
};

const MAX_CHECKIN_PHOTOS = 8;

type CheckinPhotoDraft = {
  id: string;
  previewUri: string;
  remoteUrl?: string;
  base64?: string;
};

type GpsState = {
  loading: boolean;
  lat: number | null;
  lng: number | null;
  accuracy_m: number | null;
  error: string;
  capturedAt: string | null;
};

export function VerifiedCheckinModal({
  visible,
  tripId,
  item,
  onClose,
  onSuccess,
  onQueuedOffline,
}: VerifiedCheckinModalProps) {
  const { theme } = useAppTheme();
  const { profile, setProfile } = useTravel();
  const [gps, setGps] = useState<GpsState>({
    loading: false,
    lat: null,
    lng: null,
    accuracy_m: null,
    error: '',
    capturedAt: null,
  });
  const [justRefreshed, setJustRefreshed] = useState(false);
  const [mood, setMood] = useState<CheckinMoodV3>('');
  const [addingTag, setAddingTag] = useState(false);
  const [newTagInput, setNewTagInput] = useState('');
  const [savingTag, setSavingTag] = useState(false);
  const [note, setNote] = useState('');
  const [costText, setCostText] = useState('');
  const [photos, setPhotos] = useState<CheckinPhotoDraft[]>([]);
  const [photoError, setPhotoError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [reverting, setReverting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const refreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Tactile Reanimated micro-interactions for GPS refresh
  const spinDeg = useSharedValue(0);
  const radarScale = useSharedValue(1);
  const radarOpacity = useSharedValue(0);
  const cardFlash = useSharedValue(1);

  const spinStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${spinDeg.value}deg` }],
  }));

  const radarRingStyle = useAnimatedStyle(() => ({
    transform: [{ scale: radarScale.value }],
    opacity: radarOpacity.value,
  }));

  const cardPulseStyle = useAnimatedStyle(() => ({
    transform: [{ scale: cardFlash.value }],
  }));

  useEffect(() => {
    if (gps.loading) {
      spinDeg.set(0);
      spinDeg.set(
        withRepeat(
          withTiming(360, { duration: 680, easing: Easing.linear }),
          -1,
          false
        )
      );
      radarScale.set(1);
      radarOpacity.set(0.55);
      radarScale.set(
        withRepeat(
          withTiming(1.85, { duration: 900, easing: Easing.out(Easing.quad) }),
          -1,
          false
        )
      );
      radarOpacity.set(
        withRepeat(
          withTiming(0, { duration: 900, easing: Easing.out(Easing.quad) }),
          -1,
          false
        )
      );
    } else {
      cancelAnimation(spinDeg);
      cancelAnimation(radarScale);
      cancelAnimation(radarOpacity);
      spinDeg.set(withTiming(0, { duration: 160 }));
      radarScale.set(1);
      radarOpacity.set(0);
    }
  }, [gps.loading, spinDeg, radarScale, radarOpacity]);

  useEffect(() => {
    return () => {
      if (refreshTimerRef.current) clearTimeout(refreshTimerRef.current);
    };
  }, []);

  async function captureGps(isManualRefresh = false) {
    if (refreshTimerRef.current) clearTimeout(refreshTimerRef.current);
    setJustRefreshed(false);
    setGps(prev => ({ ...prev, loading: true, error: '' }));
    const startedAt = Date.now();

    const finishWithDelay = async (next: GpsState) => {
      if (isManualRefresh) {
        const elapsed = Date.now() - startedAt;
        const remain = Math.max(0, 520 - elapsed);
        if (remain > 0) {
          await new Promise(resolve => setTimeout(resolve, remain));
        }
      }
      setGps(next);
      if (isManualRefresh) {
        cardFlash.set(
          withSequence(
            withTiming(1.015, { duration: 130, easing: Easing.out(Easing.quad) }),
            withTiming(1, { duration: 180, easing: Easing.inOut(Easing.quad) })
          )
        );
        setJustRefreshed(true);
        refreshTimerRef.current = setTimeout(() => setJustRefreshed(false), 2400);
      }
    };

    try {
      const perm = await Location.requestForegroundPermissionsAsync();
      if (perm.status !== 'granted') {
        await finishWithDelay({
          loading: false,
          lat: null,
          lng: null,
          accuracy_m: null,
          error: 'Bật quyền định vị để tự động nhận diện điểm đến, hoặc tiếp tục lưu vào Nhật ký.',
          capturedAt: new Date().toISOString(),
        });
        return;
      }
      const pos = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      });
      await finishWithDelay({
        loading: false,
        lat: pos.coords.latitude,
        lng: pos.coords.longitude,
        accuracy_m: typeof pos.coords.accuracy === 'number' ? Math.round(pos.coords.accuracy) : null,
        error: '',
        capturedAt: new Date().toISOString(),
      });
    } catch {
      await finishWithDelay({
        loading: false,
        lat: null,
        lng: null,
        accuracy_m: null,
        error: 'Chưa lấy được vị trí lúc này. Bạn có thể thử lại hoặc lưu vào Nhật ký.',
        capturedAt: new Date().toISOString(),
      });
    }
  }

  const [hydratedKey, setHydratedKey] = useState('');
  const sessionKey = visible && item ? `${item.item_id}:${item.checkin?.checked_in_at ?? ''}` : '';

  if (!visible && hydratedKey) {
    setHydratedKey('');
  } else if (sessionKey && sessionKey !== hydratedKey && item) {
    setHydratedKey(sessionKey);
    setJustRefreshed(false);
    setAddingTag(false);
    setNewTagInput('');
    setMood((item.checkin?.mood as CheckinMoodV3) || '');
    setNote(item.checkin?.note || '');
    setCostText(
      item.checkin?.actual_cost_vnd && item.checkin.actual_cost_vnd > 0
        ? String(item.checkin.actual_cost_vnd)
        : ''
    );
    const existingUrls =
      item.checkin?.photo_urls && item.checkin.photo_urls.length > 0
        ? item.checkin.photo_urls
        : item.checkin?.photo_url
          ? [item.checkin.photo_url]
          : [];
    setPhotos(
      existingUrls.slice(0, MAX_CHECKIN_PHOTOS).map((url, idx) => ({
        id: `remote-${idx}-${url}`,
        previewUri: url,
        remoteUrl: url,
      }))
    );
    setPhotoError('');
    setSubmitError('');
    setGps({
      loading: true,
      lat: null,
      lng: null,
      accuracy_m: null,
      error: '',
      capturedAt: null,
    });
  }

  useEffect(() => {
    if (!sessionKey) return;
    let active = true;
    Location.requestForegroundPermissionsAsync()
      .then(perm => {
        if (!active) return;
        if (perm.status !== 'granted') {
          setGps({
            loading: false,
            lat: null,
            lng: null,
            accuracy_m: null,
            error: 'Bật quyền định vị để tự động nhận diện điểm đến, hoặc tiếp tục lưu vào Nhật ký.',
            capturedAt: new Date().toISOString(),
          });
          return;
        }
        return Location.getCurrentPositionAsync({
          accuracy: Location.Accuracy.Balanced,
        }).then(pos => {
          if (!active) return;
          setGps({
            loading: false,
            lat: pos.coords.latitude,
            lng: pos.coords.longitude,
            accuracy_m:
              typeof pos.coords.accuracy === 'number' ? Math.round(pos.coords.accuracy) : null,
            error: '',
            capturedAt: new Date().toISOString(),
          });
        });
      })
      .catch(() => {
        if (!active) return;
        setGps({
          loading: false,
          lat: null,
          lng: null,
          accuracy_m: null,
          error: 'Chưa lấy được vị trí lúc này. Bạn có thể thử lại hoặc lưu vào Nhật ký.',
          capturedAt: new Date().toISOString(),
        });
      });
    return () => {
      active = false;
    };
  }, [sessionKey]);

  const gpsAssessment = useMemo(() => {
    if (!item || gps.lat === null || gps.lng === null || item.lat === null || item.lng === null) {
      return {
        distanceM: null as number | null,
        eligible: false,
        weakSignal: false,
      };
    }
    const dist = haversineMeters(gps.lat, gps.lng, item.lat, item.lng);
    const radiusM = estimateClientGeofenceRadiusMeters({
      title: item.title,
      environment: item.environment,
      accuracy_m: gps.accuracy_m,
    });
    const accOk = gps.accuracy_m !== null && gps.accuracy_m <= 300;
    const weakSignal =
      gps.accuracy_m !== null && gps.accuracy_m > 300 && gps.accuracy_m <= 1500 && dist <= 1500;
    return {
      distanceM: dist,
      eligible: accOk && dist <= radiusM,
      weakSignal,
    };
  }, [item, gps.lat, gps.lng, gps.accuracy_m]);

  const checkinMoodOptions = useMemo(
    () => mergeCheckinMoodTags(profile?.custom_checkin_tags, mood),
    [profile?.custom_checkin_tags, mood]
  );

  async function handleAddCustomCheckinTag() {
    const clean = normalizeCustomMoodTag(newTagInput);
    if (!clean) return;
    setMood(clean);
    setNewTagInput('');
    setAddingTag(false);

    const existing = profile?.custom_checkin_tags ?? [];
    if (existing.some(t => t.toLowerCase() === clean.toLowerCase())) return;
    const nextList = [clean, ...existing].slice(0, 20);
    setSavingTag(true);
    try {
      const updated = await updateProfileV3({ custom_checkin_tags: nextList });
      setProfile(updated);
    } catch {
      // Tag stays selected locally and also auto-persists when check-in submits
    } finally {
      setSavingTag(false);
    }
  }

  async function handleRemoveCustomCheckinTag(tagToRemove: string) {
    const existing = profile?.custom_checkin_tags ?? [];
    const nextList = existing.filter(t => t.toLowerCase() !== tagToRemove.toLowerCase());
    if (mood.toLowerCase() === tagToRemove.toLowerCase()) {
      setMood('');
    }
    try {
      const updated = await updateProfileV3({ custom_checkin_tags: nextList });
      setProfile(updated);
    } catch {
      // ignore
    }
  }

  async function readAssetBase64(asset: ImagePicker.ImagePickerAsset): Promise<string | null> {
    if (asset.base64) return asset.base64;
    if (asset.uri?.startsWith('data:image/')) return asset.uri;
    if (Platform.OS === 'web' && asset.uri && typeof fetch !== 'undefined' && typeof FileReader !== 'undefined') {
      try {
        const res = await fetch(asset.uri);
        const blob = await res.blob();
        return await new Promise<string | null>(resolve => {
          const reader = new FileReader();
          reader.onloadend = () => resolve(typeof reader.result === 'string' ? reader.result : null);
          reader.onerror = () => resolve(null);
          reader.readAsDataURL(blob);
        });
      } catch {
        return null;
      }
    }
    return null;
  }

  async function pickPhoto(fromCamera: boolean) {
    setPhotoError('');
    const remainingSlots = MAX_CHECKIN_PHOTOS - photos.length;
    if (remainingSlots <= 0) {
      setPhotoError(`Tối đa ${MAX_CHECKIN_PHOTOS} ảnh kỷ niệm cho mỗi điểm dừng.`);
      return;
    }
    try {
      if (fromCamera && Platform.OS !== 'web') {
        const perm = await ImagePicker.requestCameraPermissionsAsync();
        if (!perm.granted) {
          setPhotoError('Cần cấp quyền máy ảnh để chụp ảnh kỷ niệm.');
          return;
        }
      } else if (!fromCamera && Platform.OS !== 'web') {
        const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (!perm.granted) {
          setPhotoError('Cần cấp quyền thư viện ảnh để chọn ảnh kỷ niệm.');
          return;
        }
      }

      const opts: ImagePicker.ImagePickerOptions = {
        mediaTypes: ['images'],
        allowsEditing: false,
        allowsMultipleSelection: !fromCamera,
        selectionLimit: fromCamera ? 1 : remainingSlots,
        quality: 0.72,
        base64: true,
      };
      const result = fromCamera
        ? await ImagePicker.launchCameraAsync(opts)
        : await ImagePicker.launchImageLibraryAsync(opts);
      if (result.canceled || !result.assets?.length) return;

      const selectedAssets = result.assets.slice(0, remainingSlots);
      const addedDrafts: CheckinPhotoDraft[] = [];
      let skippedLarge = 0;
      let skippedInvalid = 0;

      for (let i = 0; i < selectedAssets.length; i += 1) {
        const asset = selectedAssets[i];
        const rawB64 = await readAssetBase64(asset);
        if (!rawB64) {
          skippedInvalid += 1;
          continue;
        }
        if (rawB64.length > 5_400_000) {
          skippedLarge += 1;
          continue;
        }
        addedDrafts.push({
          id: `local-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 7)}`,
          previewUri: asset.uri,
          base64: rawB64,
        });
      }

      if (addedDrafts.length > 0) {
        setPhotos(prev => [...prev, ...addedDrafts].slice(0, MAX_CHECKIN_PHOTOS));
      }

      if (result.assets.length > remainingSlots) {
        setPhotoError(`Chỉ thêm tối đa ${MAX_CHECKIN_PHOTOS} ảnh cho mỗi điểm dừng.`);
      } else if (skippedLarge > 0) {
        setPhotoError(`Đã bỏ qua ${skippedLarge} ảnh vượt quá 4 MB.`);
      } else if (skippedInvalid > 0 && addedDrafts.length === 0) {
        setPhotoError('Không đọc được tệp ảnh. Hãy chọn ảnh JPEG, PNG hoặc WebP.');
      }
    } catch {
      setPhotoError('Không thể mở trình chọn ảnh trên thiết bị này.');
    }
  }

  function removePhotoById(id: string) {
    setPhotoError('');
    setPhotos(prev => prev.filter(p => p.id !== id));
  }

  async function handleSubmitCheckin() {
    if (!item) return;
    setSubmitting(true);
    setSubmitError('');
    const parsedCost = Number(costText.replace(/[^\d]/g, '')) || 0;
    const keptRemoteUrls = photos.filter(p => Boolean(p.remoteUrl)).map(p => p.remoteUrl!);
    const newPhotosBase64 = photos.filter(p => Boolean(p.base64)).map(p => p.base64!);
    const payload = {
      lat: gps.lat,
      lng: gps.lng,
      accuracy_m: gps.accuracy_m,
      client_captured_at: gps.capturedAt || new Date().toISOString(),
      mood,
      note: note.trim(),
      actual_cost_vnd: parsedCost,
      photo_urls: keptRemoteUrls,
      photos_base64: newPhotosBase64,
    };
    try {
      const res = await checkinTripItemV3(tripId, item.item_id, payload);
      onSuccess(res.trip, res.feedback_vi);
      onClose();
    } catch (e) {
      const errObj = e as { status?: number; message?: string };
      if (!errObj?.status || errObj.status >= 502) {
        await enqueueOfflineCheckin({
          trip_id: tripId,
          item_id: item.item_id,
          lat: payload.lat,
          lng: payload.lng,
          accuracy_m: payload.accuracy_m,
          client_captured_at: payload.client_captured_at,
          mood: payload.mood,
          note: payload.note,
          actual_cost_vnd: payload.actual_cost_vnd,
          photo_base64: null,
        });
        onQueuedOffline?.('Đã lưu check-in tạm thời — sẽ tự đồng bộ khi có mạng.');
        onClose();
      } else {
        setSubmitError(errObj.message || 'Không thể lưu check-in lúc này.');
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRevertVisited() {
    if (!item) return;
    setReverting(true);
    setSubmitError('');
    try {
      const updated = await patchTripItemV3(tripId, item.item_id, { status: 'PLANNED' });
      onSuccess(updated, `Đã chuyển «${item.title}» về chưa ghé.`);
      onClose();
    } catch (e) {
      setSubmitError(e instanceof Error ? e.message : 'Chưa thể gỡ trạng thái đã ghé.');
    } finally {
      setReverting(false);
    }
  }

  if (!item) return null;

  const distLabel = formatDistanceMeters(gpsAssessment.distanceM);
  const locationHeadline = gps.loading
    ? 'Đang xác định vị trí của bạn...'
    : gps.error
      ? 'Chưa lấy được vị trí'
      : gpsAssessment.eligible
        ? 'Bạn đang ở điểm dừng này'
        : gpsAssessment.weakSignal
          ? 'Tín hiệu vị trí hơi yếu'
          : distLabel
            ? `Bạn đang cách đây ${distLabel}`
            : 'Lưu vào Nhật ký chuyến đi';

  const locationSubline = gps.loading
    ? 'Vui lòng giữ trong giây lát'
    : gps.error
      ? gps.error
      : gpsAssessment.eligible
        ? distLabel
          ? `Cách ${distLabel} · Sẵn sàng check-in tại chỗ`
          : 'Sẵn sàng check-in tại chỗ'
        : gpsAssessment.weakSignal
          ? 'Thêm một tấm ảnh kỷ niệm để lưu dấu hành trình.'
          : 'Bạn vẫn có thể lưu khoảnh khắc này vào Nhật ký cá nhân.';

  const accentColor = gpsAssessment.eligible
    ? theme.success
    : gpsAssessment.weakSignal
      ? theme.warning
      : theme.primary;

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={[styles.backdrop, { backgroundColor: theme.scrim }]}>
        <View style={[styles.sheet, { backgroundColor: theme.surface, borderColor: theme.border }]}>
          {/* Header */}
          <View style={[styles.header, { borderBottomColor: theme.border }]}>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={[styles.kicker, { color: theme.primary }]}>CHECK-IN</Text>
              <Text numberOfLines={2} style={[styles.title, { color: theme.ink }]}>
                {item.title}
              </Text>
              <Text numberOfLines={1} style={[styles.sub, { color: theme.muted }]}>
                {item.start_time}–{item.end_time}
                {item.address ? ` · ${item.address}` : ''}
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

          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.body}>
            {/* Clean Consumer Location Status Card with Animated Radar & Refresh Feedback */}
            <Animated.View
              style={[
                styles.locationCard,
                cardPulseStyle,
                {
                  backgroundColor: gpsAssessment.eligible
                    ? theme.successSoft
                    : gpsAssessment.weakSignal
                      ? theme.warningSoft
                      : theme.bg,
                  borderColor: justRefreshed
                    ? theme.primary
                    : gpsAssessment.eligible
                      ? theme.successBorder
                      : gpsAssessment.weakSignal
                        ? theme.warningBorder
                        : theme.border,
                },
              ]}
            >
              <View style={styles.locationRow}>
                <View style={styles.radarWrap}>
                  <Animated.View
                    style={[
                      styles.radarRing,
                      radarRingStyle,
                      { borderColor: accentColor, backgroundColor: `${accentColor}22` },
                    ]}
                  />
                  <View style={[styles.pinBadge, { backgroundColor: `${accentColor}1A` }]}>
                    <AppIcon
                      name={gpsAssessment.eligible ? 'shield' : 'gps'}
                      size={16}
                      color={accentColor}
                      weight="fill"
                    />
                  </View>
                </View>

                <View style={{ flex: 1, gap: 2 }}>
                  <View style={styles.locationTitleRow}>
                    <Text
                      numberOfLines={1}
                      style={[
                        styles.locationTitle,
                        { color: gpsAssessment.eligible ? theme.success : theme.ink },
                      ]}
                    >
                      {locationHeadline}
                    </Text>
                    {justRefreshed && !gps.loading && (
                      <Animated.View
                        entering={FadeIn.duration(180)}
                        exiting={FadeOut.duration(260)}
                        style={[styles.refreshedPill, { backgroundColor: theme.primarySoft }]}
                      >
                        <AppIcon name="check" size={11} color={theme.primary} weight="bold" />
                        <Text style={[styles.refreshedText, { color: theme.primary }]}>
                          Đã cập nhật
                        </Text>
                      </Animated.View>
                    )}
                  </View>
                  <Text style={[styles.locationSub, { color: theme.muted }]}>
                    {locationSubline}
                  </Text>
                </View>

                <Pressable
                  onPress={() => void captureGps(true)}
                  disabled={gps.loading}
                  accessibilityRole="button"
                  accessibilityLabel="Cập nhật lại vị trí"
                  style={({ pressed }) => [
                    styles.refreshBtn,
                    {
                      borderColor: gps.loading ? theme.primaryBorder : theme.border,
                      backgroundColor: theme.surface,
                      opacity: pressed ? 0.78 : 1,
                    },
                  ]}
                >
                  <Animated.View style={spinStyle}>
                    <AppIcon name="refresh" size={14} color={theme.primary} weight="bold" />
                  </Animated.View>
                  <Text style={[styles.refreshBtnText, { color: theme.primary }]}>
                    {gps.loading ? 'Đang đo' : 'Đo lại'}
                  </Text>
                </Pressable>
              </View>
            </Animated.View>

            {/* Compact Multi-Photo Memory Gallery (up to 8 photos in a single neat row) */}
            <View style={styles.section}>
              <View style={styles.labelHeaderRow}>
                <Text style={[styles.label, { color: theme.ink }]}>Ảnh kỷ niệm</Text>
                <Text style={[styles.photoCountText, { color: theme.muted }]}>
                  {photos.length}/{MAX_CHECKIN_PHOTOS} ảnh
                </Text>
              </View>

              {photos.length > 0 ? (
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.photoStrip}
                >
                  {photos.map((photo, idx) => (
                    <View
                      key={photo.id}
                      style={[styles.photoTile, { borderColor: theme.border, backgroundColor: theme.bg }]}
                    >
                      <Image
                        source={{ uri: photo.previewUri }}
                        style={styles.photoTileImg}
                        contentFit="cover"
                      />
                      <Pressable
                        onPress={() => removePhotoById(photo.id)}
                        hitSlop={6}
                        accessibilityRole="button"
                        accessibilityLabel={`Gỡ ảnh kỷ niệm ${idx + 1}`}
                        style={styles.removeTileBtn}
                      >
                        <AppIcon name="close" size={11} color="#FFFFFF" weight="bold" />
                      </Pressable>
                    </View>
                  ))}

                  {photos.length < MAX_CHECKIN_PHOTOS && (
                    <SpringPressable
                      variant="chip"
                      onPress={() => void pickPhoto(false)}
                      accessibilityLabel="Thêm ảnh kỷ niệm"
                      style={[
                        styles.addMoreTile,
                        { backgroundColor: theme.bg, borderColor: theme.primaryBorder },
                      ]}
                    >
                      <AppIcon name="plus" size={18} color={theme.primary} weight="bold" />
                      <Text style={[styles.addMoreTileText, { color: theme.primary }]}>
                        Thêm ảnh
                      </Text>
                    </SpringPressable>
                  )}

                  {Platform.OS !== 'web' && photos.length < MAX_CHECKIN_PHOTOS && (
                    <SpringPressable
                      variant="chip"
                      onPress={() => void pickPhoto(true)}
                      accessibilityLabel="Chụp thêm ảnh kỷ niệm"
                      style={[
                        styles.addMoreTile,
                        { backgroundColor: theme.bg, borderColor: theme.border },
                      ]}
                    >
                      <AppIcon name="camera" size={18} color={theme.primary} weight="fill" />
                      <Text style={[styles.addMoreTileText, { color: theme.inkSecondary }]}>
                        Chụp
                      </Text>
                    </SpringPressable>
                  )}
                </ScrollView>
              ) : (
                <View style={styles.photoBtnsRow}>
                  {Platform.OS !== 'web' && (
                    <SpringPressable
                      variant="chip"
                      onPress={() => void pickPhoto(true)}
                      style={[
                        styles.photoPickBtn,
                        { backgroundColor: theme.bg, borderColor: theme.border },
                      ]}
                    >
                      <AppIcon name="camera" size={16} color={theme.primary} weight="fill" />
                      <Text style={[styles.photoPickText, { color: theme.ink }]}>Chụp ảnh</Text>
                    </SpringPressable>
                  )}
                  <SpringPressable
                    variant="chip"
                    onPress={() => void pickPhoto(false)}
                    style={[
                      styles.photoPickBtn,
                      { backgroundColor: theme.bg, borderColor: theme.border },
                    ]}
                  >
                    <AppIcon name="plusCircle" size={16} color={theme.primary} weight="fill" />
                    <Text style={[styles.photoPickText, { color: theme.ink }]}>
                      Chọn ảnh (tối đa {MAX_CHECKIN_PHOTOS})
                    </Text>
                  </SpringPressable>
                </View>
              )}
              {!!photoError && (
                <Text style={[styles.errText, { color: theme.danger }]}>{photoError}</Text>
              )}
            </View>

            {/* Compact Single-Row Mood Selector with Per-User Custom Tags */}
            <View style={styles.section}>
              <View style={styles.labelHeaderRow}>
                <Text style={[styles.label, { color: theme.ink }]}>Cảm nhận nhanh</Text>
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
                contentContainerStyle={styles.moodRail}
              >
                {checkinMoodOptions.map(opt => {
                  const selected = mood.toLowerCase() === opt.id.toLowerCase();
                  return (
                    <SpringPressable
                      key={opt.id}
                      variant="chip"
                      onPress={() => setMood(selected ? '' : opt.id)}
                      accessibilityLabel={opt.label}
                      style={[
                        styles.moodChip,
                        {
                          backgroundColor: selected ? theme.primary : theme.bg,
                          borderColor: selected ? theme.primary : theme.border,
                        },
                      ]}
                    >
                      <Text
                        numberOfLines={1}
                        style={[
                          styles.moodChipText,
                          { color: selected ? '#FFFFFF' : theme.inkSecondary },
                        ]}
                      >
                        {opt.label}
                      </Text>
                      {opt.isCustom && selected && (
                        <Pressable
                          onPress={() => void handleRemoveCustomCheckinTag(opt.id)}
                          hitSlop={6}
                          accessibilityRole="button"
                          accessibilityLabel={`Xóa thẻ ${opt.label}`}
                          style={styles.chipRemoveBtn}
                        >
                          <AppIcon name="close" size={11} color="#FFFFFF" weight="bold" />
                        </Pressable>
                      )}
                    </SpringPressable>
                  );
                })}
              </ScrollView>

              {addingTag && (
                <Animated.View entering={FadeIn.duration(160)} style={styles.customTagInputRow}>
                  <TextInput
                    value={newTagInput}
                    onChangeText={setNewTagInput}
                    onSubmitEditing={() => void handleAddCustomCheckinTag()}
                    placeholder="VD: View đỉnh, Đồ ăn ngon, Hơi đông..."
                    placeholderTextColor={theme.muted}
                    maxLength={28}
                    autoFocus
                    style={[
                      styles.customTagInput,
                      {
                        backgroundColor: theme.bg,
                        borderColor: theme.primaryBorder,
                        color: theme.ink,
                      },
                    ]}
                  />
                  <SpringPressable
                    variant="button"
                    onPress={() => void handleAddCustomCheckinTag()}
                    disabled={savingTag || !normalizeCustomMoodTag(newTagInput)}
                    style={[styles.customTagSaveBtn, { backgroundColor: theme.primary }]}
                  >
                    <Text style={styles.customTagSaveText}>Lưu</Text>
                  </SpringPressable>
                </Animated.View>
              )}
            </View>

            {/* Quick Note + Actual Spend */}
            <View style={styles.section}>
              <Text style={[styles.label, { color: theme.ink }]}>Ghi chú khoảnh khắc</Text>
              <TextInput
                value={note}
                onChangeText={setNote}
                placeholder="VD: Cà phê ngon, view sáng sớm rất yên..."
                placeholderTextColor={theme.muted}
                maxLength={500}
                style={[
                  styles.input,
                  { backgroundColor: theme.bg, borderColor: theme.border, color: theme.ink },
                ]}
              />
            </View>

            <View style={styles.section}>
              <Text style={[styles.label, { color: theme.ink }]}>Chi phí tại đây (tùy chọn)</Text>
              <TextInput
                value={costText}
                onChangeText={setCostText}
                keyboardType="numeric"
                placeholder={
                  item.estimated_cost_vnd > 0
                    ? `Dự kiến ~${item.estimated_cost_vnd.toLocaleString('vi-VN')}đ`
                    : 'Nhập số tiền VNĐ (tự cộng vào Ngân sách)'
                }
                placeholderTextColor={theme.muted}
                style={[
                  styles.input,
                  { backgroundColor: theme.bg, borderColor: theme.border, color: theme.ink },
                ]}
              />
            </View>

            {!!submitError && (
              <Text style={[styles.errText, { color: theme.danger }]}>{submitError}</Text>
            )}
          </ScrollView>

          {/* Footer CTA */}
          <View style={[styles.footer, { borderTopColor: theme.border }]}>
            {item.status === 'VISITED' && (
              <Pressable
                onPress={() => void handleRevertVisited()}
                disabled={reverting || submitting}
                style={[styles.secondaryBtn, { borderColor: theme.border, backgroundColor: theme.bg }]}
              >
                <Text style={[styles.secondaryBtnText, { color: theme.inkSecondary }]}>
                  {reverting ? 'Đang gỡ...' : 'Bỏ đã đến'}
                </Text>
              </Pressable>
            )}

            <SpringPressable
              variant="button"
              onPress={() => void handleSubmitCheckin()}
              disabled={submitting || reverting}
              loading={submitting}
              style={[
                styles.primaryBtn,
                {
                  backgroundColor: gpsAssessment.eligible ? theme.success : theme.primary,
                },
              ]}
            >
              {submitting ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <>
                  <AppIcon
                    name={gpsAssessment.eligible ? 'shield' : 'checkCircle'}
                    size={16}
                    color="#FFFFFF"
                    weight="fill"
                  />
                  <Text style={styles.primaryBtnText}>
                    {gpsAssessment.eligible ? 'Check-in tại đây' : 'Lưu vào Nhật ký'}
                  </Text>
                </>
              )}
            </SpringPressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'flex-end',
    alignItems: 'center',
    padding: spacing.sm,
  },
  sheet: {
    width: '100%',
    maxWidth: 560,
    maxHeight: '90%',
    borderTopLeftRadius: surfaceMetrics.sheetRadius,
    borderTopRightRadius: surfaceMetrics.sheetRadius,
    borderBottomLeftRadius: surfaceMetrics.cardRadius,
    borderBottomRightRadius: surfaceMetrics.cardRadius,
    borderWidth: 1,
    overflow: 'hidden',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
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
    lineHeight: 22,
  },
  sub: {
    fontFamily: fonts.sansMedium,
    fontSize: 12,
  },
  closeBtn: {
    width: surfaceMetrics.closeBtnSize,
    height: surfaceMetrics.closeBtnSize,
    borderRadius: surfaceMetrics.controlRadius,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  body: {
    padding: spacing.md,
    gap: spacing.md,
  },
  locationCard: {
    borderRadius: surfaceMetrics.cardRadius,
    borderWidth: 1,
    padding: 13,
  },
  locationRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
  },
  radarWrap: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radarRing: {
    position: 'absolute',
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 1.5,
  },
  pinBadge: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  locationTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  locationTitle: {
    fontFamily: fonts.sansBold,
    fontSize: 13.5,
  },
  refreshedPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: radius.pill,
  },
  refreshedText: {
    fontFamily: fonts.sansBold,
    fontSize: 10.5,
  },
  locationSub: {
    fontFamily: fonts.sans,
    fontSize: 12,
    lineHeight: 17,
  },
  refreshBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    height: 34,
    borderRadius: surfaceMetrics.chipRadius,
    borderWidth: 1,
    flexShrink: 0,
  },
  refreshBtnText: {
    fontFamily: fonts.sansBold,
    fontSize: 12,
  },
  section: {
    gap: 7,
  },
  label: {
    fontFamily: fonts.sansSemiBold,
    fontSize: 12.5,
  },
  labelHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  addTagToggleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 3,
    paddingHorizontal: 6,
  },
  addTagToggleText: {
    fontFamily: fonts.sansBold,
    fontSize: 12,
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
  photoBtnsRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  photoPickBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    height: surfaceMetrics.inputHeight,
    borderRadius: surfaceMetrics.controlRadius,
    borderWidth: 1,
    borderStyle: 'dashed',
  },
  photoPickText: {
    fontFamily: fonts.sansSemiBold,
    fontSize: 13,
  },
  photoCountText: {
    fontFamily: fonts.sansMedium,
    fontSize: 11.5,
  },
  photoStrip: {
    gap: 8,
    paddingVertical: 2,
  },
  photoTile: {
    width: 84,
    height: 84,
    borderRadius: surfaceMetrics.tileRadius,
    overflow: 'hidden',
    borderWidth: 1,
    position: 'relative',
  },
  photoTileImg: {
    width: '100%',
    height: '100%',
  },
  removeTileBtn: {
    position: 'absolute',
    top: 5,
    right: 5,
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: 'rgba(15,23,42,0.78)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  addMoreTile: {
    width: 84,
    height: 84,
    borderRadius: surfaceMetrics.tileRadius,
    borderWidth: 1,
    borderStyle: 'dashed',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingHorizontal: 6,
  },
  addMoreTileText: {
    fontFamily: fonts.sansSemiBold,
    fontSize: 11,
    textAlign: 'center',
  },
  moodRail: {
    gap: 8,
    paddingVertical: 1,
  },
  moodChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 13,
    height: surfaceMetrics.chipHeight,
    justifyContent: 'center',
    borderRadius: radius.pill,
    borderWidth: 1,
  },
  moodChipText: {
    fontFamily: fonts.sansSemiBold,
    fontSize: 12.5,
  },
  input: {
    borderWidth: 1,
    borderRadius: surfaceMetrics.controlRadius,
    paddingHorizontal: 12,
    height: surfaceMetrics.inputHeight,
    fontFamily: fonts.sans,
    fontSize: 13.5,
  },
  errText: {
    fontFamily: fonts.sansMedium,
    fontSize: 12,
  },
  footer: {
    flexDirection: 'row',
    gap: spacing.sm,
    padding: spacing.md,
    borderTopWidth: 1,
  },
  secondaryBtn: {
    paddingHorizontal: 14,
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
