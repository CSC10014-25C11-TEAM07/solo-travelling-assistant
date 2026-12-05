import { Ionicons } from '@expo/vector-icons';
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

import {
  ActionButton,
  BadgePill,
  cardShadow,
  type IoniconName,
} from '@/components/ui/travel-primitives';
import {
  quickAdaptDecide,
  quickAdaptPropose,
  type EnrichedTrip,
  type QuickAdaptOption,
  type QuickAdaptProposal,
  type QuickAdaptScenario,
} from '@/services/v2-api';
import { useAppTheme } from '@/theme/ThemeProvider';
import { radius, spacing, type AppPalette } from '@/theme/highland';

const SCENARIOS: {
  id: QuickAdaptScenario;
  icon: IoniconName;
  label: string;
  desc: string;
}[] = [
  { id: 'RAIN', icon: 'rainy-outline', label: 'Trời mưa', desc: 'Tìm mái che / điểm trong nhà gần nhất' },
  { id: 'FATIGUE', icon: 'cafe-outline', label: 'Mệt / Nghỉ thêm', desc: 'Nghỉ hồi sức + giữ giờ về an toàn' },
  { id: 'TRAFFIC_INCIDENT', icon: 'alert-circle-outline', label: 'Kẹt xe / Đèo', desc: 'Đổi sang Đèo Mimosa hoặc tuyến vòng' },
  { id: 'VEHICLE_FUEL', icon: 'construct-outline', label: 'Xăng / Sửa xe', desc: 'Chèn cây xăng / tiệm sửa xe gần GPS' },
  { id: 'CUSTOM_AI', icon: 'chatbubble-ellipses-outline', label: 'Nhắn AI tự do', desc: 'VD: Quán này đông quá, đổi chỗ vắng hơn' },
];

export function QuickAdaptSheet({
  visible,
  onClose,
  itineraryId,
  dayNumber,
  baseVersion,
  currentLat,
  currentLng,
  initialScenario,
  onApplied,
  onPreviewOption,
}: {
  visible: boolean;
  onClose: () => void;
  itineraryId: string;
  dayNumber: number;
  baseVersion: number;
  currentLat?: number | null;
  currentLng?: number | null;
  initialScenario?: QuickAdaptScenario | null;
  onApplied: (updated: EnrichedTrip) => void;
  onPreviewOption?: (opt: QuickAdaptOption | null) => void;
}) {
  const { theme } = useAppTheme();
  const s = useMemo(() => createStyles(theme), [theme]);

  const [scenario, setScenario] = useState<QuickAdaptScenario>(initialScenario || 'RAIN');
  const [extraRest, setExtraRest] = useState(60);
  const [customNote, setCustomNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [applyingId, setApplyingId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [proposal, setProposal] = useState<QuickAdaptProposal | null>(null);

  useEffect(() => {
    if (!visible) return;
    let active = true;
    void Promise.resolve().then(() => {
      if (!active) return;
      setError('');
      setProposal(null);
      if (initialScenario) {
        setScenario(initialScenario);
        if (initialScenario !== 'CUSTOM_AI') {
          void runPropose(initialScenario);
        }
      }
    });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, initialScenario]);

  async function runPropose(targetScenario: QuickAdaptScenario = scenario) {
    setBusy(true);
    setError('');
    setProposal(null);
    try {
      const res = await quickAdaptPropose(itineraryId, {
        scenario: targetScenario,
        day_number: dayNumber,
        base_version: baseVersion,
        current_lat: currentLat,
        current_lng: currentLng,
        extra_rest_minutes: extraRest,
        user_note: customNote.trim(),
      });
      setProposal(res);
      if (onPreviewOption && res.options[0]) {
        onPreviewOption(res.options[0]);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không thể tạo phương án điều chỉnh.');
    } finally {
      setBusy(false);
    }
  }

  async function applyOption(option: QuickAdaptOption) {
    if (!proposal) return;
    setApplyingId(option.option_id);
    setError('');
    try {
      const result = await quickAdaptDecide(proposal.proposal_id, 'ACCEPT', option.option_id);
      onPreviewOption?.(null);
      onApplied(result);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Chưa thể áp dụng phương án.');
    } finally {
      setApplyingId(null);
    }
  }

  async function rejectAndClose() {
    if (proposal) {
      try {
        await quickAdaptDecide(proposal.proposal_id, 'REJECT');
      } catch {
        // ignore reject error on dismiss
      }
    }
    onPreviewOption?.(null);
    onClose();
  }

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={rejectAndClose}>
      <View style={s.backdrop}>
        <View style={[s.sheet, cardShadow(theme)]}>
          <View style={s.handle} />
          <View style={s.header}>
            <View style={{ flex: 1, gap: 2 }}>
              <View style={s.eyebrowRow}>
                <Ionicons name="flash" size={13} color={theme.accentDark} />
                <Text style={s.eyebrow}>1-TAP ADAPT · NGÀY {dayNumber}</Text>
              </View>
              <Text accessibilityRole="header" style={s.title}>
                Thích ứng hành trình tức thì
              </Text>
            </View>
            <Pressable
              onPress={rejectAndClose}
              accessibilityRole="button"
              accessibilityLabel="Đóng bảng thích ứng"
              style={({ pressed }) => [s.closeBtn, pressed && { opacity: 0.78 }]}
            >
              <Ionicons name="close" size={18} color={theme.ink} />
            </Pressable>
          </View>

          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={s.scrollBody}>
            {/* Scenario 1-tap chips */}
            <View style={s.chipGrid}>
              {SCENARIOS.map(item => {
                const active = scenario === item.id;
                return (
                  <Pressable
                    key={item.id}
                    onPress={() => {
                      setScenario(item.id);
                      if (item.id !== 'CUSTOM_AI') {
                        void runPropose(item.id);
                      } else {
                        setProposal(null);
                      }
                    }}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    style={[s.scenarioChip, active && s.scenarioChipActive]}
                  >
                    <Ionicons
                      name={item.icon}
                      size={16}
                      color={active ? theme.onPine : theme.muted}
                    />
                    <Text style={[s.chipLabel, active && s.chipLabelActive]}>{item.label}</Text>
                  </Pressable>
                );
              })}
            </View>

            {/* Extra controls for FATIGUE */}
            {scenario === 'FATIGUE' && (
              <View style={s.subControl}>
                <Text style={s.subLabel}>Bạn muốn nghỉ thêm bao lâu?</Text>
                <View style={s.restRow}>
                  {[30, 60, 90, 120].map(mins => {
                    const active = extraRest === mins;
                    return (
                      <Pressable
                        key={mins}
                        onPress={() => setExtraRest(mins)}
                        style={[s.miniPill, active && s.miniPillActive]}
                      >
                        <Text style={[s.miniPillText, active && { color: theme.onPine }]}>
                          +{mins}p
                        </Text>
                      </Pressable>
                    );
                  })}
                  <Pressable onPress={() => void runPropose('FATIGUE')} style={s.recalcBtn}>
                    <Text style={s.recalcText}>Tính lại</Text>
                  </Pressable>
                </View>
              </View>
            )}

            {/* Extra controls for CUSTOM_AI */}
            {scenario === 'CUSTOM_AI' && (
              <View style={s.subControl}>
                <Text style={s.subLabel}>Nói cho AI biết bạn muốn đổi gì:</Text>
                <TextInput
                  value={customNote}
                  onChangeText={setCustomNote}
                  accessibilityLabel="Mô tả yêu cầu thay đổi lịch trình"
                  placeholder="VD: Quán này đông quá, đổi quán cafe view thông vắng hơn gần đây..."
                  placeholderTextColor={theme.muted}
                  style={s.input}
                  multiline
                />
                <ActionButton
                  label="Nhờ AI tìm phương án thay thế"
                  icon="sparkles-outline"
                  variant="accent"
                  onPress={() => void runPropose('CUSTOM_AI')}
                />
              </View>
            )}

            {busy && (
              <View style={s.loadingBox}>
                <ActivityIndicator color={theme.pine} size="large" />
                <Text style={s.loadingText}>
                  AI đang quét vị trí hiện tại, giờ mở cửa & ràng buộc an toàn…
                </Text>
              </View>
            )}

            {!!error && (
              <View accessibilityRole="alert" style={s.errorBox}>
                <Ionicons name="alert-circle-outline" size={18} color={theme.danger} />
                <Text style={s.errorText}>{error}</Text>
              </View>
            )}

            {proposal && !busy && (
              <View style={{ gap: 12 }}>
                <View style={s.aiBanner}>
                  <Text style={s.bannerTitle}>{proposal.headline}</Text>
                  <View style={s.bannerTipRow}>
                    <Ionicons
                      name="shield-checkmark-outline"
                      size={15}
                      color={theme.pine}
                      style={{ marginTop: 2 }}
                    />
                    <Text style={s.bannerTip}>{proposal.rider_safety_tip}</Text>
                  </View>
                </View>

                {proposal.options.map((opt, idx) => (
                  <View
                    key={opt.option_id}
                    style={[s.optionCard, opt.safety_first && s.safetyCard, cardShadow(theme)]}
                  >
                    <View style={s.optHeader}>
                      <View
                        style={[
                          s.optLetter,
                          opt.safety_first && { backgroundColor: theme.dangerSolid },
                        ]}
                      >
                        <Text
                          style={[
                            s.optLetterText,
                            opt.safety_first && { color: theme.onDangerSolid },
                          ]}
                        >
                          {String.fromCharCode(65 + idx)}
                        </Text>
                      </View>
                      <View style={{ flex: 1, gap: 3 }}>
                        <View style={s.optBadgeRow}>
                          <BadgePill
                            label={opt.badge}
                            color={opt.safety_first ? theme.danger : theme.pine}
                            bg={opt.safety_first ? theme.dangerSoft : theme.pineSoft}
                          />
                          <Text style={s.optEta}>Về: {opt.estimated_end_time}</Text>
                        </View>
                        <Text style={s.optTitle}>{opt.title}</Text>
                      </View>
                    </View>

                    <Text style={s.optSummary}>{opt.summary}</Text>

                    <View style={s.diffBox}>
                      {opt.diff_items.map((d, i) => (
                        <View key={i} style={s.diffRow}>
                          <Text style={s.diffLabel}>{d.label}:</Text>
                          <Text style={s.diffDetail}>{d.detail}</Text>
                        </View>
                      ))}
                    </View>

                    <Text style={s.optMeta}>
                      <Text style={{ fontWeight: '800', color: theme.pine }}>Lý do: </Text>
                      {opt.reason}
                    </Text>
                    <Text style={s.optMeta}>
                      <Text style={{ fontWeight: '800', color: theme.warning }}>Đánh đổi: </Text>
                      {opt.tradeoff}
                    </Text>

                    <ActionButton
                      label={
                        applyingId === opt.option_id
                          ? 'Đang cập nhật lịch trình…'
                          : `Áp dụng Phương án ${String.fromCharCode(65 + idx)} ngay`
                      }
                      icon="checkmark-circle-outline"
                      variant="primary"
                      loading={applyingId === opt.option_id}
                      disabled={!!applyingId && applyingId !== opt.option_id}
                      onPress={() => void applyOption(opt)}
                      style={
                        opt.safety_first
                          ? { backgroundColor: theme.dangerSolid }
                          : undefined
                      }
                    />
                  </View>
                ))}

                <ActionButton
                  label="Giữ nguyên lịch trình hiện tại"
                  variant="secondary"
                  onPress={rejectAndClose}
                />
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
    backdrop: {
      flex: 1,
      backgroundColor: t.scrim,
      justifyContent: 'flex-end',
    },
    sheet: {
      backgroundColor: t.bg,
      borderTopLeftRadius: radius.xxl,
      borderTopRightRadius: radius.xxl,
      borderTopWidth: 1,
      borderColor: t.border,
      maxHeight: '89%',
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
      marginBottom: 12,
    },
    header: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 14 },
    eyebrowRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
    eyebrow: { fontSize: 11, fontWeight: '800', color: t.accentDark, letterSpacing: 0.7 },
    title: { fontSize: 21, fontWeight: '900', color: t.ink, letterSpacing: -0.3 },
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
    scrollBody: { gap: 14, paddingBottom: 16 },
    chipGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    scenarioChip: {
      minHeight: 42,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingHorizontal: 13,
      paddingVertical: 9,
      borderRadius: radius.md,
      backgroundColor: t.surface,
      borderWidth: 1,
      borderColor: t.border,
    },
    scenarioChipActive: { backgroundColor: t.pine, borderColor: t.pine },
    chipLabel: { fontSize: 13, fontWeight: '700', color: t.ink },
    chipLabelActive: { color: t.onPine },
    subControl: {
      backgroundColor: t.surface,
      borderRadius: radius.lg,
      padding: 14,
      borderWidth: 1,
      borderColor: t.border,
      gap: 10,
    },
    subLabel: { fontSize: 13, fontWeight: '700', color: t.ink },
    restRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center' },
    miniPill: {
      minHeight: 40,
      paddingHorizontal: 13,
      borderRadius: radius.sm,
      backgroundColor: t.surfaceMuted,
      borderWidth: 1,
      borderColor: t.border,
      justifyContent: 'center',
    },
    miniPillActive: { backgroundColor: t.pine, borderColor: t.pine },
    miniPillText: { fontSize: 13, fontWeight: '700', color: t.ink, fontVariant: ['tabular-nums'] },
    recalcBtn: {
      marginLeft: 'auto',
      minHeight: 40,
      paddingHorizontal: 14,
      borderRadius: radius.sm,
      backgroundColor: t.accent,
      justifyContent: 'center',
    },
    recalcText: { color: t.onAccent, fontWeight: '800', fontSize: 13 },
    input: {
      backgroundColor: t.surfaceSubtle,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: t.border,
      padding: 12,
      fontSize: 14,
      color: t.ink,
      minHeight: 76,
      textAlignVertical: 'top',
    },
    loadingBox: { alignItems: 'center', paddingVertical: 28, gap: 10 },
    loadingText: { fontSize: 13, color: t.muted, textAlign: 'center', lineHeight: 19 },
    errorBox: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      backgroundColor: t.dangerSoft,
      borderColor: t.dangerBorder,
      borderWidth: 1,
      borderRadius: radius.md,
      padding: 12,
    },
    errorText: { flex: 1, color: t.danger, fontSize: 13, fontWeight: '600' },
    aiBanner: {
      backgroundColor: t.pineSoft,
      borderRadius: radius.lg,
      padding: 14,
      gap: 6,
      borderWidth: 1,
      borderColor: t.pineBorder,
      borderLeftWidth: 4,
      borderLeftColor: t.pine,
    },
    bannerTitle: { fontSize: 15, fontWeight: '800', color: t.ink },
    bannerTipRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 6 },
    bannerTip: { flex: 1, fontSize: 12, color: t.inkSecondary, lineHeight: 18 },
    optionCard: {
      backgroundColor: t.surface,
      borderRadius: radius.xl,
      padding: spacing.md,
      borderWidth: 1,
      borderColor: t.border,
      gap: 10,
    },
    safetyCard: { borderColor: t.danger, borderWidth: 1.5 },
    optHeader: { flexDirection: 'row', gap: 10, alignItems: 'center' },
    optLetter: {
      width: 36,
      height: 36,
      borderRadius: 11,
      backgroundColor: t.pine,
      alignItems: 'center',
      justifyContent: 'center',
    },
    optLetterText: { color: t.onPine, fontSize: 16, fontWeight: '900' },
    optBadgeRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      gap: 6,
    },
    optEta: { fontSize: 12, fontWeight: '800', color: t.accentDark, fontVariant: ['tabular-nums'] },
    optTitle: { fontSize: 16, fontWeight: '800', color: t.ink },
    optSummary: { fontSize: 13, color: t.inkSecondary, lineHeight: 19 },
    diffBox: {
      backgroundColor: t.surfaceSubtle,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: t.border,
      padding: 10,
      gap: 5,
    },
    diffRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 4 },
    diffLabel: { fontSize: 12, fontWeight: '800', color: t.ink },
    diffDetail: { fontSize: 12, color: t.muted, flexShrink: 1 },
    optMeta: { fontSize: 12, color: t.inkSecondary, lineHeight: 18 },
  });
