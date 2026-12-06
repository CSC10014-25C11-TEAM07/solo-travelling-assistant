import { useMemo, useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { PlaceCard } from './PlaceCard';
import { AppIcon } from '@/components/ui/AppIcon';
import { ActionButton, cardShadow } from '@/components/ui/travel-primitives';
import { useAssistant } from '@/features/v2/context';
import { addPlaceToTrip, importSocialReview, type RichPlace } from '@/services/v2-api';
import { useAppTheme } from '@/theme/ThemeProvider';
import { fonts, radius, type AppPalette } from '@/theme/highland';

const SAMPLE_REVIEW =
  'Tiệm Cà Phê Mây Ngủ · Xuân Thọ Đà Lạt\nMới đi sáng nay trên Threads thấy đẹp quá trời, view thung lũng săn mây siêu chill cho người đi một mình. Giá nước khoảng 55k–75k, có cả không gian trong nhà gỗ ấm cúng. Hẻm vào hơi dốc nhẹ khoảng 100m nhưng xe tay ga đi ban ngày vẫn ổn áp!';

export function SocialImportModal({
  visible,
  onClose,
  onImported,
}: {
  visible: boolean;
  onClose: () => void;
  onImported?: (place: RichPlace) => void;
}) {
  const { enriched, setEnriched, setSelectedStay } = useAssistant();
  const { theme } = useAppTheme();
  const s = useMemo(() => createStyles(theme), [theme]);

  const [platform, setPlatform] = useState<'THREADS' | 'FACEBOOK' | 'TIKTOK'>('THREADS');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<{
    place: RichPlace;
    recommended_time_slot: string;
    summary: string;
  } | null>(null);
  const [addedMsg, setAddedMsg] = useState('');

  async function handleExtract() {
    if (text.trim().length < 5) {
      setError('Hãy dán đoạn nội dung bài review từ Facebook / Threads / TikTok (tối thiểu 5 ký tự).');
      return;
    }
    setBusy(true);
    setError('');
    setAddedMsg('');
    try {
      const res = await importSocialReview(text.trim(), platform);
      setResult(res);
      onImported?.(res.place);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không thể trích xuất địa điểm.');
    } finally {
      setBusy(false);
    }
  }

  async function handleAddToCurrent() {
    if (!result) return;
    if (result.place.category === 'STAY') {
      setSelectedStay(result.place.place_id, result.place.name, result.place);
      setAddedMsg(`Đã chọn ${result.place.name} làm điểm lưu trú!`);
      return;
    }
    if (!enriched?.itinerary) {
      setAddedMsg('Đã lưu vào kho địa điểm cá nhân! Hãy tạo lịch trình để chèn vào chuyến đi.');
      return;
    }
    setAdding(true);
    try {
      const targetDay = enriched.itinerary.days.length >= 2 ? 2 : 1;
      const updated = await addPlaceToTrip(
        enriched.itinerary.itinerary_id,
        result.place.place_id,
        targetDay
      );
      setEnriched(updated);
      setAddedMsg(`Đã thêm "${result.place.name}" vào Ngày ${targetDay} của lịch trình!`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Chưa thêm được vào lịch.');
    } finally {
      setAdding(false);
    }
  }

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={s.backdrop}>
        <View style={[s.sheet, cardShadow(theme)]}>
          <View style={s.handle} />
          <View style={s.header}>
            <View style={{ flex: 1, gap: 2 }}>
              <View style={s.eyebrowRow}>
                <AppIcon name="article" size={13} color={theme.accentDark} weight="duotone" />
                <Text style={s.eyebrow}>SMART SOCIAL IMPORT</Text>
              </View>
              <Text accessibilityRole="header" style={s.title}>
                Dán bài review MXH → AI trích xuất
              </Text>
            </View>
            <Pressable
              onPress={onClose}
              accessibilityRole="button"
              accessibilityLabel="Đóng hộp thoại dán review"
              style={({ pressed }) => [s.closeBtn, pressed && { opacity: 0.78 }]}
            >
              <AppIcon name="close" size={18} color={theme.ink} weight="bold" />
            </Pressable>
          </View>

          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={s.body}>
            <Text style={s.desc}>
              Thấy quán cafe, homestay hay quán ăn ngon trên Facebook, Threads hoặc TikTok? Dán đoạn
              review vào đây — AI sẽ tự bóc tách mức giá, độ khó đường đi, lưu ý đi một mình và lưu
              vào hành trình cho bạn.
            </Text>

            <View style={s.row}>
              {(['THREADS', 'FACEBOOK', 'TIKTOK'] as const).map(p => {
                const active = platform === p;
                return (
                  <Pressable
                    key={p}
                    onPress={() => setPlatform(p)}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    style={[s.chip, active && s.chipActive]}
                  >
                    <Text style={[s.chipText, active && { color: theme.onPine }]}>{p}</Text>
                  </Pressable>
                );
              })}
              <Pressable
                onPress={() => {
                  setText(SAMPLE_REVIEW);
                  setResult(null);
                  setError('');
                }}
                accessibilityRole="button"
                style={s.sampleBtn}
              >
                <AppIcon name="bolt" size={14} color={theme.accentDark} weight="duotone" />
                <Text style={s.sampleText}>Dán mẫu thử</Text>
              </Pressable>
            </View>

            <TextInput
              value={text}
              onChangeText={setText}
              accessibilityLabel="Nội dung bài review từ mạng xã hội"
              placeholder="Dán nội dung bài review quán cafe / homestay Đà Lạt vào đây…"
              placeholderTextColor={theme.muted}
              multiline
              style={s.input}
            />

            {!!error && (
              <View accessibilityRole="alert" style={s.errorBox}>
                <AppIcon name="warning" size={18} color={theme.danger} weight="duotone" />
                <Text style={s.errorText}>{error}</Text>
              </View>
            )}

            <ActionButton
              label={busy ? 'AI đang phân tích…' : 'AI phân tích & trích xuất địa điểm'}
              icon="sparkle"
              variant="primary"
              loading={busy}
              onPress={() => void handleExtract()}
            />

            {result && (
              <View style={{ gap: 10 }}>
                <View style={s.slotBox}>
                  <View style={s.slotHead}>
                    <AppIcon name="checkCircle" size={16} color={theme.pine} weight="fill" />
                    <Text style={s.slotTitle}>{result.summary.replace(/\*\*/g, '')}</Text>
                  </View>
                  <Text style={s.slotSub}>Khung giờ AI gợi ý: {result.recommended_time_slot}</Text>
                </View>

                <PlaceCard
                  place={result.place}
                  primaryAction={{
                    label: adding
                      ? 'Đang thêm…'
                      : result.place.category === 'STAY'
                        ? 'Chọn làm Homestay lưu trú'
                        : 'Thêm ngay vào lịch trình hiện tại',
                    onPress: () => void handleAddToCurrent(),
                  }}
                />
                {!!addedMsg && (
                  <View style={s.successBox}>
                    <AppIcon name="checkCircle" size={16} color={theme.success} weight="fill" />
                    <Text style={s.successText}>{addedMsg}</Text>
                  </View>
                )}
              </View>
            )}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const createStyles = (t: AppPalette) =>
  StyleSheet.create({
    backdrop: { flex: 1, backgroundColor: t.scrim, justifyContent: 'flex-end' },
    sheet: {
      backgroundColor: t.bg,
      borderTopLeftRadius: radius.xxl,
      borderTopRightRadius: radius.xxl,
      borderTopWidth: 1,
      borderColor: t.glassRimTop,
      maxHeight: '90%',
      paddingHorizontal: 18,
      paddingTop: 10,
      paddingBottom: 24,
      width: '100%',
      maxWidth: 680,
      alignSelf: 'center',
    },
    handle: {
      width: 44,
      height: 5,
      borderRadius: 3,
      backgroundColor: t.borderStrong,
      alignSelf: 'center',
      marginBottom: 10,
    },
    header: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 10 },
    eyebrowRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
    eyebrow: { fontSize: 10.5, fontFamily: fonts.monoBold, color: t.accentDark, letterSpacing: 0.7 },
    title: { fontSize: 21, fontFamily: fonts.serifBold, color: t.ink, letterSpacing: -0.3 },
    closeBtn: {
      width: 42,
      height: 42,
      borderRadius: radius.pill,
      backgroundColor: t.surface,
      borderWidth: 1,
      borderColor: t.border,
      alignItems: 'center',
      justifyContent: 'center',
    },
    body: { gap: 12, paddingBottom: 16 },
    desc: { fontSize: 13, fontFamily: fonts.sans, color: t.muted, lineHeight: 20 },
    row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center' },
    chip: {
      minHeight: 38,
      paddingHorizontal: 12,
      borderRadius: radius.sm,
      backgroundColor: t.surface,
      borderWidth: 1,
      borderColor: t.border,
      justifyContent: 'center',
    },
    chipActive: { backgroundColor: t.pine, borderColor: t.pine },
    chipText: { fontSize: 12, fontFamily: fonts.monoBold, color: t.ink },
    sampleBtn: {
      marginLeft: 'auto',
      minHeight: 38,
      paddingHorizontal: 11,
      borderRadius: radius.sm,
      backgroundColor: t.accentSoft,
      borderWidth: 1,
      borderColor: t.accentBorder,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
    },
    sampleText: { fontSize: 12, fontFamily: fonts.sansBold, color: t.accentDark },
    input: {
      backgroundColor: t.surface,
      borderRadius: radius.lg,
      borderWidth: 1,
      borderColor: t.border,
      padding: 14,
      minHeight: 110,
      fontSize: 14,
      fontFamily: fonts.sans,
      color: t.ink,
      textAlignVertical: 'top',
    },
    errorBox: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      backgroundColor: t.dangerSoft,
      borderColor: t.dangerBorder,
      borderWidth: 1,
      padding: 11,
      borderRadius: radius.md,
    },
    errorText: { flex: 1, color: t.danger, fontSize: 13, fontFamily: fonts.sansSemiBold },
    slotBox: {
      backgroundColor: t.pineSoft,
      borderColor: t.pineBorder,
      borderWidth: 1,
      padding: 12,
      borderRadius: radius.md,
      gap: 4,
    },
    slotHead: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    slotTitle: { flex: 1, fontSize: 13, fontFamily: fonts.sansBold, color: t.pine },
    slotSub: { fontSize: 12, fontFamily: fonts.sans, color: t.inkSecondary },
    successBox: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      backgroundColor: t.successSoft,
      borderColor: t.successBorder,
      borderWidth: 1,
      padding: 11,
      borderRadius: radius.md,
    },
    successText: { flex: 1, color: t.success, fontSize: 13, fontFamily: fonts.sansBold },
  });
