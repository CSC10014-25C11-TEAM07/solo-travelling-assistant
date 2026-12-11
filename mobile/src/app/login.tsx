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

import { AppIcon } from '@/components/ui/AppIcon';
import { ActionButton } from '@/components/ui/travel-primitives';
import { login } from '@/features/plan/api';
import { usePlan } from '@/features/plan/state';
import { useTravel } from '@/features/travel/context';
import { quickGuestLogin } from '@/services/travel-api';
import { useAppTheme } from '@/theme/ThemeProvider';
import { fonts, iconSize, radius, spacing } from '@/theme/highland';

export default function Login() {
  const { setAccount } = usePlan();
  const { refreshAll } = useTravel();
  const { theme } = useAppTheme();

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function enterApp(accountName: string, skipOnboardingCheck = false) {
    setAccount(accountName);
    const prof = await refreshAll();
    if (!skipOnboardingCheck && prof && prof.onboarding_completed === false) {
      router.replace('/onboarding');
      return;
    }
    router.replace('/(tabs)');
  }

  async function submit() {
    setError('');
    const account = username.trim().toLowerCase();
    if (!/^[a-z0-9_]{3,30}$/.test(account)) {
      return setError('Tên đăng nhập gồm 3–30 ký tự: chữ thường a–z, số hoặc dấu _.');
    }
    if (Array.from(password).length < 6 || Array.from(password).length > 128) {
      return setError('Mật khẩu cần từ 6 đến 128 ký tự.');
    }
    setBusy(true);
    try {
      await login(account, password);
      await enterApp(account);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không thể đăng nhập.');
    } finally {
      setBusy(false);
    }
  }

  async function continueGuest() {
    setError('');
    setBusy(true);
    try {
      const res = await quickGuestLogin();
      await enterApp(res.user.username, true);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Chưa kết nối được máy chủ.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: theme.bg }]}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {/* Top Bar */}
          <View style={styles.topRow}>
            <View style={styles.brandMark}>
              <View style={[styles.logoBox, { backgroundColor: theme.primary }]}>
                <AppIcon name="compass" size={20} color="#FFFFFF" weight="fill" />
              </View>
              <Text style={[styles.logoText, { color: theme.ink }]}>Solo Travelling</Text>
            </View>
          </View>

          {/* Clean Commercial Hero Banner */}
          <View style={[styles.hero, { backgroundColor: theme.heroBg }]}>
            <Text accessibilityRole="header" style={[styles.heroTitle, { color: theme.heroInk }]}>
              Khám phá điểm đến &{'\n'}lên lịch trình thông minh
            </Text>
            <Text style={[styles.heroSub, { color: theme.heroSub }]}>
              Tìm kiếm địa điểm, xem bản đồ trực quan, tối ưu tuyến đường theo ngày và quản lý
              ngân sách chuyến đi trong một ứng dụng duy nhất.
            </Text>
            <View style={styles.featurePills}>
              {[
                { icon: 'map' as const, label: 'Bản đồ & Tuyến tối ưu' },
                { icon: 'suitcase' as const, label: 'Đa chuyến đi' },
                { icon: 'sparkle' as const, label: 'Trợ lý du lịch AI' },
              ].map(f => (
                <View key={f.label} style={[styles.featurePill, { backgroundColor: theme.heroSurface }]}>
                  <AppIcon name={f.icon} size={13} color={theme.heroInk} weight="duotone" />
                  <Text style={[styles.featurePillText, { color: theme.heroInk }]}>{f.label}</Text>
                </View>
              ))}
            </View>
          </View>

          {/* Auth Card */}
          <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            <View style={{ gap: 4 }}>
              <Text accessibilityRole="header" style={[styles.heading, { color: theme.ink }]}>
                Đăng nhập tài khoản
              </Text>
              <Text style={[styles.subheading, { color: theme.muted }]}>
                Đồng bộ các chuyến đi, địa điểm đã lưu và ngân sách của bạn.
              </Text>
            </View>

            <View style={styles.fieldWrap}>
              <Text style={[styles.label, { color: theme.ink }]}>Tên đăng nhập</Text>
              <View style={[styles.inputShell, { backgroundColor: theme.bg, borderColor: theme.border }]}>
                <AppIcon name="user" size={iconSize.sm} color={theme.muted} weight="duotone" />
                <TextInput
                  value={username}
                  onChangeText={setUsername}
                  autoCapitalize="none"
                  autoComplete="username"
                  textContentType="username"
                  accessibilityLabel="Tên đăng nhập"
                  placeholder="Nhập tên đăng nhập"
                  placeholderTextColor={theme.muted}
                  style={[styles.input, { color: theme.ink }]}
                />
              </View>
            </View>

            <View style={styles.fieldWrap}>
              <Text style={[styles.label, { color: theme.ink }]}>Mật khẩu</Text>
              <View style={[styles.inputShell, { backgroundColor: theme.bg, borderColor: theme.border }]}>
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
                  <AppIcon name={show ? 'eyeOff' : 'eye'} size={18} color={theme.muted} weight="duotone" />
                </Pressable>
              </View>
            </View>

            {!!error && (
              <View
                accessibilityRole="alert"
                style={[styles.errorBox, { backgroundColor: theme.dangerSoft, borderColor: theme.dangerBorder }]}
              >
                <AppIcon name="warning" size={17} color={theme.danger} weight="duotone" />
                <Text style={[styles.errorText, { color: theme.danger }]}>{error}</Text>
              </View>
            )}

            <ActionButton
              label={busy ? 'Đang đăng nhập...' : 'Đăng nhập'}
              icon="login"
              variant="primary"
              loading={busy}
              onPress={() => void submit()}
            />

            <ActionButton
              label="Trải nghiệm nhanh không cần đăng ký"
              icon="compass"
              variant="secondary"
              disabled={busy}
              onPress={() => void continueGuest()}
            />

            <Pressable
              onPress={() => router.push('/register')}
              accessibilityRole="button"
              style={({ pressed }) => [styles.linkBtn, pressed && { opacity: 0.7 }]}
            >
              <Text style={[styles.linkText, { color: theme.primary }]}>
                Chưa có tài khoản? Tạo tài khoản mới
              </Text>
              <AppIcon name="arrowRight" size={15} color={theme.primary} weight="bold" />
            </Pressable>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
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
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  brandMark: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  logoBox: {
    width: 36,
    height: 36,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoText: {
    fontSize: 18,
    fontFamily: fonts.sansExtraBold,
    letterSpacing: -0.3,
  },
  hero: {
    padding: spacing.lg,
    borderRadius: radius.xl,
    gap: 10,
  },
  heroTitle: {
    fontSize: 25,
    fontFamily: fonts.sansExtraBold,
    lineHeight: 33,
    letterSpacing: -0.5,
  },
  heroSub: {
    fontSize: 13.5,
    fontFamily: fonts.sans,
    lineHeight: 20,
  },
  featurePills: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
    marginTop: 4,
  },
  featurePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radius.pill,
  },
  featurePillText: {
    fontSize: 11.5,
    fontFamily: fonts.sansSemiBold,
  },
  card: {
    padding: spacing.lg,
    borderRadius: radius.xl,
    borderWidth: 1,
    gap: 14,
  },
  heading: {
    fontSize: 20,
    fontFamily: fonts.sansBold,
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
    width: 38,
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 11,
    borderRadius: radius.md,
    borderWidth: 1,
  },
  errorText: {
    flex: 1,
    fontSize: 13,
    fontFamily: fonts.sansSemiBold,
  },
  linkBtn: {
    minHeight: 42,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  linkText: {
    fontSize: 13.5,
    fontFamily: fonts.sansBold,
  },
});
