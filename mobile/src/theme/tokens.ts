/**
 * Solo Travelling — Commercial Travel Design System Tokens
 * Clean, destination-neutral Light & Dark palettes benchmarked against
 * Agoda, Traveloka, Airbnb, and Google Maps with WCAG AA/AAA contrast.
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
  bg: '#F6F8FB',
  surface: '#FFFFFF',
  surfaceElevated: '#FFFFFF',
  surfaceMuted: '#EEF2F7',
  surfaceSubtle: '#F1F5F9',
  glassSurface: 'rgba(255, 255, 255, 0.96)',
  glassClear: 'rgba(255, 255, 255, 0.92)',
  glassInset: '#F1F5F9',
  glassCanopy: '#0056B8',
  glassRimTop: 'rgba(255, 255, 255, 0.96)',
  glassRimLeft: 'rgba(255, 255, 255, 0.85)',
  glassRimBottom: 'rgba(15, 23, 42, 0.08)',
  glassSheen: 'linear-gradient(180deg, rgba(255,255,255,0.6) 0%, rgba(255,255,255,0) 100%)',
  glassCanopySheen: 'linear-gradient(135deg, rgba(59,158,255,0.28) 0%, rgba(0,86,184,0.12) 100%)',
  backdropVeilTop: 'rgba(246, 248, 251, 0.96)',
  backdropVeilMid: 'rgba(246, 248, 251, 0.98)',
  backdropVeilBottom: '#F6F8FB',
  border: '#E2E8F0',
  borderStrong: '#CBD5E1',
  primary: '#0060C7',
  primaryDark: '#004CA0',
  primarySoft: '#EBF4FF',
  primaryBorder: '#BFDBFE',
  onPrimary: '#FFFFFF',
  pine: '#0060C7',
  pineDark: '#004CA0',
  pineSoft: '#EBF4FF',
  pineBorder: '#BFDBFE',
  onPine: '#FFFFFF',
  coolAccent: '#0369A1',
  coolAccentSoft: '#E0F2FE',
  coolAccentBorder: '#BAE6FD',
  accent: '#CC2F34',
  accentDark: '#A82328',
  accentSoft: '#FFF0F0',
  accentBorder: '#FECACA',
  onAccent: '#FFFFFF',
  heroBg: '#0B3B8C',
  heroSurface: 'rgba(255, 255, 255, 0.14)',
  heroBorder: 'rgba(255, 255, 255, 0.24)',
  heroInk: '#FFFFFF',
  heroSub: '#DBEAFE',
  heroBadgeBg: 'rgba(255, 255, 255, 0.18)',
  heroBadgeText: '#FFFFFF',
  heroPrimaryBtnBg: '#FFFFFF',
  heroPrimaryBtnText: '#0056B8',
  heroSecondaryBtnBg: 'rgba(255, 255, 255, 0.16)',
  heroSecondaryBtnText: '#FFFFFF',
  ink: '#0F172A',
  inkSecondary: '#334155',
  muted: '#4E5D70',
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
  scrim: 'rgba(15, 23, 42, 0.50)',
  floatingBg: 'rgba(255, 255, 255, 0.95)',
  floatingDarkBg: 'rgba(15, 23, 42, 0.82)',
  shadow: '#0F172A',
  white: '#FFFFFF',
  catStay: '#6D28D9',
  catStaySoft: '#F3E8FF',
  catCoffee: '#9A3412',
  catCoffeeSoft: '#FFEDD5',
  catFood: '#C2410C',
  catFoodSoft: '#FFF7ED',
  catSight: '#0056B8',
  catSightSoft: '#EBF4FF',
  catRest: '#0369A1',
  catRestSoft: '#E0F2FE',
  catUtility: '#475569',
  catUtilitySoft: '#F1F5F9',
};

export const darkPalette: AppPalette = {
  scheme: 'dark',
  isDark: true,
  bg: '#0B1220',
  surface: '#131D31',
  surfaceElevated: '#1A2740',
  surfaceMuted: '#1E2D47',
  surfaceSubtle: '#152036',
  glassSurface: 'rgba(19, 29, 49, 0.96)',
  glassClear: 'rgba(19, 29, 49, 0.92)',
  glassInset: '#1A2740',
  glassCanopy: '#0F2B5B',
  glassRimTop: 'rgba(148, 163, 184, 0.22)',
  glassRimLeft: 'rgba(148, 163, 184, 0.14)',
  glassRimBottom: 'rgba(15, 23, 42, 0.45)',
  glassSheen: 'linear-gradient(180deg, rgba(255,255,255,0.06) 0%, rgba(255,255,255,0) 100%)',
  glassCanopySheen: 'linear-gradient(135deg, rgba(59,158,255,0.20) 0%, rgba(15,43,91,0.12) 100%)',
  backdropVeilTop: 'rgba(11, 18, 32, 0.96)',
  backdropVeilMid: 'rgba(11, 18, 32, 0.98)',
  backdropVeilBottom: '#0B1220',
  border: '#253552',
  borderStrong: '#33476B',
  primary: '#3B9EFF',
  primaryDark: '#2584E8',
  primarySoft: '#13284A',
  primaryBorder: '#1E437A',
  onPrimary: '#061529',
  pine: '#3B9EFF',
  pineDark: '#2584E8',
  pineSoft: '#13284A',
  pineBorder: '#1E437A',
  onPine: '#061529',
  coolAccent: '#38BDF8',
  coolAccentSoft: '#0E293D',
  coolAccentBorder: '#1C4B6E',
  accent: '#FF6B6B',
  accentDark: '#FF8A8A',
  accentSoft: '#3A1920',
  accentBorder: '#6B2A35',
  onAccent: '#1F0709',
  heroBg: '#0F2954',
  heroSurface: 'rgba(255, 255, 255, 0.10)',
  heroBorder: 'rgba(148, 163, 184, 0.24)',
  heroInk: '#F8FAFC',
  heroSub: '#BFDBFE',
  heroBadgeBg: 'rgba(59, 158, 255, 0.24)',
  heroBadgeText: '#E0F2FE',
  heroPrimaryBtnBg: '#3B9EFF',
  heroPrimaryBtnText: '#061529',
  heroSecondaryBtnBg: 'rgba(255, 255, 255, 0.12)',
  heroSecondaryBtnText: '#F8FAFC',
  ink: '#F1F5F9',
  inkSecondary: '#CBD5E1',
  muted: '#94A3B8',
  danger: '#F87171',
  dangerSoft: '#35181C',
  dangerBorder: '#692C33',
  dangerSolid: '#DC2626',
  onDangerSolid: '#FFFFFF',
  warning: '#FBBF24',
  warningSoft: '#332510',
  warningBorder: '#664B1F',
  success: '#34D399',
  successSoft: '#103126',
  successBorder: '#1E5E49',
  successSolid: '#15803D',
  onSuccessSolid: '#FFFFFF',
  info: '#38BDF8',
  infoSoft: '#0E293D',
  infoBorder: '#1C4B6E',
  scrim: 'rgba(2, 6, 23, 0.72)',
  floatingBg: 'rgba(19, 29, 49, 0.94)',
  floatingDarkBg: 'rgba(11, 18, 32, 0.90)',
  shadow: '#000000',
  white: '#FFFFFF',
  catStay: '#C4B5FD',
  catStaySoft: '#271E45',
  catCoffee: '#FDBA74',
  catCoffeeSoft: '#362315',
  catFood: '#FB923C',
  catFoodSoft: '#382012',
  catSight: '#3B9EFF',
  catSightSoft: '#13284A',
  catRest: '#38BDF8',
  catRestSoft: '#0E293D',
  catUtility: '#94A3B8',
  catUtilitySoft: '#1E2D47',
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
