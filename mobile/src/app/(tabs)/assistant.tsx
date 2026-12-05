import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';
import { type ComponentRef, useCallback, useRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import {
  BadgePill,
  IconBadge,
  cardShadow,
} from '@/components/ui/travel-primitives';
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
import { radius, spacing } from '@/theme/highland';

export default function AssistantScreen() {
  const { profile, setProfile, setEnriched, setSelectedStay, selectedStayId } = useAssistant();
  const { theme } = useAppTheme();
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

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: theme.bg }]} edges={['top']}>
      <KeyboardAvoidingView
        style={styles.container}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        {/* Top Bar */}
        <View
          style={[
            styles.header,
            { backgroundColor: theme.surface, borderColor: theme.border },
          ]}
        >
          <IconBadge name="sparkles" color={theme.accentDark} bg={theme.accentSoft} size="md" />
          <View style={{ flex: 1, gap: 2 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              <Text accessibilityRole="header" style={[styles.title, { color: theme.ink }]}>
                Trợ lý AI Co-Pilot
              </Text>
              {!!aiMode && (
                <BadgePill
                  icon={aiMode === 'GEMINI' ? 'radio-outline' : 'flash-outline'}
                  label={aiMode === 'GEMINI' ? 'Gemini Live' : 'Smart Mode'}
                  color={theme.pine}
                  bg={theme.pineSoft}
                />
              )}
            </View>
            <View style={styles.memoryRow}>
              <Ionicons
                name="hardware-chip-outline"
                size={12}
                color={theme.muted}
                accessibilityElementsHidden
                importantForAccessibility="no"
              />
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
                  backgroundColor: theme.surfaceMuted,
                  borderColor: theme.border,
                  opacity: pressed ? 0.78 : 1,
                },
              ]}
            >
              <Ionicons name="document-text-outline" size={16} color={theme.ink} />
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
                <Ionicons name="chevron-forward" size={14} color={theme.pine} />
              </Pressable>
            ) : (
              <Pressable
                onPress={() => void handleResetChat()}
                accessibilityRole="button"
                accessibilityLabel="Bắt đầu cuộc trò chuyện mới"
                style={({ pressed }) => [
                  styles.iconOnlyBtn,
                  {
                    backgroundColor: theme.surfaceMuted,
                    borderColor: theme.border,
                    opacity: pressed ? 0.78 : 1,
                  },
                ]}
              >
                <Ionicons name="refresh-outline" size={17} color={theme.ink} />
              </Pressable>
            )}
          </View>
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
                  <View
                    style={[
                      styles.bubble,
                      isUser
                        ? [styles.userBubble, { backgroundColor: theme.pine }]
                        : [
                            styles.aiBubble,
                            { backgroundColor: theme.surface, borderColor: theme.border },
                            cardShadow(theme),
                          ],
                    ]}
                  >
                    {!isUser && (
                      <View style={styles.aiSpeakerRow}>
                        <Ionicons
                          name="sparkles"
                          size={12}
                          color={theme.accentDark}
                          accessibilityElementsHidden
                          importantForAccessibility="no"
                        />
                        <Text style={[styles.aiSpeaker, { color: theme.accentDark }]}>
                          AI Đà Lạt Co-Pilot
                        </Text>
                      </View>
                    )}
                    <Text
                      style={[
                        styles.bubbleText,
                        { color: isUser ? theme.onPine : theme.ink },
                      ]}
                    >
                      {msg.content.replace(/\*\*/g, '')}
                    </Text>
                  </View>

                  {/* Rich Interactive Cards from AI */}
                  {!isUser &&
                    msg.rich_cards?.map((card, cIdx) => {
                      if (card.type === 'PROFILE_MEMORY') {
                        return (
                          <View
                            key={cIdx}
                            style={[
                              styles.memoryCard,
                              {
                                backgroundColor: theme.successSoft,
                                borderLeftColor: theme.success,
                                borderColor: theme.successBorder,
                              },
                            ]}
                          >
                            <View style={styles.memoryCardHead}>
                              <Ionicons
                                name="hardware-chip-outline"
                                size={14}
                                color={theme.success}
                              />
                              <Text style={[styles.memoryCardTitle, { color: theme.success }]}>
                                {card.title}
                              </Text>
                            </View>
                            <Text style={[styles.memoryCardBody, { color: theme.ink }]}>
                              {card.summary}
                            </Text>
                          </View>
                        );
                      }
                      if (card.type === 'PLACE_LIST' && card.places.length > 0) {
                        return (
                          <View key={cIdx} style={{ width: '100%', gap: 8, marginTop: 4 }}>
                            <Text style={[styles.cardListTitle, { color: theme.muted }]}>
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
                                          onPress: () => setSelectedStay(p.place_id!, p.name),
                                        }
                                      : undefined
                                  }
                                />
                              ))}
                            </ScrollView>
                          </View>
                        );
                      }
                      if (card.type === 'PLAN_ACTION') {
                        return (
                          <Pressable
                            key={cIdx}
                            onPress={() => setPlanOpen(true)}
                            accessibilityRole="button"
                            style={({ pressed }) => [
                              styles.actionCard,
                              {
                                backgroundColor: theme.surface,
                                borderColor: theme.pine,
                                opacity: pressed ? 0.88 : 1,
                              },
                              cardShadow(theme),
                            ]}
                          >
                            <Text style={[styles.actionCardTitle, { color: theme.pine }]}>
                              {card.title}
                            </Text>
                            <Text style={[styles.actionCardSub, { color: theme.muted }]}>
                              {card.subtitle}
                            </Text>
                            <View style={[styles.actionCta, { backgroundColor: theme.pine }]}>
                              <Ionicons name="sparkles-outline" size={16} color={theme.onPine} />
                              <Text style={[styles.actionCtaText, { color: theme.onPine }]}>
                                {card.cta_label}
                              </Text>
                            </View>
                          </Pressable>
                        );
                      }
                      if (card.type === 'ADAPT_ACTION') {
                        return (
                          <Pressable
                            key={cIdx}
                            onPress={() => router.push('/(tabs)/trip')}
                            accessibilityRole="button"
                            style={({ pressed }) => [
                              styles.actionCard,
                              {
                                backgroundColor: theme.surface,
                                borderColor: theme.accent,
                                opacity: pressed ? 0.88 : 1,
                              },
                              cardShadow(theme),
                            ]}
                          >
                            <Text style={[styles.actionCardTitle, { color: theme.accentDark }]}>
                              {card.title}
                            </Text>
                            <Text style={[styles.actionCardSub, { color: theme.muted }]}>
                              {card.subtitle}
                            </Text>
                            <View style={[styles.actionCta, { backgroundColor: theme.accent }]}>
                              <Ionicons name="flash-outline" size={16} color={theme.onAccent} />
                              <Text style={[styles.actionCtaText, { color: theme.onAccent }]}>
                                {card.cta_label}
                              </Text>
                            </View>
                          </Pressable>
                        );
                      }
                      return null;
                    })}
                </View>
              );
            })}

            {sending && (
              <View
                style={[
                  styles.bubble,
                  styles.aiBubble,
                  {
                    backgroundColor: theme.surface,
                    borderColor: theme.border,
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 10,
                  },
                ]}
              >
                <ActivityIndicator color={theme.pine} size="small" />
                <Text style={[styles.muted, { color: theme.muted }]}>
                  AI đang phân tích & tra cứu kho Đà Lạt…
                </Text>
              </View>
            )}
          </ScrollView>
        )}

        {/* Quick Reply Chips */}
        {latestQuickReplies.length > 0 && !sending && (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={[styles.quickWrap, { borderColor: theme.border, backgroundColor: theme.bg }]}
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
                    backgroundColor: theme.surface,
                    borderColor: theme.pineBorder,
                    opacity: pressed ? 0.78 : 1,
                  },
                ]}
              >
                <Text style={[styles.quickText, { color: theme.pine }]}>{qr}</Text>
              </Pressable>
            ))}
          </ScrollView>
        )}

        {/* Composer */}
        <View
          style={[
            styles.composer,
            { backgroundColor: theme.surface, borderColor: theme.border },
          ]}
        >
          <TextInput
            value={input}
            onChangeText={setInput}
            accessibilityLabel="Nhập tin nhắn gửi Trợ lý AI"
            placeholder="Nhắn với AI (VD: Xe tay ga, tìm homestay & lập lịch 3 ngày)…"
            placeholderTextColor={theme.muted}
            style={[
              styles.composerInput,
              {
                backgroundColor: theme.surfaceSubtle,
                borderColor: theme.border,
                color: theme.ink,
              },
            ]}
            onSubmitEditing={() => void handleSend()}
            returnKeyType="send"
          />
          <Pressable
            disabled={sending || !input.trim()}
            onPress={() => void handleSend()}
            accessibilityRole="button"
            accessibilityLabel="Gửi tin nhắn"
            style={({ pressed }) => [
              styles.sendBtn,
              {
                backgroundColor: theme.accent,
                opacity: !input.trim() || sending ? 0.45 : pressed ? 0.82 : 1,
              },
            ]}
          >
            <Ionicons name="send" size={18} color={theme.onAccent} />
          </Pressable>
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
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  container: { flex: 1, width: '100%', maxWidth: 740, alignSelf: 'center' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.md,
    paddingVertical: 12,
    borderBottomWidth: 1,
    gap: 10,
  },
  title: {
    fontSize: 17,
    fontWeight: '900',
    letterSpacing: -0.3,
  },
  memoryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  memoryBar: {
    flex: 1,
    fontSize: 12,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  smallBtn: {
    minHeight: 40,
    paddingHorizontal: 10,
    borderRadius: radius.sm,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  smallBtnText: {
    fontSize: 12,
    fontWeight: '800',
  },
  iconOnlyBtn: {
    width: 40,
    height: 40,
    borderRadius: radius.sm,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  chatList: {
    padding: spacing.md,
    gap: 14,
    paddingBottom: spacing.md,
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
    gap: 5,
  },
  userBubble: {
    borderBottomRightRadius: 6,
  },
  aiBubble: {
    borderWidth: 1,
    borderBottomLeftRadius: 6,
  },
  aiSpeakerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  aiSpeaker: {
    fontSize: 11,
    fontWeight: '800',
  },
  bubbleText: {
    fontSize: 14,
    lineHeight: 22,
  },
  muted: { fontSize: 13 },
  memoryCard: {
    borderWidth: 1,
    borderLeftWidth: 4,
    borderRadius: radius.md,
    padding: 12,
    maxWidth: '92%',
    gap: 4,
  },
  memoryCardHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  memoryCardTitle: {
    fontSize: 12,
    fontWeight: '800',
  },
  memoryCardBody: {
    fontSize: 13,
    fontWeight: '600',
    lineHeight: 19,
  },
  cardListTitle: {
    fontSize: 12,
    fontWeight: '800',
    paddingLeft: 4,
  },
  actionCard: {
    borderRadius: radius.lg,
    padding: 15,
    borderWidth: 1.5,
    width: '92%',
    gap: 7,
  },
  actionCardTitle: {
    fontSize: 15,
    fontWeight: '800',
  },
  actionCardSub: {
    fontSize: 13,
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
    fontWeight: '800',
  },
  quickWrap: {
    maxHeight: 54,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  quickRow: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    gap: 8,
    alignItems: 'center',
  },
  quickChip: {
    minHeight: 38,
    borderWidth: 1,
    paddingHorizontal: 13,
    paddingVertical: 7,
    borderRadius: radius.pill,
    justifyContent: 'center',
  },
  quickText: {
    fontSize: 12,
    fontWeight: '700',
  },
  composer: {
    flexDirection: 'row',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderTopWidth: 1,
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
  },
  sendBtn: {
    width: 44,
    height: 44,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
