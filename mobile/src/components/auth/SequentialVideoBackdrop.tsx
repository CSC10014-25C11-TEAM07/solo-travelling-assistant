import { createElement, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { WebView } from 'react-native-webview';

import {
  DEFAULT_LOGIN_VIDEOS,
  buildNativeVideoLoopHtml,
  getNextVideoIndex,
  normalizeLoginVideoFilenames,
  resolveLoginVideoPlaylist,
  type LoginVideoEntry,
} from '@/utils/login-video-playlist';

type SlotMediaState = {
  videoIndex: number;
  useFallback: boolean;
};

type WebVideoHandle = {
  currentTime: number;
  duration: number;
  muted: boolean;
  paused: boolean;
  play: () => Promise<void> | void;
  pause: () => void;
  load: () => void;
};

function resolveApiBase(): string {
  const raw = (process.env.EXPO_PUBLIC_API_URL || '').trim().replace(/\/$/, '');
  return raw || (Platform.OS === 'web' ? 'http://127.0.0.1:8002' : '');
}

const CROSSFADE_MS = 750;
const SWAP_CLEANUP_MS = 840;

export function SequentialVideoBackdrop() {
  const apiBase = useMemo(() => resolveApiBase(), []);
  const [filenames, setFilenames] = useState<string[]>(() => [...DEFAULT_LOGIN_VIDEOS]);

  const playlist: LoginVideoEntry[] = useMemo(
    () =>
      resolveLoginVideoPlaylist(filenames, {
        platform: Platform.OS === 'web' ? 'web' : 'native',
        apiBaseUrl: apiBase,
      }),
    [filenames, apiBase]
  );

  // Optionally sync with backend video directory if new clips are added later.
  // Only updates state when the actual filename order differs so initial playback never restarts.
  useEffect(() => {
    if (!apiBase) return;
    let cancelled = false;
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = setTimeout(() => controller?.abort(), 3500);

    fetch(`${apiBase}/api/v1/media/login-videos`, {
      method: 'GET',
      signal: controller?.signal,
    })
      .then(res => (res.ok ? res.json() : null))
      .then(data => {
        if (cancelled || !data || !Array.isArray(data.videos) || data.videos.length === 0) return;
        const remoteNames = normalizeLoginVideoFilenames(
          data.videos.map((v: { filename?: string }) => v?.filename || '')
        );
        setFilenames(prev => {
          if (
            prev.length === remoteNames.length &&
            prev.every((name, idx) => name === remoteNames[idx])
          ) {
            return prev;
          }
          return remoteNames;
        });
      })
      .catch(() => {
        // Silent fallback to built-in ordered playlist.
      })
      .finally(() => {
        clearTimeout(timer);
      });

    return () => {
      cancelled = true;
      clearTimeout(timer);
      controller?.abort();
    };
  }, [apiBase]);

  const playlistKey = useMemo(() => filenames.join('|'), [filenames]);

  if (Platform.OS !== 'web') {
    return <NativeVideoBackdrop playlist={playlist} />;
  }

  return <WebSequentialVideoBackdrop key={playlistKey} playlist={playlist} />;
}

function NativeVideoBackdrop({ playlist }: { playlist: LoginVideoEntry[] }) {
  const html = useMemo(
    () => buildNativeVideoLoopHtml(playlist.map(item => item.primaryUrl)),
    [playlist]
  );

  return (
    <View pointerEvents="none" style={styles.root}>
      <WebView
        source={{ html }}
        style={styles.nativeWebView}
        originWhitelist={['*']}
        scrollEnabled={false}
        bounces={false}
        allowsInlineMediaPlayback
        mediaPlaybackRequiresUserAction={false}
        javaScriptEnabled
        pointerEvents="none"
      />
      <View style={styles.scrim} />
    </View>
  );
}

function WebVideoLayer({
  slot,
  src,
  isActive,
  onAttachRef,
  onPlaying,
  onCanPlay,
  onEnded,
  onTimeUpdate,
  onError,
}: {
  slot: 0 | 1;
  src: string;
  isActive: boolean;
  onAttachRef: (node: WebVideoHandle | null) => void;
  onPlaying: () => void;
  onCanPlay: () => void;
  onEnded: () => void;
  onTimeUpdate: () => void;
  onError: () => void;
}) {
  return createElement('video', {
    ref: onAttachRef,
    src,
    muted: true,
    autoPlay: isActive,
    playsInline: true,
    preload: 'auto',
    'aria-hidden': true,
    'data-testid': `login-bg-video-${slot}`,
    'data-active': isActive ? 'true' : 'false',
    onPlaying,
    onCanPlay,
    onEnded,
    onTimeUpdate,
    onError,
    style: {
      position: 'absolute',
      top: 0,
      left: 0,
      width: '100%',
      height: '100%',
      objectFit: 'cover',
      opacity: isActive ? 1 : 0,
      zIndex: isActive ? 1 : 0,
      transition: `opacity ${CROSSFADE_MS}ms ease-in-out`,
      pointerEvents: 'none',
    },
  });
}

function WebSequentialVideoBackdrop({ playlist }: { playlist: LoginVideoEntry[] }) {
  const total = playlist.length;
  const [activeSlot, setActiveSlot] = useState<0 | 1>(0);
  const [slots, setSlots] = useState<[SlotMediaState, SlotMediaState]>(() => [
    { videoIndex: 0, useFallback: false },
    { videoIndex: getNextVideoIndex(0, total), useFallback: false },
  ]);

  const videoRef0 = useRef<WebVideoHandle | null>(null);
  const videoRef1 = useRef<WebVideoHandle | null>(null);
  const activeSlotRef = useRef<0 | 1>(0);
  const slotsRef = useRef<[SlotMediaState, SlotMediaState]>(slots);
  const transitioningRef = useRef(false);
  const errorStreakRef = useRef(0);
  const cleanupTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    activeSlotRef.current = activeSlot;
  }, [activeSlot]);

  useEffect(() => {
    slotsRef.current = slots;
  }, [slots]);

  const getVideoEl = useCallback((slot: 0 | 1): WebVideoHandle | null => {
    return slot === 0 ? videoRef0.current : videoRef1.current;
  }, []);

  const safePlay = useCallback((el: WebVideoHandle | null) => {
    if (!el) return;
    try {
      el.muted = true;
      const result = el.play();
      if (result && typeof (result as Promise<void>).catch === 'function') {
        (result as Promise<void>).catch(() => {
          // Ignore browser autoplay rejection before interaction.
        });
      }
    } catch {
      // Ignore playback exception.
    }
  }, []);

  // Kick off initial active video playback and clean up timers on unmount.
  useEffect(() => {
    const first = getVideoEl(activeSlotRef.current);
    safePlay(first);
    return () => {
      if (cleanupTimerRef.current) {
        clearTimeout(cleanupTimerRef.current);
        cleanupTimerRef.current = null;
      }
      try {
        videoRef0.current?.pause();
        videoRef1.current?.pause();
      } catch {
        // Ignore cleanup errors.
      }
    };
  }, [getVideoEl, safePlay]);

  const advanceToNext = useCallback(() => {
    if (total === 0 || transitioningRef.current) return;
    const outgoingSlot = activeSlotRef.current;

    if (total === 1) {
      const onlyEl = getVideoEl(outgoingSlot);
      if (onlyEl) {
        try {
          onlyEl.currentTime = 0;
        } catch {
          // Ignore seek errors.
        }
        safePlay(onlyEl);
      }
      return;
    }

    transitioningRef.current = true;
    const incomingSlot: 0 | 1 = outgoingSlot === 0 ? 1 : 0;
    const incomingIdx = slotsRef.current[incomingSlot].videoIndex;
    const incomingEl = getVideoEl(incomingSlot);

    if (incomingEl) {
      if (incomingEl.currentTime > 0.25) {
        try {
          incomingEl.currentTime = 0;
        } catch {
          // Ignore seek errors.
        }
      }
      safePlay(incomingEl);
    }

    activeSlotRef.current = incomingSlot;
    setActiveSlot(incomingSlot);

    if (cleanupTimerRef.current) {
      clearTimeout(cleanupTimerRef.current);
    }
    cleanupTimerRef.current = setTimeout(() => {
      const outgoingEl = getVideoEl(outgoingSlot);
      if (outgoingEl) {
        try {
          outgoingEl.pause();
        } catch {
          // Ignore pause errors.
        }
      }
      const preloadNextIdx = getNextVideoIndex(incomingIdx, total);
      setSlots(prev => {
        const next: [SlotMediaState, SlotMediaState] = [prev[0], prev[1]];
        next[outgoingSlot] = { videoIndex: preloadNextIdx, useFallback: false };
        return next;
      });
      transitioningRef.current = false;
      cleanupTimerRef.current = null;
    }, SWAP_CLEANUP_MS);
  }, [getVideoEl, safePlay, total]);

  const handlePlaying = useCallback((slot: 0 | 1) => {
    if (slot === activeSlotRef.current) {
      errorStreakRef.current = 0;
    }
  }, []);

  const handleCanPlay = useCallback(
    (slot: 0 | 1) => {
      if (slot === activeSlotRef.current) {
        safePlay(getVideoEl(slot));
      }
    },
    [getVideoEl, safePlay]
  );

  const attachVideoRef0 = useCallback(
    (node: WebVideoHandle | null) => {
      videoRef0.current = node;
      if (node) {
        node.muted = true;
        if (activeSlotRef.current === 0 && node.paused) {
          safePlay(node);
        }
      }
    },
    [safePlay]
  );

  const attachVideoRef1 = useCallback(
    (node: WebVideoHandle | null) => {
      videoRef1.current = node;
      if (node) {
        node.muted = true;
        if (activeSlotRef.current === 1 && node.paused) {
          safePlay(node);
        }
      }
    },
    [safePlay]
  );

  const handleEnded = useCallback(
    (slot: 0 | 1) => {
      if (slot !== activeSlotRef.current) return;
      advanceToNext();
    },
    [advanceToNext]
  );

  const handleTimeUpdate = useCallback(
    (slot: 0 | 1) => {
      if (slot !== activeSlotRef.current || transitioningRef.current) return;
      const el = getVideoEl(slot);
      if (!el) return;
      const { duration, currentTime } = el;
      if (
        Number.isFinite(duration) &&
        duration > 2.5 &&
        duration - currentTime <= 0.7
      ) {
        advanceToNext();
      }
    },
    [advanceToNext, getVideoEl]
  );

  const handleError = useCallback(
    (slot: 0 | 1) => {
      const current = slotsRef.current[slot];
      const entry = playlist[current.videoIndex];
      if (entry && !current.useFallback && entry.fallbackUrl) {
        setSlots(prev => {
          const next: [SlotMediaState, SlotMediaState] = [prev[0], prev[1]];
          next[slot] = { videoIndex: prev[slot].videoIndex, useFallback: true };
          return next;
        });
        return;
      }

      if (slot !== activeSlotRef.current) {
        errorStreakRef.current += 1;
        if (errorStreakRef.current < Math.max(total * 2, 2)) {
          const skipTo = getNextVideoIndex(current.videoIndex, total);
          setSlots(prev => {
            const next: [SlotMediaState, SlotMediaState] = [prev[0], prev[1]];
            next[slot] = { videoIndex: skipTo, useFallback: false };
            return next;
          });
        }
        return;
      }
      errorStreakRef.current += 1;
      if (errorStreakRef.current >= Math.max(total * 2, 2)) {
        return;
      }
      advanceToNext();
    },
    [advanceToNext, playlist, total]
  );

  const activeVideoIndex = slots[activeSlot]?.videoIndex ?? 0;

  return (
    <View pointerEvents="none" style={styles.root} data-testid="login-video-backdrop">
      {([0, 1] as const).map(slot => {
        const media = slots[slot];
        const entry = playlist[media.videoIndex];
        if (!entry) return null;
        const src =
          media.useFallback && entry.fallbackUrl ? entry.fallbackUrl : entry.primaryUrl;
        const isActive = activeSlot === slot;

        return (
          <WebVideoLayer
            key={`bg-slot-${slot}`}
            slot={slot}
            src={src}
            isActive={isActive}
            onAttachRef={slot === 0 ? attachVideoRef0 : attachVideoRef1}
            onPlaying={() => handlePlaying(slot)}
            onCanPlay={() => handleCanPlay(slot)}
            onEnded={() => handleEnded(slot)}
            onTimeUpdate={() => handleTimeUpdate(slot)}
            onError={() => handleError(slot)}
          />
        );
      })}

      {/* Subtle cinematic vignette for crisp contrast on top-left logo & centered white card */}
      <View style={styles.scrim} />
      <View
        style={[
          styles.topLeftVeil,
          Platform.OS === 'web'
            ? ({
                backgroundImage:
                  'radial-gradient(ellipse at top left, rgba(7, 37, 73, 0.56) 0%, rgba(7, 37, 73, 0.22) 38%, rgba(7, 37, 73, 0) 72%)',
              } as object)
            : null,
        ]}
      />

      {/* Discreet sequential clip indicator at bottom-right */}
      {total > 1 ? (
        <View style={styles.reelDots} accessibilityElementsHidden>
          {playlist.map((clip, idx) => (
            <View
              key={clip.filename}
              style={[
                styles.reelDot,
                idx === activeVideoIndex ? styles.reelDotActive : styles.reelDotIdle,
              ]}
            />
          ))}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: '#072549',
    overflow: 'hidden',
  },
  nativeWebView: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: '#072549',
  },
  scrim: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(7, 37, 73, 0.26)',
    zIndex: 2,
  },
  topLeftVeil: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 3,
  },
  reelDots: {
    position: 'absolute',
    right: 24,
    bottom: 20,
    zIndex: 4,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  reelDot: {
    height: 3,
    borderRadius: 999,
  },
  reelDotActive: {
    width: 22,
    backgroundColor: 'rgba(255, 255, 255, 0.92)',
  },
  reelDotIdle: {
    width: 8,
    backgroundColor: 'rgba(255, 255, 255, 0.36)',
  },
});
