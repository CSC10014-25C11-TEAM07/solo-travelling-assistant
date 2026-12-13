import { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import { WebView } from 'react-native-webview';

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
  const { theme, isDark } = useAppTheme();
  const effectiveDark = darkMode ?? isDark;
  const serialized = JSON.stringify({ ...mapInput, pickingPoint: Boolean(onSelectPoint), darkMode: effectiveDark });
  const html = useMemo(() => buildLeafletHtml(JSON.parse(serialized)), [serialized]);

  return (
    <View
      onTouchStart={() => onInteractChange?.(true)}
      onTouchEnd={() => onInteractChange?.(false)}
      onTouchCancel={() => onInteractChange?.(false)}
      style={[
        styles.wrap,
        fillContainer ? styles.fillWrap : { height },
        {
          borderColor: theme.border,
          backgroundColor: theme.surfaceMuted,
        },
      ]}
    >
      <WebView
        originWhitelist={['*']}
        source={{ html }}
        style={styles.webview}
        javaScriptEnabled
        domStorageEnabled
        nestedScrollEnabled
        scrollEnabled={false}
        scalesPageToFit={false}
        setBuiltInZoomControls={false}
        setDisplayZoomControls={false}
        overScrollMode="never"
        onMessage={event => {
          try {
            const payload = JSON.parse(event.nativeEvent.data);
            if (payload?.type === 'SELECT_MARKER' && onSelectMarker) {
              onSelectMarker(payload.id, payload.name);
            } else if (payload?.type === 'SELECT_POINT' && Number.isFinite(payload.lat) && Number.isFinite(payload.lng)) {
              onSelectPoint?.({ lat: payload.lat, lng: payload.lng });
            } else if (payload?.type === 'MAP_INTERACT' && onInteractChange) {
              onInteractChange(Boolean(payload.active));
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
    borderRadius: radius.xl,
    overflow: 'hidden',
    borderWidth: 1,
  },
  fillWrap: {
    flex: 1,
    minHeight: 0,
    height: '100%',
  },
  webview: { flex: 1, backgroundColor: 'transparent' },
});
