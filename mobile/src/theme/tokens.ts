/**
 * Solo Travelling — Monochromatic 6-Shade Blue Flat Design System Tokens
 * Exact palette: #EFF3FF · #C6DBEF · #9ECAE1 · #6BAED6 · #3182BD · #08519C
 * Light-only flat palette with WCAG AA/AAA contrast across every interactive surface.
 */

export const BLUE_PALETTE = {
  ice: '#EFF3FF',
  mist: '#C6DBEF',
  sky: '#9ECAE1',
  azure: '#6BAED6',
  steel: '#3182BD',
  navy: '#08519C',
} as const;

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
  slate50: '#EFF3FF',
  slate100: '#C6DBEF',
  slate200: '#9ECAE1',
  slate300: '#6BAED6',
  slate500: '#335375',
  slate700: '#1E4068',
  slate900: '#072549',
  navy950: '#072549',
  navy900: '#08519C',
  navy850: '#163A63',
  navy800: '#1E4068',
  cobalt700: '#08519C',
  cobalt600: '#3182BD',
  cobalt400: '#6BAED6',
  cobalt100: '#EFF3FF',
  coral700: '#B91C1C',
  coral600: '#DC2626',
  coral400: '#FF5A5F',
  coral100: '#FEF2F2',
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

/**
 * Editorial handwritten script accent font (full Vietnamese glyph support)
 * reserved strictly for the aesthetic destination hero title (e.g. "Đà Lạt").
 */
export const displayFonts = {
  handwrittenSemiBold: 'DancingScript_600SemiBold',
  handwritten: 'DancingScript_700Bold',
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
  // Exact 6-Shade Monochromatic Blue Palette Tokens
  paletteIce: string;
  paletteMist: string;
  paletteSky: string;
  paletteAzure: string;
  paletteSteel: string;
  paletteNavy: string;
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
  bg: BLUE_PALETTE.ice,
  surface: '#FFFFFF',
  surfaceElevated: '#FFFFFF',
  surfaceMuted: BLUE_PALETTE.mist,
  surfaceSubtle: BLUE_PALETTE.ice,
  glassSurface: '#FFFFFF',
  glassClear: '#FFFFFF',
  glassInset: BLUE_PALETTE.ice,
  glassCanopy: BLUE_PALETTE.navy,
  glassRimTop: '#FFFFFF',
  glassRimLeft: '#FFFFFF',
  glassRimBottom: BLUE_PALETTE.mist,
  glassSheen: 'none',
  glassCanopySheen: 'none',
  backdropVeilTop: 'rgba(239, 243, 255, 0.94)',
  backdropVeilMid: 'rgba(239, 243, 255, 0.96)',
  backdropVeilBottom: BLUE_PALETTE.ice,
  border: BLUE_PALETTE.mist,
  borderStrong: BLUE_PALETTE.sky,
  primary: BLUE_PALETTE.navy,
  primaryDark: '#063B73',
  primarySoft: BLUE_PALETTE.mist,
  primaryBorder: BLUE_PALETTE.sky,
  onPrimary: '#FFFFFF',
  pine: BLUE_PALETTE.navy,
  pineDark: '#063B73',
  pineSoft: BLUE_PALETTE.mist,
  pineBorder: BLUE_PALETTE.sky,
  onPine: '#FFFFFF',
  coolAccent: BLUE_PALETTE.steel,
  coolAccentSoft: BLUE_PALETTE.ice,
  coolAccentBorder: BLUE_PALETTE.sky,
  accent: '#1F639B',
  accentDark: BLUE_PALETTE.navy,
  accentSoft: BLUE_PALETTE.mist,
  accentBorder: BLUE_PALETTE.azure,
  onAccent: '#FFFFFF',
  heroBg: BLUE_PALETTE.navy,
  heroSurface: 'rgba(239, 243, 255, 0.16)',
  heroBorder: 'rgba(198, 219, 239, 0.36)',
  heroInk: '#FFFFFF',
  heroSub: BLUE_PALETTE.ice,
  heroBadgeBg: 'rgba(239, 243, 255, 0.22)',
  heroBadgeText: '#FFFFFF',
  heroPrimaryBtnBg: '#FFFFFF',
  heroPrimaryBtnText: BLUE_PALETTE.navy,
  heroSecondaryBtnBg: 'rgba(239, 243, 255, 0.18)',
  heroSecondaryBtnText: '#FFFFFF',
  ink: '#072549',
  inkSecondary: '#1E4068',
  muted: '#335375',
  danger: '#B91C1C',
  dangerSoft: '#FEF2F2',
  dangerBorder: '#FECACA',
  dangerSolid: '#B91C1C',
  onDangerSolid: '#FFFFFF',
  warning: '#9A4B08',
  warningSoft: '#FFFBEB',
  warningBorder: '#FDE68A',
  success: '#157A3B',
  successSoft: '#ECFDF5',
  successBorder: '#A7F3D0',
  successSolid: '#157A3B',
  onSuccessSolid: '#FFFFFF',
  info: BLUE_PALETTE.navy,
  infoSoft: BLUE_PALETTE.mist,
  infoBorder: BLUE_PALETTE.sky,
  scrim: 'rgba(7, 37, 73, 0.48)',
  floatingBg: '#FFFFFF',
  floatingDarkBg: 'rgba(7, 37, 73, 0.84)',
  shadow: '#072549',
  white: '#FFFFFF',
  paletteIce: BLUE_PALETTE.ice,
  paletteMist: BLUE_PALETTE.mist,
  paletteSky: BLUE_PALETTE.sky,
  paletteAzure: BLUE_PALETTE.azure,
  paletteSteel: BLUE_PALETTE.steel,
  paletteNavy: BLUE_PALETTE.navy,
  catStay: BLUE_PALETTE.navy,
  catStaySoft: BLUE_PALETTE.mist,
  catCoffee: '#1E4068',
  catCoffeeSoft: BLUE_PALETTE.ice,
  catFood: '#08519C',
  catFoodSoft: BLUE_PALETTE.ice,
  catSight: BLUE_PALETTE.navy,
  catSightSoft: BLUE_PALETTE.mist,
  catRest: '#1F639B',
  catRestSoft: BLUE_PALETTE.ice,
  catUtility: '#1E4068',
  catUtilitySoft: BLUE_PALETTE.mist,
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

/**
 * Unified flat geometric tokens shared across every tab, detail page, and modal sheet
 * so cards, controls, chips, badges, inputs, and sheet chrome share one visual rhythm.
 */
export const surfaceMetrics = {
  chipRadius: 8,
  controlRadius: 10,
  tileRadius: 12,
  cardRadius: 14,
  sheetRadius: 20,
  toastRadius: 10,
  inputHeight: 44,
  toolbarHeight: 40,
  chipHeight: 32,
  badgeHeight: 24,
  closeBtnSize: 36,
  iconBoxSize: 34,
  iconBoxRadius: 8,
  screenTitleSize: 22,
  screenTitleLineHeight: 30,
  sectionTitleSize: 17,
  sectionTitleLineHeight: 24,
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
      color: BLUE_PALETTE.navy,
      bg: BLUE_PALETTE.ice,
    },
    EN_ROUTE_REST: {
      label: 'Trạm dừng chân',
      short: 'Trạm dừng',
      icon: 'signpost',
      emoji: '🛣️',
      color: BLUE_PALETTE.navy,
      bg: BLUE_PALETTE.ice,
    },
    EV_CHARGING: {
      label: 'Trạm sạc EV',
      short: 'Trạm sạc EV',
      icon: 'bolt',
      emoji: '⚡',
      color: '#157A3B',
      bg: '#ECFDF5',
    },
    FUEL: {
      label: 'Cây xăng',
      short: 'Cây xăng',
      icon: 'fuel',
      emoji: '⛽',
      color: '#9A4B08',
      bg: '#FFFBEB',
    },
    REPAIR: {
      label: 'Sửa xe / Vá vỏ',
      short: 'Sửa xe',
      icon: 'wrench',
      emoji: '🔧',
      color: '#1E4068',
      bg: BLUE_PALETTE.mist,
    },
    RENTAL: {
      label: 'Dịch vụ thuê xe',
      short: 'Thuê xe',
      icon: 'car',
      emoji: '🚗',
      color: BLUE_PALETTE.navy,
      bg: BLUE_PALETTE.ice,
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
