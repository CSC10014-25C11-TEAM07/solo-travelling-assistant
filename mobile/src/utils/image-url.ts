/**
 * Optimizes remote CDN preview image URLs (Unsplash, Google Photos) for crisp
 * full-landscape desktop resolution while keeping mobile bandwidth lean and
 * leaving local backend `/api/...` photo URLs untouched.
 */

export type PreviewImageVariant = 'hero' | 'card' | 'thumb';

export type OptimizeImageOptions = {
  isDesktop?: boolean;
  variant?: PreviewImageVariant;
};

const TARGET_WIDTHS: Record<PreviewImageVariant, { desktop: number; mobile: number; quality: number }> = {
  hero: { desktop: 1920, mobile: 1080, quality: 88 },
  card: { desktop: 1200, mobile: 760, quality: 85 },
  thumb: { desktop: 640, mobile: 420, quality: 82 },
};

export function optimizePreviewImageUrl(
  rawUrl?: string | null,
  options: OptimizeImageOptions = {},
): string | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  const variant: PreviewImageVariant = options.variant ?? 'card';
  const isDesktop = Boolean(options.isDesktop);
  const spec = TARGET_WIDTHS[variant];
  const targetWidth = isDesktop ? spec.desktop : spec.mobile;

  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase();

    if (host === 'images.unsplash.com' || host.endsWith('.unsplash.com')) {
      const currentW = Number(parsed.searchParams.get('w') || '0');
      if (!Number.isFinite(currentW) || currentW < targetWidth) {
        parsed.searchParams.set('w', String(targetWidth));
      }
      parsed.searchParams.set('auto', 'format');
      parsed.searchParams.set('fit', 'crop');
      parsed.searchParams.set('q', String(spec.quality));
      return parsed.toString();
    }

    if (host === 'lh3.googleusercontent.com' || host === 'lh5.googleusercontent.com') {
      return trimmed.replace(/=w\d+(-h\d+)?(-[a-z0-9-]+)*/i, `=w${targetWidth}`);
    }
  } catch {
    // Relative or non-URL string; return unchanged
    return trimmed;
  }

  return trimmed;
}

/**
 * Decides how a desktop 16:9 hero preview should frame a loaded photo based on
 * its natural aspect ratio. True landscape photos fill edge-to-edge ('cover');
 * square or portrait photos use an uncropped foreground over a soft blurred
 * landscape backdrop ('contain-ambient') so subjects aren't harshly cropped.
 */
export function getDesktopHeroFitMode(
  naturalWidth?: number | null,
  naturalHeight?: number | null,
): 'cover' | 'contain-ambient' {
  if (!naturalWidth || !naturalHeight || naturalWidth <= 0 || naturalHeight <= 0) {
    return 'cover';
  }
  return naturalWidth / naturalHeight < 1.25 ? 'contain-ambient' : 'cover';
}
