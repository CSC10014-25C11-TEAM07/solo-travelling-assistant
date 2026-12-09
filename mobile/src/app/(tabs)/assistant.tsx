import { BlurTargetView } from 'expo-blur';
import { router } from 'expo-router';
import { type ComponentRef, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AddToTripSheet } from '@/components/travel/AddToTripSheet';
import { AssistantPromptComposer } from '@/components/travel/AssistantPromptComposer';
import { PlaceCardV3 } from '@/components/travel/PlaceCardV3';
import { SmartReplanSheet } from '@/components/travel/SmartReplanSheet';
import { TripWizardModal } from '@/components/travel/TripWizardModal';
import { AppIcon } from '@/components/ui/AppIcon';
import { ActionButton, WeatherConditionIcon } from '@/components/ui/travel-primitives';
import { SocialImportModal } from '@/components/v2/SocialImportModal';
import { useTravel } from '@/features/travel/context';
import {
  applyReplanV3,
  clearAssistantHistoryV3,
  fetchAssistantHistoryV3,
  formatCurrencyVnd,
  sendAssistantChatV3,
  type AssistantMessageV3,
  type AssistantRichCardV3,
  type PlaceV3,
  type ReplanScenarioV3,
} from '@/services/travel-api';
import { useAppTheme } from '@/theme/ThemeProvider';
import { fonts, radius, spacing } from '@/theme/highland';

export default function AssistantConciergeScreen() {
  const { theme } = useAppTheme();
  const { activeDestination, activeTrip, refreshTrips, setActiveTrip } = useTravel();

  const [messages, setMessages] = useState<AssistantMessageV3[]>([]);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);

  const [addTarget, setAddTarget] = useState<PlaceV3 | null>(null);
  const [wizardOpen, setWizardOpen] = useState(false);
  const [socialOpen, setSocialOpen] = useState(false);
  const [replanCtx, setReplanCtx] = useState<{
    tripId: string;
    scenario: ReplanScenarioV3;
    note?: string;
  } | null>(null);
  const [toast, setToast] = useState('');
  const [deciding, setDeciding] = useState<string | null>(null);
  const [decisions, setDecisions] = useState<Record<string, string>>({});
  const [selectedPreviewOpts, setSelectedPreviewOpts] = useState<Record<string, string>>({});

  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const backdropRef = useRef<ComponentRef<typeof View>>(null);
  const seqRef = useRef(0);

  useEffect(() => {
    fetchAssistantHistoryV3()
      .then(list => setMessages(list))
      .catch(() => setMessages([]))
      .finally(() => setLoading(false));
  }, []);

  function showToast(msg: string) {
    setToast(msg);
    setTimeout(() => setToast(prev => (prev === msg ? '' : prev)), 3500);
  }

  async function handleSend(prompt: string) {
    const text = prompt.trim();
    if (!text || sending) return;

    seqRef.current += 1;
    const optimisticUser: AssistantMessageV3 = {
      message_id: `tmp-${seqRef.current}`,
      role: 'user',
      content: text,
      rich_cards: [],
      quick_replies: [],
      created_at: '',
    };
    setMessages(prev => [...prev, optimisticUser]);
    setSending(true);
    setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 80);

    try {
      const res = await sendAssistantChatV3({
        message: text,
        destination_id: activeDestination.destination_id,
        trip_id: activeTrip?.trip_id ?? null,
      });
      setMessages(prev => [...prev, res.message]);
      if ((res.intent === 'EXPENSE_LOG' || res.intent === 'LOG_EXPENSE') && activeTrip) {
        void refreshTrips(activeTrip.trip_id);
      }
      setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 100);
    } catch (e) {
      seqRef.current += 1;
      const errMsg: AssistantMessageV3 = {
        message_id: `err-${seqRef.current}`,
        role: 'assistant',
        content: e instanceof Error ? e.message : 'Chưa kết nối được trợ lý. Vui lòng thử lại.',
        rich_cards: [],
        quick_replies: [],
        created_at: '',
      };
      setMessages(prev => [...prev, errMsg]);
    } finally {
      setSending(false);
    }
  }

  async function handleClear() {
    try {
      await clearAssistantHistoryV3();
      setMessages([]);
      showToast('Đã làm mới cuộc trò chuyện.');
    } catch {
      // ignore
    }
  }

  const starterPrompts = [
    `Gợi ý quán ăn địa phương ngon tại ${activeDestination.name}`,
    `Thời tiết ${activeDestination.name} mấy ngày tới thế nào?`,
    `Lên kế hoạch du lịch ${activeDestination.name} 3 ngày`,
    activeTrip ? 'Tóm tắt lịch trình chuyến đi hiện tại của tôi' : `Quán cà phê view đẹp ở ${activeDestination.name}`,
  ];

  async function decidePreview(
    card: Extract<AssistantRichCardV3, { type: 'REPLAN_PREVIEW' }>,
    decision: 'ACCEPT' | 'REJECT',
    optionIdOverride?: string,
  ) {
    if (deciding || decisions[card.proposal_id]) return;
    setDeciding(card.proposal_id);
    try {
      const chosenOptionId = optionIdOverride || selectedPreviewOpts[card.proposal_id] || card.option_id;
      const result = await applyReplanV3(card.trip_id, card.proposal_id, decision, chosenOptionId);
      if (decision === 'ACCEPT') {
        if (activeTrip?.trip_id === result.trip.trip_id) setActiveTrip(result.trip);
        void refreshTrips(activeTrip?.trip_id);
        showToast(`Đã cập nhật lịch trình Ngày ${card.day_number}.`);
      } else {
        showToast('Đã giữ nguyên lịch trình hiện tại.');
      }
      setDecisions(prev => ({ ...prev, [card.proposal_id]: decision === 'ACCEPT' ? 'Đã cập nhật lịch' : 'Đã giữ nguyên lịch' }));
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Chưa lưu được phương án.');
    } finally {
      setDeciding(null);
    }
  }

  function renderRichCard(card: AssistantRichCardV3, idx: number) {
    if (card.type === 'PLACE_LIST') {
      return (
        <View key={idx} style={{ gap: 8 }}>
          <Text style={[styles.cardHeaderText, { color: theme.ink }]}>{card.title}</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10 }}>
            {card.places.map(p => (
              <PlaceCardV3
                key={p.place_id}
                place={p}
                compact
                onPress={() => router.push(`/place/${encodeURIComponent(p.place_id)}`)}
                onAddPress={() => setAddTarget(p)}
              />
            ))}
          </ScrollView>
        </View>
      );
    }

    if (card.type === 'WEATHER_CARD') {
      const w = card.weather;
      return (
        <View key={idx} style={[styles.richBox, { backgroundColor: theme.surface, borderColor: theme.border }]}>
          <View style={styles.weatherRow}>
            <WeatherConditionIcon rawIcon={w.icon_code} rainProbPct={w.rain_prob_pct} size={28} />
            <View style={{ flex: 1 }}>
              <Text style={[styles.richTitle, { color: theme.ink }]}>
                {w.city_name}: {Math.round(w.current_temp_c)}°C · {w.condition}
              </Text>
              <Text style={[styles.richSub, { color: theme.muted }]}>
                {Math.round(w.temp_min_c)}°–{Math.round(w.temp_max_c)}°C · Khả năng mưa {w.rain_prob_pct}%
              </Text>
            </View>
          </View>
          <Text style={[styles.richBody, { color: theme.inkSecondary }]}>{w.advisory}</Text>
        </View>
      );
    }

    if (card.type === 'TRIP_WIZARD_CTA') {
      return (
        <View key={idx} style={[styles.richBox, { backgroundColor: theme.primarySoft, borderColor: theme.primaryBorder }]}>
          <Text style={[styles.richTitle, { color: theme.primary }]}>{card.title}</Text>
          <Text style={[styles.richSub, { color: theme.inkSecondary }]}>{card.subtitle}</Text>
          <ActionButton
            label="Mở trình tạo chuyến đi"
            icon="sparkle"
            onPress={() => setWizardOpen(true)}
          />
        </View>
      );
    }

    if (card.type === 'REPLAN_PREVIEW') {
      const status =
        decisions[card.proposal_id] ||
        (card.decision === 'ACCEPT'
          ? 'Đã cập nhật lịch'
          : card.decision === 'REJECT'
            ? 'Đã giữ nguyên lịch'
            : '');
      const opts = card.options && card.options.length > 0
        ? card.options
        : [{
            option_id: card.option_id,
            title: card.title,
            summary: card.summary,
            tradeoff: card.tradeoff,
            changes: card.changes,
          }];
      const chosenId = selectedPreviewOpts[card.proposal_id] || opts[0].option_id;
      const activeOpt = opts.find(o => o.option_id === chosenId) || opts[0];
      return (
        <View key={idx} style={[styles.richBox, { backgroundColor: theme.accentSoft, borderColor: theme.accentBorder }]}>
          <Text style={[styles.richTitle, { color: theme.accent }]}>
            Ngày {card.day_number} · {activeOpt.title}
          </Text>
          {opts.length > 1 && !status && (
            <View style={styles.quickRow}>
              {opts.map((opt, optIdx) => {
                const active = opt.option_id === activeOpt.option_id;
                return (
                  <Pressable
                    key={opt.option_id}
                    onPress={() => setSelectedPreviewOpts(prev => ({ ...prev, [card.proposal_id]: opt.option_id }))}
                    style={[
                      styles.quickChip,
                      {
                        backgroundColor: active ? theme.primary : theme.surface,
                        borderColor: active ? theme.primary : theme.border,
                      },
                    ]}
                  >
                    <Text style={[styles.quickText, { color: active ? theme.onPrimary : theme.ink }]}>
                      Phương án {optIdx + 1}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          )}
          {!!activeOpt.summary && (
            <Text style={[styles.richSub, { color: theme.inkSecondary }]}>{activeOpt.summary}</Text>
          )}
          {activeOpt.changes.map((change, i) => (
            <View key={i}>
              <Text style={[styles.richSub, { color: theme.muted }]}>Trước · {change.before}</Text>
              <Text style={[styles.richSub, { color: theme.ink }]}>Sau · {change.after}</Text>
            </View>
          ))}
          {!!activeOpt.tradeoff && (
            <Text style={[styles.richSub, { color: theme.muted }]}>{activeOpt.tradeoff}</Text>
          )}
          {status ? <Text style={{ color: theme.success }}>{status}</Text> : (
            <>
              <ActionButton
                label={deciding === card.proposal_id ? 'Đang lưu...' : 'Áp dụng phương án này'}
                disabled={deciding !== null}
                onPress={() => void decidePreview(card, 'ACCEPT', activeOpt.option_id)}
              />
              <ActionButton
                label="Giữ nguyên lịch"
                variant="secondary"
                disabled={deciding !== null}
                onPress={() => void decidePreview(card, 'REJECT', activeOpt.option_id)}
              />
            </>
          )}
        </View>
      );
    }

    if (card.type === 'REPLAN_ACTION') {
      return (
        <View key={idx} style={[styles.richBox, { backgroundColor: theme.accentSoft, borderColor: theme.accentBorder }]}>
          <Text style={[styles.richTitle, { color: theme.accent }]}>{card.title}</Text>
          <Text style={[styles.richSub, { color: theme.inkSecondary }]}>{card.subtitle}</Text>
          <ActionButton
            label="Xem trước phương án điều chỉnh"
            icon="sliders"
            variant="accent"
            onPress={() =>
              setReplanCtx({
                tripId: card.trip_id,
                scenario: card.scenario,
                note: card.user_note,
              })
            }
          />
        </View>
      );
    }

    if (card.type === 'EXPENSE_LOGGED') {
      return (
        <View key={idx} style={[styles.richBox, { backgroundColor: theme.successSoft, borderColor: theme.successBorder }]}>
          <View style={styles.weatherRow}>
            <AppIcon name="checkCircle" size={20} color={theme.success} weight="fill" />
            <Text style={[styles.richTitle, { color: theme.success, flex: 1 }]}>{card.title}</Text>
          </View>
          <Text style={[styles.richSub, { color: theme.inkSecondary }]}>
            Tổng đã chi: {formatCurrencyVnd(card.total_spent_vnd, '0 VND')}
            {card.budget_vnd ? ` / ${formatCurrencyVnd(card.budget_vnd, '0 VND')}` : ''}
          </Text>
        </View>
      );
    }

    if (card.type === 'SOS_EMERGENCY') {
      return (
        <View key={idx} style={[styles.richBox, { backgroundColor: theme.dangerSoft, borderColor: theme.dangerBorder }]}>
          <Text style={[styles.richTitle, { color: theme.danger }]}>{card.title}</Text>
          <View style={styles.hotlineRow}>
            {card.hotlines.map(h => (
              <Pressable
                key={h.phone}
                onPress={() => void Linking.openURL(`tel:${h.phone}`)}
                style={[styles.hotlineBtn, { backgroundColor: theme.dangerSolid }]}
              >
                <AppIcon name="phone" size={14} color="#FFFFFF" weight="fill" />
                <Text style={styles.hotlineText}>
                  {h.label}: {h.phone}
                </Text>
              </Pressable>
            ))}
          </View>
          {card.emergency_contact?.phone ? (
            <Pressable
              onPress={() => void Linking.openURL(`tel:${card.emergency_contact!.phone}`)}
              style={[styles.contactBtn, { backgroundColor: theme.surface, borderColor: theme.dangerBorder }]}
            >
              <AppIcon name="phone" size={15} color={theme.danger} weight="duotone" />
              <Text style={[styles.richTitle, { color: theme.danger }]}>
                Gọi người thân: {card.emergency_contact.name || card.emergency_contact.phone}
              </Text>
            </Pressable>
          ) : null}
        </View>
      );
    }

    return null;
  }

  return (
    <SafeAreaView edges={['top']} style={[styles.screen, { backgroundColor: theme.bg }]}>
      <BlurTargetView ref={backdropRef} style={[styles.screen, { backgroundColor: theme.bg }]}>
        {/* Clean Header */}
        <View style={[styles.header, { backgroundColor: theme.surface, borderBottomColor: theme.border }]}>
          <View style={styles.headerInner}>
            <View style={[styles.aiAvatar, { backgroundColor: theme.primarySoft }]}>
              <AppIcon name="sparkle" size={20} color={theme.primary} weight="duotone" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.headerTitle, { color: theme.ink }]}>Trợ lý du lịch AI</Text>
              <Text numberOfLines={1} style={[styles.headerSub, { color: theme.muted }]}>
                {activeDestination.name}
                {activeTrip ? ` · ${activeTrip.title}` : ' · Hỏi mọi điểm đến, thời tiết & lịch trình'}
              </Text>
            </View>
            <Pressable
              onPress={() => setSocialOpen(true)}
              accessibilityLabel="Trích xuất địa điểm từ bài review"
              style={[styles.iconBtn, { backgroundColor: theme.bg, borderColor: theme.border }]}
            >
              <AppIcon name="article" size={18} color={theme.primary} weight="duotone" />
            </Pressable>
            {messages.length > 0 && (
              <Pressable
                onPress={() => void handleClear()}
                accessibilityLabel="Làm mới cuộc trò chuyện"
                style={[styles.iconBtn, { backgroundColor: theme.bg, borderColor: theme.border }]}
              >
                <AppIcon name="trash" size={17} color={theme.muted} weight="regular" />
              </Pressable>
            )}
          </View>
        </View>

        {!!toast && (
          <View style={[styles.toastBar, { backgroundColor: theme.successSoft, borderColor: theme.successBorder }]}>
            <Text style={[styles.toastText, { color: theme.success }]}>{toast}</Text>
          </View>
        )}

        <ScrollView
          ref={scrollRef}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.chatContent}
        >
          {loading ? (
            <View style={styles.centerBox}>
              <ActivityIndicator size="small" color={theme.primary} />
            </View>
          ) : messages.length === 0 ? (
            <View style={styles.welcomeBox}>
              <View style={[styles.welcomeIcon, { backgroundColor: theme.primarySoft }]}>
                <AppIcon name="sparkle" size={30} color={theme.primary} weight="duotone" />
              </View>
              <Text style={[styles.welcomeTitle, { color: theme.ink }]}>
                Bạn cần hỗ trợ gì cho chuyến đi?
              </Text>
              <Text style={[styles.welcomeSub, { color: theme.muted }]}>
                Tìm địa điểm ăn uống, xem thời tiết trực tiếp, hỏi đáp về lịch trình, ghi nhanh
                chi tiêu hoặc điều chỉnh khi trời mưa.
              </Text>

              <View style={styles.starterGrid}>
                {starterPrompts.map(prompt => (
                  <Pressable
                    key={prompt}
                    onPress={() => void handleSend(prompt)}
                    style={[styles.starterChip, { backgroundColor: theme.surface, borderColor: theme.border }]}
                  >
                    <Text style={[styles.starterText, { color: theme.ink }]}>{prompt}</Text>
                    <AppIcon name="arrowRight" size={14} color={theme.primary} weight="bold" />
                  </Pressable>
                ))}
              </View>
            </View>
          ) : (
            messages.map(msg => {
              const isUser = msg.role === 'user';
              return (
                <View key={msg.message_id} style={[styles.msgGroup, isUser && styles.msgGroupUser]}>
                  <View
                    style={[
                      styles.bubble,
                      isUser
                        ? { backgroundColor: theme.primary }
                        : { backgroundColor: theme.surface, borderColor: theme.border, borderWidth: 1 },
                    ]}
                  >
                    <Text style={[styles.bubbleText, { color: isUser ? theme.onPrimary : theme.ink }]}>
                      {msg.content}
                    </Text>
                  </View>

                  {!isUser && msg.rich_cards?.length > 0 && (
                    <View style={styles.richStack}>
                      {msg.rich_cards.map((card, i) => renderRichCard(card, i))}
                    </View>
                  )}

                  {!isUser && msg.quick_replies?.length > 0 && (
                    <View style={styles.quickRow}>
                      {msg.quick_replies.map(q => (
                        <Pressable
                          key={q}
                          disabled={sending}
                          onPress={() => void handleSend(q)}
                          style={[
                            styles.quickChip,
                            { backgroundColor: theme.surface, borderColor: theme.primaryBorder, opacity: sending ? 0.55 : 1 },
                          ]}
                        >
                          <Text style={[styles.quickText, { color: theme.primary }]}>{q}</Text>
                        </Pressable>
                      ))}
                    </View>
                  )}
                </View>
              );
            })
          )}

          {sending && (
            <View style={[styles.typingRow, { backgroundColor: theme.surface, borderColor: theme.border }]}>
              <ActivityIndicator size="small" color={theme.primary} />
              <Text style={[styles.typingText, { color: theme.muted }]}>Đang tổng hợp gợi ý...</Text>
            </View>
          )}
        </ScrollView>
      </BlurTargetView>

      <AssistantPromptComposer
        destinationName={activeDestination.name}
        backdropTarget={backdropRef}
        sending={sending}
        onSend={handleSend}
      />

      <AddToTripSheet
        visible={Boolean(addTarget)}
        place={addTarget}
        onClose={() => setAddTarget(null)}
        onAdded={(_, msg) => showToast(msg)}
        onRequestNewTrip={() => setWizardOpen(true)}
      />

      <TripWizardModal
        visible={wizardOpen}
        initialDestination={activeDestination}
        onClose={() => setWizardOpen(false)}
        onCreated={() => router.push('/(tabs)/trip')}
      />

      <SocialImportModal
        visible={socialOpen}
        onClose={() => setSocialOpen(false)}
        onRequestNewTrip={() => setWizardOpen(true)}
      />

      {replanCtx && (
        <SmartReplanSheet
          visible
          tripId={replanCtx.tripId}
          dayNumber={1}
          initialScenario={replanCtx.scenario}
          initialNote={replanCtx.note}
          onClose={() => setReplanCtx(null)}
          onApplied={t => {
            setActiveTrip(t);
            showToast('Đã cập nhật lịch trình.');
          }}
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  header: {
    borderBottomWidth: 1,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
  },
  headerInner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    maxWidth: 760,
    width: '100%',
    alignSelf: 'center',
  },
  aiAvatar: {
    width: 40,
    height: 40,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    fontSize: 16.5,
    fontFamily: fonts.sansBold,
  },
  headerSub: {
    fontSize: 12,
    fontFamily: fonts.sans,
  },
  iconBtn: {
    width: 38,
    height: 38,
    borderRadius: radius.md,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  toastBar: {
    marginHorizontal: spacing.md,
    marginTop: 8,
    padding: 10,
    borderRadius: radius.md,
    borderWidth: 1,
  },
  toastText: {
    fontSize: 12.5,
    fontFamily: fonts.sansBold,
  },
  chatContent: {
    padding: spacing.md,
    paddingBottom: 24,
    gap: 14,
    maxWidth: 760,
    width: '100%',
    alignSelf: 'center',
  },
  centerBox: {
    paddingVertical: 40,
    alignItems: 'center',
  },
  welcomeBox: {
    alignItems: 'center',
    paddingVertical: 20,
    gap: 10,
  },
  welcomeIcon: {
    width: 60,
    height: 60,
    borderRadius: radius.xl,
    alignItems: 'center',
    justifyContent: 'center',
  },
  welcomeTitle: {
    fontSize: 19,
    fontFamily: fonts.sansBold,
    textAlign: 'center',
  },
  welcomeSub: {
    fontSize: 13.5,
    fontFamily: fonts.sans,
    textAlign: 'center',
    lineHeight: 20,
    maxWidth: 420,
  },
  starterGrid: {
    width: '100%',
    gap: 8,
    marginTop: 8,
  },
  starterChip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: radius.md,
    borderWidth: 1,
  },
  starterText: {
    flex: 1,
    fontSize: 13.5,
    fontFamily: fonts.sansMedium,
  },
  msgGroup: {
    alignItems: 'flex-start',
    gap: 8,
  },
  msgGroupUser: {
    alignItems: 'flex-end',
  },
  bubble: {
    maxWidth: '88%',
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderRadius: radius.lg,
  },
  bubbleText: {
    fontSize: 14,
    fontFamily: fonts.sans,
    lineHeight: 21,
  },
  richStack: {
    width: '100%',
    gap: 10,
  },
  cardHeaderText: {
    fontSize: 13.5,
    fontFamily: fonts.sansBold,
  },
  richBox: {
    padding: 13,
    borderRadius: radius.lg,
    borderWidth: 1,
    gap: 8,
  },
  weatherRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  richTitle: {
    fontSize: 14.5,
    fontFamily: fonts.sansBold,
  },
  richSub: {
    fontSize: 12.5,
    fontFamily: fonts.sans,
    lineHeight: 18,
  },
  richBody: {
    fontSize: 13,
    fontFamily: fonts.sans,
    lineHeight: 19,
  },
  hotlineRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  hotlineBtn: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: radius.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  hotlineText: {
    color: '#FFFFFF',
    fontSize: 12.5,
    fontFamily: fonts.sansBold,
  },
  contactBtn: {
    padding: 10,
    borderRadius: radius.md,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  quickRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
  },
  quickChip: {
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: radius.pill,
    borderWidth: 1,
  },
  quickText: {
    fontSize: 12,
    fontFamily: fonts.sansSemiBold,
  },
  typingRow: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: radius.lg,
    borderWidth: 1,
  },
  typingText: {
    fontSize: 13,
    fontFamily: fonts.sans,
  },
});
