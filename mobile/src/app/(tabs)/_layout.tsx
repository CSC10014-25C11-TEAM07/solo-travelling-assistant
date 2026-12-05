import { Ionicons } from '@expo/vector-icons';
import { Tabs } from 'expo-router';
import { Platform, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAppTheme } from '@/theme/ThemeProvider';
import { radius } from '@/theme/highland';

export default function TabsLayout() {
  const { theme } = useAppTheme();
  const insets = useSafeAreaInsets();
  const bottomPad = Math.max(insets.bottom, Platform.OS === 'web' ? 8 : 10);

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        sceneStyle: { backgroundColor: theme.bg },
        tabBarActiveTintColor: theme.pine,
        tabBarInactiveTintColor: theme.muted,
        tabBarLabelStyle: {
          fontSize: 11,
          fontWeight: '700',
          marginTop: 2,
          marginBottom: Platform.OS === 'web' ? 2 : 0,
        },
        tabBarStyle: {
          backgroundColor: theme.surface,
          borderTopColor: theme.border,
          borderTopWidth: 1,
          height: 58 + bottomPad,
          paddingTop: 6,
          paddingBottom: bottomPad,
          ...(Platform.OS === 'web'
            ? {
                boxShadow: theme.isDark
                  ? '0 -4px 20px rgba(0, 0, 0, 0.35)'
                  : '0 -4px 18px rgba(10, 36, 33, 0.06)',
              }
            : {
                shadowColor: theme.shadow,
                shadowOpacity: theme.isDark ? 0.32 : 0.06,
                shadowRadius: 12,
                shadowOffset: { width: 0, height: -3 },
                elevation: 8,
              }),
        },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: 'Trang chủ',
          tabBarIcon: ({ color, focused }) => (
            <Ionicons
              name={focused ? 'compass' : 'compass-outline'}
              size={22}
              color={typeof color === 'string' ? color : theme.pine}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="explore"
        options={{
          title: 'Khám phá',
          tabBarIcon: ({ color, focused }) => (
            <Ionicons
              name={focused ? 'search' : 'search-outline'}
              size={22}
              color={typeof color === 'string' ? color : theme.pine}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="assistant"
        options={{
          title: 'Trợ lý AI',
          tabBarActiveTintColor: theme.accent,
          tabBarIcon: ({ focused }) => (
            <View
              style={{
                width: 46,
                height: 32,
                borderRadius: radius.pill,
                backgroundColor: focused ? theme.accent : theme.accentSoft,
                borderWidth: 1,
                borderColor: focused ? theme.accent : theme.accentBorder,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Ionicons
                name={focused ? 'sparkles' : 'sparkles-outline'}
                size={18}
                color={focused ? theme.onAccent : theme.accentDark}
              />
            </View>
          ),
        }}
      />
      <Tabs.Screen
        name="trip"
        options={{
          title: 'Hành trình',
          tabBarIcon: ({ color, focused }) => (
            <Ionicons
              name={focused ? 'map' : 'map-outline'}
              size={22}
              color={typeof color === 'string' ? color : theme.pine}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="profile"
        options={{
          title: 'Hồ sơ',
          tabBarIcon: ({ color, focused }) => (
            <Ionicons
              name={focused ? 'person' : 'person-outline'}
              size={22}
              color={typeof color === 'string' ? color : theme.pine}
            />
          ),
        }}
      />
    </Tabs>
  );
}
