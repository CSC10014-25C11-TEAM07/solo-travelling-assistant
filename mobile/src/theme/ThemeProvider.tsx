import * as SecureStore from 'expo-secure-store';
import { StatusBar } from 'expo-status-bar';
import * as SystemUI from 'expo-system-ui';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { Platform, useColorScheme as useSystemColorScheme } from 'react-native';

import {
  getPalette,
  resolveThemeScheme,
  type AppPalette,
  type ResolvedScheme,
  type ThemeMode,
} from './tokens';

const STORAGE_KEY = 'sta_theme_mode_v1';

async function readStoredMode(): Promise<ThemeMode | null> {
  try {
    const raw =
      Platform.OS === 'web'
        ? typeof localStorage === 'undefined'
          ? null
          : localStorage.getItem(STORAGE_KEY)
        : await SecureStore.getItemAsync(STORAGE_KEY);
    if (raw === 'light' || raw === 'dark' || raw === 'system') {
      return raw;
    }
    return null;
  } catch {
    return null;
  }
}

async function writeStoredMode(mode: ThemeMode): Promise<void> {
  try {
    if (Platform.OS === 'web') {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(STORAGE_KEY, mode);
      }
    } else {
      await SecureStore.setItemAsync(STORAGE_KEY, mode);
    }
  } catch {
    // ignore persistence errors on restricted storage environments
  }
}

export type ThemeContextValue = {
  mode: ThemeMode;
  scheme: ResolvedScheme;
  isDark: boolean;
  theme: AppPalette;
  ready: boolean;
  setMode: (mode: ThemeMode) => void;
  toggleTheme: () => void;
};

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const systemScheme = useSystemColorScheme();
  const [mode, setModeState] = useState<ThemeMode>('system');
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let active = true;
    readStoredMode()
      .then(saved => {
        if (active && saved) {
          setModeState(saved);
        }
      })
      .finally(() => {
        if (active) setReady(true);
      });
    return () => {
      active = false;
    };
  }, []);

  const scheme = resolveThemeScheme(mode, systemScheme);
  const theme = useMemo(() => getPalette(scheme), [scheme]);

  const setMode = useCallback((next: ThemeMode) => {
    setModeState(next);
    void writeStoredMode(next);
  }, []);

  const toggleTheme = useCallback(() => {
    const next: ThemeMode = scheme === 'dark' ? 'light' : 'dark';
    setModeState(next);
    void writeStoredMode(next);
  }, [scheme]);

  useEffect(() => {
    if (Platform.OS === 'web') {
      if (typeof document !== 'undefined') {
        document.documentElement.dataset.theme = scheme;
        document.documentElement.style.colorScheme = scheme;
        document.body.style.backgroundColor = theme.bg;
      }
    } else {
      void SystemUI.setBackgroundColorAsync(theme.bg).catch(() => null);
    }
  }, [scheme, theme.bg]);

  const value = useMemo<ThemeContextValue>(
    () => ({
      mode,
      scheme,
      isDark: scheme === 'dark',
      theme,
      ready,
      setMode,
      toggleTheme,
    }),
    [mode, scheme, theme, ready, setMode, toggleTheme]
  );

  return (
    <ThemeContext.Provider value={value}>
      <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />
      {children}
    </ThemeContext.Provider>
  );
}

export function useOptionalAppTheme(): ThemeContextValue | null {
  return useContext(ThemeContext);
}

export function useAppTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  const systemScheme = useSystemColorScheme();
  if (ctx) return ctx;
  const fallbackScheme = resolveThemeScheme('system', systemScheme);
  return {
    mode: 'system',
    scheme: fallbackScheme,
    isDark: fallbackScheme === 'dark',
    theme: getPalette(fallbackScheme),
    ready: true,
    setMode: () => {},
    toggleTheme: () => {},
  };
}
