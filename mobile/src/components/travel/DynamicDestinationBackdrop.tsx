import { Image } from 'expo-image';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

import { resolveAssetUrl } from '@/features/plan/api';
import { useDesktopLayout } from '@/hooks/use-desktop-layout';
import { useAppTheme } from '@/theme/ThemeProvider';
import { optimizePreviewImageUrl } from '@/utils/image-url';

const FALLBACK_SKY_PHOTO =
  'https://images.unsplash.com/photo-1469474968028-56623f02e42e?auto=format&fit=crop&w=1920&q=88';

/**
 * Dynamic full-bleed destination background with smooth crossfade transitions and
 * airy white & light-blue atmospheric mist veils (inspired by the AEROFLY editorial template).
 */
export function DynamicDestinationBackdrop({
  imageUrl,
  destinationKey,
  height = 460,
}: {
  imageUrl?: string | null;
  destinationKey: string;
  height?: number;
}) {
  const { theme } = useAppTheme();
  const { isDesktop } = useDesktopLayout();
  const reducedMotion = useReducedMotion();

  const resolvedUri =
    optimizePreviewImageUrl(resolveAssetUrl(imageUrl), { isDesktop, variant: 'hero' }) ||
    FALLBACK_SKY_PHOTO;

  const [currentLayer, setCurrentLayer] = useState({ key: destinationKey, uri: resolvedUri });
  const [previousLayer, setPreviousLayer] = useState<{ key: string; uri: string } | null>(null);
  const fade = useSharedValue(1);

  // Detect destination/image change during render (React Compiler safe)
  if (currentLayer.uri !== resolvedUri || currentLayer.key !== destinationKey) {
    setPreviousLayer(currentLayer);
    setCurrentLayer({ key: destinationKey, uri: resolvedUri });
  }

  useEffect(() => {
    if (!previousLayer) return;
    if (reducedMotion) {
      fade.set(1);
      return;
    }
    fade.set(0);
    fade.set(
      withTiming(1, {
        duration: 480,
        easing: Easing.out(Easing.cubic),
      })
    );
  }, [currentLayer.key, currentLayer.uri, previousLayer, reducedMotion, fade]);

  const incomingStyle = useAnimatedStyle(() => ({
    opacity: fade.value,
  }));

  const gradId = `dest-veil-${destinationKey.replace(/[^a-z0-9]/gi, '') || 'default'}`;
  const baseGradId = `sky-base-${destinationKey.replace(/[^a-z0-9]/gi, '') || 'default'}`;
  const veilStops = isDesktop
    ? [
        { offset: '0%', stopColor: '#EFF3FF', stopOpacity: '0.97' },
        { offset: '25%', stopColor: '#EFF3FF', stopOpacity: '0.92' },
        { offset: '37%', stopColor: '#EFF3FF', stopOpacity: '0.66' },
        { offset: '49%', stopColor: '#C6DBEF', stopOpacity: '0.18' },
        { offset: '62%', stopColor: '#C6DBEF', stopOpacity: '0.05' },
        { offset: '82%', stopColor: '#EFF3FF', stopOpacity: '0.68' },
        { offset: '94%', stopColor: theme.bg, stopOpacity: '0.96' },
        { offset: '100%', stopColor: theme.bg, stopOpacity: '1' },
      ]
    : [
        { offset: '0%', stopColor: '#EFF3FF', stopOpacity: '0.98' },
        { offset: '26%', stopColor: '#EFF3FF', stopOpacity: '0.92' },
        { offset: '39%', stopColor: '#EFF3FF', stopOpacity: '0.68' },
        { offset: '51%', stopColor: '#C6DBEF', stopOpacity: '0.20' },
        { offset: '64%', stopColor: '#C6DBEF', stopOpacity: '0.06' },
        { offset: '79%', stopColor: '#EFF3FF', stopOpacity: '0.66' },
        { offset: '92%', stopColor: theme.bg, stopOpacity: '0.96' },
        { offset: '100%', stopColor: theme.bg, stopOpacity: '1' },
      ];

  return (
    <View
      pointerEvents="none"
      style={[styles.container, { height, backgroundColor: theme.surfaceMuted }]}
    >
      {/* Luminous light-blue sky base visible while streaming */}
      <Svg
        width="100%"
        height="100%"
        preserveAspectRatio="none"
        viewBox="0 0 100 100"
        style={StyleSheet.absoluteFill}
      >
        <Defs>
          <LinearGradient id={baseGradId} x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0%" stopColor="#9ECAE1" stopOpacity="1" />
            <Stop offset="55%" stopColor="#C6DBEF" stopOpacity="1" />
            <Stop offset="100%" stopColor={theme.bg} stopOpacity="1" />
          </LinearGradient>
        </Defs>
        <Rect x="0" y="0" width="100" height="100" fill={`url(#${baseGradId})`} />
      </Svg>

      {/* Outgoing backdrop layer kept underneath for seamless crossfade */}
      {previousLayer && (
        <Image
          source={{ uri: previousLayer.uri }}
          contentFit="cover"
          contentPosition="center"
          style={StyleSheet.absoluteFill}
        />
      )}

      {/* Incoming destination backdrop fading smoothly over the previous one */}
      <Animated.View style={[StyleSheet.absoluteFill, incomingStyle]}>
        <Image
          key={currentLayer.uri}
          source={{ uri: currentLayer.uri }}
          contentFit="cover"
          contentPosition="center"
          transition={260}
          style={StyleSheet.absoluteFill}
        />
      </Animated.View>

      {/* Soft white & sky-blue atmospheric mist gradient top & bottom (AEROFLY style) */}
      <Svg
        width="100%"
        height="100%"
        preserveAspectRatio="none"
        viewBox="0 0 100 100"
        style={StyleSheet.absoluteFill}
      >
        <Defs>
          <LinearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            {veilStops.map(stop => (
              <Stop
                key={stop.offset}
                offset={stop.offset}
                stopColor={stop.stopColor}
                stopOpacity={stop.stopOpacity}
              />
            ))}
          </LinearGradient>
        </Defs>
        <Rect x="0" y="0" width="100" height="100" fill={`url(#${gradId})`} />
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    overflow: 'hidden',
  },
});
