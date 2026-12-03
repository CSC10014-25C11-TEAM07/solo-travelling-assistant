import { useCallback, useState } from 'react';
import { router, useFocusEffect } from 'expo-router';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { PlanBuilderModal } from '@/components/v2/PlanBuilderModal';
import { QuickAdaptSheet } from '@/components/v2/QuickAdaptSheet';
import { SocialImportModal } from '@/components/v2/SocialImportModal';
import { useAssistant } from '@/features/v2/context';
import { toggleChecklistItem, type ChecklistItem } from '@/services/v2-api';
import { formatVnd, highland, PHASE_META } from '@/theme/highland';

const CHECKLIST_CAT_LABELS: Record<string, string> = {
  VEHICLE: '🏍️ Xe máy đi đèo',
  GEAR: '🧥 Trang bị & Thời tiết',
  STAY_DOCS: '🏡 Lưu trú & Giấy tờ',
  SAFETY: '🛡️ An toàn đi một mình',
};

export default function HomeHubScreen() {
  const { profile, enriched, setEnriched, refreshAll, loading } = useAssistant();
  const [planOpen, setPlanOpen] = useState(false);
  const [adaptOpen, setAdaptOpen] = useState(false);
  const [socialOpen, setSocialOpen] = useState(false);
  const [showAllChecklist, setShowAllChecklist] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  useFocusEffect(
    useCallback(() => {
      void refreshAll();
    }, [refreshAll])
  );

  const itinerary = enriched?.itinerary ?? null;
  const meta = enriched?.metadata;
  const tracking = enriched?.tracking;
  const weather = enriched?.weather;
  const checklist = enriched?.checklist ?? [];
  const phase = PHASE_META[tracking?.current_phase || 'PREP'] ?? PHASE_META.PREP;

  const allActivities = itinerary
    ? itinerary.days.flatMap(d => d.activities.filter(a => a.status === 'PENDING' || a.status === 'DONE'))
    : [];
  const doneCount = allActivities.filter(a => a.status === 'DONE').length;
  const progressPct = allActivities.length ? Math.round((doneCount / allActivities.length) * 100) : 0;
  const checklistDone = checklist.filter(i => i.is_checked).length;

  async function onToggleChecklist(item: ChecklistItem) {
    if (!itinerary || togglingId) return;
    setTogglingId(item.item_id);
    try {
      const updatedItem = await toggleChecklistItem(
        itinerary.itinerary_id,
        item.item_id,
        !item.is_checked
      );
      setEnriched(
        enriched
          ? {
              ...enriched,
              checklist: (enriched.checklist ?? []).map(c =>
                c.item_id === updatedItem.item_id ? updatedItem : c
              ),
            }
          : null
      );
    } finally {
      setTogglingId(null);
    }
  }

  return (
    <SafeAreaView style={s.screen} edges={['top']}>
      <ScrollView contentContainerStyle={s.content} showsVerticalScrollIndicator={false}>
        {/* Top Greeting & AI Memory Pill */}
        <View style={s.topRow}>
          <View style={{ flex: 1 }}>
            <Text style={s.eyebrow}>SOLO TRAVELLING · ĐÀ LẠT</Text>
            <Text style={s.greeting}>
              {profile?.display_name ? `Chào ${profile.display_name} 👋` : 'Trợ lý phượt Đà Lạt 👋'}
            </Text>
          </View>
          <Pressable onPress={() => router.push('/(tabs)/assistant')} style={s.aiMiniBtn}>
            <Text style={s.aiMiniText}>✨ Hỏi AI</Text>
          </Pressable>
        </View>

        <Pressable onPress={() => router.push('/(tabs)/profile')} style={s.memoryPill}>
          <Text style={s.memoryText} numberOfLines={1}>
            🧠 Hồ sơ AI: {profile?.ai_memory_summary || 'Chưa thiết lập — chạm để AI hiểu tay lái của bạn'}
          </Text>
          <Text style={s.memoryLink}>Sửa ›</Text>
        </Pressable>

        {loading && !enriched ? (
          <View style={s.loadingCard}>
            <ActivityIndicator color={highland.pine} />
            <Text style={s.muted}>Đang đồng bộ hành trình & thời tiết thực tế…</Text>
          </View>
        ) : !itinerary ? (
          /* EMPTY STATE: Invite to plan with AI */
          <View style={s.heroCard}>
            <Text style={s.heroBadge}>✨ AI CO-PILOT SẴN SÀNG</Text>
            <Text style={s.heroTitle}>Lên kế hoạch TP.HCM ⇄ Đà Lạt chuẩn gu & an toàn đổ đèo</Text>
            <Text style={s.heroSub}>
              Kho 87+ địa điểm thật (16 homestay, 20 cafe săn mây, 18 quán ăn nóng, 8 cây xăng/sửa
              xe QL20) kết hợp dự báo thời tiết thật và 1-Tap ADAPT.
            </Text>
            <View style={s.heroActions}>
              <Pressable onPress={() => setPlanOpen(true)} style={s.heroPrimaryBtn}>
                <Text style={s.heroPrimaryText}>✨ Tạo lịch trình AI (2–5 ngày)</Text>
              </Pressable>
              <Pressable
                onPress={() => router.push('/(tabs)/assistant')}
                style={s.heroSecondaryBtn}
              >
                <Text style={s.heroSecondaryText}>💬 Chat để AI tư vấn trước</Text>
              </Pressable>
            </View>
          </View>
        ) : (
          /* ACTIVE TRIP LIFECYCLE MISSION CARD */
          <View style={s.heroCard}>
            <View style={s.phaseRow}>
              <View style={[s.phasePill, { backgroundColor: phase.bg }]}>
                <Text style={[s.phaseText, { color: phase.color }]}>● {phase.label}</Text>
              </View>
              <Text style={s.versionTag}>v{itinerary.version}</Text>
            </View>

            <Text style={s.heroTitle}>{meta?.title || 'Hành trình TP.HCM ⇄ Đà Lạt'}</Text>
            <Text style={s.heroSub}>
              {itinerary.departure_date} → {itinerary.return_date} · {itinerary.days.length} ngày
              {meta?.origin?.name ? ` · 📍 ${meta.origin.name.split('·')[0].trim()}` : ''}
              {meta?.stay_place_name ? ` · 🏡 ${meta.stay_place_name}` : ''}
            </Text>

            {/* Progress bar */}
            <View style={s.progressWrap}>
              <View style={s.progressMeta}>
                <Text style={s.progressLabel}>
                  Tiến độ hành trình: {doneCount}/{allActivities.length} chặng
                </Text>
                <Text style={s.progressPct}>{progressPct}%</Text>
              </View>
              <View style={s.progressTrack}>
                <View style={[s.progressFill, { width: `${progressPct}%` }]} />
              </View>
            </View>

            {!!meta?.estimated_budget?.total_vnd && (
              <View style={s.budgetRow}>
                <Text style={s.budgetItem}>
                  💰 Dự kiến: {formatVnd(meta.estimated_budget.total_vnd)}
                  {meta.budget_vnd ? ` / Ngân sách ${formatVnd(meta.budget_vnd)}` : ''}
                </Text>
                <Text style={s.budgetItem}>
                  ⛽ Xăng {formatVnd(meta.estimated_budget.fuel_vnd)} · 🏡 Ở{' '}
                  {formatVnd(meta.estimated_budget.stay_vnd)}
                </Text>
              </View>
            )}

            <View style={s.heroActionsRow}>
              <Pressable
                onPress={() => router.push('/(tabs)/trip')}
                style={[s.heroPrimaryBtn, { flex: 1 }]}
              >
                <Text style={s.heroPrimaryText}>🗺️ Mở Bản đồ Live</Text>
              </Pressable>
              <Pressable
                onPress={() => setAdaptOpen(true)}
                style={[s.adaptBtn, { flex: 1 }]}
              >
                <Text style={s.adaptBtnText}>⚡ 1-Tap ADAPT</Text>
              </Pressable>
            </View>
            <Pressable onPress={() => setPlanOpen(true)} style={s.newPlanLink}>
              <Text style={s.newPlanLinkText}>+ Tạo chuyến đi mới khác</Text>
            </Pressable>
          </View>
        )}

        {/* Quick Discovery Shortcuts */}
        <View style={s.shortcutRow}>
          {[
            { emoji: '🏡', label: 'Homestay', onPress: () => router.push('/(tabs)/explore?cat=STAY') },
            { emoji: '☕', label: 'Cafe chill', onPress: () => router.push('/(tabs)/explore?cat=COFFEE') },
            { emoji: '🍲', label: 'Ẩm thực', onPress: () => router.push('/(tabs)/explore?cat=FOOD') },
            { emoji: '📋', label: 'Dán Review', onPress: () => setSocialOpen(true) },
          ].map(sc => (
            <Pressable key={sc.label} onPress={sc.onPress} style={s.shortcutCard}>
              <Text style={s.shortcutEmoji}>{sc.emoji}</Text>
              <Text style={s.shortcutLabel}>{sc.label}</Text>
            </Pressable>
          ))}
        </View>

        {/* Real Corridor Weather Forecast (Open-Meteo) */}
        {weather && (
          <View style={s.sectionCard}>
            <View style={s.sectionHeader}>
              <Text style={s.sectionTitle}>🌦️ Thời tiết dọc tuyến QL20 → Đà Lạt</Text>
              <Text style={s.sourceBadge}>
                {weather.source === 'OPEN_METEO_LIVE' ? 'Live' : 'Dự báo'}
              </Text>
            </View>
            <Text style={s.muted}>{weather.summary}</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.weatherRow}>
              {weather.checkpoints.map(cp => (
                <View key={cp.id} style={s.weatherChip}>
                  <Text style={s.weatherIcon}>{cp.icon}</Text>
                  <Text style={s.weatherName} numberOfLines={1}>
                    {cp.name}
                  </Text>
                  <Text style={s.weatherTemp}>
                    {cp.temp_min_c}° – {cp.temp_max_c}°C
                  </Text>
                  <Text
                    style={[
                      s.weatherRain,
                      cp.rain_prob_pct >= 50 && { color: highland.danger, fontWeight: '800' },
                    ]}
                  >
                    Mưa {cp.rain_prob_pct}%
                  </Text>
                </View>
              ))}
            </ScrollView>
          </View>
        )}

        {/* Pre-Trip Preparation Checklist */}
        {checklist.length > 0 && (
          <View style={s.sectionCard}>
            <View style={s.sectionHeader}>
              <View style={{ flex: 1 }}>
                <Text style={s.sectionTitle}>🧰 Chuẩn bị trước chuyến đi</Text>
                <Text style={s.muted}>
                  AI cá nhân hóa theo xe máy & thời tiết · Đã xong {checklistDone}/{checklist.length}
                </Text>
              </View>
              <Pressable onPress={() => setShowAllChecklist(v => !v)}>
                <Text style={s.expandLink}>{showAllChecklist ? 'Thu gọn' : 'Xem tất cả'}</Text>
              </Pressable>
            </View>

            {(showAllChecklist ? checklist : checklist.slice(0, 5)).map(item => (
              <Pressable
                key={item.item_id}
                disabled={togglingId === item.item_id}
                onPress={() => void onToggleChecklist(item)}
                style={s.checkRow}
              >
                <View style={[s.checkbox, item.is_checked && s.checkboxDone]}>
                  {item.is_checked && <Text style={s.checkmark}>✓</Text>}
                </View>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={s.checkCat}>{CHECKLIST_CAT_LABELS[item.category] || item.category}</Text>
                  <Text style={[s.checkTitle, item.is_checked && s.checkTitleDone]}>
                    {item.title}
                  </Text>
                  {!!item.reason && <Text style={s.checkReason}>{item.reason}</Text>}
                </View>
              </Pressable>
            ))}
          </View>
        )}
      </ScrollView>

      <PlanBuilderModal
        visible={planOpen}
        onClose={() => setPlanOpen(false)}
        onConfirmed={confirmed => {
          setEnriched(confirmed);
          router.push('/(tabs)/trip');
        }}
      />

      <SocialImportModal visible={socialOpen} onClose={() => setSocialOpen(false)} />

      {itinerary && (
        <QuickAdaptSheet
          visible={adaptOpen}
          onClose={() => setAdaptOpen(false)}
          itineraryId={itinerary.itinerary_id}
          dayNumber={tracking?.active_day_number || (itinerary.days.length >= 2 ? 2 : 1)}
          baseVersion={itinerary.version}
          currentLat={tracking?.current_lat}
          currentLng={tracking?.current_lng}
          onApplied={updated => setEnriched(updated)}
        />
      )}
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: highland.bg },
  content: {
    padding: 16,
    gap: 14,
    paddingBottom: 32,
    width: '100%',
    maxWidth: 740,
    alignSelf: 'center',
  },
  topRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  eyebrow: { fontSize: 11, fontWeight: '800', color: highland.pine, letterSpacing: 0.8 },
  greeting: { fontSize: 24, fontWeight: '900', color: highland.ink },
  aiMiniBtn: {
    backgroundColor: highland.accentSoft,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: '#F5C4AE',
  },
  aiMiniText: { color: highland.accentDark, fontWeight: '800', fontSize: 13 },
  memoryPill: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: highland.surface,
    borderRadius: 14,
    paddingHorizontal: 13,
    paddingVertical: 10,
    borderWidth: 1,
    borderColor: highland.border,
    gap: 8,
  },
  memoryText: { flex: 1, fontSize: 12, fontWeight: '600', color: highland.inkSecondary },
  memoryLink: { fontSize: 12, fontWeight: '800', color: highland.pine },
  loadingCard: {
    backgroundColor: highland.surface,
    borderRadius: 20,
    padding: 24,
    alignItems: 'center',
    gap: 10,
  },
  heroCard: {
    backgroundColor: highland.pine,
    borderRadius: 24,
    padding: 20,
    gap: 12,
  },
  heroBadge: {
    alignSelf: 'flex-start',
    color: '#FFE6D9',
    backgroundColor: 'rgba(224,109,59,0.32)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    fontSize: 11,
    fontWeight: '800',
    overflow: 'hidden',
  },
  phaseRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  phasePill: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999 },
  phaseText: { fontSize: 11, fontWeight: '800' },
  versionTag: { color: '#BCE0D5', fontSize: 12, fontWeight: '700' },
  heroTitle: { color: '#FFF', fontSize: 22, fontWeight: '900', lineHeight: 28 },
  heroSub: { color: '#CFE8E0', fontSize: 13, lineHeight: 19 },
  progressWrap: { gap: 6, marginTop: 2 },
  progressMeta: { flexDirection: 'row', justifyContent: 'space-between' },
  progressLabel: { color: '#E1F4EE', fontSize: 12, fontWeight: '700' },
  progressPct: { color: '#FFF', fontSize: 12, fontWeight: '900' },
  progressTrack: { height: 8, borderRadius: 4, backgroundColor: 'rgba(255,255,255,0.2)', overflow: 'hidden' },
  progressFill: { height: '100%', backgroundColor: highland.accent, borderRadius: 4 },
  budgetRow: {
    backgroundColor: 'rgba(255,255,255,0.12)',
    borderRadius: 12,
    padding: 10,
    gap: 2,
  },
  budgetItem: { color: '#ECF9F5', fontSize: 12, fontWeight: '700' },
  heroActions: { gap: 8, marginTop: 4 },
  heroActionsRow: { flexDirection: 'row', gap: 10, marginTop: 4 },
  heroPrimaryBtn: {
    backgroundColor: '#FFF',
    paddingVertical: 13,
    paddingHorizontal: 12,
    borderRadius: 14,
    alignItems: 'center',
  },
  heroPrimaryText: { color: highland.pine, fontSize: 14, fontWeight: '800' },
  heroSecondaryBtn: {
    backgroundColor: 'rgba(255,255,255,0.16)',
    paddingVertical: 12,
    borderRadius: 14,
    alignItems: 'center',
  },
  heroSecondaryText: { color: '#FFF', fontSize: 13, fontWeight: '700' },
  adaptBtn: {
    backgroundColor: highland.accent,
    paddingVertical: 13,
    paddingHorizontal: 12,
    borderRadius: 14,
    alignItems: 'center',
  },
  adaptBtnText: { color: '#FFF', fontSize: 14, fontWeight: '900' },
  newPlanLink: { alignSelf: 'center', paddingTop: 4 },
  newPlanLinkText: { color: '#BCE0D5', fontSize: 12, fontWeight: '700' },
  shortcutRow: { flexDirection: 'row', gap: 10 },
  shortcutCard: {
    flex: 1,
    backgroundColor: highland.surface,
    borderRadius: 16,
    paddingVertical: 12,
    alignItems: 'center',
    gap: 5,
    borderWidth: 1,
    borderColor: highland.border,
  },
  shortcutEmoji: { fontSize: 22 },
  shortcutLabel: { fontSize: 12, fontWeight: '800', color: highland.ink },
  sectionCard: {
    backgroundColor: highland.surface,
    borderRadius: 20,
    padding: 16,
    borderWidth: 1,
    borderColor: highland.border,
    gap: 10,
  },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  sectionTitle: { fontSize: 16, fontWeight: '800', color: highland.ink },
  sourceBadge: {
    fontSize: 11,
    fontWeight: '800',
    color: highland.success,
    backgroundColor: highland.successSoft,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    overflow: 'hidden',
  },
  muted: { fontSize: 13, color: highland.muted, lineHeight: 18 },
  weatherRow: { gap: 10, paddingVertical: 4 },
  weatherChip: {
    width: 134,
    backgroundColor: highland.bg,
    borderRadius: 14,
    padding: 11,
    borderWidth: 1,
    borderColor: highland.border,
    gap: 3,
  },
  weatherIcon: { fontSize: 22 },
  weatherName: { fontSize: 12, fontWeight: '800', color: highland.ink },
  weatherTemp: { fontSize: 14, fontWeight: '900', color: highland.pine },
  weatherRain: { fontSize: 11, color: highland.muted, fontWeight: '600' },
  expandLink: { fontSize: 12, fontWeight: '800', color: highland.pine },
  checkRow: {
    flexDirection: 'row',
    gap: 11,
    paddingVertical: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderColor: highland.border,
    alignItems: 'flex-start',
  },
  checkbox: {
    width: 24,
    height: 24,
    borderRadius: 8,
    borderWidth: 2,
    borderColor: highland.pine,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  checkboxDone: { backgroundColor: highland.pine },
  checkmark: { color: '#FFF', fontWeight: '900', fontSize: 13 },
  checkCat: { fontSize: 11, fontWeight: '700', color: highland.accent },
  checkTitle: { fontSize: 14, fontWeight: '700', color: highland.ink },
  checkTitleDone: { textDecorationLine: 'line-through', color: highland.muted },
  checkReason: { fontSize: 12, color: highland.muted, lineHeight: 17 },
});
