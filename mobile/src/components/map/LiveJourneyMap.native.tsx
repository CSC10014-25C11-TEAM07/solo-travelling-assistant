import { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import { WebView } from 'react-native-webview';

import { buildLeafletHtml, type LeafletMapInput } from './leaflet-html';
import { highland } from '@/theme/highland';

export type LiveJourneyMapProps = LeafletMapInput & {
  height?: number;
  onSelectMarker?: (id: string, name: string) => void;
};

export function LiveJourneyMap({ height = 340, onSelectMarker, ...mapInput }: LiveJourneyMapProps) {
  const serialized = JSON.stringify(mapInput);
  const html = useMemo(() => buildLeafletHtml(JSON.parse(serialized)), [serialized]);

  return (
    <View style={[styles.wrap, { height }]}>
      <WebView
        originWhitelist={['*']}
        source={{ html }}
        style={styles.webview}
        javaScriptEnabled
        domStorageEnabled
        onMessage={event => {
          try {
            const payload = JSON.parse(event.nativeEvent.data);
            if (payload?.type === 'SELECT_MARKER' && onSelectMarker) {
              onSelectMarker(payload.id, payload.name);
            }
          } catch {
            // ignore non-JSON messages
          }
        }}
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
  webview: { flex: 1, backgroundColor: 'transparent' },
});
