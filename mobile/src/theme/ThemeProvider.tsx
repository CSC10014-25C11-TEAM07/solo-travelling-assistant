import { StatusBar } from 'expo-status-bar';
import * as SystemUI from 'expo-system-ui';
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  type ReactNode,
} from 'react';
import { Platform } from 'react-native';

import {
  lightPalette,
  type AppPalette,
  type ResolvedScheme,
  type ThemeMode,
} from './tokens';

export type ThemeContextValue = {
  mode: ThemeMode;
  scheme: ResolvedScheme;
  isDark: boolean;
  theme: AppPalette;
  ready: boolean;
  setMode: (mode: ThemeMode) => void;
  toggleTheme: () => void;
};

const NOOP = () => {};

const LIGHT_THEME_VALUE: ThemeContextValue = {
  mode: 'light',
  scheme: 'light',
  isDark: false,
  theme: lightPalette,
  ready: true,
  setMode: NOOP,
  toggleTheme: NOOP,
};

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function ThemeProvider({ children }: { children: ReactNode }) {
  useEffect(() => {
    if (Platform.OS === 'web') {
      if (typeof document !== 'undefined') {
        document.documentElement.dataset.theme = 'light';
        document.documentElement.style.colorScheme = 'light';
        document.body.style.backgroundColor = lightPalette.bg;
      }
    } else {
      void SystemUI.setBackgroundColorAsync(lightPalette.bg).catch(() => null);
    }
  }, []);

  const value = useMemo<ThemeContextValue>(() => LIGHT_THEME_VALUE, []);

  return (
    <ThemeContext.Provider value={value}>
      <StatusBar style="dark" />
      {children}
    </ThemeContext.Provider>
  );
}

export function useOptionalAppTheme(): ThemeContextValue | null {
  return useContext(ThemeContext);
}

export function useAppTheme(): ThemeContextValue {
  return useContext(ThemeContext) ?? LIGHT_THEME_VALUE;
}
