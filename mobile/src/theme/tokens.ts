/**
 * Sylvan Liquid Glass × Highland Editorial Design System Tokens
 * 3-Layer Token Architecture (Primitive -> Semantic -> Component)
 * Adaptive Light ("Sương Sớm Rừng Thông") & Dark ("Đêm Rừng Thông Sương") palettes.
 * Pure TypeScript module (no React Native runtime import) so Node tests can verify WCAG contrast directly.
 */

export type ThemeMode = 'system' | 'light' | 'dark';
export type ResolvedScheme = 'light' | 'dark';

export type AppIconName =
  | 'compass'
  | 'search'
  | 'sparkle'
  | 'map'
  | 'user'
  | 'sun'
  | 'moon'
  | 'device'
  | 'home'
  | 'coffee'
  | 'food'
  | 'pine'
  | 'signpost'
  | 'wrench'
  | 'fuel'
  | 'bolt'
  | 'pin'
  | 'navigate'
  | 'arrowLeft'
  | 'arrowRight'
  | 'caretRight'
  | 'caretDown'
  | 'caretUp'
  | 'close'
  | 'check'
  | 'checkCircle'
  | 'plus'
  | 'plusCircle'
  | 'trash'
  | 'refresh'
  | 'swap'
  | 'sliders'
  | 'rain'
  | 'cloudSun'
  | 'cloud'
  | 'storm'
  | 'fog'
  | 'umbrella'
  | 'shield'
  | 'warning'
  | 'info'
  | 'clock'
  | 'calendar'
  | 'wallet'
  | 'tag'
  | 'globe'
  | 'phone'
  | 'send'
  | 'chat'
  | 'book'
  | 'gamepad'
  | 'gps'
  | 'cpu'
  | 'eye'
  | 'eyeOff'
  | 'lock'
  | 'login'
  | 'logout'
  | 'star'
  | 'smile'
  | 'article'
  | 'list'
  | 'grid'
  | 'checkSquare'
  | 'square'
  | 'pushPin'
  | 'gauge'
  | 'bulb'
  | 'medal'
  | 'facebook'
  | 'camera'
  | 'drop'
  | 'leaf'
  | 'trendUp'
  | 'clipboard'
  | 'returnBack'
  | 'broadcast'
  | 'mountains'
  | 'thermometer'
  | 'wind';

/** Layer 1 — Primitive Colors ("Sylvan Frost & Midnight Pine") */
export const primitives = {
  glacier50: '#F4FCFA',
  glacier100: '#E6F1EF',
  glacier150: '#E8F4F2',
  glacier200: '#DCECE9',
  glacier300: '#B6D5D0',
  pine950: '#051918',
  pine900: '#082422',
  pine850: '#0A3430',
  pine800: '#0A4D46',
  pine700: '#14665D',
  pine500: '#269E8C',
  pine400: '#44D4B6',
  pine200: '#B8EFE3',
  pine100: '#DCF6F1',
  alpine700: '#155E7A',
  alpine400: '#6EC6ED',
  alpine100: '#E1F2FA',
  amber800: '#8F3610',
  amber700: '#B84B1C',
  amber400: '#F28C52',
  amber100: '#FDECE3',
  abyss950: '#071313',
  abyss900: '#0B1C1C',
  abyss850: '#102423',
  abyss800: '#162F2E',
  abyss750: '#193432',
  abyss700: '#254846',
} as const;

/** Clean Vietnamese-Native Typography Tokens (BeVietnamPro UI + JetBrainsMono Telemetry) */
export const fonts = {
  serif: 'BeVietnamPro_600SemiBold',
  serifBold: 'BeVietnamPro_700Bold',
  serifItalic: 'BeVietnamPro_500Medium',
  sans: 'BeVietnamPro_400Regular',
  sansMedium: 'BeVietnamPro_500Medium',
  sansSemiBold: 'BeVietnamPro_600SemiBold',
  sansBold: 'BeVietnamPro_700Bold',
  sansExtraBold: 'BeVietnamPro_800ExtraBold',
  mono: 'JetBrainsMono_500Medium',
  monoBold: 'JetBrainsMono_700Bold',
} as const;

/** Motion 8/10 Physics Constants (UI-thread Reanimated) */
export const motion = {
  springDamping: 18,
  springStiffness: 165,
  pillDamping: 20,
  pillStiffness: 210,
  pillMass: 0.8,
  staggerMs: 42,
  maxStaggerIndex: 6,
  pressScale: 0.975,
  parallaxDistance: 28,
} as const;

/** Layer 2 & 3 — Semantic & Liquid Glass Component Tokens */
export interface AppPalette {
  scheme: ResolvedScheme;
  isDark: boolean;
  // Opaque / Reduced-Transparency Base Surfaces
  bg: string;
  surface: string;
  surfaceElevated: string;
  surfaceMuted: string;
  surfaceSubtle: string;
  // Liquid Glass Material Layers
  glassSurface: string;
  glassClear: string;
  glassInset: string;
  glassCanopy: string;
  glassRimTop: string;
  glassRimLeft: string;
  glassRimBottom: string;
  glassSheen: string;
  glassCanopySheen: string;
  backdropVeilTop: string;
  backdropVeilMid: string;
  backdropVeilBottom: string;
  // Borders
  border: string;
  borderStrong: string;
  // Brand Primary (Dalat Pine / Luminous Highland Mint)
  pine: string;
  pineDark: string;
  pineSoft: string;
  pineBorder: string;
  onPine: string;
  // Cool Alpine Secondary
  coolAccent: string;
  coolAccentSoft: string;
  coolAccentBorder: string;
  // Warm Focal Accent (Cau Dat Dawn / Roasted Coffee Amber)
  accent: string;
  accentDark: string;
  accentSoft: string;
  accentBorder: string;
  onAccent: string;
  // Atmospheric Canopy Hero Surface
  heroBg: string;
  heroSurface: string;
  heroBorder: string;
  heroInk: string;
  heroSub: string;
  heroBadgeBg: string;
  heroBadgeText: string;
  heroPrimaryBtnBg: string;
  heroPrimaryBtnText: string;
  heroSecondaryBtnBg: string;
  heroSecondaryBtnText: string;
  // Typography
  ink: string;
  inkSecondary: string;
  muted: string;
  // Semantic Status
  danger: string;
  dangerSoft: string;
  dangerBorder: string;
  dangerSolid: string;
  onDangerSolid: string;
  warning: string;
  warningSoft: string;
  warningBorder: string;
  success: string;
  successSoft: string;
  successBorder: string;
  successSolid: string;
  onSuccessSolid: string;
  info: string;
  infoSoft: string;
  infoBorder: string;
  // Overlays & Utility
  scrim: string;
  floatingBg: string;
  floatingDarkBg: string;
  shadow: string;
  white: string;
  // Category Colors
  catStay: string;
  catStaySoft: string;
  catCoffee: string;
  catCoffeeSoft: string;
  catFood: string;
  catFoodSoft: string;
  catSight: string;
  catSightSoft: string;
  catRest: string;
  catRestSoft: string;
  catUtility: string;
  catUtilitySoft: string;
}

export const lightPalette: AppPalette = {
  scheme: 'light',
  isDark: false,
  bg: '#E6F1EF',
  surface: '#F4FCFA',
  surfaceElevated: '#FAFFFE',
  surfaceMuted: '#DCECE9',
  surfaceSubtle: '#E8F4F2',
  glassSurface: 'rgba(244, 252, 250, 0.76)',
  glassClear: 'rgba(242, 251, 249, 0.66)',
  glassInset: 'rgba(224, 240, 237, 0.62)',
  glassCanopy: 'rgba(10, 52, 48, 0.84)',
  glassRimTop: 'rgba(255, 255, 255, 0.92)',
  glassRimLeft: 'rgba(255, 255, 255, 0.72)',
  glassRimBottom: 'rgba(10, 77, 70, 0.16)',
  glassSheen:
    'linear-gradient(146deg, rgba(255,255,255,0.58) 0%, rgba(255,255,255,0.08) 32%, rgba(255,255,255,0) 64%, rgba(184,239,227,0.22) 100%)',
  glassCanopySheen:
    'linear-gradient(142deg, rgba(184,244,232,0.22) 0%, rgba(184,244,232,0.02) 45%, rgba(5,25,24,0.34) 100%)',
  backdropVeilTop: 'rgba(230, 243, 241, 0.56)',
  backdropVeilMid: 'rgba(226, 241, 238, 0.72)',
  backdropVeilBottom: 'rgba(218, 236, 233, 0.86)',
  border: '#C2DDD8',
  borderStrong: '#9BC1BA',
  pine: '#0A4D46',
  pineDark: '#06332E',
  pineSoft: '#DCF6F1',
  pineBorder: '#9FD9CD',
  onPine: '#F4FCFA',
  coolAccent: '#155E7A',
  coolAccentSoft: '#E1F2FA',
  coolAccentBorder: '#A9D6EA',
  accent: '#B84B1C',
  accentDark: '#8F3610',
  accentSoft: '#FDECE3',
  accentBorder: '#F2C3AA',
  onAccent: '#FFFFFF',
  heroBg: '#0A3430',
  heroSurface: 'rgba(232, 252, 248, 0.13)',
  heroBorder: 'rgba(184, 244, 232, 0.32)',
  heroInk: '#F2FCFA',
  heroSub: '#C4E6DF',
  heroBadgeBg: 'rgba(242, 140, 82, 0.28)',
  heroBadgeText: '#FFEAE0',
  heroPrimaryBtnBg: '#F4FCFA',
  heroPrimaryBtnText: '#08322E',
  heroSecondaryBtnBg: 'rgba(244, 252, 250, 0.16)',
  heroSecondaryBtnText: '#F2FCFA',
  ink: '#082422',
  inkSecondary: '#1B413E',
  muted: '#345854',
  danger: '#B92B27',
  dangerSoft: '#FDECEB',
  dangerBorder: '#F4BEBA',
  dangerSolid: '#B92B27',
  onDangerSolid: '#FFFFFF',
  warning: '#8E5206',
  warningSoft: '#FEF4E3',
  warningBorder: '#EFCE94',
  success: '#116841',
  successSoft: '#E2F6EC',
  successBorder: '#A6DFC3',
  successSolid: '#116841',
  onSuccessSolid: '#FFFFFF',
  info: '#155E7A',
  infoSoft: '#E1F2FA',
  infoBorder: '#A9D6EA',
  scrim: 'rgba(5, 22, 21, 0.52)',
  floatingBg: 'rgba(244, 252, 250, 0.88)',
  floatingDarkBg: 'rgba(8, 34, 32, 0.86)',
  shadow: '#062220',
  white: '#FFFFFF',
  catStay: '#5F3585',
  catStaySoft: '#F2EAFA',
  catCoffee: '#7E4518',
  catCoffeeSoft: '#FAF0E4',
  catFood: '#B03923',
  catFoodSoft: '#FCEBE7',
  catSight: '#0A4D46',
  catSightSoft: '#DCF6F1',
  catRest: '#155E7A',
  catRestSoft: '#E1F2FA',
  catUtility: '#8E5206',
  catUtilitySoft: '#FEF4E3',
};

export const darkPalette: AppPalette = {
  scheme: 'dark',
  isDark: true,
  bg: '#071313',
  surface: '#102423',
  surfaceElevated: '#162F2E',
  surfaceMuted: '#193432',
  surfaceSubtle: '#132A29',
  glassSurface: 'rgba(16, 36, 35, 0.72)',
  glassClear: 'rgba(14, 34, 33, 0.66)',
  glassInset: 'rgba(25, 52, 50, 0.58)',
  glassCanopy: 'rgba(9, 36, 35, 0.84)',
  glassRimTop: 'rgba(184, 244, 232, 0.30)',
  glassRimLeft: 'rgba(184, 244, 232, 0.18)',
  glassRimBottom: 'rgba(68, 212, 182, 0.10)',
  glassSheen:
    'linear-gradient(146deg, rgba(184,244,232,0.16) 0%, rgba(184,244,232,0.03) 34%, rgba(6,19,19,0) 68%, rgba(68,212,182,0.10) 100%)',
  glassCanopySheen:
    'linear-gradient(142deg, rgba(68,212,182,0.18) 0%, rgba(110,198,237,0.05) 48%, rgba(4,14,14,0.38) 100%)',
  backdropVeilTop: 'rgba(6, 18, 18, 0.66)',
  backdropVeilMid: 'rgba(7, 19, 19, 0.78)',
  backdropVeilBottom: 'rgba(5, 15, 15, 0.90)',
  border: '#244543',
  borderStrong: '#34615E',
  pine: '#44D4B6',
  pineDark: '#26B597',
  pineSoft: '#113531',
  pineBorder: '#246359',
  onPine: '#041E1A',
  coolAccent: '#6EC6ED',
  coolAccentSoft: '#112B3B',
  coolAccentBorder: '#245473',
  accent: '#F28C52',
  accentDark: '#FFAF82',
  accentSoft: '#351F14',
  accentBorder: '#693B25',
  onAccent: '#1E0B04',
  heroBg: '#0B2D2B',
  heroSurface: 'rgba(216, 250, 243, 0.10)',
  heroBorder: 'rgba(120, 224, 203, 0.28)',
  heroInk: '#F2FCFA',
  heroSub: '#BAE0D9',
  heroBadgeBg: 'rgba(242, 140, 82, 0.24)',
  heroBadgeText: '#FFDDC9',
  heroPrimaryBtnBg: '#44D4B6',
  heroPrimaryBtnText: '#041E1A',
  heroSecondaryBtnBg: 'rgba(216, 250, 243, 0.13)',
  heroSecondaryBtnText: '#F2FCFA',
  ink: '#EDF8F6',
  inkSecondary: '#BAD6D1',
  muted: '#89B2AC',
  danger: '#FF827A',
  dangerSoft: '#361918',
  dangerBorder: '#692E2B',
  dangerSolid: '#C9382E',
  onDangerSolid: '#FFFFFF',
  warning: '#F5BE58',
  warningSoft: '#352711',
  warningBorder: '#664B21',
  success: '#49D697',
  successSoft: '#113325',
  successBorder: '#216147',
  successSolid: '#147A4B',
  onSuccessSolid: '#FFFFFF',
  info: '#6EC6ED',
  infoSoft: '#112B3B',
  infoBorder: '#245473',
  scrim: 'rgba(3, 10, 10, 0.72)',
  floatingBg: 'rgba(16, 36, 35, 0.88)',
  floatingDarkBg: 'rgba(6, 17, 17, 0.88)',
  shadow: '#000000',
  white: '#FFFFFF',
  catStay: '#C898EE',
  catStaySoft: '#2A1E38',
  catCoffee: '#ECB279',
  catCoffeeSoft: '#332417',
  catFood: '#FF947F',
  catFoodSoft: '#371C17',
  catSight: '#44D4B6',
  catSightSoft: '#113531',
  catRest: '#6EC6ED',
  catRestSoft: '#112B3B',
  catUtility: '#F5BE58',
  catUtilitySoft: '#352711',
};

export const spacing = {
  xxs: 4,
  xs: 8,
  sm: 12,
  md: 16,
  lg: 20,
  xl: 24,
  xxl: 32,
} as const;

export const radius = {
  sm: 10,
  md: 14,
  lg: 18,
  xl: 24,
  xxl: 28,
  pill: 999,
} as const;

export const iconSize = {
  xs: 14,
  sm: 16,
  md: 20,
  lg: 24,
  xl: 28,
} as const;

export const touchTarget = {
  minHeight: 44,
  minWidth: 44,
} as const;

export function resolveThemeScheme(
  mode: ThemeMode,
  systemScheme?: string | null
): ResolvedScheme {
  if (mode === 'light' || mode === 'dark') return mode;
  return systemScheme === 'dark' ? 'dark' : 'light';
}

export function getPalette(scheme: ResolvedScheme): AppPalette {
  return scheme === 'dark' ? darkPalette : lightPalette;
}

export type CategoryMetaItem = {
  label: string;
  short: string;
  icon: AppIconName;
  emoji: string;
  color: string;
  bg: string;
};

export function getCategoryMeta(theme: AppPalette): Record<string, CategoryMetaItem> {
  return {
    STAY: {
      label: 'Lưu trú',
      short: 'Homestay',
      icon: 'home',
      emoji: '🏡',
      color: theme.catStay,
      bg: theme.catStaySoft,
    },
    COFFEE: {
      label: 'Cà phê',
      short: 'Cafe',
      icon: 'coffee',
      emoji: '☕',
      color: theme.catCoffee,
      bg: theme.catCoffeeSoft,
    },
    FOOD: {
      label: 'Ẩm thực',
      short: 'Ăn uống',
      icon: 'food',
      emoji: '🍲',
      color: theme.catFood,
      bg: theme.catFoodSoft,
    },
    SIGHTSEEING: {
      label: 'Tham quan',
      short: 'Khám phá',
      icon: 'pine',
      emoji: '🌲',
      color: theme.catSight,
      bg: theme.catSightSoft,
    },
    EN_ROUTE_REST: {
      label: 'Trạm QL20',
      short: 'Dừng chân',
      icon: 'signpost',
      emoji: '🛣️',
      color: theme.catRest,
      bg: theme.catRestSoft,
    },
    UTILITY: {
      label: 'Xăng & Sửa xe',
      short: 'Cứu hộ',
      icon: 'wrench',
      emoji: '⛽',
      color: theme.catUtility,
      bg: theme.catUtilitySoft,
    },
  };
}

export function getDifficultyMeta(
  theme: AppPalette
): Record<string, { label: string; icon: AppIconName; color: string; bg: string }> {
  return {
    EASY: { label: 'Đường dễ chạy', icon: 'checkCircle', color: theme.success, bg: theme.successSoft },
    MODERATE: { label: 'Có dốc nhẹ', icon: 'trendUp', color: theme.warning, bg: theme.warningSoft },
    STEEP_PASS: { label: 'Đèo / Dốc gắt', icon: 'warning', color: theme.danger, bg: theme.dangerSoft },
  };
}

export function getPhaseMeta(
  theme: AppPalette
): Record<string, { label: string; desc: string; icon: AppIconName; color: string; bg: string }> {
  return {
    PREP: {
      label: 'Chuẩn bị trước chuyến đi',
      desc: 'Kiểm tra xe máy, đồ lạnh và chốt điểm lưu trú trước giờ xuất phát.',
      icon: 'clipboard',
      color: theme.info,
      bg: theme.infoSoft,
    },
    EN_ROUTE_TO_DALAT: {
      label: 'Đang chạy lên Đà Lạt',
      desc: 'Theo dõi chặng QL20 · Đèo Bảo Lộc · Đèo Prenn. Luôn giữ nhịp nghỉ an toàn!',
      icon: 'navigate',
      color: theme.accentDark,
      bg: theme.accentSoft,
    },
    IN_DALAT: {
      label: 'Đang khám phá Đà Lạt',
      desc: 'Tận hưởng không khí cao nguyên. Bấm 1-Tap ADAPT ngay nếu gặp mưa hoặc mệt.',
      icon: 'compass',
      color: theme.pine,
      bg: theme.pineSoft,
    },
    EN_ROUTE_HOME: {
      label: 'Đang trên hành trình về TP.HCM',
      desc: 'Kiểm tra phanh trước khi đổ đèo và tránh chạy quá muộn ban đêm.',
      icon: 'returnBack',
      color: theme.warning,
      bg: theme.warningSoft,
    },
    COMPLETED: {
      label: 'Hoàn thành chuyến đi!',
      desc: 'Chúc mừng bạn về đến nhà an toàn! Xem lại tổng kết hành trình của bạn.',
      icon: 'medal',
      color: theme.success,
      bg: theme.successSoft,
    },
  };
}

export function mapWeatherIconName(rawIcon?: string, rainProbPct = 0): AppIconName {
  const s = (rawIcon || '').trim();
  if (s.includes('⛈') || s.includes('⚡')) return 'storm';
  if (s.includes('🌧') || s.includes('🌦') || rainProbPct >= 55) return 'rain';
  if (s.includes('🌫')) return 'fog';
  if (s.includes('⛅') || s.includes('🌤')) return 'cloudSun';
  if (s.includes('☁')) return 'cloud';
  if (s.includes('☀')) return 'sun';
  if (rainProbPct >= 30) return 'cloudSun';
  return 'sun';
}
