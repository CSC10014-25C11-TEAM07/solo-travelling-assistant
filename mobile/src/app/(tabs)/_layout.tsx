import { Tabs } from 'expo-router';
import type { ComponentProps } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppIcon } from '@/components/ui/AppIcon';
import { useAppTheme } from '@/theme/ThemeProvider';
import { fonts, radius, type AppIconName } from '@/theme/highland';

type TabBarProps = Parameters<NonNullable<ComponentProps<typeof Tabs>['tabBar']>>[0];

const TAB_META: Record<string, { label: string; icon: AppIconName }> = {
  index: { label: 'Khám phá', icon: 'compass' },
  explore: { label: 'Bản đồ', icon: 'map' },
  trip: { label: 'Chuyến đi', icon: 'suitcase' },
  assistant: { label: 'Trợ lý AI', icon: 'sparkle' },
  profile: { label: 'Đã lưu', icon: 'heart' },
};

function CommercialTabBar({ state, descriptors, emitter, navigateToTab }: TabBarProps) {
  const { theme } = useAppTheme();
  const insets = useSafeAreaInsets();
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
                  focused && { backgroundColor: theme.primarySoft },
                ]}
              >
                <AppIcon
                  name={meta.icon}
                  size={21}
                  color={focused ? theme.primary : theme.muted}
                  weight={focused ? 'fill' : 'regular'}
                />
              </View>
              <Text
                numberOfLines={1}
                style={[
                  styles.tabLabel,
                  {
                    color: focused ? theme.primary : theme.muted,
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
        sceneStyle: { backgroundColor: theme.bg },
      }}
    >
      <Tabs.Screen name="index" options={{ title: 'Khám phá' }} />
      <Tabs.Screen name="explore" options={{ title: 'Bản đồ' }} />
      <Tabs.Screen name="trip" options={{ title: 'Chuyến đi' }} />
      <Tabs.Screen name="assistant" options={{ title: 'Trợ lý AI' }} />
      <Tabs.Screen name="profile" options={{ title: 'Đã lưu' }} />
    </Tabs>
  );
}

const styles = StyleSheet.create({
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
    width: 48,
    height: 30,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabLabel: {
    fontSize: 10.5,
    letterSpacing: -0.1,
  },
});
