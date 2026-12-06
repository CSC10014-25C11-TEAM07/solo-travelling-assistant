import { useState, type ReactNode } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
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
  withSpring,
  withTiming,
} from 'react-native-reanimated';

import {
  LiquidGlassCard,
  LiquidGlassPressable,
  glassShadow,
} from '@/components/glass/LiquidGlass';
import { AppIcon } from '@/components/ui/AppIcon';
import { useAppTheme } from '@/theme/ThemeProvider';
import {
  fonts,
  iconSize,
  mapWeatherIconName,
  motion,
  radius,
  spacing,
  touchTarget,
  type AppIconName,
  type AppPalette,
  type ThemeMode,
} from '@/theme/highland';

export type { AppIconName };

export function cardShadow(theme: AppPalette): ViewStyle {
  return glassShadow(theme, 'surface');
}

/**
 * 1-tap Liquid Glass Sun / Moon theme switcher button with tactile spring feedback (>=44pt).
 */
export function ThemeToggleButton({
  variant = 'surface',
  compact = false,
}: {
  variant?: 'surface' | 'hero';
  compact?: boolean;
}) {
  const { theme, isDark, toggleTheme } = useAppTheme();

  const iconColor = variant === 'hero' ? theme.heroInk : isDark ? theme.warning : theme.pine;

  return (
    <LiquidGlassPressable
      onPress={toggleTheme}
      accessibilityRole="button"
      accessibilityLabel={isDark ? 'Chuyển sang giao diện Sáng' : 'Chuyển sang giao diện Tối'}
      accessibilityState={{ selected: isDark }}
      hitSlop={4}
    >
      <LiquidGlassCard
        variant={variant === 'hero' ? 'canopy' : 'clear'}
        borderRadius={radius.pill}
        contentStyle={[styles.themeBtn, compact && styles.themeBtnCompact]}
      >
        <AppIcon name={isDark ? 'sun' : 'moon'} size={iconSize.md} color={iconColor} weight="duotone" />
      </LiquidGlassCard>
    </LiquidGlassPressable>
  );
}

/**
 * Animated Spring Liquid Glass 3-mode Appearance switcher (Sáng / Tối / Tự động).
 */
export function ThemeModeSegmentedControl() {
  const { theme, mode, setMode, isDark } = useAppTheme();
  const reducedMotion = useReducedMotion();
  const [trackWidth, setTrackWidth] = useState(0);

  const options: { id: ThemeMode; label: string; icon: AppIconName }[] = [
    { id: 'light', label: 'Sáng', icon: 'sun' },
    { id: 'dark', label: 'Tối', icon: 'moon' },
    { id: 'system', label: 'Tự động', icon: 'device' },
  ];

  const activeIdx = Math.max(0, options.findIndex(o => o.id === mode));
  const pillWidth = trackWidth > 8 ? (trackWidth - 8) / 3 : 0;

  const indicatorStyle = useAnimatedStyle(() => {
    const targetX = activeIdx * pillWidth;
    return {
      transform: [
        {
          translateX: reducedMotion
            ? targetX
            : withSpring(targetX, {
                damping: motion.pillDamping,
                stiffness: motion.pillStiffness,
                mass: motion.pillMass,
              }),
        },
      ],
    };
  }, [activeIdx, pillWidth, reducedMotion]);

  return (
    <View style={{ gap: spacing.xs }}>
      <View
        onLayout={e => setTrackWidth(e.nativeEvent.layout.width)}
        style={[
          styles.segmentedTrack,
          {
            backgroundColor: theme.glassInset,
            borderColor: theme.border,
          },
        ]}
        accessibilityRole="radiogroup"
        accessibilityLabel="Chế độ hiển thị giao diện"
      >
        {pillWidth > 0 && (
          <Animated.View
            pointerEvents="none"
            style={[
              styles.segmentedActiveThumb,
              {
                width: pillWidth,
                backgroundColor: theme.surfaceElevated,
                borderColor: theme.glassRimTop,
              },
              glassShadow(theme, 'surface'),
              indicatorStyle,
            ]}
          />
        )}
        {options.map(opt => {
          const active = mode === opt.id;
          return (
            <Pressable
              key={opt.id}
              onPress={() => setMode(opt.id)}
              accessibilityRole="radio"
              accessibilityState={{ selected: active, checked: active }}
              accessibilityLabel={`Giao diện ${opt.label}`}
              style={({ pressed }) => [
                styles.segmentedItem,
                pressed && !active && { opacity: 0.72 },
              ]}
            >
              <AppIcon
                name={opt.icon}
                size={iconSize.sm}
                color={active ? theme.pine : theme.muted}
                weight={active ? 'duotone' : 'regular'}
              />
              <Text
                style={[
                  styles.segmentedLabel,
                  {
                    color: active ? theme.ink : theme.muted,
                    fontFamily: active ? fonts.sansBold : fonts.sansSemiBold,
                  },
                ]}
              >
                {opt.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
      <Text style={[styles.modeHint, { color: theme.muted }]}>
        {mode === 'system'
          ? `Đang đồng bộ theo thiết bị (hiện tại: ${isDark ? 'Đêm Rừng Thông Sương · Tối' : 'Sương Sớm Rừng Thông · Sáng'}).`
          : isDark
            ? 'Đêm Rừng Thông Sương (Tối) — ánh kính dịu mắt khi chạy đèo buổi tối và tiết kiệm pin OLED.'
            : 'Sương Sớm Rừng Thông (Sáng) — sắc sương lạnh trong trẻo, độ tương phản cao ngoài trời.'}
      </Text>
    </View>
  );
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
  themeBtn: {
    width: touchTarget.minWidth,
    height: touchTarget.minHeight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  themeBtnCompact: {
    width: 44,
    height: 44,
  },
  segmentedTrack: {
    flexDirection: 'row',
    borderRadius: radius.lg,
    borderWidth: 1,
    padding: 4,
    position: 'relative',
  },
  segmentedActiveThumb: {
    position: 'absolute',
    top: 4,
    bottom: 4,
    left: 4,
    borderRadius: 13,
    borderWidth: 1,
  },
  segmentedItem: {
    flex: 1,
    minHeight: 44,
    borderRadius: 13,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    zIndex: 1,
  },
  segmentedLabel: {
    fontSize: 13,
  },
  modeHint: {
    fontSize: 12,
    lineHeight: 18,
    fontFamily: fonts.sans,
  },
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
