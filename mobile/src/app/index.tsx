import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useEffect } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { clearToken, me, token } from '@/features/plan/api';
import { usePlan } from '@/features/plan/state';
import { useAssistant } from '@/features/v2/context';
import { useAppTheme } from '@/theme/ThemeProvider';
import { radius, spacing } from '@/theme/highland';

export default function SplashRedirect() {
  const { clearSession, setAccount } = usePlan();
  const { refreshAll } = useAssistant();
  const { theme } = useAppTheme();

  useEffect(() => {
    let active = true;

    async function boot() {
      try {
        const savedToken = await token();
        if (!active) return;
        if (!savedToken) {
          router.replace('/login');
          return;
        }
        await me();
        if (!active) return;
        setAccount('Đã đăng nhập');
        const { profile } = await refreshAll();
        if (!active) return;
        if (profile && !profile.onboarding_completed) {
          router.replace('/(tabs)/assistant');
        } else {
          router.replace('/(tabs)');
        }
      } catch (error) {
        if (!active) return;
        if ((error as { status?: number }).status === 401) {
          await clearToken();
          await clearSession();
          if (active) router.replace('/login');
        } else {
          router.replace('/(tabs)');
        }
      }
    }

    void boot();
    return () => {
      active = false;
    };
  }, [clearSession, setAccount, refreshAll]);

  return (
    <View style={[styles.screen, { backgroundColor: theme.bg }]}>
      <View
        style={[
          styles.emblem,
          { backgroundColor: theme.pineSoft, borderColor: theme.pineBorder },
        ]}
      >
        <Ionicons
          name="compass"
          size={36}
          color={theme.pine}
          accessibilityElementsHidden
          importantForAccessibility="no"
        />
      </View>
      <Text style={[styles.title, { color: theme.ink }]}>Solo Travelling</Text>
      <Text style={[styles.sub, { color: theme.muted }]}>
        Đang khởi động AI Co-Pilot TP.HCM ⇄ Đà Lạt…
      </Text>
      <ActivityIndicator color={theme.pine} size="small" style={{ marginTop: spacing.xs }} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.xl,
    gap: spacing.sm,
  },
  emblem: {
    width: 72,
    height: 72,
    borderRadius: radius.xl,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.xxs,
  },
  title: {
    fontSize: 24,
    fontWeight: '900',
    letterSpacing: -0.5,
  },
  sub: {
    fontSize: 13,
    textAlign: 'center',
  },
});
