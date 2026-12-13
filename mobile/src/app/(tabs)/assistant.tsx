import { router } from 'expo-router';
import { type ComponentRef, useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Keyboard,
  KeyboardAvoidingView,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type ViewStyle,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AddToTripSheet } from '@/components/travel/AddToTripSheet';
import { AssistantPromptComposer } from '@/components/travel/AssistantPromptComposer';
import { ChatMarkdownText } from '@/components/travel/ChatMarkdownText';
import {
  formatChatTimestamp,
  getKeyboardAvoidingBehavior,
  getMessageGroupMeta,
  type MessageBubblePosition,
} from '@/components/travel/assistant-composer-utils';
import { extractRequestedClockTime } from '@/utils/smart-add-stop';
import { PlaceCardV3 } from '@/components/travel/PlaceCardV3';
import { SmartReplanSheet } from '@/components/travel/SmartReplanSheet';
import { TripWizardModal } from '@/components/travel/TripWizardModal';
import { AppIcon } from '@/components/ui/AppIcon';
import { ActionButton, WeatherConditionIcon } from '@/components/ui/travel-primitives';
import { SocialImportModal } from '@/components/v2/SocialImportModal';
import { useTravel } from '@/features/travel/context';
import { useDesktopLayout } from '@/hooks/use-desktop-layout';
import {
  applyReplanV3,
  clearAssistantHistoryV3,
  fetchAssistantHistoryV3,
  formatCompactVnd,
  formatCurrencyVnd,
  GROUP_LABELS,
  sendAssistantChatV3,
  TRANSPORT_LABELS,
  type AssistantMessageV3,
  type AssistantRichCardV3,
  type PlaceV3,
  type ReplanScenarioV3,
  type TripWizardPrefillV3,
} from '@/services/travel-api';
import { useAppTheme } from '@/theme/ThemeProvider';
import { fonts, spacing, surfaceMetrics, type AppIconName } from '@/theme/highland';
import { classifyReplanChange, parseReplanDiffLine } from '@/utils/itinerary-groups';

const INCOMING_BUBBLE_BG = '#EFF3FF';
const INCOMING_BUBBLE_BORDER = '#C6DBEF';
const ONLINE_DOT_GREEN = '#22C55E';

function getBubbleRadiusStyle(isUser: boolean, position: MessageBubblePosition): ViewStyle {
  const full = 20;
  const tight = 6;

  if (isUser) {
    if (position === 'single') {
      return {
        borderTopLeftRadius: full,
        borderTopRightRadius: full,
        borderBottomLeftRadius: full,
        borderBottomRightRadius: tight,
      };
    }
    if (position === 'first') {
      return {
        borderTopLeftRadius: full,
        borderTopRightRadius: full,
        borderBottomLeftRadius: full,
        borderBottomRightRadius: tight,
      };
    }
    if (position === 'middle') {
      return {
        borderTopLeftRadius: full,
        borderTopRightRadius: tight,
        borderBottomLeftRadius: full,
        borderBottomRightRadius: tight,
      };
    }
    // last
    return {
      borderTopLeftRadius: full,
      borderTopRightRadius: tight,
      borderBottomLeftRadius: full,
      borderBottomRightRadius: tight,
    };
  }

  // Incoming assistant bubble
  if (position === 'single') {
    return {
      borderTopLeftRadius: full,
      borderTopRightRadius: full,
      borderBottomRightRadius: full,
      borderBottomLeftRadius: tight,
    };
  }
  if (position === 'first') {
    return {
      borderTopLeftRadius: full,
      borderTopRightRadius: full,
      borderBottomRightRadius: full,
      borderBottomLeftRadius: tight,
    };
  }
  if (position === 'middle') {
    return {
      borderTopLeftRadius: tight,
      borderTopRightRadius: full,
      borderBottomRightRadius: full,
      borderBottomLeftRadius: tight,
    };
  }
  // last
  return {
    borderTopLeftRadius: tight,
    borderTopRightRadius: full,
    borderBottomRightRadius: full,
    borderBottomLeftRadius: tight,
  };
}

function TypingDotsBubble({ dotColor }: { dotColor: string }) {
  const [dots] = useState(() => [
    new Animated.Value(0.35),
    new Animated.Value(0.35),
    new Animated.Value(0.35),
  ]);

  useEffect(() => {
    const animations = dots.map((anim, idx) =>
      Animated.loop(
        Animated.sequence([
          Animated.delay(idx * 150),
          Animated.timing(anim, {
            toValue: 1,
            duration: 320,
            useNativeDriver: true,
          }),
          Animated.timing(anim, {
            toValue: 0.35,
            duration: 320,
            useNativeDriver: true,
          }),
          Animated.delay((2 - idx) * 150),
        ]),
      ),
    );
    animations.forEach(a => a.start());
    return () => {
      animations.forEach(a => a.stop());
    };
  }, [dots]);

  return (
    <View
      style={[
        styles.typingBubble,
        { backgroundColor: INCOMING_BUBBLE_BG, borderColor: INCOMING_BUBBLE_BORDER, borderWidth: 1 },
      ]}
    >
      {dots.map((anim, idx) => (
        <Animated.View
          key={idx}
          style={[
            styles.typingDot,
            {
              backgroundColor: dotColor,
              opacity: anim,
              transform: [
                {
                  translateY: anim.interpolate({
                    inputRange: [0.35, 1],
                    outputRange: [0, -3],
                  }),
                },
              ],
            },
          ]}
        />
      ))}
    </View>
  );
}

export default function AssistantConciergeScreen() {
  const { theme } = useAppTheme();
  const { profile, activeDestination, activeTrip, refreshTrips, selectTrip, setActiveTrip } = useTravel();
  const { isDesktop, chatMaxWidth } = useDesktopLayout();

  const [messages, setMessages] = useState<AssistantMessageV3[]>([]);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [nowRefMs, setNowRefMs] = useState(() => Date.now());
  const [webKeyboardInset, setWebKeyboardInset] = useState(0);

  const [addTarget, setAddTarget] = useState<PlaceV3 | null>(null);
  const [addTargetStartTime, setAddTargetStartTime] = useState<string | null>(null);
  const [wizardOpen, setWizardOpen] = useState(false);
  const [wizardPrefill, setWizardPrefill] = useState<TripWizardPrefillV3 | null>(null);
  const [openingTripId, setOpeningTripId] = useState<string | null>(null);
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
  const seqRef = useRef(0);

  const scrollToBottom = useCallback((animated = true) => {
    setTimeout(() => {
      scrollRef.current?.scrollToEnd({ animated });
    }, 60);
  }, []);

  const activeUserId = profile?.user_id || '';

  useEffect(() => {
    let active = true;
    fetchAssistantHistoryV3()
      .then(list => {
        if (!active) return;
        setMessages(list);
        setNowRefMs(Date.now());
      })
      .catch(() => {
        if (active) setMessages([]);
      })
      .finally(() => {
        if (!active) return;
        setLoading(false);
        scrollToBottom(false);
      });
    return () => {
      active = false;
    };
  }, [scrollToBottom, activeUserId]);

  // Keep newest messages visible smoothly whenever the virtual keyboard appears
  useEffect(() => {
    if (Platform.OS === 'web') {
      if (typeof window === 'undefined' || !window.visualViewport) return;
      const vv = window.visualViewport;
      const onViewportChange = () => {
        const inset = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
        setWebKeyboardInset(inset > 80 ? inset : 0);
        if (inset > 80) scrollToBottom(true);
      };
      vv.addEventListener('resize', onViewportChange);
      vv.addEventListener('scroll', onViewportChange);
      return () => {
        vv.removeEventListener('resize', onViewportChange);
        vv.removeEventListener('scroll', onViewportChange);
      };
    }

    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const sub = Keyboard.addListener(showEvent, () => {
      scrollToBottom(true);
    });
    return () => {
      sub.remove();
    };
  }, [scrollToBottom]);

  function showToast(msg: string) {
    setToast(msg);
    setTimeout(() => setToast(prev => (prev === msg ? '' : prev)), 3500);
  }

  async function handleSend(prompt: string) {
    const text = prompt.trim();
    if (!text || sending) return;

    seqRef.current += 1;
    const nowDate = new Date();
    const nowIso = nowDate.toISOString();
    setNowRefMs(nowDate.getTime());
    const optimisticUser: AssistantMessageV3 = {
      message_id: `tmp-${seqRef.current}`,
      role: 'user',
      content: text,
      rich_cards: [],
      quick_replies: [],
      created_at: nowIso,
    };
    setMessages(prev => [...prev, optimisticUser]);
    setSending(true);
    scrollToBottom(true);

    try {
      const res = await sendAssistantChatV3({
        message: text,
        destination_id: activeDestination.destination_id,
        trip_id: activeTrip?.trip_id ?? null,
      });
      setMessages(prev => [...prev, res.message]);
      setNowRefMs(new Date().getTime());
      const generatedCard = (res.message.rich_cards || []).find(
        (c): c is Extract<AssistantRichCardV3, { type: 'TRIP_GENERATED' }> => c.type === 'TRIP_GENERATED'
      );
      if (generatedCard) {
        void refreshTrips(generatedCard.trip_id);
      } else if ((res.intent === 'EXPENSE_LOG' || res.intent === 'LOG_EXPENSE') && activeTrip) {
        void refreshTrips(activeTrip.trip_id);
      }
      scrollToBottom(true);
    } catch (e) {
      seqRef.current += 1;
      const errMsg: AssistantMessageV3 = {
        message_id: `err-${seqRef.current}`,
        role: 'assistant',
        content: e instanceof Error ? e.message : 'Chưa kết nối được trợ lý. Vui lòng thử lại.',
        rich_cards: [],
        quick_replies: [],
        created_at: new Date().toISOString(),
      };
      setMessages(prev => [...prev, errMsg]);
      scrollToBottom(true);
    } finally {
      setSending(false);
    }
  }

  async function handleClear() {
    try {
      await clearAssistantHistoryV3();
      setMessages([]);
      showToast('Đã tạo cuộc trò chuyện mới.');
    } catch {
      // ignore
    }
  }

  function openWizardWithPrefill(prefill?: TripWizardPrefillV3 | null) {
    setWizardPrefill(prefill || null);
    setWizardOpen(true);
  }

  async function handleOpenGeneratedTrip(tripId: string) {
    if (openingTripId) return;
    setOpeningTripId(tripId);
    try {
      await selectTrip(tripId);
      router.push('/(tabs)/trip');
    } catch {
      showToast('Chưa mở được lịch trình vừa tạo. Vui lòng thử lại.');
    } finally {
      setOpeningTripId(null);
    }
  }

  const starterPrompts = [
    `Lập lịch trình ${activeDestination.name} 4N3Đ, đi 1 mình, ngân sách 4 triệu`,
    `Điểm tham quan nổi bật tại ${activeDestination.name}`,
    `Quán ăn địa phương ngon tại ${activeDestination.name}`,
    `Thời tiết ${activeDestination.name} mấy ngày tới`,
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
                onAddPress={() => {
                  const lastUserMsg = [...messages].reverse().find(m => m.role === 'user')?.content;
                  setAddTargetStartTime(extractRequestedClockTime(lastUserMsg));
                  setAddTarget(p);
                }}
              />
            ))}
          </ScrollView>
        </View>
      );
    }

    if (card.type === 'WEATHER_CARD') {
      const w = card.weather;
      return (
        <View key={idx} style={[styles.richBox, { backgroundColor: theme.bg, borderColor: theme.border }]}>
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
          <ChatMarkdownText
            content={w.advisory}
            tone="subtle"
            compact
            baseTextStyle={styles.richBody}
          />
        </View>
      );
    }

    if (card.type === 'TRIP_GENERATED') {
      const durationStr = card.nights > 0 ? `${card.days_count}N${card.nights}Đ` : `${card.days_count} ngày`;
      const budgetText = card.budget_vnd
        ? formatCompactVnd(card.budget_vnd)
        : card.estimated_total_vnd
          ? `~${formatCompactVnd(card.estimated_total_vnd)}`
          : 'Tối ưu AI';
      return (
        <View
          key={idx}
          style={[
            styles.generatedCard,
            { backgroundColor: theme.surface, borderColor: theme.primary },
          ]}
        >
          <View style={[styles.generatedHeader, { backgroundColor: theme.primary }]}>
            <View style={styles.generatedBadgeRow}>
              <AppIcon name="sparkle" size={14} color="#FFFFFF" weight="fill" />
              <Text style={styles.generatedBadgeText}>ĐÃ LẬP LỊCH TRÌNH TỰ ĐỘNG</Text>
            </View>
            <Text style={styles.generatedTitle}>{card.title}</Text>
          </View>

          <View style={styles.generatedBody}>
            <View style={styles.generatedKpiRow}>
              <View style={[styles.generatedKpiPill, { backgroundColor: theme.primarySoft, borderColor: theme.primaryBorder }]}>
                <AppIcon name="calendar" size={13} color={theme.primary} weight="fill" />
                <Text style={[styles.generatedKpiText, { color: theme.ink }]}>{durationStr}</Text>
              </View>
              <View style={[styles.generatedKpiPill, { backgroundColor: theme.primarySoft, borderColor: theme.primaryBorder }]}>
                <AppIcon name="user" size={13} color={theme.primary} weight="fill" />
                <Text style={[styles.generatedKpiText, { color: theme.ink }]}>
                  {GROUP_LABELS[card.travel_group] || 'Một mình'}
                </Text>
              </View>
              <View style={[styles.generatedKpiPill, { backgroundColor: theme.primarySoft, borderColor: theme.primaryBorder }]}>
                <AppIcon name="wallet" size={13} color={theme.primary} weight="fill" />
                <Text style={[styles.generatedKpiText, { color: theme.ink }]}>{budgetText}</Text>
              </View>
              <View style={[styles.generatedKpiPill, { backgroundColor: theme.bg, borderColor: theme.border }]}>
                <AppIcon name="compass" size={13} color={theme.primary} weight="fill" />
                <Text style={[styles.generatedKpiText, { color: theme.ink }]}>
                  {TRANSPORT_LABELS[card.transport_mode] || 'Tự túc'}
                </Text>
              </View>
            </View>

            {!!card.stops_count && (
              <Text style={[styles.richSub, { color: theme.muted }]}>
                Gồm {card.stops_count} điểm dừng đã tối ưu khung giờ mở cửa & tuyến di chuyển
                {card.estimated_total_vnd
                  ? ` · Dự toán ${formatCurrencyVnd(card.estimated_total_vnd, '0 VND')}`
                  : ''}
              </Text>
            )}

            <View style={{ gap: 8 }}>
              <ActionButton
                label={openingTripId === card.trip_id ? 'Đang mở lịch trình...' : 'Xem lịch trình ngay'}
                icon="arrowRight"
                loading={openingTripId === card.trip_id}
                onPress={() => void handleOpenGeneratedTrip(card.trip_id)}
              />
              <ActionButton
                label="Tùy chỉnh thông số trong trình tạo"
                icon="sliders"
                variant="secondary"
                onPress={() => openWizardWithPrefill(card.prefill || { destination_id: card.destination_id })}
              />
            </View>
          </View>
        </View>
      );
    }

    if (card.type === 'TRIP_WIZARD_CTA') {
      return (
        <View key={idx} style={[styles.richBox, { backgroundColor: theme.primarySoft, borderColor: theme.primaryBorder }]}>
          <View style={styles.weatherRow}>
            <View style={[styles.replanIconBox, { backgroundColor: theme.primary }]}>
              <AppIcon name="calendar" size={16} color="#FFFFFF" weight="fill" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.richTitle, { color: theme.primary }]}>{card.title}</Text>
              <Text style={[styles.richSub, { color: theme.inkSecondary }]}>{card.subtitle}</Text>
            </View>
          </View>
          <ActionButton
            label="Mở trình tạo chuyến đi"
            icon="sparkle"
            onPress={() =>
              openWizardWithPrefill(
                card.prefill || (card.destination_id ? { destination_id: card.destination_id } : null)
              )
            }
          />
        </View>
      );
    }

    if (card.type === 'REPLAN_PREVIEW') {
      const status =
        decisions[card.proposal_id] ||
        (card.decision === 'ACCEPT'
          ? 'Đã áp dụng vào lịch trình'
          : card.decision === 'REJECT'
            ? 'Đã giữ nguyên lịch trình'
            : '');
      const opts = card.options && card.options.length > 0
        ? card.options
        : [{
            option_id: card.option_id,
            badge: 'ĐỀ XUẤT',
            title: card.title,
            summary: card.summary,
            tradeoff: card.tradeoff,
            changes: card.changes,
          }];
      const chosenId = selectedPreviewOpts[card.proposal_id] || opts[0].option_id;
      const activeOpt = opts.find(o => o.option_id === chosenId) || opts[0];

      const CHANGE_BADGE_META: Record<
        'SWAP' | 'ADD' | 'REMOVE' | 'TIME_SHIFT',
        { label: string; icon: AppIconName }
      > = {
        SWAP: { label: 'Đổi địa điểm', icon: 'swap' },
        ADD: { label: 'Thêm điểm mới', icon: 'plusCircle' },
        REMOVE: { label: 'Rút gọn điểm', icon: 'close' },
        TIME_SHIFT: { label: 'Điều chỉnh giờ', icon: 'clock' },
      };

      return (
        <View
          key={idx}
          style={[
            styles.replanCard,
            { backgroundColor: theme.surface, borderColor: theme.primaryBorder },
          ]}
        >
          {/* Structured Header */}
          <View style={[styles.replanHeader, { backgroundColor: theme.primarySoft, borderBottomColor: theme.primaryBorder }]}>
            <View style={[styles.replanIconBox, { backgroundColor: theme.primary }]}>
              <AppIcon name="sliders" size={16} color="#FFFFFF" weight="fill" />
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <View style={styles.replanMetaRow}>
                <View style={[styles.replanDayPill, { backgroundColor: theme.primary }]}>
                  <Text style={styles.replanDayPillText}>NGÀY {card.day_number}</Text>
                </View>
                <Text style={[styles.replanCountText, { color: theme.primary }]}>
                  {activeOpt.changes.length} thay đổi đề xuất
                </Text>
              </View>
              <Text style={[styles.replanTitle, { color: theme.ink }]}>{activeOpt.title}</Text>
            </View>
          </View>

          <View style={styles.replanBody}>
            {/* Segmented Option Switcher */}
            {opts.length > 1 && !status && (
              <View style={styles.replanOptionBar}>
                {opts.map((opt, optIdx) => {
                  const active = opt.option_id === activeOpt.option_id;
                  return (
                    <Pressable
                      key={opt.option_id}
                      onPress={() =>
                        setSelectedPreviewOpts(prev => ({ ...prev, [card.proposal_id]: opt.option_id }))
                      }
                      accessibilityRole="button"
                      style={[
                        styles.replanOptTab,
                        {
                          backgroundColor: active ? theme.primary : theme.bg,
                          borderColor: active ? theme.primary : theme.border,
                        },
                      ]}
                    >
                      <AppIcon
                        name="sparkle"
                        size={12}
                        color={active ? '#FFFFFF' : theme.primary}
                        weight="fill"
                      />
                      <Text
                        style={[
                          styles.replanOptTabText,
                          { color: active ? '#FFFFFF' : theme.ink },
                        ]}
                      >
                        PA {optIdx + 1}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            )}

            {!!activeOpt.summary && (
              <ChatMarkdownText
                content={activeOpt.summary}
                tone="subtle"
                compact
                baseTextStyle={styles.replanSummary}
              />
            )}

            {/* Icon-driven Before -> After Visual Comparison Rows */}
            <View style={styles.replanDiffList}>
              {activeOpt.changes.map((change, i) => {
                const before = parseReplanDiffLine(change.before);
                const after = parseReplanDiffLine(change.after);
                const kind = classifyReplanChange(before, after);
                const meta = CHANGE_BADGE_META[kind];
                return (
                  <View
                    key={i}
                    style={[
                      styles.diffCard,
                      { backgroundColor: theme.bg, borderColor: theme.border },
                    ]}
                  >
                    <View style={styles.diffKindRow}>
                      <View style={[styles.diffKindPill, { backgroundColor: theme.surface, borderColor: theme.border }]}>
                        <AppIcon name={meta.icon} size={12} color={theme.primary} weight="fill" />
                        <Text style={[styles.diffKindText, { color: theme.primary }]}>
                          {meta.label}
                        </Text>
                      </View>
                    </View>

                    {/* BEFORE row */}
                    {!before.isEmpty && (
                      <View style={[styles.diffRowBox, { backgroundColor: theme.surface, borderColor: theme.border }]}>
                        <View style={[styles.diffTagBadge, { backgroundColor: theme.surfaceMuted }]}>
                          <Text style={[styles.diffTagText, { color: theme.muted }]}>TRƯỚC</Text>
                        </View>
                        {!!before.time && (
                          <View style={[styles.diffTimePill, { backgroundColor: theme.bg }]}>
                            <AppIcon name="clock" size={11} color={theme.muted} weight="fill" />
                            <Text style={[styles.diffTimeText, { color: theme.muted }]}>
                              {before.time}
                            </Text>
                          </View>
                        )}
                        <Text
                          style={[
                            styles.diffPlaceBefore,
                            {
                              color: theme.muted,
                              textDecorationLine: kind === 'SWAP' || kind === 'REMOVE' ? 'line-through' : 'none',
                            },
                          ]}
                        >
                          {before.label}
                        </Text>
                      </View>
                    )}

                    {/* Transition arrow */}
                    {!before.isEmpty && !after.isEmpty && (
                      <View style={styles.diffArrowRow}>
                        <View style={[styles.diffArrowCircle, { backgroundColor: theme.primarySoft }]}>
                          <AppIcon name="caretDown" size={12} color={theme.primary} weight="bold" />
                        </View>
                      </View>
                    )}

                    {/* AFTER row */}
                    {!after.isEmpty ? (
                      <View
                        style={[
                          styles.diffRowBox,
                          styles.diffRowAfter,
                          {
                            backgroundColor: theme.primarySoft,
                            borderColor: theme.primaryBorder,
                            borderLeftColor: theme.primary,
                          },
                        ]}
                      >
                        <View style={[styles.diffTagBadge, { backgroundColor: theme.primary }]}>
                          <Text style={[styles.diffTagText, { color: '#FFFFFF' }]}>SAU</Text>
                        </View>
                        {!!after.time && (
                          <View style={[styles.diffTimePill, { backgroundColor: theme.surface }]}>
                            <AppIcon name="clock" size={11} color={theme.primary} weight="fill" />
                            <Text style={[styles.diffTimeText, { color: theme.primary }]}>
                              {after.time}
                            </Text>
                          </View>
                        )}
                        <Text style={[styles.diffPlaceAfter, { color: theme.ink }]}>
                          {after.label}
                        </Text>
                      </View>
                    ) : (
                      <View
                        style={[
                          styles.diffRowBox,
                          { backgroundColor: theme.surfaceMuted, borderColor: theme.border },
                        ]}
                      >
                        <AppIcon name="checkCircle" size={13} color={theme.primary} weight="fill" />
                        <Text style={[styles.diffRemovedNote, { color: theme.inkSecondary }]}>
                          Đã rút gọn khỏi lịch trình ngày {card.day_number}
                        </Text>
                      </View>
                    )}
                  </View>
                );
              })}
            </View>

            {/* Tradeoff Callout */}
            {!!activeOpt.tradeoff && (
              <View
                style={[
                  styles.tradeoffBanner,
                  { backgroundColor: theme.bg, borderColor: theme.border },
                ]}
              >
                <AppIcon name="info" size={14} color={theme.primary} weight="fill" />
                <ChatMarkdownText
                  content={activeOpt.tradeoff}
                  tone="subtle"
                  compact
                  baseTextStyle={styles.tradeoffText}
                />
              </View>
            )}

            {/* Status / Action Footer */}
            {status ? (
              <View style={[styles.replanStatusPill, { backgroundColor: theme.successSoft, borderColor: theme.successBorder }]}>
                <AppIcon name="checkCircle" size={15} color={theme.success} weight="fill" />
                <Text style={[styles.statusSuccess, { color: theme.success }]}>{status}</Text>
              </View>
            ) : (
              <View style={styles.replanActions}>
                <ActionButton
                  label={deciding === card.proposal_id ? 'Đang lưu...' : 'Áp dụng phương án này'}
                  icon="check"
                  disabled={deciding !== null}
                  onPress={() => void decidePreview(card, 'ACCEPT', activeOpt.option_id)}
                />
                <ActionButton
                  label="Giữ nguyên lịch"
                  variant="secondary"
                  disabled={deciding !== null}
                  onPress={() => void decidePreview(card, 'REJECT', activeOpt.option_id)}
                />
              </View>
            )}
          </View>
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
              <AppIcon name="phone" size={15} color={theme.danger} weight="fill" />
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
    <SafeAreaView
      edges={['top']}
      style={[styles.screen, { backgroundColor: isDesktop ? theme.bg : theme.surface }]}
    >
      <KeyboardAvoidingView
        style={[
          styles.screen,
          {
            backgroundColor: isDesktop ? theme.bg : theme.surface,
            paddingBottom: Platform.OS === 'web' ? webKeyboardInset : 0,
            paddingHorizontal: isDesktop ? spacing.lg : 0,
          },
        ]}
        behavior={getKeyboardAvoidingBehavior(Platform.OS)}
        keyboardVerticalOffset={0}
      >
        <View
          style={[
            styles.chatShell,
            isDesktop && [
              styles.chatShellDesktop,
              {
                maxWidth: chatMaxWidth,
                backgroundColor: theme.surface,
                borderColor: theme.border,
              },
            ],
          ]}
        >
        {/* Messenger / iMessage Top Header */}
        <View style={[styles.header, { backgroundColor: theme.surface, borderBottomColor: theme.border }]}>
          <View style={styles.headerInner}>
            <View style={styles.headerAvatarWrap}>
              <View style={[styles.headerAvatar, { backgroundColor: theme.primary }]}>
                <AppIcon name="sparkle" size={20} color="#FFFFFF" weight="fill" />
              </View>
              <View style={[styles.onlineDot, { borderColor: theme.surface }]} />
            </View>

            <View style={{ flex: 1 }}>
              <Text style={[styles.headerTitle, { color: theme.ink }]} numberOfLines={1}>
                Trợ lý AI
              </Text>
              <Text numberOfLines={1} style={[styles.headerSub, { color: theme.muted }]}>
                Đang hoạt động · {activeDestination.name}
                {activeTrip ? ` · ${activeTrip.title}` : ''}
              </Text>
            </View>

            <View style={styles.headerActionsGroup}>
              <Pressable
                onPress={() => setSocialOpen(true)}
                accessibilityRole="button"
                accessibilityLabel="Trích xuất địa điểm từ bài review"
                style={({ pressed }) => [
                  styles.headerActionBtn,
                  {
                    backgroundColor: pressed ? theme.primaryBorder : theme.primarySoft,
                    borderColor: theme.primaryBorder,
                  },
                ]}
              >
                <AppIcon name="article" size={17} color={theme.primary} weight="fill" />
              </Pressable>

              {messages.length > 0 && (
                <Pressable
                  onPress={() => void handleClear()}
                  accessibilityRole="button"
                  accessibilityLabel="Cuộc trò chuyện mới"
                  style={({ pressed }) => [
                    styles.headerActionBtn,
                    {
                      backgroundColor: pressed ? theme.surfaceMuted : theme.bg,
                      borderColor: theme.border,
                    },
                  ]}
                >
                  <AppIcon name="trash" size={17} color={theme.muted} weight="fill" />
                </Pressable>
              )}
            </View>
          </View>
        </View>

        {!!toast && (
          <View style={[styles.toastBar, { backgroundColor: theme.successSoft, borderColor: theme.successBorder }]}>
            <AppIcon name="checkCircle" size={15} color={theme.success} weight="fill" />
            <Text style={[styles.toastText, { color: theme.success }]}>{toast}</Text>
          </View>
        )}

        {/* Scrollable Messaging Canvas */}
        <ScrollView
          ref={scrollRef}
          style={[styles.chatScroll, { backgroundColor: theme.surface }]}
          contentContainerStyle={[
            styles.chatContent,
            messages.length === 0 && !loading && styles.chatContentEmpty,
          ]}
          keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          onContentSizeChange={() => {
            if (messages.length > 0 || sending) {
              scrollRef.current?.scrollToEnd({ animated: true });
            }
          }}
        >
          {loading ? (
            <View style={styles.centerBox}>
              <ActivityIndicator size="small" color={theme.primary} />
            </View>
          ) : messages.length === 0 ? (
            /* Messenger-Style Profile Welcome Header + Icebreakers */
            <View style={styles.welcomeBox}>
              <View style={styles.welcomeAvatarWrap}>
                <View style={[styles.welcomeAvatar, { backgroundColor: theme.primary }]}>
                  <AppIcon name="sparkle" size={32} color="#FFFFFF" weight="fill" />
                </View>
                <View style={[styles.welcomeOnlineDot, { borderColor: theme.surface }]} />
              </View>

              <Text style={[styles.welcomeTitle, { color: theme.ink }]}>Trợ lý du lịch AI</Text>
              <Text style={[styles.welcomeMeta, { color: theme.primary }]}>
                Đang đồng hành tại {activeDestination.name}
              </Text>
              <Text style={[styles.welcomeSub, { color: theme.muted }]}>
                Nhắn tin trực tiếp để tìm địa điểm, xem thời tiết, tối ưu lịch trình hoặc ghi nhanh chi tiêu.
              </Text>

              <View style={styles.icebreakerList}>
                {starterPrompts.map(prompt => (
                  <Pressable
                    key={prompt}
                    onPress={() => void handleSend(prompt)}
                    style={({ pressed }) => [
                      styles.icebreakerPill,
                      {
                        backgroundColor: pressed ? theme.primarySoft : theme.bg,
                        borderColor: theme.border,
                      },
                    ]}
                  >
                    <Text style={[styles.icebreakerText, { color: theme.ink }]}>{prompt}</Text>
                    <AppIcon name="arrowRight" size={14} color={theme.primary} weight="bold" />
                  </Pressable>
                ))}
              </View>
            </View>
          ) : (
            messages.map((msg, index) => {
              const isUser = msg.role === 'user';
              const meta = getMessageGroupMeta(messages, index);
              const timestampLabel = meta.showTimestamp
                ? formatChatTimestamp(msg.created_at, nowRefMs)
                : '';
              const isLastOverall = index === messages.length - 1;
              const bubbleShape = getBubbleRadiusStyle(isUser, meta.position);

              return (
                <View
                  key={msg.message_id}
                  style={[
                    styles.msgItemWrap,
                    { marginTop: index === 0 ? 0 : meta.isSamePrev ? 3 : 14 },
                  ]}
                >
                  {!!timestampLabel && (
                    <Text style={[styles.timestampDivider, { color: theme.muted }]}>
                      {timestampLabel}
                    </Text>
                  )}

                  <View style={[styles.bubbleRow, isUser ? styles.bubbleRowUser : styles.bubbleRowAi]}>
                    {!isUser && (
                      <View style={styles.avatarGutter}>
                        {meta.showAvatar ? (
                          <View style={[styles.smallAiAvatar, { backgroundColor: theme.primary }]}>
                            <AppIcon name="sparkle" size={14} color="#FFFFFF" weight="fill" />
                          </View>
                        ) : null}
                      </View>
                    )}

                    <View
                      style={[
                        styles.bubble,
                        !isUser && (isDesktop ? styles.bubbleAiDesktop : styles.bubbleAi),
                        bubbleShape,
                        isUser
                          ? { backgroundColor: theme.paletteNavy }
                          : {
                              backgroundColor: INCOMING_BUBBLE_BG,
                              borderColor: INCOMING_BUBBLE_BORDER,
                              borderWidth: 1,
                            },
                      ]}
                    >
                      {isUser ? (
                        <Text
                          selectable
                          style={[
                            styles.bubbleText,
                            { color: '#FFFFFF' },
                          ]}
                        >
                          {msg.content}
                        </Text>
                      ) : (
                        <ChatMarkdownText content={msg.content} tone="assistant" />
                      )}
                    </View>
                  </View>

                  {isUser && isLastOverall && (
                    <Text style={[styles.deliveryMeta, { color: theme.muted }]}>
                      {sending ? 'Đang gửi...' : 'Đã gửi'}
                    </Text>
                  )}

                  {!isUser && msg.rich_cards?.length > 0 && (
                    <View style={styles.richStack}>
                      {msg.rich_cards.map((card, i) => renderRichCard(card, i))}
                    </View>
                  )}

                  {!isUser && msg.quick_replies?.length > 0 && (
                    <ScrollView
                      horizontal
                      showsHorizontalScrollIndicator={false}
                      style={styles.quickScroll}
                      contentContainerStyle={styles.quickScrollContent}
                    >
                      {msg.quick_replies.map(q => (
                        <Pressable
                          key={q}
                          disabled={sending}
                          onPress={() => void handleSend(q)}
                          style={({ pressed }) => [
                            styles.quickChip,
                            {
                              backgroundColor: pressed ? theme.primarySoft : theme.surface,
                              borderColor: theme.primaryBorder,
                              opacity: sending ? 0.55 : 1,
                            },
                          ]}
                        >
                          <Text style={[styles.quickText, { color: theme.primary }]}>{q}</Text>
                        </Pressable>
                      ))}
                    </ScrollView>
                  )}
                </View>
              );
            })
          )}

          {sending && (
            <View style={[styles.bubbleRow, styles.bubbleRowAi, { marginTop: 12 }]}>
              <View style={styles.avatarGutter}>
                <View style={[styles.smallAiAvatar, { backgroundColor: theme.primary }]}>
                  <AppIcon name="sparkle" size={14} color="#FFFFFF" weight="fill" />
                </View>
              </View>
              <TypingDotsBubble dotColor={theme.paletteSteel} />
            </View>
          )}
        </ScrollView>

        {/* Inline Messenger / iMessage Composer Dock */}
        <AssistantPromptComposer
          destinationName={activeDestination.name}
          sending={sending}
          onSend={handleSend}
          onOpenImport={() => setSocialOpen(true)}
          onFocusInput={() => scrollToBottom(true)}
        />
        </View>
      </KeyboardAvoidingView>

      <AddToTripSheet
        visible={Boolean(addTarget)}
        place={addTarget}
        initialStartTime={addTargetStartTime}
        onClose={() => {
          setAddTarget(null);
          setAddTargetStartTime(null);
        }}
        onAdded={(_, msg) => showToast(msg)}
        onRequestNewTrip={() => setWizardOpen(true)}
      />

      <TripWizardModal
        visible={wizardOpen}
        initialDestination={activeDestination}
        initialPrefill={wizardPrefill}
        onClose={() => {
          setWizardOpen(false);
          setWizardPrefill(null);
        }}
        onCreated={() => {
          setWizardPrefill(null);
          router.push('/(tabs)/trip');
        }}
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
  screen: { flex: 1, minHeight: 0, overflow: 'hidden' },
  chatShell: {
    flex: 1,
    minHeight: 0,
    width: '100%',
  },
  chatShellDesktop: {
    alignSelf: 'center',
    marginTop: 14,
    marginBottom: 72,
    borderRadius: surfaceMetrics.cardRadius,
    borderWidth: 1,
    overflow: 'hidden',
  },
  header: {
    borderBottomWidth: 1,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    flexShrink: 0,
  },
  headerInner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    maxWidth: 760,
    width: '100%',
    alignSelf: 'center',
  },
  headerAvatarWrap: {
    position: 'relative',
    width: 40,
    height: 40,
    flexShrink: 0,
  },
  headerAvatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  onlineDot: {
    position: 'absolute',
    right: -1,
    bottom: -1,
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: ONLINE_DOT_GREEN,
    borderWidth: 2,
  },
  headerTitle: {
    fontSize: 18,
    fontFamily: fonts.sansExtraBold,
    letterSpacing: -0.25,
  },
  headerSub: {
    fontSize: 12,
    fontFamily: fonts.sans,
    marginTop: 1,
  },
  headerActionsGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexShrink: 0,
  },
  headerActionBtn: {
    width: 36,
    height: 36,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  toastBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: spacing.md,
    marginTop: 8,
    paddingHorizontal: 13,
    paddingVertical: 10,
    borderRadius: surfaceMetrics.toastRadius,
    borderWidth: 1,
    maxWidth: 760,
    alignSelf: 'center',
    width: '92%',
  },
  toastText: {
    flex: 1,
    fontSize: 12.5,
    fontFamily: fonts.sansSemiBold,
  },
  chatScroll: {
    flex: 1,
  },
  chatContent: {
    paddingHorizontal: spacing.md,
    paddingTop: 14,
    paddingBottom: 18,
    maxWidth: 760,
    width: '100%',
    alignSelf: 'center',
  },
  chatContentEmpty: {
    flexGrow: 1,
    justifyContent: 'center',
  },
  centerBox: {
    paddingVertical: 48,
    alignItems: 'center',
  },
  welcomeBox: {
    alignItems: 'center',
    paddingVertical: 16,
    gap: 8,
  },
  welcomeAvatarWrap: {
    position: 'relative',
    width: 72,
    height: 72,
    marginBottom: 4,
  },
  welcomeAvatar: {
    width: 72,
    height: 72,
    borderRadius: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  welcomeOnlineDot: {
    position: 'absolute',
    right: 2,
    bottom: 2,
    width: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: ONLINE_DOT_GREEN,
    borderWidth: 3,
  },
  welcomeTitle: {
    fontSize: 20,
    fontFamily: fonts.sansBold,
    letterSpacing: -0.3,
    textAlign: 'center',
  },
  welcomeMeta: {
    fontSize: 12.5,
    fontFamily: fonts.sansSemiBold,
    textAlign: 'center',
  },
  welcomeSub: {
    fontSize: 13.5,
    fontFamily: fonts.sans,
    textAlign: 'center',
    lineHeight: 23,
    maxWidth: 360,
    marginBottom: 10,
  },
  icebreakerList: {
    width: '100%',
    maxWidth: 420,
    gap: 10,
  },
  icebreakerPill: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 13,
    borderRadius: 12,
    borderWidth: 1,
  },
  icebreakerText: {
    flex: 1,
    fontSize: 13.5,
    fontFamily: fonts.sansMedium,
    lineHeight: 22,
  },
  msgItemWrap: {
    width: '100%',
  },
  timestampDivider: {
    fontSize: 11.5,
    fontFamily: fonts.sansMedium,
    textAlign: 'center',
    marginTop: 4,
    marginBottom: 10,
  },
  bubbleRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    width: '100%',
  },
  bubbleRowUser: {
    justifyContent: 'flex-end',
  },
  bubbleRowAi: {
    justifyContent: 'flex-start',
  },
  avatarGutter: {
    width: 28,
    marginRight: 8,
    alignItems: 'center',
    justifyContent: 'flex-end',
    flexShrink: 0,
  },
  smallAiAvatar: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bubble: {
    maxWidth: '78%',
    paddingHorizontal: 15,
    paddingVertical: 11,
  },
  bubbleAi: {
    maxWidth: '84%',
  },
  bubbleAiDesktop: {
    maxWidth: '86%',
  },
  bubbleText: {
    fontSize: 14.5,
    fontFamily: fonts.sans,
    lineHeight: 24,
  },
  deliveryMeta: {
    fontSize: 11,
    fontFamily: fonts.sansMedium,
    textAlign: 'right',
    marginTop: 4,
    marginRight: 4,
  },
  richStack: {
    width: '100%',
    paddingLeft: 36,
    marginTop: 8,
    gap: 10,
  },
  cardHeaderText: {
    fontSize: 13.5,
    fontFamily: fonts.sansBold,
  },
  richBox: {
    padding: 14,
    borderRadius: surfaceMetrics.cardRadius,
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
    fontSize: 13,
    fontFamily: fonts.sans,
    lineHeight: 21,
  },
  richBody: {
    fontSize: 13.5,
    fontFamily: fonts.sans,
    lineHeight: 22,
  },
  statusSuccess: {
    fontSize: 13,
    fontFamily: fonts.sansBold,
  },
  hotlineRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  hotlineBtn: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: surfaceMetrics.chipRadius,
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
    borderRadius: surfaceMetrics.controlRadius,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  quickScroll: {
    marginTop: 8,
    flexGrow: 0,
  },
  quickScrollContent: {
    paddingLeft: 36,
    paddingRight: 8,
    gap: 7,
  },
  quickWrapRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
  },
  quickChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: surfaceMetrics.chipRadius,
    borderWidth: 1,
  },
  quickText: {
    fontSize: 12.5,
    fontFamily: fonts.sansSemiBold,
  },
  typingBubble: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 15,
    paddingVertical: 13,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    borderBottomRightRadius: 20,
    borderBottomLeftRadius: 6,
  },
  typingDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  generatedCard: {
    borderRadius: surfaceMetrics.cardRadius,
    borderWidth: 1.5,
    overflow: 'hidden',
  },
  generatedHeader: {
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 4,
  },
  generatedBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  generatedBadgeText: {
    color: '#EFF3FF',
    fontSize: 10.5,
    fontFamily: fonts.sansBold,
    letterSpacing: 0.6,
  },
  generatedTitle: {
    color: '#FFFFFF',
    fontSize: 16,
    fontFamily: fonts.sansExtraBold,
  },
  generatedBody: {
    padding: 13,
    gap: 10,
  },
  generatedKpiRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
  },
  generatedKpiPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: surfaceMetrics.chipRadius,
    borderWidth: 1,
  },
  generatedKpiText: {
    fontSize: 12,
    fontFamily: fonts.sansSemiBold,
  },
  replanCard: {
    borderRadius: surfaceMetrics.cardRadius,
    borderWidth: 1,
    overflow: 'hidden',
  },
  replanHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 13,
    paddingVertical: 11,
    borderBottomWidth: 1,
  },
  replanIconBox: {
    width: surfaceMetrics.iconBoxSize,
    height: surfaceMetrics.iconBoxSize,
    borderRadius: surfaceMetrics.iconBoxRadius,
    alignItems: 'center',
    justifyContent: 'center',
  },
  replanMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  replanDayPill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: surfaceMetrics.chipRadius,
  },
  replanDayPillText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontFamily: fonts.sansBold,
    letterSpacing: 0.5,
  },
  replanCountText: {
    fontSize: 11.5,
    fontFamily: fonts.sansSemiBold,
  },
  replanTitle: {
    fontSize: 14.5,
    fontFamily: fonts.sansBold,
    lineHeight: 20,
  },
  replanBody: {
    padding: 13,
    gap: 10,
  },
  replanOptionBar: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
  },
  replanOptTab: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: surfaceMetrics.chipRadius,
    borderWidth: 1,
  },
  replanOptTabText: {
    fontSize: 12,
    fontFamily: fonts.sansBold,
  },
  replanSummary: {
    fontSize: 12.5,
    fontFamily: fonts.sans,
    lineHeight: 19,
  },
  replanDiffList: {
    gap: 8,
  },
  diffCard: {
    borderRadius: surfaceMetrics.controlRadius,
    borderWidth: 1,
    padding: 10,
    gap: 6,
  },
  diffKindRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  diffKindPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: surfaceMetrics.chipRadius,
    borderWidth: 1,
  },
  diffKindText: {
    fontSize: 11,
    fontFamily: fonts.sansBold,
  },
  diffRowBox: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
    paddingHorizontal: 9,
    paddingVertical: 7,
    borderRadius: surfaceMetrics.chipRadius,
    borderWidth: 1,
  },
  diffRowAfter: {
    borderLeftWidth: 3.5,
  },
  diffTagBadge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  diffTagText: {
    fontSize: 9.5,
    fontFamily: fonts.sansBold,
    letterSpacing: 0.4,
  },
  diffTimePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: surfaceMetrics.chipRadius,
  },
  diffTimeText: {
    fontSize: 11,
    fontFamily: fonts.monoBold,
  },
  diffPlaceBefore: {
    flex: 1,
    minWidth: 120,
    fontSize: 12.5,
    fontFamily: fonts.sansMedium,
    lineHeight: 18,
  },
  diffPlaceAfter: {
    flex: 1,
    minWidth: 120,
    fontSize: 13,
    fontFamily: fonts.sansBold,
    lineHeight: 18,
  },
  diffArrowRow: {
    alignItems: 'center',
    marginVertical: -2,
  },
  diffArrowCircle: {
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  diffRemovedNote: {
    flex: 1,
    fontSize: 12,
    fontFamily: fonts.sansMedium,
  },
  tradeoffBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 7,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: surfaceMetrics.controlRadius,
    borderWidth: 1,
  },
  tradeoffText: {
    flex: 1,
    fontSize: 12,
    fontFamily: fonts.sans,
    lineHeight: 18,
  },
  replanStatusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: surfaceMetrics.controlRadius,
    borderWidth: 1,
  },
  replanActions: {
    gap: 8,
  },
});
