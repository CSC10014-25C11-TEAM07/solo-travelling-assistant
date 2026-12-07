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
import { useFonts } from 'expo-font';
import { Stack, router, useSegments } from 'expo-router';
import { useEffect, useRef } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { token } from '@/features/plan/api';
import { PlanProvider } from '@/features/plan/state';
import { TravelProvider, useTravel } from '@/features/travel/context';
import { ThemeProvider, useAppTheme } from '@/theme/ThemeProvider';

function SessionGuard() {
  const segments = useSegments();
  const { refreshAll } = useTravel();
  const hydratedRef = useRef(false);

  useEffect(() => {
    let active = true;
    const page = String(segments[0] || '');
    if (page === 'login' || page === 'register') {
      hydratedRef.current = false;
      return;
    }
    token()
      .then(t => {
        if (!active) return;
        if (!t) {
          router.replace('/login');
        } else if (!hydratedRef.current) {
          hydratedRef.current = true;
          void refreshAll();
        }
      })
      .catch(() => {
        if (active) router.replace('/login');
      });
    return () => {
      active = false;
    };
  }, [segments, refreshAll]);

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
  useFonts({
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
          <TravelProvider>
            <ThemedRootStack />
          </TravelProvider>
        </PlanProvider>
      </ThemeProvider>
    </SafeAreaProvider>
  );
}
