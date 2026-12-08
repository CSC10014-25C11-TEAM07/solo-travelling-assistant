import { type ReactNode } from 'react';
import {
  ActivityIndicator,
  Platform,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import {
  LiquidGlassPressable,
  glassShadow,
} from '@/components/glass/LiquidGlass';
import { AppIcon } from '@/components/ui/AppIcon';
import { useAppTheme } from '@/theme/ThemeProvider';
import {
  fonts,
  mapWeatherIconName,
  radius,
  spacing,
  type AppIconName,
  type AppPalette,
} from '@/theme/highland';

export type { AppIconName };

export function cardShadow(theme: AppPalette): ViewStyle {
  return glassShadow(theme, 'surface');
}

/**
 * Dark mode is disabled; theme switchers are intentionally rendered as no-ops.
 */
export function ThemeToggleButton(_props: {
  variant?: 'surface' | 'hero';
  compact?: boolean;
}) {
  return null;
}

/**
 * Dark mode is disabled; theme mode control is intentionally rendered as a no-op.
 */
export function ThemeModeSegmentedControl() {
  return null;
}

/**
 * Tinted glass icon container using Phosphor duotone icons.
 */
export function IconBadge({
  name,
  color,
  bg,
  size = 'md',
}: {
  name: AppIconName;
  color: string;
  bg: string;
  size?: 'sm' | 'md' | 'lg';
}) {
  const box = size === 'sm' ? 32 : size === 'lg' ? 48 : 40;
  const r = size === 'sm' ? 10 : size === 'lg' ? 16 : 13;
  const iSize = size === 'sm' ? 16 : size === 'lg' ? 23 : 20;

  return (
    <View
      style={{
        width: box,
        height: box,
        borderRadius: r,
        backgroundColor: bg,
        alignItems: 'center',
        justifyContent: 'center',
      }}
      accessibilityElementsHidden
      importantForAccessibility="no"
    >
      <AppIcon name={name} size={iSize} color={color} weight="duotone" />
    </View>
  );
}

/**
 * Semantic pill with Phosphor icon and AA-checked foreground/background pairing.
 */
export function BadgePill({
  icon,
  label,
  color,
  bg,
  borderColor,
  mono = false,
}: {
  icon?: AppIconName;
  label: string;
  color: string;
  bg: string;
  borderColor?: string;
  mono?: boolean;
}) {
  return (
    <View
      style={[
        styles.pill,
        {
          backgroundColor: bg,
          borderColor: borderColor ?? 'transparent',
          borderWidth: borderColor ? 1 : 0,
        },
      ]}
    >
      {icon ? <AppIcon name={icon} size={13} color={color} weight="duotone" /> : null}
      <Text
        style={[
          styles.pillText,
          { color, fontFamily: mono ? fonts.monoBold : fonts.sansBold },
          mono && { fontVariant: ['tabular-nums'] },
        ]}
      >
        {label}
      </Text>
    </View>
  );
}

/**
 * Joyful animated "Làm mới" (Refresh / Shuffle suggestions) Liquid Glass pill button.
 */
export function RefreshPillButton({
  label = 'Làm mới',
  onPress,
  compact = false,
}: {
  label?: string;
  onPress: () => void;
  compact?: boolean;
}) {
  const { theme } = useAppTheme();
  const reducedMotion = useReducedMotion();
  const spin = useSharedValue(0);

  const iconAnim = useAnimatedStyle(() => ({
    transform: [{ rotate: `${spin.value}deg` }],
  }));

  function handleTap() {
    if (!reducedMotion) {
      spin.set(withTiming(spin.get() + 360, { duration: 420 }));
    }
    onPress();
  }

  return (
    <LiquidGlassPressable
      onPress={handleTap}
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={4}
    >
      <View
        style={[
          styles.refreshBtn,
          compact && styles.refreshBtnCompact,
          {
            backgroundColor: theme.pineSoft,
            borderColor: theme.pineBorder,
          },
        ]}
      >
        <Animated.View style={iconAnim}>
          <AppIcon name="refresh" size={14} color={theme.pine} weight="bold" />
        </Animated.View>
        <Text style={[styles.refreshText, { color: theme.pine }]}>{label}</Text>
      </View>
    </LiquidGlassPressable>
  );
}

/**
 * Editorial section header with Phosphor duotone icon & optional right action.
 */
export function SectionHeader({
  icon,
  iconColor,
  iconBg,
  title,
  subtitle,
  serif = false,
  right,
}: {
  icon?: AppIconName;
  iconColor?: string;
  iconBg?: string;
  title: string;
  subtitle?: string;
  serif?: boolean;
  right?: ReactNode;
}) {
  const { theme } = useAppTheme();
  return (
    <View style={styles.sectionHeaderRow}>
      <View style={styles.sectionHeaderLeft}>
        {icon ? (
          <IconBadge
            name={icon}
            color={iconColor ?? theme.pine}
            bg={iconBg ?? theme.pineSoft}
            size="sm"
          />
        ) : null}
        <View style={{ flex: 1, gap: 2 }}>
          <Text
            accessibilityRole="header"
            style={[
              styles.sectionTitle,
              {
                color: theme.ink,
                fontFamily: serif ? fonts.serifBold : fonts.sansBold,
              },
              serif && { fontSize: 19, letterSpacing: -0.3 },
            ]}
          >
            {title}
          </Text>
          {subtitle ? (
            <Text style={[styles.sectionSub, { color: theme.muted }]}>{subtitle}</Text>
          ) : null}
        </View>
      </View>
      {right}
    </View>
  );
}

/**
 * Tactile 48pt button with UI-thread spring press, specular highlight bevel & Phosphor icon.
 */
export function ActionButton({
  label,
  icon,
  variant = 'primary',
  loading = false,
  disabled = false,
  onPress,
  style,
}: {
  label: string;
  icon?: AppIconName;
  variant?: 'primary' | 'accent' | 'secondary' | 'danger' | 'heroPrimary' | 'heroSecondary';
  loading?: boolean;
  disabled?: boolean;
  onPress: () => void;
  style?: StyleProp<ViewStyle>;
}) {
  const { theme } = useAppTheme();

  let bg = theme.pine;
  let fg = theme.onPine;
  let borderTop = 'rgba(255, 255, 255, 0.28)';
  let border = 'transparent';

  if (variant === 'accent') {
    bg = theme.accent;
    fg = theme.onAccent;
    borderTop = 'rgba(255, 255, 255, 0.34)';
  } else if (variant === 'secondary') {
    bg = theme.glassSurface;
    fg = theme.ink;
    border = theme.border;
    borderTop = theme.glassRimTop;
  } else if (variant === 'danger') {
    bg = theme.dangerSoft;
    fg = theme.danger;
    border = theme.dangerBorder;
    borderTop = theme.dangerBorder;
  } else if (variant === 'heroPrimary') {
    bg = theme.heroPrimaryBtnBg;
    fg = theme.heroPrimaryBtnText;
    borderTop = 'rgba(255, 255, 255, 0.92)';
  } else if (variant === 'heroSecondary') {
    bg = theme.heroSecondaryBtnBg;
    fg = theme.heroSecondaryBtnText;
    border = theme.heroBorder;
    borderTop = theme.heroBorder;
  }

  const isDisabled = disabled || loading;

  return (
    <LiquidGlassPressable
      disabled={isDisabled}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: isDisabled, busy: loading }}
      style={[
        styles.actionBtn,
        {
          backgroundColor: bg,
          borderColor: border === 'transparent' ? bg : border,
          borderTopColor: borderTop,
          borderWidth: 1,
          opacity: isDisabled ? 0.52 : 1,
        },
        Platform.OS === 'web' &&
          variant === 'secondary' &&
          ({
            backdropFilter: 'blur(12px) saturate(140%)',
            WebkitBackdropFilter: 'blur(12px) saturate(140%)',
          } as ViewStyle),
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={fg} size="small" />
      ) : icon ? (
        <AppIcon name={icon} size={18} color={fg} weight="duotone" />
      ) : null}
      <Text style={[styles.actionBtnText, { color: fg }]} numberOfLines={1}>
        {label}
      </Text>
    </LiquidGlassPressable>
  );
}

/**
 * Vector Phosphor weather icon mapped from Open-Meteo icon string & rain probability.
 */
export function WeatherConditionIcon({
  rawIcon,
  rainProbPct,
  size = 24,
}: {
  rawIcon?: string;
  rainProbPct?: number;
  size?: number;
}) {
  const { theme } = useAppTheme();
  const iconName = mapWeatherIconName(rawIcon, rainProbPct);
  const color =
    iconName === 'storm' || (rainProbPct ?? 0) >= 60
      ? theme.danger
      : iconName === 'rain'
        ? theme.coolAccent
        : iconName === 'sun' || iconName === 'cloudSun'
          ? theme.warning
          : theme.muted;

  return <AppIcon name={iconName} size={size} color={color} weight="duotone" />;
}

const styles = StyleSheet.create({
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.pill,
  },
  pillText: {
    fontSize: 11,
  },
  refreshBtn: {
    minHeight: 36,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: radius.pill,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  refreshBtnCompact: {
    minHeight: 32,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  refreshText: {
    fontSize: 12,
    fontFamily: fonts.sansBold,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.xs,
  },
  sectionHeaderLeft: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  sectionTitle: {
    fontSize: 16,
    letterSpacing: -0.2,
  },
  sectionSub: {
    fontSize: 12,
    lineHeight: 17,
    fontFamily: fonts.sans,
  },
  actionBtn: {
    minHeight: 48,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  actionBtnText: {
    fontSize: 14,
    fontFamily: fonts.sansBold,
    letterSpacing: -0.1,
  },
});
