/**
 * Solo Travelling — Clean White & Light Blue Travel Design System Tokens
 * Light-only palette inspired by modern editorial travel apps with WCAG AA/AAA contrast.
 */

export type ThemeMode = 'light';
export type ResolvedScheme = 'light';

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
  | 'wind'
  | 'heart'
  | 'airplane'
  | 'car'
  | 'bus'
  | 'train'
  | 'suitcase'
  | 'ticket'
  | 'pencil'
  | 'share'
  | 'dotsThree';

export const primitives = {
  slate50: '#F6F8FB',
  slate100: '#EEF2F7',
  slate200: '#E2E8F0',
  slate300: '#CBD5E1',
  slate500: '#64748B',
  slate700: '#334155',
  slate900: '#0F172A',
  navy950: '#0B1220',
  navy900: '#111A2E',
  navy850: '#162238',
  navy800: '#1E2D47',
  cobalt700: '#0056B8',
  cobalt600: '#006CE4',
  cobalt400: '#3B9EFF',
  cobalt100: '#EBF4FF',
  coral700: '#C83237',
  coral600: '#E5484D',
  coral400: '#FF6B6B',
  coral100: '#FFF0F0',
} as const;

/**
 * Unified clean sans-serif typography scale (`Be Vietnam Pro`).
 * Legacy keys (`serif*`, `mono*`) remain as sans-serif weight aliases so all
 * headings, body text, KPIs, timestamps, and badges share one cohesive sans-serif family.
 */
export const fonts = {
  serif: 'BeVietnamPro_600SemiBold',
  serifBold: 'BeVietnamPro_700Bold',
  serifItalic: 'BeVietnamPro_500Medium',
  sans: 'BeVietnamPro_400Regular',
  sansMedium: 'BeVietnamPro_500Medium',
  sansSemiBold: 'BeVietnamPro_600SemiBold',
  sansBold: 'BeVietnamPro_700Bold',
  sansExtraBold: 'BeVietnamPro_800ExtraBold',
  mono: 'BeVietnamPro_500Medium',
  monoBold: 'BeVietnamPro_700Bold',
} as const;

export const motion = {
  springDamping: 20,
  springStiffness: 185,
  pillDamping: 22,
  pillStiffness: 220,
  pillMass: 0.8,
  staggerMs: 32,
  maxStaggerIndex: 5,
  pressScale: 0.98,
  parallaxDistance: 20,
} as const;

export interface AppPalette {
  scheme: ResolvedScheme;
  isDark: boolean;
  bg: string;
  surface: string;
  surfaceElevated: string;
  surfaceMuted: string;
  surfaceSubtle: string;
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
  border: string;
  borderStrong: string;
  // Primary Brand (Travel Cobalt — aliased as `pine` for compatibility)
  primary: string;
  primaryDark: string;
  primarySoft: string;
  primaryBorder: string;
  onPrimary: string;
  pine: string;
  pineDark: string;
  pineSoft: string;
  pineBorder: string;
  onPine: string;
  coolAccent: string;
  coolAccentSoft: string;
  coolAccentBorder: string;
  // Action Coral Accent
  accent: string;
  accentDark: string;
  accentSoft: string;
  accentBorder: string;
  onAccent: string;
  // Hero Surface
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
  bg: '#F2F8FF',
  surface: '#FFFFFF',
  surfaceElevated: '#FFFFFF',
  surfaceMuted: '#E6F2FF',
  surfaceSubtle: '#EDF6FF',
  glassSurface: 'rgba(255, 255, 255, 0.92)',
  glassClear: 'rgba(255, 255, 255, 0.86)',
  glassInset: '#EDF6FF',
  glassCanopy: '#0273C8',
  glassRimTop: 'rgba(255, 255, 255, 0.96)',
  glassRimLeft: 'rgba(255, 255, 255, 0.88)',
  glassRimBottom: 'rgba(2, 115, 200, 0.10)',
  glassSheen: 'linear-gradient(180deg, rgba(255,255,255,0.72) 0%, rgba(235,245,255,0) 100%)',
  glassCanopySheen: 'linear-gradient(135deg, rgba(96,192,255,0.34) 0%, rgba(2,115,200,0.12) 100%)',
  backdropVeilTop: 'rgba(242, 248, 255, 0.94)',
  backdropVeilMid: 'rgba(242, 248, 255, 0.96)',
  backdropVeilBottom: '#F2F8FF',
  border: '#D6E8FB',
  borderStrong: '#B4D4F7',
  primary: '#006EC7',
  primaryDark: '#0056A3',
  primarySoft: '#EBF5FF',
  primaryBorder: '#BAE0FF',
  onPrimary: '#FFFFFF',
  pine: '#006EC7',
  pineDark: '#0056A3',
  pineSoft: '#EBF5FF',
  pineBorder: '#BAE0FF',
  onPine: '#FFFFFF',
  coolAccent: '#026AA7',
  coolAccentSoft: '#E6F6FF',
  coolAccentBorder: '#B3E5FC',
  accent: '#C93A22',
  accentDark: '#A82B16',
  accentSoft: '#FFF2EE',
  accentBorder: '#FECDC3',
  onAccent: '#FFFFFF',
  heroBg: '#0270C4',
  heroSurface: 'rgba(255, 255, 255, 0.18)',
  heroBorder: 'rgba(255, 255, 255, 0.30)',
  heroInk: '#FFFFFF',
  heroSub: '#F0F8FF',
  heroBadgeBg: 'rgba(255, 255, 255, 0.22)',
  heroBadgeText: '#FFFFFF',
  heroPrimaryBtnBg: '#FFFFFF',
  heroPrimaryBtnText: '#0056A3',
  heroSecondaryBtnBg: 'rgba(255, 255, 255, 0.20)',
  heroSecondaryBtnText: '#FFFFFF',
  ink: '#0F243D',
  inkSecondary: '#2D4A68',
  muted: '#4A6480',
  danger: '#B91C1C',
  dangerSoft: '#FEF2F2',
  dangerBorder: '#FECACA',
  dangerSolid: '#B91C1C',
  onDangerSolid: '#FFFFFF',
  warning: '#B45309',
  warningSoft: '#FFFBEB',
  warningBorder: '#FDE68A',
  success: '#15803D',
  successSoft: '#ECFDF5',
  successBorder: '#A7F3D0',
  successSolid: '#15803D',
  onSuccessSolid: '#FFFFFF',
  info: '#0369A1',
  infoSoft: '#E0F2FE',
  infoBorder: '#BAE6FD',
  scrim: 'rgba(15, 36, 61, 0.44)',
  floatingBg: 'rgba(255, 255, 255, 0.94)',
  floatingDarkBg: 'rgba(15, 36, 61, 0.80)',
  shadow: '#0F243D',
  white: '#FFFFFF',
  catStay: '#0062B8',
  catStaySoft: '#E8F4FF',
  catCoffee: '#9A3412',
  catCoffeeSoft: '#FFF4E6',
  catFood: '#C2410C',
  catFoodSoft: '#FFF3EC',
  catSight: '#026AA7',
  catSightSoft: '#E6F6FF',
  catRest: '#0369A1',
  catRestSoft: '#E0F2FE',
  catUtility: '#3B5570',
  catUtilitySoft: '#EDF5FC',
};

// Dark mode is intentionally disabled; alias darkPalette to lightPalette for compatibility.
export const darkPalette: AppPalette = lightPalette;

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
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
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
  _mode?: string | null,
  _systemScheme?: string | null
): ResolvedScheme {
  // Dark mode is permanently disabled; always operate in the clean white & light-blue theme.
  return 'light';
}

export function getPalette(_scheme?: string | null): AppPalette {
  return lightPalette;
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
      short: 'Lưu trú',
      icon: 'home',
      emoji: '🏨',
      color: theme.catStay,
      bg: theme.catStaySoft,
    },
    CAFE: {
      label: 'Cà phê',
      short: 'Cà phê',
      icon: 'coffee',
      emoji: '☕',
      color: theme.catCoffee,
      bg: theme.catCoffeeSoft,
    },
    COFFEE: {
      label: 'Cà phê',
      short: 'Cà phê',
      icon: 'coffee',
      emoji: '☕',
      color: theme.catCoffee,
      bg: theme.catCoffeeSoft,
    },
    FOOD: {
      label: 'Ẩm thực',
      short: 'Ăn uống',
      icon: 'food',
      emoji: '🍽️',
      color: theme.catFood,
      bg: theme.catFoodSoft,
    },
    SIGHTSEEING: {
      label: 'Tham quan',
      short: 'Tham quan',
      icon: 'compass',
      emoji: '📍',
      color: theme.catSight,
      bg: theme.catSightSoft,
    },
    ACTIVITY: {
      label: 'Trải nghiệm',
      short: 'Hoạt động',
      icon: 'ticket',
      emoji: '🎟️',
      color: theme.catSight,
      bg: theme.catSightSoft,
    },
    TRANSPORT: {
      label: 'Di chuyển',
      short: 'Di chuyển',
      icon: 'navigate',
      emoji: '🚗',
      color: theme.catRest,
      bg: theme.catRestSoft,
    },
    NOTE: {
      label: 'Ghi chú',
      short: 'Ghi chú',
      icon: 'clipboard',
      emoji: '📝',
      color: theme.catUtility,
      bg: theme.catUtilitySoft,
    },
    REST_STOP: {
      label: 'Trạm dừng chân',
      short: 'Trạm dừng',
      icon: 'signpost',
      emoji: '🛣️',
      color: '#0369A1',
      bg: '#F0F9FF',
    },
    EN_ROUTE_REST: {
      label: 'Trạm dừng chân',
      short: 'Trạm dừng',
      icon: 'signpost',
      emoji: '🛣️',
      color: '#0369A1',
      bg: '#F0F9FF',
    },
    EV_CHARGING: {
      label: 'Trạm sạc EV',
      short: 'Trạm sạc EV',
      icon: 'bolt',
      emoji: '⚡',
      color: '#047857',
      bg: '#ECFDF5',
    },
    FUEL: {
      label: 'Cây xăng',
      short: 'Cây xăng',
      icon: 'fuel',
      emoji: '⛽',
      color: '#B45309',
      bg: '#FFFBEB',
    },
    REPAIR: {
      label: 'Sửa xe / Vá vỏ',
      short: 'Sửa xe',
      icon: 'wrench',
      emoji: '🔧',
      color: '#334155',
      bg: '#F1F5F9',
    },
    RENTAL: {
      label: 'Dịch vụ thuê xe',
      short: 'Thuê xe',
      icon: 'car',
      emoji: '🚗',
      color: '#0369A1',
      bg: '#F0F9FF',
    },
    MEDICAL: {
      label: 'Y tế / Bệnh viện',
      short: 'Y tế',
      icon: 'shield',
      emoji: '🏥',
      color: '#B91C1C',
      bg: '#FEF2F2',
    },
    UTILITY: {
      label: 'Tiện ích',
      short: 'Tiện ích',
      icon: 'shield',
      emoji: '🏥',
      color: theme.catUtility,
      bg: theme.catUtilitySoft,
    },
  };
}

export function getDifficultyMeta(
  theme: AppPalette
): Record<string, { label: string; icon: AppIconName; color: string; bg: string }> {
  return {
    EASY: { label: 'Dễ tiếp cận', icon: 'checkCircle', color: theme.success, bg: theme.successSoft },
    MODERATE: { label: 'Ngoại ô / Đồi nhẹ', icon: 'trendUp', color: theme.warning, bg: theme.warningSoft },
    STEEP_PASS: { label: 'Đường đèo / Dốc', icon: 'warning', color: theme.danger, bg: theme.dangerSoft },
  };
}

export function getPhaseMeta(
  theme: AppPalette
): Record<string, { label: string; desc: string; icon: AppIconName; color: string; bg: string }> {
  return {
    PLANNING: {
      label: 'Đang lên kế hoạch',
      desc: 'Hoàn thiện lịch trình, lưu trú và danh sách chuẩn bị.',
      icon: 'clipboard',
      color: theme.info,
      bg: theme.infoSoft,
    },
    ACTIVE: {
      label: 'Sẵn sàng khởi hành',
      desc: 'Theo dõi lịch trình, bản đồ tuyến đường và chi tiêu thực tế.',
      icon: 'compass',
      color: theme.primary,
      bg: theme.primarySoft,
    },
    COMPLETED: {
      label: 'Đã hoàn thành',
      desc: 'Xem lại các điểm đã đến và tổng kết chi phí chuyến đi.',
      icon: 'medal',
      color: theme.success,
      bg: theme.successSoft,
    },
  };
}

export function mapWeatherIconName(rawIcon?: string, rainProbPct = 0): AppIconName {
  const s = (rawIcon || '').trim().toUpperCase();
  if (s === 'STORM' || s.includes('⛈') || s.includes('⚡')) return 'storm';
  if (s === 'RAIN' || s === 'LIGHT_RAIN' || s.includes('🌧') || s.includes('🌦') || rainProbPct >= 55) return 'rain';
  if (s === 'FOG' || s.includes('🌫')) return 'fog';
  if (s === 'PARTLY_CLOUDY' || s.includes('⛅') || s.includes('🌤')) return 'cloudSun';
  if (s === 'CLOUD' || s.includes('☁')) return 'cloud';
  if (s === 'SUN' || s.includes('☀')) return 'sun';
  if (rainProbPct >= 35) return 'cloudSun';
  return 'sun';
}
