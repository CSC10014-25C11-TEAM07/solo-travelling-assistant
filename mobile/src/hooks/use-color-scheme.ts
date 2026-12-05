import { useColorScheme as useRNColorScheme } from 'react-native';

import { useOptionalAppTheme } from '@/theme/ThemeProvider';

export function useColorScheme() {
  const ctx = useOptionalAppTheme();
  const system = useRNColorScheme();
  return ctx ? ctx.scheme : system;
}
