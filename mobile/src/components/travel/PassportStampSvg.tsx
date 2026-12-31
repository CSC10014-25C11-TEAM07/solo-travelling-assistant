import React from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Circle, Ellipse, G, Line, Path, Polygon, Rect, Text as SvgText } from 'react-native-svg';

import type { VerificationTierV3 } from '@/services/travel-api';

export type PassportStampSvgProps = {
  code: string;
  destinationName: string;
  region?: string;
  dateText?: string;
  tier: VerificationTierV3;
  shape?: 'CIRCLE' | 'OVAL' | 'HEXAGON' | string;
  motif?: string;
  accent?: string;
  tripsCount?: number;
  size?: number;
};

function renderMotif(motif: string, color: string) {
  switch (motif) {
    case 'PINE':
      return (
        <G stroke={color} strokeWidth={1.6} fill="none" strokeLinecap="round" strokeLinejoin="round">
          <Path d="M60 25 L52 36 H56 L49 46 H71 L64 36 H68 Z" />
          <Line x1="60" y1="46" x2="60" y2="51" />
        </G>
      );
    case 'BRIDGE_SEA':
    case 'BAY':
      return (
        <G stroke={color} strokeWidth={1.6} fill="none" strokeLinecap="round" strokeLinejoin="round">
          <Path d="M44 43 Q52 31 60 43 Q68 31 76 43" />
          <Path d="M43 48 Q51 45 60 48 Q69 51 77 48" />
        </G>
      );
    case 'LANTERN':
      return (
        <G stroke={color} strokeWidth={1.6} fill="none" strokeLinecap="round" strokeLinejoin="round">
          <Line x1="60" y1="24" x2="60" y2="29" />
          <Ellipse cx="60" cy="38" rx="9" ry="9" />
          <Line x1="60" y1="29" x2="60" y2="47" />
          <Line x1="56" y1="47" x2="64" y2="47" />
        </G>
      );
    case 'ISLAND':
      return (
        <G stroke={color} strokeWidth={1.6} fill="none" strokeLinecap="round" strokeLinejoin="round">
          <Circle cx="68" cy="30" r="4" />
          <Path d="M45 45 Q60 36 75 45" />
          <Path d="M43 49 Q52 46 60 49 Q68 52 77 49" />
        </G>
      );
    case 'HERITAGE':
    case 'CITY':
      return (
        <G stroke={color} strokeWidth={1.6} fill="none" strokeLinecap="round" strokeLinejoin="round">
          <Path d="M46 47 H74" />
          <Path d="M50 47 V35 L60 28 L70 35 V47" />
          <Line x1="56" y1="47" x2="56" y2="39" />
          <Line x1="64" y1="47" x2="64" y2="39" />
        </G>
      );
    case 'MOUNTAIN':
      return (
        <G stroke={color} strokeWidth={1.6} fill="none" strokeLinecap="round" strokeLinejoin="round">
          <Path d="M44 47 L56 29 L64 41 L69 34 L77 47 Z" />
        </G>
      );
    default:
      return (
        <G stroke={color} strokeWidth={1.6} fill="none" strokeLinecap="round" strokeLinejoin="round">
          <Circle cx="60" cy="38" r="10" />
          <Polygon points="60,30 63,38 60,46 57,38" fill={color} opacity={0.25} />
          <Polygon points="60,30 63,38 60,46 57,38" />
        </G>
      );
  }
}

export function PassportStampSvg({
  code,
  destinationName,
  dateText,
  tier,
  shape = 'CIRCLE',
  motif = 'COMPASS',
  accent = '#08519C',
  tripsCount = 1,
  size = 116,
}: PassportStampSvgProps) {
  const isVerified = tier === 'VERIFIED';
  const isPartial = tier === 'PARTIALLY_VERIFIED';

  const ink = isVerified ? accent : isPartial ? '#3182BD' : '#64748B';
  const bgTint = isVerified ? `${accent}14` : isPartial ? '#EFF3FF' : '#F8FAFC';
  const sealRing = isVerified ? '#CA8A04' : isPartial ? '#6BAED6' : '#94A3B8';
  const safeCode = (code || 'TRV').toUpperCase().slice(0, 3);
  const shortDest =
    destinationName.length > 14 ? `${destinationName.slice(0, 13).trim()}…` : destinationName;
  const formattedDate = dateText ? dateText.slice(0, 10) : '';
  const tierTag = isVerified ? 'VERIFIED' : isPartial ? 'COMPLETED' : 'JOURNAL';

  return (
    <View style={[styles.wrap, { width: size, height: size }]}>
      <Svg width={size} height={size} viewBox="0 0 120 120">
        {shape === 'HEXAGON' ? (
          <>
            <Polygon
              points="60,6 108,33 108,87 60,114 12,87 12,33"
              fill={bgTint}
              stroke={ink}
              strokeWidth={2.4}
            />
            <Polygon
              points="60,12 102,36 102,84 60,108 18,84 18,36"
              fill="none"
              stroke={sealRing}
              strokeWidth={1.1}
              strokeDasharray={isVerified ? '4 2' : '3 3'}
            />
          </>
        ) : shape === 'OVAL' ? (
          <>
            <Rect
              x={8}
              y={14}
              width={104}
              height={92}
              rx={38}
              fill={bgTint}
              stroke={ink}
              strokeWidth={2.4}
            />
            <Rect
              x={14}
              y={20}
              width={92}
              height={80}
              rx={32}
              fill="none"
              stroke={sealRing}
              strokeWidth={1.1}
              strokeDasharray={isVerified ? '4 2' : '3 3'}
            />
          </>
        ) : (
          <>
            <Circle cx="60" cy="60" r="53" fill={bgTint} stroke={ink} strokeWidth={2.4} />
            <Circle
              cx="60"
              cy="60"
              r="47"
              fill="none"
              stroke={sealRing}
              strokeWidth={1.2}
              strokeDasharray={isVerified ? '4 2' : '3 3'}
            />
          </>
        )}

        {/* Top Motif */}
        {renderMotif(motif, ink)}

        {/* IATA / Destination 3-Letter Code */}
        <SvgText
          x="60"
          y="71"
          fill={ink}
          fontSize="21"
          fontWeight="800"
          textAnchor="middle"
          letterSpacing="2.4"
        >
          {safeCode}
        </SvgText>

        {/* Destination Name */}
        <SvgText
          x="60"
          y="85"
          fill={ink}
          fontSize="9"
          fontWeight="700"
          textAnchor="middle"
        >
          {shortDest}
        </SvgText>

        {/* Date or Verification Label */}
        <SvgText
          x="60"
          y="97"
          fill={isVerified ? '#A16207' : ink}
          fontSize="7"
          fontWeight="700"
          textAnchor="middle"
          letterSpacing="0.8"
        >
          {formattedDate ? `${tierTag} · ${formattedDate.slice(2)}` : tierTag}
        </SvgText>

        {/* Visit counter badge when > 1 */}
        {tripsCount > 1 && (
          <G>
            <Circle cx="96" cy="24" r="11" fill={ink} />
            <SvgText
              x="96"
              y="28"
              fill="#FFFFFF"
              fontSize="9"
              fontWeight="800"
              textAnchor="middle"
            >
              ×{tripsCount}
            </SvgText>
          </G>
        )}

        {/* Verified seal check badge */}
        {isVerified && tripsCount <= 1 && (
          <G>
            <Circle cx="96" cy="24" r="10" fill="#0E7A56" />
            <Path
              d="M91.5 24 L94.8 27.3 L100.8 20.8"
              stroke="#FFFFFF"
              strokeWidth={2}
              fill="none"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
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
