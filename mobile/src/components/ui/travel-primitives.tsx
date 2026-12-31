import { useEffect, useState, type ReactNode } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import Animated, {
  Easing,
  FadeInUp,
  FadeOutUp,
  cancelAnimation,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';

import { AppIcon } from '@/components/ui/AppIcon';
import { useAppTheme } from '@/theme/ThemeProvider';
import {
  fonts,
  mapWeatherIconName,
  spacing,
  surfaceMetrics,
  type AppIconName,
  type AppPalette,
} from '@/theme/highland';
import { FLAT_CONTROL_METRICS } from '@/utils/icon-style';

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

export type { AppIconName };

export function cardShadow(_theme: AppPalette): ViewStyle {
  return {};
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
 * Flat solid-tint icon container with crisp single-weight Phosphor icon.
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
  const box = size === 'sm' ? surfaceMetrics.iconBoxSize : size === 'lg' ? 44 : 38;
  const r = size === 'sm' ? surfaceMetrics.iconBoxRadius : size === 'lg' ? 12 : 10;
  const iSize = size === 'sm' ? 16 : size === 'lg' ? 22 : 18;

  return (
    <View
      style={{
        width: box,
        height: box,
        borderRadius: r,
        backgroundColor: bg,
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 0,
      }}
      accessibilityElementsHidden
      importantForAccessibility="no"
    >
      <AppIcon name={name} size={iSize} color={color} weight="fill" />
    </View>
  );
}

/**
 * Semantic flat badge pill with Phosphor icon and AA-checked foreground/background pairing.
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
      {icon ? <AppIcon name={icon} size={13} color={color} weight="fill" /> : null}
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
 * Clean flat "Làm mới" (Refresh / Shuffle suggestions) button with subtle icon spin.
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
    <Pressable
      onPress={handleTap}
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={4}
      style={({ pressed }) => [
        styles.refreshBtn,
        compact && styles.refreshBtnCompact,
        {
          backgroundColor: theme.pineSoft,
          borderColor: theme.pineBorder,
          opacity: pressed ? 0.8 : 1,
        },
      ]}
    >
      <Animated.View style={iconAnim}>
        <AppIcon name="refresh" size={14} color={theme.pine} weight="bold" />
      </Animated.View>
      <Text style={[styles.refreshText, { color: theme.pine }]}>{label}</Text>
    </Pressable>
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
 * Crisp flat-style 44pt CTA button with tactile spring feedback & automatic async loading shimmer.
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
  onPress: () => void | Promise<unknown>;
  style?: StyleProp<ViewStyle>;
}) {
  const { theme } = useAppTheme();
  const reducedMotion = useReducedMotion();
  const [autoBusy, setAutoBusy] = useState(false);
  const scale = useSharedValue(1);
  const pulse = useSharedValue(1);

  let bg = theme.pine;
  let fg = theme.onPine;
  let border = theme.pine;

  if (variant === 'accent') {
    bg = theme.accent;
    fg = theme.onAccent;
    border = theme.accent;
  } else if (variant === 'secondary') {
    bg = theme.surface;
    fg = theme.ink;
    border = theme.borderStrong;
  } else if (variant === 'danger') {
    bg = theme.dangerSoft;
    fg = theme.danger;
    border = theme.dangerBorder;
  } else if (variant === 'heroPrimary') {
    bg = theme.heroPrimaryBtnBg;
    fg = theme.heroPrimaryBtnText;
    border = theme.heroPrimaryBtnBg;
  } else if (variant === 'heroSecondary') {
    bg = theme.heroSecondaryBtnBg;
    fg = theme.heroSecondaryBtnText;
    border = theme.heroBorder;
  }

  const isLoading = loading || autoBusy;
  const isDisabled = disabled || isLoading;

  useEffect(() => {
    if (isLoading && !reducedMotion) {
      pulse.set(
        withRepeat(
          withSequence(
            withTiming(0.76, { duration: 520, easing: Easing.inOut(Easing.quad) }),
            withTiming(1, { duration: 520, easing: Easing.inOut(Easing.quad) })
          ),
          -1,
          false
        )
      );
    } else {
      cancelAnimation(pulse);
      pulse.set(1);
    }
  }, [isLoading, reducedMotion, pulse]);

  const animStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
    opacity: isLoading ? pulse.value : disabled ? 0.5 : 1,
  }));

  function handlePressIn() {
    if (reducedMotion || isDisabled) return;
    scale.set(withTiming(0.965, { duration: 90, easing: Easing.out(Easing.quad) }));
  }

  function handlePressOut() {
    if (reducedMotion) return;
    scale.set(withSpring(1, { damping: 17, stiffness: 280 }));
  }

  function handlePress() {
    if (isDisabled) return;
    const maybePromise = onPress();
    if (maybePromise && typeof (maybePromise as Promise<unknown>).then === 'function') {
      setAutoBusy(true);
      void (maybePromise as Promise<unknown>).finally(() => {
        setAutoBusy(false);
      });
    }
  }

  return (
    <AnimatedPressable
      disabled={isDisabled}
      onPress={handlePress}
      onPressIn={handlePressIn}
      onPressOut={handlePressOut}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: isDisabled, busy: isLoading }}
      style={[
        styles.actionBtn,
        {
          backgroundColor: bg,
          borderColor: border,
          borderWidth: 1,
        },
        style,
        animStyle,
      ]}
    >
      {isLoading ? (
        <ActivityIndicator color={fg} size="small" />
      ) : icon ? (
        <AppIcon name={icon} size={16} color={fg} weight="fill" />
      ) : null}
      <Text style={[styles.actionBtnText, { color: fg }]} numberOfLines={1}>
        {label}
      </Text>
    </AnimatedPressable>
  );
}

/**
 * Unified flat toast banner with smooth slide-fade enter/exit.
 */
export function ToastBanner({
  message,
  tone = 'success',
  style,
}: {
  message: string;
  tone?: 'success' | 'info' | 'danger';
  style?: StyleProp<ViewStyle>;
}) {
  const { theme } = useAppTheme();
  const bg =
    tone === 'danger' ? theme.dangerSoft : tone === 'info' ? theme.primarySoft : theme.successSoft;
  const border =
    tone === 'danger'
      ? theme.dangerBorder
      : tone === 'info'
        ? theme.primaryBorder
        : theme.successBorder;
  const fg =
    tone === 'danger' ? theme.danger : tone === 'info' ? theme.primary : theme.success;
  const icon: AppIconName =
    tone === 'danger' ? 'warning' : tone === 'info' ? 'info' : 'checkCircle';

  return (
    <Animated.View
      entering={FadeInUp.duration(200)}
      exiting={FadeOutUp.duration(160)}
      accessibilityRole="alert"
      style={[
        styles.toastBanner,
        { backgroundColor: bg, borderColor: border },
        style,
      ]}
    >
      <AppIcon name={icon} size={16} color={fg} weight="fill" />
      <Text style={[styles.toastBannerText, { color: fg }]}>{message}</Text>
    </Animated.View>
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
        ? theme.paletteSteel
        : iconName === 'sun' || iconName === 'cloudSun'
          ? theme.warning
          : theme.paletteAzure;

  return <AppIcon name={iconName} size={size} color={color} weight="fill" />;
}

const styles = StyleSheet.create({
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: FLAT_CONTROL_METRICS.radiusCompact,
  },
  pillText: {
    fontSize: 11,
    includeFontPadding: false,
  },
  refreshBtn: {
    height: 34,
    paddingHorizontal: 11,
    borderRadius: FLAT_CONTROL_METRICS.radiusCompact,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  refreshBtnCompact: {
    height: 30,
    paddingHorizontal: 9,
  },
  refreshText: {
    fontSize: 12,
    fontFamily: fonts.sansBold,
    includeFontPadding: false,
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
    fontSize: surfaceMetrics.sectionTitleSize,
    lineHeight: surfaceMetrics.sectionTitleLineHeight,
    letterSpacing: -0.25,
  },
  sectionSub: {
    fontSize: 12.5,
    lineHeight: 20,
    fontFamily: fonts.sans,
  },
  toastBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 13,
    paddingVertical: 11,
    borderRadius: surfaceMetrics.toastRadius,
    borderWidth: 1,
  },
  toastBannerText: {
    flex: 1,
    fontSize: 12.5,
    lineHeight: 18,
    fontFamily: fonts.sansBold,
  },
  actionBtn: {
    minHeight: FLAT_CONTROL_METRICS.ctaHeight,
    borderRadius: FLAT_CONTROL_METRICS.radiusButton,
    paddingHorizontal: 16,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
  },
  actionBtnText: {
    fontSize: 13.5,
    fontFamily: fonts.sansBold,
    letterSpacing: -0.1,
    includeFontPadding: false,
  },
});
