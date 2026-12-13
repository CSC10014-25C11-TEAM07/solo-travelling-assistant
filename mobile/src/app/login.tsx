import { router, useLocalSearchParams, type RelativePathString } from 'expo-router';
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
  AuthCheckbox,
  AuthFloatingField,
} from '@/components/auth/AuthChrome';
import { SequentialVideoBackdrop } from '@/components/auth/SequentialVideoBackdrop';
import { AppIcon } from '@/components/ui/AppIcon';
import { login } from '@/features/plan/api';
import { usePlan } from '@/features/plan/state';
import { useTravel } from '@/features/travel/context';
import { quickGuestLogin } from '@/services/travel-api';
import { BLUE_PALETTE, fonts } from '@/theme/tokens';

export default function Login() {
  const params = useLocalSearchParams<{ username?: string }>();
  const { setAccount } = usePlan();
  const { refreshAll, resetTravelState } = useTravel();
  const { width } = useWindowDimensions();
  const isWide = width >= 760;

  const [username, setUsername] = useState(() =>
    typeof params.username === 'string' ? params.username : ''
  );
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [staySignedIn, setStaySignedIn] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const canSubmit = username.trim().length >= 3 && password.length >= 6;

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
      resetTravelState();
      await login(account, password, staySignedIn);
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
      resetTravelState();
      const res = await quickGuestLogin(staySignedIn);
      await enterApp(res.user.username, true);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Chưa kết nối được máy chủ.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={styles.screen}>
      {/* Full-bleed sequential background video reel */}
      <SequentialVideoBackdrop />

      {/* Top-left floating brand mark on desktop/tablet */}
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

            {/* Centered crisp white sign-in card */}
            <View
              style={[
                styles.card,
                isWide ? styles.cardWide : styles.cardCompact,
              ]}
            >
              <Text accessibilityRole="header" style={styles.heading}>
                Đăng nhập
              </Text>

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
                  label="MẬT KHẨU"
                  value={password}
                  onChangeText={setPassword}
                  secureTextEntry={!showPassword}
                  autoComplete="current-password"
                  textContentType="password"
                  returnKeyType="go"
                  onSubmitEditing={() => void submit()}
                  rightAdornment={
                    <Pressable
                      onPress={() => setShowPassword(v => !v)}
                      accessibilityRole="button"
                      accessibilityLabel={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                      hitSlop={6}
                      style={styles.eyeBtn}
                    >
                      <AppIcon
                        name={showPassword ? 'eyeOff' : 'eye'}
                        size={18}
                        color="#335375"
                        weight="fill"
                      />
                    </Pressable>
                  }
                />

                {/* Flat quick-access bar (1-click Guest mode) */}
                <Pressable
                  onPress={() => void continueGuest()}
                  disabled={busy}
                  accessibilityRole="button"
                  accessibilityLabel="Trải nghiệm nhanh với chế độ Khách"
                  style={({ pressed, hovered }) => [
                    styles.guestBar,
                    hovered && styles.guestBarHover,
                    pressed && styles.guestBarPressed,
                    busy && styles.guestBarDisabled,
                  ]}
                >
                  <AppIcon name="compass" size={16} color={BLUE_PALETTE.navy} weight="fill" />
                  <Text style={styles.guestBarText}>Tiếp tục với chế độ Khách</Text>
                </Pressable>

                <View style={styles.checkboxWrap}>
                  <AuthCheckbox
                    checked={staySignedIn}
                    label="Duy trì đăng nhập"
                    onToggle={() => setStaySignedIn(v => !v)}
                  />
                </View>

                {!!error && (
                  <View accessibilityRole="alert" style={styles.errorBox}>
                    <AppIcon name="warning" size={16} color="#B91C1C" weight="fill" />
                    <Text style={styles.errorText}>{error}</Text>
                  </View>
                )}
              </View>

              {/* Signature centered arrow submit button + footer micro-links */}
              <View style={styles.footerBlock}>
                <AuthArrowSubmitButton
                  ready={canSubmit}
                  busy={busy}
                  accessibilityLabel="Đăng nhập"
                  onPress={() => void submit()}
                />

                <View style={styles.footerLinks}>
                  <Pressable
                    onPress={() =>
                      router.push({
                        pathname: '/forgot-password' as RelativePathString,
                        params: username.trim()
                          ? { identifier: username.trim().toLowerCase() }
                          : undefined,
                      })
                    }
                    accessibilityRole="button"
                    style={({ pressed }) => [styles.microLinkBtn, pressed && { opacity: 0.7 }]}
                  >
                    <Text style={styles.microLinkText}>QUÊN MẬT KHẨU?</Text>
                  </Pressable>

                  <Pressable
                    onPress={() => router.push('/register')}
                    accessibilityRole="button"
                    style={({ pressed }) => [styles.microLinkBtn, pressed && { opacity: 0.7 }]}
                  >
                    <Text style={styles.microLinkText}>TẠO TÀI KHOẢN</Text>
                  </Pressable>
                </View>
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
    paddingTop: 54,
    paddingBottom: 38,
  },
  cardCompact: {
    paddingHorizontal: 26,
    paddingTop: 38,
    paddingBottom: 30,
  },
  heading: {
    fontSize: 25,
    fontFamily: fonts.sansBold,
    color: '#072549',
    textAlign: 'center',
    letterSpacing: -0.4,
    marginBottom: 28,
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
  guestBar: {
    marginTop: 4,
    height: 40,
    borderRadius: 5,
    backgroundColor: BLUE_PALETTE.ice,
    borderWidth: 1,
    borderColor: BLUE_PALETTE.mist,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  guestBarHover: {
    backgroundColor: BLUE_PALETTE.mist,
    borderColor: BLUE_PALETTE.sky,
  },
  guestBarPressed: {
    opacity: 0.85,
  },
  guestBarDisabled: {
    opacity: 0.55,
  },
  guestBarText: {
    fontSize: 13,
    fontFamily: fonts.sansBold,
    color: BLUE_PALETTE.navy,
  },
  checkboxWrap: {
    marginTop: 2,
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
    marginTop: 32,
    alignItems: 'center',
    gap: 24,
  },
  footerLinks: {
    alignItems: 'center',
    gap: 5,
  },
  microLinkBtn: {
    paddingVertical: 3,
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
