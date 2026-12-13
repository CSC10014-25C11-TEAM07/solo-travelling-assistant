import { useEffect, useMemo, useRef } from 'react';
import { StyleSheet, View } from 'react-native';

import { buildLeafletHtml, type LeafletMapInput } from './leaflet-html';
import { useAppTheme } from '@/theme/ThemeProvider';
import { radius } from '@/theme/highland';

export type LiveJourneyMapProps = LeafletMapInput & {
  height?: number;
  fillContainer?: boolean;
  onSelectMarker?: (id: string, name: string) => void;
  onSelectPoint?: (point: { lat: number; lng: number }) => void;
  onInteractChange?: (interacting: boolean) => void;
};

export function LiveJourneyMap({
  height = 340,
  fillContainer = false,
  onSelectMarker,
  onSelectPoint,
  onInteractChange,
  darkMode,
  ...mapInput
}: LiveJourneyMapProps) {
  const iframe = useRef<HTMLIFrameElement>(null);
  const { theme, isDark } = useAppTheme();
  const effectiveDark = darkMode ?? isDark;
  const serialized = JSON.stringify({ ...mapInput, pickingPoint: Boolean(onSelectPoint), darkMode: effectiveDark });
  const html = useMemo(() => buildLeafletHtml(JSON.parse(serialized)), [serialized]);

  useEffect(() => {
    if ((!onSelectMarker && !onSelectPoint && !onInteractChange) || typeof window === 'undefined') return;
    const handler = (event: MessageEvent) => {
      if (event.source !== iframe.current?.contentWindow) return;
      try {
        const data = typeof event.data === 'string' ? JSON.parse(event.data) : event.data;
        if (data?.type === 'SELECT_MARKER' && onSelectMarker) {
          onSelectMarker(data.id, data.name);
        } else if (data?.type === 'SELECT_POINT' && Number.isFinite(data.lat) && Number.isFinite(data.lng)) {
          onSelectPoint?.({ lat: data.lat, lng: data.lng });
        } else if (data?.type === 'MAP_INTERACT' && onInteractChange) {
          onInteractChange(Boolean(data.active));
        }
      } catch {
        // ignore non-map messages
      }
    };
    window.addEventListener('message', handler);
    return () => window.removeEventListener('message', handler);
  }, [onSelectMarker, onSelectPoint, onInteractChange]);

  return (
    <View
      style={[
        styles.wrap,
        fillContainer ? styles.fillWrap : { height },
        {
          borderColor: theme.border,
          backgroundColor: theme.surfaceMuted,
        },
      ]}
    >
      <iframe
        ref={iframe}
        title="Solo Travelling Map"
        srcDoc={html}
        style={{ width: '100%', height: '100%', display: 'block', border: 'none' }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    width: '100%',
    borderRadius: radius.xl,
    overflow: 'hidden',
    borderWidth: 1,
  },
  fillWrap: {
    flex: 1,
    minHeight: 0,
    height: '100%',
  },
});
