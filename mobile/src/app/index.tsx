import { useEffect } from 'react';
import { router } from 'expo-router';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { clearToken, me, token } from '@/features/plan/api';
import { usePlan } from '@/features/plan/state';
import { useAssistant } from '@/features/v2/context';
import { highland } from '@/theme/highland';

export default function SplashRedirect() {
  const { clearSession, setAccount } = usePlan();
  const { refreshAll } = useAssistant();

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
    <View style={s.screen}>
      <ActivityIndicator color={highland.pine} size="large" />
      <Text style={s.title}>Solo Travelling Assistant</Text>
      <Text style={s.sub}>Đang khởi động AI Co-Pilot Đà Lạt…</Text>
    </View>
  );
}

const s = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: highland.bg,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  title: { fontSize: 22, fontWeight: '900', color: highland.pine },
  sub: { fontSize: 13, color: highland.muted },
});
