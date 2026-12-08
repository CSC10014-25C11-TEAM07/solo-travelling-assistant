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
import { useAppTheme } from '@/theme/ThemeProvider';

const FALLBACK_SKY_PHOTO =
  'https://images.unsplash.com/photo-1469474968028-56623f02e42e?auto=format&fit=crop&w=1080&q=80';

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
  const reducedMotion = useReducedMotion();

  const resolvedUri = resolveAssetUrl(imageUrl) || FALLBACK_SKY_PHOTO;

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
            <Stop offset="0%" stopColor="#D7ECFF" stopOpacity="1" />
            <Stop offset="55%" stopColor="#B8DFFF" stopOpacity="1" />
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
            <Stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.94" />
            <Stop offset="20%" stopColor="#EAF4FF" stopOpacity="0.72" />
            <Stop offset="36%" stopColor="#DCEEFF" stopOpacity="0.22" />
            <Stop offset="56%" stopColor="#DCEEFF" stopOpacity="0.06" />
            <Stop offset="76%" stopColor="#EAF4FF" stopOpacity="0.58" />
            <Stop offset="91%" stopColor={theme.bg} stopOpacity="0.94" />
            <Stop offset="100%" stopColor={theme.bg} stopOpacity="1" />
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
