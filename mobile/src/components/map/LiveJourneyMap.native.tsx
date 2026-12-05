import { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import { WebView } from 'react-native-webview';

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

  return (
    <View
      onTouchStart={() => onInteractChange?.(true)}
      onTouchEnd={() => onInteractChange?.(false)}
      onTouchCancel={() => onInteractChange?.(false)}
      style={[
        styles.wrap,
        {
          height,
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
  webview: { flex: 1, backgroundColor: 'transparent' },
});
