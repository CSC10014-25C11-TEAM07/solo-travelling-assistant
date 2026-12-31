import React from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Circle, G, Line, Path, Polygon } from 'react-native-svg';

import type { AchievementTierV3 } from '@/services/travel-api';

export type AchievementCrestSvgProps = {
  tier: AchievementTierV3;
  icon: string;
  size?: number;
};

const TIER_STYLES: Record<
  AchievementTierV3,
  { outer: string; inner: string; rim: string; iconColor: string; starFill: string }
> = {
  GOLD: {
    outer: '#FEF08A',
    inner: '#FDE047',
    rim: '#CA8A04',
    iconColor: '#713F12',
    starFill: '#CA8A04',
  },
  SILVER: {
    outer: '#E2E8F0',
    inner: '#F8FAFC',
    rim: '#475569',
    iconColor: '#1E293B',
    starFill: '#64748B',
  },
  BRONZE: {
    outer: '#FED7AA',
    inner: '#FFEDD5',
    rim: '#C2410C',
    iconColor: '#7C2D12',
    starFill: '#EA580C',
  },
  LOCKED: {
    outer: '#F1F5F9',
    inner: '#F8FAFC',
    rim: '#CBD5E1',
    iconColor: '#94A3B8',
    starFill: '#CBD5E1',
  },
};

function renderGlyph(icon: string, color: string) {
  switch (icon) {
    case 'sunrise':
      return (
        <G stroke={color} strokeWidth={2.2} fill="none" strokeLinecap="round" strokeLinejoin="round">
          <Path d="M24 44 H56" />
          <Path d="M30 44 A10 10 0 0 1 50 44" />
          <Line x1="40" y1="24" x2="40" y2="29" />
          <Line x1="28" y1="30" x2="31" y2="33" />
          <Line x1="52" y1="30" x2="49" y2="33" />
        </G>
      );
    case 'coffee':
      return (
        <G stroke={color} strokeWidth={2.2} fill="none" strokeLinecap="round" strokeLinejoin="round">
          <Path d="M28 33 H48 V43 A7 7 0 0 1 41 50 H35 A7 7 0 0 1 28 43 Z" />
          <Path d="M48 35 H52 A4 4 0 0 1 52 43 H48" />
          <Line x1="34" y1="25" x2="34" y2="29" />
          <Line x1="42" y1="25" x2="42" y2="29" />
        </G>
      );
    case 'utensils':
      return (
        <G stroke={color} strokeWidth={2.2} fill="none" strokeLinecap="round" strokeLinejoin="round">
          <Line x1="33" y1="25" x2="33" y2="52" />
          <Path d="M29 25 V33 A4 4 0 0 0 37 33 V25" />
          <Path d="M47 25 V52" />
          <Path d="M47 25 A5 5 0 0 1 52 30 V37 H47" />
        </G>
      );
    case 'landmark':
      return (
        <G stroke={color} strokeWidth={2.2} fill="none" strokeLinecap="round" strokeLinejoin="round">
          <Path d="M25 50 H55" />
          <Path d="M27 34 L40 25 L53 34 Z" />
          <Line x1="31" y1="34" x2="31" y2="50" />
          <Line x1="40" y1="34" x2="40" y2="50" />
          <Line x1="49" y1="34" x2="49" y2="50" />
        </G>
      );
    case 'trees':
      return (
        <G stroke={color} strokeWidth={2.2} fill="none" strokeLinecap="round" strokeLinejoin="round">
          <Path d="M40 23 L30 37 H35 L27 47 H53 L45 37 H50 Z" />
          <Line x1="40" y1="47" x2="40" y2="53" />
        </G>
      );
    case 'target':
      return (
        <G stroke={color} strokeWidth={2.2} fill="none" strokeLinecap="round" strokeLinejoin="round">
          <Circle cx="40" cy="39" r="13" />
          <Circle cx="40" cy="39" r="7" />
          <Circle cx="40" cy="39" r="2" fill={color} />
        </G>
      );
    case 'wallet':
      return (
        <G stroke={color} strokeWidth={2.2} fill="none" strokeLinecap="round" strokeLinejoin="round">
          <Path d="M26 30 H52 A2 2 0 0 1 54 32 V48 A2 2 0 0 1 52 50 H26 A2 2 0 0 1 24 48 V32 A2 2 0 0 1 26 30 Z" />
          <Path d="M44 37 H54 V43 H44 A3 3 0 0 1 44 37 Z" />
        </G>
      );
    case 'cloud_sun':
      return (
        <G stroke={color} strokeWidth={2.2} fill="none" strokeLinecap="round" strokeLinejoin="round">
          <Path d="M31 48 H50 A6 6 0 0 0 51 36 A8 8 0 0 0 36 33 A6 6 0 0 0 31 48 Z" />
          <Line x1="48" y1="25" x2="50" y2="28" />
          <Line x1="55" y1="30" x2="52" y2="32" />
        </G>
      );
    case 'globe':
      return (
        <G stroke={color} strokeWidth={2.1} fill="none" strokeLinecap="round" strokeLinejoin="round">
          <Circle cx="40" cy="39" r="13" />
          <Path d="M27 39 H53" />
          <Path d="M40 26 C45 31 45 47 40 52 C35 47 35 31 40 26 Z" />
        </G>
      );
    case 'route':
      return (
        <G stroke={color} strokeWidth={2.2} fill="none" strokeLinecap="round" strokeLinejoin="round">
          <Circle cx="29" cy="48" r="3" />
          <Circle cx="51" cy="29" r="3" />
          <Path d="M32 48 H42 A4 4 0 0 0 46 44 V35 A4 4 0 0 1 50 31" />
        </G>
      );
    default:
      return (
        <G stroke={color} strokeWidth={2.2} fill="none" strokeLinecap="round" strokeLinejoin="round">
          <Circle cx="40" cy="39" r="12" />
          <Polygon points="40,30 43.5,39 40,48 36.5,39" fill={color} opacity={0.22} />
          <Polygon points="40,30 43.5,39 40,48 36.5,39" />
        </G>
      );
  }
}

export function AchievementCrestSvg({ tier, icon, size = 56 }: AchievementCrestSvgProps) {
  const palette = TIER_STYLES[tier] ?? TIER_STYLES.LOCKED;
  const starCount = tier === 'GOLD' ? 3 : tier === 'SILVER' ? 2 : tier === 'BRONZE' ? 1 : 0;

  return (
    <View style={[styles.wrap, { width: size, height: size }]}>
      <Svg width={size} height={size} viewBox="0 0 80 80">
        {/* Shield / Medallion outer polygon */}
        <Polygon
          points="40,5 70,21 70,55 40,74 10,55 10,21"
          fill={palette.outer}
          stroke={palette.rim}
          strokeWidth={2.6}
          strokeLinejoin="round"
        />
        {/* Inner inset facet */}
        <Polygon
          points="40,11 64,24 64,52 40,68 16,52 16,24"
          fill={palette.inner}
          stroke={palette.rim}
          strokeWidth={1.1}
          strokeOpacity={0.55}
          strokeLinejoin="round"
        />

        {/* Center Glyph */}
        {renderGlyph(icon, palette.iconColor)}

        {/* Tier pips at bottom */}
        {starCount > 0 && (
          <G>
            {Array.from({ length: starCount }).map((_, idx) => {
              const offset = (idx - (starCount - 1) / 2) * 9;
              return <Circle key={idx} cx={40 + offset} cy={61} r={2.5} fill={palette.starFill} />;
            })}
          </G>
        )}
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    alignItems: 'center',
    justifyContent: 'center',
  },
});
