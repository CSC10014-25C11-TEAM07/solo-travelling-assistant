import { useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { AddToTripSheet } from '@/components/travel/AddToTripSheet';
import { ChatMarkdownText } from '@/components/travel/ChatMarkdownText';
import { PlaceCardV3 } from '@/components/travel/PlaceCardV3';
import { AppIcon } from '@/components/ui/AppIcon';
import { ActionButton } from '@/components/ui/travel-primitives';
import { useTravel } from '@/features/travel/context';
import { importSocialReviewV3, type PlaceV3 } from '@/services/travel-api';
import { useAppTheme } from '@/theme/ThemeProvider';
import { fonts, spacing, surfaceMetrics } from '@/theme/highland';

export function SocialImportModal({
  visible,
  onClose,
  onImported,
  onRequestNewTrip,
}: {
  visible: boolean;
  onClose: () => void;
  onImported?: (place: PlaceV3) => void;
  onRequestNewTrip?: () => void;
}) {
  const { theme } = useAppTheme();
  const { activeDestination, toggleSavePlace } = useTravel();

  const [platform, setPlatform] = useState<'THREADS' | 'FACEBOOK' | 'TIKTOK' | 'INSTAGRAM'>('THREADS');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<{
    place: PlaceV3;
    recommended_time_slot: string;
    summary: string;
  } | null>(null);
  const [addSheetOpen, setAddSheetOpen] = useState(false);
  const [feedbackMsg, setFeedbackMsg] = useState('');

  function fillSample() {
    setText(
      `Quán cà phê view đồi yên tĩnh tại ${activeDestination.name}. Đồ uống ngon khoảng 55k–75k, không gian rộng rãi có khu trong nhà và ngoài trời, thích hợp ngồi buổi sáng hoặc ngắm hoàng hôn.`
    );
    setResult(null);
    setError('');
    setFeedbackMsg('');
  }

  async function handleExtract() {
    if (text.trim().length < 5) {
      setError('Hãy dán nội dung bài review từ Facebook, Threads, TikTok hoặc Instagram (tối thiểu 5 ký tự).');
      return;
    }
    setBusy(true);
    setError('');
    setFeedbackMsg('');
    try {
      const res = await importSocialReviewV3(text.trim(), platform, activeDestination.destination_id);
      setResult(res);
      onImported?.(res.place);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không thể phân tích bài review.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={[styles.backdrop, { backgroundColor: theme.scrim }]}>
        <View style={[styles.sheet, { backgroundColor: theme.bg, borderColor: theme.border }]}>
          <View style={[styles.handle, { backgroundColor: theme.borderStrong }]} />

          <View style={styles.header}>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={[styles.eyebrow, { color: theme.primary }]}>
                TRÍCH XUẤT TỪ BÀI REVIEW · {activeDestination.name.toUpperCase()}
              </Text>
              <Text accessibilityRole="header" style={[styles.title, { color: theme.ink }]}>
                Lưu địa điểm từ mạng xã hội
              </Text>
            </View>
            <Pressable
              onPress={onClose}
              accessibilityRole="button"
              accessibilityLabel="Đóng trích xuất bài review"
              style={[styles.closeBtn, { backgroundColor: theme.surface, borderColor: theme.border }]}
            >
              <AppIcon name="close" size={18} color={theme.ink} weight="bold" />
            </Pressable>
          </View>

          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.body}>
            <Text style={[styles.desc, { color: theme.muted }]}>
              Dán nội dung bài viết bạn thấy trên Threads, Facebook, TikTok hoặc Instagram. AI sẽ
              tự động trích xuất tên địa điểm, mức giá, khung giờ phù hợp và định vị trên bản đồ.
            </Text>

            <View style={styles.row}>
              {(['THREADS', 'FACEBOOK', 'TIKTOK', 'INSTAGRAM'] as const).map(p => {
                const active = platform === p;
                return (
                  <Pressable
                    key={p}
                    onPress={() => setPlatform(p)}
                    style={[
                      styles.chip,
                      {
                        backgroundColor: active ? theme.primary : theme.surface,
                        borderColor: active ? theme.primary : theme.border,
                      },
                    ]}
                  >
                    <Text style={[styles.chipText, { color: active ? theme.onPrimary : theme.ink }]}>
                      {p}
                    </Text>
                  </Pressable>
                );
              })}
              <Pressable
                onPress={fillSample}
                style={[styles.sampleBtn, { backgroundColor: theme.primarySoft, borderColor: theme.primaryBorder }]}
              >
                <AppIcon name="sparkle" size={13} color={theme.primary} weight="fill" />
                <Text style={[styles.sampleText, { color: theme.primary }]}>Mẫu thử</Text>
              </Pressable>
            </View>

            <TextInput
              value={text}
              onChangeText={setText}
              accessibilityLabel="Nội dung bài review từ mạng xã hội"
              placeholder={`Dán nội dung bài review quán ăn, quán cafe hoặc khách sạn tại ${activeDestination.name}...`}
              placeholderTextColor={theme.muted}
              multiline
              style={[styles.input, { backgroundColor: theme.surface, borderColor: theme.border, color: theme.ink }]}
            />

            {!!error && (
              <View style={[styles.errorBox, { backgroundColor: theme.dangerSoft, borderColor: theme.dangerBorder }]}>
                <AppIcon name="warning" size={17} color={theme.danger} weight="fill" />
                <Text style={[styles.errorText, { color: theme.danger }]}>{error}</Text>
              </View>
            )}

            <ActionButton
              label={busy ? 'Đang phân tích bài viết...' : 'Phân tích & Trích xuất địa điểm'}
              icon="sparkle"
              loading={busy}
              onPress={() => void handleExtract()}
            />

            {result && (
              <View style={{ gap: 10 }}>
                <View style={[styles.slotBox, { backgroundColor: theme.primarySoft, borderColor: theme.primaryBorder }]}>
                  <View style={styles.slotHead}>
                    <AppIcon name="checkCircle" size={16} color={theme.primary} weight="fill" />
                    <View style={{ flex: 1 }}>
                      <ChatMarkdownText
                        content={result.summary}
                        compact
                        baseTextStyle={{ ...styles.slotTitle, color: theme.primary }}
                      />
                    </View>
                  </View>
                  <Text style={[styles.slotSub, { color: theme.inkSecondary }]}>
                    Khung giờ gợi ý: {result.recommended_time_slot}
                  </Text>
                </View>

                <PlaceCardV3
                  place={result.place}
                  onAddPress={() => setAddSheetOpen(true)}
                  addLabel={result.place.category === 'STAY' ? 'Chọn lưu trú' : 'Thêm vào chuyến đi'}
                />

                <View style={styles.resultActions}>
                  <ActionButton
                    label="Lưu vào Yêu thích"
                    icon="heart"
                    variant="secondary"
                    style={{ flex: 1 }}
                    onPress={() => {
                      void toggleSavePlace(result.place);
                      setFeedbackMsg(`Đã lưu "${result.place.name}" vào mục Đã Lưu trong Hồ Sơ.`);
                    }}
                  />
                  <ActionButton
                    label="Thêm vào lịch"
                    icon="plus"
                    style={{ flex: 1 }}
                    onPress={() => setAddSheetOpen(true)}
                  />
                </View>

                {!!feedbackMsg && (
                  <View style={[styles.successBox, { backgroundColor: theme.successSoft, borderColor: theme.successBorder }]}>
                    <AppIcon name="checkCircle" size={16} color={theme.success} weight="fill" />
                    <Text style={[styles.successText, { color: theme.success }]}>{feedbackMsg}</Text>
                  </View>
                )}
              </View>
            )}
          </ScrollView>
        </View>
      </View>

      <AddToTripSheet
        visible={addSheetOpen}
        place={result?.place ?? null}
        onClose={() => setAddSheetOpen(false)}
        onAdded={(_, msg) => setFeedbackMsg(msg)}
        onRequestNewTrip={() => {
          setAddSheetOpen(false);
          onClose();
          onRequestNewTrip?.();
        }}
      />
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'flex-end' },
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
  },
  header: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  eyebrow: { fontSize: 10.5, fontFamily: fonts.monoBold, letterSpacing: 0.5 },
  title: { fontSize: 19, fontFamily: fonts.sansBold, letterSpacing: -0.3 },
  closeBtn: {
    width: surfaceMetrics.closeBtnSize,
    height: surfaceMetrics.closeBtnSize,
    borderRadius: surfaceMetrics.controlRadius,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  body: { gap: 12, paddingBottom: 16 },
  desc: { fontSize: 13, fontFamily: fonts.sans, lineHeight: 19 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 7, alignItems: 'center' },
  chip: {
    minHeight: surfaceMetrics.chipHeight,
    paddingHorizontal: 11,
    borderRadius: surfaceMetrics.chipRadius,
    borderWidth: 1,
    justifyContent: 'center',
  },
  chipText: { fontSize: 11.5, fontFamily: fonts.monoBold },
  sampleBtn: {
    marginLeft: 'auto',
    minHeight: surfaceMetrics.chipHeight,
    paddingHorizontal: 10,
    borderRadius: surfaceMetrics.chipRadius,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  sampleText: { fontSize: 12, fontFamily: fonts.sansBold },
  input: {
    borderRadius: surfaceMetrics.controlRadius,
    borderWidth: 1,
    padding: 13,
    minHeight: 108,
    fontSize: 14,
    fontFamily: fonts.sans,
    textAlignVertical: 'top',
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    padding: 11,
    borderRadius: surfaceMetrics.controlRadius,
  },
  errorText: { flex: 1, fontSize: 13, fontFamily: fonts.sansSemiBold },
  slotBox: {
    borderWidth: 1,
    padding: 12,
    borderRadius: surfaceMetrics.controlRadius,
    gap: 4,
  },
  slotHead: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  slotTitle: { flex: 1, fontSize: 13.5, fontFamily: fonts.sansBold },
  slotSub: { fontSize: 12, fontFamily: fonts.sans },
  resultActions: { flexDirection: 'row', gap: 10 },
  successBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    padding: 11,
    borderRadius: surfaceMetrics.controlRadius,
  },
  successText: { flex: 1, fontSize: 13, fontFamily: fonts.sansBold },
});
