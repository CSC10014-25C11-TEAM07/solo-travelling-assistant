import { Ionicons } from '@expo/vector-icons';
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
  ActionButton,
  ThemeToggleButton,
  cardShadow,
} from '@/components/ui/travel-primitives';
import { login } from '@/features/plan/api';
import { usePlan } from '@/features/plan/state';
import { useAssistant } from '@/features/v2/context';
import { demoLogin } from '@/services/v2-api';
import { useAppTheme } from '@/theme/ThemeProvider';
import { iconSize, radius, spacing } from '@/theme/highland';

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
          {/* Top utility bar with 1-tap theme toggle */}
          <View style={styles.topUtility}>
            <View
              style={[
                styles.routePill,
                { backgroundColor: theme.pineSoft, borderColor: theme.pineBorder },
              ]}
            >
              <Ionicons
                name="compass-outline"
                size={15}
                color={theme.pine}
                accessibilityElementsHidden
                importantForAccessibility="no"
              />
              <Text style={[styles.routePillText, { color: theme.pine }]}>
                TP.HCM ⇄ ĐÀ LẠT
              </Text>
            </View>
            <ThemeToggleButton />
          </View>

          {/* Atmospheric Highland Editorial Hero */}
          <View
            style={[
              styles.hero,
              {
                backgroundColor: theme.heroBg,
                borderColor: theme.heroBorder,
              },
              cardShadow(theme),
            ]}
          >
            <View style={[styles.heroOrbLarge, { borderColor: theme.heroBorder }]} pointerEvents="none" />
            <View style={[styles.heroOrbSmall, { backgroundColor: theme.heroBadgeBg }]} pointerEvents="none" />

            <View style={[styles.badge, { backgroundColor: theme.heroBadgeBg }]}>
              <Ionicons
                name="sparkles"
                size={13}
                color={theme.heroBadgeText}
                accessibilityElementsHidden
                importantForAccessibility="no"
              />
              <Text style={[styles.badgeText, { color: theme.heroBadgeText }]}>
                AI RIDING & TRAVEL CO-PILOT
              </Text>
            </View>

            <Text accessibilityRole="header" style={[styles.brand, { color: theme.heroInk }]}>
              Solo Travelling{'\n'}Đà Lạt
            </Text>
            <Text style={[styles.tagline, { color: theme.heroSub }]}>
              Lập lịch xe máy cá nhân hóa theo tay lái, theo dõi bản đồ thực và điều chỉnh 1 chạm
              khi gặp mưa, mệt hay kẹt đèo.
            </Text>

            <View style={styles.heroStats}>
              {[
                { icon: 'location-outline' as const, text: '87+ điểm thật' },
                { icon: 'map-outline' as const, text: 'Live Map QL20' },
                { icon: 'flash-outline' as const, text: '1-Tap ADAPT' },
              ].map(item => (
                <View
                  key={item.text}
                  style={[styles.heroStatPill, { backgroundColor: theme.heroSurface }]}
                >
                  <Ionicons
                    name={item.icon}
                    size={13}
                    color={theme.heroInk}
                    accessibilityElementsHidden
                    importantForAccessibility="no"
                  />
                  <Text style={[styles.heroStatText, { color: theme.heroInk }]}>{item.text}</Text>
                </View>
              ))}
            </View>
          </View>

          {/* Auth Card */}
          <View
            style={[
              styles.card,
              { backgroundColor: theme.surface, borderColor: theme.border },
              cardShadow(theme),
            ]}
          >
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
                  { backgroundColor: theme.surfaceSubtle, borderColor: theme.border },
                ]}
              >
                <Ionicons
                  name="person-outline"
                  size={iconSize.sm}
                  color={theme.muted}
                  accessibilityElementsHidden
                  importantForAccessibility="no"
                />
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
                  { backgroundColor: theme.surfaceSubtle, borderColor: theme.border },
                ]}
              >
                <Ionicons
                  name="lock-closed-outline"
                  size={iconSize.sm}
                  color={theme.muted}
                  accessibilityElementsHidden
                  importantForAccessibility="no"
                />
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
                  <Ionicons
                    name={show ? 'eye-off-outline' : 'eye-outline'}
                    size={19}
                    color={theme.muted}
                    accessibilityElementsHidden
                    importantForAccessibility="no"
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
                <Ionicons
                  name="alert-circle-outline"
                  size={18}
                  color={theme.danger}
                  accessibilityElementsHidden
                  importantForAccessibility="no"
                />
                <Text style={[styles.errorText, { color: theme.danger }]}>{error}</Text>
              </View>
            )}

            <ActionButton
              label={busy ? 'Đang đăng nhập…' : 'Đăng nhập'}
              icon="log-in-outline"
              variant="primary"
              loading={busy}
              onPress={() => void submit()}
            />

            <Pressable
              disabled={busy}
              onPress={() => void quickDemo()}
              accessibilityRole="button"
              accessibilityLabel="Dùng thử nhanh 1 chạm với tài khoản Demo Rider"
              style={({ pressed }) => [
                styles.demoBtn,
                {
                  backgroundColor: theme.accentSoft,
                  borderColor: theme.accentBorder,
                  opacity: busy ? 0.5 : pressed ? 0.84 : 1,
                },
              ]}
            >
              <Ionicons
                name="flash-outline"
                size={18}
                color={theme.accentDark}
                accessibilityElementsHidden
                importantForAccessibility="no"
              />
              <Text style={[styles.demoBtnText, { color: theme.accentDark }]}>
                Dùng thử nhanh 1 chạm (Demo Rider)
              </Text>
            </Pressable>

            <Pressable
              onPress={() => router.push('/register')}
              accessibilityRole="button"
              style={({ pressed }) => [styles.linkBtn, pressed && { opacity: 0.7 }]}
            >
              <Text style={[styles.linkText, { color: theme.pine }]}>
                Chưa có tài khoản? Tạo tài khoản mới
              </Text>
              <Ionicons
                name="arrow-forward"
                size={16}
                color={theme.pine}
                accessibilityElementsHidden
                importantForAccessibility="no"
              />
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
  topUtility: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  routePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: radius.pill,
    borderWidth: 1,
  },
  routePillText: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.7,
  },
  hero: {
    borderRadius: radius.xxl,
    borderWidth: 1,
    padding: spacing.xl,
    gap: spacing.sm,
    overflow: 'hidden',
    position: 'relative',
  },
  heroOrbLarge: {
    position: 'absolute',
    top: -54,
    right: -46,
    width: 170,
    height: 170,
    borderRadius: 85,
    borderWidth: 1.5,
    opacity: 0.55,
  },
  heroOrbSmall: {
    position: 'absolute',
    bottom: -44,
    right: 26,
    width: 108,
    height: 108,
    borderRadius: 54,
    opacity: 0.5,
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
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  brand: {
    fontSize: 33,
    fontWeight: '900',
    lineHeight: 39,
    letterSpacing: -0.9,
  },
  tagline: {
    fontSize: 14,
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
    fontWeight: '700',
  },
  card: {
    borderRadius: radius.xl,
    padding: spacing.lg,
    borderWidth: 1,
    gap: spacing.md,
  },
  heading: {
    fontSize: 22,
    fontWeight: '800',
    letterSpacing: -0.4,
  },
  subheading: {
    fontSize: 13,
    lineHeight: 19,
  },
  fieldWrap: { gap: 6 },
  label: {
    fontSize: 13,
    fontWeight: '700',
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
    fontWeight: '600',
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
    fontWeight: '800',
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
    fontWeight: '700',
  },
});
