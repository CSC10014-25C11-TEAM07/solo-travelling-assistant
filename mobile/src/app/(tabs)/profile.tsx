import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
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

import {
  ActionButton,
  SectionHeader,
  ThemeModeSegmentedControl,
  cardShadow,
} from '@/components/ui/travel-primitives';
import { logout } from '@/features/plan/api';
import { usePlan } from '@/features/plan/state';
import { useAssistant } from '@/features/v2/context';
import { updateProfile, type RiderProfile } from '@/services/v2-api';
import { useAppTheme } from '@/theme/ThemeProvider';
import {
  BUDGET_LABELS,
  EXPERIENCE_LABELS,
  VEHICLE_LABELS,
  radius,
  spacing,
} from '@/theme/highland';

export default function ProfileScreen() {
  const { clearSession } = usePlan();
  const { theme } = useAppTheme();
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
      setSavedMsg('Đã cập nhật Hồ sơ Tay lái! Trợ lý AI sẽ áp dụng ngay cho mọi đề xuất.');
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

  const avatarInitial = (displayName || profile?.display_name || 'R').trim().charAt(0).toUpperCase();

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: theme.bg }]} edges={['top']}>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {/* Rider Identity Header */}
        <View style={styles.headerRow}>
          <View
            style={[
              styles.avatar,
              { backgroundColor: theme.pineSoft, borderColor: theme.pineBorder },
            ]}
          >
            <Text style={[styles.avatarText, { color: theme.pine }]}>{avatarInitial}</Text>
          </View>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={[styles.eyebrow, { color: theme.pine }]}>RIDER PROFILE & AI MEMORY</Text>
            <Text accessibilityRole="header" style={[styles.title, { color: theme.ink }]}>
              Hồ sơ Tay lái & Giao diện
            </Text>
            <Text style={[styles.muted, { color: theme.muted }]}>
              AI đọc hồ sơ này khi lập lịch, chọn cung đèo và đề xuất 1-Tap ADAPT.
            </Text>
          </View>
        </View>

        {profile?.ai_memory_summary ? (
          <View
            style={[
              styles.memoryBox,
              { backgroundColor: theme.heroBg, borderColor: theme.heroBorder },
              cardShadow(theme),
            ]}
          >
            <View style={styles.memoryTitleRow}>
              <Ionicons name="hardware-chip-outline" size={14} color={theme.heroBadgeText} />
              <Text style={[styles.memoryTitle, { color: theme.heroBadgeText }]}>
                Bộ nhớ AI hiện tại
              </Text>
            </View>
            <Text style={[styles.memoryVal, { color: theme.heroInk }]}>
              {profile.ai_memory_summary}
            </Text>
          </View>
        ) : null}

        {/* Appearance & Theme Switcher Card (Dark / Light / Auto) */}
        <View
          style={[
            styles.card,
            { backgroundColor: theme.surface, borderColor: theme.border },
            cardShadow(theme),
          ]}
        >
          <SectionHeader
            icon="contrast-outline"
            iconColor={theme.pine}
            iconBg={theme.pineSoft}
            title="Giao diện & Hiển thị"
            subtitle="Chuyển nhanh giữa Sáng, Tối hoặc tự động theo thiết bị"
          />
          <ThemeModeSegmentedControl />
        </View>

        {/* Vehicle & Riding Skills */}
        <View
          style={[
            styles.card,
            { backgroundColor: theme.surface, borderColor: theme.border },
            cardShadow(theme),
          ]}
        >
          <SectionHeader
            icon="speedometer-outline"
            iconColor={theme.pine}
            iconBg={theme.pineSoft}
            title="Phương tiện & Kỹ năng đổ đèo"
          />

          <Text style={[styles.label, { color: theme.ink }]}>Tên gọi để AI xưng hô</Text>
          <TextInput
            value={displayName}
            onChangeText={setDisplayName}
            accessibilityLabel="Tên gọi để AI xưng hô"
            placeholder="VD: Minh Nhật"
            placeholderTextColor={theme.muted}
            style={[
              styles.input,
              {
                backgroundColor: theme.surfaceSubtle,
                borderColor: theme.border,
                color: theme.ink,
              },
            ]}
          />

          <Text style={[styles.label, { color: theme.ink }]}>Loại xe máy của bạn</Text>
          <View style={styles.row}>
            {(['SCOOTER', 'UNDERBONE', 'MANUAL_CLUTCH'] as const).map(v => {
              const active = vehicle === v;
              return (
                <Pressable
                  key={v}
                  onPress={() => setVehicle(v)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  style={[
                    styles.chip,
                    {
                      backgroundColor: active ? theme.pine : theme.surfaceMuted,
                      borderColor: active ? theme.pine : theme.border,
                    },
                  ]}
                >
                  <Text style={[styles.chipText, { color: active ? theme.onPine : theme.ink }]}>
                    {VEHICLE_LABELS[v]}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <Text style={[styles.label, { color: theme.ink }]}>Kinh nghiệm chạy đường dài & đèo dốc</Text>
          <View style={styles.row}>
            {(['BEGINNER', 'INTERMEDIATE', 'EXPERIENCED'] as const).map(exp => {
              const active = experience === exp;
              return (
                <Pressable
                  key={exp}
                  onPress={() => {
                    setExperience(exp);
                    setMaxRide(exp === 'BEGINNER' ? 75 : exp === 'INTERMEDIATE' ? 90 : 120);
                  }}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  style={[
                    styles.chip,
                    {
                      backgroundColor: active ? theme.pine : theme.surfaceMuted,
                      borderColor: active ? theme.pine : theme.border,
                    },
                  ]}
                >
                  <Text style={[styles.chipText, { color: active ? theme.onPine : theme.ink }]}>
                    {EXPERIENCE_LABELS[exp]}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <Text style={[styles.label, { color: theme.ink }]}>
            Thời gian chạy liên tục tối đa trước khi nghỉ
          </Text>
          <View style={styles.row}>
            {[60, 75, 90, 120].map(mins => {
              const active = maxRide === mins;
              return (
                <Pressable
                  key={mins}
                  onPress={() => setMaxRide(mins)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  style={[
                    styles.chip,
                    {
                      backgroundColor: active ? theme.pine : theme.surfaceMuted,
                      borderColor: active ? theme.pine : theme.border,
                    },
                  ]}
                >
                  <Text style={[styles.chipText, { color: active ? theme.onPine : theme.ink }]}>
                    {mins} phút
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <Text style={[styles.label, { color: theme.ink }]}>Mức ngân sách chuyến đi</Text>
          <View style={styles.row}>
            {(['BUDGET', 'MODERATE', 'COMFORT'] as const).map(b => {
              const active = budget === b;
              return (
                <Pressable
                  key={b}
                  onPress={() => setBudget(b)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  style={[
                    styles.chip,
                    {
                      backgroundColor: active ? theme.pine : theme.surfaceMuted,
                      borderColor: active ? theme.pine : theme.border,
                    },
                  ]}
                >
                  <Text style={[styles.chipText, { color: active ? theme.onPine : theme.ink }]}>
                    {BUDGET_LABELS[b]}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <View style={[styles.switchRow, { borderColor: theme.border }]}>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={[styles.label, { color: theme.ink, marginTop: 0 }]}>
                Tuyệt đối tránh đổ đèo ban đêm
              </Text>
              <Text style={[styles.muted, { color: theme.muted }]}>
                Bật Safety-First Mode nếu độ trễ đẩy giờ qua đèo sau 18:30
              </Text>
            </View>
            <Switch
              value={avoidNight}
              onValueChange={setAvoidNight}
              trackColor={{ true: theme.pine, false: theme.borderStrong }}
              thumbColor={theme.white}
            />
          </View>
        </View>

        {/* Solo Safety Emergency Contact */}
        <View
          style={[
            styles.card,
            { backgroundColor: theme.surface, borderColor: theme.border },
            cardShadow(theme),
          ]}
        >
          <SectionHeader
            icon="shield-checkmark-outline"
            iconColor={theme.success}
            iconBg={theme.successSoft}
            title="Người liên hệ khẩn cấp (Solo Safety)"
          />
          <TextInput
            value={sosName}
            onChangeText={setSosName}
            accessibilityLabel="Tên người liên hệ khẩn cấp"
            placeholder="Tên người thân (VD: Mẹ / Anh Hai)"
            placeholderTextColor={theme.muted}
            style={[
              styles.input,
              {
                backgroundColor: theme.surfaceSubtle,
                borderColor: theme.border,
                color: theme.ink,
              },
            ]}
          />
          <TextInput
            value={sosPhone}
            onChangeText={setSosPhone}
            accessibilityLabel="Số điện thoại khẩn cấp"
            placeholder="Số điện thoại (VD: 0909123456)"
            placeholderTextColor={theme.muted}
            keyboardType="phone-pad"
            style={[
              styles.input,
              {
                backgroundColor: theme.surfaceSubtle,
                borderColor: theme.border,
                color: theme.ink,
              },
            ]}
          />
        </View>

        {/* Demo Simulator Mode */}
        <View
          style={[
            styles.card,
            { backgroundColor: theme.surface, borderColor: theme.border },
            cardShadow(theme),
          ]}
        >
          <View style={styles.switchRowNoBorder}>
            <View style={{ flex: 1, gap: 3 }}>
              <SectionHeader
                icon="game-controller-outline"
                iconColor={theme.accentDark}
                iconBg={theme.accentSoft}
                title="Chế độ Mô phỏng Demo"
              />
              <Text style={[styles.muted, { color: theme.muted }]}>
                Hiển thị thanh tua xe chạy & giả lập Mưa/Kẹt xe trên Bản đồ Live để thuyết trình
              </Text>
            </View>
            <Switch
              value={demoSimEnabled}
              onValueChange={setDemoSimEnabled}
              trackColor={{ true: theme.accent, false: theme.borderStrong }}
              thumbColor={theme.white}
            />
          </View>
        </View>

        {!!savedMsg && (
          <View
            style={[
              styles.savedBanner,
              { backgroundColor: theme.successSoft, borderColor: theme.successBorder },
            ]}
          >
            <Ionicons name="checkmark-circle" size={18} color={theme.success} />
            <Text style={[styles.savedBannerText, { color: theme.success }]}>{savedMsg}</Text>
          </View>
        )}

        <ActionButton
          label={saving ? 'Đang lưu hồ sơ…' : 'Lưu Hồ sơ Tay lái & Đồng bộ AI'}
          icon="checkmark-circle-outline"
          variant="primary"
          loading={saving}
          onPress={() => void handleSave()}
        />

        <ActionButton
          label="Đăng xuất"
          icon="log-out-outline"
          variant="danger"
          onPress={() => void handleLogout()}
        />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: {
    padding: spacing.md,
    gap: 14,
    paddingBottom: spacing.xxl,
    width: '100%',
    maxWidth: 740,
    alignSelf: 'center',
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  avatar: {
    width: 54,
    height: 54,
    borderRadius: radius.lg,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    fontSize: 22,
    fontWeight: '900',
  },
  eyebrow: { fontSize: 11, fontWeight: '800', letterSpacing: 0.7 },
  title: { fontSize: 23, fontWeight: '900', letterSpacing: -0.4 },
  muted: { fontSize: 13, lineHeight: 19 },
  memoryBox: {
    borderRadius: radius.xl,
    borderWidth: 1,
    padding: spacing.md,
    gap: 5,
  },
  memoryTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  memoryTitle: { fontSize: 12, fontWeight: '800' },
  memoryVal: { fontSize: 15, fontWeight: '800', lineHeight: 21 },
  card: {
    borderRadius: radius.xl,
    padding: spacing.md,
    borderWidth: 1,
    gap: 10,
  },
  label: { fontSize: 13, fontWeight: '700', marginTop: 4 },
  input: {
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: 13,
    paddingVertical: 11,
    fontSize: 14,
    minHeight: 46,
  },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    minHeight: 42,
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderRadius: radius.md,
    borderWidth: 1,
    justifyContent: 'center',
  },
  chipText: { fontSize: 13, fontWeight: '700' },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginTop: 6,
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  switchRowNoBorder: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  savedBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 12,
    borderRadius: radius.md,
    borderWidth: 1,
  },
  savedBannerText: {
    flex: 1,
    fontSize: 13,
    fontWeight: '700',
    lineHeight: 19,
  },
});
