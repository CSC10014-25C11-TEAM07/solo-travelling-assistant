/**
 * Sylvan Liquid Glass Engine — Cross-platform atmospheric backdrop & specular glass materials.
 * - Living Da Lat misty pine forest photography (Light: morning mist / Dark: twilight clouds)
 * - Native iOS 26 GlassView (expo-glass-effect), Android SDK 31+ BlurView (expo-blur), Web backdropFilter
 * - Directional 146deg top-left specular rim highlight & ambient pine elevation
 * - Automatic AccessibilityInfo Reduce Transparency & Reanimated useReducedMotion fallbacks
 */

import { BlurTargetView, BlurView } from 'expo-blur';
import { GlassView, isGlassEffectAPIAvailable, isLiquidGlassAvailable } from 'expo-glass-effect';
import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ComponentRef,
  type ReactNode,
  type RefObject,
} from 'react';
import {
  AccessibilityInfo,
  Image,
  Platform,
  Pressable,
  StyleSheet,
  View,
  type PressableProps,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import Animated, {
  FadeInDown,
  interpolate,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
  type SharedValue,
} from 'react-native-reanimated';

import { useAppTheme } from '@/theme/ThemeProvider';
import { motion, radius as rTokens, type AppPalette } from '@/theme/highland';

const LIGHT_BACKDROP = require('../../../assets/images/backgrounds/dalat-mist-light.jpg');
const DARK_BACKDROP = require('../../../assets/images/backgrounds/dalat-mist-dark.jpg');

type PhotoTarget = ComponentRef<typeof View>;
const SylvanBlurCtx = createContext<RefObject<PhotoTarget | null> | undefined>(undefined);
const ReduceTransparencyCtx = createContext<boolean>(false);

function useReduceTransparency(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    let active = true;
    AccessibilityInfo.isReduceTransparencyEnabled?.()
      .then(v => {
        if (active) setReduced(Boolean(v));
      })
      .catch(() => null);
    const sub = AccessibilityInfo.addEventListener?.('reduceTransparencyChanged', v => {
      if (active) setReduced(Boolean(v));
    });
    return () => {
      active = false;
      sub?.remove?.();
    };
  }, []);
  return reduced;
}

/**
 * Full-bleed Living Da Lat Misty Pine Canvas.
 * Keeps only the real Da Lat photograph inside Android's BlurTargetView so foreground text stays razor sharp.
 */
export function SylvanScene({
  children,
  scrollY,
  style,
}: {
  children: ReactNode;
  scrollY?: SharedValue<number>;
  style?: StyleProp<ViewStyle>;
}) {
  const { theme, isDark } = useAppTheme();
  const target = useRef<PhotoTarget>(null);
  const reduceTransparency = useReduceTransparency();
  const reducedMotion = useReducedMotion();

  const parallaxStyle = useAnimatedStyle(() => {
    if (!scrollY || reducedMotion) return {};
    const ty = interpolate(scrollY.value, [0, 420], [0, -motion.parallaxDistance], 'clamp');
    return { transform: [{ translateY: ty }, { scale: 1.08 }] };
  }, [scrollY, reducedMotion]);

  const veilGradient =
    Platform.OS === 'web'
      ? ({
          backgroundImage: `linear-gradient(180deg, ${theme.backdropVeilTop} 0%, ${theme.backdropVeilMid} 46%, ${theme.backdropVeilBottom} 100%)`,
        } as ViewStyle)
      : { backgroundColor: theme.backdropVeilMid };

  return (
    <ReduceTransparencyCtx.Provider value={reduceTransparency}>
      <SylvanBlurCtx.Provider value={target}>
        <View style={[styles.scene, { backgroundColor: theme.bg }, style]}>
          <BlurTargetView
            ref={target}
            collapsable={false}
            pointerEvents="none"
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            style={StyleSheet.absoluteFill}
          >
            <Animated.View style={[styles.backdropWrap, parallaxStyle]}>
              <Image
                accessible={false}
                source={isDark ? DARK_BACKDROP : LIGHT_BACKDROP}
                resizeMode="cover"
                style={styles.backdropPhoto}
              />
            </Animated.View>
            {/* Atmospheric cool highland mist gradient veil */}
            <View style={[StyleSheet.absoluteFill, veilGradient]} />
            {/* Subtle top highland sky frost luminance */}
            <View
              style={[
                styles.topMistBand,
                {
                  backgroundColor: isDark
                    ? 'rgba(18, 64, 60, 0.24)'
                    : 'rgba(244, 252, 250, 0.30)',
                },
              ]}
            />
          </BlurTargetView>
          {children}
        </View>
      </SylvanBlurCtx.Provider>
    </ReduceTransparencyCtx.Provider>
  );
}

export type GlassVariant = 'surface' | 'clear' | 'canopy' | 'inset' | 'tinted';

export function glassShadow(theme: AppPalette, variant: GlassVariant = 'surface'): ViewStyle {
  if (variant === 'inset') return {};
  if (Platform.OS === 'web') {
    if (variant === 'canopy') {
      return {
        boxShadow: theme.isDark
          ? '0 16px 40px rgba(0, 0, 0, 0.52), 0 2px 8px rgba(68, 212, 182, 0.08)'
          : '0 16px 38px rgba(5, 28, 26, 0.26), 0 2px 8px rgba(10, 77, 70, 0.12)',
      } as ViewStyle;
    }
    if (variant === 'clear') {
      return {
        boxShadow: theme.isDark
          ? '0 14px 36px rgba(0, 0, 0, 0.48)'
          : '0 12px 32px rgba(6, 34, 32, 0.14)',
      } as ViewStyle;
    }
    return {
      boxShadow: theme.isDark
        ? '0 10px 28px rgba(0, 0, 0, 0.40)'
        : '0 8px 24px rgba(6, 34, 32, 0.10)',
    } as ViewStyle;
  }
  return {
    shadowColor: theme.shadow,
    shadowOpacity: variant === 'canopy' ? (theme.isDark ? 0.48 : 0.26) : theme.isDark ? 0.36 : 0.11,
    shadowRadius: variant === 'canopy' ? 18 : 13,
    shadowOffset: { width: 0, height: variant === 'canopy' ? 8 : 5 },
    elevation: variant === 'canopy' ? 7 : 3,
  };
}

/**
 * Multi-layered Liquid Glass surface with specular rim refraction and safe accessibility fallbacks.
 */
export function LiquidGlassCard({
  children,
  variant = 'surface',
  borderRadius,
  tintBg,
  tintBorder,
  style,
  contentStyle,
  testID,
}: {
  children: ReactNode;
  variant?: GlassVariant;
  borderRadius?: number;
  tintBg?: string;
  tintBorder?: string;
  style?: StyleProp<ViewStyle>;
  contentStyle?: StyleProp<ViewStyle>;
  testID?: string;
}) {
  const { theme, isDark } = useAppTheme();
  const target = useContext(SylvanBlurCtx);
  const reduceTransparency = useContext(ReduceTransparencyCtx);

  const r =
    borderRadius ??
    (variant === 'canopy'
      ? rTokens.xxl
      : variant === 'inset'
        ? rTokens.md
        : variant === 'clear'
          ? rTokens.pill
          : rTokens.xl);

  const isInset = variant === 'inset';
  const isCanopy = variant === 'canopy';
  const nativeGlass =
    Platform.OS === 'ios' &&
    !reduceTransparency &&
    isGlassEffectAPIAvailable() &&
    isLiquidGlassAvailable();

  const fill = reduceTransparency
    ? isCanopy
      ? theme.heroBg
      : isInset
        ? theme.surfaceSubtle
        : tintBg || theme.surface
    : isCanopy
      ? theme.glassCanopy
      : isInset
        ? theme.glassInset
        : variant === 'clear'
          ? theme.glassClear
          : variant === 'tinted' && tintBg
            ? tintBg
            : theme.glassSurface;

  const blurPx = variant === 'clear' ? 22 : isCanopy ? 20 : 16;
  const webBlurStyle =
    Platform.OS === 'web' && !isInset && !reduceTransparency
      ? ({
          backdropFilter: `blur(${blurPx}px) saturate(155%)`,
          WebkitBackdropFilter: `blur(${blurPx}px) saturate(155%)`,
        } as ViewStyle)
      : undefined;

  const webSheenStyle =
    Platform.OS === 'web' && !reduceTransparency
      ? ({
          backgroundImage: isCanopy ? theme.glassCanopySheen : theme.glassSheen,
        } as ViewStyle)
      : undefined;

  const edgeStyle: ViewStyle = isCanopy
    ? {
        borderWidth: 1,
        borderTopColor: theme.heroBorder,
        borderLeftColor: theme.heroBorder,
        borderRightColor: 'rgba(184, 244, 232, 0.14)',
        borderBottomColor: 'rgba(5, 25, 24, 0.35)',
      }
    : {
        borderWidth: 1,
        borderTopColor: tintBorder || theme.glassRimTop,
        borderLeftColor: tintBorder || theme.glassRimLeft,
        borderRightColor: tintBorder || theme.glassRimBottom,
        borderBottomColor: tintBorder || theme.glassRimBottom,
      };

  return (
    <View
      testID={testID}
      style={[styles.shell, { borderRadius: r }, glassShadow(theme, variant), style]}
    >
      <View
        pointerEvents="none"
        accessible={false}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={[StyleSheet.absoluteFill, styles.clip, { borderRadius: r }]}
      >
        {!isInset && !reduceTransparency && Platform.OS !== 'web' &&
          (nativeGlass ? (
            <GlassView
              colorScheme={isCanopy || isDark ? 'dark' : 'light'}
              glassEffectStyle={variant === 'clear' ? 'clear' : 'regular'}
              style={[StyleSheet.absoluteFill, { borderRadius: r }]}
            />
          ) : (
            <BlurView
              tint={isCanopy || isDark ? 'dark' : 'light'}
              intensity={variant === 'clear' ? 42 : 34}
              blurReductionFactor={2}
              {...(Platform.OS === 'android' && target
                ? { blurTarget: target, blurMethod: 'dimezisBlurViewSdk31Plus' as const }
                : {})}
              style={[StyleSheet.absoluteFill, { borderRadius: r }]}
            />
          ))}
        <View
          style={[
            StyleSheet.absoluteFill,
            webBlurStyle,
            webSheenStyle,
            { borderRadius: r, backgroundColor: fill },
          ]}
        />
        <View style={[StyleSheet.absoluteFill, edgeStyle, { borderRadius: r }]} />
      </View>
      <View style={contentStyle}>{children}</View>
    </View>
  );
}

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

/**
 * Tactile spring-animated wrapper (UI-thread Reanimated, scale 0.975 on press, zero layout shift).
 * Uses a single AnimatedPressable node so flex/width/minWidth styles apply directly to the flex item.
 */
export function LiquidGlassPressable({
  children,
  onPress,
  onPressIn,
  onPressOut,
  disabled,
  style,
  scaleTo = motion.pressScale,
  ...rest
}: Omit<PressableProps, 'style'> & {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  scaleTo?: number;
}) {
  const reducedMotion = useReducedMotion();
  const scale = useSharedValue(1);

  const animStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  return (
    <AnimatedPressable
      {...rest}
      disabled={disabled}
      onPress={onPress}
      onPressIn={e => {
        if (!reducedMotion && !disabled) {
          scale.set(withSpring(scaleTo, { damping: 18, stiffness: 320, mass: 0.6 }));
        }
        onPressIn?.(e);
      }}
      onPressOut={e => {
        if (!reducedMotion) {
          scale.set(withSpring(1, { damping: 16, stiffness: 240, mass: 0.7 }));
        }
        onPressOut?.(e);
      }}
      style={[style, animStyle]}
    >
      {children}
    </AnimatedPressable>
  );
}

/**
 * Staggered spring entrance wrapper respecting prefers-reduced-motion.
 */
export function StaggerView({
  index = 0,
  children,
  style,
}: {
  index?: number;
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  const reducedMotion = useReducedMotion();
  if (reducedMotion) {
    return <View style={style}>{children}</View>;
  }
  const delay = Math.min(index, motion.maxStaggerIndex) * motion.staggerMs;
  return (
    <Animated.View
      entering={FadeInDown.delay(delay)
        .springify()
        .damping(motion.springDamping)
        .stiffness(motion.springStiffness)}
      style={style}
    >
      {children}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  scene: {
    flex: 1,
    position: 'relative',
  },
  backdropWrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: -16,
    bottom: -36,
  },
  backdropPhoto: {
    width: '100%',
    height: '100%',
  },
  topMistBand: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 150,
  },
  shell: {
    position: 'relative',
  },
  clip: {
    overflow: 'hidden',
  },
});
