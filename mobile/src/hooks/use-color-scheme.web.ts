import { useSyncExternalStore } from 'react';
import { useColorScheme as useRNColorScheme } from 'react-native';

import { useOptionalAppTheme } from '@/theme/ThemeProvider';

const subscribe = () => () => {};
const getClientSnapshot = () => true;
const getServerSnapshot = () => false;

export function useColorScheme() {
  const hasHydrated = useSyncExternalStore(subscribe, getClientSnapshot, getServerSnapshot);
  const ctx = useOptionalAppTheme();
  const colorScheme = useRNColorScheme();

  if (ctx) return ctx.scheme;
  if (hasHydrated) return colorScheme;
  return 'light';
}
