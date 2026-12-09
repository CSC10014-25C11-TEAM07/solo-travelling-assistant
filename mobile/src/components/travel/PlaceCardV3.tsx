import { Image } from 'expo-image';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { AppIcon } from '@/components/ui/AppIcon';
import { resolveAssetUrl } from '@/features/plan/api';
import { useTravel } from '@/features/travel/context';
import { formatPriceRangeV3, type PlaceV3 } from '@/services/travel-api';
import { useAppTheme } from '@/theme/ThemeProvider';
import { fonts, getCategoryMeta, radius } from '@/theme/highland';

export function PlaceCardV3({
  place,
  compact = false,
  horizontal = false,
  selected = false,
  onPress,
  onAddPress,
  addLabel,
}: {
  place: PlaceV3;
  compact?: boolean;
  horizontal?: boolean;
  selected?: boolean;
  onPress?: () => void;
  onAddPress?: () => void;
  addLabel?: string;
}) {
  const { theme } = useAppTheme();
  const { savedPlaceIds, toggleSavePlace } = useTravel();
  const catMap = getCategoryMeta(theme);
  const cat = catMap[place.subcategory || place.category] ?? catMap[place.category] ?? catMap.SIGHTSEEING;
  const resolvedImage = resolveAssetUrl(place.image_url);
  const isSaved = savedPlaceIds.has(place.place_id) || Boolean(place.is_saved);
  const priceLabel = formatPriceRangeV3(
    place.price_min_vnd,
    place.price_max_vnd,
    place.category === 'STAY' ? '/đêm' : ''
  );

  if (horizontal) {
    return (
      <Pressable
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={`${place.name}, ${cat.short}, ${priceLabel}`}
        style={({ pressed }) => [
          styles.hCard,
          {
            backgroundColor: theme.surface,
            borderColor: selected ? theme.primary : theme.border,
            borderWidth: selected ? 1.5 : 1,
            opacity: pressed ? 0.96 : 1,
          },
        ]}
      >
        <View style={[styles.hThumb, { backgroundColor: theme.surfaceMuted }]}>
          {resolvedImage ? (
            <Image source={{ uri: resolvedImage }} contentFit="cover" transition={200} style={StyleSheet.absoluteFill} />
          ) : (
            <View style={[StyleSheet.absoluteFill, styles.fallbackIcon, { backgroundColor: cat.bg }]}>
              <AppIcon name={cat.icon} size={24} color={cat.color} weight="duotone" />
            </View>
          )}
          <Pressable
            onPress={() => void toggleSavePlace(place)}
            accessibilityRole="button"
            accessibilityLabel={isSaved ? 'Bỏ lưu địa điểm' : 'Lưu địa điểm'}
            hitSlop={6}
            style={[styles.miniHeart, { backgroundColor: 'rgba(15, 23, 42, 0.56)' }]}
          >
            <AppIcon
              name="heart"
              size={14}
              color={isSaved ? '#FF6B6B' : '#FFFFFF'}
              weight={isSaved ? 'fill' : 'regular'}
            />
          </Pressable>
        </View>

        <View style={styles.hBody}>
          <View style={styles.hTopRow}>
            <Text style={[styles.catMicro, { color: cat.color }]} numberOfLines={1}>
              {cat.short}
            </Text>
            {place.rating > 0 ? (
              <View style={styles.inlineRating}>
                <AppIcon name="star" size={12} color="#F59E0B" weight="fill" />
                <Text style={[styles.inlineRatingText, { color: theme.ink }]}>{place.rating.toFixed(1)}</Text>
              </View>
            ) : null}
          </View>
          <Text numberOfLines={1} style={[styles.hName, { color: theme.ink }]}>
            {place.name}
          </Text>
          {!!place.address && (
            <Text numberOfLines={1} style={[styles.addressText, { color: theme.muted }]}>
              {place.address}
            </Text>
          )}
          <View style={styles.hFootRow}>
            <Text style={[styles.priceText, { color: theme.primary }]} numberOfLines={1}>
              {priceLabel}
            </Text>
            {place.is_open_now !== undefined ? (
              <View
                style={[
                  styles.openDotPill,
                  { backgroundColor: place.is_open_now ? theme.successSoft : theme.dangerSoft },
                ]}
              >
                <Text
                  style={[
                    styles.openDotText,
                    { color: place.is_open_now ? theme.success : theme.danger },
                  ]}
                >
                  {place.is_open_now ? 'Đang mở' : 'Đóng cửa'}
                </Text>
              </View>
            ) : null}
            {onAddPress ? (
              <Pressable
                onPress={onAddPress}
                accessibilityRole="button"
                accessibilityLabel={addLabel || 'Thêm vào chuyến đi'}
                style={[styles.hAddBtn, { backgroundColor: theme.primarySoft, borderColor: theme.primaryBorder }]}
              >
                <AppIcon name="plus" size={13} color={theme.primary} weight="bold" />
                <Text style={[styles.hAddText, { color: theme.primary }]}>{addLabel || 'Thêm'}</Text>
              </Pressable>
            ) : null}
          </View>
        </View>
      </Pressable>
    );
  }

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${place.name}, ${cat.short}, ${priceLabel}`}
      style={({ pressed }) => [
        styles.card,
        compact && styles.cardCompact,
        {
          backgroundColor: theme.surface,
          borderColor: selected ? theme.primary : theme.border,
          borderWidth: selected ? 1.5 : 1,
          opacity: pressed ? 0.96 : 1,
        },
      ]}
    >
      <View style={[styles.media, compact && styles.mediaCompact, { backgroundColor: theme.surfaceMuted }]}>
        {resolvedImage ? (
          <Image
            source={{ uri: resolvedImage }}
            contentFit="cover"
            transition={220}
            style={StyleSheet.absoluteFill}
          />
        ) : (
          <View style={[StyleSheet.absoluteFill, styles.fallbackIcon, { backgroundColor: cat.bg }]}>
            <AppIcon name={cat.icon} size={34} color={cat.color} weight="duotone" />
          </View>
        )}

        <View style={styles.mediaTopRow}>
          <View style={[styles.catBadge, { backgroundColor: theme.floatingBg }]}>
            <AppIcon name={cat.icon} size={12} color={cat.color} weight="duotone" />
            <Text style={[styles.catBadgeText, { color: theme.ink }]}>{cat.short}</Text>
          </View>

          <Pressable
            onPress={() => void toggleSavePlace(place)}
            accessibilityRole="button"
            accessibilityLabel={isSaved ? 'Bỏ lưu địa điểm' : 'Lưu địa điểm'}
            hitSlop={6}
            style={[styles.heartBtn, { backgroundColor: 'rgba(15, 23, 42, 0.52)' }]}
          >
            <AppIcon
              name="heart"
              size={16}
              color={isSaved ? '#FF6B6B' : '#FFFFFF'}
              weight={isSaved ? 'fill' : 'regular'}
            />
          </Pressable>
        </View>

        <View style={styles.mediaBottomRow}>
          {place.is_open_now !== undefined ? (
            <View
              style={[
                styles.statusPill,
                { backgroundColor: place.is_open_now ? 'rgba(22, 163, 74, 0.90)' : 'rgba(220, 38, 38, 0.88)' },
              ]}
            >
              <Text style={styles.statusPillText}>{place.is_open_now ? 'Đang mở cửa' : 'Đang đóng'}</Text>
            </View>
          ) : (
            <View />
          )}

          {place.rating > 0 ? (
            <View style={[styles.ratingPill, { backgroundColor: theme.floatingDarkBg }]}>
              <AppIcon name="star" size={12} color="#FBBF24" weight="fill" />
              <Text style={styles.ratingText}>{place.rating.toFixed(1)}</Text>
            </View>
          ) : null}
        </View>
      </View>

      <View style={styles.body}>
        <Text numberOfLines={compact ? 1 : 2} style={[styles.name, { color: theme.ink }]}>
          {place.name}
        </Text>

        {!!place.address && (
          <View style={styles.locRow}>
            <AppIcon name="pin" size={13} color={theme.muted} weight="duotone" />
            <Text numberOfLines={1} style={[styles.addressText, { color: theme.muted }]}>
              {place.address}
            </Text>
          </View>
        )}

        <View style={styles.metaFoot}>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={[styles.priceText, { color: theme.primary }]} numberOfLines={1}>
              {priceLabel}
            </Text>
            {place.distance_km !== undefined ? (
              <Text style={[styles.distText, { color: theme.muted }]}>
                Cách {place.distance_km.toFixed(1)} km
              </Text>
            ) : place.opening_hours?.open ? (
              <Text style={[styles.distText, { color: theme.muted }]}>
                {place.opening_hours.open} – {place.opening_hours.close}
              </Text>
            ) : null}
          </View>

          {onAddPress ? (
            <Pressable
              onPress={onAddPress}
              accessibilityRole="button"
              accessibilityLabel={addLabel || 'Thêm vào chuyến đi'}
              style={({ pressed }) => [
                styles.addBtn,
                {
                  backgroundColor: theme.primarySoft,
                  borderColor: theme.primaryBorder,
                  opacity: pressed ? 0.8 : 1,
                },
              ]}
            >
              <AppIcon name="plus" size={14} color={theme.primary} weight="bold" />
              <Text style={[styles.addBtnText, { color: theme.primary }]}>
                {addLabel || (place.category === 'STAY' ? 'Chọn ở' : 'Thêm')}
              </Text>
            </Pressable>
          ) : null}
        </View>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: radius.lg,
    overflow: 'hidden',
  },
  cardCompact: {
    width: 248,
  },
  media: {
    width: '100%',
    aspectRatio: 16 / 10,
    position: 'relative',
    justifyContent: 'space-between',
    padding: 10,
  },
  mediaCompact: {
    aspectRatio: 16 / 10,
  },
  fallbackIcon: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  mediaTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    zIndex: 2,
  },
  mediaBottomRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    zIndex: 2,
  },
  catBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: radius.pill,
  },
  catBadgeText: {
    fontSize: 11,
    fontFamily: fonts.sansBold,
  },
  heartBtn: {
    width: 34,
    height: 34,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  statusPill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radius.pill,
  },
  statusPillText: {
    color: '#FFFFFF',
    fontSize: 10.5,
    fontFamily: fonts.sansBold,
  },
  ratingPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: radius.pill,
  },
  ratingText: {
    color: '#FFFFFF',
    fontSize: 11.5,
    fontFamily: fonts.monoBold,
  },
  body: {
    padding: 12,
    gap: 6,
  },
  name: {
    fontSize: 15,
    fontFamily: fonts.sansBold,
    lineHeight: 20,
    letterSpacing: -0.1,
  },
  locRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  addressText: {
    flex: 1,
    fontSize: 12,
    fontFamily: fonts.sans,
  },
  metaFoot: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginTop: 2,
  },
  priceText: {
    fontSize: 13.5,
    fontFamily: fonts.monoBold,
  },
  distText: {
    fontSize: 11,
    fontFamily: fonts.sans,
  },
  addBtn: {
    minHeight: 34,
    paddingHorizontal: 11,
    borderRadius: radius.pill,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  addBtnText: {
    fontSize: 12,
    fontFamily: fonts.sansBold,
  },
  // Horizontal compact row card
  hCard: {
    flexDirection: 'row',
    borderRadius: radius.lg,
    overflow: 'hidden',
    padding: 10,
    gap: 12,
    alignItems: 'center',
  },
  hThumb: {
    width: 88,
    height: 88,
    borderRadius: radius.md,
    overflow: 'hidden',
    position: 'relative',
  },
  miniHeart: {
    position: 'absolute',
    top: 6,
    right: 6,
    width: 26,
    height: 26,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  hBody: {
    flex: 1,
    gap: 4,
  },
  hTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  catMicro: {
    fontSize: 11,
    fontFamily: fonts.sansBold,
  },
  inlineRating: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  inlineRatingText: {
    fontSize: 12,
    fontFamily: fonts.monoBold,
  },
  hName: {
    fontSize: 14.5,
    fontFamily: fonts.sansBold,
  },
  hFootRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 2,
  },
  openDotPill: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: radius.pill,
  },
  openDotText: {
    fontSize: 10.5,
    fontFamily: fonts.sansBold,
  },
  hAddBtn: {
    marginLeft: 'auto',
    minHeight: 30,
    paddingHorizontal: 10,
    borderRadius: radius.pill,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  hAddText: {
    fontSize: 11.5,
    fontFamily: fonts.sansBold,
  },
});
