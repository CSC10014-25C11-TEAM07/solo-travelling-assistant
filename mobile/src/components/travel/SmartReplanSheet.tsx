import { useState } from 'react';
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
import {
  applyReplanV3,
  proposeReplanV3,
  type EssentialKindV3,
  type ReplanProposalV3,
  type ReplanScenarioV3,
  type TripDetailV3,
} from '@/services/travel-api';
import { useAppTheme } from '@/theme/ThemeProvider';
import { fonts, spacing, surfaceMetrics, type AppIconName } from '@/theme/highland';

const SCENARIOS: {
  id: ReplanScenarioV3;
  label: string;
  desc: string;
  icon: AppIconName;
}[] = [
  { id: 'WEATHER_RAIN', label: 'Trời mưa', desc: 'Đổi điểm ngoài trời sang không gian có mái che', icon: 'umbrella' },
  { id: 'RUNNING_LATE', label: 'Khởi hành trễ', desc: 'Dời khung giờ & cân đối lại các điểm còn lại', icon: 'clock' },
  { id: 'LIGHTEN_DAY', label: 'Nhẹ lịch hơn', desc: 'Lược bớt điểm xa để có thêm thời gian nghỉ ngơi', icon: 'leaf' },
  { id: 'SWAP_PLACE', label: 'Đổi điểm gần đây', desc: 'Thay điểm tiếp theo bằng lựa chọn chất lượng gần hơn', icon: 'swap' },
  { id: 'NEARBY_ESSENTIAL', label: 'Tiện ích quanh đây', desc: 'Chèn nhanh nhà thuốc, trạm sạc EV, cây xăng, sửa xe, trạm dừng', icon: 'shield' },
  { id: 'FREEFORM_AI', label: 'Yêu cầu tùy chỉnh', desc: 'Nhập nhu cầu cụ thể để AI đề xuất phương án', icon: 'sparkle' },
];

const ESSENTIAL_KINDS: { id: EssentialKindV3; label: string }[] = [
  { id: 'PHARMACY', label: 'Nhà thuốc' },
  { id: 'HOSPITAL', label: 'Bệnh viện' },
  { id: 'EV_CHARGING', label: 'Trạm sạc EV' },
  { id: 'FUEL', label: 'Trạm xăng' },
  { id: 'REPAIR', label: 'Sửa xe / Vá vỏ' },
  { id: 'REST_STOP', label: 'Trạm dừng chân' },
  { id: 'ATM', label: 'ATM / Ngân hàng' },
  { id: 'PARKING', label: 'Bãi giữ xe' },
];

export function SmartReplanSheet({
  visible,
  tripId,
  dayNumber,
  initialScenario,
  initialNote,
  onClose,
  onApplied,
}: {
  visible: boolean;
  tripId: string;
  dayNumber: number;
  initialScenario?: ReplanScenarioV3;
  initialNote?: string;
  onClose: () => void;
  onApplied: (trip: TripDetailV3) => void;
}) {
  const { theme } = useAppTheme();
  const [scenario, setScenario] = useState<ReplanScenarioV3>(initialScenario || 'WEATHER_RAIN');
  const [delayMinutes, setDelayMinutes] = useState(60);
  const [essentialKind, setEssentialKind] = useState<EssentialKindV3>('PHARMACY');
  const [note, setNote] = useState(initialNote || '');
  const [proposal, setProposal] = useState<ReplanProposalV3 | null>(null);
  const [selectedOptionId, setSelectedOptionId] = useState<string>('');
  const [loading, setLoading] = useState(false);
  const [applying, setApplying] = useState(false);
  const [error, setError] = useState('');

  const [prevVisible, setPrevVisible] = useState(false);
  if (visible !== prevVisible) {
    setPrevVisible(visible);
    if (visible) {
      setProposal(null);
      setError('');
      setScenario(initialScenario || 'WEATHER_RAIN');
      setNote(initialNote || '');
    }
  }

  async function handlePropose(targetScenario?: ReplanScenarioV3) {
    const activeScen = targetScenario || scenario;
    setLoading(true);
    setError('');
    setProposal(null);
    try {
      const res = await proposeReplanV3(tripId, {
        day_number: dayNumber,
        scenario: activeScen,
        delay_minutes: activeScen === 'RUNNING_LATE' ? delayMinutes : undefined,
        essential_kind: activeScen === 'NEARBY_ESSENTIAL' ? essentialKind : undefined,
        user_note: note.trim(),
      });
      setProposal(res);
      setSelectedOptionId(res.options[0]?.option_id || '');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Chưa thể tạo phương án điều chỉnh.');
    } finally {
      setLoading(false);
    }
  }

  async function handleApply(decision: 'ACCEPT' | 'REJECT') {
    if (!proposal) return;
    setApplying(true);
    setError('');
    try {
      const res = await applyReplanV3(tripId, proposal.proposal_id, decision, selectedOptionId);
      if (decision === 'ACCEPT') {
        onApplied(res.trip);
      }
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Chưa thể áp dụng thay đổi.');
    } finally {
      setApplying(false);
    }
  }

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={[styles.backdrop, { backgroundColor: theme.scrim }]}>
        <View style={[styles.sheet, { backgroundColor: theme.bg, borderColor: theme.border }]}>
          <View style={[styles.handle, { backgroundColor: theme.borderStrong }]} />

          <View style={styles.header}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.eyebrow, { color: theme.primary }]}>
                ĐIỀU CHỈNH LỊCH TRÌNH · NGÀY {dayNumber}
              </Text>
              <Text accessibilityRole="header" style={[styles.title, { color: theme.ink }]}>
                Điều chỉnh thông minh
              </Text>
            </View>
            <Pressable
              onPress={onClose}
              accessibilityRole="button"
              accessibilityLabel="Đóng điều chỉnh lịch"
              style={[styles.closeBtn, { backgroundColor: theme.surface, borderColor: theme.border }]}
            >
              <AppIcon name="close" size={18} color={theme.ink} weight="bold" />
            </Pressable>
          </View>

          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.body}>
            {!proposal ? (
              <>
                <View style={styles.grid2}>
                  {SCENARIOS.map(sc => {
                    const active = scenario === sc.id;
                    return (
                      <Pressable
                        key={sc.id}
                        onPress={() => setScenario(sc.id)}
                        style={[
                          styles.scenCard,
                          {
                            backgroundColor: active ? theme.primarySoft : theme.surface,
                            borderColor: active ? theme.primary : theme.border,
                          },
                        ]}
                      >
                        <AppIcon
                          name={sc.icon}
                          size={20}
                          color={active ? theme.primary : theme.muted}
                          weight="fill"
                        />
                        <Text style={[styles.scenTitle, { color: active ? theme.primary : theme.ink }]}>
                          {sc.label}
                        </Text>
                        <Text style={[styles.scenDesc, { color: theme.muted }]} numberOfLines={2}>
                          {sc.desc}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>

                {scenario === 'RUNNING_LATE' && (
                  <View style={styles.subBox}>
                    <Text style={[styles.subLabel, { color: theme.ink }]}>Bạn bị trễ khoảng bao lâu?</Text>
                    <View style={styles.chipRow}>
                      {[30, 60, 90, 120].map(m => {
                        const active = delayMinutes === m;
                        return (
                          <Pressable
                            key={m}
                            onPress={() => setDelayMinutes(m)}
                            style={[
                              styles.chip,
                              {
                                backgroundColor: active ? theme.primary : theme.surface,
                                borderColor: active ? theme.primary : theme.border,
                              },
                            ]}
                          >
                            <Text style={[styles.chipText, { color: active ? theme.onPrimary : theme.ink }]}>
                              Trễ {m} phút
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  </View>
                )}

                {scenario === 'NEARBY_ESSENTIAL' && (
                  <View style={styles.subBox}>
                    <Text style={[styles.subLabel, { color: theme.ink }]}>Chọn tiện ích cần tìm gấp</Text>
                    <View style={styles.chipRow}>
                      {ESSENTIAL_KINDS.map(k => {
                        const active = essentialKind === k.id;
                        return (
                          <Pressable
                            key={k.id}
                            onPress={() => setEssentialKind(k.id)}
                            style={[
                              styles.chip,
                              {
                                backgroundColor: active ? theme.primary : theme.surface,
                                borderColor: active ? theme.primary : theme.border,
                              },
                            ]}
                          >
                            <Text style={[styles.chipText, { color: active ? theme.onPrimary : theme.ink }]}>
                              {k.label}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  </View>
                )}

                {scenario === 'FREEFORM_AI' && (
                  <View style={styles.subBox}>
                    <Text style={[styles.subLabel, { color: theme.ink }]}>Bạn muốn thay đổi thế nào?</Text>
                    <TextInput
                      value={note}
                      onChangeText={setNote}
                      multiline
                      placeholder="VD: Chiều nay trời lạnh muốn đổi sang quán cafe trong nhà và ăn lẩu sớm hơn..."
                      placeholderTextColor={theme.muted}
                      style={[
                        styles.noteInput,
                        { backgroundColor: theme.surface, borderColor: theme.border, color: theme.ink },
                      ]}
                    />
                  </View>
                )}

                {!!error && (
                  <View style={[styles.errBox, { backgroundColor: theme.dangerSoft, borderColor: theme.dangerBorder }]}>
                    <Text style={[styles.errText, { color: theme.danger }]}>{error}</Text>
                  </View>
                )}

                <ActionButton
                  label={loading ? 'Đang tính phương án phù hợp...' : 'Xem trước phương án điều chỉnh'}
                  icon="sparkle"
                  loading={loading}
                  onPress={() => void handlePropose()}
                />
              </>
            ) : (
              <>
                <View style={[styles.adviceBox, { backgroundColor: theme.primarySoft, borderColor: theme.primaryBorder }]}>
                  <Text style={[styles.adviceTitle, { color: theme.primary }]}>{proposal.headline}</Text>
                  <Text style={[styles.adviceText, { color: theme.inkSecondary }]}>{proposal.advice}</Text>
                </View>

                <View style={{ gap: 10 }}>
                  {proposal.options.map(opt => {
                    const active = selectedOptionId === opt.option_id;
                    return (
                      <Pressable
                        key={opt.option_id}
                        onPress={() => setSelectedOptionId(opt.option_id)}
                        style={[
                          styles.optCard,
                          {
                            backgroundColor: active ? theme.surface : theme.surface,
                            borderColor: active ? theme.primary : theme.border,
                            borderWidth: active ? 2 : 1,
                          },
                        ]}
                      >
                        <View style={styles.optHead}>
                          <View style={[styles.optBadge, { backgroundColor: theme.primarySoft }]}>
                            <Text style={[styles.optBadgeText, { color: theme.primary }]}>{opt.badge}</Text>
                          </View>
                          <Text style={[styles.optEnd, { color: theme.muted }]}>
                            Kết thúc ~{opt.estimated_end_time}
                          </Text>
                        </View>
                        <Text style={[styles.optTitle, { color: theme.ink }]}>{opt.title}</Text>
                        <Text style={[styles.optSummary, { color: theme.inkSecondary }]}>{opt.summary}</Text>

                        {opt.diff_items.length > 0 && (
                          <View style={[styles.diffList, { backgroundColor: theme.surfaceMuted }]}>
                            {opt.diff_items.map((d, idx) => (
                              <View key={idx} style={styles.diffRow}>
                                <Text style={[styles.diffLabel, { color: theme.primary }]}>{d.label}:</Text>
                                <Text style={[styles.diffDetail, { color: theme.ink }]}>{d.detail}</Text>
                              </View>
                            ))}
                          </View>
                        )}

                        {!!opt.tradeoff && (
                          <Text style={[styles.tradeoff, { color: theme.muted }]}>
                            Lưu ý: {opt.tradeoff}
                          </Text>
                        )}
                      </Pressable>
                    );
                  })}
                </View>

                {!!error && (
                  <View style={[styles.errBox, { backgroundColor: theme.dangerSoft, borderColor: theme.dangerBorder }]}>
                    <Text style={[styles.errText, { color: theme.danger }]}>{error}</Text>
                  </View>
                )}

                <View style={styles.footerStack}>
                  <ActionButton
                    label={applying ? 'Đang cập nhật lịch trình...' : 'Áp dụng phương án đã chọn'}
                    icon="checkCircle"
                    loading={applying}
                    onPress={() => void handleApply('ACCEPT')}
                  />
                  <View style={styles.secondaryRow}>
                    <ActionButton
                      label="Chọn tình huống khác"
                      variant="secondary"
                      style={{ flex: 1 }}
                      onPress={() => setProposal(null)}
                    />
                    <ActionButton
                      label="Giữ lịch cũ"
                      variant="secondary"
                      style={{ flex: 1 }}
                      onPress={() => void handleApply('REJECT')}
                    />
                  </View>
                </View>
              </>
            )}

            {loading && <ActivityIndicator size="small" color={theme.primary} />}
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
    gap: 12,
  },
  handle: {
    width: 42,
    height: 4,
    borderRadius: 2,
    alignSelf: 'center',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  eyebrow: {
    fontSize: 11,
    fontFamily: fonts.monoBold,
    letterSpacing: 0.4,
  },
  title: {
    fontSize: 20,
    fontFamily: fonts.sansBold,
  },
  closeBtn: {
    width: 36,
    height: 36,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  body: {
    gap: 14,
    paddingBottom: 16,
  },
  grid2: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  scenCard: {
    width: '47.5%',
    flexGrow: 1,
    padding: 12,
    borderRadius: surfaceMetrics.cardRadius,
    borderWidth: 1,
    gap: 5,
  },
  scenTitle: {
    fontSize: 14,
    fontFamily: fonts.sansBold,
  },
  scenDesc: {
    fontSize: 12,
    fontFamily: fonts.sans,
    lineHeight: 17,
  },
  subBox: {
    gap: 8,
  },
  subLabel: {
    fontSize: 13.5,
    fontFamily: fonts.sansBold,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    minHeight: 34,
    paddingHorizontal: 12,
    borderRadius: surfaceMetrics.chipRadius,
    borderWidth: 1,
    justifyContent: 'center',
  },
  chipText: {
    fontSize: 12.5,
    fontFamily: fonts.sansSemiBold,
  },
  noteInput: {
    minHeight: 84,
    borderRadius: surfaceMetrics.controlRadius,
    borderWidth: 1,
    padding: 12,
    fontSize: 14,
    fontFamily: fonts.sans,
    textAlignVertical: 'top',
  },
  adviceBox: {
    padding: 13,
    borderRadius: surfaceMetrics.cardRadius,
    borderWidth: 1,
    gap: 4,
  },
  adviceTitle: {
    fontSize: 14.5,
    fontFamily: fonts.sansBold,
  },
  adviceText: {
    fontSize: 13,
    fontFamily: fonts.sans,
    lineHeight: 19,
  },
  optCard: {
    padding: 14,
    borderRadius: surfaceMetrics.cardRadius,
    gap: 6,
  },
  optHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  optBadge: {
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: surfaceMetrics.chipRadius,
  },
  optBadgeText: {
    fontSize: 11,
    fontFamily: fonts.sansBold,
  },
  optEnd: {
    fontSize: 12,
    fontFamily: fonts.monoBold,
  },
  optTitle: {
    fontSize: 15,
    fontFamily: fonts.sansBold,
  },
  optSummary: {
    fontSize: 13,
    fontFamily: fonts.sans,
    lineHeight: 19,
  },
  diffList: {
    padding: 10,
    borderRadius: surfaceMetrics.controlRadius,
    gap: 5,
    marginTop: 2,
  },
  diffRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 4,
  },
  diffLabel: {
    fontSize: 12,
    fontFamily: fonts.sansBold,
  },
  diffDetail: {
    fontSize: 12,
    fontFamily: fonts.sans,
    flex: 1,
  },
  tradeoff: {
    fontSize: 12,
    fontFamily: fonts.sans,
  },
  errBox: {
    padding: 10,
    borderRadius: surfaceMetrics.controlRadius,
    borderWidth: 1,
  },
  errText: {
    fontSize: 13,
    fontFamily: fonts.sansSemiBold,
  },
  footerStack: {
    gap: 10,
  },
  secondaryRow: {
    flexDirection: 'row',
    gap: 10,
  },
});
