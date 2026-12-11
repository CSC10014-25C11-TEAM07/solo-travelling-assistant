import { StyleSheet, Text, type TextProps } from 'react-native';

import { ThemeColor } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { fonts } from '@/theme/tokens';

export type ThemedTextProps = TextProps & {
  type?: 'default' | 'title' | 'small' | 'smallBold' | 'subtitle' | 'link' | 'linkPrimary' | 'code';
  themeColor?: ThemeColor;
};

export function ThemedText({ style, type = 'default', themeColor, ...rest }: ThemedTextProps) {
  const theme = useTheme();

  return <Text style={[{ color: theme[themeColor ?? 'text'] }, styles[type], style]} {...rest} />;
}

const styles = StyleSheet.create({
  small: {
    fontFamily: fonts.sansMedium,
    fontSize: 14,
    lineHeight: 22,
  },
  smallBold: {
    fontFamily: fonts.sansBold,
    fontSize: 14,
    lineHeight: 22,
  },
  default: {
    fontFamily: fonts.sans,
    fontSize: 16,
    lineHeight: 26,
  },
  title: {
    fontFamily: fonts.sansBold,
    fontSize: 48,
    lineHeight: 56,
  },
  subtitle: {
    fontFamily: fonts.sansSemiBold,
    fontSize: 32,
    lineHeight: 46,
  },
  link: {
    fontFamily: fonts.sansMedium,
    lineHeight: 30,
    fontSize: 14,
  },
  linkPrimary: {
    fontFamily: fonts.sansSemiBold,
    lineHeight: 30,
    fontSize: 14,
    color: '#08519C',
  },
  code: {
    fontFamily: fonts.sansMedium,
    fontSize: 12,
  },
});
