import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  type GestureResponderEvent,
} from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import { AppIcon } from '@/components/ui/AppIcon';
import { useDesktopLayout } from '@/hooks/use-desktop-layout';
import { fonts } from '@/theme/highland';
import {
  getDestinationInsights,
  getNextInsightIndex,
  INSIGHT_AUTO_SWIPE_MS,
  type InsightDestinationLike,
} from '@/utils/destination-insights';

const SWIPE_THRESHOLD_PX = 36;

/**
 * Dimmed, minimalist General Information & Fun Facts caption floating quietly
 * over the Home destination backdrop. Auto-swipes every 10 seconds, pauses on
 * desktop hover, and supports tap/swipe or indicator dots to cycle slides.
 */
export function DestinationInsightsCarousel({
  destination,
}: {
  destination: InsightDestinationLike;
}) {
  const { isDesktop } = useDesktopLayout();
  const reducedMotion = useReducedMotion();

  const slides = useMemo(() => getDestinationInsights(destination), [destination]);
  const destKey = destination.destination_id;

  const [state, setState] = useState<{ destKey: string; index: number; direction: 1 | -1 }>({
    destKey,
    index: 0,
    direction: 1,
  });
  const [paused, setPaused] = useState(false);

  const activeIndex = state.destKey === destKey ? state.index % slides.length : 0;
  const activeDirection = state.destKey === destKey ? state.direction : 1;
  const currentSlide = slides[activeIndex] ?? slides[0];

  const slideOpacity = useSharedValue(1);
  const slideOffset = useSharedValue(0);
  const progress = useSharedValue(0);
  const touchStartX = useRef<number | null>(null);

  function goToSlide(nextIdx: number, direction: 1 | -1) {
    setState({ destKey, index: nextIdx, direction });
  }

  function stepSlide(delta: 1 | -1) {
    goToSlide(getNextInsightIndex(activeIndex, slides.length, delta), delta);
  }

  // Smooth fade + gentle horizontal slide on slide/destination change
  useEffect(() => {
    if (reducedMotion) {
      slideOpacity.set(1);
      slideOffset.set(0);
      return;
    }
    slideOpacity.set(0);
    slideOffset.set(activeDirection * 14);
    slideOpacity.set(
      withTiming(1, { duration: 360, easing: Easing.out(Easing.cubic) })
    );
    slideOffset.set(
      withTiming(0, { duration: 380, easing: Easing.out(Easing.cubic) })
    );
  }, [activeIndex, activeDirection, destKey, reducedMotion, slideOpacity, slideOffset]);

  // 10-second auto-swipe timer + quiet bottom hairline progress
  useEffect(() => {
    if (slides.length <= 1) return;

    if (paused) {
      progress.set(0);
      return;
    }

    progress.set(0);
    if (!reducedMotion) {
      progress.set(
        withTiming(1, {
          duration: INSIGHT_AUTO_SWIPE_MS,
          easing: Easing.linear,
        })
      );
    }

    const timer = setTimeout(() => {
      setState(prev => {
        const baseIdx = prev.destKey === destKey ? prev.index : 0;
        return {
          destKey,
          index: getNextInsightIndex(baseIdx, slides.length, 1),
          direction: 1,
        };
      });
    }, INSIGHT_AUTO_SWIPE_MS);

    return () => clearTimeout(timer);
  }, [activeIndex, destKey, paused, reducedMotion, slides.length, progress]);

  const animatedTextStyle = useAnimatedStyle(() => ({
    opacity: slideOpacity.value,
    transform: [{ translateX: slideOffset.value }],
  }));

  const animatedProgressStyle = useAnimatedStyle(() => ({
    width: `${Math.round(progress.value * 1000) / 10}%`,
  }));

  function handleTouchStart(e: GestureResponderEvent) {
    touchStartX.current = e.nativeEvent.pageX;
  }

  function handleTouchEnd(e: GestureResponderEvent) {
    if (touchStartX.current === null) return;
    const dx = e.nativeEvent.pageX - touchStartX.current;
    touchStartX.current = null;
    if (Math.abs(dx) >= SWIPE_THRESHOLD_PX) {
      stepSlide(dx < 0 ? 1 : -1);
    }
  }

  return (
    <View
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
      {...(Platform.OS === 'web'
        ? {
            onPointerEnter: () => setPaused(true),
            onPointerLeave: () => setPaused(false),
          }
        : null)}
      style={[styles.card, isDesktop && styles.cardDesktop]}
    >
      {/* Minimal Header Row: Quiet Eyebrow Label + Subtle Dash Indicators */}
      <View style={styles.topRow}>
        <View style={styles.eyebrowRow}>
          <AppIcon
            name={currentSlide.icon}
            size={12}
            color="#9ECAE1"
            weight="fill"
          />
          <Text style={styles.eyebrowText}>{currentSlide.badge}</Text>
        </View>

        <View style={styles.dotsRow}>
          {slides.map((slide, idx) => {
            const active = idx === activeIndex;
            return (
              <Pressable
                key={slide.id}
                onPress={() => goToSlide(idx, idx >= activeIndex ? 1 : -1)}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel={`Xem mục ${idx + 1} trên ${slides.length}`}
                style={[
                  styles.dotBtn,
                  active ? styles.dotActive : styles.dotIdle,
                ]}
              />
            );
          })}
        </View>
      </View>

      {/* Tap body to advance quietly; swipe also supported */}
      <Pressable
        onPress={() => stepSlide(1)}
        accessibilityRole="button"
        accessibilityLabel={`${currentSlide.badge}: ${currentSlide.text}. Nhấn để xem thông tin tiếp theo`}
        style={({ pressed }) => [styles.bodyPress, pressed && { opacity: 0.8 }]}
      >
        <Animated.View style={[styles.bodyWrap, animatedTextStyle]}>
          <Text
            numberOfLines={isDesktop ? 2 : 3}
            style={[styles.bodyText, isDesktop && styles.bodyTextDesktop]}
          >
            {currentSlide.text}
          </Text>
        </Animated.View>
      </Pressable>

      {/* Whisper-Thin 10s Progress Hairline */}
      <View style={styles.progressTrack} pointerEvents="none">
        <Animated.View style={[styles.progressFill, animatedProgressStyle]} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    width: '100%',
    borderRadius: 12,
    borderWidth: 1,
    backgroundColor: 'rgba(7, 37, 73, 0.44)',
    borderColor: 'rgba(239, 243, 255, 0.16)',
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: 11,
    gap: 5,
    overflow: 'hidden',
    position: 'relative',
    ...(Platform.OS === 'web'
      ? ({
          backdropFilter: 'blur(8px)',
          WebkitBackdropFilter: 'blur(8px)',
        } as Record<string, unknown>)
      : null),
  },
  cardDesktop: {
    maxWidth: 540,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  eyebrowRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  eyebrowText: {
    color: '#C6DBEF',
    fontSize: 11,
    fontFamily: fonts.sansSemiBold,
    letterSpacing: 0.3,
    includeFontPadding: false,
  },
  dotsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  dotBtn: {
    height: 4,
    borderRadius: 2,
  },
  dotActive: {
    width: 14,
    backgroundColor: 'rgba(239, 243, 255, 0.9)',
  },
  dotIdle: {
    width: 5,
    backgroundColor: 'rgba(239, 243, 255, 0.32)',
  },
  bodyPress: {
    width: '100%',
  },
  bodyWrap: {
    minHeight: 40,
    justifyContent: 'center',
  },
  bodyText: {
    color: 'rgba(239, 243, 255, 0.94)',
    fontSize: 13,
    lineHeight: 21,
    fontFamily: fonts.sans,
  },
  bodyTextDesktop: {
    fontSize: 13.5,
    lineHeight: 22,
  },
  progressTrack: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: 1.5,
    backgroundColor: 'rgba(239, 243, 255, 0.14)',
  },
  progressFill: {
    height: '100%',
    backgroundColor: 'rgba(158, 202, 225, 0.78)',
  },
});
