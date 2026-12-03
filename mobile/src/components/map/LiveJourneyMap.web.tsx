import { useEffect, useMemo } from 'react';
import { StyleSheet, View } from 'react-native';

import { buildLeafletHtml, type LeafletMapInput } from './leaflet-html';
import { highland } from '@/theme/highland';

export type LiveJourneyMapProps = LeafletMapInput & {
  height?: number;
  onSelectMarker?: (id: string, name: string) => void;
};

export function LiveJourneyMap({ height = 340, onSelectMarker, ...mapInput }: LiveJourneyMapProps) {
  const serialized = JSON.stringify(mapInput);
  const html = useMemo(() => buildLeafletHtml(JSON.parse(serialized)), [serialized]);

  useEffect(() => {
    if (!onSelectMarker || typeof window === 'undefined') return;
    const handler = (event: MessageEvent) => {
      try {
        const data = typeof event.data === 'string' ? JSON.parse(event.data) : event.data;
        if (data?.type === 'SELECT_MARKER') {
          onSelectMarker(data.id, data.name);
        }
      } catch {
        // ignore non-map messages
      }
    };
    window.addEventListener('message', handler);
    return () => window.removeEventListener('message', handler);
  }, [onSelectMarker]);

  return (
    <View style={[styles.wrap, { height }]}>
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
    borderRadius: 20,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: highland.border,
    backgroundColor: highland.surfaceMuted,
  },
});
