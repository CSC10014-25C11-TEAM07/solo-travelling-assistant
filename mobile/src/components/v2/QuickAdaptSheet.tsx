import { useEffect, useState } from 'react';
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
  quickAdaptDecide,
  quickAdaptPropose,
  type EnrichedTrip,
  type QuickAdaptOption,
  type QuickAdaptProposal,
  type QuickAdaptScenario,
} from '@/services/v2-api';
import { highland } from '@/theme/highland';

const SCENARIOS: {
  id: QuickAdaptScenario;
  emoji: string;
  label: string;
  desc: string;
}[] = [
  { id: 'RAIN', emoji: '🌧️', label: 'Trời mưa', desc: 'Tìm mái che / điểm trong nhà gần nhất' },
  { id: 'FATIGUE', emoji: '😴', label: 'Mệt / Nghỉ thêm', desc: 'Nghỉ hồi sức + giữ giờ về an toàn' },
  { id: 'TRAFFIC_INCIDENT', emoji: '🚧', label: 'Kẹt xe / Tai nạn', desc: 'Đổi sang Đèo Mimosa hoặc tuyến vòng' },
  { id: 'VEHICLE_FUEL', emoji: '⛽', label: 'Xăng / Sửa xe', desc: 'Chèn cây xăng / tiệm sửa xe gần GPS' },
  { id: 'CUSTOM_AI', emoji: '💬', label: 'Nhắn AI tự do', desc: 'VD: Quán này đông quá, đổi chỗ vắng hơn' },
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
        <View style={s.sheet}>
          <View style={s.handle} />
          <View style={s.header}>
            <View style={{ flex: 1 }}>
              <Text style={s.eyebrow}>⚡ 1-TAP ADAPT · NGÀY {dayNumber}</Text>
              <Text style={s.title}>Thích ứng hành trình tức thì</Text>
            </View>
            <Pressable onPress={rejectAndClose} style={s.closeBtn}>
              <Text style={s.closeText}>Đóng</Text>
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
                    style={[s.scenarioChip, active && s.scenarioChipActive]}
                  >
                    <Text style={s.chipEmoji}>{item.emoji}</Text>
                    <Text style={[s.chipLabel, active && s.chipLabelActive]}>{item.label}</Text>
                  </Pressable>
                );
              })}
            </View>

            {/* Extra controls for FATIGUE or CUSTOM_AI */}
            {scenario === 'FATIGUE' && (
              <View style={s.subControl}>
                <Text style={s.subLabel}>Bạn muốn nghỉ thêm bao lâu?</Text>
                <View style={s.restRow}>
                  {[30, 60, 90, 120].map(mins => (
                    <Pressable
                      key={mins}
                      onPress={() => {
                        setExtraRest(mins);
                      }}
                      style={[s.miniPill, extraRest === mins && s.miniPillActive]}
                    >
                      <Text style={[s.miniPillText, extraRest === mins && { color: '#FFF' }]}>
                        +{mins}p
                      </Text>
                    </Pressable>
                  ))}
                  <Pressable onPress={() => void runPropose('FATIGUE')} style={s.recalcBtn}>
                    <Text style={s.recalcText}>Tính lại</Text>
                  </Pressable>
                </View>
              </View>
            )}

            {scenario === 'CUSTOM_AI' && (
              <View style={s.subControl}>
                <Text style={s.subLabel}>Nói cho AI biết bạn muốn đổi gì:</Text>
                <TextInput
                  value={customNote}
                  onChangeText={setCustomNote}
                  placeholder="VD: Quán này đông quá, đổi quán cafe view thông vắng hơn gần đây..."
                  placeholderTextColor={highland.muted}
                  style={s.input}
                  multiline
                />
                <Pressable onPress={() => void runPropose('CUSTOM_AI')} style={s.primaryBtn}>
                  <Text style={s.primaryBtnText}>✨ Nhờ AI tìm phương án thay thế</Text>
                </Pressable>
              </View>
            )}

            {busy && (
              <View style={s.loadingBox}>
                <ActivityIndicator color={highland.pine} size="large" />
                <Text style={s.loadingText}>
                  AI đang quét vị trí hiện tại, giờ mở cửa & ràng buộc an toàn…
                </Text>
              </View>
            )}

            {!!error && (
              <View style={s.errorBox}>
                <Text style={s.errorText}>{error}</Text>
              </View>
            )}

            {proposal && !busy && (
              <View style={{ gap: 12 }}>
                <View style={s.aiBanner}>
                  <Text style={s.bannerTitle}>{proposal.headline}</Text>
                  <Text style={s.bannerTip}>🛡️ {proposal.rider_safety_tip}</Text>
                </View>

                {proposal.options.map((opt, idx) => (
                  <View
                    key={opt.option_id}
                    style={[s.optionCard, opt.safety_first && s.safetyCard]}
                  >
                    <View style={s.optHeader}>
                      <View style={[s.optLetter, opt.safety_first && { backgroundColor: highland.danger }]}>
                        <Text style={s.optLetterText}>{String.fromCharCode(65 + idx)}</Text>
                      </View>
                      <View style={{ flex: 1 }}>
                        <View style={s.optBadgeRow}>
                          <Text
                            style={[
                              s.optBadge,
                              opt.safety_first && { color: highland.danger, backgroundColor: highland.dangerSoft },
                            ]}
                          >
                            {opt.badge}
                          </Text>
                          <Text style={s.optEta}>Về dự kiến: {opt.estimated_end_time}</Text>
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
                      <Text style={{ fontWeight: '700', color: highland.pine }}>Lý do: </Text>
                      {opt.reason}
                    </Text>
                    <Text style={s.optMeta}>
                      <Text style={{ fontWeight: '700', color: highland.warning }}>Đánh đổi: </Text>
                      {opt.tradeoff}
                    </Text>

                    <Pressable
                      disabled={!!applyingId}
                      onPress={() => void applyOption(opt)}
                      style={({ pressed }) => [
                        s.applyBtn,
                        opt.safety_first && { backgroundColor: highland.danger },
                        pressed && { opacity: 0.85 },
                      ]}
                    >
                      <Text style={s.applyBtnText}>
                        {applyingId === opt.option_id
                          ? 'Đang cập nhật lịch trình…'
                          : `✓ Áp dụng Phương án ${String.fromCharCode(65 + idx)} ngay`}
                      </Text>
                    </Pressable>
                  </View>
                ))}

                <Pressable onPress={rejectAndClose} style={s.keepOldBtn}>
                  <Text style={s.keepOldText}>Giữ nguyên lịch trình hiện tại</Text>
                </Pressable>
              </View>
            )}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(10,30,28,0.48)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: highland.bg,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    maxHeight: '88%',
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
    backgroundColor: highland.border,
    alignSelf: 'center',
    marginBottom: 12,
  },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 14 },
  eyebrow: { fontSize: 11, fontWeight: '800', color: highland.accent, letterSpacing: 0.6 },
  title: { fontSize: 21, fontWeight: '800', color: highland.ink },
  closeBtn: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
    backgroundColor: highland.surface,
    borderWidth: 1,
    borderColor: highland.border,
  },
  closeText: { fontSize: 13, fontWeight: '700', color: highland.ink },
  scrollBody: { gap: 14, paddingBottom: 16 },
  chipGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  scenarioChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 14,
    backgroundColor: highland.surface,
    borderWidth: 1,
    borderColor: highland.border,
  },
  scenarioChipActive: { backgroundColor: highland.pine, borderColor: highland.pine },
  chipEmoji: { fontSize: 15 },
  chipLabel: { fontSize: 13, fontWeight: '700', color: highland.ink },
  chipLabelActive: { color: '#FFF' },
  subControl: {
    backgroundColor: highland.surface,
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: highland.border,
    gap: 10,
  },
  subLabel: { fontSize: 13, fontWeight: '700', color: highland.ink },
  restRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center' },
  miniPill: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: highland.surfaceMuted,
  },
  miniPillActive: { backgroundColor: highland.pine },
  miniPillText: { fontSize: 13, fontWeight: '700', color: highland.ink },
  recalcBtn: {
    marginLeft: 'auto',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: highland.accent,
  },
  recalcText: { color: '#FFF', fontWeight: '800', fontSize: 13 },
  input: {
    backgroundColor: highland.bg,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: highland.border,
    padding: 12,
    fontSize: 14,
    color: highland.ink,
    minHeight: 72,
    textAlignVertical: 'top',
  },
  primaryBtn: {
    backgroundColor: highland.accent,
    paddingVertical: 12,
    borderRadius: 14,
    alignItems: 'center',
  },
  primaryBtnText: { color: '#FFF', fontWeight: '800', fontSize: 14 },
  loadingBox: { alignItems: 'center', paddingVertical: 28, gap: 10 },
  loadingText: { fontSize: 13, color: highland.muted, textAlign: 'center' },
  errorBox: { backgroundColor: highland.dangerSoft, borderRadius: 14, padding: 12 },
  errorText: { color: highland.danger, fontSize: 13, fontWeight: '600' },
  aiBanner: {
    backgroundColor: highland.pineSoft,
    borderRadius: 16,
    padding: 14,
    gap: 5,
    borderLeftWidth: 4,
    borderLeftColor: highland.pine,
  },
  bannerTitle: { fontSize: 15, fontWeight: '800', color: highland.ink },
  bannerTip: { fontSize: 12, color: highland.inkSecondary, lineHeight: 18 },
  optionCard: {
    backgroundColor: highland.surface,
    borderRadius: 18,
    padding: 15,
    borderWidth: 1,
    borderColor: highland.border,
    gap: 10,
  },
  safetyCard: { borderColor: highland.danger, borderWidth: 1.5 },
  optHeader: { flexDirection: 'row', gap: 10, alignItems: 'center' },
  optLetter: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: highland.pine,
    alignItems: 'center',
    justifyContent: 'center',
  },
  optLetterText: { color: '#FFF', fontSize: 16, fontWeight: '800' },
  optBadgeRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 6 },
  optBadge: {
    fontSize: 10,
    fontWeight: '800',
    color: highland.pine,
    backgroundColor: highland.pineSoft,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
    overflow: 'hidden',
  },
  optEta: { fontSize: 12, fontWeight: '700', color: highland.accent },
  optTitle: { fontSize: 16, fontWeight: '800', color: highland.ink, marginTop: 2 },
  optSummary: { fontSize: 13, color: highland.inkSecondary, lineHeight: 19 },
  diffBox: {
    backgroundColor: highland.bg,
    borderRadius: 12,
    padding: 10,
    gap: 4,
  },
  diffRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 4 },
  diffLabel: { fontSize: 12, fontWeight: '700', color: highland.ink },
  diffDetail: { fontSize: 12, color: highland.muted, flexShrink: 1 },
  optMeta: { fontSize: 12, color: highland.inkSecondary, lineHeight: 18 },
  applyBtn: {
    backgroundColor: highland.pine,
    paddingVertical: 13,
    borderRadius: 14,
    alignItems: 'center',
    marginTop: 4,
  },
  applyBtnText: { color: '#FFF', fontSize: 14, fontWeight: '800' },
  keepOldBtn: {
    paddingVertical: 12,
    borderRadius: 14,
    alignItems: 'center',
    backgroundColor: highland.surface,
    borderWidth: 1,
    borderColor: highland.border,
  },
  keepOldText: { color: highland.ink, fontSize: 14, fontWeight: '700' },
});
