import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { AppIcon } from '@/components/ui/AppIcon';
import { useTravel } from '@/features/travel/context';
import { searchDestinations, type Destination } from '@/services/travel-api';
import { useAppTheme } from '@/theme/ThemeProvider';
import { fonts, spacing, surfaceMetrics } from '@/theme/highland';

export function DestinationPickerModal({
  visible,
  selectedId,
  onSelect,
  onClose,
}: {
  visible: boolean;
  selectedId?: string;
  onSelect: (dest: Destination) => void;
  onClose: () => void;
}) {
  const { theme } = useAppTheme();
  const { destinations } = useTravel();
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [remoteResults, setRemoteResults] = useState<Destination[]>([]);

  const [prevVisible, setPrevVisible] = useState(visible);
  if (visible !== prevVisible) {
    setPrevVisible(visible);
    if (!visible) {
      setQuery('');
      setRemoteResults([]);
    }
  }

  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 2) return;
    const timer = setTimeout(() => {
      setSearching(true);
      searchDestinations(trimmed)
        .then(res => setRemoteResults(res))
        .catch(() => setRemoteResults([]))
        .finally(() => setSearching(false));
    }, 320);
    return () => clearTimeout(timer);
  }, [query]);

  const list = query.trim().length >= 2 ? remoteResults : destinations;
  const placeholderCities =
    destinations.length > 0
      ? destinations
          .slice(0, 4)
          .map(d => d.name)
          .join(', ')
      : 'Đà Lạt, Đà Nẵng, Hội An, Phú Quốc';

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={[styles.backdrop, { backgroundColor: theme.scrim }]}>
        <View style={[styles.sheet, { backgroundColor: theme.bg, borderColor: theme.border }]}>
          <View style={[styles.handle, { backgroundColor: theme.borderStrong }]} />

          <View style={styles.header}>
            <View style={{ flex: 1 }}>
              <Text accessibilityRole="header" style={[styles.title, { color: theme.ink }]}>
                Chọn điểm đến
              </Text>
              <Text style={[styles.subtitle, { color: theme.muted }]}>
                Chọn thành phố có sẵn hoặc tìm bất kỳ điểm đến nào
              </Text>
            </View>
            <Pressable
              onPress={onClose}
              accessibilityRole="button"
              accessibilityLabel="Đóng chọn điểm đến"
              style={[styles.closeBtn, { backgroundColor: theme.surface, borderColor: theme.border }]}
            >
              <AppIcon name="close" size={18} color={theme.ink} weight="bold" />
            </Pressable>
          </View>

          <View style={[styles.searchBox, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            <AppIcon name="search" size={18} color={theme.muted} weight="duotone" />
            <TextInput
              value={query}
              onChangeText={setQuery}
              placeholder={`Tìm thành phố (${placeholderCities}...)`}
              placeholderTextColor={theme.muted}
              style={[styles.searchInput, { color: theme.ink }]}
            />
            {searching ? (
              <ActivityIndicator size="small" color={theme.primary} />
            ) : query ? (
              <Pressable onPress={() => setQuery('')} hitSlop={8}>
                <AppIcon name="close" size={16} color={theme.muted} weight="bold" />
              </Pressable>
            ) : null}
          </View>

          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.list}>
            {list.map(dest => {
              const active = dest.destination_id === selectedId;
              const isCurated = dest.catalog_status === 'CURATED';
              return (
                <Pressable
                  key={dest.destination_id}
                  onPress={() => {
                    onSelect(dest);
                    onClose();
                  }}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  style={({ pressed }) => [
                    styles.row,
                    {
                      backgroundColor: active ? theme.primarySoft : theme.surface,
                      borderColor: active ? theme.primary : theme.border,
                      opacity: pressed ? 0.9 : 1,
                    },
                  ]}
                >
                  <View
                    style={[
                      styles.pinCircle,
                      { backgroundColor: isCurated ? theme.primarySoft : theme.surfaceMuted },
                    ]}
                  >
                    <AppIcon
                      name={isCurated ? 'star' : 'pin'}
                      size={18}
                      color={isCurated ? theme.primary : theme.muted}
                      weight="duotone"
                    />
                  </View>

                  <View style={{ flex: 1, gap: 2 }}>
                    <View style={styles.nameRow}>
                      <Text style={[styles.destName, { color: theme.ink }]}>{dest.name}</Text>
                      <View
                        style={[
                          styles.badge,
                          {
                            backgroundColor: isCurated ? theme.primarySoft : theme.surfaceMuted,
                          },
                        ]}
                      >
                        <Text
                          style={[
                            styles.badgeText,
                            { color: isCurated ? theme.primary : theme.muted },
                          ]}
                        >
                          {isCurated
                            ? `Dữ liệu chuyên sâu${dest.places_count ? ` · ${dest.places_count}` : ''}`
                            : 'Khám phá trực tuyến'}
                        </Text>
                      </View>
                    </View>
                    <Text numberOfLines={1} style={[styles.destMeta, { color: theme.muted }]}>
                      {[dest.region, dest.country].filter(Boolean).join(', ')}
                      {dest.tagline ? ` · ${dest.tagline}` : ''}
                    </Text>
                  </View>

                  {active ? (
                    <AppIcon name="checkCircle" size={20} color={theme.primary} weight="fill" />
                  ) : (
                    <AppIcon name="caretRight" size={16} color={theme.muted} weight="bold" />
                  )}
                </Pressable>
              );
            })}

            {!searching && list.length === 0 && (
              <View style={styles.emptyBox}>
                <AppIcon name="globe" size={28} color={theme.muted} weight="fill" />
                <Text style={[styles.emptyText, { color: theme.muted }]}>
                  Không tìm thấy điểm đến phù hợp với &ldquo;{query}&rdquo;.
                </Text>
              </View>
            )}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  sheet: {
    borderTopLeftRadius: surfaceMetrics.sheetRadius,
    borderTopRightRadius: surfaceMetrics.sheetRadius,
    borderTopWidth: 1,
    maxHeight: '85%',
    paddingHorizontal: spacing.md,
    paddingTop: 10,
    paddingBottom: 24,
    width: '100%',
    maxWidth: 640,
    alignSelf: 'center',
    gap: 12,
  },
  handle: {
    width: 42,
    height: 4,
    borderRadius: 2,
    alignSelf: 'center',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  title: {
    fontSize: 20,
    fontFamily: fonts.sansBold,
    letterSpacing: -0.3,
  },
  subtitle: {
    fontSize: 12.5,
    fontFamily: fonts.sans,
    marginTop: 2,
  },
  closeBtn: {
    width: 36,
    height: 36,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderRadius: surfaceMetrics.controlRadius,
    paddingHorizontal: 14,
    minHeight: surfaceMetrics.inputHeight,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    fontFamily: fonts.sans,
    paddingVertical: 10,
  },
  list: {
    gap: 8,
    paddingBottom: 16,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderRadius: surfaceMetrics.cardRadius,
    borderWidth: 1,
  },
  pinCircle: {
    width: 38,
    height: 38,
    borderRadius: surfaceMetrics.controlRadius,
    alignItems: 'center',
    justifyContent: 'center',
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  destName: {
    fontSize: 15,
    fontFamily: fonts.sansBold,
  },
  badge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: surfaceMetrics.chipRadius,
  },
  badgeText: {
    fontSize: 10.5,
    fontFamily: fonts.sansBold,
  },
  destMeta: {
    fontSize: 12,
    fontFamily: fonts.sans,
  },
  emptyBox: {
    alignItems: 'center',
    paddingVertical: 32,
    gap: 8,
  },
  emptyText: {
    fontSize: 13.5,
    fontFamily: fonts.sans,
    textAlign: 'center',
  },
});
