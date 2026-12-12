import { useState, type ReactNode } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextInputProps,
} from 'react-native';

import { AppIcon } from '@/components/ui/AppIcon';
import { BLUE_PALETTE, fonts } from '@/theme/tokens';

/**
 * Top-left floating crisp white brand mark matching the full-bleed hero login aesthetic.
 */
export function AuthBrandLogo({ compact = false }: { compact?: boolean }) {
  return (
    <View style={[styles.brandRow, compact && styles.brandRowCompact]}>
      <View style={styles.brandEmblem}>
        <AppIcon name="compass" size={compact ? 22 : 26} color="#FFFFFF" weight="fill" />
      </View>
      <View style={styles.brandWordmarkWrap}>
        <Text style={[styles.brandWordmarkTop, compact && styles.brandWordmarkCompact]}>
          SOLO
        </Text>
        <Text style={[styles.brandWordmarkBottom, compact && styles.brandWordmarkCompact]}>
          TRAVELLING
        </Text>
      </View>
    </View>
  );
}

type AuthFloatingFieldProps = {
  label: string;
  value: string;
  onChangeText: (text: string) => void;
  rightAdornment?: ReactNode;
  secureTextEntry?: boolean;
  autoComplete?: TextInputProps['autoComplete'];
  textContentType?: TextInputProps['textContentType'];
  returnKeyType?: TextInputProps['returnKeyType'];
  onSubmitEditing?: TextInputProps['onSubmitEditing'];
  testID?: string;
};

/**
 * Flat filled rectangular input with uppercase floating label (Riot Sign-in geometry)
 * harmonized with Solo Travelling's monochromatic blue palette.
 */
export function AuthFloatingField({
  label,
  value,
  onChangeText,
  rightAdornment,
  secureTextEntry = false,
  autoComplete,
  textContentType,
  returnKeyType,
  onSubmitEditing,
  testID,
}: AuthFloatingFieldProps) {
  const [focused, setFocused] = useState(false);
  const floated = focused || value.length > 0;

  return (
    <View
      style={[
        styles.fieldShell,
        focused ? styles.fieldShellFocused : styles.fieldShellRest,
      ]}
    >
      <Text
        pointerEvents="none"
        numberOfLines={1}
        style={[
          styles.fieldLabel,
          floated ? styles.fieldLabelFloated : styles.fieldLabelCentered,
          focused && styles.fieldLabelFocused,
        ]}
      >
        {label}
      </Text>
      <TextInput
        value={value}
        onChangeText={onChangeText}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        secureTextEntry={secureTextEntry}
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete={autoComplete}
        textContentType={textContentType}
        returnKeyType={returnKeyType}
        onSubmitEditing={onSubmitEditing}
        accessibilityLabel={label}
        testID={testID || 'auth-floating-input'}
        style={[
          styles.fieldInput,
          rightAdornment ? styles.fieldInputWithRight : null,
        ]}
      />
      {rightAdornment ? <View style={styles.fieldRight}>{rightAdornment}</View> : null}
    </View>
  );
}

/**
 * Clean flat checkbox row for "Stay signed in" / "Duy trì đăng nhập".
 */
export function AuthCheckbox({
  checked,
  label,
  onToggle,
}: {
  checked: boolean;
  label: string;
  onToggle: () => void;
}) {
  return (
    <Pressable
      onPress={onToggle}
      accessibilityRole="checkbox"
      accessibilityState={{ checked }}
      accessibilityLabel={label}
      style={({ pressed }) => [styles.checkRow, pressed && { opacity: 0.78 }]}
    >
      <View style={[styles.checkBox, checked ? styles.checkBoxChecked : styles.checkBoxUnchecked]}>
        {checked ? <AppIcon name="check" size={12} color="#FFFFFF" weight="bold" /> : null}
      </View>
      <Text style={styles.checkLabel}>{label}</Text>
    </Pressable>
  );
}

/**
 * Signature centered rounded-square arrow submit button matching the reference design.
 */
export function AuthArrowSubmitButton({
  ready,
  busy,
  accessibilityLabel,
  onPress,
}: {
  ready: boolean;
  busy: boolean;
  accessibilityLabel: string;
  onPress: () => void;
}) {
  const [hovered, setHovered] = useState(false);

  return (
    <Pressable
      onPress={onPress}
      disabled={busy}
      onHoverIn={() => setHovered(true)}
      onHoverOut={() => setHovered(false)}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled: busy, busy }}
      style={({ pressed }) => [
        styles.arrowBtn,
        ready || busy ? styles.arrowBtnReady : styles.arrowBtnIdle,
        (ready || busy) && hovered && styles.arrowBtnReadyHover,
        !ready && !busy && hovered && styles.arrowBtnIdleHover,
        pressed && styles.arrowBtnPressed,
      ]}
    >
      {busy ? (
        <ActivityIndicator size="small" color="#FFFFFF" />
      ) : (
        <AppIcon
          name="arrowRight"
          size={26}
          color={ready ? '#FFFFFF' : '#9ECAE1'}
          weight="bold"
        />
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  brandRowCompact: {
    gap: 8,
  },
  brandEmblem: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  brandWordmarkWrap: {
    justifyContent: 'center',
  },
  brandWordmarkTop: {
    fontSize: 15,
    lineHeight: 16,
    fontFamily: fonts.sansExtraBold,
    color: '#FFFFFF',
    letterSpacing: 1.5,
    textShadowColor: 'rgba(7, 37, 73, 0.55)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 6,
  },
  brandWordmarkBottom: {
    fontSize: 15,
    lineHeight: 16,
    fontFamily: fonts.sansExtraBold,
    color: '#FFFFFF',
    letterSpacing: 1.5,
    textShadowColor: 'rgba(7, 37, 73, 0.55)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 6,
  },
  brandWordmarkCompact: {
    fontSize: 13.5,
    lineHeight: 14.5,
    letterSpacing: 1.2,
  },
  fieldShell: {
    position: 'relative',
    height: 54,
    borderRadius: 5,
    borderWidth: 2,
    justifyContent: 'center',
  },
  fieldShellRest: {
    backgroundColor: BLUE_PALETTE.ice,
    borderColor: BLUE_PALETTE.mist,
  },
  fieldShellFocused: {
    backgroundColor: '#FFFFFF',
    borderColor: BLUE_PALETTE.navy,
  },
  fieldLabel: {
    position: 'absolute',
    left: 14,
    fontFamily: fonts.sansBold,
    textTransform: 'uppercase',
    zIndex: 1,
  },
  fieldLabelCentered: {
    top: 17,
    fontSize: 11.5,
    letterSpacing: 0.75,
    color: '#526D8A',
  },
  fieldLabelFloated: {
    top: 7,
    fontSize: 9.5,
    letterSpacing: 0.75,
    color: '#466482',
  },
  fieldLabelFocused: {
    color: BLUE_PALETTE.navy,
  },
  fieldInput: {
    flex: 1,
    paddingHorizontal: 14,
    paddingTop: 21,
    paddingBottom: 6,
    fontSize: 14.5,
    fontFamily: fonts.sansSemiBold,
    color: '#072549',
    ...(Platform.OS === 'web' ? ({ outlineStyle: 'none' } as object) : {}),
  },
  fieldInputWithRight: {
    paddingRight: 46,
  },
  fieldRight: {
    position: 'absolute',
    right: 6,
    top: 0,
    bottom: 0,
    justifyContent: 'center',
    alignItems: 'center',
  },
  checkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 10,
    paddingVertical: 4,
  },
  checkBox: {
    width: 18,
    height: 18,
    borderRadius: 4,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
  },
  checkBoxUnchecked: {
    backgroundColor: '#EFF3FF',
    borderColor: BLUE_PALETTE.sky,
  },
  checkBoxChecked: {
    backgroundColor: BLUE_PALETTE.navy,
    borderColor: BLUE_PALETTE.navy,
  },
  checkLabel: {
    fontSize: 13.5,
    fontFamily: fonts.sansSemiBold,
    color: '#1E4068',
  },
  arrowBtn: {
    width: 68,
    height: 68,
    borderRadius: 20,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'center',
  },
  arrowBtnIdle: {
    backgroundColor: '#FFFFFF',
    borderColor: BLUE_PALETTE.mist,
  },
  arrowBtnIdleHover: {
    borderColor: BLUE_PALETTE.sky,
    backgroundColor: BLUE_PALETTE.ice,
  },
  arrowBtnReady: {
    backgroundColor: BLUE_PALETTE.navy,
    borderColor: BLUE_PALETTE.navy,
  },
  arrowBtnReadyHover: {
    backgroundColor: '#063B73',
    borderColor: '#063B73',
  },
  arrowBtnPressed: {
    transform: [{ scale: 0.96 }],
  },
});
