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
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  LiquidGlassCard,
  StaggerView,
  SylvanScene,
} from '@/components/glass/LiquidGlass';
import { AppIcon } from '@/components/ui/AppIcon';
import {
  ActionButton,
  SectionHeader,
  ThemeModeSegmentedControl,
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
  fonts,
  radius,
  spacing,
} from '@/theme/highland';

export default function ProfileScreen() {
  const { clearSession } = usePlan();
  const { theme } = useAppTheme();
  const insets = useSafeAreaInsets();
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
    <SylvanScene>
      <SafeAreaView style={styles.screen} edges={['top']}>
        <ScrollView
          contentContainerStyle={[
            styles.content,
            { paddingBottom: Math.max(insets.bottom, 16) + 104 },
          ]}
          showsVerticalScrollIndicator={false}
        >
          {/* Rider Passport Canopy Glass Header */}
          <StaggerView index={0}>
            <LiquidGlassCard variant="canopy" contentStyle={styles.passportCard}>
              <View style={styles.headerRow}>
                <View
                  style={[
                    styles.avatar,
                    { backgroundColor: theme.heroSurface, borderColor: theme.heroBorder },
                  ]}
                >
                  <Text style={[styles.avatarText, { color: theme.heroInk }]}>{avatarInitial}</Text>
                </View>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={[styles.eyebrow, { color: theme.heroBadgeText }]}>
                    RIDER PASSPORT · ĐÀ LẠT
                  </Text>
                  <Text accessibilityRole="header" style={[styles.title, { color: theme.heroInk }]}>
                    {displayName || 'Hồ sơ Tay lái'}
                  </Text>
                </View>
              </View>

              {profile?.ai_memory_summary ? (
                <View style={[styles.memoryInner, { backgroundColor: theme.heroSurface }]}>
                  <View style={styles.memoryTitleRow}>
                    <AppIcon name="cpu" size={14} color={theme.heroBadgeText} weight="duotone" />
                    <Text style={[styles.memoryTitle, { color: theme.heroBadgeText }]}>
                      BỘ NHỚ AI ĐANG ÁP DỤNG
                    </Text>
                  </View>
                  <Text style={[styles.memoryVal, { color: theme.heroInk }]}>
                    {profile.ai_memory_summary}
                  </Text>
                </View>
              ) : null}
            </LiquidGlassCard>
          </StaggerView>

          {/* Animated Liquid Glass Appearance Switcher (Light / Dark / System) */}
          <StaggerView index={1}>
            <LiquidGlassCard variant="surface" contentStyle={styles.card}>
              <SectionHeader
                icon="sun"
                iconColor={theme.pine}
                iconBg={theme.pineSoft}
                title="Giao diện & Hiển thị"
                subtitle="Chuyển mượt giữa Sương Sớm (Sáng), Đêm Thông (Tối) hoặc Tự động"
                serif
              />
              <ThemeModeSegmentedControl />
            </LiquidGlassCard>
          </StaggerView>

          {/* Vehicle & Riding Skills */}
          <StaggerView index={2}>
            <LiquidGlassCard variant="surface" contentStyle={styles.card}>
              <SectionHeader
                icon="gauge"
                iconColor={theme.pine}
                iconBg={theme.pineSoft}
                title="Phương tiện & Kỹ năng đổ đèo"
                serif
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
                    backgroundColor: theme.glassInset,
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
                          backgroundColor: active ? theme.pine : theme.glassInset,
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

              <Text style={[styles.label, { color: theme.ink }]}>
                Kinh nghiệm chạy đường dài & đèo dốc
              </Text>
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
                          backgroundColor: active ? theme.pine : theme.glassInset,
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
                          backgroundColor: active ? theme.pine : theme.glassInset,
                          borderColor: active ? theme.pine : theme.border,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.chipText,
                          styles.monoChipText,
                          { color: active ? theme.onPine : theme.ink },
                        ]}
                      >
                        {mins}p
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
                          backgroundColor: active ? theme.pine : theme.glassInset,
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
            </LiquidGlassCard>
          </StaggerView>

          {/* Solo Safety Emergency Contact */}
          <StaggerView index={3}>
            <LiquidGlassCard variant="surface" contentStyle={styles.card}>
              <SectionHeader
                icon="shield"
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
                    backgroundColor: theme.glassInset,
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
                    backgroundColor: theme.glassInset,
                    borderColor: theme.border,
                    color: theme.ink,
                  },
                ]}
              />
            </LiquidGlassCard>
          </StaggerView>

          {/* Demo Simulator Mode */}
          <StaggerView index={4}>
            <LiquidGlassCard variant="surface" contentStyle={styles.card}>
              <View style={styles.switchRowNoBorder}>
                <View style={{ flex: 1, gap: 3 }}>
                  <SectionHeader
                    icon="gamepad"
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
            </LiquidGlassCard>
          </StaggerView>

          {!!savedMsg && (
            <LiquidGlassCard
              variant="tinted"
              tintBg={theme.successSoft}
              tintBorder={theme.successBorder}
              borderRadius={radius.md}
              contentStyle={styles.savedBanner}
            >
              <AppIcon name="checkCircle" size={18} color={theme.success} weight="fill" />
              <Text style={[styles.savedBannerText, { color: theme.success }]}>{savedMsg}</Text>
            </LiquidGlassCard>
          )}

          <ActionButton
            label={saving ? 'Đang lưu hồ sơ…' : 'Lưu Hồ sơ Tay lái & Đồng bộ AI'}
            icon="checkCircle"
            variant="primary"
            loading={saving}
            onPress={() => void handleSave()}
          />

          <ActionButton
            label="Đăng xuất"
            icon="logout"
            variant="danger"
            onPress={() => void handleLogout()}
          />
        </ScrollView>
      </SafeAreaView>
    </SylvanScene>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: {
    padding: spacing.md,
    gap: 14,
    width: '100%',
    maxWidth: 740,
    alignSelf: 'center',
  },
  passportCard: {
    padding: spacing.lg,
    gap: 14,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 13,
  },
  avatar: {
    width: 56,
    height: 56,
    borderRadius: 20,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    fontSize: 24,
    fontFamily: fonts.serifBold,
  },
  eyebrow: { fontSize: 10.5, fontFamily: fonts.monoBold, letterSpacing: 0.7 },
  title: { fontSize: 25, fontFamily: fonts.serifBold, letterSpacing: -0.3 },
  muted: { fontSize: 13, fontFamily: fonts.sans, lineHeight: 19 },
  memoryInner: {
    borderRadius: radius.lg,
    padding: 13,
    gap: 5,
  },
  memoryTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  memoryTitle: { fontSize: 10.5, fontFamily: fonts.monoBold, letterSpacing: 0.5 },
  memoryVal: { fontSize: 14, fontFamily: fonts.sansSemiBold, lineHeight: 20 },
  card: {
    padding: spacing.md,
    gap: 10,
  },
  label: { fontSize: 13, fontFamily: fonts.sansBold, marginTop: 4 },
  input: {
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: 13,
    paddingVertical: 11,
    fontSize: 14,
    fontFamily: fonts.sans,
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
  chipText: { fontSize: 13, fontFamily: fonts.sansSemiBold },
  monoChipText: { fontFamily: fonts.monoBold, fontVariant: ['tabular-nums'] },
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
  },
  savedBannerText: {
    flex: 1,
    fontSize: 13,
    fontFamily: fonts.sansBold,
    lineHeight: 19,
  },
});
