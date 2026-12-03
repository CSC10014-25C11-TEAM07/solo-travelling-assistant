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

import { PlaceCard } from './PlaceCard';
import { useAssistant } from '@/features/v2/context';
import { addPlaceToTrip, importSocialReview, type RichPlace } from '@/services/v2-api';
import { highland } from '@/theme/highland';

const SAMPLE_REVIEW =
  'Tiệm Cà Phê Mây Ngủ · Xuân Thọ Đà Lạt\nMới đi sáng nay trên Threads thấy đẹp quá trời, view thung lũng săn mây siêu chill cho người đi một mình. Giá nước khoảng 55k–75k, có cả không gian trong nhà gỗ ấm cúng. Hẻm vào hơi dốc nhẹ khoảng 100m nhưng xe tay ga đi ban ngày vẫn ổn áp!';

export function SocialImportModal({
  visible,
  onClose,
  onImported,
}: {
  visible: boolean;
  onClose: () => void;
  onImported?: (place: RichPlace) => void;
}) {
  const { enriched, setEnriched, setSelectedStay } = useAssistant();
  const [platform, setPlatform] = useState<'THREADS' | 'FACEBOOK' | 'TIKTOK'>('THREADS');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<{
    place: RichPlace;
    recommended_time_slot: string;
    summary: string;
  } | null>(null);
  const [addedMsg, setAddedMsg] = useState('');

  async function handleExtract() {
    if (text.trim().length < 5) {
      setError('Hãy dán đoạn nội dung bài review từ Facebook / Threads / TikTok (tối thiểu 5 ký tự).');
      return;
    }
    setBusy(true);
    setError('');
    setAddedMsg('');
    try {
      const res = await importSocialReview(text.trim(), platform);
      setResult(res);
      onImported?.(res.place);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không thể trích xuất địa điểm.');
    } finally {
      setBusy(false);
    }
  }

  async function handleAddToCurrent() {
    if (!result) return;
    if (result.place.category === 'STAY') {
      setSelectedStay(result.place.place_id, result.place.name);
      setAddedMsg(`Đã chọn ${result.place.name} làm điểm lưu trú!`);
      return;
    }
    if (!enriched?.itinerary) {
      setAddedMsg('Đã lưu vào kho địa điểm cá nhân! Hãy tạo lịch trình để chèn vào chuyến đi.');
      return;
    }
    setAdding(true);
    try {
      const targetDay = enriched.itinerary.days.length >= 2 ? 2 : 1;
      const updated = await addPlaceToTrip(
        enriched.itinerary.itinerary_id,
        result.place.place_id,
        targetDay
      );
      setEnriched(updated);
      setAddedMsg(`✓ Đã thêm "${result.place.name}" vào Ngày ${targetDay} của lịch trình!`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Chưa thêm được vào lịch.');
    } finally {
      setAdding(false);
    }
  }

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={s.backdrop}>
        <View style={s.sheet}>
          <View style={s.handle} />
          <View style={s.header}>
            <View style={{ flex: 1 }}>
              <Text style={s.eyebrow}>📋 SMART SOCIAL IMPORT</Text>
              <Text style={s.title}>Dán bài review MXH → AI trích xuất</Text>
            </View>
            <Pressable onPress={onClose} style={s.closeBtn}>
              <Text style={s.closeText}>Đóng</Text>
            </Pressable>
          </View>

          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={s.body}>
            <Text style={s.desc}>
              Thấy quán cafe, homestay hay quán ăn ngon trên Facebook, Threads hoặc TikTok? Dán đoạn
              review vào đây — AI sẽ tự bóc tách mức giá, độ khó đường đi, lưu ý đi một mình và lưu
              vào hành trình cho bạn!
            </Text>

            <View style={s.row}>
              {(['THREADS', 'FACEBOOK', 'TIKTOK'] as const).map(p => (
                <Pressable
                  key={p}
                  onPress={() => setPlatform(p)}
                  style={[s.chip, platform === p && s.chipActive]}
                >
                  <Text style={[s.chipText, platform === p && { color: '#FFF' }]}>{p}</Text>
                </Pressable>
              ))}
              <Pressable
                onPress={() => {
                  setText(SAMPLE_REVIEW);
                  setResult(null);
                  setError('');
                }}
                style={s.sampleBtn}
              >
                <Text style={s.sampleText}>⚡ Dán mẫu thử</Text>
              </Pressable>
            </View>

            <TextInput
              value={text}
              onChangeText={setText}
              placeholder="Dán nội dung bài review quán cafe / homestay Đà Lạt vào đây…"
              placeholderTextColor={highland.muted}
              multiline
              style={s.input}
            />

            {!!error && <Text style={s.error}>{error}</Text>}

            <Pressable
              disabled={busy}
              onPress={() => void handleExtract()}
              style={({ pressed }) => [s.primaryBtn, pressed && { opacity: 0.85 }]}
            >
              {busy ? (
                <ActivityIndicator color="#FFF" />
              ) : (
                <Text style={s.primaryBtnText}>✨ AI phân tích & trích xuất địa điểm</Text>
              )}
            </Pressable>

            {result && (
              <View style={{ gap: 10 }}>
                <View style={s.slotBox}>
                  <Text style={s.slotTitle}>✓ {result.summary.replace(/\*\*/g, '')}</Text>
                  <Text style={s.slotSub}>Khung giờ AI gợi ý: {result.recommended_time_slot}</Text>
                </View>

                <PlaceCard
                  place={result.place}
                  primaryAction={{
                    label: adding
                      ? 'Đang thêm…'
                      : result.place.category === 'STAY'
                        ? '🏡 Chọn làm Homestay lưu trú'
                        : '+ Thêm ngay vào lịch trình hiện tại',
                    onPress: () => void handleAddToCurrent(),
                  }}
                />
                {!!addedMsg && <Text style={s.success}>{addedMsg}</Text>}
              </View>
            )}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(10,30,28,0.5)', justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: highland.bg,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    maxHeight: '90%',
    paddingHorizontal: 18,
    paddingTop: 10,
    paddingBottom: 24,
    width: '100%',
    maxWidth: 680,
    alignSelf: 'center',
  },
  handle: { width: 44, height: 5, borderRadius: 3, backgroundColor: highland.border, alignSelf: 'center', marginBottom: 10 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 10 },
  eyebrow: { fontSize: 11, fontWeight: '800', color: highland.accent },
  title: { fontSize: 19, fontWeight: '800', color: highland.ink },
  closeBtn: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 12, backgroundColor: highland.surface, borderWidth: 1, borderColor: highland.border },
  closeText: { fontSize: 13, fontWeight: '700', color: highland.ink },
  body: { gap: 12, paddingBottom: 16 },
  desc: { fontSize: 13, color: highland.muted, lineHeight: 19 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center' },
  chip: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 10, backgroundColor: highland.surface, borderWidth: 1, borderColor: highland.border },
  chipActive: { backgroundColor: highland.pine, borderColor: highland.pine },
  chipText: { fontSize: 12, fontWeight: '700', color: highland.ink },
  sampleBtn: { marginLeft: 'auto', paddingHorizontal: 10, paddingVertical: 7, borderRadius: 10, backgroundColor: highland.accentSoft },
  sampleText: { fontSize: 12, fontWeight: '800', color: highland.accent },
  input: {
    backgroundColor: highland.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: highland.border,
    padding: 14,
    minHeight: 104,
    fontSize: 14,
    color: highland.ink,
    textAlignVertical: 'top',
  },
  primaryBtn: { backgroundColor: highland.pine, paddingVertical: 14, borderRadius: 14, alignItems: 'center' },
  primaryBtnText: { color: '#FFF', fontSize: 14, fontWeight: '800' },
  error: { color: highland.danger, backgroundColor: highland.dangerSoft, padding: 10, borderRadius: 10, fontSize: 13 },
  slotBox: { backgroundColor: highland.pineSoft, padding: 12, borderRadius: 14, gap: 3 },
  slotTitle: { fontSize: 13, fontWeight: '700', color: highland.pine },
  slotSub: { fontSize: 12, color: highland.inkSecondary },
  success: { color: highland.success, backgroundColor: highland.successSoft, padding: 10, borderRadius: 12, fontSize: 13, fontWeight: '700' },
});
