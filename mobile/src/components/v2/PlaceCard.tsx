import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import {
  BadgePill,
  cardShadow,
  type IoniconName,
} from '@/components/ui/travel-primitives';
import type { RichPlace } from '@/services/v2-api';
import { useAppTheme } from '@/theme/ThemeProvider';
import {
  formatPriceRange,
  getCategoryMeta,
  getDifficultyMeta,
  radius,
  spacing,
} from '@/theme/highland';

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
  const { theme } = useAppTheme();
  const catMap = getCategoryMeta(theme);
  const diffMap = getDifficultyMeta(theme);
  const cat = catMap[place.category || 'SIGHTSEEING'] ?? catMap.SIGHTSEEING;
  const diff = diffMap[place.road_difficulty || 'EASY'] ?? diffMap.EASY;

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityLabel={place.name ? `Xem chi tiết ${place.name}` : undefined}
      style={({ pressed }) => [
        styles.card,
        compact && styles.compactCard,
        {
          backgroundColor: theme.surface,
          borderColor: selectedStay ? theme.pine : theme.border,
          borderWidth: selectedStay ? 2 : 1,
          opacity: pressed && onPress ? 0.92 : 1,
        },
        cardShadow(theme),
      ]}
    >
      <View
        style={[
          styles.imageWrap,
          compact && styles.compactImageWrap,
          { backgroundColor: theme.surfaceMuted },
        ]}
      >
        {place.image_url ? (
          <Image source={{ uri: place.image_url }} contentFit="cover" style={StyleSheet.absoluteFill} />
        ) : (
          <View
            style={[
              StyleSheet.absoluteFill,
              { backgroundColor: cat.bg, alignItems: 'center', justifyContent: 'center' },
            ]}
          >
            <Ionicons
              name={cat.icon as IoniconName}
              size={34}
              color={cat.color}
              accessibilityElementsHidden
              importantForAccessibility="no"
            />
          </View>
        )}

        <View style={styles.topBadges}>
          <View style={[styles.floatingBadge, { backgroundColor: theme.floatingBg }]}>
            <Ionicons
              name={cat.icon as IoniconName}
              size={13}
              color={cat.color}
              accessibilityElementsHidden
              importantForAccessibility="no"
            />
            <Text style={[styles.badgeText, { color: theme.ink }]}>{cat.short}</Text>
          </View>
          {place.rating ? (
            <View style={[styles.floatingBadge, { backgroundColor: theme.floatingDarkBg }]}>
              <Ionicons
                name="star"
                size={12}
                color="#FBBF24"
                accessibilityElementsHidden
                importantForAccessibility="no"
              />
              <Text style={[styles.badgeText, { color: '#FFFFFF', fontVariant: ['tabular-nums'] }]}>
                {place.rating.toFixed(1)}
              </Text>
            </View>
          ) : null}
        </View>

        {selectedStay && (
          <View style={[styles.stayTag, { backgroundColor: theme.pine }]}>
            <Ionicons
              name="checkmark-circle"
              size={13}
              color={theme.onPine}
              accessibilityElementsHidden
              importantForAccessibility="no"
            />
            <Text style={[styles.stayTagText, { color: theme.onPine }]}>
              Đang chọn làm điểm lưu trú
            </Text>
          </View>
        )}
      </View>

      <View style={styles.body}>
        <Text numberOfLines={2} style={[styles.name, { color: theme.ink }]}>
          {place.name}
        </Text>

        {!!place.address && (
          <View style={styles.addressRow}>
            <Ionicons
              name="location-outline"
              size={13}
              color={theme.muted}
              accessibilityElementsHidden
              importantForAccessibility="no"
            />
            <Text numberOfLines={1} style={[styles.address, { color: theme.muted }]}>
              {place.address}
            </Text>
          </View>
        )}

        <View style={styles.metaRow}>
          <BadgePill
            icon={diff.icon as IoniconName}
            label={diff.label}
            color={diff.color}
            bg={diff.bg}
          />
          <BadgePill
            icon="pricetag-outline"
            label={`${formatPriceRange(place.price_min_vnd, place.price_max_vnd)}${
              place.category === 'STAY' ? '/đêm' : ''
            }`}
            color={theme.inkSecondary}
            bg={theme.surfaceMuted}
          />
          {place.environment === 'INDOOR' && (
            <BadgePill
              icon="umbrella-outline"
              label="Trong nhà"
              color={theme.info}
              bg={theme.infoSoft}
            />
          )}
        </View>

        {!compact && !!place.social_highlights?.[0] && (
          <View
            style={[
              styles.quoteBox,
              { backgroundColor: theme.surfaceSubtle, borderLeftColor: theme.pine },
            ]}
          >
            <Text numberOfLines={2} style={[styles.highlight, { color: theme.inkSecondary }]}>
              “{place.social_highlights[0]}”
            </Text>
          </View>
        )}

        {!!place.solo_tips && (
          <View style={styles.tipRow}>
            <Ionicons
              name="bulb-outline"
              size={14}
              color={theme.accentDark}
              style={{ marginTop: 2 }}
              accessibilityElementsHidden
              importantForAccessibility="no"
            />
            <Text numberOfLines={2} style={[styles.tip, { color: theme.muted }]}>
              {place.solo_tips}
            </Text>
          </View>
        )}

        {primaryAction && (
          <Pressable
            onPress={primaryAction.onPress}
            accessibilityRole="button"
            accessibilityLabel={primaryAction.label}
            style={({ pressed }) => [
              styles.actionBtn,
              {
                backgroundColor: selectedStay ? theme.pine : theme.pineSoft,
                borderColor: selectedStay ? theme.pine : theme.pineBorder,
                opacity: pressed ? 0.82 : 1,
              },
            ]}
          >
            <Ionicons
              name={selectedStay ? 'checkmark-circle' : 'add-circle-outline'}
              size={16}
              color={selectedStay ? theme.onPine : theme.pine}
              accessibilityElementsHidden
              importantForAccessibility="no"
            />
            <Text
              style={[
                styles.actionText,
                { color: selectedStay ? theme.onPine : theme.pine },
              ]}
              numberOfLines={1}
            >
              {primaryAction.label.replace(/^[✓🏡+\s]+/, '')}
            </Text>
          </Pressable>
        )}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: radius.xl,
    overflow: 'hidden',
  },
  compactCard: { width: 258 },
  imageWrap: {
    width: '100%',
    height: 168,
    position: 'relative',
  },
  compactImageWrap: { height: 124 },
  topBadges: {
    position: 'absolute',
    top: 10,
    left: 10,
    right: 10,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  floatingBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.pill,
  },
  badgeText: {
    fontSize: 11,
    fontWeight: '800',
  },
  stayTag: {
    position: 'absolute',
    bottom: 10,
    left: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.pill,
  },
  stayTagText: {
    fontSize: 11,
    fontWeight: '800',
  },
  body: {
    padding: spacing.md,
    gap: spacing.xs,
  },
  name: {
    fontSize: 16,
    fontWeight: '800',
    lineHeight: 22,
    letterSpacing: -0.2,
  },
  addressRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  address: {
    flex: 1,
    fontSize: 12,
  },
  metaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 2,
  },
  quoteBox: {
    borderLeftWidth: 3,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  highlight: {
    fontSize: 12,
    fontStyle: 'italic',
    lineHeight: 18,
  },
  tipRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 6,
  },
  tip: {
    flex: 1,
    fontSize: 12,
    lineHeight: 18,
  },
  actionBtn: {
    marginTop: 4,
    minHeight: 44,
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: radius.md,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  actionText: {
    fontSize: 13,
    fontWeight: '800',
  },
});
