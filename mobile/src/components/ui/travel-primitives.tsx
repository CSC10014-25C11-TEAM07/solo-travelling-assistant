import { Ionicons } from '@expo/vector-icons';
import { type ComponentProps, type ReactNode } from 'react';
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

import { useAppTheme } from '@/theme/ThemeProvider';
import {
  iconSize,
  mapWeatherIconName,
  radius,
  spacing,
  touchTarget,
  type AppPalette,
  type ThemeMode,
} from '@/theme/highland';

export type IoniconName = ComponentProps<typeof Ionicons>['name'];

export function cardShadow(theme: AppPalette): ViewStyle {
  if (Platform.OS === 'web') {
    return {
      boxShadow: theme.isDark
        ? '0 4px 16px rgba(0, 0, 0, 0.36)'
        : '0 4px 16px rgba(10, 36, 33, 0.06)',
    } as ViewStyle;
  }
  return {
    shadowColor: theme.shadow,
    shadowOpacity: theme.isDark ? 0.34 : 0.07,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: theme.isDark ? 4 : 2,
  };
}

/**
 * 1-tap Sun / Moon theme switcher button with >=44pt touch target & clear accessibility state.
 */
export function ThemeToggleButton({
  variant = 'surface',
  compact = false,
}: {
  variant?: 'surface' | 'hero';
  compact?: boolean;
}) {
  const { theme, isDark, toggleTheme } = useAppTheme();

  const bg = variant === 'hero' ? theme.heroSurface : theme.surface;
  const border = variant === 'hero' ? theme.heroBorder : theme.border;
  const iconColor = variant === 'hero' ? theme.heroInk : isDark ? theme.warning : theme.pine;

  return (
    <Pressable
      onPress={toggleTheme}
      accessibilityRole="button"
      accessibilityLabel={isDark ? 'Chuyển sang giao diện Sáng' : 'Chuyển sang giao diện Tối'}
      accessibilityState={{ selected: isDark }}
      hitSlop={4}
      style={({ pressed }) => [
        styles.themeBtn,
        compact && styles.themeBtnCompact,
        {
          backgroundColor: bg,
          borderColor: border,
          opacity: pressed ? 0.78 : 1,
        },
      ]}
    >
      <Ionicons
        name={isDark ? 'sunny-outline' : 'moon-outline'}
        size={iconSize.md}
        color={iconColor}
        accessibilityElementsHidden
        importantForAccessibility="no"
      />
    </Pressable>
  );
}

/**
 * Full 3-mode Appearance segmented switcher (Sáng / Tối / Tự động) for Profile / Settings.
 */
export function ThemeModeSegmentedControl() {
  const { theme, mode, setMode, isDark } = useAppTheme();

  const options: { id: ThemeMode; label: string; icon: IoniconName }[] = [
    { id: 'light', label: 'Sáng', icon: 'sunny-outline' },
    { id: 'dark', label: 'Tối', icon: 'moon-outline' },
    { id: 'system', label: 'Tự động', icon: 'phone-portrait-outline' },
  ];

  return (
    <View style={{ gap: spacing.xs }}>
      <View
        style={[
          styles.segmentedTrack,
          { backgroundColor: theme.surfaceMuted, borderColor: theme.border },
        ]}
        accessibilityRole="radiogroup"
        accessibilityLabel="Chế độ hiển thị giao diện"
      >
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
                active && [
                  styles.segmentedItemActive,
                  {
                    backgroundColor: theme.surface,
                    borderColor: theme.border,
                  },
                  cardShadow(theme),
                ],
                pressed && !active && { opacity: 0.75 },
              ]}
            >
              <Ionicons
                name={opt.icon}
                size={iconSize.sm}
                color={active ? theme.pine : theme.muted}
                accessibilityElementsHidden
                importantForAccessibility="no"
              />
              <Text
                style={[
                  styles.segmentedLabel,
                  { color: active ? theme.ink : theme.muted },
                  active && { fontWeight: '800' },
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
          ? `Đang đồng bộ theo thiết bị (hiện tại: ${isDark ? 'Đêm Rừng Thông · Tối' : 'Sương Sớm · Sáng'}).`
          : isDark
            ? 'Đêm Rừng Thông (Tối) — dịu mắt khi chạy đèo buổi tối và tiết kiệm pin OLED.'
            : 'Sương Sớm Cao Nguyên (Sáng) — độ tương phản cao, dễ đọc dưới ánh nắng ngoài trời.'}
      </Text>
    </View>
  );
}

/**
 * Tinted rounded square icon container for Bento cards & section titles.
 */
export function IconBadge({
  name,
  color,
  bg,
  size = 'md',
}: {
  name: IoniconName;
  color: string;
  bg: string;
  size?: 'sm' | 'md' | 'lg';
}) {
  const box = size === 'sm' ? 30 : size === 'lg' ? 46 : 38;
  const r = size === 'sm' ? 9 : size === 'lg' ? 14 : 12;
  const iSize = size === 'sm' ? 15 : size === 'lg' ? 22 : 19;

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
      <Ionicons name={name} size={iSize} color={color} />
    </View>
  );
}

/**
 * Semantic pill with optional vector icon and AA-checked foreground/background pairing.
 */
export function BadgePill({
  icon,
  label,
  color,
  bg,
  borderColor,
}: {
  icon?: IoniconName;
  label: string;
  color: string;
  bg: string;
  borderColor?: string;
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
      {icon ? (
        <Ionicons
          name={icon}
          size={13}
          color={color}
          accessibilityElementsHidden
          importantForAccessibility="no"
        />
      ) : null}
      <Text style={[styles.pillText, { color }]}>{label}</Text>
    </View>
  );
}

/**
 * Consistent editorial section header with vector icon & optional right action.
 */
export function SectionHeader({
  icon,
  iconColor,
  iconBg,
  title,
  subtitle,
  right,
}: {
  icon?: IoniconName;
  iconColor?: string;
  iconBg?: string;
  title: string;
  subtitle?: string;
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
          <Text accessibilityRole="header" style={[styles.sectionTitle, { color: theme.ink }]}>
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
 * Accessible 48pt button with clear pressed/disabled states and vector icon support.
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
  icon?: IoniconName;
  variant?: 'primary' | 'accent' | 'secondary' | 'danger' | 'heroPrimary' | 'heroSecondary';
  loading?: boolean;
  disabled?: boolean;
  onPress: () => void;
  style?: StyleProp<ViewStyle>;
}) {
  const { theme } = useAppTheme();

  let bg = theme.pine;
  let fg = theme.onPine;
  let border = 'transparent';

  if (variant === 'accent') {
    bg = theme.accent;
    fg = theme.onAccent;
  } else if (variant === 'secondary') {
    bg = theme.surface;
    fg = theme.ink;
    border = theme.border;
  } else if (variant === 'danger') {
    bg = theme.dangerSoft;
    fg = theme.danger;
    border = theme.dangerBorder;
  } else if (variant === 'heroPrimary') {
    bg = theme.heroPrimaryBtnBg;
    fg = theme.heroPrimaryBtnText;
  } else if (variant === 'heroSecondary') {
    bg = theme.heroSecondaryBtnBg;
    fg = theme.heroSecondaryBtnText;
    border = theme.heroBorder;
  }

  const isDisabled = disabled || loading;

  return (
    <Pressable
      disabled={isDisabled}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: isDisabled, busy: loading }}
      style={({ pressed }) => [
        styles.actionBtn,
        {
          backgroundColor: bg,
          borderColor: border,
          borderWidth: border === 'transparent' ? 0 : 1,
          opacity: isDisabled ? 0.5 : pressed ? 0.84 : 1,
        },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={fg} size="small" />
      ) : icon ? (
        <Ionicons
          name={icon}
          size={18}
          color={fg}
          accessibilityElementsHidden
          importantForAccessibility="no"
        />
      ) : null}
      <Text style={[styles.actionBtnText, { color: fg }]} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

/**
 * Vector weather icon mapped from backend Open-Meteo icon string & rain probability.
 */
export function WeatherConditionIcon({
  rawIcon,
  rainProbPct,
  size = 22,
}: {
  rawIcon?: string;
  rainProbPct?: number;
  size?: number;
}) {
  const { theme } = useAppTheme();
  const iconName = mapWeatherIconName(rawIcon, rainProbPct) as IoniconName;
  const color =
    iconName === 'thunderstorm-outline' || (rainProbPct ?? 0) >= 60
      ? theme.danger
      : iconName === 'rainy-outline'
        ? theme.info
        : iconName === 'sunny-outline' || iconName === 'partly-sunny-outline'
          ? theme.warning
          : theme.muted;

  return (
    <Ionicons
      name={iconName}
      size={size}
      color={color}
      accessibilityElementsHidden
      importantForAccessibility="no"
    />
  );
}

const styles = StyleSheet.create({
  themeBtn: {
    width: touchTarget.minWidth,
    height: touchTarget.minHeight,
    borderRadius: radius.pill,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  themeBtnCompact: {
    width: 44,
    height: 44,
  },
  segmentedTrack: {
    flexDirection: 'row',
    borderRadius: radius.md,
    borderWidth: 1,
    padding: 4,
    gap: 4,
  },
  segmentedItem: {
    flex: 1,
    minHeight: 44,
    borderRadius: 11,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  segmentedItemActive: {},
  segmentedLabel: {
    fontSize: 13,
    fontWeight: '700',
  },
  modeHint: {
    fontSize: 12,
    lineHeight: 17,
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: radius.pill,
  },
  pillText: {
    fontSize: 11,
    fontWeight: '700',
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
    fontWeight: '800',
    letterSpacing: -0.2,
  },
  sectionSub: {
    fontSize: 12,
    lineHeight: 17,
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
    fontWeight: '800',
    letterSpacing: -0.1,
  },
});
