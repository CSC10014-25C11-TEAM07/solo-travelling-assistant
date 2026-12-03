import { type ComponentRef, useCallback, useRef, useState } from 'react';
import { router, useFocusEffect } from 'expo-router';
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
import { highland } from '@/theme/highland';

export default function AssistantScreen() {
  const { profile, setProfile, setEnriched, setSelectedStay, selectedStayId } = useAssistant();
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
      setMessages(prev => [...prev.filter(m => m.message_id !== optimistic.message_id), optimistic, res.message]);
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
    <SafeAreaView style={s.screen} edges={['top']}>
      <KeyboardAvoidingView
        style={s.container}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        {/* Top Bar */}
        <View style={s.header}>
          <View style={{ flex: 1 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Text style={s.title}>✨ Trợ lý AI Co-Pilot</Text>
              {!!aiMode && (
                <Text style={s.modeTag}>
                  {aiMode === 'GEMINI' ? 'Gemini Live' : 'Smart Mode'}
                </Text>
              )}
            </View>
            <Text style={s.memoryBar} numberOfLines={1}>
              🧠 {profile?.ai_memory_summary || 'Kể về xe máy & kinh nghiệm đổ đèo để AI nhớ nhé'}
            </Text>
          </View>
          <View style={s.headerActions}>
            <Pressable onPress={() => setSocialOpen(true)} style={s.smallBtn}>
              <Text style={s.smallBtnText}>📋 Review</Text>
            </Pressable>
            {profile && !profile.onboarding_completed ? (
              <Pressable onPress={() => void handleSkipOnboarding()} style={s.skipBtn}>
                <Text style={s.skipText}>Để sau ›</Text>
              </Pressable>
            ) : (
              <Pressable onPress={() => void handleResetChat()} style={s.smallBtn}>
                <Text style={s.smallBtnText}>↺ Mới</Text>
              </Pressable>
            )}
          </View>
        </View>

        {/* Chat Stream */}
        {loading ? (
          <View style={s.center}>
            <ActivityIndicator color={highland.pine} size="large" />
          </View>
        ) : (
          <ScrollView
            ref={scrollRef}
            contentContainerStyle={s.chatList}
            showsVerticalScrollIndicator={false}
            onContentSizeChange={() => scrollRef.current?.scrollToEnd({ animated: false })}
          >
            {messages.map(msg => {
              const isUser = msg.role === 'user';
              return (
                <View key={msg.message_id} style={[s.msgGroup, isUser && { alignItems: 'flex-end' }]}>
                  <View style={[s.bubble, isUser ? s.userBubble : s.aiBubble]}>
                    {!isUser && <Text style={s.aiSpeaker}>✨ AI Đà Lạt Co-Pilot</Text>}
                    <Text style={[s.bubbleText, isUser && { color: '#FFF' }]}>
                      {msg.content.replace(/\*\*/g, '')}
                    </Text>
                  </View>

                  {/* Rich Interactive Cards from AI */}
                  {!isUser &&
                    msg.rich_cards?.map((card, cIdx) => {
                      if (card.type === 'PROFILE_MEMORY') {
                        return (
                          <View key={cIdx} style={s.memoryCard}>
                            <Text style={s.memoryCardTitle}>🧠 {card.title}</Text>
                            <Text style={s.memoryCardBody}>{card.summary}</Text>
                          </View>
                        );
                      }
                      if (card.type === 'PLACE_LIST' && card.places.length > 0) {
                        return (
                          <View key={cIdx} style={{ width: '100%', gap: 8, marginTop: 4 }}>
                            <Text style={s.cardListTitle}>{card.title}</Text>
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
                                              ? '✓ Đã chọn lưu trú'
                                              : '🏡 Chọn homestay này',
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
                            style={s.actionCard}
                          >
                            <Text style={s.actionCardTitle}>{card.title}</Text>
                            <Text style={s.actionCardSub}>{card.subtitle}</Text>
                            <View style={s.actionCta}>
                              <Text style={s.actionCtaText}>{card.cta_label}</Text>
                            </View>
                          </Pressable>
                        );
                      }
                      if (card.type === 'ADAPT_ACTION') {
                        return (
                          <Pressable
                            key={cIdx}
                            onPress={() => router.push('/(tabs)/trip')}
                            style={[s.actionCard, { borderColor: highland.accent }]}
                          >
                            <Text style={[s.actionCardTitle, { color: highland.accentDark }]}>
                              {card.title}
                            </Text>
                            <Text style={s.actionCardSub}>{card.subtitle}</Text>
                            <View style={[s.actionCta, { backgroundColor: highland.accent }]}>
                              <Text style={s.actionCtaText}>{card.cta_label}</Text>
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
              <View style={[s.bubble, s.aiBubble, { flexDirection: 'row', alignItems: 'center', gap: 8 }]}>
                <ActivityIndicator color={highland.pine} size="small" />
                <Text style={s.muted}>AI đang phân tích & tra cứu kho Đà Lạt…</Text>
              </View>
            )}
          </ScrollView>
        )}

        {/* Quick Reply Chips */}
        {latestQuickReplies.length > 0 && !sending && (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={s.quickWrap}
            contentContainerStyle={s.quickRow}
          >
            {latestQuickReplies.map(qr => (
              <Pressable key={qr} onPress={() => void handleSend(qr)} style={s.quickChip}>
                <Text style={s.quickText}>{qr}</Text>
              </Pressable>
            ))}
          </ScrollView>
        )}

        {/* Composer */}
        <View style={s.composer}>
          <TextInput
            value={input}
            onChangeText={setInput}
            placeholder="Nhắn với AI (VD: Mình chạy xe tay ga, tìm homestay & lập lịch 3 ngày)…"
            placeholderTextColor={highland.muted}
            style={s.composerInput}
            onSubmitEditing={() => void handleSend()}
            returnKeyType="send"
          />
          <Pressable
            disabled={sending || !input.trim()}
            onPress={() => void handleSend()}
            style={({ pressed }) => [
              s.sendBtn,
              (!input.trim() || sending) && { opacity: 0.45 },
              pressed && { opacity: 0.8 },
            ]}
          >
            <Text style={s.sendText}>Gửi</Text>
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

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: highland.bg },
  container: { flex: 1, width: '100%', maxWidth: 740, alignSelf: 'center' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: highland.surface,
    borderBottomWidth: 1,
    borderColor: highland.border,
    gap: 10,
  },
  title: { fontSize: 18, fontWeight: '900', color: highland.ink },
  modeTag: {
    fontSize: 10,
    fontWeight: '800',
    color: highland.pine,
    backgroundColor: highland.pineSoft,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
    overflow: 'hidden',
  },
  memoryBar: { fontSize: 12, color: highland.muted, marginTop: 2 },
  headerActions: { flexDirection: 'row', gap: 6 },
  smallBtn: {
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 10,
    backgroundColor: highland.surfaceMuted,
  },
  smallBtnText: { fontSize: 12, fontWeight: '700', color: highland.ink },
  skipBtn: {
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 10,
    backgroundColor: highland.pineSoft,
  },
  skipText: { fontSize: 12, fontWeight: '800', color: highland.pine },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  chatList: { padding: 16, gap: 14, paddingBottom: 16 },
  msgGroup: { gap: 8, alignItems: 'flex-start' },
  bubble: { maxWidth: '88%', borderRadius: 20, paddingHorizontal: 15, paddingVertical: 12, gap: 4 },
  userBubble: { backgroundColor: highland.pine, borderBottomRightRadius: 6 },
  aiBubble: {
    backgroundColor: highland.surface,
    borderWidth: 1,
    borderColor: highland.border,
    borderBottomLeftRadius: 6,
  },
  aiSpeaker: { fontSize: 11, fontWeight: '800', color: highland.accent },
  bubbleText: { fontSize: 14, color: highland.ink, lineHeight: 21 },
  muted: { fontSize: 13, color: highland.muted },
  memoryCard: {
    backgroundColor: highland.successSoft,
    borderLeftWidth: 4,
    borderLeftColor: highland.success,
    borderRadius: 14,
    padding: 12,
    maxWidth: '92%',
    gap: 2,
  },
  memoryCardTitle: { fontSize: 12, fontWeight: '800', color: highland.success },
  memoryCardBody: { fontSize: 13, color: highland.ink, fontWeight: '600' },
  cardListTitle: { fontSize: 12, fontWeight: '800', color: highland.muted, paddingLeft: 4 },
  actionCard: {
    backgroundColor: highland.surface,
    borderRadius: 18,
    padding: 14,
    borderWidth: 1.5,
    borderColor: highland.pine,
    width: '92%',
    gap: 6,
  },
  actionCardTitle: { fontSize: 15, fontWeight: '800', color: highland.pine },
  actionCardSub: { fontSize: 12, color: highland.muted, lineHeight: 17 },
  actionCta: {
    marginTop: 4,
    backgroundColor: highland.pine,
    paddingVertical: 11,
    borderRadius: 12,
    alignItems: 'center',
  },
  actionCtaText: { color: '#FFF', fontSize: 13, fontWeight: '800' },
  quickWrap: { maxHeight: 48, borderTopWidth: StyleSheet.hairlineWidth, borderColor: highland.border },
  quickRow: { paddingHorizontal: 14, paddingVertical: 8, gap: 8, alignItems: 'center' },
  quickChip: {
    backgroundColor: highland.surface,
    borderWidth: 1,
    borderColor: highland.pine,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
  },
  quickText: { color: highland.pine, fontSize: 12, fontWeight: '700' },
  composer: {
    flexDirection: 'row',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 10,
    backgroundColor: highland.surface,
    borderTopWidth: 1,
    borderColor: highland.border,
    alignItems: 'center',
  },
  composerInput: {
    flex: 1,
    backgroundColor: highland.bg,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: highland.border,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 14,
    color: highland.ink,
  },
  sendBtn: {
    backgroundColor: highland.accent,
    paddingHorizontal: 18,
    paddingVertical: 11,
    borderRadius: 14,
  },
  sendText: { color: '#FFF', fontSize: 14, fontWeight: '800' },
});
