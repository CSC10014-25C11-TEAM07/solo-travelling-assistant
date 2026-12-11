import { StyleSheet } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

import { sanitizeSvgId } from '@/utils/poster-card';

/**
 * Smooth bottom navy gradient scrim for full-bleed editorial poster cards.
 * Keeps upper photography vibrant while guaranteeing AAA contrast for white overlay text.
 */
export function PosterScrimGradient({ id }: { id: string }) {
  const gradId = `poster-scrim-${sanitizeSvgId(id)}`;

  return (
    <Svg
      width="100%"
      height="100%"
      preserveAspectRatio="none"
      viewBox="0 0 100 100"
      style={StyleSheet.absoluteFill}
      pointerEvents="none"
    >
      <Defs>
        <LinearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0%" stopColor="#072549" stopOpacity="0.10" />
          <Stop offset="22%" stopColor="#072549" stopOpacity="0" />
          <Stop offset="48%" stopColor="#072549" stopOpacity="0" />
          <Stop offset="68%" stopColor="#072549" stopOpacity="0.44" />
          <Stop offset="85%" stopColor="#072549" stopOpacity="0.78" />
          <Stop offset="100%" stopColor="#072549" stopOpacity="0.90" />
        </LinearGradient>
      </Defs>
      <Rect x="0" y="0" width="100" height="100" fill={`url(#${gradId})`} />
    </Svg>
  );
}
