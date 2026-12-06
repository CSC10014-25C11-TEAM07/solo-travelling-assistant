import { router, useFocusEffect } from 'expo-router';
import { type ComponentRef, useCallback, useRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  LiquidGlassCard,
  LiquidGlassPressable,
  SylvanScene,
} from '@/components/glass/LiquidGlass';
import { AppIcon } from '@/components/ui/AppIcon';
import { BadgePill, IconBadge } from '@/components/ui/travel-primitives';
import { PlaceCard } from '@/components/v2/PlaceCard';
import { PlanBuilderModal } from '@/components/v2/PlanBuilderModal';
import { SocialImportModal } from '@/components/v2/SocialImportModal';
import { useAssistant } from '@/features/v2/context';
import {
  clearChatHistory,
  completeOnboarding,
  getChatHistory,
  sendChatMessage,
  type ChatMessage,
} from '@/services/v2-api';
import { useAppTheme } from '@/theme/ThemeProvider';
import { fonts, radius, spacing } from '@/theme/highland';

export default function AssistantScreen() {
  const { profile, setProfile, setEnriched, setSelectedStay, selectedStayId } = useAssistant();
  const { theme } = useAppTheme();
  const insets = useSafeAreaInsets();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [aiMode, setAiMode] = useState<string>('');
  const [planOpen, setPlanOpen] = useState(false);
  const [socialOpen, setSocialOpen] = useState(false);
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);

  const loadHistory = useCallback(async () => {
    setLoading(true);
    try {
      const res = await getChatHistory();
      setMessages(res.messages);
      setProfile(res.profile);
    } finally {
      setLoading(false);
    }
  }, [setProfile]);

  useFocusEffect(
    useCallback(() => {
      void loadHistory();
    }, [loadHistory])
  );

  async function handleSend(textOverride?: string) {
    const text = (textOverride ?? input).trim();
    if (!text || sending) return;
    setInput('');
    const optimistic: ChatMessage = {
      message_id: `tmp-${Date.now()}`,
      role: 'user',
      content: text,
      rich_cards: [],
      quick_replies: [],
      created_at: new Date().toISOString(),
    };
    setMessages(prev => [...prev, optimistic]);
    setSending(true);
    setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 80);

    try {
      const res = await sendChatMessage(text);
      setMessages(prev => [
        ...prev.filter(m => m.message_id !== optimistic.message_id),
        optimistic,
        res.message,
      ]);
      setProfile(res.profile);
      setAiMode(res.ai_mode);
      setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 120);
    } catch (e) {
      setMessages(prev => [
        ...prev,
        {
          message_id: `err-${Date.now()}`,
          role: 'assistant',
          content: e instanceof Error ? e.message : 'AI đang bận, bạn thử gửi lại nhé.',
          rich_cards: [],
          quick_replies: ['Thử lại'],
          created_at: new Date().toISOString(),
        },
      ]);
    } finally {
      setSending(false);
    }
  }

  async function handleSkipOnboarding() {
    try {
      const updated = await completeOnboarding();
      setProfile(updated);
    } catch {
      // navigate anyway
    }
    router.replace('/(tabs)');
  }

  async function handleResetChat() {
    await clearChatHistory();
    await loadHistory();
  }

  const latestQuickReplies =
    [...messages].reverse().find(m => m.role === 'assistant' && m.quick_replies?.length > 0)
      ?.quick_replies ?? [];
  const dockClearance = Math.max(insets.bottom, Platform.OS === 'web' ? 12 : 10) + 74;

  return (
    <SylvanScene>
      <SafeAreaView style={styles.screen} edges={['top']}>
        <KeyboardAvoidingView
          style={styles.container}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          {/* Liquid Glass Top Bar */}
          <View style={styles.headerOuter}>
            <LiquidGlassCard variant="surface" borderRadius={radius.xl} contentStyle={styles.header}>
              <IconBadge name="sparkle" color={theme.accentDark} bg={theme.accentSoft} size="md" />
              <View style={{ flex: 1, gap: 2 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  <Text accessibilityRole="header" style={[styles.title, { color: theme.ink }]}>
                    Trợ lý AI Co-Pilot
                  </Text>
                  {!!aiMode && (
                    <BadgePill
                      icon={aiMode === 'GEMINI' ? 'broadcast' : 'bolt'}
                      label={aiMode === 'GEMINI' ? 'GEMINI LIVE' : 'SMART MODE'}
                      mono
                      color={theme.pine}
                      bg={theme.pineSoft}
                    />
                  )}
                </View>
                <View style={styles.memoryRow}>
                  <AppIcon name="cpu" size={12} color={theme.muted} weight="duotone" />
                  <Text style={[styles.memoryBar, { color: theme.muted }]} numberOfLines={1}>
                    {profile?.ai_memory_summary || 'Kể về xe máy & kinh nghiệm đổ đèo để AI nhớ nhé'}
                  </Text>
                </View>
              </View>

              <View style={styles.headerActions}>
                <Pressable
                  onPress={() => setSocialOpen(true)}
                  accessibilityRole="button"
                  accessibilityLabel="Dán bài review mạng xã hội"
                  style={({ pressed }) => [
                    styles.smallBtn,
                    {
                      backgroundColor: theme.glassInset,
                      borderColor: theme.border,
                      opacity: pressed ? 0.78 : 1,
                    },
                  ]}
                >
                  <AppIcon name="article" size={15} color={theme.ink} weight="duotone" />
                  <Text style={[styles.smallBtnText, { color: theme.ink }]}>Review</Text>
                </Pressable>

                {profile && !profile.onboarding_completed ? (
                  <Pressable
                    onPress={() => void handleSkipOnboarding()}
                    accessibilityRole="button"
                    accessibilityLabel="Bỏ qua hướng dẫn ban đầu"
                    style={({ pressed }) => [
                      styles.smallBtn,
                      {
                        backgroundColor: theme.pineSoft,
                        borderColor: theme.pineBorder,
                        opacity: pressed ? 0.78 : 1,
                      },
                    ]}
                  >
                    <Text style={[styles.smallBtnText, { color: theme.pine }]}>Để sau</Text>
                    <AppIcon name="caretRight" size={14} color={theme.pine} weight="bold" />
                  </Pressable>
                ) : (
                  <Pressable
                    onPress={() => void handleResetChat()}
                    accessibilityRole="button"
                    accessibilityLabel="Bắt đầu cuộc trò chuyện mới"
                    style={({ pressed }) => [
                      styles.iconOnlyBtn,
                      {
                        backgroundColor: theme.glassInset,
                        borderColor: theme.border,
                        opacity: pressed ? 0.78 : 1,
                      },
                    ]}
                  >
                    <AppIcon name="refresh" size={16} color={theme.ink} weight="bold" />
                  </Pressable>
                )}
              </View>
            </LiquidGlassCard>
          </View>

          {/* Chat Stream */}
          {loading ? (
            <View style={styles.center}>
              <ActivityIndicator color={theme.pine} size="large" />
            </View>
          ) : (
            <ScrollView
              ref={scrollRef}
              contentContainerStyle={styles.chatList}
              showsVerticalScrollIndicator={false}
              onContentSizeChange={() => scrollRef.current?.scrollToEnd({ animated: false })}
            >
              {messages.map(msg => {
                const isUser = msg.role === 'user';
                return (
                  <View
                    key={msg.message_id}
                    style={[styles.msgGroup, isUser && { alignItems: 'flex-end' }]}
                  >
                    {isUser ? (
                      <View
                        style={[
                          styles.bubble,
                          styles.userBubble,
                          { backgroundColor: theme.pine },
                        ]}
                      >
                        <Text style={[styles.bubbleText, { color: theme.onPine }]}>
                          {msg.content.replace(/\*\*/g, '')}
                        </Text>
                      </View>
                    ) : (
                      <LiquidGlassCard
                        variant="surface"
                        borderRadius={radius.xl}
                        style={styles.aiBubbleWrap}
                        contentStyle={styles.aiBubble}
                      >
                        <View style={styles.aiSpeakerRow}>
                          <AppIcon name="sparkle" size={12} color={theme.accentDark} weight="fill" />
                          <Text style={[styles.aiSpeaker, { color: theme.accentDark }]}>
                            AI ĐÀ LẠT CO-PILOT
                          </Text>
                        </View>
                        <Text style={[styles.bubbleText, { color: theme.ink }]}>
                          {msg.content.replace(/\*\*/g, '')}
                        </Text>
                      </LiquidGlassCard>
                    )}

                    {/* Rich Interactive Cards from AI */}
                    {!isUser &&
                      msg.rich_cards?.map((card, cIdx) => {
                        if (card.type === 'PROFILE_MEMORY') {
                          return (
                            <LiquidGlassCard
                              key={cIdx}
                              variant="tinted"
                              tintBg={theme.successSoft}
                              tintBorder={theme.successBorder}
                              borderRadius={radius.md}
                              style={styles.memoryCardOuter}
                              contentStyle={styles.memoryCard}
                            >
                              <View style={styles.memoryCardHead}>
                                <AppIcon name="cpu" size={14} color={theme.success} weight="duotone" />
                                <Text style={[styles.memoryCardTitle, { color: theme.success }]}>
                                  {card.title}
                                </Text>
                              </View>
                              <Text style={[styles.memoryCardBody, { color: theme.ink }]}>
                                {card.summary}
                              </Text>
                            </LiquidGlassCard>
                          );
                        }
                        if (card.type === 'PLACE_LIST' && card.places.length > 0) {
                          return (
                            <View key={cIdx} style={{ width: '100%', gap: 8, marginTop: 4 }}>
                              <Text style={[styles.cardListTitle, { color: theme.inkSecondary }]}>
                                {card.title}
                              </Text>
                              <ScrollView
                                horizontal
                                showsHorizontalScrollIndicator={false}
                                contentContainerStyle={{ gap: 10, paddingRight: 16 }}
                              >
                                {card.places.map(p => (
                                  <PlaceCard
                                    key={p.place_id}
                                    place={p}
                                    compact
                                    selectedStay={selectedStayId === p.place_id}
                                    onPress={() => p.place_id && router.push(`/place/${p.place_id}`)}
                                    primaryAction={
                                      p.category === 'STAY' && p.place_id
                                        ? {
                                            label:
                                              selectedStayId === p.place_id
                                                ? 'Đã chọn lưu trú'
                                                : 'Chọn homestay này',
                                            onPress: () => setSelectedStay(p.place_id!, p.name, p),
                                          }
                                        : undefined
                                    }
                                  />
                                ))}
                              </ScrollView>
                            </View>
                          );
                        }
                        if (card.type === 'SOS_EMERGENCY') {
                          return (
                            <LiquidGlassCard
                              key={cIdx}
                              variant="tinted"
                              tintBg={theme.dangerSoft}
                              tintBorder={theme.dangerBorder}
                              borderRadius={radius.md}
                              style={styles.memoryCardOuter}
                              contentStyle={styles.memoryCard}
                            >
                              <View style={styles.memoryCardHead}>
                                <AppIcon name="shield" size={15} color={theme.danger} weight="fill" />
                                <Text style={[styles.memoryCardTitle, { color: theme.danger }]}>
                                  {card.title}
                                </Text>
                              </View>
                              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 }}>
                                {card.hotlines.map(h => (
                                  <Pressable
                                    key={h.phone}
                                    onPress={() => void Linking.openURL(`tel:${h.phone}`)}
                                    accessibilityRole="button"
                                    style={{
                                      paddingHorizontal: 12,
                                      paddingVertical: 8,
                                      borderRadius: radius.pill,
                                      backgroundColor: h.phone === '115' ? theme.dangerSolid : theme.surface,
                                      borderWidth: 1,
                                      borderColor: theme.dangerBorder,
                                    }}
                                  >
                                    <Text
                                      style={{
                                        fontSize: 12.5,
                                        fontFamily: fonts.sansBold,
                                        color: h.phone === '115' ? theme.onDangerSolid : theme.danger,
                                      }}
                                    >
                                      {h.label}
                                    </Text>
                                  </Pressable>
                                ))}
                                {card.emergency_contact?.phone ? (
                                  <Pressable
                                    onPress={() => void Linking.openURL(`tel:${card.emergency_contact!.phone}`)}
                                    accessibilityRole="button"
                                    style={{
                                      paddingHorizontal: 12,
                                      paddingVertical: 8,
                                      borderRadius: radius.pill,
                                      backgroundColor: theme.surface,
                                      borderWidth: 1,
                                      borderColor: theme.pineBorder,
                                    }}
                                  >
                                    <Text style={{ fontSize: 12.5, fontFamily: fonts.sansBold, color: theme.pine }}>
                                      Gọi {card.emergency_contact.name || 'Người thân'}
                                    </Text>
                                  </Pressable>
                                ) : null}
                              </View>
                            </LiquidGlassCard>
                          );
                        }
                        if (card.type === 'EXPENSE_LOGGED') {
                          return (
                            <LiquidGlassCard
                              key={cIdx}
                              variant="tinted"
                              tintBg={theme.successSoft}
                              tintBorder={theme.successBorder}
                              borderRadius={radius.md}
                              style={styles.memoryCardOuter}
                              contentStyle={styles.memoryCard}
                            >
                              <View style={styles.memoryCardHead}>
                                <AppIcon name="checkCircle" size={14} color={theme.success} weight="fill" />
                                <Text style={[styles.memoryCardTitle, { color: theme.success }]}>
                                  {card.title}
                                </Text>
                              </View>
                              <Text style={[styles.memoryCardBody, { color: theme.ink }]}>
                                Tổng đã chi: {card.total_spent_vnd.toLocaleString('vi-VN')} VNĐ
                                {card.budget_vnd
                                  ? ` · Còn lại ${(card.budget_vnd - card.total_spent_vnd).toLocaleString('vi-VN')} VNĐ`
                                  : ''}
                              </Text>
                            </LiquidGlassCard>
                          );
                        }
                        if (card.type === 'PLAN_ACTION' || card.type === 'PLAN_SHORTCUT') {
                          return (
                            <LiquidGlassPressable
                              key={cIdx}
                              onPress={() => setPlanOpen(true)}
                              accessibilityRole="button"
                              style={{ width: '92%' }}
                            >
                              <LiquidGlassCard
                                variant="surface"
                                tintBorder={theme.pine}
                                contentStyle={styles.actionCard}
                              >
                                <Text style={[styles.actionCardTitle, { color: theme.pine }]}>
                                  {card.title}
                                </Text>
                                <Text style={[styles.actionCardSub, { color: theme.muted }]}>
                                  {card.subtitle}
                                </Text>
                                <View style={[styles.actionCta, { backgroundColor: theme.pine }]}>
                                  <AppIcon name="sparkle" size={16} color={theme.onPine} weight="duotone" />
                                  <Text style={[styles.actionCtaText, { color: theme.onPine }]}>
                                    {card.cta_label || 'Mở Lập lịch thông minh'}
                                  </Text>
                                </View>
                              </LiquidGlassCard>
                            </LiquidGlassPressable>
                          );
                        }
                        if (card.type === 'ADAPT_ACTION' || card.type === 'ADAPT_SHORTCUT') {
                          return (
                            <LiquidGlassPressable
                              key={cIdx}
                              onPress={() => router.push('/(tabs)/trip')}
                              accessibilityRole="button"
                              style={{ width: '92%' }}
                            >
                              <LiquidGlassCard
                                variant="surface"
                                tintBorder={theme.accent}
                                contentStyle={styles.actionCard}
                              >
                                <Text style={[styles.actionCardTitle, { color: theme.accentDark }]}>
                                  {card.title}
                                </Text>
                                <Text style={[styles.actionCardSub, { color: theme.muted }]}>
                                  {card.subtitle}
                                </Text>
                                <View style={[styles.actionCta, { backgroundColor: theme.accent }]}>
                                  <AppIcon name="bolt" size={16} color={theme.onAccent} weight="fill" />
                                  <Text style={[styles.actionCtaText, { color: theme.onAccent }]}>
                                    {card.cta_label || 'Mở Hành trình & Xem phương án ADAPT'}
                                  </Text>
                                </View>
                              </LiquidGlassCard>
                            </LiquidGlassPressable>
                          );
                        }
                        if (card.type === 'CITATIONS' && card.items.length > 0) {
                          return (
                            <View
                              key={cIdx}
                              style={{
                                width: '92%',
                                flexDirection: 'row',
                                flexWrap: 'wrap',
                                gap: 6,
                                marginTop: 2,
                              }}
                            >
                              {card.items.map(item => (
                                <View
                                  key={item.doc_id}
                                  style={{
                                    paddingHorizontal: 9,
                                    paddingVertical: 4,
                                    borderRadius: radius.pill,
                                    backgroundColor: theme.surfaceMuted,
                                    borderWidth: StyleSheet.hairlineWidth,
                                    borderColor: theme.border,
                                  }}
                                >
                                  <Text
                                    style={{
                                      fontSize: 10.5,
                                      fontFamily: fonts.sansMedium,
                                      color: theme.muted,
                                    }}
                                  >
                                    Nguồn: {item.source}
                                  </Text>
                                </View>
                              ))}
                            </View>
                          );
                        }
                        return null;
                      })}
                  </View>
                );
              })}

              {sending && (
                <LiquidGlassCard
                  variant="surface"
                  borderRadius={radius.xl}
                  contentStyle={styles.sendingBubble}
                >
                  <ActivityIndicator color={theme.pine} size="small" />
                  <Text style={[styles.muted, { color: theme.muted }]}>
                    AI đang phân tích & tra cứu kho Đà Lạt…
                  </Text>
                </LiquidGlassCard>
              )}
            </ScrollView>
          )}

          {/* Quick Reply Chips */}
          {latestQuickReplies.length > 0 && !sending && (
            <View style={styles.quickWrap}>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.quickRow}
              >
                {latestQuickReplies.map(qr => (
                  <Pressable
                    key={qr}
                    onPress={() => void handleSend(qr)}
                    accessibilityRole="button"
                    style={({ pressed }) => [
                      styles.quickChip,
                      {
                        backgroundColor: theme.glassSurface,
                        borderColor: theme.pineBorder,
                        opacity: pressed ? 0.78 : 1,
                      },
                    ]}
                  >
                    <Text style={[styles.quickText, { color: theme.pine }]}>{qr}</Text>
                  </Pressable>
                ))}
              </ScrollView>
            </View>
          )}

          {/* Floating Liquid Glass Composer sitting cleanly above Tab Dock */}
          <View style={[styles.composerOuter, { marginBottom: dockClearance }]}>
            <LiquidGlassCard
              variant="clear"
              borderRadius={radius.xl}
              contentStyle={styles.composer}
            >
              <TextInput
                value={input}
                onChangeText={setInput}
                accessibilityLabel="Nhập tin nhắn gửi Trợ lý AI"
                placeholder="Hỏi tự do (VD: Đi trượt cỏ ở đâu? Vừa đổ xăng 70k, Thời tiết Đèo Bảo Lộc)…"
                placeholderTextColor={theme.muted}
                style={[
                  styles.composerInput,
                  {
                    backgroundColor: theme.glassInset,
                    borderColor: theme.border,
                    color: theme.ink,
                  },
                ]}
                onSubmitEditing={() => void handleSend()}
                returnKeyType="send"
              />
              <LiquidGlassPressable
                disabled={sending || !input.trim()}
                onPress={() => void handleSend()}
                accessibilityRole="button"
                accessibilityLabel="Gửi tin nhắn"
                style={[
                  styles.sendBtn,
                  {
                    backgroundColor: theme.accent,
                    opacity: !input.trim() || sending ? 0.45 : 1,
                  },
                ]}
              >
                <AppIcon name="send" size={18} color={theme.onAccent} weight="fill" />
              </LiquidGlassPressable>
            </LiquidGlassCard>
          </View>
        </KeyboardAvoidingView>

        <PlanBuilderModal
          visible={planOpen}
          onClose={() => setPlanOpen(false)}
          onConfirmed={confirmed => {
            setEnriched(confirmed);
            router.push('/(tabs)/trip');
          }}
        />

        <SocialImportModal
          visible={socialOpen}
          onClose={() => setSocialOpen(false)}
          onImported={() => void loadHistory()}
        />
      </SafeAreaView>
    </SylvanScene>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  container: { flex: 1, width: '100%', maxWidth: 740, alignSelf: 'center' },
  headerOuter: {
    paddingHorizontal: spacing.md,
    paddingTop: spacing.xs,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 13,
    paddingVertical: 11,
    gap: 10,
  },
  title: {
    fontSize: 18,
    fontFamily: fonts.serifBold,
    letterSpacing: -0.2,
  },
  memoryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  memoryBar: {
    flex: 1,
    fontSize: 12,
    fontFamily: fonts.sans,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  smallBtn: {
    minHeight: 38,
    paddingHorizontal: 10,
    borderRadius: radius.sm,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  smallBtnText: {
    fontSize: 12,
    fontFamily: fonts.sansBold,
  },
  iconOnlyBtn: {
    width: 38,
    height: 38,
    borderRadius: radius.sm,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  chatList: {
    padding: spacing.md,
    gap: 14,
    paddingBottom: spacing.sm,
  },
  msgGroup: {
    gap: 8,
    alignItems: 'flex-start',
  },
  bubble: {
    maxWidth: '88%',
    borderRadius: radius.xl,
    paddingHorizontal: 15,
    paddingVertical: 12,
  },
  userBubble: {
    borderBottomRightRadius: 6,
  },
  aiBubbleWrap: {
    maxWidth: '90%',
  },
  aiBubble: {
    paddingHorizontal: 15,
    paddingVertical: 12,
    gap: 5,
  },
  sendingBubble: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 15,
    paddingVertical: 12,
    alignSelf: 'flex-start',
  },
  aiSpeakerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  aiSpeaker: {
    fontSize: 10.5,
    fontFamily: fonts.monoBold,
    letterSpacing: 0.4,
  },
  bubbleText: {
    fontSize: 14,
    fontFamily: fonts.sans,
    lineHeight: 22,
  },
  muted: { fontSize: 13, fontFamily: fonts.sans },
  memoryCardOuter: { maxWidth: '92%' },
  memoryCard: {
    padding: 12,
    gap: 4,
  },
  memoryCardHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  memoryCardTitle: {
    fontSize: 12,
    fontFamily: fonts.sansBold,
  },
  memoryCardBody: {
    fontSize: 13,
    fontFamily: fonts.sansSemiBold,
    lineHeight: 19,
  },
  cardListTitle: {
    fontSize: 12,
    fontFamily: fonts.sansBold,
    paddingLeft: 4,
  },
  actionCard: {
    padding: 15,
    gap: 7,
  },
  actionCardTitle: {
    fontSize: 16,
    fontFamily: fonts.serifBold,
  },
  actionCardSub: {
    fontSize: 13,
    fontFamily: fonts.sans,
    lineHeight: 19,
  },
  actionCta: {
    marginTop: 4,
    minHeight: 44,
    borderRadius: radius.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
  },
  actionCtaText: {
    fontSize: 13,
    fontFamily: fonts.sansBold,
  },
  quickWrap: {
    height: 46,
    justifyContent: 'center',
  },
  quickRow: {
    paddingHorizontal: 14,
    gap: 8,
    alignItems: 'center',
  },
  quickChip: {
    height: 36,
    borderWidth: 1,
    paddingHorizontal: 13,
    borderRadius: radius.pill,
    justifyContent: 'center',
  },
  quickText: {
    fontSize: 12,
    fontFamily: fonts.sansBold,
  },
  composerOuter: {
    paddingHorizontal: 14,
    paddingTop: 6,
  },
  composer: {
    flexDirection: 'row',
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    alignItems: 'center',
  },
  composerInput: {
    flex: 1,
    minHeight: 44,
    borderRadius: radius.lg,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 14,
    fontFamily: fonts.sans,
  },
  sendBtn: {
    width: 44,
    height: 44,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
