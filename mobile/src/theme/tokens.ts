/**
 * Highland Editorial Bento Design System Tokens
 * Adaptive Light ("Sương Sớm Cao Nguyên") & Dark ("Đêm Rừng Thông") palettes.
 * Pure TypeScript module (no React Native runtime import) so Node tests can verify WCAG contrast directly.
 */

export type ThemeMode = 'system' | 'light' | 'dark';
export type ResolvedScheme = 'light' | 'dark';

export interface AppPalette {
  scheme: ResolvedScheme;
  isDark: boolean;
  // Surfaces
  bg: string;
  surface: string;
  surfaceElevated: string;
  surfaceMuted: string;
  surfaceSubtle: string;
  // Borders
  border: string;
  borderStrong: string;
  // Brand Primary (Dalat Pine / Luminous Highland Sage)
  pine: string;
  pineDark: string;
  pineSoft: string;
  pineBorder: string;
  onPine: string;
  // Brand Accent (Terracotta Sunset / Warm Amber)
  accent: string;
  accentDark: string;
  accentSoft: string;
  accentBorder: string;
  onAccent: string;
  // Editorial Hero Surface (Atmospheric Canopy)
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
  bg: '#F5F4EE',
  surface: '#FFFFFF',
  surfaceElevated: '#FFFFFF',
  surfaceMuted: '#E9EDE7',
  surfaceSubtle: '#F1F4EF',
  border: '#D7E0DA',
  borderStrong: '#B6C5BE',
  pine: '#0E4F43',
  pineDark: '#09362E',
  pineSoft: '#E1F1EC',
  pineBorder: '#B4D9CE',
  onPine: '#FFFFFF',
  accent: '#C24A1D',
  accentDark: '#9A3812',
  accentSoft: '#FBECE4',
  accentBorder: '#F2C5AF',
  onAccent: '#FFFFFF',
  heroBg: '#0D4339',
  heroSurface: 'rgba(255, 255, 255, 0.13)',
  heroBorder: 'rgba(255, 255, 255, 0.18)',
  heroInk: '#FFFFFF',
  heroSub: '#D1EAE3',
  heroBadgeBg: 'rgba(232, 108, 56, 0.30)',
  heroBadgeText: '#FFE9DD',
  heroPrimaryBtnBg: '#FFFFFF',
  heroPrimaryBtnText: '#0D4339',
  heroSecondaryBtnBg: 'rgba(255, 255, 255, 0.16)',
  heroSecondaryBtnText: '#FFFFFF',
  ink: '#11221F',
  inkSecondary: '#2C443F',
  muted: '#4E6560',
  danger: '#BE2E24',
  dangerSoft: '#FDECEB',
  dangerBorder: '#F4C2BE',
  dangerSolid: '#C43227',
  onDangerSolid: '#FFFFFF',
  warning: '#935505',
  warningSoft: '#FEF4E3',
  warningBorder: '#F0D39B',
  success: '#116B41',
  successSoft: '#E4F5EC',
  successBorder: '#B2E0C9',
  successSolid: '#147447',
  onSuccessSolid: '#FFFFFF',
  info: '#145582',
  infoSoft: '#E5F2FA',
  infoBorder: '#B5D5EB',
  scrim: 'rgba(9, 24, 22, 0.56)',
  floatingBg: 'rgba(255, 255, 255, 0.94)',
  floatingDarkBg: 'rgba(13, 33, 30, 0.88)',
  shadow: '#0A2421',
  white: '#FFFFFF',
  catStay: '#6A378C',
  catStaySoft: '#F3EBFA',
  catCoffee: '#824819',
  catCoffeeSoft: '#FAF0E5',
  catFood: '#B83D25',
  catFoodSoft: '#FCECE8',
  catSight: '#0E4F43',
  catSightSoft: '#E1F1EC',
  catRest: '#145582',
  catRestSoft: '#E5F2FA',
  catUtility: '#935505',
  catUtilitySoft: '#FEF4E3',
};

export const darkPalette: AppPalette = {
  scheme: 'dark',
  isDark: true,
  bg: '#0B1211',
  surface: '#131E1C',
  surfaceElevated: '#1A2825',
  surfaceMuted: '#1B2B28',
  surfaceSubtle: '#162421',
  border: '#263B37',
  borderStrong: '#38554F',
  pine: '#34C4A5',
  pineDark: '#239E83',
  pineSoft: '#13332C',
  pineBorder: '#245B4F',
  onPine: '#05201B',
  accent: '#F07D4B',
  accentDark: '#FF9E75',
  accentSoft: '#351D13',
  accentBorder: '#653724',
  onAccent: '#1C0B04',
  heroBg: '#10352E',
  heroSurface: 'rgba(255, 255, 255, 0.09)',
  heroBorder: '#24584D',
  heroInk: '#F3FAF8',
  heroSub: '#C0DFD6',
  heroBadgeBg: 'rgba(240, 125, 75, 0.22)',
  heroBadgeText: '#FFD8C6',
  heroPrimaryBtnBg: '#34C4A5',
  heroPrimaryBtnText: '#05201B',
  heroSecondaryBtnBg: 'rgba(255, 255, 255, 0.12)',
  heroSecondaryBtnText: '#F3FAF8',
  ink: '#EEF5F3',
  inkSecondary: '#C2D4CF',
  muted: '#8DA7A1',
  danger: '#FF847A',
  dangerSoft: '#351716',
  dangerBorder: '#662D2A',
  dangerSolid: '#D13B30',
  onDangerSolid: '#FFFFFF',
  warning: '#F5BC54',
  warningSoft: '#332510',
  warningBorder: '#63481F',
  success: '#4AD493',
  successSoft: '#123123',
  successBorder: '#235E43',
  successSolid: '#177E4E',
  onSuccessSolid: '#FFFFFF',
  info: '#66BDF7',
  infoSoft: '#12293A',
  infoBorder: '#255070',
  scrim: 'rgba(2, 7, 7, 0.72)',
  floatingBg: 'rgba(19, 30, 28, 0.94)',
  floatingDarkBg: 'rgba(8, 16, 15, 0.90)',
  shadow: '#000000',
  white: '#FFFFFF',
  catStay: '#C695EB',
  catStaySoft: '#2A1D36',
  catCoffee: '#E8AC74',
  catCoffeeSoft: '#322316',
  catFood: '#FF937D',
  catFoodSoft: '#361B16',
  catSight: '#44CFAF',
  catSightSoft: '#13332C',
  catRest: '#66BDF7',
  catRestSoft: '#12293A',
  catUtility: '#F5BC54',
  catUtilitySoft: '#332510',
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
  xl: 22,
  xxl: 26,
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
  icon: string;
  emoji: string;
  color: string;
  bg: string;
};

export function getCategoryMeta(theme: AppPalette): Record<string, CategoryMetaItem> {
  return {
    STAY: {
      label: 'Lưu trú',
      short: 'Homestay',
      icon: 'home-outline',
      emoji: '🏡',
      color: theme.catStay,
      bg: theme.catStaySoft,
    },
    COFFEE: {
      label: 'Cà phê',
      short: 'Cafe',
      icon: 'cafe-outline',
      emoji: '☕',
      color: theme.catCoffee,
      bg: theme.catCoffeeSoft,
    },
    FOOD: {
      label: 'Ẩm thực',
      short: 'Ăn uống',
      icon: 'restaurant-outline',
      emoji: '🍲',
      color: theme.catFood,
      bg: theme.catFoodSoft,
    },
    SIGHTSEEING: {
      label: 'Tham quan',
      short: 'Khám phá',
      icon: 'leaf-outline',
      emoji: '🌲',
      color: theme.catSight,
      bg: theme.catSightSoft,
    },
    EN_ROUTE_REST: {
      label: 'Trạm QL20',
      short: 'Dừng chân',
      icon: 'trail-sign-outline',
      emoji: '🛣️',
      color: theme.catRest,
      bg: theme.catRestSoft,
    },
    UTILITY: {
      label: 'Xăng & Sửa xe',
      short: 'Cứu hộ',
      icon: 'construct-outline',
      emoji: '⛽',
      color: theme.catUtility,
      bg: theme.catUtilitySoft,
    },
  };
}

export function getDifficultyMeta(
  theme: AppPalette
): Record<string, { label: string; icon: string; color: string; bg: string }> {
  return {
    EASY: { label: 'Đường dễ chạy', icon: 'checkmark-circle-outline', color: theme.success, bg: theme.successSoft },
    MODERATE: { label: 'Có dốc nhẹ', icon: 'trending-up-outline', color: theme.warning, bg: theme.warningSoft },
    STEEP_PASS: { label: 'Đèo / Dốc gắt', icon: 'warning-outline', color: theme.danger, bg: theme.dangerSoft },
  };
}

export function getPhaseMeta(
  theme: AppPalette
): Record<string, { label: string; desc: string; icon: string; color: string; bg: string }> {
  return {
    PREP: {
      label: 'Chuẩn bị trước chuyến đi',
      desc: 'Kiểm tra xe máy, đồ lạnh và chốt điểm lưu trú trước giờ xuất phát.',
      icon: 'clipboard-outline',
      color: theme.info,
      bg: theme.infoSoft,
    },
    EN_ROUTE_TO_DALAT: {
      label: 'Đang chạy lên Đà Lạt',
      desc: 'Theo dõi chặng QL20 · Đèo Bảo Lộc · Đèo Prenn. Luôn giữ nhịp nghỉ an toàn!',
      icon: 'navigate-outline',
      color: theme.accentDark,
      bg: theme.accentSoft,
    },
    IN_DALAT: {
      label: 'Đang khám phá Đà Lạt',
      desc: 'Tận hưởng không khí cao nguyên. Bấm 1-Tap ADAPT ngay nếu gặp mưa hoặc mệt.',
      icon: 'compass-outline',
      color: theme.pine,
      bg: theme.pineSoft,
    },
    EN_ROUTE_HOME: {
      label: 'Đang trên hành trình về TP.HCM',
      desc: 'Kiểm tra phanh trước khi đổ đèo và tránh chạy quá muộn ban đêm.',
      icon: 'return-up-back-outline',
      color: theme.warning,
      bg: theme.warningSoft,
    },
    COMPLETED: {
      label: 'Hoàn thành chuyến đi!',
      desc: 'Chúc mừng bạn về đến nhà an toàn! Xem lại tổng kết hành trình của bạn.',
      icon: 'ribbon-outline',
      color: theme.success,
      bg: theme.successSoft,
    },
  };
}

export function mapWeatherIconName(rawIcon?: string, rainProbPct = 0): string {
  const s = (rawIcon || '').trim();
  if (s.includes('⛈') || s.includes('⚡')) return 'thunderstorm-outline';
  if (s.includes('🌧') || s.includes('🌦') || rainProbPct >= 55) return 'rainy-outline';
  if (s.includes('⛅') || s.includes('🌤')) return 'partly-sunny-outline';
  if (s.includes('☁') || s.includes('🌫')) return 'cloudy-outline';
  if (s.includes('☀')) return 'sunny-outline';
  if (rainProbPct >= 30) return 'partly-sunny-outline';
  return 'sunny-outline';
}
