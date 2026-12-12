import { useState } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { AppIcon } from '@/components/ui/AppIcon';
import { ActionButton } from '@/components/ui/travel-primitives';
import { useAppTheme } from '@/theme/ThemeProvider';
import { fonts, spacing, surfaceMetrics } from '@/theme/highland';
import {
  TRIP_TITLE_MAX_LENGTH,
  validateTripTitle,
} from '@/utils/trip-title';

export type RenameTripTarget = {
  trip_id: string;
  title: string;
  destination_name?: string;
  start_date?: string;
  end_date?: string;
};

export function RenameTripModal({
  visible,
  trip,
  onClose,
  onRename,
}: {
  visible: boolean;
  trip: RenameTripTarget | null;
  onClose: () => void;
  onRename: (tripId: string, newTitle: string) => Promise<void>;
}) {
  const { theme } = useAppTheme();
  const [titleInput, setTitleInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  // React-Compiler-friendly sync when opening modal or changing target trip
  const [syncKey, setSyncKey] = useState('');
  const nextSyncKey = visible && trip ? `${trip.trip_id}:${trip.title}` : '';
  if (nextSyncKey !== syncKey) {
    setSyncKey(nextSyncKey);
    if (nextSyncKey && trip) {
      setTitleInput(trip.title);
      setError('');
      setBusy(false);
    }
  }

  const validation = validateTripTitle(titleInput, trip?.title);
  const charCount = validation.normalized.length;
  const canSubmit = !busy && validation.valid && validation.hasChanged;

  async function handleSave() {
    if (!trip || busy) return;
    if (!validation.valid) {
      setError(validation.error);
      return;
    }
    if (!validation.hasChanged) {
      onClose();
      return;
    }

    setBusy(true);
    setError('');
    try {
      await onRename(trip.trip_id, validation.normalized);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Chưa thể đổi tên chuyến đi.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent
      onRequestClose={() => {
        if (!busy) onClose();
      }}
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={[styles.backdrop, { backgroundColor: theme.scrim }]}
      >
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={() => {
            if (!busy) onClose();
          }}
          accessibilityLabel="Đóng hộp thoại đổi tên"
        />

        <View style={[styles.sheet, { backgroundColor: theme.bg, borderColor: theme.border }]}>
          <View style={[styles.handle, { backgroundColor: theme.borderStrong }]} />

          <View style={styles.header}>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={[styles.eyebrow, { color: theme.primary }]}>QUẢN LÝ CHUYẾN ĐI</Text>
              <Text accessibilityRole="header" style={[styles.title, { color: theme.ink }]}>
                Đổi tên chuyến đi
              </Text>
              {!!trip?.destination_name && (
                <Text numberOfLines={1} style={[styles.subtitle, { color: theme.muted }]}>
                  {trip.destination_name}
                  {trip.start_date && trip.end_date
                    ? ` · ${trip.start_date} → ${trip.end_date}`
                    : ''}
                </Text>
              )}
            </View>
            <Pressable
              disabled={busy}
              onPress={onClose}
              accessibilityRole="button"
              accessibilityLabel="Đóng đổi tên chuyến đi"
              style={[
                styles.closeBtn,
                { backgroundColor: theme.surface, borderColor: theme.border },
              ]}
            >
              <AppIcon name="close" size={18} color={theme.ink} weight="bold" />
            </Pressable>
          </View>

          <View style={styles.fieldGroup}>
            <View style={styles.labelRow}>
              <Text style={[styles.label, { color: theme.ink }]}>Tên chuyến đi mới</Text>
              <Text
                style={[
                  styles.counter,
                  {
                    color:
                      charCount > TRIP_TITLE_MAX_LENGTH
                        ? theme.danger
                        : charCount >= 2
                          ? theme.paletteAzure
                          : theme.muted,
                  },
                ]}
              >
                {charCount}/{TRIP_TITLE_MAX_LENGTH}
              </Text>
            </View>

            <View
              style={[
                styles.inputShell,
                {
                  backgroundColor: theme.surface,
                  borderColor: error ? theme.danger : theme.primaryBorder,
                },
              ]}
            >
              <AppIcon name="pencil" size={15} color={theme.primary} weight="fill" />
              <TextInput
                value={titleInput}
                onChangeText={val => {
                  setTitleInput(val);
                  if (error) setError('');
                }}
                placeholder="Ví dụ: Đà Lạt 3 ngày săn mây & cà phê"
                placeholderTextColor={theme.muted}
                maxLength={TRIP_TITLE_MAX_LENGTH}
                autoFocus
                selectTextOnFocus
                returnKeyType="done"
                onSubmitEditing={() => void handleSave()}
                editable={!busy}
                accessibilityLabel="Tên chuyến đi mới"
                style={[styles.input, { color: theme.ink }]}
              />
              {titleInput.length > 0 && !busy && (
                <Pressable
                  onPress={() => {
                    setTitleInput('');
                    setError('');
                  }}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel="Xóa tên đang nhập"
                  style={[styles.clearBtn, { backgroundColor: theme.paletteIce }]}
                >
                  <AppIcon name="close" size={12} color={theme.primary} weight="bold" />
                </Pressable>
              )}
            </View>

            {!!error && (
              <View
                style={[
                  styles.errorBanner,
                  { backgroundColor: theme.dangerSoft, borderColor: theme.dangerBorder },
                ]}
              >
                <AppIcon name="warning" size={14} color={theme.danger} weight="fill" />
                <Text style={[styles.errorText, { color: theme.danger }]}>{error}</Text>
              </View>
            )}
          </View>

          <View style={styles.footerRow}>
            <View style={{ flex: 1 }}>
              <ActionButton
                label="Hủy"
                variant="secondary"
                disabled={busy}
                onPress={onClose}
              />
            </View>
            <View style={{ flex: 1.5 }}>
              <ActionButton
                label={busy ? 'Đang lưu...' : 'Lưu tên mới'}
                icon="check"
                loading={busy}
                disabled={!canSubmit}
                onPress={() => void handleSave()}
              />
            </View>
          </View>
        </View>
      </KeyboardAvoidingView>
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
    paddingHorizontal: spacing.md,
    paddingTop: 10,
    paddingBottom: 24,
    width: '100%',
    maxWidth: 560,
    alignSelf: 'center',
    gap: 16,
  },
  handle: {
    width: 42,
    height: 4,
    borderRadius: 2,
    alignSelf: 'center',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
  eyebrow: {
    fontSize: 11,
    fontFamily: fonts.sansExtraBold,
    letterSpacing: 0.7,
  },
  title: {
    fontSize: 19,
    lineHeight: 26,
    fontFamily: fonts.sansExtraBold,
    letterSpacing: -0.25,
  },
  subtitle: {
    fontSize: 12.5,
    fontFamily: fonts.sans,
    lineHeight: 18,
  },
  closeBtn: {
    width: surfaceMetrics.closeBtnSize,
    height: surfaceMetrics.closeBtnSize,
    borderRadius: surfaceMetrics.controlRadius,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  fieldGroup: {
    gap: 8,
  },
  labelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  label: {
    fontSize: 13.5,
    fontFamily: fonts.sansBold,
  },
  counter: {
    fontSize: 11.5,
    fontFamily: fonts.monoBold,
  },
  inputShell: {
    minHeight: surfaceMetrics.inputHeight,
    borderRadius: surfaceMetrics.controlRadius,
    borderWidth: 1.25,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
  },
  input: {
    flex: 1,
    minHeight: surfaceMetrics.inputHeight - 4,
    fontSize: 14,
    fontFamily: fonts.sansSemiBold,
    paddingVertical: 8,
  },
  clearBtn: {
    width: 24,
    height: 24,
    borderRadius: surfaceMetrics.chipRadius,
    alignItems: 'center',
    justifyContent: 'center',
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 11,
    paddingVertical: 8,
    borderRadius: surfaceMetrics.chipRadius,
    borderWidth: 1,
  },
  errorText: {
    flex: 1,
    fontSize: 12.5,
    fontFamily: fonts.sansSemiBold,
    lineHeight: 17,
  },
  footerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
});
