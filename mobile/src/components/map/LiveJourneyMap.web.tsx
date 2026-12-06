import { useEffect, useMemo } from 'react';
import { StyleSheet, View } from 'react-native';

import { buildLeafletHtml, type LeafletMapInput } from './leaflet-html';
import { useAppTheme } from '@/theme/ThemeProvider';
import { radius } from '@/theme/highland';

export type LiveJourneyMapProps = LeafletMapInput & {
  height?: number;
  onSelectMarker?: (id: string, name: string) => void;
  onInteractChange?: (interacting: boolean) => void;
};

export function LiveJourneyMap({
  height = 340,
  onSelectMarker,
  onInteractChange,
  darkMode,
  ...mapInput
}: LiveJourneyMapProps) {
  const { theme, isDark } = useAppTheme();
  const effectiveDark = darkMode ?? isDark;
  const serialized = JSON.stringify({ ...mapInput, darkMode: effectiveDark });
  const html = useMemo(() => buildLeafletHtml(JSON.parse(serialized)), [serialized]);

  useEffect(() => {
    if ((!onSelectMarker && !onInteractChange) || typeof window === 'undefined') return;
    const handler = (event: MessageEvent) => {
      try {
        const data = typeof event.data === 'string' ? JSON.parse(event.data) : event.data;
        if (data?.type === 'SELECT_MARKER' && onSelectMarker) {
          onSelectMarker(data.id, data.name);
        } else if (data?.type === 'MAP_INTERACT' && onInteractChange) {
          onInteractChange(Boolean(data.active));
        }
      } catch {
        // ignore non-map messages
      }
    };
    window.addEventListener('message', handler);
    return () => window.removeEventListener('message', handler);
  }, [onSelectMarker, onInteractChange]);

  return (
    <View
      style={[
        styles.wrap,
        {
          height,
          borderColor: theme.border,
          backgroundColor: theme.surfaceMuted,
        },
      ]}
    >
      <iframe
        title="Da Lat Live Journey Map"
        srcDoc={html}
        style={{ width: '100%', height: '100%', border: 'none' }}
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
});
