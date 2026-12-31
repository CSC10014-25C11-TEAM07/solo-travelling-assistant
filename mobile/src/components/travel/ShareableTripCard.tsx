import { Image } from 'expo-image';
import React, { useState } from 'react';
import { Platform, Pressable, Share, StyleSheet, Text, View } from 'react-native';

import { PassportStampSvg } from '@/components/travel/PassportStampSvg';
import { AppIcon } from '@/components/ui/AppIcon';
import {
  formatCompactVnd,
  type PassportStampV3,
  type TripRecapV3,
} from '@/services/travel-api';
import { useAppTheme } from '@/theme/ThemeProvider';
import { fonts, radius, spacing } from '@/theme/highland';
import { getVerificationTierMeta } from '@/utils/trip-completion';

type ShareableTripCardProps = {
  card: TripRecapV3['share_card'];
  stamp: PassportStampV3;
  onFeedback?: (msg: string) => void;
};

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  lineHeight: number,
  maxLines: number
): number {
  const words = text.split(/\s+/);
  let line = '';
  let currY = y;
  let count = 0;
  for (let i = 0; i < words.length; i += 1) {
    const test = line ? `${line} ${words[i]}` : words[i];
    if (ctx.measureText(test).width > maxWidth && line) {
      count += 1;
      if (count >= maxLines) {
        ctx.fillText(`${line.slice(0, Math.max(0, line.length - 1))}…`, x, currY);
        return currY + lineHeight;
      }
      ctx.fillText(line, x, currY);
      line = words[i];
      currY += lineHeight;
    } else {
      line = test;
    }
  }
  if (line) {
    ctx.fillText(line, x, currY);
    currY += lineHeight;
  }
  return currY;
}

export function ShareableTripCard({ card, stamp, onFeedback }: ShareableTripCardProps) {
  const { theme } = useAppTheme();
  const [exporting, setExporting] = useState(false);
  const tierMeta = getVerificationTierMeta(card.verification_tier);

  const shareSummaryText = [
    `Solo Travelling · Nhật ký ${card.destination_name}`,
    `${card.title} (${card.date_range})`,
    `${card.persona_title_vi}`,
    `• ${card.visited_stops_count} điểm đã ghé · ${card.days_count} ngày${card.distance_km > 0 ? ` · ${card.distance_km} km` : ''}`,
    card.actual_spent_vnd > 0 ? `• Chi tiêu: ${formatCompactVnd(card.actual_spent_vnd)}` : '',
    card.highlight_title ? `• Điểm ấn tượng nhất: ${card.highlight_title}` : '',
    card.ai_recap_vi ? `\n“${card.ai_recap_vi}”` : '',
  ]
    .filter(Boolean)
    .join('\n');

  async function handleShareText() {
    try {
      if (Platform.OS === 'web' && typeof navigator !== 'undefined') {
        if ('share' in navigator && typeof navigator.share === 'function') {
          await navigator.share({ title: card.title, text: shareSummaryText });
          return;
        }
        if (navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(shareSummaryText);
          onFeedback?.('Đã sao chép nội dung Thẻ Kỷ niệm để dán lên Facebook / Zalo / Instagram.');
          return;
        }
      }
      await Share.share({ message: shareSummaryText, title: card.title });
    } catch {
      // User dismissed native share sheet
    }
  }

  async function handleDownloadWebPng() {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return;
    setExporting(true);
    try {
      const canvas = document.createElement('canvas');
      canvas.width = 1080;
      canvas.height = 1350;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      // Background gradient (high-contrast travel cobalt editorial card)
      const grad = ctx.createLinearGradient(0, 0, 1080, 1350);
      grad.addColorStop(0, '#072549');
      grad.addColorStop(0.55, '#08519C');
      grad.addColorStop(1, '#1E4068');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 1080, 1350);

      // Subtle card border
      ctx.strokeStyle = 'rgba(255,255,255,0.22)';
      ctx.lineWidth = 3;
      ctx.strokeRect(48, 48, 984, 1254);

      // Brand header
      ctx.fillStyle = '#9ECAE1';
      ctx.font = '700 26px "Be Vietnam Pro", system-ui, sans-serif';
      ctx.fillText('SOLO TRAVELLING · TRIP MEMORY CARD', 92, 126);

      // Verification pill
      ctx.fillStyle = card.verification_tier === 'VERIFIED' ? '#0E7A56' : '#3182BD';
      ctx.fillRect(92, 160, 290, 52);
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '700 24px "Be Vietnam Pro", system-ui, sans-serif';
      ctx.fillText(tierMeta.shortBadge.toUpperCase(), 116, 194);

      // Destination title
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '800 74px "Be Vietnam Pro", system-ui, sans-serif';
      ctx.fillText(card.destination_name.toUpperCase(), 92, 312);

      // Trip title + date range
      ctx.fillStyle = '#EFF3FF';
      ctx.font = '600 34px "Be Vietnam Pro", system-ui, sans-serif';
      ctx.fillText(card.title.slice(0, 44), 92, 372);
      ctx.fillStyle = '#C6DBEF';
      ctx.font = '500 28px "Be Vietnam Pro", system-ui, sans-serif';
      ctx.fillText(`${card.date_range}  ·  ${card.days_count} ngày`, 92, 420);

      // Persona banner
      ctx.fillStyle = 'rgba(255,255,255,0.12)';
      ctx.fillRect(92, 470, 896, 108);
      ctx.fillStyle = '#9ECAE1';
      ctx.font = '700 22px "Be Vietnam Pro", system-ui, sans-serif';
      ctx.fillText('CHÂN DUNG HÀNH TRÌNH', 124, 512);
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '800 36px "Be Vietnam Pro", system-ui, sans-serif';
      ctx.fillText(card.persona_title_vi || 'Nhà Lữ Hành Tự Do', 124, 558);

      // 4 KPI Grid
      const kpis = [
        { label: 'ĐIỂM ĐÃ GHÉ', value: `${card.visited_stops_count} điểm` },
        { label: 'THỜI GIAN', value: `${card.days_count} ngày` },
        { label: 'QUÃNG ĐƯỜNG', value: card.distance_km > 0 ? `${card.distance_km} km` : '—' },
        { label: 'CHI TIÊU', value: card.actual_spent_vnd > 0 ? formatCompactVnd(card.actual_spent_vnd) : '—' },
      ];
      kpis.forEach((k, idx) => {
        const col = idx % 2;
        const row = Math.floor(idx / 2);
        const bx = 92 + col * 460;
        const by = 620 + row * 150;
        ctx.fillStyle = 'rgba(255,255,255,0.10)';
        ctx.fillRect(bx, by, 436, 126);
        ctx.fillStyle = '#9ECAE1';
        ctx.font = '700 21px "Be Vietnam Pro", system-ui, sans-serif';
        ctx.fillText(k.label, bx + 28, by + 44);
        ctx.fillStyle = '#FFFFFF';
        ctx.font = '800 42px "Be Vietnam Pro", system-ui, sans-serif';
        ctx.fillText(k.value, bx + 28, by + 98);
      });

      // Memoir excerpt
      ctx.fillStyle = '#EFF3FF';
      ctx.font = '500 28px "Be Vietnam Pro", system-ui, sans-serif';
      wrapCanvasText(ctx, `“${card.ai_recap_vi}”`, 92, 975, 896, 44, 5);

      // Highlight footer
      if (card.highlight_title) {
        ctx.fillStyle = '#FEF08A';
        ctx.font = '700 26px "Be Vietnam Pro", system-ui, sans-serif';
        ctx.fillText(`★ Điểm ấn tượng nhất: ${card.highlight_title.slice(0, 48)}`, 92, 1235);
      }

      // Stamp seal tag bottom right
      ctx.fillStyle = '#9ECAE1';
      ctx.font = '700 22px "Be Vietnam Pro", system-ui, sans-serif';
      ctx.fillText(`CON DẤU · ${stamp.destination_code}`, 92, 1278);

      const url = canvas.toDataURL('image/png');
      const link = document.createElement('a');
      link.download = `solo-travelling-${stamp.destination_id}.png`;
      link.href = url;
      link.click();
      onFeedback?.('Đã tải xuống ảnh Thẻ Kỷ niệm chuẩn Story (PNG).');
    } catch {
      onFeedback?.('Không thể xuất ảnh PNG trên trình duyệt này.');
    } finally {
      setExporting(false);
    }
  }

  return (
    <View style={styles.container}>
      {/* Editorial Souvenir Card */}
      <View style={[styles.cardFrame, { borderColor: theme.paletteNavy }]}>
        {!!card.cover_image_url && (
          <Image
            source={{ uri: card.cover_image_url }}
            style={styles.coverBg}
            contentFit="cover"
          />
        )}
        <View style={styles.overlay} />

        <View style={styles.cardInner}>
          <View style={styles.topRow}>
            <View style={{ flex: 1, gap: 6 }}>
              <Text style={styles.kicker}>SOLO TRAVELLING · KỶ NIỆM HÀNH TRÌNH</Text>
              <View
                style={[
                  styles.verifyChip,
                  {
                    backgroundColor:
                      card.verification_tier === 'VERIFIED'
                        ? 'rgba(14,122,86,0.92)'
                        : 'rgba(49,130,189,0.9)',
                  },
                ]}
              >
                <AppIcon
                  name={card.verification_tier === 'VERIFIED' ? 'shield' : 'book'}
                  size={12}
                  color="#FFFFFF"
                  weight="fill"
                />
                <Text style={styles.verifyChipText}>{tierMeta.shortBadge}</Text>
              </View>
            </View>

            <View style={styles.stampPlate}>
              <PassportStampSvg
                code={stamp.destination_code}
                destinationName={stamp.destination_name}
                dateText={stamp.last_completed_at}
                tier={card.verification_tier}
                shape={stamp.shape}
                motif={stamp.motif}
                accent={stamp.accent}
                tripsCount={stamp.completed_trips_count}
                size={84}
              />
            </View>
          </View>

          <View style={styles.heroTextBlock}>
            <Text style={styles.destHeadline}>{card.destination_name}</Text>
            <Text numberOfLines={2} style={styles.tripSubtitle}>
              {card.title}
            </Text>
            <Text style={styles.dateSubtitle}>
              {card.date_range} · {card.days_count} ngày
            </Text>
          </View>

          <View style={styles.personaBar}>
            <AppIcon name="sparkle" size={14} color="#FEF08A" weight="fill" />
            <Text style={styles.personaText}>{card.persona_title_vi}</Text>
          </View>

          <View style={styles.kpiGrid}>
            <View style={styles.kpiCell}>
              <Text style={styles.kpiLabel}>Điểm đã ghé</Text>
              <Text style={styles.kpiValue}>{card.visited_stops_count}</Text>
            </View>
            <View style={styles.kpiCell}>
              <Text style={styles.kpiLabel}>Thời gian</Text>
              <Text style={styles.kpiValue}>{card.days_count} ngày</Text>
            </View>
            <View style={styles.kpiCell}>
              <Text style={styles.kpiLabel}>Quãng đường</Text>
              <Text style={styles.kpiValue}>
                {card.distance_km > 0 ? `${card.distance_km} km` : '—'}
              </Text>
            </View>
            <View style={styles.kpiCell}>
              <Text style={styles.kpiLabel}>Thực chi</Text>
              <Text style={styles.kpiValue}>
                {card.actual_spent_vnd > 0 ? formatCompactVnd(card.actual_spent_vnd) : '—'}
              </Text>
            </View>
          </View>

          {!!card.highlight_title && (
            <View style={styles.highlightRow}>
              <AppIcon name="star" size={13} color="#FEF08A" weight="fill" />
              <Text numberOfLines={1} style={styles.highlightText}>
                Điểm ấn tượng nhất: {card.highlight_title}
              </Text>
            </View>
          )}
        </View>
      </View>

      {/* Share & Export Actions */}
      <View style={styles.actionsRow}>
        <Pressable
          onPress={() => void handleShareText()}
          style={[styles.actionBtn, { backgroundColor: theme.primary, borderColor: theme.primary }]}
        >
          <AppIcon name="share" size={15} color="#FFFFFF" weight="bold" />
          <Text style={[styles.actionText, { color: '#FFFFFF' }]}>Chia sẻ thẻ kỷ niệm</Text>
        </Pressable>

        {Platform.OS === 'web' && (
          <Pressable
            onPress={() => void handleDownloadWebPng()}
            disabled={exporting}
            style={[styles.actionBtn, { backgroundColor: theme.surface, borderColor: theme.border }]}
          >
            <AppIcon name="camera" size={15} color={theme.primary} weight="bold" />
            <Text style={[styles.actionText, { color: theme.primary }]}>
              {exporting ? 'Đang xuất...' : 'Tải ảnh PNG'}
            </Text>
          </Pressable>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: spacing.sm,
  },
  cardFrame: {
    borderRadius: radius.xl,
    overflow: 'hidden',
    borderWidth: 1,
    backgroundColor: '#072549',
    position: 'relative',
  },
  coverBg: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    opacity: 0.36,
  },
  overlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(7, 37, 73, 0.72)',
  },
  cardInner: {
    padding: spacing.lg,
    gap: spacing.md,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  kicker: {
    fontFamily: fonts.sansBold,
    fontSize: 10,
    letterSpacing: 1.2,
    color: '#9ECAE1',
  },
  verifyChip: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radius.pill,
  },
  verifyChipText: {
    fontFamily: fonts.sansBold,
    fontSize: 11,
    color: '#FFFFFF',
  },
  stampPlate: {
    backgroundColor: 'rgba(255,255,255,0.94)',
    borderRadius: 48,
    padding: 4,
  },
  heroTextBlock: {
    gap: 3,
  },
  destHeadline: {
    fontFamily: fonts.sansExtraBold,
    fontSize: 26,
    color: '#FFFFFF',
    letterSpacing: -0.4,
  },
  tripSubtitle: {
    fontFamily: fonts.sansSemiBold,
    fontSize: 14,
    color: '#EFF3FF',
  },
  dateSubtitle: {
    fontFamily: fonts.sansMedium,
    fontSize: 12,
    color: '#C6DBEF',
  },
  personaBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    backgroundColor: 'rgba(255,255,255,0.14)',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: radius.md,
  },
  personaText: {
    fontFamily: fonts.sansBold,
    fontSize: 13,
    color: '#FFFFFF',
  },
  kpiGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  kpiCell: {
    flex: 1,
    minWidth: 110,
    backgroundColor: 'rgba(255,255,255,0.10)',
    borderRadius: radius.md,
    paddingHorizontal: 12,
    paddingVertical: 9,
    gap: 2,
  },
  kpiLabel: {
    fontFamily: fonts.sansMedium,
    fontSize: 11,
    color: '#C6DBEF',
  },
  kpiValue: {
    fontFamily: fonts.sansExtraBold,
    fontSize: 16,
    color: '#FFFFFF',
  },
  highlightRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingTop: 4,
  },
  highlightText: {
    flex: 1,
    fontFamily: fonts.sansSemiBold,
    fontSize: 12,
    color: '#FEF08A',
  },
  actionsRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  actionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    paddingVertical: 12,
    borderRadius: radius.md,
    borderWidth: 1,
  },
  actionText: {
    fontFamily: fonts.sansBold,
    fontSize: 13,
  },
});
