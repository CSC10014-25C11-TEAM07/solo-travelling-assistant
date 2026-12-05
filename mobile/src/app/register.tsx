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
  IconBadge,
  ThemeToggleButton,
  cardShadow,
} from '@/components/ui/travel-primitives';
import { login, register } from '@/features/plan/api';
import { usePlan } from '@/features/plan/state';
import { useAssistant } from '@/features/v2/context';
import { useAppTheme } from '@/theme/ThemeProvider';
import { iconSize, radius, spacing } from '@/theme/highland';

export default function Register() {
  const { setAccount } = usePlan();
  const { refreshAll } = useAssistant();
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
      router.replace('/(tabs)/assistant');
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
          <View style={styles.topUtility}>
            <Pressable
              onPress={() => router.replace('/login')}
              accessibilityRole="button"
              accessibilityLabel="Quay về đăng nhập"
              style={({ pressed }) => [
                styles.backPill,
                {
                  backgroundColor: theme.surface,
                  borderColor: theme.border,
                  opacity: pressed ? 0.78 : 1,
                },
              ]}
            >
              <Ionicons
                name="arrow-back"
                size={18}
                color={theme.ink}
                accessibilityElementsHidden
                importantForAccessibility="no"
              />
              <Text style={[styles.backPillText, { color: theme.ink }]}>Đăng nhập</Text>
            </Pressable>
            <ThemeToggleButton />
          </View>

          <View
            style={[
              styles.card,
              { backgroundColor: theme.surface, borderColor: theme.border },
              cardShadow(theme),
            ]}
          >
            <View style={styles.headRow}>
              <IconBadge name="compass" color={theme.pine} bg={theme.pineSoft} size="lg" />
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={[styles.eyebrow, { color: theme.accentDark }]}>
                  CHÀO MỪNG ĐẾN ĐÀ LẠT
                </Text>
                <Text accessibilityRole="header" style={[styles.heading, { color: theme.ink }]}>
                  Tạo tài khoản mới
                </Text>
              </View>
            </View>

            <Text style={[styles.sub, { color: theme.muted }]}>
              Sau khi tạo tài khoản, Trợ lý AI sẽ hỏi nhanh vài câu để hiểu rõ tay lái và gu khám
              phá Đà Lạt của riêng bạn.
            </Text>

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
                  placeholder="vd: nhat_dalat"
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
                  <Ionicons
                    name={showPass ? 'eye-off-outline' : 'eye-outline'}
                    size={19}
                    color={theme.muted}
                    accessibilityElementsHidden
                    importantForAccessibility="no"
                  />
                </Pressable>
              </View>
            </View>

            <View style={styles.fieldWrap}>
              <Text style={[styles.label, { color: theme.ink }]}>Xác nhận mật khẩu</Text>
              <View
                style={[
                  styles.inputShell,
                  { backgroundColor: theme.surfaceSubtle, borderColor: theme.border },
                ]}
              >
                <Ionicons
                  name="shield-checkmark-outline"
                  size={iconSize.sm}
                  color={theme.muted}
                  accessibilityElementsHidden
                  importantForAccessibility="no"
                />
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
              label={busy ? 'Đang khởi tạo…' : 'Tạo tài khoản & Gặp Trợ lý AI'}
              icon="sparkles-outline"
              variant="primary"
              loading={busy}
              onPress={() => void submit()}
            />

            <Pressable
              onPress={() => router.replace('/login')}
              accessibilityRole="button"
              style={({ pressed }) => [styles.linkBtn, pressed && { opacity: 0.7 }]}
            >
              <Ionicons
                name="arrow-back"
                size={16}
                color={theme.pine}
                accessibilityElementsHidden
                importantForAccessibility="no"
              />
              <Text style={[styles.linkText, { color: theme.pine }]}>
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
  topUtility: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  backPill: {
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: radius.pill,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  backPillText: {
    fontSize: 13,
    fontWeight: '700',
  },
  card: {
    borderRadius: radius.xl,
    padding: spacing.lg,
    borderWidth: 1,
    gap: spacing.md,
  },
  headRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  eyebrow: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.7,
  },
  heading: {
    fontSize: 24,
    fontWeight: '900',
    letterSpacing: -0.5,
  },
  sub: {
    fontSize: 14,
    lineHeight: 21,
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
