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
import { ActionButton, ThemeToggleButton } from '@/components/ui/travel-primitives';
import { login, register } from '@/features/plan/api';
import { usePlan } from '@/features/plan/state';
import { useTravel } from '@/features/travel/context';
import { useAppTheme } from '@/theme/ThemeProvider';
import { fonts, iconSize, radius, spacing } from '@/theme/highland';

export default function Register() {
  const { setAccount } = usePlan();
  const { refreshAll } = useTravel();
  const { theme } = useAppTheme();

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit() {
    setError('');
    const account = username.trim().toLowerCase();
    if (!/^[a-z0-9_]{3,30}$/.test(account)) {
      return setError('Tên đăng nhập cần 3–30 ký tự gồm chữ thường a–z, số hoặc dấu _.');
    }
    if (Array.from(password).length < 6 || Array.from(password).length > 128) {
      return setError('Mật khẩu cần từ 6 đến 128 ký tự.');
    }
    if (password !== confirm) {
      return setError('Mật khẩu xác nhận không khớp.');
    }
    setBusy(true);
    try {
      await register(account, password);
      await login(account, password);
      setAccount(account);
      await refreshAll();
      router.replace('/(tabs)');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không thể tạo tài khoản.');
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
          <View style={styles.topRow}>
            <Pressable
              onPress={() => router.replace('/login')}
              accessibilityRole="button"
              style={[styles.backBtn, { backgroundColor: theme.surface, borderColor: theme.border }]}
            >
              <AppIcon name="arrowLeft" size={16} color={theme.ink} weight="bold" />
              <Text style={[styles.backText, { color: theme.ink }]}>Đăng nhập</Text>
            </Pressable>
            <ThemeToggleButton compact />
          </View>

          <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            <View style={styles.headRow}>
              <View style={[styles.logoBox, { backgroundColor: theme.primarySoft }]}>
                <AppIcon name="compass" size={24} color={theme.primary} weight="duotone" />
              </View>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={[styles.eyebrow, { color: theme.primary }]}>SOLO TRAVELLING</Text>
                <Text accessibilityRole="header" style={[styles.heading, { color: theme.ink }]}>
                  Tạo tài khoản mới
                </Text>
              </View>
            </View>

            <Text style={[styles.sub, { color: theme.muted }]}>
              Lưu địa điểm yêu thích, lập lịch trình cho nhiều chuyến đi và quản lý ngân sách ở
              mọi nơi.
            </Text>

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
                  placeholder="vd: minh_travel"
                  placeholderTextColor={theme.muted}
                  style={[styles.input, { color: theme.ink }]}
                />
              </View>
            </View>

            <View style={styles.fieldWrap}>
              <Text style={[styles.label, { color: theme.ink }]}>Mật khẩu (tối thiểu 6 ký tự)</Text>
              <View style={[styles.inputShell, { backgroundColor: theme.bg, borderColor: theme.border }]}>
                <AppIcon name="lock" size={iconSize.sm} color={theme.muted} weight="duotone" />
                <TextInput
                  value={password}
                  onChangeText={setPassword}
                  secureTextEntry={!showPass}
                  autoCapitalize="none"
                  autoComplete="new-password"
                  textContentType="newPassword"
                  accessibilityLabel="Mật khẩu"
                  placeholder="Nhập mật khẩu"
                  placeholderTextColor={theme.muted}
                  style={[styles.input, { color: theme.ink }]}
                />
                <Pressable
                  onPress={() => setShowPass(v => !v)}
                  accessibilityRole="button"
                  accessibilityLabel={showPass ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                  hitSlop={6}
                  style={styles.eyeBtn}
                >
                  <AppIcon name={showPass ? 'eyeOff' : 'eye'} size={18} color={theme.muted} weight="duotone" />
                </Pressable>
              </View>
            </View>

            <View style={styles.fieldWrap}>
              <Text style={[styles.label, { color: theme.ink }]}>Xác nhận mật khẩu</Text>
              <View style={[styles.inputShell, { backgroundColor: theme.bg, borderColor: theme.border }]}>
                <AppIcon name="shield" size={iconSize.sm} color={theme.muted} weight="duotone" />
                <TextInput
                  value={confirm}
                  onChangeText={setConfirm}
                  secureTextEntry={!showPass}
                  autoCapitalize="none"
                  autoComplete="new-password"
                  textContentType="newPassword"
                  accessibilityLabel="Xác nhận mật khẩu"
                  placeholder="Nhập lại mật khẩu"
                  placeholderTextColor={theme.muted}
                  style={[styles.input, { color: theme.ink }]}
                  onSubmitEditing={() => void submit()}
                />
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
              label={busy ? 'Đang khởi tạo...' : 'Tạo tài khoản & Bắt đầu khám phá'}
              icon="checkCircle"
              variant="primary"
              loading={busy}
              onPress={() => void submit()}
            />

            <Pressable
              onPress={() => router.replace('/login')}
              accessibilityRole="button"
              style={({ pressed }) => [styles.linkBtn, pressed && { opacity: 0.7 }]}
            >
              <AppIcon name="arrowLeft" size={15} color={theme.primary} weight="bold" />
              <Text style={[styles.linkText, { color: theme.primary }]}>
                Đã có tài khoản? Quay về đăng nhập
              </Text>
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
  backBtn: {
    minHeight: 40,
    paddingHorizontal: 14,
    borderRadius: radius.pill,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  backText: {
    fontSize: 13,
    fontFamily: fonts.sansBold,
  },
  card: {
    padding: spacing.lg,
    borderRadius: radius.xl,
    borderWidth: 1,
    gap: 14,
  },
  headRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  logoBox: {
    width: 46,
    height: 46,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  eyebrow: {
    fontSize: 11,
    fontFamily: fonts.monoBold,
    letterSpacing: 0.5,
  },
  heading: {
    fontSize: 22,
    fontFamily: fonts.sansBold,
    letterSpacing: -0.3,
  },
  sub: {
    fontSize: 13.5,
    fontFamily: fonts.sans,
    lineHeight: 20,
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
