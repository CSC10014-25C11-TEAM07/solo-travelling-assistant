/**
 * Below are the colors that are used in the app. The colors are defined in the light and dark mode.
 * There are many other ways to style your app. For example, [Nativewind](https://www.nativewind.dev/), [Tamagui](https://tamagui.dev/), [unistyles](https://unistyl.es/), etc.
 */

import '@/global.css';

import { Platform } from 'react-native';

export const Colors = {
  light: {
    text: '#072549',
    background: '#EFF3FF',
    backgroundElement: '#C6DBEF',
    backgroundSelected: '#9ECAE1',
    textSecondary: '#335375',
  },
  dark: {
    text: '#072549',
    background: '#EFF3FF',
    backgroundElement: '#C6DBEF',
    backgroundSelected: '#9ECAE1',
    textSecondary: '#335375',
  },
} as const;

export type ThemeColor = keyof typeof Colors.light & keyof typeof Colors.dark;

export const Fonts = Platform.select({
  ios: {
    sans: 'BeVietnamPro_400Regular',
    serif: 'BeVietnamPro_600SemiBold',
    rounded: 'BeVietnamPro_500Medium',
    mono: 'BeVietnamPro_500Medium',
  },
  default: {
    sans: 'BeVietnamPro_400Regular',
    serif: 'BeVietnamPro_600SemiBold',
    rounded: 'BeVietnamPro_500Medium',
    mono: 'BeVietnamPro_500Medium',
  },
  web: {
    sans: 'var(--font-display)',
    serif: 'var(--font-display)',
    rounded: 'var(--font-display)',
    mono: 'var(--font-display)',
  },
});

export const Spacing = {
  half: 2,
  one: 4,
  two: 8,
  three: 16,
  four: 24,
  five: 32,
  six: 64,
} as const;

export const BottomTabInset = Platform.select({ ios: 50, android: 80 }) ?? 0;
export const MaxContentWidth = 800;
