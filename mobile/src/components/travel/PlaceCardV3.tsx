import { Image } from 'expo-image';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { PosterScrimGradient } from '@/components/travel/PosterScrimGradient';
import { AppIcon } from '@/components/ui/AppIcon';
import { resolveAssetUrl } from '@/features/plan/api';
import { useTravel } from '@/features/travel/context';
import { useDesktopLayout } from '@/hooks/use-desktop-layout';
import { formatPriceRangeV3, type PlaceV3 } from '@/services/travel-api';
import { useAppTheme } from '@/theme/ThemeProvider';
import { fonts, getCategoryMeta, primitives, surfaceMetrics } from '@/theme/highland';
import { optimizePreviewImageUrl } from '@/utils/image-url';
import { formatPosterMetaLine, formatShortAreaTag } from '@/utils/poster-card';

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
  const { isDesktop } = useDesktopLayout();
  const { savedPlaceIds, toggleSavePlace } = useTravel();
  const catMap = getCategoryMeta(theme);
  const cat = catMap[place.subcategory || place.category] ?? catMap[place.category] ?? catMap.SIGHTSEEING;
  const resolvedImage = optimizePreviewImageUrl(resolveAssetUrl(place.image_url), {
    isDesktop,
    variant: horizontal ? 'thumb' : 'card',
  });
  const isSaved = savedPlaceIds.has(place.place_id) || Boolean(place.is_saved);
  const priceLabel = formatPriceRangeV3(
    place.price_min_vnd,
    place.price_max_vnd,
    place.category === 'STAY' ? '/đêm' : ''
  );

  if (horizontal) {
    return (
      <View
        testID="hover-zoom-card"
        style={[
          styles.hCard,
          {
            backgroundColor: theme.surface,
            borderColor: selected ? theme.primary : theme.border,
            borderWidth: selected ? 1.5 : 1,
          },
        ]}
      >
        <View
          style={[
            styles.hThumb,
            isDesktop && styles.hThumbDesktop,
            { backgroundColor: theme.surfaceMuted },
          ]}
        >
          <Pressable
            onPress={onPress}
            disabled={!onPress}
            accessibilityRole={onPress ? 'button' : undefined}
            accessibilityLabel={`${place.name}, ${cat.short}, ${priceLabel}`}
            style={({ pressed }) => [StyleSheet.absoluteFill, onPress && pressed && { opacity: 0.9 }]}
          >
            {resolvedImage ? (
              <View testID="hover-zoom-media" style={StyleSheet.absoluteFill} pointerEvents="none">
                <Image
                  source={{ uri: resolvedImage }}
                  contentFit="cover"
                  contentPosition="center"
                  transition={200}
                  style={StyleSheet.absoluteFill}
                />
              </View>
            ) : (
              <View style={[StyleSheet.absoluteFill, styles.fallbackIcon, { backgroundColor: cat.bg }]}>
                <AppIcon name={cat.icon} size={24} color={cat.color} weight="fill" />
              </View>
            )}
          </Pressable>
          <Pressable
            onPress={() => void toggleSavePlace(place)}
            accessibilityRole="button"
            accessibilityLabel={isSaved ? 'Bỏ lưu địa điểm' : 'Lưu địa điểm'}
            hitSlop={6}
            style={[styles.miniHeart, { backgroundColor: theme.surface }]}
          >
            <AppIcon
              name="heart"
              size={14}
              color={isSaved ? primitives.coral600 : theme.paletteSky}
              weight="fill"
            />
          </Pressable>
        </View>

        <View style={styles.hBody}>
          <Pressable
            onPress={onPress}
            disabled={!onPress}
            accessibilityRole={onPress ? 'button' : undefined}
            accessibilityLabel={`${place.name}, ${cat.short}, ${priceLabel}`}
            style={({ pressed }) => [styles.hBodyMain, onPress && pressed && { opacity: 0.78 }]}
          >
            <View style={styles.hTopRow}>
              <Text style={[styles.catMicro, { color: cat.color }]} numberOfLines={1}>
                {cat.short}
              </Text>
              {place.rating > 0 ? (
                <View style={styles.inlineRating}>
                  <AppIcon name="star" size={12} color={theme.warning} weight="fill" />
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
          </Pressable>

          <View style={styles.hFootRow}>
            <Pressable
              onPress={onPress}
              disabled={!onPress}
              style={({ pressed }) => [styles.hFootInfo, onPress && pressed && { opacity: 0.78 }]}
            >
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
            </Pressable>
            {onAddPress ? (
              <Pressable
                onPress={onAddPress}
                accessibilityRole="button"
                accessibilityLabel={addLabel || 'Thêm vào chuyến đi'}
                style={[styles.hAddBtn, { backgroundColor: theme.paletteIce, borderColor: theme.paletteSky }]}
              >
                <AppIcon name="plus" size={13} color={theme.primary} weight="bold" />
                <Text style={[styles.hAddText, { color: theme.primary }]}>{addLabel || 'Thêm'}</Text>
              </Pressable>
            ) : null}
          </View>
        </View>
      </View>
    );
  }

  // Full-Bleed Editorial Poster Preview Card (Trip.com style)
  const areaTag = formatShortAreaTag(place.area, place.address, cat.short);
  const metaLine = formatPosterMetaLine({
    rating: place.rating,
    priceLabel,
    distanceKm: place.distance_km,
  });

  return (
    <View
      testID="hover-zoom-card"
      style={[
        styles.posterCard,
        compact
          ? isDesktop
            ? styles.posterCompactDesktop
            : styles.posterCompact
          : styles.posterWide,
        {
          backgroundColor: theme.paletteNavy,
          borderColor: selected ? theme.paletteNavy : theme.border,
          borderWidth: selected ? 2 : 1,
        },
      ]}
    >
      {/* Sibling 1: Full-card clickable photo + smooth navy gradient + overlay text */}
      <Pressable
        onPress={onPress}
        disabled={!onPress}
        accessibilityRole={onPress ? 'button' : undefined}
        accessibilityLabel={`${place.name}, ${cat.short}, ${priceLabel}`}
        style={({ pressed }) => [StyleSheet.absoluteFill, onPress && pressed && { opacity: 0.93 }]}
      >
        {resolvedImage ? (
          <View testID="hover-zoom-media" style={StyleSheet.absoluteFill} pointerEvents="none">
            <Image
              source={{ uri: resolvedImage }}
              contentFit="cover"
              contentPosition="center"
              transition={220}
              style={StyleSheet.absoluteFill}
            />
          </View>
        ) : (
          <View style={[StyleSheet.absoluteFill, styles.fallbackIcon, { backgroundColor: theme.paletteMist }]}>
            <AppIcon name={cat.icon} size={42} color={theme.paletteNavy} weight="fill" />
          </View>
        )}

        <PosterScrimGradient id={`place-${place.place_id}`} />

        <View style={styles.posterBottom} pointerEvents="none">
          {/* Compact frosted-ice tag chips (Area + Status / Rating highlight) */}
          <View style={styles.posterTagRow}>
            <View style={styles.posterMetaChip}>
              <Text numberOfLines={1} style={styles.posterMetaChipText}>
                {areaTag}
              </Text>
            </View>

            {place.is_open_now !== undefined ? (
              <View style={styles.posterMetaChip}>
                <View
                  style={[
                    styles.statusDot,
                    { backgroundColor: place.is_open_now ? '#157A3B' : '#B91C1C' },
                  ]}
                />
                <Text
                  numberOfLines={1}
                  style={[
                    styles.posterMetaChipText,
                    { color: place.is_open_now ? '#157A3B' : '#B91C1C' },
                  ]}
                >
                  {place.is_open_now ? 'Đang mở' : 'Đóng cửa'}
                </Text>
              </View>
            ) : place.rating > 0 ? (
              <View style={styles.posterMetaChip}>
                <AppIcon name="star" size={11} color="#08519C" weight="fill" />
                <Text style={[styles.posterMetaChipText, { color: '#08519C' }]}>
                  {place.rating.toFixed(1)}
                </Text>
              </View>
            ) : null}
          </View>

          {/* Bold White Place Name */}
          <Text
            numberOfLines={2}
            style={[
              styles.posterTitle,
              isDesktop && compact && styles.posterTitleDesktop,
            ]}
          >
            {place.name}
          </Text>

          {/* Clean Rating & Price Metadata Line (padded right when Add button sits inline) */}
          <View style={[styles.posterSubWrap, onAddPress ? styles.posterSubPadForBtn : undefined]}>
            <Text numberOfLines={1} style={styles.posterSubText}>
              {metaLine || priceLabel}
            </Text>
          </View>
        </View>
      </Pressable>

      {/* Sibling 2: Top Floating Row — Crisp White Category Badge & Solid White Heart Circle */}
      <View style={styles.posterTopRow} pointerEvents="box-none">
        <View style={styles.posterBrandBadge} pointerEvents="none">
          <AppIcon name={cat.icon} size={12} color={theme.paletteNavy} weight="fill" />
          <Text numberOfLines={1} style={[styles.posterBrandText, { color: theme.paletteNavy }]}>
            {cat.short}
          </Text>
        </View>

        <Pressable
          onPress={() => void toggleSavePlace(place)}
          accessibilityRole="button"
          accessibilityLabel={isSaved ? 'Bỏ lưu địa điểm' : 'Lưu địa điểm'}
          hitSlop={6}
          style={({ pressed }) => [
            styles.posterHeartBtn,
            { backgroundColor: theme.surface, opacity: pressed ? 0.84 : 1 },
          ]}
        >
          <AppIcon
            name="heart"
            size={17}
            color={isSaved ? '#E5484D' : theme.paletteSky}
            weight="fill"
          />
        </Pressable>
      </View>

      {/* Sibling 3: Optional Bottom-Right Flat Add Button (Zero Nested Buttons) */}
      {onAddPress ? (
        <Pressable
          onPress={onAddPress}
          accessibilityRole="button"
          accessibilityLabel={addLabel || 'Thêm vào chuyến đi'}
          style={({ pressed }) => [
            styles.posterAddBtn,
            { backgroundColor: theme.surface, opacity: pressed ? 0.85 : 1 },
          ]}
        >
          <AppIcon name="plus" size={12} color={theme.paletteNavy} weight="bold" />
          <Text style={[styles.posterAddText, { color: theme.paletteNavy }]}>
            {addLabel || (place.category === 'STAY' ? 'Chọn' : 'Thêm')}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  // Full-Bleed Poster Preview Card
  posterCard: {
    borderRadius: surfaceMetrics.cardRadius,
    overflow: 'hidden',
    position: 'relative',
  },
  posterCompact: {
    width: 214,
    aspectRatio: 4 / 5,
  },
  posterCompactDesktop: {
    width: 264,
    aspectRatio: 4 / 5,
  },
  posterWide: {
    width: '100%',
    aspectRatio: 4 / 3,
  },
  fallbackIcon: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  posterTopRow: {
    position: 'absolute',
    top: 12,
    left: 12,
    right: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    zIndex: 3,
  },
  posterBrandBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    height: 26,
    paddingHorizontal: 9,
    borderRadius: 8,
    backgroundColor: '#FFFFFF',
    maxWidth: '68%',
  },
  posterBrandText: {
    fontSize: 11.5,
    fontFamily: fonts.sansExtraBold,
    letterSpacing: -0.1,
    includeFontPadding: false,
  },
  posterHeartBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  posterBottom: {
    position: 'absolute',
    left: 12,
    right: 12,
    bottom: 12,
    gap: 8,
    zIndex: 2,
  },
  posterTagRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 5,
  },
  posterMetaChip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    height: 22,
    paddingHorizontal: 7,
    borderRadius: 6,
    backgroundColor: 'rgba(239, 243, 255, 0.92)',
    maxWidth: 140,
  },
  posterMetaChipText: {
    fontSize: 11,
    fontFamily: fonts.sansBold,
    color: '#072549',
    includeFontPadding: false,
  },
  statusDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  posterTitle: {
    color: '#FFFFFF',
    fontSize: 15.5,
    fontFamily: fonts.sansExtraBold,
    lineHeight: 23,
    letterSpacing: -0.25,
  },
  posterTitleDesktop: {
    fontSize: 17,
    lineHeight: 25,
  },
  posterSubWrap: {
    minHeight: 24,
    justifyContent: 'center',
  },
  posterSubPadForBtn: {
    paddingRight: 78,
  },
  posterSubText: {
    color: 'rgba(239, 243, 255, 0.92)',
    fontSize: 12,
    lineHeight: 19,
    fontFamily: fonts.sansSemiBold,
    includeFontPadding: false,
  },
  posterAddBtn: {
    position: 'absolute',
    right: 12,
    bottom: 12,
    height: 28,
    paddingHorizontal: 10,
    borderRadius: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    zIndex: 3,
  },
  posterAddText: {
    fontSize: 11.5,
    fontFamily: fonts.sansBold,
    includeFontPadding: false,
  },

  // Horizontal compact row card (Map preview, Explore desktop sidebar, Saved grid)
  hCard: {
    flexDirection: 'row',
    borderRadius: surfaceMetrics.cardRadius,
    overflow: 'hidden',
    padding: 10,
    gap: 12,
    alignItems: 'center',
  },
  hThumb: {
    width: 88,
    height: 88,
    borderRadius: surfaceMetrics.controlRadius,
    overflow: 'hidden',
    position: 'relative',
  },
  hThumbDesktop: {
    width: 156,
    height: 92,
  },
  miniHeart: {
    position: 'absolute',
    top: 6,
    right: 6,
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  hBody: {
    flex: 1,
    gap: 5,
  },
  hBodyMain: {
    gap: 5,
  },
  hFootInfo: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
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
    lineHeight: 21,
    fontFamily: fonts.sansBold,
  },
  addressText: {
    flex: 1,
    fontSize: 12,
    lineHeight: 18,
    fontFamily: fonts.sans,
  },
  priceText: {
    fontSize: 13.5,
    fontFamily: fonts.monoBold,
  },
  hFootRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 2,
  },
  openDotPill: {
    height: 22,
    paddingHorizontal: 7,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  openDotText: {
    fontSize: 10.5,
    fontFamily: fonts.sansBold,
    includeFontPadding: false,
  },
  hAddBtn: {
    marginLeft: 'auto',
    height: 30,
    paddingHorizontal: 10,
    borderRadius: 8,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    flexShrink: 0,
  },
  hAddText: {
    fontSize: 11.5,
    fontFamily: fonts.sansBold,
    includeFontPadding: false,
  },
});
