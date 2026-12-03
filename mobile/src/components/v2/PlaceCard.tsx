import { Image } from 'expo-image';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { RichPlace } from '@/services/v2-api';
import { CATEGORY_META, DIFFICULTY_META, formatPriceRange, highland } from '@/theme/highland';

export function PlaceCard({
  place,
  compact = false,
  selectedStay = false,
  onPress,
  primaryAction,
}: {
  place: Partial<RichPlace>;
  compact?: boolean;
  selectedStay?: boolean;
  onPress?: () => void;
  primaryAction?: { label: string; onPress: () => void };
}) {
  const cat = CATEGORY_META[place.category || 'SIGHTSEEING'] ?? CATEGORY_META.SIGHTSEEING;
  const diff = DIFFICULTY_META[place.road_difficulty || 'EASY'] ?? DIFFICULTY_META.EASY;

  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        s.card,
        compact && s.compactCard,
        selectedStay && s.selectedStayCard,
        pressed && onPress && { opacity: 0.92 },
      ]}
    >
      <View style={[s.imageWrap, compact && s.compactImageWrap]}>
        {place.image_url ? (
          <Image source={{ uri: place.image_url }} contentFit="cover" style={StyleSheet.absoluteFill} />
        ) : (
          <View style={[StyleSheet.absoluteFill, { backgroundColor: cat.bg, alignItems: 'center', justifyContent: 'center' }]}>
            <Text style={{ fontSize: 32 }}>{cat.emoji}</Text>
          </View>
        )}
        <View style={s.topBadges}>
          <View style={[s.badge, { backgroundColor: 'rgba(255,255,255,0.93)' }]}>
            <Text style={[s.badgeText, { color: cat.color }]}>
              {cat.emoji} {cat.short}
            </Text>
          </View>
          {place.rating ? (
            <View style={[s.badge, { backgroundColor: 'rgba(16,36,33,0.82)' }]}>
              <Text style={[s.badgeText, { color: '#FFF' }]}>★ {place.rating.toFixed(1)}</Text>
            </View>
          ) : null}
        </View>
        {selectedStay && (
          <View style={s.stayTag}>
            <Text style={s.stayTagText}>✓ Đang chọn làm điểm lưu trú</Text>
          </View>
        )}
      </View>

      <View style={s.body}>
        <Text numberOfLines={2} style={s.name}>
          {place.name}
        </Text>
        {!!place.address && (
          <Text numberOfLines={1} style={s.address}>
            {place.address}
          </Text>
        )}

        <View style={s.metaRow}>
          <View style={[s.pill, { backgroundColor: diff.bg }]}>
            <Text style={[s.pillText, { color: diff.color }]}>{diff.label}</Text>
          </View>
          <View style={[s.pill, { backgroundColor: highland.surfaceMuted }]}>
            <Text style={[s.pillText, { color: highland.inkSecondary }]}>
              {formatPriceRange(place.price_min_vnd, place.price_max_vnd)}
              {place.category === 'STAY' ? '/đêm' : ''}
            </Text>
          </View>
          {place.environment === 'INDOOR' && (
            <View style={[s.pill, { backgroundColor: highland.infoSoft }]}>
              <Text style={[s.pillText, { color: highland.info }]}>☔ Trong nhà</Text>
            </View>
          )}
        </View>

        {!compact && !!place.social_highlights?.[0] && (
          <Text numberOfLines={2} style={s.highlight}>
            “{place.social_highlights[0]}”
          </Text>
        )}

        {!!place.solo_tips && (
          <Text numberOfLines={2} style={s.tip}>
            💡 {place.solo_tips}
          </Text>
        )}

        {primaryAction && (
          <Pressable
            onPress={primaryAction.onPress}
            style={({ pressed }) => [s.actionBtn, pressed && { opacity: 0.82 }]}
          >
            <Text style={s.actionText}>{primaryAction.label}</Text>
          </Pressable>
        )}
      </View>
    </Pressable>
  );
}

const s = StyleSheet.create({
  card: {
    backgroundColor: highland.surface,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: highland.border,
    overflow: 'hidden',
    shadowColor: '#0A2421',
    shadowOpacity: 0.06,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 3 },
    elevation: 2,
  },
  compactCard: { width: 252 },
  selectedStayCard: { borderColor: highland.pine, borderWidth: 2 },
  imageWrap: { width: '100%', height: 156, position: 'relative', backgroundColor: highland.surfaceMuted },
  compactImageWrap: { height: 118 },
  topBadges: {
    position: 'absolute',
    top: 10,
    left: 10,
    right: 10,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  badge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999 },
  badgeText: { fontSize: 11, fontWeight: '700' },
  stayTag: {
    position: 'absolute',
    bottom: 8,
    left: 10,
    backgroundColor: highland.pine,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  stayTagText: { color: '#FFF', fontSize: 11, fontWeight: '700' },
  body: { padding: 14, gap: 7 },
  name: { fontSize: 16, fontWeight: '800', color: highland.ink, lineHeight: 21 },
  address: { fontSize: 12, color: highland.muted },
  metaRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 2 },
  pill: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8 },
  pillText: { fontSize: 11, fontWeight: '700' },
  highlight: { fontSize: 12, color: highland.inkSecondary, fontStyle: 'italic', lineHeight: 17 },
  tip: { fontSize: 12, color: highland.muted, lineHeight: 17 },
  actionBtn: {
    marginTop: 6,
    backgroundColor: highland.pineSoft,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 12,
    alignItems: 'center',
  },
  actionText: { color: highland.pine, fontSize: 13, fontWeight: '800' },
});
