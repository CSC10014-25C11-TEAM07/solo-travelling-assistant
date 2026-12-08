import { BlurView } from 'expo-blur';
import { useCallback, useRef, useState, type ComponentRef, type RefObject } from 'react';
import {
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppIcon } from '@/components/ui/AppIcon';
import { ActionButton } from '@/components/ui/travel-primitives';
import { useAppTheme } from '@/theme/ThemeProvider';
import { fonts, radius, spacing } from '@/theme/highland';

type AssistantPromptComposerProps = {
  destinationName: string;
  backdropTarget: RefObject<ComponentRef<typeof View> | null>;
  sending: boolean;
  onSend: (message: string) => void;
};

const MAX_PROMPT_LENGTH = 2000;

export function AssistantPromptComposer({
  destinationName,
  backdropTarget,
  sending,
  onSend,
}: AssistantPromptComposerProps) {
  const { theme } = useAppTheme();
  const [draft, setDraft] = useState('');
  const [open, setOpen] = useState(false);
  const inputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const focusInput = useCallback(() => {
    if (Platform.OS !== 'android') {
      inputRef.current?.focus();
      return;
    }

    // onShow can precede the dialog's first layout with window focus on Android.
    const input = inputRef.current;
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        if (inputRef.current === input) input?.focus();
      });
    });
  }, []);
  const message = draft.trim();
  const prompt = 'Hỏi về ' + destinationName + '…';

  function close() {
    // On Android the dialog owns the IME. Removing it dismisses the keyboard.
    if (Platform.OS !== 'android') Keyboard.dismiss();
    setOpen(false);
  }

  function send() {
    if (!message || sending) return;
    onSend(message);
    setDraft('');
    close();
  }

  const backdrop = (
    <BlurView
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      tint={theme.isDark ? 'dark' : 'light'}
      intensity={30}
      blurReductionFactor={3}
      blurMethod="dimezisBlurViewSdk31Plus"
      blurTarget={backdropTarget}
      style={StyleSheet.absoluteFill}
    />
  );

  return (
    <>
      <View style={[styles.launchBar, { backgroundColor: theme.surface, borderTopColor: theme.border }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={message ? 'Soạn tin nhắn, có bản nháp' : 'Soạn tin nhắn'}
          onPress={() => setOpen(true)}
          style={({ pressed }) => [
            styles.launch,
            {
              backgroundColor: pressed ? theme.surfaceMuted : theme.bg,
              borderColor: theme.border,
            },
          ]}
        >
          <AppIcon name="pencil" size={20} color={theme.primary} />
          <Text numberOfLines={1} style={[styles.launchText, { color: message ? theme.ink : theme.muted }]}>
            {message || prompt}
          </Text>
          <AppIcon name="arrowRight" size={18} color={theme.primary} />
        </Pressable>
      </View>

      {/* Native blur samples the chat in its own window, beneath the transparent modal. */}
      {open && Platform.OS !== 'web' && backdrop}

      <Modal
        visible={open}
        transparent
        hardwareAccelerated
        animationType="fade"
        onRequestClose={close}
        onShow={focusInput}
      >
        <View style={styles.fill}>
          {Platform.OS === 'web' && backdrop}
          <Pressable
            accessible={false}
            focusable={false}
            onPress={close}
            style={[StyleSheet.absoluteFill, { backgroundColor: theme.scrim, opacity: 0.55 }]}
          />
          <KeyboardAvoidingView
            // The Android modal window resizes for the IME; iOS needs extra padding.
            behavior={Platform.OS === 'ios' ? 'padding' : undefined}
            pointerEvents="box-none"
            style={styles.fill}
          >
            <SafeAreaView
              edges={Platform.OS === 'ios' ? ['top', 'bottom', 'left', 'right'] : ['left', 'right']}
              pointerEvents="box-none"
              style={styles.sheetArea}
            >
              <View
                accessibilityViewIsModal
                style={[styles.sheet, { backgroundColor: theme.surface, borderColor: theme.border }]}
              >
                <View style={styles.sheetHeader}>
                  <Text accessibilityRole="header" style={[styles.title, { color: theme.ink }]}>
                    Soạn tin nhắn
                  </Text>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Đóng khung soạn"
                    onPress={close}
                    style={({ pressed }) => [
                      styles.close,
                      { backgroundColor: pressed ? theme.surfaceMuted : theme.surfaceSubtle },
                    ]}
                  >
                    <AppIcon name="close" size={20} color={theme.ink} />
                  </Pressable>
                </View>
                <TextInput
                  ref={inputRef}
                  accessibilityLabel="Nội dung tin nhắn"
                  value={draft}
                  onChangeText={setDraft}
                  placeholder={prompt}
                  placeholderTextColor={theme.muted}
                  selectionColor={theme.primary}
                  multiline
                  maxLength={MAX_PROMPT_LENGTH}
                  style={[styles.input, { backgroundColor: theme.bg, borderColor: theme.borderStrong, color: theme.ink }]}
                />
                <ActionButton
                  label="Gửi tin nhắn"
                  icon="send"
                  disabled={sending || !message}
                  onPress={send}
                  style={styles.send}
                />
              </View>
            </SafeAreaView>
          </KeyboardAvoidingView>
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  launchBar: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderTopWidth: 1,
  },
  launch: {
    alignSelf: 'center',
    alignItems: 'center',
    flexDirection: 'row',
    gap: spacing.sm,
    width: '100%',
    maxWidth: 760,
    minHeight: 48,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderRadius: radius.pill,
    borderWidth: 1,
  },
  launchText: {
    flex: 1,
    fontFamily: fonts.sans,
    fontSize: 14,
  },
  sheetArea: {
    flex: 1,
    justifyContent: 'flex-end',
    alignItems: 'center',
    padding: spacing.sm,
  },
  sheet: {
    flexShrink: 1,
    width: '100%',
    maxWidth: 560,
    padding: spacing.md,
    gap: spacing.sm,
    borderRadius: radius.lg,
    borderWidth: 1,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  title: {
    flex: 1,
    fontFamily: fonts.sansBold,
    fontSize: 18,
  },
  close: {
    alignItems: 'center',
    justifyContent: 'center',
    width: 48,
    height: 48,
    borderRadius: radius.md,
  },
  input: {
    height: 112,
    minHeight: 64,
    flexShrink: 1,
    textAlignVertical: 'top',
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.sm,
    borderWidth: 1,
    borderRadius: radius.md,
    fontSize: 16,
    fontFamily: fonts.sans,
    lineHeight: 24,
  },
  send: { alignSelf: 'flex-end' },
});
