import { router } from 'expo-router';
import { useState } from 'react';
import {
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
  LiquidGlassCard,
  LiquidGlassPressable,
  StaggerView,
  SylvanScene,
} from '@/components/glass/LiquidGlass';
import { AppIcon } from '@/components/ui/AppIcon';
import { ActionButton, ThemeToggleButton } from '@/components/ui/travel-primitives';
import { login } from '@/features/plan/api';
import { usePlan } from '@/features/plan/state';
import { useAssistant } from '@/features/v2/context';
import { demoLogin } from '@/services/v2-api';
import { useAppTheme } from '@/theme/ThemeProvider';
import { fonts, iconSize, radius, spacing, type AppIconName } from '@/theme/highland';

export default function Login() {
  const { setAccount } = usePlan();
  const { refreshAll } = useAssistant();
  const { theme } = useAppTheme();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function enterApp(accountName: string) {
    setAccount(accountName);
    const { profile } = await refreshAll();
    if (profile && !profile.onboarding_completed) {
      router.replace('/(tabs)/assistant');
    } else {
      router.replace('/(tabs)');
    }
  }

  async function submit() {
    setError('');
    const account = username.trim().toLowerCase();
    if (!/^[a-z0-9_]{3,30}$/.test(account)) {
      return setError('Tên đăng nhập gồm 3–30 ký tự: a–z, số hoặc _.');
    }
    if (Array.from(password).length < 6 || Array.from(password).length > 128) {
      return setError('Mật khẩu cần từ 6 đến 128 ký tự.');
    }
    setBusy(true);
    try {
      await login(username, password);
      await enterApp(account);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không thể đăng nhập.');
    } finally {
      setBusy(false);
    }
  }

  async function quickDemo() {
    setError('');
    setBusy(true);
    try {
      const res = await demoLogin();
      await enterApp(res.user.username);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Chưa kết nối được máy chủ dùng thử.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <SylvanScene>
      <SafeAreaView style={styles.screen}>
        <KeyboardAvoidingView
          style={{ flex: 1 }}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <ScrollView
            contentContainerStyle={styles.content}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            {/* Top Utility Bar */}
            <StaggerView index={0}>
              <View style={styles.topUtility}>
                <LiquidGlassCard
                  variant="clear"
                  borderRadius={radius.pill}
                  contentStyle={styles.routePill}
                >
                  <AppIcon name="pine" size={15} color={theme.pine} weight="duotone" />
                  <Text style={[styles.routePillText, { color: theme.pine }]}>
                    TP.HCM ⇄ ĐÀ LẠT · 1,500M
                  </Text>
                </LiquidGlassCard>
                <ThemeToggleButton />
              </View>
            </StaggerView>

            {/* Canopy Liquid Glass Brand Hero */}
            <StaggerView index={1}>
              <LiquidGlassCard variant="canopy" contentStyle={styles.hero}>
                <View style={[styles.badge, { backgroundColor: theme.heroBadgeBg }]}>
                  <AppIcon name="sparkle" size={13} color={theme.heroBadgeText} weight="fill" />
                  <Text style={[styles.badgeText, { color: theme.heroBadgeText }]}>
                    AI RIDING & TRAVEL CO-PILOT
                  </Text>
                </View>

                <Text accessibilityRole="header" style={[styles.brand, { color: theme.heroInk }]}>
                  Solo Travelling{'\n'}Đà Lạt
                </Text>
                <Text style={[styles.tagline, { color: theme.heroSub }]}>
                  Lập lịch xe máy cá nhân hóa theo tay lái, theo dõi bản đồ thực và điều chỉnh 1
                  chạm khi gặp mưa, mệt hay kẹt đèo.
                </Text>

                <View style={styles.heroStats}>
                  {(
                    [
                      { icon: 'pin', text: '87 điểm thật' },
                      { icon: 'map', text: 'Live Map QL20' },
                      { icon: 'bolt', text: '1-Tap ADAPT' },
                    ] as { icon: AppIconName; text: string }[]
                  ).map(item => (
                    <View
                      key={item.text}
                      style={[styles.heroStatPill, { backgroundColor: theme.heroSurface }]}
                    >
                      <AppIcon name={item.icon} size={13} color={theme.heroInk} weight="duotone" />
                      <Text style={[styles.heroStatText, { color: theme.heroInk }]}>
                        {item.text}
                      </Text>
                    </View>
                  ))}
                </View>
              </LiquidGlassCard>
            </StaggerView>

            {/* Liquid Glass Auth Card */}
            <StaggerView index={2}>
              <LiquidGlassCard variant="surface" contentStyle={styles.card}>
                <View style={{ gap: 4 }}>
                  <Text accessibilityRole="header" style={[styles.heading, { color: theme.ink }]}>
                    Đăng nhập hành trình
                  </Text>
                  <Text style={[styles.subheading, { color: theme.muted }]}>
                    Đồng bộ hồ sơ tay lái, lịch trình và nhật ký Đà Lạt của bạn.
                  </Text>
                </View>

                <View style={styles.fieldWrap}>
                  <Text style={[styles.label, { color: theme.ink }]}>Tên đăng nhập</Text>
                  <View
                    style={[
                      styles.inputShell,
                      { backgroundColor: theme.glassInset, borderColor: theme.border },
                    ]}
                  >
                    <AppIcon name="user" size={iconSize.sm} color={theme.muted} weight="duotone" />
                    <TextInput
                      value={username}
                      onChangeText={setUsername}
                      autoCapitalize="none"
                      autoComplete="username"
                      textContentType="username"
                      accessibilityLabel="Tên đăng nhập"
                      placeholder="vd: minhnhat_rider"
                      placeholderTextColor={theme.muted}
                      style={[styles.input, { color: theme.ink }]}
                    />
                  </View>
                </View>

                <View style={styles.fieldWrap}>
                  <Text style={[styles.label, { color: theme.ink }]}>Mật khẩu (tối thiểu 6 ký tự)</Text>
                  <View
                    style={[
                      styles.inputShell,
                      { backgroundColor: theme.glassInset, borderColor: theme.border },
                    ]}
                  >
                    <AppIcon name="lock" size={iconSize.sm} color={theme.muted} weight="duotone" />
                    <TextInput
                      value={password}
                      onChangeText={setPassword}
                      secureTextEntry={!show}
                      autoCapitalize="none"
                      autoComplete="current-password"
                      textContentType="password"
                      accessibilityLabel="Mật khẩu"
                      placeholder="Nhập mật khẩu"
                      placeholderTextColor={theme.muted}
                      style={[styles.input, { color: theme.ink }]}
                      onSubmitEditing={() => void submit()}
                    />
                    <Pressable
                      onPress={() => setShow(v => !v)}
                      accessibilityRole="button"
                      accessibilityLabel={show ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                      hitSlop={6}
                      style={styles.eyeBtn}
                    >
                      <AppIcon
                        name={show ? 'eyeOff' : 'eye'}
                        size={19}
                        color={theme.muted}
                        weight="duotone"
                      />
                    </Pressable>
                  </View>
                </View>

                {!!error && (
                  <View
                    accessibilityRole="alert"
                    style={[
                      styles.errorBox,
                      { backgroundColor: theme.dangerSoft, borderColor: theme.dangerBorder },
                    ]}
                  >
                    <AppIcon name="warning" size={18} color={theme.danger} weight="duotone" />
                    <Text style={[styles.errorText, { color: theme.danger }]}>{error}</Text>
                  </View>
                )}

                <ActionButton
                  label={busy ? 'Đang đăng nhập…' : 'Đăng nhập'}
                  icon="login"
                  variant="primary"
                  loading={busy}
                  onPress={() => void submit()}
                />

                <LiquidGlassPressable
                  disabled={busy}
                  onPress={() => void quickDemo()}
                  accessibilityRole="button"
                  accessibilityLabel="Dùng thử nhanh 1 chạm với tài khoản Demo Rider"
                  style={[
                    styles.demoBtn,
                    {
                      backgroundColor: theme.accentSoft,
                      borderColor: theme.accentBorder,
                      opacity: busy ? 0.5 : 1,
                    },
                  ]}
                >
                  <AppIcon name="bolt" size={18} color={theme.accentDark} weight="duotone" />
                  <Text style={[styles.demoBtnText, { color: theme.accentDark }]}>
                    Dùng thử nhanh 1 chạm (Demo Rider)
                  </Text>
                </LiquidGlassPressable>

                <Pressable
                  onPress={() => router.push('/register')}
                  accessibilityRole="button"
                  style={({ pressed }) => [styles.linkBtn, pressed && { opacity: 0.7 }]}
                >
                  <Text style={[styles.linkText, { color: theme.pine }]}>
                    Chưa có tài khoản? Tạo tài khoản mới
                  </Text>
                  <AppIcon name="arrowRight" size={16} color={theme.pine} weight="bold" />
                </Pressable>
              </LiquidGlassCard>
            </StaggerView>
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </SylvanScene>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: {
    flexGrow: 1,
    justifyContent: 'center',
    padding: spacing.lg,
    gap: spacing.md,
    width: '100%',
    maxWidth: 480,
    alignSelf: 'center',
  },
  topUtility: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  routePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 13,
    paddingVertical: 8,
  },
  routePillText: {
    fontSize: 11,
    fontFamily: fonts.monoBold,
    letterSpacing: 0.6,
  },
  hero: {
    padding: spacing.xl,
    gap: spacing.sm,
  },
  badge: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: radius.pill,
  },
  badgeText: {
    fontSize: 10.5,
    fontFamily: fonts.monoBold,
    letterSpacing: 0.5,
  },
  brand: {
    fontSize: 34,
    fontFamily: fonts.serifBold,
    lineHeight: 41,
    letterSpacing: -0.6,
  },
  tagline: {
    fontSize: 14,
    fontFamily: fonts.sans,
    lineHeight: 21,
  },
  heroStats: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
    marginTop: spacing.xxs,
  },
  heroStatPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radius.sm,
  },
  heroStatText: {
    fontSize: 12,
    fontFamily: fonts.sansSemiBold,
  },
  card: {
    padding: spacing.lg,
    gap: spacing.md,
  },
  heading: {
    fontSize: 23,
    fontFamily: fonts.serifBold,
    letterSpacing: -0.3,
  },
  subheading: {
    fontSize: 13,
    fontFamily: fonts.sans,
    lineHeight: 19,
  },
  fieldWrap: { gap: 6 },
  label: {
    fontSize: 13,
    fontFamily: fonts.sansBold,
  },
  inputShell: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderRadius: radius.md,
    paddingLeft: 14,
    paddingRight: 8,
    minHeight: 48,
  },
  input: {
    flex: 1,
    fontSize: 15,
    fontFamily: fonts.sans,
    paddingVertical: 11,
  },
  eyeBtn: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: spacing.sm,
    borderRadius: radius.md,
    borderWidth: 1,
  },
  errorText: {
    flex: 1,
    fontSize: 13,
    fontFamily: fonts.sansSemiBold,
    lineHeight: 18,
  },
  demoBtn: {
    minHeight: 48,
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  demoBtnText: {
    fontSize: 14,
    fontFamily: fonts.sansBold,
  },
  linkBtn: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  linkText: {
    fontSize: 14,
    fontFamily: fonts.sansBold,
  },
});
