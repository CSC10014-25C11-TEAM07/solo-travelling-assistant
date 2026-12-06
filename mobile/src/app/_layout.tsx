import {
  BeVietnamPro_400Regular,
  BeVietnamPro_500Medium,
  BeVietnamPro_600SemiBold,
  BeVietnamPro_700Bold,
  BeVietnamPro_800ExtraBold,
} from '@expo-google-fonts/be-vietnam-pro';
import {
  JetBrainsMono_500Medium,
  JetBrainsMono_700Bold,
} from '@expo-google-fonts/jetbrains-mono';
import {
  PlayfairDisplay_600SemiBold,
  PlayfairDisplay_600SemiBold_Italic,
  PlayfairDisplay_700Bold,
} from '@expo-google-fonts/playfair-display';
import { useFonts } from 'expo-font';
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
  // Load Triple-Voice Editorial fonts asynchronously without blocking app startup
  useFonts({
    PlayfairDisplay_600SemiBold,
    PlayfairDisplay_700Bold,
    PlayfairDisplay_600SemiBold_Italic,
    BeVietnamPro_400Regular,
    BeVietnamPro_500Medium,
    BeVietnamPro_600SemiBold,
    BeVietnamPro_700Bold,
    BeVietnamPro_800ExtraBold,
    JetBrainsMono_500Medium,
    JetBrainsMono_700Bold,
  });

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
