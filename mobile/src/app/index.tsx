import { router } from 'expo-router';
import { useEffect } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { AppIcon } from '@/components/ui/AppIcon';
import { clearToken, me, token } from '@/features/plan/api';
import { usePlan } from '@/features/plan/state';
import { useTravel } from '@/features/travel/context';
import { useAppTheme } from '@/theme/ThemeProvider';
import { fonts, radius, spacing } from '@/theme/highland';

export default function SplashRedirect() {
  const { clearSession, setAccount } = usePlan();
  const { refreshAll } = useTravel();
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
        const user = await me();
        if (!active) return;
        setAccount(user?.username || 'Du khách');
        await refreshAll();
        if (!active) return;
        router.replace('/(tabs)');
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
      <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
        <View style={[styles.emblem, { backgroundColor: theme.primary }]}>
          <AppIcon name="compass" size={32} color="#FFFFFF" weight="fill" />
        </View>
        <Text style={[styles.title, { color: theme.ink }]}>Solo Travelling</Text>
        <Text style={[styles.sub, { color: theme.muted }]}>
          Đang đồng bộ điểm đến và hành trình của bạn...
        </Text>
        <ActivityIndicator color={theme.primary} size="small" style={{ marginTop: 6 }} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.xl,
  },
  card: {
    alignItems: 'center',
    padding: spacing.xl,
    borderRadius: radius.xl,
    borderWidth: 1,
    gap: 10,
    minWidth: 270,
  },
  emblem: {
    width: 64,
    height: 64,
    borderRadius: radius.lg,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  title: {
    fontSize: 24,
    fontFamily: fonts.sansExtraBold,
    letterSpacing: -0.4,
  },
  sub: {
    fontSize: 13,
    fontFamily: fonts.sans,
    textAlign: 'center',
  },
});
