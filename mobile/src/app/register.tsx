import { router } from 'expo-router';
import { useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import {
  AuthArrowSubmitButton,
  AuthBrandLogo,
  AuthFloatingField,
} from '@/components/auth/AuthChrome';
import { SequentialVideoBackdrop } from '@/components/auth/SequentialVideoBackdrop';
import { AppIcon } from '@/components/ui/AppIcon';
import { login, register } from '@/features/plan/api';
import { usePlan } from '@/features/plan/state';
import { useTravel } from '@/features/travel/context';
import { fonts } from '@/theme/tokens';
import { isValidRecoveryEmail } from '@/utils/password-recovery';

export default function Register() {
  const { setAccount } = usePlan();
  const { refreshAll } = useTravel();
  const { width } = useWindowDimensions();
  const isWide = width >= 760;

  const [username, setUsername] = useState('');
  const [recoveryEmail, setRecoveryEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const canSubmit =
    username.trim().length >= 3 && password.length >= 6 && confirm.length >= 6;

  async function submit() {
    setError('');
    const account = username.trim().toLowerCase();
    if (!/^[a-z0-9_]{3,30}$/.test(account)) {
      return setError('Tên đăng nhập cần 3–30 ký tự gồm chữ thường a–z, số hoặc dấu _.');
    }
    if (recoveryEmail.trim() && !isValidRecoveryEmail(recoveryEmail)) {
      return setError('Email khôi phục chưa đúng định dạng (vd: ten@email.com).');
    }
    if (Array.from(password).length < 6 || Array.from(password).length > 128) {
      return setError('Mật khẩu cần từ 6 đến 128 ký tự.');
    }
    if (password !== confirm) {
      return setError('Mật khẩu xác nhận không khớp.');
    }
    setBusy(true);
    try {
      const reg = await register(account, password, recoveryEmail);
      if (!reg?.access_token) {
        await login(account, password);
      }
      setAccount(account);
      await refreshAll();
      router.replace('/onboarding');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không thể tạo tài khoản.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={styles.screen}>
      {/* Shared full-bleed sequential background video reel */}
      <SequentialVideoBackdrop />

      {isWide ? (
        <View pointerEvents="none" style={styles.floatingBrand}>
          <AuthBrandLogo />
        </View>
      ) : null}

      <SafeAreaView style={styles.safeArea}>
        <KeyboardAvoidingView
          style={styles.flexOne}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <ScrollView
            contentContainerStyle={[
              styles.scrollContent,
              isWide ? styles.scrollContentWide : styles.scrollContentCompact,
            ]}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            {!isWide ? (
              <View style={styles.compactBrandWrap}>
                <AuthBrandLogo compact />
              </View>
            ) : null}

            <View
              style={[
                styles.card,
                isWide ? styles.cardWide : styles.cardCompact,
              ]}
            >
              <View style={styles.headerBlock}>
                <Text accessibilityRole="header" style={styles.heading}>
                  Tạo tài khoản
                </Text>
                <Text style={styles.subheading}>
                  Đồng bộ chuyến đi, điểm đến đã lưu và ngân sách của bạn.
                </Text>
              </View>

              <View style={styles.formStack}>
                <AuthFloatingField
                  label="TÊN ĐĂNG NHẬP"
                  value={username}
                  onChangeText={setUsername}
                  autoComplete="username"
                  textContentType="username"
                  returnKeyType="next"
                />

                <AuthFloatingField
                  label="EMAIL KHÔI PHỤC (TÙY CHỌN)"
                  value={recoveryEmail}
                  onChangeText={setRecoveryEmail}
                  autoComplete="email"
                  textContentType="emailAddress"
                  returnKeyType="next"
                />

                <AuthFloatingField
                  label="MẬT KHẨU (TỐI THIỂU 6 KÝ TỰ)"
                  value={password}
                  onChangeText={setPassword}
                  secureTextEntry={!showPass}
                  autoComplete="new-password"
                  textContentType="newPassword"
                  returnKeyType="next"
                  rightAdornment={
                    <Pressable
                      onPress={() => setShowPass(v => !v)}
                      accessibilityRole="button"
                      accessibilityLabel={showPass ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                      hitSlop={6}
                      style={styles.eyeBtn}
                    >
                      <AppIcon
                        name={showPass ? 'eyeOff' : 'eye'}
                        size={18}
                        color="#335375"
                        weight="fill"
                      />
                    </Pressable>
                  }
                />

                <AuthFloatingField
                  label="XÁC NHẬN MẬT KHẨU"
                  value={confirm}
                  onChangeText={setConfirm}
                  secureTextEntry={!showPass}
                  autoComplete="new-password"
                  textContentType="newPassword"
                  returnKeyType="go"
                  onSubmitEditing={() => void submit()}
                />

                {!!error && (
                  <View accessibilityRole="alert" style={styles.errorBox}>
                    <AppIcon name="warning" size={16} color="#B91C1C" weight="fill" />
                    <Text style={styles.errorText}>{error}</Text>
                  </View>
                )}
              </View>

              <View style={styles.footerBlock}>
                <AuthArrowSubmitButton
                  ready={canSubmit}
                  busy={busy}
                  accessibilityLabel="Tạo tài khoản"
                  onPress={() => void submit()}
                />

                <Pressable
                  onPress={() => router.replace('/login')}
                  accessibilityRole="button"
                  style={({ pressed }) => [styles.microLinkBtn, pressed && { opacity: 0.7 }]}
                >
                  <Text style={styles.microLinkText}>ĐÃ CÓ TÀI KHOẢN? ĐĂNG NHẬP</Text>
                </Pressable>
              </View>
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    position: 'relative',
    backgroundColor: '#072549',
  },
  flexOne: {
    flex: 1,
  },
  safeArea: {
    flex: 1,
    zIndex: 10,
  },
  floatingBrand: {
    position: 'absolute',
    top: 26,
    left: 34,
    zIndex: 20,
  },
  compactBrandWrap: {
    alignSelf: 'flex-start',
    marginBottom: 14,
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    alignItems: 'center',
    width: '100%',
  },
  scrollContentWide: {
    paddingVertical: 40,
    paddingHorizontal: 24,
  },
  scrollContentCompact: {
    paddingVertical: 24,
    paddingHorizontal: 18,
  },
  card: {
    width: '100%',
    maxWidth: 420,
    backgroundColor: '#FFFFFF',
    borderRadius: 4,
    justifyContent: 'space-between',
    ...(Platform.OS === 'web'
      ? ({ boxShadow: '0 24px 64px rgba(7, 37, 73, 0.36)' } as object)
      : {
          shadowColor: '#072549',
          shadowOpacity: 0.28,
          shadowRadius: 24,
          shadowOffset: { width: 0, height: 12 },
          elevation: 14,
        }),
  },
  cardWide: {
    minHeight: 556,
    paddingHorizontal: 46,
    paddingTop: 50,
    paddingBottom: 38,
  },
  cardCompact: {
    paddingHorizontal: 26,
    paddingTop: 36,
    paddingBottom: 30,
  },
  headerBlock: {
    alignItems: 'center',
    gap: 6,
    marginBottom: 24,
  },
  heading: {
    fontSize: 25,
    fontFamily: fonts.sansBold,
    color: '#072549',
    textAlign: 'center',
    letterSpacing: -0.4,
  },
  subheading: {
    fontSize: 12.5,
    lineHeight: 18,
    fontFamily: fonts.sans,
    color: '#335375',
    textAlign: 'center',
  },
  formStack: {
    gap: 14,
  },
  eyeBtn: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 5,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
  },
  errorText: {
    flex: 1,
    fontSize: 12.5,
    lineHeight: 18,
    fontFamily: fonts.sansSemiBold,
    color: '#B91C1C',
  },
  footerBlock: {
    marginTop: 30,
    alignItems: 'center',
    gap: 22,
  },
  microLinkBtn: {
    paddingVertical: 4,
    paddingHorizontal: 8,
  },
  microLinkText: {
    fontSize: 11,
    fontFamily: fonts.sansBold,
    letterSpacing: 0.75,
    color: '#335375',
    textTransform: 'uppercase',
  },
});
