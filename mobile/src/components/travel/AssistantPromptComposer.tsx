import {
  useRef,
  useState,
  type ComponentProps,
  type ComponentRef,
} from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';

import {
  shouldSubmitComposerKey,
  type ComposerKeyEventLike,
} from '@/components/travel/assistant-composer-utils';
import { AppIcon } from '@/components/ui/AppIcon';
import { useAppTheme } from '@/theme/ThemeProvider';
import { fonts, spacing } from '@/theme/highland';

type AssistantPromptComposerProps = {
  destinationName: string;
  sending: boolean;
  onSend: (message: string) => void;
  onOpenImport?: () => void;
  onFocusInput?: () => void;
};

const MAX_PROMPT_LENGTH = 2000;

type TextInputKeyPressHandler = NonNullable<ComponentProps<typeof TextInput>['onKeyPress']>;

export function AssistantPromptComposer({
  destinationName,
  sending,
  onSend,
  onOpenImport,
  onFocusInput,
}: AssistantPromptComposerProps) {
  const { theme } = useAppTheme();
  const [draft, setDraft] = useState('');
  const [focused, setFocused] = useState(false);
  const inputRef = useRef<ComponentRef<typeof TextInput>>(null);

  const trimmed = draft.trim();
  const canSend = trimmed.length > 0 && !sending;
  const placeholder = `Nhắn tin về ${destinationName}...`;

  function handleSendPress() {
    if (!canSend) return;
    const text = trimmed;
    setDraft('');
    onSend(text);
  }

  const handleKeyPress: TextInputKeyPressHandler = event => {
    if (Platform.OS !== 'web') return;
    const nativeEvent = event.nativeEvent as typeof event.nativeEvent & ComposerKeyEventLike;
    if (!shouldSubmitComposerKey(Platform.OS, nativeEvent)) return;
    event.preventDefault();
    handleSendPress();
  };

  return (
    <View
      style={[
        styles.barOuter,
        {
          backgroundColor: theme.surface,
          borderTopColor: theme.border,
        },
      ]}
    >
      <View style={styles.barInner}>
        {onOpenImport ? (
          <Pressable
            onPress={onOpenImport}
            accessibilityRole="button"
            accessibilityLabel="Trích xuất địa điểm từ bài viết"
            style={({ pressed }) => [
              styles.toolBtn,
              {
                backgroundColor: pressed ? theme.primaryBorder : theme.primarySoft,
                borderColor: theme.primaryBorder,
              },
            ]}
          >
            <AppIcon name="plus" size={18} color={theme.primary} weight="bold" />
          </Pressable>
        ) : null}

        <View
          style={[
            styles.inputPill,
            {
              backgroundColor: theme.paletteIce,
              borderColor: focused ? theme.paletteSteel : theme.borderStrong,
            },
          ]}
        >
          <TextInput
            ref={inputRef}
            value={draft}
            onChangeText={setDraft}
            onFocus={() => {
              setFocused(true);
              onFocusInput?.();
            }}
            onBlur={() => setFocused(false)}
            onKeyPress={handleKeyPress}
            placeholder={placeholder}
            placeholderTextColor={theme.muted}
            selectionColor={theme.primary}
            multiline
            maxLength={MAX_PROMPT_LENGTH}
            accessibilityLabel="Nhập tin nhắn cho Trợ lý AI"
            returnKeyType="default"
            blurOnSubmit={false}
            style={[styles.input, { color: theme.ink }]}
          />
        </View>

        <Pressable
          onPress={handleSendPress}
          disabled={!canSend}
          accessibilityRole="button"
          accessibilityLabel={sending ? 'Đang gửi tin nhắn' : 'Gửi tin nhắn'}
          style={({ pressed }) => [
            styles.sendBtn,
            {
              backgroundColor: canSend ? theme.primary : theme.surfaceMuted,
              transform: [{ scale: pressed && canSend ? 0.93 : 1 }],
            },
          ]}
        >
          {sending ? (
            <ActivityIndicator size="small" color={theme.primary} />
          ) : (
            <AppIcon
              name="send"
              size={17}
              color={canSend ? '#FFFFFF' : theme.muted}
              weight="fill"
            />
          )}
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  barOuter: {
    borderTopWidth: 1,
    paddingHorizontal: spacing.sm,
    paddingVertical: 8,
    width: '100%',
    flexShrink: 0,
  },
  barInner: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
    width: '100%',
    maxWidth: 760,
    alignSelf: 'center',
  },
  toolBtn: {
    width: 38,
    height: 38,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  inputPill: {
    flex: 1,
    minHeight: 38,
    maxHeight: 116,
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 13,
    paddingVertical: Platform.OS === 'ios' ? 8 : 6,
    justifyContent: 'center',
  },
  input: {
    fontSize: 14.5,
    fontFamily: fonts.sans,
    lineHeight: 23,
    maxHeight: 96,
    paddingTop: 0,
    paddingBottom: 0,
    ...(Platform.OS === 'web' ? ({ outlineStyle: 'none' } as Record<string, unknown>) : null),
  },
  sendBtn: {
    width: 38,
    height: 38,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
});
