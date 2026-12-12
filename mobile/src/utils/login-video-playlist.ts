/**
 * Ordered background video playlist helpers for the full-bleed Login / Register screens.
 * Videos are served locally from `mobile/public/videos/` on Expo Web (with FastAPI
 * `/media/login-videos/` fallback) and streamed from `/media/login-videos/` on native.
 */

export const DEFAULT_LOGIN_VIDEOS: readonly string[] = [
  '134998-760679973_medium.mp4',
  '183315-870892242_medium.mp4',
  '328363_medium.mp4',
  '33079-395456642_medium.mp4',
  '59291-492700392_medium.mp4',
] as const;

export type LoginVideoEntry = {
  filename: string;
  primaryUrl: string;
  fallbackUrl: string | null;
};

/**
 * Computes the next video index in sequential order with clean wrap-around (0 -> 1 -> ... -> n-1 -> 0).
 */
export function getNextVideoIndex(currentIndex: number, total: number): number {
  if (!Number.isFinite(total) || total <= 0) return 0;
  const safeTotal = Math.floor(total);
  const safeCurrent = Number.isFinite(currentIndex) ? Math.floor(currentIndex) : 0;
  return (((safeCurrent % safeTotal) + safeTotal) + 1) % safeTotal;
}

/**
 * Sanitizes and deduplicates an ordered list of MP4 filenames.
 */
export function normalizeLoginVideoFilenames(
  filenames?: readonly string[] | null
): string[] {
  const seen = new Set<string>();
  const cleaned: string[] = [];
  for (const raw of filenames || []) {
    if (typeof raw !== 'string') continue;
    const trimmed = raw.trim();
    if (!trimmed || !trimmed.toLowerCase().endsWith('.mp4')) continue;
    if (trimmed.includes('/') || trimmed.includes('\\') || trimmed.includes('..')) continue;
    if (seen.has(trimmed)) continue;
    seen.add(trimmed);
    cleaned.push(trimmed);
  }
  return cleaned.length > 0 ? cleaned : [...DEFAULT_LOGIN_VIDEOS];
}

/**
 * Resolves ordered playable URLs for each background clip.
 */
export function resolveLoginVideoPlaylist(
  filenames?: readonly string[] | null,
  options: { platform: 'web' | 'native'; apiBaseUrl?: string | null } = { platform: 'web' }
): LoginVideoEntry[] {
  const list = normalizeLoginVideoFilenames(filenames);
  const cleanApiBase = (options.apiBaseUrl || '').trim().replace(/\/$/, '');

  return list.map(filename => {
    const encoded = encodeURIComponent(filename);
    const backendUrl = cleanApiBase ? `${cleanApiBase}/media/login-videos/${encoded}` : null;
    if (options.platform === 'web') {
      return {
        filename,
        primaryUrl: `/videos/${encoded}`,
        fallbackUrl: backendUrl,
      };
    }
    return {
      filename,
      primaryUrl: backendUrl || `/videos/${encoded}`,
      fallbackUrl: null,
    };
  });
}

/**
 * Builds a minimal, muted, inline-autoplay HTML5 dual-video crossfade player
 * for native iOS/Android WebView rendering.
 */
export function buildNativeVideoLoopHtml(urls: readonly string[]): string {
  const safeUrls = JSON.stringify(urls.filter(u => typeof u === 'string' && u.trim().length > 0));
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no" />
<style>
  html, body {
    margin: 0;
    padding: 0;
    width: 100%;
    height: 100%;
    overflow: hidden;
    background: linear-gradient(135deg, #072549 0%, #08519C 52%, #1E4068 100%);
  }
  .layer {
    position: fixed;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
    opacity: 0;
    transition: opacity 750ms ease-in-out;
    pointer-events: none;
  }
  .layer.active {
    opacity: 1;
  }
</style>
</head>
<body>
  <video id="v0" class="layer active" muted playsinline webkit-playsinline preload="auto"></video>
  <video id="v1" class="layer" muted playsinline webkit-playsinline preload="auto"></video>
  <script>
    (function () {
      var list = ${safeUrls};
      if (!Array.isArray(list) || list.length === 0) return;
      var slots = [document.getElementById('v0'), document.getElementById('v1')];
      var activeSlot = 0;
      var currentIdx = 0;
      var transitioning = false;
      var errorStreak = 0;

      function nextIdx(idx) {
        return (idx + 1) % list.length;
      }

      function loadSlot(slotIdx, videoIdx, autoPlay) {
        var el = slots[slotIdx];
        if (!el) return;
        el.src = list[videoIdx];
        el.muted = true;
        el.load();
        if (autoPlay) {
          var p = el.play();
          if (p && typeof p.catch === 'function') p.catch(function () {});
        }
      }

      function advance() {
        if (transitioning) return;
        if (list.length === 1) {
          slots[activeSlot].currentTime = 0;
          var single = slots[activeSlot].play();
          if (single && typeof single.catch === 'function') single.catch(function () {});
          return;
        }
        transitioning = true;
        var outgoingSlot = activeSlot;
        var incomingSlot = activeSlot === 0 ? 1 : 0;
        var incomingIdx = nextIdx(currentIdx);
        var incomingEl = slots[incomingSlot];
        if (incomingEl) {
          if (incomingEl.currentTime > 0.25) {
            try { incomingEl.currentTime = 0; } catch (e) {}
          }
          incomingEl.muted = true;
          var p = incomingEl.play();
          if (p && typeof p.catch === 'function') p.catch(function () {});
          incomingEl.classList.add('active');
        }
        if (slots[outgoingSlot]) {
          slots[outgoingSlot].classList.remove('active');
        }
        activeSlot = incomingSlot;
        currentIdx = incomingIdx;
        setTimeout(function () {
          if (slots[outgoingSlot]) {
            try { slots[outgoingSlot].pause(); } catch (e) {}
          }
          loadSlot(outgoingSlot, nextIdx(currentIdx), false);
          transitioning = false;
        }, 820);
      }

      slots.forEach(function (el, idx) {
        el.addEventListener('playing', function () {
          if (idx === activeSlot) errorStreak = 0;
        });
        el.addEventListener('ended', function () {
          if (idx === activeSlot) advance();
        });
        el.addEventListener('timeupdate', function () {
          if (idx !== activeSlot || transitioning) return;
          if (el.duration && isFinite(el.duration) && el.duration > 2.5 && el.duration - el.currentTime <= 0.7) {
            advance();
          }
        });
        el.addEventListener('error', function () {
          if (idx !== activeSlot) return;
          errorStreak += 1;
          if (errorStreak >= list.length * 2) return;
          advance();
        });
      });

      loadSlot(0, 0, true);
      if (list.length > 1) {
        loadSlot(1, nextIdx(0), false);
      }
    })();
  </script>
</body>
</html>`;
}
