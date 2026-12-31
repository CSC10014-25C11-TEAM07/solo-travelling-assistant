/**
 * Lightweight, distinct Reanimated v4 Motion System for Solo Travelling.
 *
 * Motion vocabulary (distinct per UX role, respecting prefers-reduced-motion):
 * - Tab switching (`TabSceneTransition`, `TabLoadingLine`, `AnimatedTabIcon`):
 *   210ms smooth glide + subtle 2.5px top transition sweep matching ~200-300ms tab hydration.
 * - Primary Buttons (`ActionButton`, `SpringPressable variant="button"`):
 *   Weighty 0.965 press-in + spring rebound + automatic async shimmer/spinner feedback.
 * - Cards (`SpringPressable variant="card"`):
 *   Calm 0.985 surface press.
 * - Chips & Pills (`SpringPressable variant="chip"`):
 *   Snappy 0.93 micro-pop rebound.
 * - Wishlist Heart (`AnimatedHeartButton`):
 *   Elastic 1 -> 1.32 -> 1 heart pop on save.
 * - Loading Placeholders (`ShimmerSkeleton`):
 *   Gentle 0.42 <-> 0.88 pulse.
 */

import { useIsFocused } from 'expo-router';
import React, { useEffect, useState, type ReactNode } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  View,
  type AccessibilityRole,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import Animated, {
  Easing,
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
import type { AppIconName } from '@/theme/highland';

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

/**
 * Wraps a Tab screen root so switching between bottom tabs glides smoothly into view
 * (210ms ease-out fade + 8px vertical settle) instead of snapping abruptly.
 */
export function TabSceneTransition({
  children,
  style,
}: {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  const isFocused = useIsFocused();
  const reducedMotion = useReducedMotion();
  const progress = useSharedValue(1);

  useEffect(() => {
    if (reducedMotion) {
      progress.set(1);
      return;
    }
    if (isFocused) {
      progress.set(0);
      progress.set(
        withTiming(1, {
          duration: 210,
          easing: Easing.out(Easing.cubic),
        })
      );
    }
  }, [isFocused, reducedMotion, progress]);

  const animStyle = useAnimatedStyle(() => ({
    opacity: 0.84 + progress.value * 0.16,
    transform: [{ translateY: (1 - progress.value) * 7 }],
  }));

  return <Animated.View style={[styles.flex1, style, animStyle]}>{children}</Animated.View>;
}

/**
 * Ultra-slim 2.5px transition progress sweep triggered on tab index change,
 * bridging the ~200-300ms window while heavy views (Maps, Itinerary) settle.
 */
export function TabLoadingLine({ triggerKey }: { triggerKey: string | number }) {
  const { theme } = useAppTheme();
  const reducedMotion = useReducedMotion();
  const sweep = useSharedValue(0);
  const visible = useSharedValue(0);

  useEffect(() => {
    if (reducedMotion) return;
    visible.set(1);
    sweep.set(0);
    sweep.set(
      withTiming(1, {
        duration: 280,
        easing: Easing.out(Easing.cubic),
      })
    );
    visible.set(
      withSequence(
        withTiming(1, { duration: 190 }),
        withTiming(0, { duration: 150, easing: Easing.out(Easing.quad) })
      )
    );
  }, [triggerKey, reducedMotion, sweep, visible]);

  const barStyle = useAnimatedStyle(() => ({
    opacity: visible.value,
    transform: [{ scaleX: Math.max(0.06, sweep.value) }],
  }));

  return (
    <View pointerEvents="none" style={styles.topLineTrack}>
      <Animated.View
        style={[
          styles.topLineFill,
          { backgroundColor: theme.primary },
          barStyle,
        ]}
      />
    </View>
  );
}

/**
 * Distinct spring hop for tab bar icons when a tab becomes selected.
 */
export function AnimatedTabIcon({
  name,
  focused,
  size = 20,
  color,
}: {
  name: AppIconName;
  focused: boolean;
  size?: number;
  color: string;
}) {
  const reducedMotion = useReducedMotion();
  const scale = useSharedValue(1);
  const lift = useSharedValue(0);

  useEffect(() => {
    if (reducedMotion) return;
    if (focused) {
      scale.set(
        withSequence(
          withTiming(0.88, { duration: 75 }),
          withSpring(1.12, { damping: 14, stiffness: 320 }),
          withSpring(1, { damping: 16, stiffness: 240 })
        )
      );
      lift.set(
        withSequence(
          withTiming(-2.5, { duration: 110, easing: Easing.out(Easing.quad) }),
          withSpring(0, { damping: 16, stiffness: 260 })
        )
      );
    } else {
      scale.set(withTiming(1, { duration: 120 }));
      lift.set(withTiming(0, { duration: 120 }));
    }
  }, [focused, reducedMotion, scale, lift]);

  const iconStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: lift.value }, { scale: scale.value }],
  }));

  return (
    <Animated.View style={iconStyle}>
      <AppIcon name={name} size={size} color={color} weight="fill" />
    </Animated.View>
  );
}

/**
 * Role-calibrated tactile pressable:
 * - 'button': crisp 0.965 press + optional automatic async spinner feedback
 * - 'card': gentle 0.985 surface press
 * - 'chip': snappy 0.93 bounce
 */
export function SpringPressable({
  children,
  onPress,
  variant = 'button',
  disabled = false,
  loading = false,
  autoAsyncSpinner = false,
  spinnerColor,
  style,
  accessibilityRole = 'button',
  accessibilityLabel,
  hitSlop,
}: {
  children: ReactNode;
  onPress?: () => void | Promise<unknown>;
  variant?: 'button' | 'card' | 'chip';
  disabled?: boolean;
  loading?: boolean;
  autoAsyncSpinner?: boolean;
  spinnerColor?: string;
  style?: StyleProp<ViewStyle>;
  accessibilityRole?: AccessibilityRole;
  accessibilityLabel?: string;
  hitSlop?: number;
}) {
  const { theme } = useAppTheme();
  const reducedMotion = useReducedMotion();
  const scale = useSharedValue(1);
  const [internalLoading, setInternalLoading] = useState(false);

  const isBusy = loading || internalLoading;
  const isDisabled = disabled || isBusy;
  const targetScale = variant === 'card' ? 0.985 : variant === 'chip' ? 0.93 : 0.965;
  const downMs = variant === 'chip' ? 75 : variant === 'card' ? 115 : 95;

  const animStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  function handlePressIn() {
    if (reducedMotion || isDisabled) return;
    scale.set(withTiming(targetScale, { duration: downMs, easing: Easing.out(Easing.quad) }));
  }

  function handlePressOut() {
    if (reducedMotion) return;
    scale.set(
      withSpring(1, {
        damping: variant === 'chip' ? 15 : 18,
        stiffness: variant === 'chip' ? 320 : 270,
      })
    );
  }

  function handlePress() {
    if (isDisabled || !onPress) return;
    const maybePromise = onPress();
    if (
      autoAsyncSpinner &&
      maybePromise &&
      typeof (maybePromise as Promise<unknown>).then === 'function'
    ) {
      setInternalLoading(true);
      void (maybePromise as Promise<unknown>).finally(() => {
        setInternalLoading(false);
      });
    }
  }

  return (
    <AnimatedPressable
      onPress={handlePress}
      onPressIn={handlePressIn}
      onPressOut={handlePressOut}
      disabled={isDisabled}
      hitSlop={hitSlop}
      accessibilityRole={accessibilityRole}
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled: isDisabled, busy: isBusy }}
      style={[style, animStyle, isDisabled && styles.disabledOpacity]}
    >
      {isBusy && autoAsyncSpinner ? (
        <View style={styles.busyRow}>
          <ActivityIndicator size="small" color={spinnerColor ?? theme.primary} />
          {children}
        </View>
      ) : (
        children
      )}
    </AnimatedPressable>
  );
}

/**
 * Elastic heart bookmark button with distinct pop animation on save.
 */
export function AnimatedHeartButton({
  saved,
  onPress,
  size = 14,
  activeColor,
  inactiveColor,
  style,
}: {
  saved: boolean;
  onPress: () => void;
  size?: number;
  activeColor: string;
  inactiveColor: string;
  style?: StyleProp<ViewStyle>;
}) {
  const reducedMotion = useReducedMotion();
  const scale = useSharedValue(1);

  const iconStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  function handleTap() {
    if (!reducedMotion) {
      scale.set(
        withSequence(
          withTiming(0.8, { duration: 70 }),
          withSpring(saved ? 1.08 : 1.34, { damping: 11, stiffness: 340 }),
          withSpring(1, { damping: 14, stiffness: 260 })
        )
      );
    }
    onPress();
  }

  return (
    <Pressable
      onPress={handleTap}
      accessibilityRole="button"
      accessibilityLabel={saved ? 'Bỏ lưu địa điểm' : 'Lưu địa điểm'}
      accessibilityState={{ selected: saved }}
      hitSlop={6}
      style={style}
    >
      <Animated.View style={iconStyle}>
        <AppIcon
          name="heart"
          size={size}
          color={saved ? activeColor : inactiveColor}
          weight="fill"
        />
      </Animated.View>
    </Pressable>
  );
}

/**
 * Lightweight pulsing shimmer placeholder block for loading states.
 */
export function ShimmerSkeleton({
  height = 16,
  width = '100%',
  borderRadius = 10,
  style,
}: {
  height?: number;
  width?: number | `${number}%`;
  borderRadius?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const { theme } = useAppTheme();
  const reducedMotion = useReducedMotion();
  const opacity = useSharedValue(0.65);

  useEffect(() => {
    if (reducedMotion) {
      opacity.set(0.65);
      return;
    }
    opacity.set(
      withRepeat(
        withSequence(
          withTiming(0.92, { duration: 720, easing: Easing.inOut(Easing.quad) }),
          withTiming(0.42, { duration: 720, easing: Easing.inOut(Easing.quad) })
        ),
        -1,
        false
      )
    );
    return () => {
      cancelAnimation(opacity);
    };
  }, [reducedMotion, opacity]);

  const animStyle = useAnimatedStyle(() => ({
    opacity: opacity.value,
  }));

  return (
    <Animated.View
      style={[
        {
          height,
          width,
          borderRadius,
          backgroundColor: theme.paletteMist,
        },
        style,
        animStyle,
      ]}
    />
  );
}

const styles = StyleSheet.create({
  flex1: {
    flex: 1,
    minHeight: 0,
  },
  topLineTrack: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 2.5,
    zIndex: 99,
    overflow: 'hidden',
  },
  topLineFill: {
    width: '100%',
    height: '100%',
    transformOrigin: 'left center',
  },
  disabledOpacity: {
    opacity: 0.6,
  },
  busyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
});
