import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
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
import {
  requestPasswordRecovery,
  resetPasswordWithToken,
  verifyPasswordRecovery,
  type PasswordRecoveryRequestResult,
} from '@/features/plan/api';
import { BLUE_PALETTE, fonts, surfaceMetrics } from '@/theme/tokens';
import {
  evaluatePasswordRules,
  formatCountdown,
  isPlausibleRecoveryKey,
  isValidOtpCode,
  normalizeOtpDigits,
  normalizeRecoveryIdentifier,
  normalizeRecoveryKey,
} from '@/utils/password-recovery';

type RecoveryStep = 'IDENTIFY' | 'VERIFY' | 'RESET' | 'DONE';
type VerifyMethod = 'OTP' | 'RECOVERY_KEY';

export default function ForgotPasswordScreen() {
  const params = useLocalSearchParams<{ identifier?: string }>();
  const { width } = useWindowDimensions();
  const isWide = width >= 760;

  const [step, setStep] = useState<RecoveryStep>('IDENTIFY');
  const [identifier, setIdentifier] = useState(() =>
    typeof params.identifier === 'string' ? params.identifier : ''
  );

  // Step 2: Verification state
  const [verifyMethod, setVerifyMethod] = useState<VerifyMethod>('OTP');
  const [requestMeta, setRequestMeta] = useState<PasswordRecoveryRequestResult | null>(null);
  const [otpCode, setOtpCode] = useState('');
  const [recoveryKey, setRecoveryKey] = useState('');
  const [secondsLeft, setSecondsLeft] = useState(0);

  // Step 3: Reset password state
  const [resetToken, setResetToken] = useState('');
  const [verifiedUsername, setVerifiedUsername] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // Step 4: Completion feedback
  const [doneMessage, setDoneMessage] = useState('');
  const [consumedKey, setConsumedKey] = useState(false);

  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  // Countdown timer for active OTP code
  useEffect(() => {
    if (step !== 'VERIFY' || secondsLeft <= 0) return;
    const timer = setInterval(() => {
      setSecondsLeft(prev => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [step, secondsLeft]);

  const parsedIdentifier = normalizeRecoveryIdentifier(identifier);
  const pwRules = evaluatePasswordRules(newPassword, confirmPassword);

  const stepIndex = step === 'IDENTIFY' ? 1 : step === 'VERIFY' ? 2 : 3;

  const canSubmit =
    step === 'IDENTIFY'
      ? parsedIdentifier.kind !== 'invalid'
      : step === 'VERIFY'
        ? verifyMethod === 'OTP'
          ? isValidOtpCode(otpCode)
          : isPlausibleRecoveryKey(recoveryKey)
        : step === 'RESET'
          ? pwRules.ready
          : false;

  async function handleRequestCode(isResend = false) {
    setError('');
    const check = normalizeRecoveryIdentifier(identifier);
    if (check.kind === 'invalid') {
      setError('Nhập tên đăng nhập (3–30 ký tự) hoặc email khôi phục hợp lệ.');
      return;
    }

    setBusy(true);
    try {
      const res = await requestPasswordRecovery(check.value);
      setIdentifier(check.value);
      setRequestMeta(res);
      setSecondsLeft(res.expires_in_seconds || 600);
      setOtpCode('');
      if (!isResend) {
        setVerifyMethod('OTP');
        setStep('VERIFY');
      }
    } catch (e) {
      const err = e as Error & { code?: string };
      if (err.code === 'RECOVERY_EMAIL_MISSING') {
        setVerifyMethod('RECOVERY_KEY');
        setStep('VERIFY');
        setError(err.message);
      } else {
        setError(err instanceof Error ? err.message : 'Chưa gửi được mã xác nhận.');
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleVerify() {
    setError('');
    if (verifyMethod === 'OTP') {
      if (!isValidOtpCode(otpCode)) {
        setError('Vui lòng nhập đủ 6 chữ số của mã xác nhận.');
        return;
      }
    } else if (!isPlausibleRecoveryKey(recoveryKey)) {
      setError('Mã khôi phục dự phòng có dạng SOLO-XXXX-XXXX-XXXX.');
      return;
    }

    setBusy(true);
    try {
      const res = await verifyPasswordRecovery({
        identifier: identifier.trim().toLowerCase(),
        requestId: verifyMethod === 'OTP' ? requestMeta?.request_id : undefined,
        otpCode: verifyMethod === 'OTP' ? otpCode.trim() : undefined,
        recoveryKey:
          verifyMethod === 'RECOVERY_KEY' ? normalizeRecoveryKey(recoveryKey) : undefined,
      });
      setResetToken(res.reset_token);
      setVerifiedUsername(res.username);
      setNewPassword('');
      setConfirmPassword('');
      setStep('RESET');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Xác minh thất bại. Vui lòng thử lại.');
    } finally {
      setBusy(false);
    }
  }

  async function handleResetPassword() {
    setError('');
    if (!pwRules.lengthOk) {
      setError('Mật khẩu mới cần từ 6 đến 128 ký tự.');
      return;
    }
    if (!pwRules.matchesConfirm) {
      setError('Mật khẩu xác nhận chưa khớp.');
      return;
    }

    setBusy(true);
    try {
      const res = await resetPasswordWithToken(resetToken, newPassword);
      setVerifiedUsername(res.username || verifiedUsername);
      setDoneMessage(res.message);
      setConsumedKey(Boolean(res.recovery_key_consumed));
      setStep('DONE');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Chưa thể đặt lại mật khẩu.');
    } finally {
      setBusy(false);
    }
  }

  function handlePrimarySubmit() {
    if (step === 'IDENTIFY') {
      void handleRequestCode(false);
    } else if (step === 'VERIFY') {
      void handleVerify();
    } else if (step === 'RESET') {
      void handleResetPassword();
    }
  }

  return (
    <View style={styles.screen}>
      {/* Full-bleed sequential background video reel matching Login & Register */}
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

            <View style={[styles.card, isWide ? styles.cardWide : styles.cardCompact]}>
              {/* Step progress indicator */}
              {step !== 'DONE' ? (
                <View style={styles.progressWrap}>
                  <View style={styles.progressBars}>
                    {[1, 2, 3].map(idx => (
                      <View
                        key={idx}
                        style={[
                          styles.progressBar,
                          idx <= stepIndex ? styles.progressBarActive : styles.progressBarIdle,
                        ]}
                      />
                    ))}
                  </View>
                  <Text style={styles.stepCaption}>
                    BƯỚC {stepIndex}/3 ·{' '}
                    {stepIndex === 1
                      ? 'XÁC ĐỊNH TÀI KHOẢN'
                      : stepIndex === 2
                        ? 'XÁC MINH BẢO MẬT'
                        : 'MẬT KHẨU MỚI'}
                  </Text>
                </View>
              ) : null}

              {/* ==================== STEP 1: IDENTIFY ==================== */}
              {step === 'IDENTIFY' ? (
                <>
                  <View style={styles.headerBlock}>
                    <Text accessibilityRole="header" style={styles.heading}>
                      Khôi phục mật khẩu
                    </Text>
                    <Text style={styles.subheading}>
                      Nhập tên đăng nhập hoặc email khôi phục để nhận mã xác nhận 6 chữ số.
                    </Text>
                  </View>

                  <View style={styles.formStack}>
                    <AuthFloatingField
                      label="TÊN ĐĂNG NHẬP HOẶC EMAIL"
                      value={identifier}
                      onChangeText={val => {
                        setIdentifier(val);
                        if (error) setError('');
                      }}
                      autoComplete="username"
                      textContentType="username"
                      returnKeyType="go"
                      onSubmitEditing={handlePrimarySubmit}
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
                      accessibilityLabel="Gửi mã xác nhận khôi phục"
                      onPress={handlePrimarySubmit}
                    />

                    <View style={styles.footerLinks}>
                      <Pressable
                        onPress={() => router.replace('/login')}
                        accessibilityRole="button"
                        style={({ pressed }) => [styles.microLinkBtn, pressed && { opacity: 0.7 }]}
                      >
                        <Text style={styles.microLinkText}>QUAY LẠI ĐĂNG NHẬP</Text>
                      </Pressable>
                    </View>
                  </View>
                </>
              ) : null}

              {/* ==================== STEP 2: VERIFY ==================== */}
              {step === 'VERIFY' ? (
                <>
                  <View style={styles.headerBlock}>
                    <Text accessibilityRole="header" style={styles.heading}>
                      Xác minh tài khoản
                    </Text>
                    <Text style={styles.subheading}>
                      {verifyMethod === 'OTP'
                        ? requestMeta?.masked_email
                          ? `Nhập mã 6 chữ số cho ${requestMeta.masked_email}`
                          : `Nhập mã 6 chữ số cho tài khoản ${identifier}`
                        : 'Nhập mã khôi phục dự phòng (SOLO-XXXX-XXXX-XXXX) bạn đã lưu trong Hồ Sơ.'}
                    </Text>
                  </View>

                  <View style={styles.formStack}>
                    {/* Verification Channel Switcher */}
                    <View style={styles.methodBar}>
                      <Pressable
                        onPress={() => {
                          setVerifyMethod('OTP');
                          setError('');
                        }}
                        accessibilityRole="tab"
                        accessibilityState={{ selected: verifyMethod === 'OTP' }}
                        style={[
                          styles.methodTab,
                          verifyMethod === 'OTP' && styles.methodTabActive,
                        ]}
                      >
                        <Text
                          style={[
                            styles.methodTabText,
                            verifyMethod === 'OTP' && styles.methodTabTextActive,
                          ]}
                        >
                          Mã OTP 6 số
                        </Text>
                      </Pressable>
                      <Pressable
                        onPress={() => {
                          setVerifyMethod('RECOVERY_KEY');
                          setError('');
                        }}
                        accessibilityRole="tab"
                        accessibilityState={{ selected: verifyMethod === 'RECOVERY_KEY' }}
                        style={[
                          styles.methodTab,
                          verifyMethod === 'RECOVERY_KEY' && styles.methodTabActive,
                        ]}
                      >
                        <Text
                          style={[
                            styles.methodTabText,
                            verifyMethod === 'RECOVERY_KEY' && styles.methodTabTextActive,
                          ]}
                        >
                          Mã dự phòng
                        </Text>
                      </Pressable>
                    </View>

                    {/* Transparent local-dev OTP preview banner when SMTP is unconfigured */}
                    {verifyMethod === 'OTP' &&
                    requestMeta?.delivery_channel === 'LOCAL_PREVIEW' &&
                    requestMeta?.dev_otp_code ? (
                      <View style={styles.devOtpBox}>
                        <View style={styles.devOtpHeader}>
                          <AppIcon name="shield" size={14} color={BLUE_PALETTE.navy} weight="fill" />
                          <Text style={styles.devOtpLabel}>MÃ XÁC NHẬN (CHẾ ĐỘ CỤC BỘ)</Text>
                        </View>
                        <View style={styles.devOtpRow}>
                          <Text style={styles.devOtpCode}>{requestMeta.dev_otp_code}</Text>
                          <Pressable
                            onPress={() => {
                              setOtpCode(requestMeta.dev_otp_code || '');
                              setError('');
                            }}
                            accessibilityRole="button"
                            accessibilityLabel="Điền nhanh mã xác nhận"
                            style={({ pressed }) => [
                              styles.quickFillBtn,
                              pressed && { opacity: 0.84 },
                            ]}
                          >
                            <Text style={styles.quickFillText}>Điền nhanh</Text>
                          </Pressable>
                        </View>
                      </View>
                    ) : null}

                    {verifyMethod === 'OTP' ? (
                      <AuthFloatingField
                        label="MÃ XÁC NHẬN (6 CHỮ SỐ)"
                        value={otpCode}
                        onChangeText={val => {
                          setOtpCode(normalizeOtpDigits(val));
                          if (error) setError('');
                        }}
                        autoComplete="one-time-code"
                        textContentType="oneTimeCode"
                        returnKeyType="go"
                        onSubmitEditing={handlePrimarySubmit}
                      />
                    ) : (
                      <AuthFloatingField
                        label="MÃ KHÔI PHỤC DỰ PHÒNG"
                        value={recoveryKey}
                        onChangeText={val => {
                          setRecoveryKey(val.toUpperCase());
                          if (error) setError('');
                        }}
                        returnKeyType="go"
                        onSubmitEditing={handlePrimarySubmit}
                      />
                    )}

                    {verifyMethod === 'OTP' ? (
                      <View style={styles.otpMetaRow}>
                        <View style={styles.countdownRow}>
                          <AppIcon name="clock" size={13} color="#335375" weight="fill" />
                          <Text style={styles.countdownText}>
                            {secondsLeft > 0
                              ? `Hiệu lực còn ${formatCountdown(secondsLeft)}`
                              : 'Mã đã hết hạn'}
                          </Text>
                        </View>

                        <Pressable
                          disabled={busy}
                          onPress={() => void handleRequestCode(true)}
                          accessibilityRole="button"
                          style={({ pressed }) => [pressed && { opacity: 0.7 }]}
                        >
                          <Text style={styles.resendText}>Gửi lại mã</Text>
                        </Pressable>
                      </View>
                    ) : null}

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
                      accessibilityLabel="Xác minh mã khôi phục"
                      onPress={handlePrimarySubmit}
                    />

                    <View style={styles.footerLinks}>
                      <Pressable
                        onPress={() => {
                          setStep('IDENTIFY');
                          setError('');
                        }}
                        accessibilityRole="button"
                        style={({ pressed }) => [styles.microLinkBtn, pressed && { opacity: 0.7 }]}
                      >
                        <Text style={styles.microLinkText}>ĐỔI TÀI KHOẢN KHÁC</Text>
                      </Pressable>
                    </View>
                  </View>
                </>
              ) : null}

              {/* ==================== STEP 3: NEW PASSWORD ==================== */}
              {step === 'RESET' ? (
                <>
                  <View style={styles.headerBlock}>
                    <Text accessibilityRole="header" style={styles.heading}>
                      Đặt mật khẩu mới
                    </Text>
                    <Text style={styles.subheading}>
                      Tài khoản @{verifiedUsername} · Tất cả phiên cũ sẽ tự động đăng xuất để bảo
                      mật.
                    </Text>
                  </View>

                  <View style={styles.formStack}>
                    <AuthFloatingField
                      label="MẬT KHẨU MỚI"
                      value={newPassword}
                      onChangeText={val => {
                        setNewPassword(val);
                        if (error) setError('');
                      }}
                      secureTextEntry={!showPassword}
                      autoComplete="new-password"
                      textContentType="newPassword"
                      returnKeyType="next"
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

                    <AuthFloatingField
                      label="XÁC NHẬN MẬT KHẨU MỚI"
                      value={confirmPassword}
                      onChangeText={val => {
                        setConfirmPassword(val);
                        if (error) setError('');
                      }}
                      secureTextEntry={!showPassword}
                      autoComplete="new-password"
                      textContentType="newPassword"
                      returnKeyType="go"
                      onSubmitEditing={handlePrimarySubmit}
                    />

                    <View style={styles.ruleList}>
                      <View style={styles.ruleRow}>
                        <AppIcon
                          name={pwRules.lengthOk ? 'checkCircle' : 'info'}
                          size={14}
                          color={pwRules.lengthOk ? '#157A3B' : '#335375'}
                          weight="fill"
                        />
                        <Text
                          style={[
                            styles.ruleText,
                            pwRules.lengthOk && styles.ruleTextPass,
                          ]}
                        >
                          Từ 6 đến 128 ký tự
                        </Text>
                      </View>
                      <View style={styles.ruleRow}>
                        <AppIcon
                          name={pwRules.matchesConfirm ? 'checkCircle' : 'info'}
                          size={14}
                          color={pwRules.matchesConfirm ? '#157A3B' : '#335375'}
                          weight="fill"
                        />
                        <Text
                          style={[
                            styles.ruleText,
                            pwRules.matchesConfirm && styles.ruleTextPass,
                          ]}
                        >
                          Khớp với mật khẩu xác nhận
                        </Text>
                      </View>
                    </View>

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
                      accessibilityLabel="Xác nhận đặt mật khẩu mới"
                      onPress={handlePrimarySubmit}
                    />

                    <Pressable
                      onPress={() => router.replace('/login')}
                      accessibilityRole="button"
                      style={({ pressed }) => [styles.microLinkBtn, pressed && { opacity: 0.7 }]}
                    >
                      <Text style={styles.microLinkText}>HỦY & QUAY LẠI ĐĂNG NHẬP</Text>
                    </Pressable>
                  </View>
                </>
              ) : null}

              {/* ==================== STEP 4: SUCCESS ==================== */}
              {step === 'DONE' ? (
                <View style={styles.doneWrap}>
                  <View style={styles.doneIconBox}>
                    <AppIcon name="checkCircle" size={32} color="#157A3B" weight="fill" />
                  </View>
                  <Text accessibilityRole="header" style={styles.heading}>
                    Đặt lại mật khẩu thành công
                  </Text>
                  <Text style={styles.doneDesc}>
                    {doneMessage ||
                      'Mật khẩu mới đã được áp dụng. Bạn có thể đăng nhập ngay bây giờ.'}
                  </Text>
                  {consumedKey ? (
                    <View style={styles.doneNoteBox}>
                      <AppIcon name="shield" size={15} color={BLUE_PALETTE.navy} weight="fill" />
                      <Text style={styles.doneNoteText}>
                        Mã khôi phục dự phòng vừa dùng đã tự động hủy. Hãy vào Hồ Sơ để tạo mã dự
                        phòng mới sau khi đăng nhập.
                      </Text>
                    </View>
                  ) : null}
                  <Pressable
                    onPress={() =>
                      router.replace({
                        pathname: '/login',
                        params: verifiedUsername ? { username: verifiedUsername } : undefined,
                      })
                    }
                    accessibilityRole="button"
                    style={({ pressed }) => [styles.donePrimaryBtn, pressed && { opacity: 0.86 }]}
                  >
                    <AppIcon name="login" size={16} color="#FFFFFF" weight="fill" />
                    <Text style={styles.donePrimaryBtnText}>Đăng nhập với mật khẩu mới</Text>
                  </Pressable>
                </View>
              ) : null}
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
    paddingTop: 42,
    paddingBottom: 36,
  },
  cardCompact: {
    paddingHorizontal: 26,
    paddingTop: 32,
    paddingBottom: 28,
  },
  progressWrap: {
    gap: 8,
    marginBottom: 20,
  },
  progressBars: {
    flexDirection: 'row',
    gap: 6,
  },
  progressBar: {
    flex: 1,
    height: 4,
    borderRadius: 2,
  },
  progressBarActive: {
    backgroundColor: BLUE_PALETTE.navy,
  },
  progressBarIdle: {
    backgroundColor: BLUE_PALETTE.mist,
  },
  stepCaption: {
    fontSize: 10.5,
    fontFamily: fonts.sansBold,
    letterSpacing: 0.7,
    color: BLUE_PALETTE.steel,
    textAlign: 'center',
  },
  headerBlock: {
    alignItems: 'center',
    gap: 6,
    marginBottom: 22,
  },
  heading: {
    fontSize: 24,
    fontFamily: fonts.sansBold,
    color: '#072549',
    textAlign: 'center',
    letterSpacing: -0.4,
  },
  subheading: {
    fontSize: 12.5,
    lineHeight: 19,
    fontFamily: fonts.sans,
    color: '#335375',
    textAlign: 'center',
  },
  formStack: {
    gap: 13,
  },
  methodBar: {
    flexDirection: 'row',
    backgroundColor: BLUE_PALETTE.ice,
    borderWidth: 1,
    borderColor: BLUE_PALETTE.mist,
    borderRadius: surfaceMetrics.controlRadius,
    padding: 3,
    gap: 3,
  },
  methodTab: {
    flex: 1,
    height: 34,
    borderRadius: surfaceMetrics.chipRadius,
    alignItems: 'center',
    justifyContent: 'center',
  },
  methodTabActive: {
    backgroundColor: BLUE_PALETTE.navy,
  },
  methodTabText: {
    fontSize: 12,
    fontFamily: fonts.sansSemiBold,
    color: '#1E4068',
  },
  methodTabTextActive: {
    color: '#FFFFFF',
    fontFamily: fonts.sansBold,
  },
  devOtpBox: {
    backgroundColor: BLUE_PALETTE.ice,
    borderWidth: 1,
    borderColor: BLUE_PALETTE.sky,
    borderRadius: surfaceMetrics.controlRadius,
    padding: 12,
    gap: 6,
  },
  devOtpHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  devOtpLabel: {
    fontSize: 10,
    fontFamily: fonts.sansBold,
    letterSpacing: 0.6,
    color: BLUE_PALETTE.navy,
  },
  devOtpRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  devOtpCode: {
    fontSize: 22,
    fontFamily: fonts.sansExtraBold,
    letterSpacing: 4,
    color: '#072549',
  },
  quickFillBtn: {
    height: 30,
    paddingHorizontal: 11,
    borderRadius: surfaceMetrics.chipRadius,
    backgroundColor: BLUE_PALETTE.navy,
    alignItems: 'center',
    justifyContent: 'center',
  },
  quickFillText: {
    fontSize: 11.5,
    fontFamily: fonts.sansBold,
    color: '#FFFFFF',
  },
  otpMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 2,
  },
  countdownRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  countdownText: {
    fontSize: 12,
    fontFamily: fonts.sansSemiBold,
    color: '#335375',
  },
  resendText: {
    fontSize: 12,
    fontFamily: fonts.sansBold,
    color: BLUE_PALETTE.navy,
  },
  eyeBtn: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ruleList: {
    backgroundColor: BLUE_PALETTE.ice,
    borderWidth: 1,
    borderColor: BLUE_PALETTE.mist,
    borderRadius: surfaceMetrics.controlRadius,
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 6,
  },
  ruleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  ruleText: {
    fontSize: 12,
    fontFamily: fonts.sansMedium,
    color: '#335375',
  },
  ruleTextPass: {
    color: '#157A3B',
    fontFamily: fonts.sansBold,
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
    marginTop: 28,
    alignItems: 'center',
    gap: 20,
  },
  footerLinks: {
    alignItems: 'center',
    gap: 5,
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
  doneWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 14,
    paddingVertical: 20,
  },
  doneIconBox: {
    width: 58,
    height: 58,
    borderRadius: surfaceMetrics.cardRadius,
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#A7F3D0',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  doneDesc: {
    fontSize: 13.5,
    lineHeight: 21,
    fontFamily: fonts.sans,
    color: '#335375',
    textAlign: 'center',
  },
  doneNoteBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    backgroundColor: BLUE_PALETTE.ice,
    borderWidth: 1,
    borderColor: BLUE_PALETTE.mist,
    borderRadius: surfaceMetrics.controlRadius,
    padding: 12,
    width: '100%',
  },
  doneNoteText: {
    flex: 1,
    fontSize: 12,
    lineHeight: 18,
    fontFamily: fonts.sansMedium,
    color: '#1E4068',
  },
  donePrimaryBtn: {
    marginTop: 8,
    width: '100%',
    height: surfaceMetrics.inputHeight,
    borderRadius: surfaceMetrics.controlRadius,
    backgroundColor: BLUE_PALETTE.navy,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  donePrimaryBtnText: {
    fontSize: 13.5,
    fontFamily: fonts.sansBold,
    color: '#FFFFFF',
  },
});
