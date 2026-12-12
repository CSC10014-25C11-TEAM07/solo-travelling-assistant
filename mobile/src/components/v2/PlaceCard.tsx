import { Image } from 'expo-image';
import { StyleSheet, Text, View } from 'react-native';

import {
  LiquidGlassCard,
  LiquidGlassPressable,
} from '@/components/glass/LiquidGlass';
import { AppIcon } from '@/components/ui/AppIcon';
import { BadgePill } from '@/components/ui/travel-primitives';
import { resolveAssetUrl } from '@/features/plan/api';
import type { RichPlace } from '@/services/v2-api';
import { useAppTheme } from '@/theme/ThemeProvider';
import {
  fonts,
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
  const resolvedImage = resolveAssetUrl(place.image_url);

  const mediaAndDetails = (
    <>
      {/* Polarsteps 16:10 photographic window */}
      <View
        style={[
          styles.imageWrap,
          compact && styles.compactImageWrap,
          { backgroundColor: theme.surfaceMuted },
        ]}
      >
        {resolvedImage ? (
          <Image
            source={{ uri: resolvedImage }}
            contentFit="cover"
            transition={220}
            style={StyleSheet.absoluteFill}
          />
        ) : (
          <View
            style={[
              StyleSheet.absoluteFill,
              { backgroundColor: cat.bg, alignItems: 'center', justifyContent: 'center' },
            ]}
          >
            <AppIcon name={cat.icon} size={36} color={cat.color} weight="duotone" />
          </View>
        )}

        <View style={styles.topBadges}>
          <View
            style={[
              styles.floatingBadge,
              { backgroundColor: theme.floatingBg, borderColor: theme.glassRimTop },
            ]}
          >
            <AppIcon name={cat.icon} size={13} color={cat.color} weight="duotone" />
            <Text style={[styles.badgeText, { color: theme.ink }]}>{cat.short}</Text>
          </View>

          {place.rating ? (
            <View style={[styles.floatingBadge, { backgroundColor: theme.floatingDarkBg }]}>
              <AppIcon name="star" size={12} color="#FBBF24" weight="fill" />
              <Text style={styles.ratingBadgeText}>{place.rating.toFixed(1)}</Text>
            </View>
          ) : null}
        </View>

        {selectedStay && (
          <View style={[styles.stayTag, { backgroundColor: theme.pine }]}>
            <AppIcon name="checkCircle" size={13} color={theme.onPine} weight="fill" />
            <Text style={[styles.stayTagText, { color: theme.onPine }]}>
              Đang chọn làm điểm lưu trú
            </Text>
          </View>
        )}
      </View>

      <View style={[styles.body, primaryAction && styles.bodyWithAction]}>
        <Text numberOfLines={2} style={[styles.name, { color: theme.ink }]}>
          {place.name}
        </Text>

        {!!place.address && (
          <View style={styles.addressRow}>
            <AppIcon name="pin" size={13} color={theme.pine} weight="duotone" />
            <Text numberOfLines={1} style={[styles.address, { color: theme.muted }]}>
              {place.address}
            </Text>
          </View>
        )}

        <View style={styles.metaRow}>
          <BadgePill icon={diff.icon} label={diff.label} color={diff.color} bg={diff.bg} />
          <BadgePill
            icon="tag"
            mono
            label={`${formatPriceRange(place.price_min_vnd, place.price_max_vnd)}${
              place.category === 'STAY' ? '/đêm' : ''
            }`}
            color={theme.inkSecondary}
            bg={theme.surfaceMuted}
          />
          {place.environment === 'INDOOR' && (
            <BadgePill
              icon="umbrella"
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
              { backgroundColor: theme.glassInset, borderLeftColor: theme.pine },
            ]}
          >
            <Text numberOfLines={2} style={[styles.highlight, { color: theme.inkSecondary }]}>
              “{place.social_highlights[0]}”
            </Text>
          </View>
        )}

        {!!place.solo_tips && (
          <View style={styles.tipRow}>
            <AppIcon name="bulb" size={14} color={theme.accentDark} weight="duotone" />
            <Text numberOfLines={2} style={[styles.tip, { color: theme.muted }]}>
              {place.solo_tips}
            </Text>
          </View>
        )}
      </View>
    </>
  );

  return (
    <LiquidGlassCard
      variant="surface"
      borderRadius={radius.xl}
      tintBorder={selectedStay ? theme.pine : undefined}
      style={[
        styles.cardOuter,
        compact && styles.compactCard,
        selectedStay && { borderWidth: 1.5, borderColor: theme.pine },
      ]}
      contentStyle={styles.cardContent}
    >
      {onPress ? (
        <LiquidGlassPressable
          onPress={onPress}
          accessibilityRole="button"
          accessibilityLabel={place.name ? `Xem chi tiết ${place.name}` : undefined}
        >
          {mediaAndDetails}
        </LiquidGlassPressable>
      ) : (
        mediaAndDetails
      )}

      {primaryAction && (
        <View style={styles.actionFooter}>
          <LiquidGlassPressable
            onPress={primaryAction.onPress}
            accessibilityRole="button"
            accessibilityLabel={primaryAction.label}
            style={[
              styles.actionBtn,
              {
                backgroundColor: selectedStay ? theme.pine : theme.pineSoft,
                borderColor: selectedStay ? theme.pine : theme.pineBorder,
              },
            ]}
          >
            <AppIcon
              name={selectedStay ? 'checkCircle' : 'plusCircle'}
              size={16}
              color={selectedStay ? theme.onPine : theme.pine}
              weight={selectedStay ? 'fill' : 'duotone'}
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
          </LiquidGlassPressable>
        </View>
      )}
    </LiquidGlassCard>
  );
}

const styles = StyleSheet.create({
  cardOuter: {
    overflow: 'hidden',
  },
  cardContent: {
    overflow: 'hidden',
    borderRadius: radius.xl,
  },
  compactCard: { width: 266 },
  imageWrap: {
    width: '100%',
    height: 186,
    position: 'relative',
  },
  compactImageWrap: { height: 132 },
  topBadges: {
    position: 'absolute',
    top: 11,
    left: 11,
    right: 11,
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
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.22)',
  },
  badgeText: {
    fontSize: 11,
    fontFamily: fonts.sansBold,
  },
  ratingBadgeText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontFamily: fonts.monoBold,
    fontVariant: ['tabular-nums'],
  },
  stayTag: {
    position: 'absolute',
    bottom: 11,
    left: 11,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: radius.pill,
  },
  stayTagText: {
    fontSize: 11,
    fontFamily: fonts.sansBold,
  },
  body: {
    padding: spacing.md,
    gap: spacing.xs,
  },
  bodyWithAction: {
    paddingBottom: spacing.xs,
  },
  actionFooter: {
    paddingHorizontal: spacing.md,
    paddingBottom: spacing.md,
  },
  name: {
    fontSize: 17,
    fontFamily: fonts.serifBold,
    lineHeight: 23,
    letterSpacing: -0.2,
  },
  addressRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  address: {
    flex: 1,
    fontSize: 12,
    fontFamily: fonts.sans,
  },
  metaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 2,
  },
  quoteBox: {
    borderLeftWidth: 3,
    borderRadius: 10,
    paddingHorizontal: 11,
    paddingVertical: 8,
  },
  highlight: {
    fontSize: 13,
    fontFamily: fonts.serifItalic,
    lineHeight: 19,
  },
  tipRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 6,
    marginTop: 1,
  },
  tip: {
    flex: 1,
    fontSize: 12,
    fontFamily: fonts.sans,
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
    gap: 7,
  },
  actionText: {
    fontSize: 13,
    fontFamily: fonts.sansBold,
  },
});
