import '@/global.css';

import {
  BeVietnamPro_400Regular,
  BeVietnamPro_500Medium,
  BeVietnamPro_600SemiBold,
  BeVietnamPro_700Bold,
  BeVietnamPro_800ExtraBold,
} from '@expo-google-fonts/be-vietnam-pro';
import {
  DancingScript_600SemiBold,
  DancingScript_700Bold,
} from '@expo-google-fonts/dancing-script';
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
  const { refreshAll, profile } = useTravel();
  const syncedTokenRef = useRef<string | null>(null);
  const inflightRef = useRef(false);

  useEffect(() => {
    let active = true;
    const page = String(segments[0] || '');
    if (page === 'login' || page === 'register' || page === 'forgot-password') {
      syncedTokenRef.current = null;
      inflightRef.current = false;
      return;
    }
    token()
      .then(t => {
        if (!active) return;
        if (!t) {
          syncedTokenRef.current = null;
          router.replace('/login');
          return;
        }
        if (syncedTokenRef.current !== t && !inflightRef.current) {
          inflightRef.current = true;
          void refreshAll()
            .then(prof => {
              if (prof) {
                syncedTokenRef.current = t;
              }
              if (!active) return;
              if (prof && prof.onboarding_completed === false && page !== 'onboarding') {
                router.replace('/onboarding');
              }
            })
            .catch(err => {
              if (!active) return;
              if ((err as { status?: number })?.status === 401) {
                syncedTokenRef.current = null;
                router.replace('/login');
              }
            })
            .finally(() => {
              inflightRef.current = false;
            });
        } else if (profile && profile.onboarding_completed === false && page !== 'onboarding') {
          router.replace('/onboarding');
        }
      })
      .catch(() => {
        if (active) router.replace('/login');
      });
    return () => {
      active = false;
    };
  }, [segments, refreshAll, profile]);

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
      >
        <Stack.Screen name="forgot-password" options={{ animation: 'fade' }} />
        <Stack.Screen name="onboarding" options={{ animation: 'fade' }} />
        <Stack.Screen name="search" options={{ animation: 'fade_from_bottom' }} />
        <Stack.Screen name="passport" options={{ animation: 'slide_from_right' }} />
        <Stack.Screen name="trip-recap/[id]" options={{ animation: 'slide_from_right' }} />
      </Stack>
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
    DancingScript_600SemiBold,
    DancingScript_700Bold,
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
