import { Fragment, useMemo } from 'react';
import { Linking, ScrollView, StyleSheet, Text, View, type TextStyle } from 'react-native';

import { useAppTheme } from '@/theme/ThemeProvider';
import { fonts, surfaceMetrics } from '@/theme/highland';
import {
  parseInlineMarkdown,
  parseMarkdownBlocks,
  type InlineToken,
  type MarkdownBlock,
} from '@/utils/chat-markdown';

type ChatMarkdownTextProps = {
  content: string;
  tone?: 'assistant' | 'user' | 'subtle';
  compact?: boolean;
  baseTextStyle?: TextStyle;
};

/**
 * Native Markdown renderer tailored for AI Assistant messages and rich card summaries.
 * Uses pure nested `<Text>` spans for inline tokens so it renders identically on Web, iOS,
 * and Android with zero nested-button warnings and full text selection support.
 */
export function ChatMarkdownText({
  content,
  tone = 'assistant',
  compact = false,
  baseTextStyle,
}: ChatMarkdownTextProps) {
  const { theme } = useAppTheme();

  const blocks = useMemo<MarkdownBlock[]>(
    () => (compact ? [] : parseMarkdownBlocks(content)),
    [compact, content]
  );
  const inlineOnly = useMemo<InlineToken[]>(
    () => (compact ? parseInlineMarkdown(content) : []),
    [compact, content]
  );

  const isUser = tone === 'user';
  const textColor = isUser
    ? '#FFFFFF'
    : tone === 'subtle'
      ? theme.inkSecondary
      : theme.ink;
  const strongColor = isUser ? '#FFFFFF' : theme.ink;
  const accentColor = isUser ? '#EFF3FF' : theme.primary;
  const codeBg = isUser ? 'rgba(255, 255, 255, 0.16)' : '#FFFFFF';
  const codeFg = isUser ? '#FFFFFF' : theme.primary;

  function renderInlines(tokens: InlineToken[], keyPrefix: string) {
    return tokens.map((tok, idx) => {
      const key = `${keyPrefix}-${idx}`;
      switch (tok.type) {
        case 'text':
          return <Fragment key={key}>{tok.text}</Fragment>;
        case 'bold':
          return (
            <Text key={key} style={[styles.bold, { color: strongColor }]}>
              {renderInlines(tok.children, key)}
            </Text>
          );
        case 'italic':
          return (
            <Text key={key} style={styles.italic}>
              {renderInlines(tok.children, key)}
            </Text>
          );
        case 'bold_italic':
          return (
            <Text key={key} style={[styles.bold, styles.italic, { color: strongColor }]}>
              {renderInlines(tok.children, key)}
            </Text>
          );
        case 'strike':
          return (
            <Text key={key} style={styles.strike}>
              {renderInlines(tok.children, key)}
            </Text>
          );
        case 'code':
          return (
            <Text
              key={key}
              style={[
                styles.inlineCode,
                { backgroundColor: codeBg, color: codeFg },
              ]}
            >
              {` ${tok.text} `}
            </Text>
          );
        case 'link':
          return (
            <Text
              key={key}
              accessibilityRole="link"
              onPress={() => void Linking.openURL(tok.url)}
              style={[styles.link, { color: accentColor }]}
            >
              {tok.label}
            </Text>
          );
      }
    });
  }

  function renderLines(lines: InlineToken[][], keyPrefix: string, styleOverride?: TextStyle) {
    return (
      <Text selectable style={[styles.bodyText, { color: textColor }, baseTextStyle, styleOverride]}>
        {lines.map((lineTokens, lineIdx) => (
          <Fragment key={`${keyPrefix}-l${lineIdx}`}>
            {lineIdx > 0 ? '\n' : null}
            {renderInlines(lineTokens, `${keyPrefix}-l${lineIdx}`)}
          </Fragment>
        ))}
      </Text>
    );
  }

  if (compact) {
    return (
      <Text selectable style={[styles.compactText, { color: textColor }, baseTextStyle]}>
        {renderInlines(inlineOnly, 'cmp')}
      </Text>
    );
  }

  if (blocks.length === 0) {
    return (
      <Text selectable style={[styles.bodyText, { color: textColor }, baseTextStyle]}>
        {content}
      </Text>
    );
  }

  return (
    <View style={styles.blockStack}>
      {blocks.map((block, bIdx) => {
        const key = `blk-${bIdx}`;

        if (block.type === 'heading') {
          const headingStyle =
            block.level === 1
              ? styles.h1
              : block.level === 2
                ? styles.h2
                : styles.h3;
          return (
            <Text
              key={key}
              selectable
              style={[
                headingStyle,
                { color: isUser ? '#FFFFFF' : theme.paletteNavy },
                bIdx > 0 && styles.headingTopGap,
              ]}
            >
              {renderInlines(block.inlines, key)}
            </Text>
          );
        }

        if (block.type === 'paragraph') {
          return (
            <View key={key}>{renderLines(block.lines, key)}</View>
          );
        }

        if (block.type === 'bullet_list') {
          return (
            <View key={key} style={styles.listWrap}>
              {block.items.map((item, idx) => (
                <View
                  key={`${key}-bi-${idx}`}
                  style={[styles.listRow, item.indent > 0 && { paddingLeft: item.indent * 14 }]}
                >
                  <Text
                    style={[
                      styles.bulletMarker,
                      { color: accentColor },
                    ]}
                  >
                    {item.indent > 0 ? '◦' : '•'}
                  </Text>
                  <Text
                    selectable
                    style={[styles.listItemText, { color: textColor }, baseTextStyle]}
                  >
                    {renderInlines(item.inlines, `${key}-bi-${idx}`)}
                  </Text>
                </View>
              ))}
            </View>
          );
        }

        if (block.type === 'ordered_list') {
          return (
            <View key={key} style={styles.listWrap}>
              {block.items.map((item, idx) => (
                <View
                  key={`${key}-oi-${idx}`}
                  style={[styles.listRow, item.indent > 0 && { paddingLeft: item.indent * 14 }]}
                >
                  <Text style={[styles.orderMarker, { color: accentColor }]}>
                    {item.marker}
                  </Text>
                  <Text
                    selectable
                    style={[styles.listItemText, { color: textColor }, baseTextStyle]}
                  >
                    {renderInlines(item.inlines, `${key}-oi-${idx}`)}
                  </Text>
                </View>
              ))}
            </View>
          );
        }

        if (block.type === 'blockquote') {
          return (
            <View
              key={key}
              style={[
                styles.quoteBox,
                {
                  borderLeftColor: accentColor,
                  backgroundColor: isUser ? 'rgba(255, 255, 255, 0.12)' : theme.surface,
                },
              ]}
            >
              {renderLines(block.lines, key, styles.quoteText)}
            </View>
          );
        }

        if (block.type === 'code_block') {
          return (
            <View
              key={key}
              style={[
                styles.codeBlock,
                {
                  backgroundColor: isUser ? 'rgba(7, 37, 73, 0.45)' : theme.surface,
                  borderColor: isUser ? 'rgba(255, 255, 255, 0.2)' : theme.border,
                },
              ]}
            >
              {!!block.language && (
                <Text style={[styles.codeLang, { color: isUser ? '#C6DBEF' : theme.muted }]}>
                  {block.language.toUpperCase()}
                </Text>
              )}
              <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                <Text selectable style={[styles.codeBlockText, { color: textColor }]}>
                  {block.code}
                </Text>
              </ScrollView>
            </View>
          );
        }

        if (block.type === 'table') {
          return (
            <ScrollView
              key={key}
              horizontal
              showsHorizontalScrollIndicator={false}
              style={styles.tableScroll}
            >
              <View
                style={[
                  styles.tableWrap,
                  {
                    backgroundColor: theme.surface,
                    borderColor: theme.border,
                  },
                ]}
              >
                <View
                  style={[
                    styles.tableRow,
                    styles.tableHeaderRow,
                    { backgroundColor: theme.primarySoft, borderBottomColor: theme.border },
                  ]}
                >
                  {block.headers.map((headTokens, cIdx) => (
                    <View
                      key={`${key}-th-${cIdx}`}
                      style={[
                        styles.tableCell,
                        cIdx > 0 && { borderLeftWidth: 1, borderLeftColor: theme.border },
                      ]}
                    >
                      <Text selectable style={[styles.tableHeaderText, { color: theme.ink }]}>
                        {renderInlines(headTokens, `${key}-th-${cIdx}`)}
                      </Text>
                    </View>
                  ))}
                </View>
                {block.rows.map((rowCells, rIdx) => (
                  <View
                    key={`${key}-tr-${rIdx}`}
                    style={[
                      styles.tableRow,
                      rIdx > 0 && { borderTopWidth: 1, borderTopColor: theme.border },
                      rIdx % 2 === 1 && { backgroundColor: theme.bg },
                    ]}
                  >
                    {rowCells.map((cellTokens, cIdx) => (
                      <View
                        key={`${key}-td-${rIdx}-${cIdx}`}
                        style={[
                          styles.tableCell,
                          cIdx > 0 && { borderLeftWidth: 1, borderLeftColor: theme.border },
                        ]}
                      >
                        <Text selectable style={[styles.tableCellText, { color: theme.ink }]}>
                          {renderInlines(cellTokens, `${key}-td-${rIdx}-${cIdx}`)}
                        </Text>
                      </View>
                    ))}
                  </View>
                ))}
              </View>
            </ScrollView>
          );
        }

        if (block.type === 'hr') {
          return (
            <View
              key={key}
              style={[
                styles.hr,
                { backgroundColor: isUser ? 'rgba(255, 255, 255, 0.25)' : theme.borderStrong },
              ]}
            />
          );
        }

        return null;
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  blockStack: {
    gap: 8,
  },
  bodyText: {
    fontSize: 14.5,
    fontFamily: fonts.sans,
    lineHeight: 23,
  },
  compactText: {
    fontSize: 13,
    fontFamily: fonts.sans,
    lineHeight: 20,
  },
  bold: {
    fontFamily: fonts.sansBold,
  },
  italic: {
    fontStyle: 'italic',
  },
  strike: {
    textDecorationLine: 'line-through',
  },
  inlineCode: {
    fontFamily: fonts.sansBold,
    fontSize: 13,
    borderRadius: 4,
  },
  link: {
    fontFamily: fonts.sansSemiBold,
    textDecorationLine: 'underline',
  },
  headingTopGap: {
    marginTop: 4,
  },
  h1: {
    fontSize: 16.5,
    lineHeight: 24,
    fontFamily: fonts.sansExtraBold,
    letterSpacing: -0.25,
  },
  h2: {
    fontSize: 15.5,
    lineHeight: 23,
    fontFamily: fonts.sansBold,
    letterSpacing: -0.2,
  },
  h3: {
    fontSize: 14.5,
    lineHeight: 22,
    fontFamily: fonts.sansBold,
  },
  listWrap: {
    gap: 5,
  },
  listRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 7,
  },
  bulletMarker: {
    width: 12,
    fontSize: 14.5,
    lineHeight: 23,
    fontFamily: fonts.sansBold,
    textAlign: 'center',
    flexShrink: 0,
  },
  orderMarker: {
    minWidth: 20,
    fontSize: 13.5,
    lineHeight: 23,
    fontFamily: fonts.sansBold,
    flexShrink: 0,
  },
  listItemText: {
    flex: 1,
    fontSize: 14.5,
    fontFamily: fonts.sans,
    lineHeight: 23,
  },
  quoteBox: {
    borderLeftWidth: 3,
    borderRadius: surfaceMetrics.chipRadius,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  quoteText: {
    fontSize: 13.5,
    lineHeight: 21,
  },
  codeBlock: {
    borderWidth: 1,
    borderRadius: surfaceMetrics.chipRadius,
    paddingHorizontal: 10,
    paddingVertical: 8,
    gap: 4,
  },
  codeLang: {
    fontSize: 10,
    fontFamily: fonts.sansBold,
    letterSpacing: 0.6,
  },
  codeBlockText: {
    fontSize: 12.5,
    lineHeight: 19,
    fontFamily: fonts.mono,
  },
  tableScroll: {
    marginVertical: 2,
  },
  tableWrap: {
    borderWidth: 1,
    borderRadius: surfaceMetrics.chipRadius,
    overflow: 'hidden',
  },
  tableRow: {
    flexDirection: 'row',
  },
  tableHeaderRow: {
    borderBottomWidth: 1,
  },
  tableCell: {
    minWidth: 96,
    maxWidth: 200,
    paddingHorizontal: 9,
    paddingVertical: 7,
  },
  tableHeaderText: {
    fontSize: 12,
    lineHeight: 17,
    fontFamily: fonts.sansBold,
  },
  tableCellText: {
    fontSize: 12.5,
    lineHeight: 18,
    fontFamily: fonts.sans,
  },
  hr: {
    height: 1,
    marginVertical: 4,
  },
});
