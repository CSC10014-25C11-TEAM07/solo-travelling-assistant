import { Tabs } from 'expo-router';
import { type ComponentProps, useEffect, useState } from 'react';
import { Keyboard, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppIcon } from '@/components/ui/AppIcon';
import { useDesktopLayout } from '@/hooks/use-desktop-layout';
import { useAppTheme } from '@/theme/ThemeProvider';
import { fonts, type AppIconName } from '@/theme/highland';
import {
  DESKTOP_FLOATING_DOCK_BOTTOM,
  DESKTOP_FLOATING_DOCK_HEIGHT,
} from '@/utils/responsive';

type TabBarProps = Parameters<NonNullable<ComponentProps<typeof Tabs>['tabBar']>>[0];

const TAB_META: Record<string, { label: string; icon: AppIconName }> = {
  index: { label: 'Khám phá', icon: 'compass' },
  explore: { label: 'Bản đồ', icon: 'map' },
  trip: { label: 'Chuyến đi', icon: 'suitcase' },
  assistant: { label: 'Trợ lý AI', icon: 'sparkle' },
  profile: { label: 'Hồ Sơ', icon: 'user' },
};

function CommercialTabBar({ state, descriptors, emitter, navigateToTab }: TabBarProps) {
  const { theme } = useAppTheme();
  const insets = useSafeAreaInsets();
  const { isDesktop } = useDesktopLayout();
  const [keyboardVisible, setKeyboardVisible] = useState(false);

  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined' || typeof document === 'undefined') return;
    const resetHiddenScrollTraps = () => {
      try {
        window.scrollTo(0, 0);
        document.documentElement.scrollTop = 0;
        document.body.scrollTop = 0;
        const root = document.getElementById('root');
        if (root) {
          root.scrollTop = 0;
          root.querySelectorAll<HTMLElement>('*').forEach(el => {
            if (el.scrollTop !== 0) {
              const ov = window.getComputedStyle(el).overflowY;
              if (ov === 'hidden' || ov === 'clip') {
                el.scrollTop = 0;
              }
            }
          });
        }
      } catch {
        // ignore
      }
    };
    resetHiddenScrollTraps();
    const raf = window.requestAnimationFrame(resetHiddenScrollTraps);
    return () => window.cancelAnimationFrame(raf);
  }, [state.index]);

  useEffect(() => {
    if (Platform.OS === 'web') return;
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const showSub = Keyboard.addListener(showEvent, () => setKeyboardVisible(true));
    const hideSub = Keyboard.addListener(hideEvent, () => setKeyboardVisible(false));
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  if (keyboardVisible) {
    return null;
  }

  // Compact flat floating dock on desktop web viewports
  if (isDesktop) {
    return (
      <View pointerEvents="box-none" style={styles.desktopDockHost}>
        <View
          accessibilityRole="tablist"
          style={[
            styles.desktopDockPill,
            {
              backgroundColor: theme.surface,
              borderColor: theme.borderStrong,
            },
          ]}
        >
          {state.routes.map((route, index) => {
            const meta = TAB_META[route.name] ?? { label: route.name, icon: 'compass' as AppIconName };
            const focused = state.index === index;
            const options = descriptors[route.key]?.options;

            const onPress = () => {
              const event = emitter.emit({
                type: 'tabPress',
                target: route.key,
                canPreventDefault: true,
              });
              if (!focused && !event.defaultPrevented) {
                navigateToTab(route.key);
              }
            };

            return (
              <Pressable
                key={route.key}
                onPress={onPress}
                accessibilityRole="tab"
                accessibilityState={{ selected: focused }}
                accessibilityLabel={options?.tabBarAccessibilityLabel ?? meta.label}
                style={({ pressed, hovered }) => [
                  styles.desktopTabBtn,
                  focused
                    ? { backgroundColor: theme.paletteNavy }
                    : hovered
                      ? { backgroundColor: theme.paletteIce }
                      : null,
                  pressed && { opacity: 0.86 },
                ]}
              >
                <AppIcon
                  name={meta.icon}
                  size={15}
                  color={focused ? '#FFFFFF' : theme.paletteSteel}
                  weight="fill"
                />
                <Text
                  numberOfLines={1}
                  style={[
                    styles.desktopTabLabel,
                    {
                      color: focused ? '#FFFFFF' : theme.inkSecondary,
                      fontFamily: focused ? fonts.sansBold : fonts.sansSemiBold,
                    },
                  ]}
                >
                  {meta.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>
    );
  }

  const bottomPad = Math.max(insets.bottom, Platform.OS === 'web' ? 8 : 6);

  return (
    <View
      style={[
        styles.barOuter,
        {
          backgroundColor: theme.surface,
          borderTopColor: theme.border,
          paddingBottom: bottomPad,
        },
      ]}
    >
      <View style={styles.barInner}>
        {state.routes.map((route, index) => {
          const meta = TAB_META[route.name] ?? { label: route.name, icon: 'compass' as AppIconName };
          const focused = state.index === index;
          const options = descriptors[route.key]?.options;

          const onPress = () => {
            const event = emitter.emit({
              type: 'tabPress',
              target: route.key,
              canPreventDefault: true,
            });
            if (!focused && !event.defaultPrevented) {
              navigateToTab(route.key);
            }
          };

          return (
            <Pressable
              key={route.key}
              onPress={onPress}
              accessibilityRole="tab"
              accessibilityState={{ selected: focused }}
              accessibilityLabel={options?.tabBarAccessibilityLabel ?? meta.label}
              style={styles.tabItem}
            >
              <View
                style={[
                  styles.iconPill,
                  focused && { backgroundColor: theme.paletteMist },
                ]}
              >
                <AppIcon
                  name={meta.icon}
                  size={20}
                  color={focused ? theme.paletteNavy : theme.paletteAzure}
                  weight="fill"
                />
              </View>
              <Text
                numberOfLines={1}
                style={[
                  styles.tabLabel,
                  {
                    color: focused ? theme.paletteNavy : theme.muted,
                    fontFamily: focused ? fonts.sansBold : fonts.sansMedium,
                  },
                ]}
              >
                {meta.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

export default function TabsLayout() {
  const { theme } = useAppTheme();

  return (
    <Tabs
      tabBar={props => <CommercialTabBar {...props} />}
      screenOptions={{
        headerShown: false,
        sceneStyle: { backgroundColor: theme.bg, overflow: 'hidden' },
      }}
    >
      <Tabs.Screen name="index" options={{ title: 'Khám phá' }} />
      <Tabs.Screen name="explore" options={{ title: 'Bản đồ' }} />
      <Tabs.Screen name="trip" options={{ title: 'Chuyến đi' }} />
      <Tabs.Screen name="assistant" options={{ title: 'Trợ lý AI' }} />
      <Tabs.Screen name="profile" options={{ title: 'Hồ Sơ' }} />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  // Compact Desktop Floating Toolbar
  desktopDockHost: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: DESKTOP_FLOATING_DOCK_BOTTOM,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 50,
  },
  desktopDockPill: {
    flexDirection: 'row',
    alignItems: 'center',
    height: DESKTOP_FLOATING_DOCK_HEIGHT,
    paddingHorizontal: 4,
    gap: 3,
    borderRadius: 12,
    borderWidth: 1.5,
  },
  desktopTabBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    height: 34,
    paddingHorizontal: 12,
    borderRadius: 8,
    gap: 6,
    ...(Platform.OS === 'web'
      ? ({
          transition: 'background-color 140ms ease, color 140ms ease',
        } as Record<string, unknown>)
      : null),
  },
  desktopTabLabel: {
    fontSize: 12,
    lineHeight: 16,
    letterSpacing: -0.1,
    includeFontPadding: false,
  },

  // Mobile Docked Bottom Bar
  barOuter: {
    borderTopWidth: 1,
    paddingTop: 6,
    alignItems: 'center',
  },
  barInner: {
    width: '100%',
    maxWidth: 680,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    paddingHorizontal: 6,
  },
  tabItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 50,
    gap: 2,
  },
  iconPill: {
    width: 44,
    height: 28,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabLabel: {
    fontSize: 10.5,
    letterSpacing: -0.1,
    includeFontPadding: false,
  },
});
