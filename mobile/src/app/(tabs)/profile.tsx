import { useEffect, useState } from 'react';
import { router } from 'expo-router';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { logout } from '@/features/plan/api';
import { usePlan } from '@/features/plan/state';
import { useAssistant } from '@/features/v2/context';
import { updateProfile, type RiderProfile } from '@/services/v2-api';
import {
  BUDGET_LABELS,
  EXPERIENCE_LABELS,
  highland,
  VEHICLE_LABELS,
} from '@/theme/highland';

export default function ProfileScreen() {
  const { clearSession } = usePlan();
  const {
    profile,
    setProfile,
    refreshProfile,
    demoSimEnabled,
    setDemoSimEnabled,
    resetAssistantState,
  } = useAssistant();

  const [displayName, setDisplayName] = useState(profile?.display_name || '');
  const [vehicle, setVehicle] = useState<RiderProfile['vehicle_type']>(
    profile?.vehicle_type || 'SCOOTER'
  );
  const [experience, setExperience] = useState<RiderProfile['experience_level']>(
    profile?.experience_level || 'BEGINNER'
  );
  const [maxRide, setMaxRide] = useState(profile?.max_continuous_ride_minutes || 90);
  const [avoidNight, setAvoidNight] = useState(profile?.avoid_night_riding ?? true);
  const [budget, setBudget] = useState<RiderProfile['budget_tier']>(
    profile?.budget_tier || 'MODERATE'
  );
  const [sosName, setSosName] = useState(profile?.emergency_contact_name || '');
  const [sosPhone, setSosPhone] = useState(profile?.emergency_contact_phone || '');
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState('');

  useEffect(() => {
    let active = true;
    void refreshProfile().then(loaded => {
      if (!active || !loaded) return;
      setDisplayName(loaded.display_name || '');
      setVehicle(loaded.vehicle_type);
      setExperience(loaded.experience_level);
      setMaxRide(loaded.max_continuous_ride_minutes);
      setAvoidNight(loaded.avoid_night_riding);
      setBudget(loaded.budget_tier);
      setSosName(loaded.emergency_contact_name || '');
      setSosPhone(loaded.emergency_contact_phone || '');
    });
    return () => {
      active = false;
    };
  }, [refreshProfile]);

  async function handleSave() {
    setSaving(true);
    setSavedMsg('');
    try {
      const passComfort =
        experience === 'EXPERIENCED' ? 'HIGH' : experience === 'INTERMEDIATE' ? 'MEDIUM' : 'LOW';
      const updated = await updateProfile({
        display_name: displayName.trim(),
        vehicle_type: vehicle,
        experience_level: experience,
        mountain_pass_comfort: passComfort,
        max_continuous_ride_minutes: maxRide,
        avoid_night_riding: avoidNight,
        budget_tier: budget,
        emergency_contact_name: sosName.trim(),
        emergency_contact_phone: sosPhone.trim(),
        onboarding_completed: true,
      });
      setProfile(updated);
      setSavedMsg('✓ Đã cập nhật Hồ sơ Tay lái! Trợ lý AI sẽ áp dụng ngay cho mọi đề xuất.');
    } catch (e) {
      setSavedMsg(e instanceof Error ? e.message : 'Chưa lưu được hồ sơ.');
    } finally {
      setSaving(false);
    }
  }

  async function handleLogout() {
    try {
      await logout();
    } catch {
      // clear local session regardless
    }
    await clearSession();
    resetAssistantState();
    router.replace('/login');
  }

  return (
    <SafeAreaView style={s.screen} edges={['top']}>
      <ScrollView contentContainerStyle={s.content} showsVerticalScrollIndicator={false}>
        <View style={s.header}>
          <Text style={s.eyebrow}>RIDER PROFILE & AI MEMORY</Text>
          <Text style={s.title}>Hồ sơ Tay lái & An toàn</Text>
          <Text style={s.muted}>
            AI luôn đọc hồ sơ này khi lập lịch, chọn cung đèo và đề xuất 1-Tap ADAPT.
          </Text>
        </View>

        {profile?.ai_memory_summary ? (
          <View style={s.memoryBox}>
            <Text style={s.memoryTitle}>🧠 Bộ nhớ AI hiện tại</Text>
            <Text style={s.memoryVal}>{profile.ai_memory_summary}</Text>
          </View>
        ) : null}

        <View style={s.card}>
          <Text style={s.sectionTitle}>🏍️ Thông tin phương tiện & Kỹ năng đổ đèo</Text>

          <Text style={s.label}>Tên gọi để AI xưng hô</Text>
          <TextInput
            value={displayName}
            onChangeText={setDisplayName}
            placeholder="VD: Minh Nhật"
            placeholderTextColor={highland.muted}
            style={s.input}
          />

          <Text style={s.label}>Loại xe máy của bạn</Text>
          <View style={s.row}>
            {(['SCOOTER', 'UNDERBONE', 'MANUAL_CLUTCH'] as const).map(v => (
              <Pressable
                key={v}
                onPress={() => setVehicle(v)}
                style={[s.chip, vehicle === v && s.chipActive]}
              >
                <Text style={[s.chipText, vehicle === v && { color: '#FFF' }]}>
                  {VEHICLE_LABELS[v]}
                </Text>
              </Pressable>
            ))}
          </View>

          <Text style={s.label}>Kinh nghiệm chạy đường dài & đèo dốc</Text>
          <View style={s.row}>
            {(['BEGINNER', 'INTERMEDIATE', 'EXPERIENCED'] as const).map(exp => (
              <Pressable
                key={exp}
                onPress={() => {
                  setExperience(exp);
                  setMaxRide(exp === 'BEGINNER' ? 75 : exp === 'INTERMEDIATE' ? 90 : 120);
                }}
                style={[s.chip, experience === exp && s.chipActive]}
              >
                <Text style={[s.chipText, experience === exp && { color: '#FFF' }]}>
                  {EXPERIENCE_LABELS[exp]}
                </Text>
              </Pressable>
            ))}
          </View>

          <Text style={s.label}>Thời gian chạy liên tục tối đa trước khi nghỉ</Text>
          <View style={s.row}>
            {[60, 75, 90, 120].map(mins => (
              <Pressable
                key={mins}
                onPress={() => setMaxRide(mins)}
                style={[s.chip, maxRide === mins && s.chipActive]}
              >
                <Text style={[s.chipText, maxRide === mins && { color: '#FFF' }]}>{mins} phút</Text>
              </Pressable>
            ))}
          </View>

          <Text style={s.label}>Mức ngân sách chuyến đi</Text>
          <View style={s.row}>
            {(['BUDGET', 'MODERATE', 'COMFORT'] as const).map(b => (
              <Pressable
                key={b}
                onPress={() => setBudget(b)}
                style={[s.chip, budget === b && s.chipActive]}
              >
                <Text style={[s.chipText, budget === b && { color: '#FFF' }]}>
                  {BUDGET_LABELS[b]}
                </Text>
              </Pressable>
            ))}
          </View>

          <View style={s.switchRow}>
            <View style={{ flex: 1 }}>
              <Text style={s.label}>Tuyệt đối tránh đổ đèo ban đêm</Text>
              <Text style={s.muted}>Bật Safety-First Mode nếu độ trễ đẩy giờ qua đèo sau 18:30</Text>
            </View>
            <Switch
              value={avoidNight}
              onValueChange={setAvoidNight}
              trackColor={{ true: highland.pine, false: highland.border }}
            />
          </View>
        </View>

        <View style={s.card}>
          <Text style={s.sectionTitle}>🛡️ Người liên hệ khẩn cấp (Solo Safety)</Text>
          <TextInput
            value={sosName}
            onChangeText={setSosName}
            placeholder="Tên người thân (VD: Mẹ / Anh Hai)"
            placeholderTextColor={highland.muted}
            style={s.input}
          />
          <TextInput
            value={sosPhone}
            onChangeText={setSosPhone}
            placeholder="Số điện thoại (VD: 0909123456)"
            placeholderTextColor={highland.muted}
            keyboardType="phone-pad"
            style={s.input}
          />
        </View>

        <View style={s.card}>
          <View style={s.switchRow}>
            <View style={{ flex: 1 }}>
              <Text style={s.sectionTitle}>🎮 Chế độ Mô phỏng Demo</Text>
              <Text style={s.muted}>
                Hiển thị thanh tua xe chạy & giả lập Mưa/Kẹt xe trên Bản đồ Live để thuyết trình
              </Text>
            </View>
            <Switch
              value={demoSimEnabled}
              onValueChange={setDemoSimEnabled}
              trackColor={{ true: highland.accent, false: highland.border }}
            />
          </View>
        </View>

        {!!savedMsg && <Text style={s.savedBanner}>{savedMsg}</Text>}

        <Pressable
          disabled={saving}
          onPress={() => void handleSave()}
          style={({ pressed }) => [s.primaryBtn, pressed && { opacity: 0.85 }]}
        >
          <Text style={s.primaryBtnText}>
            {saving ? 'Đang lưu hồ sơ…' : '✓ Lưu Hồ sơ Tay lái & Đồng bộ AI'}
          </Text>
        </Pressable>

        <Pressable onPress={() => void handleLogout()} style={s.logoutBtn}>
          <Text style={s.logoutText}>Đăng xuất</Text>
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: highland.bg },
  content: {
    padding: 16,
    gap: 14,
    paddingBottom: 36,
    width: '100%',
    maxWidth: 740,
    alignSelf: 'center',
  },
  header: { gap: 4 },
  eyebrow: { fontSize: 11, fontWeight: '800', color: highland.pine, letterSpacing: 0.7 },
  title: { fontSize: 24, fontWeight: '900', color: highland.ink },
  muted: { fontSize: 13, color: highland.muted, lineHeight: 18 },
  memoryBox: {
    backgroundColor: highland.pine,
    borderRadius: 18,
    padding: 15,
    gap: 4,
  },
  memoryTitle: { color: '#FFE4D6', fontSize: 12, fontWeight: '800' },
  memoryVal: { color: '#FFF', fontSize: 15, fontWeight: '800' },
  card: {
    backgroundColor: highland.surface,
    borderRadius: 20,
    padding: 16,
    borderWidth: 1,
    borderColor: highland.border,
    gap: 10,
  },
  sectionTitle: { fontSize: 15, fontWeight: '800', color: highland.ink },
  label: { fontSize: 13, fontWeight: '700', color: highland.ink, marginTop: 2 },
  input: {
    backgroundColor: highland.bg,
    borderWidth: 1,
    borderColor: highland.border,
    borderRadius: 12,
    paddingHorizontal: 13,
    paddingVertical: 10,
    fontSize: 14,
    color: highland.ink,
  },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 11,
    backgroundColor: highland.surfaceMuted,
  },
  chipActive: { backgroundColor: highland.pine },
  chipText: { fontSize: 13, fontWeight: '700', color: highland.ink },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 4 },
  savedBanner: {
    backgroundColor: highland.successSoft,
    color: highland.success,
    padding: 12,
    borderRadius: 12,
    fontSize: 13,
    fontWeight: '700',
  },
  primaryBtn: { backgroundColor: highland.pine, paddingVertical: 15, borderRadius: 16, alignItems: 'center' },
  primaryBtnText: { color: '#FFF', fontSize: 15, fontWeight: '800' },
  logoutBtn: {
    backgroundColor: highland.dangerSoft,
    paddingVertical: 13,
    borderRadius: 14,
    alignItems: 'center',
  },
  logoutText: { color: highland.danger, fontSize: 14, fontWeight: '800' },
});
