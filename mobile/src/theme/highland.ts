/**
 * Da Lat Highland Editorial + Map-First Co-Pilot Design System
 * Clean high-contrast light palette designed for readability both indoors and outdoors while riding.
 */

export const highland = {
  bg: '#F4F7F6',
  surface: '#FFFFFF',
  surfaceMuted: '#EAF1EE',
  pine: '#0F5146',
  pineDark: '#0A3730',
  pineSoft: '#E2F1EC',
  accent: '#E06D3B',
  accentDark: '#B85023',
  accentSoft: '#FCEEE7',
  ink: '#102421',
  inkSecondary: '#2C423E',
  muted: '#59706B',
  border: '#DAE5E1',
  danger: '#C83E32',
  dangerSoft: '#FDECEB',
  warning: '#B9730B',
  warningSoft: '#FEF5E6',
  success: '#16794B',
  successSoft: '#E6F6EE',
  info: '#1B5E8A',
  infoSoft: '#E6F2FA',
  white: '#FFFFFF',
} as const;

export function formatVnd(amount: number | undefined | null): string {
  if (!amount || amount <= 0) return 'Miễn phí';
  if (amount >= 1_000_000) {
    const millions = amount / 1_000_000;
    return `${millions % 1 === 0 ? millions.toFixed(0) : millions.toFixed(1)}tr`;
  }
  return `${Math.round(amount / 1000)}k`;
}

export function formatPriceRange(min?: number, max?: number): string {
  if ((!min || min === 0) && (!max || max === 0)) return 'Miễn phí';
  if (!max || max === min) return formatVnd(min);
  if (!min || min === 0) return `0 – ${formatVnd(max)}`;
  return `${formatVnd(min)} – ${formatVnd(max)}`;
}

export const CATEGORY_META: Record<
  string,
  { label: string; short: string; emoji: string; color: string; bg: string }
> = {
  STAY: { label: 'Lưu trú', short: 'Homestay', emoji: '🏡', color: '#6D3B8E', bg: '#F4ECFA' },
  COFFEE: { label: 'Cà phê', short: 'Cafe', emoji: '☕', color: '#8A4F1D', bg: '#FBF1E6' },
  FOOD: { label: 'Ẩm thực', short: 'Ăn uống', emoji: '🍲', color: '#C2462D', bg: '#FCECE8' },
  SIGHTSEEING: { label: 'Tham quan', short: 'Khám phá', emoji: '🌲', color: '#0F5146', bg: '#E2F1EC' },
  EN_ROUTE_REST: { label: 'Trạm QL20', short: 'Dừng chân', emoji: '🛣️', color: '#1B5E8A', bg: '#E6F2FA' },
  UTILITY: { label: 'Xăng & Sửa xe', short: 'Cứu hộ', emoji: '⛽', color: '#B9730B', bg: '#FEF5E6' },
};

export const DIFFICULTY_META: Record<string, { label: string; color: string; bg: string }> = {
  EASY: { label: 'Đường dễ chạy', color: '#16794B', bg: '#E6F6EE' },
  MODERATE: { label: 'Có dốc nhẹ', color: '#B9730B', bg: '#FEF5E6' },
  STEEP_PASS: { label: 'Đèo / Dốc gắt', color: '#C83E32', bg: '#FDECEB' },
};

export const PHASE_META: Record<string, { label: string; desc: string; color: string; bg: string }> = {
  PREP: {
    label: 'Chuẩn bị trước chuyến đi',
    desc: 'Kiểm tra xe máy, đồ lạnh và chốt điểm lưu trú trước giờ xuất phát.',
    color: '#1B5E8A',
    bg: '#E6F2FA',
  },
  EN_ROUTE_TO_DALAT: {
    label: 'Đang chạy lên Đà Lạt',
    desc: 'Theo dõi chặng QL20 · Đèo Bảo Lộc · Đèo Prenn. Luôn giữ nhịp nghỉ an toàn!',
    color: '#E06D3B',
    bg: '#FCEEE7',
  },
  IN_DALAT: {
    label: 'Đang khám phá Đà Lạt',
    desc: 'Tận hưởng không khí cao nguyên. Bấm 1-Tap ADAPT ngay nếu gặp mưa hoặc mệt.',
    color: '#0F5146',
    bg: '#E2F1EC',
  },
  EN_ROUTE_HOME: {
    label: 'Đang trên hành trình về TP.HCM',
    desc: 'Kiểm tra phanh trước khi đổ đèo và tránh chạy quá muộn ban đêm.',
    color: '#B9730B',
    bg: '#FEF5E6',
  },
  COMPLETED: {
    label: 'Hoàn thành chuyến đi!',
    desc: 'Chúc mừng bạn về đến nhà an toàn! Xem lại tổng kết hành trình của bạn.',
    color: '#16794B',
    bg: '#E6F6EE',
  },
};

export const VEHICLE_LABELS: Record<string, string> = {
  SCOOTER: 'Xe tay ga',
  UNDERBONE: 'Xe số',
  MANUAL_CLUTCH: 'Xe côn tay',
};

export const EXPERIENCE_LABELS: Record<string, string> = {
  BEGINNER: 'Tay lái mới',
  INTERMEDIATE: 'Kinh nghiệm vừa',
  EXPERIENCED: 'Tay lái cứng',
};

export const BUDGET_LABELS: Record<string, string> = {
  BUDGET: 'Tiết kiệm',
  MODERATE: 'Vừa phải',
  COMFORT: 'Nghỉ dưỡng',
};
