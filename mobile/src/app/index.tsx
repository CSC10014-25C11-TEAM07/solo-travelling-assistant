import { router } from 'expo-router';
import { useEffect } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { LiquidGlassCard, SylvanScene } from '@/components/glass/LiquidGlass';
import { AppIcon } from '@/components/ui/AppIcon';
import { clearToken, me, token } from '@/features/plan/api';
import { usePlan } from '@/features/plan/state';
import { useAssistant } from '@/features/v2/context';
import { useAppTheme } from '@/theme/ThemeProvider';
import { fonts, radius, spacing } from '@/theme/highland';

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
    <SylvanScene>
      <View style={styles.screen}>
        <LiquidGlassCard variant="surface" borderRadius={radius.xxl} contentStyle={styles.box}>
          <View
            style={[
              styles.emblem,
              { backgroundColor: theme.pineSoft, borderColor: theme.pineBorder },
            ]}
          >
            <AppIcon name="pine" size={34} color={theme.pine} weight="duotone" />
          </View>
          <Text style={[styles.title, { color: theme.ink }]}>Solo Travelling</Text>
          <Text style={[styles.sub, { color: theme.muted }]}>
            Đang khởi động AI Co-Pilot TP.HCM ⇄ Đà Lạt…
          </Text>
          <ActivityIndicator color={theme.pine} size="small" style={{ marginTop: spacing.xs }} />
        </LiquidGlassCard>
      </View>
    </SylvanScene>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.xl,
  },
  box: {
    alignItems: 'center',
    padding: spacing.xl,
    gap: spacing.sm,
    minWidth: 280,
  },
  emblem: {
    width: 72,
    height: 72,
    borderRadius: 24,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.xxs,
  },
  title: {
    fontSize: 27,
    fontFamily: fonts.serifBold,
    letterSpacing: -0.4,
  },
  sub: {
    fontSize: 13,
    fontFamily: fonts.sans,
    textAlign: 'center',
  },
});
