import { Stack, router, useSegments } from 'expo-router';
import { useEffect } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { token } from '@/features/plan/api';
import { PlanProvider } from '@/features/plan/state';
import { AssistantProvider } from '@/features/v2/context';
import { ThemeProvider, useAppTheme } from '@/theme/ThemeProvider';

function SessionGuard() {
  const segments = useSegments();
  useEffect(() => {
    let active = true;
    const page = String(segments[0] || '');
    if (!page || page === 'login' || page === 'register') return;
    token()
      .then(t => {
        if (active && !t) router.replace('/login');
      })
      .catch(() => {
        if (active) router.replace('/login');
      });
    return () => {
      active = false;
    };
  }, [segments]);
  return null;
}

function ThemedRootStack() {
  const { theme } = useAppTheme();
  return (
    <>
      <SessionGuard />
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: theme.bg },
        }}
      />
    </>
  );
}

export default function Layout() {
  return (
    <SafeAreaProvider>
      <ThemeProvider>
        <PlanProvider>
          <AssistantProvider>
            <ThemedRootStack />
          </AssistantProvider>
        </PlanProvider>
      </ThemeProvider>
    </SafeAreaProvider>
  );
}
