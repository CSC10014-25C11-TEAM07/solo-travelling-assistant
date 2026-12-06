import { Tabs } from 'expo-router';
import type { ComponentProps } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { LiquidGlassCard, LiquidGlassPressable } from '@/components/glass/LiquidGlass';
import { AppIcon } from '@/components/ui/AppIcon';
import { useAppTheme } from '@/theme/ThemeProvider';
import { fonts, radius, type AppIconName } from '@/theme/highland';

type TabBarProps = Parameters<NonNullable<ComponentProps<typeof Tabs>['tabBar']>>[0];

const TAB_META: Record<string, { label: string; icon: AppIconName; isCenterAi?: boolean }> = {
  index: { label: 'Trang chủ', icon: 'compass' },
  explore: { label: 'Khám phá', icon: 'search' },
  assistant: { label: 'Trợ lý AI', icon: 'sparkle', isCenterAi: true },
  trip: { label: 'Hành trình', icon: 'map' },
  profile: { label: 'Hồ sơ', icon: 'user' },
};

function FloatingLiquidGlassDock({ state, descriptors, emitter, navigateToTab }: TabBarProps) {
  const { theme } = useAppTheme();
  const insets = useSafeAreaInsets();
  const bottomOffset = Math.max(insets.bottom, Platform.OS === 'web' ? 12 : 10);

  return (
    <View
      pointerEvents="box-none"
      style={[styles.dockHost, { paddingBottom: bottomOffset }]}
    >
      <LiquidGlassCard
        variant="clear"
        borderRadius={radius.pill}
        style={styles.dockOuter}
        contentStyle={styles.dockRow}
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

          if (meta.isCenterAi) {
            return (
              <LiquidGlassPressable
                key={route.key}
                onPress={onPress}
                accessibilityRole="tab"
                accessibilityState={{ selected: focused }}
                accessibilityLabel={options?.tabBarAccessibilityLabel ?? meta.label}
                style={styles.tabItemWrap}
              >
                <View
                  style={[
                    styles.aiOrb,
                    {
                      backgroundColor: focused ? theme.accent : theme.accentSoft,
                      borderColor: focused ? theme.accent : theme.accentBorder,
                    },
                  ]}
                >
                  <AppIcon
                    name="sparkle"
                    size={19}
                    color={focused ? theme.onAccent : theme.accentDark}
                    weight={focused ? 'fill' : 'duotone'}
                  />
                </View>
                <Text
                  numberOfLines={1}
                  style={[
                    styles.tabLabel,
                    {
                      color: focused ? theme.accent : theme.muted,
                      fontFamily: focused ? fonts.sansBold : fonts.sansSemiBold,
                    },
                  ]}
                >
                  {meta.label}
                </Text>
              </LiquidGlassPressable>
            );
          }

          return (
            <LiquidGlassPressable
              key={route.key}
              onPress={onPress}
              accessibilityRole="tab"
              accessibilityState={{ selected: focused }}
              accessibilityLabel={options?.tabBarAccessibilityLabel ?? meta.label}
              style={styles.tabItemWrap}
            >
              <View
                style={[
                  styles.activePill,
                  focused && {
                    backgroundColor: theme.pineSoft,
                    borderColor: theme.pineBorder,
                    borderWidth: 1,
                  },
                ]}
              >
                <AppIcon
                  name={meta.icon}
                  size={20}
                  color={focused ? theme.pine : theme.muted}
                  weight={focused ? 'duotone' : 'regular'}
                />
              </View>
              <Text
                numberOfLines={1}
                style={[
                  styles.tabLabel,
                  {
                    color: focused ? theme.pine : theme.muted,
                    fontFamily: focused ? fonts.sansBold : fonts.sansMedium,
                  },
                ]}
              >
                {meta.label}
              </Text>
            </LiquidGlassPressable>
          );
        })}
      </LiquidGlassCard>
    </View>
  );
}

export default function TabsLayout() {
  const { theme } = useAppTheme();

  return (
    <Tabs
      tabBar={props => <FloatingLiquidGlassDock {...props} />}
      screenOptions={{
        headerShown: false,
        sceneStyle: { backgroundColor: theme.bg },
      }}
    >
      <Tabs.Screen name="index" options={{ title: 'Trang chủ' }} />
      <Tabs.Screen name="explore" options={{ title: 'Khám phá' }} />
      <Tabs.Screen name="assistant" options={{ title: 'Trợ lý AI' }} />
      <Tabs.Screen name="trip" options={{ title: 'Hành trình' }} />
      <Tabs.Screen name="profile" options={{ title: 'Hồ sơ' }} />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  dockHost: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: 14,
    alignItems: 'center',
  },
  dockOuter: {
    width: '100%',
    maxWidth: 540,
  },
  dockRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 8,
    paddingVertical: 7,
    gap: 2,
  },
  tabItemWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 48,
    gap: 2,
  },
  activePill: {
    width: 44,
    height: 30,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  aiOrb: {
    width: 46,
    height: 32,
    borderRadius: radius.pill,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabLabel: {
    fontSize: 10.5,
    letterSpacing: -0.1,
  },
});
