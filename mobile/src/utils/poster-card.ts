/**
 * Pure formatting helpers for full-bleed editorial poster preview cards.
 */

const AREA_CODE_LABELS: Record<string, string> = {
  DALAT_CENTER: 'Trung tâm',
  DALAT_TUYENLAM: 'Hồ Tuyền Lâm',
  DALAT_CAUDAT: 'Cầu Đất',
  DALAT_TANUNG: 'Tà Nung',
  DALAT_SUBURB: 'Ngoại ô',
  DALAT_NORTH: 'Phía Bắc',
  DALAT_SOUTH: 'Phía Nam',
  EN_ROUTE: 'Dọc tuyến',
};

export function formatShortAreaTag(
  area?: string | null,
  address?: string | null,
  fallback = 'Khám phá',
): string {
  const rawArea = (area || '').trim();
  if (rawArea) {
    const mapped = AREA_CODE_LABELS[rawArea.toUpperCase()];
    if (mapped) return mapped;
    // If area looks like a clean readable name (not ALL_CAPS_CODE)
    if (!/^[A-Z0-9_]+$/.test(rawArea)) {
      return rawArea.length > 18 ? `${rawArea.slice(0, 17).trim()}…` : rawArea;
    }
  }

  const rawAddr = (address || '').trim();
  if (rawAddr) {
    const parts = rawAddr
      .split(',')
      .map(p => p.trim())
      .filter(Boolean);
    // Prefer Ward / District segment if present, otherwise first short chunk
    const ward = parts.find(p => /^(Phường|P\.|Xã|Quận|Q\.|Huyện)/i.test(p));
    const pick = ward || parts[Math.min(1, parts.length - 1)] || parts[0];
    if (pick) {
      return pick.length > 18 ? `${pick.slice(0, 17).trim()}…` : pick;
    }
  }

  return fallback;
}

export function formatPosterMetaLine({
  rating,
  priceLabel,
  distanceKm,
}: {
  rating?: number | null;
  priceLabel?: string | null;
  distanceKm?: number | null;
}): string {
  const parts: string[] = [];
  if (typeof rating === 'number' && Number.isFinite(rating) && rating > 0) {
    parts.push(`${rating.toFixed(1)}/5`);
  }
  if (priceLabel && priceLabel.trim()) {
    parts.push(priceLabel.trim());
  }
  if (
    parts.length < 2 &&
    typeof distanceKm === 'number' &&
    Number.isFinite(distanceKm) &&
    distanceKm >= 0
  ) {
    parts.push(distanceKm < 1 ? `${Math.round(distanceKm * 1000)}m` : `${distanceKm.toFixed(1)} km`);
  }
  return parts.join(' · ');
}

export function sanitizeSvgId(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, '') || 'card';
}
