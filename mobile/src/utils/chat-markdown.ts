/**
 * Zero-dependency Markdown parser for AI Assistant chat messages.
 * Supports headings, paragraphs, unordered/ordered (and nested) lists, blockquotes,
 * fenced code blocks, pipe tables, horizontal rules, and rich inline spans
 * (bold, italic, bold-italic, strikethrough, inline code, safe links, bare URLs).
 */

export type InlineToken =
  | { type: 'text'; text: string }
  | { type: 'bold'; children: InlineToken[] }
  | { type: 'italic'; children: InlineToken[] }
  | { type: 'bold_italic'; children: InlineToken[] }
  | { type: 'strike'; children: InlineToken[] }
  | { type: 'code'; text: string }
  | { type: 'link'; label: string; url: string };

export type MarkdownBlock =
  | { type: 'heading'; level: 1 | 2 | 3 | 4; inlines: InlineToken[] }
  | { type: 'paragraph'; lines: InlineToken[][] }
  | { type: 'bullet_list'; items: { indent: number; inlines: InlineToken[] }[] }
  | { type: 'ordered_list'; items: { indent: number; marker: string; inlines: InlineToken[] }[] }
  | { type: 'blockquote'; lines: InlineToken[][] }
  | { type: 'code_block'; language: string; code: string }
  | { type: 'table'; headers: InlineToken[][]; rows: InlineToken[][][] }
  | { type: 'hr' };

export function isSafeLinkUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim().toLowerCase();
  return (
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('mailto:') ||
    trimmed.startsWith('tel:')
  );
}

function unescapeBasic(text: string): string {
  return text.replace(/\\([\\*_~`[\]()#+\-.!>])/g, '$1');
}

function pushText(out: InlineToken[], raw: string) {
  if (!raw) return;
  const text = unescapeBasic(raw);
  const prev = out[out.length - 1];
  if (prev && prev.type === 'text') {
    prev.text += text;
  } else {
    out.push({ type: 'text', text });
  }
}

/**
 * Parses inline markdown tokens safely, handling Vietnamese punctuation, quotes
 * (e.g. `**«Áp dụng»**`), numbers, snake_case words, and unclosed markers gracefully.
 */
export function parseInlineMarkdown(input: string, depth = 0): InlineToken[] {
  if (!input) return [];
  if (depth > 4) return [{ type: 'text', text: input }];

  const tokens: InlineToken[] = [];
  let i = 0;
  const len = input.length;

  while (i < len) {
    // Escaped character
    if (input[i] === '\\' && i + 1 < len) {
      pushText(tokens, input[i + 1]);
      i += 2;
      continue;
    }

    // Inline code: `code`
    if (input[i] === '`') {
      const close = input.indexOf('`', i + 1);
      if (close > i + 1) {
        tokens.push({ type: 'code', text: input.slice(i + 1, close) });
        i = close + 1;
        continue;
      }
      pushText(tokens, '`');
      i += 1;
      continue;
    }

    // Markdown link: [label](url)
    if (input[i] === '[') {
      const closeBracket = input.indexOf(']', i + 1);
      if (closeBracket > i + 1 && input[closeBracket + 1] === '(') {
        const closeParen = input.indexOf(')', closeBracket + 2);
        if (closeParen > closeBracket + 2) {
          const label = input.slice(i + 1, closeBracket);
          const url = input.slice(closeBracket + 2, closeParen).trim();
          if (isSafeLinkUrl(url)) {
            tokens.push({ type: 'link', label, url });
            i = closeParen + 1;
            continue;
          }
        }
      }
    }

    // Bare URL: https://... or http://...
    if (input.startsWith('https://', i) || input.startsWith('http://', i)) {
      const rest = input.slice(i);
      const urlMatch = rest.match(/^https?:\/\/[^\s<>\]"']+/);
      if (urlMatch) {
        let url = urlMatch[0];
        // Trim trailing sentence punctuation not belonging to the URL
        while (url.length > 8 && /[.,;:!?)]$/.test(url)) {
          if (url.endsWith(')') && (url.match(/\(/g)?.length ?? 0) >= (url.match(/\)/g)?.length ?? 0)) {
            break;
          }
          url = url.slice(0, -1);
        }
        tokens.push({ type: 'link', label: url, url });
        i += url.length;
        continue;
      }
    }

    // Bold + Italic: ***text*** or ___text___
    if (input.startsWith('***', i) || input.startsWith('___', i)) {
      const marker = input.slice(i, i + 3);
      const close = input.indexOf(marker, i + 3);
      if (close > i + 3) {
        const inner = input.slice(i + 3, close);
        if (inner.trim().length > 0) {
          tokens.push({
            type: 'bold_italic',
            children: parseInlineMarkdown(inner, depth + 1),
          });
          i = close + 3;
          continue;
        }
      }
    }

    // Bold: **text** or __text__
    if (input.startsWith('**', i) || input.startsWith('__', i)) {
      const marker = input.slice(i, i + 2);
      const prevChar = i > 0 ? input[i - 1] : '';
      const validStart =
        marker === '**' || !/[A-Za-z0-9]/.test(prevChar);
      if (validStart) {
        const close = input.indexOf(marker, i + 2);
        if (close > i + 2) {
          const inner = input.slice(i + 2, close);
          if (inner.trim().length > 0) {
            tokens.push({
              type: 'bold',
              children: parseInlineMarkdown(inner, depth + 1),
            });
            i = close + 2;
            continue;
          }
        }
      }
    }

    // Strikethrough: ~~text~~
    if (input.startsWith('~~', i)) {
      const close = input.indexOf('~~', i + 2);
      if (close > i + 2) {
        const inner = input.slice(i + 2, close);
        if (inner.trim().length > 0) {
          tokens.push({
            type: 'strike',
            children: parseInlineMarkdown(inner, depth + 1),
          });
          i = close + 2;
          continue;
        }
      }
    }

    // Italic: *text* or _text_ (avoiding snake_case identifiers like demo_rider)
    if ((input[i] === '*' || input[i] === '_') && input[i + 1] !== ' ' && input[i + 1] !== input[i]) {
      const marker = input[i];
      const prevChar = i > 0 ? input[i - 1] : '';
      const validOpen = marker === '*' || !/[A-Za-z0-9]/.test(prevChar);
      if (validOpen) {
        let searchFrom = i + 1;
        let close = -1;
        while (searchFrom < len) {
          const idx = input.indexOf(marker, searchFrom);
          if (idx === -1) break;
          const beforeClose = input[idx - 1];
          const afterClose = idx + 1 < len ? input[idx + 1] : '';
          const validClose =
            beforeClose !== ' ' &&
            beforeClose !== '\\' &&
            afterClose !== marker &&
            (marker === '*' || !/[A-Za-z0-9]/.test(afterClose));
          if (validClose) {
            close = idx;
            break;
          }
          searchFrom = idx + 1;
        }
        if (close > i + 1) {
          const inner = input.slice(i + 1, close);
          tokens.push({
            type: 'italic',
            children: parseInlineMarkdown(inner, depth + 1),
          });
          i = close + 1;
          continue;
        }
      }
    }

    // Advance by one plain character (or batch plain characters up to next syntax trigger)
    let next = i + 1;
    while (
      next < len &&
      input[next] !== '\\' &&
      input[next] !== '`' &&
      input[next] !== '[' &&
      input[next] !== '*' &&
      input[next] !== '_' &&
      input[next] !== '~' &&
      !(input[next] === 'h' && (input.startsWith('https://', next) || input.startsWith('http://', next)))
    ) {
      next += 1;
    }
    pushText(tokens, input.slice(i, next));
    i = next;
  }

  return tokens;
}

const HEADING_RE = /^\s{0,3}(#{1,4})\s+(.+?)\s*#*$/;
const HR_RE = /^\s{0,3}(?:---+|\*\*\*+|___+)\s*$/;
const BULLET_RE = /^(\s*)(?:[-*+•])\s+(.+)$/;
const ORDERED_RE = /^(\s*)(\d+[.)])\s+(.+)$/;
const BLOCKQUOTE_RE = /^\s{0,3}>\s?(.*)$/;
const TABLE_SEP_RE = /^\s*\|?\s*:?-{2,}:?\s*(?:\|\s*:?-{2,}:?\s*)+\|?\s*$/;

function splitTableRow(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  return trimmed.split('|').map(cell => cell.trim());
}

function isTableRowCandidate(line: string): boolean {
  const trimmed = line.trim();
  return trimmed.includes('|') && splitTableRow(trimmed).length >= 2;
}

/**
 * Parses a full Markdown string into structured blocks for clean React Native rendering.
 */
export function parseMarkdownBlocks(raw: string): MarkdownBlock[] {
  if (!raw) return [];
  const normalized = raw.replace(/\r\n?/g, '\n');
  const lines = normalized.split('\n');
  const blocks: MarkdownBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    // Skip blank separator lines
    if (line.trim().length === 0) {
      i += 1;
      continue;
    }

    // Fenced code block: ```lang ... ```
    const fenceMatch = line.match(/^\s*```([A-Za-z0-9_-]*)\s*$/);
    if (fenceMatch) {
      const language = fenceMatch[1] || '';
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !/^\s*```\s*$/.test(lines[i])) {
        codeLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) i += 1; // consume closing ```
      blocks.push({ type: 'code_block', language, code: codeLines.join('\n') });
      continue;
    }

    // Horizontal rule
    if (HR_RE.test(line)) {
      blocks.push({ type: 'hr' });
      i += 1;
      continue;
    }

    // Heading (#, ##, ###, ####)
    const headingMatch = line.match(HEADING_RE);
    if (headingMatch) {
      const level = Math.min(4, Math.max(1, headingMatch[1].length)) as 1 | 2 | 3 | 4;
      blocks.push({
        type: 'heading',
        level,
        inlines: parseInlineMarkdown(headingMatch[2]),
      });
      i += 1;
      continue;
    }

    // Pipe Table (header row + separator row + 0..N body rows)
    if (
      i + 1 < lines.length &&
      isTableRowCandidate(line) &&
      TABLE_SEP_RE.test(lines[i + 1])
    ) {
      const headers = splitTableRow(line).map(cell => parseInlineMarkdown(cell));
      const rows: InlineToken[][][] = [];
      i += 2;
      while (i < lines.length && lines[i].trim().length > 0 && isTableRowCandidate(lines[i])) {
        const rawCells = splitTableRow(lines[i]);
        const padded = headers.map((_, colIdx) => parseInlineMarkdown(rawCells[colIdx] ?? ''));
        rows.push(padded);
        i += 1;
      }
      blocks.push({ type: 'table', headers, rows });
      continue;
    }

    // Blockquote (> ...)
    if (BLOCKQUOTE_RE.test(line)) {
      const quoteLines: InlineToken[][] = [];
      while (i < lines.length) {
        const qm = lines[i].match(BLOCKQUOTE_RE);
        if (!qm) break;
        if (qm[1].trim().length > 0) {
          quoteLines.push(parseInlineMarkdown(qm[1]));
        }
        i += 1;
      }
      if (quoteLines.length > 0) {
        blocks.push({ type: 'blockquote', lines: quoteLines });
      }
      continue;
    }

    // Unordered bullet list (-, *, +, •)
    if (BULLET_RE.test(line)) {
      const items: { indent: number; inlines: InlineToken[] }[] = [];
      while (i < lines.length) {
        const bm = lines[i].match(BULLET_RE);
        if (!bm) break;
        const indent = Math.min(2, Math.floor(bm[1].length / 2));
        items.push({ indent, inlines: parseInlineMarkdown(bm[2]) });
        i += 1;
      }
      blocks.push({ type: 'bullet_list', items });
      continue;
    }

    // Ordered numbered list (1. or 1))
    if (ORDERED_RE.test(line)) {
      const items: { indent: number; marker: string; inlines: InlineToken[] }[] = [];
      while (i < lines.length) {
        const om = lines[i].match(ORDERED_RE);
        if (!om) break;
        const indent = Math.min(2, Math.floor(om[1].length / 2));
        items.push({ indent, marker: om[2], inlines: parseInlineMarkdown(om[3]) });
        i += 1;
      }
      blocks.push({ type: 'ordered_list', items });
      continue;
    }

    // Paragraph (collect consecutive plain lines up to blank line or next block construct)
    const paraLines: InlineToken[][] = [];
    while (i < lines.length) {
      const cur = lines[i];
      if (cur.trim().length === 0) break;
      if (
        paraLines.length > 0 &&
        (HEADING_RE.test(cur) ||
          HR_RE.test(cur) ||
          BULLET_RE.test(cur) ||
          ORDERED_RE.test(cur) ||
          BLOCKQUOTE_RE.test(cur) ||
          /^\s*```/.test(cur) ||
          (i + 1 < lines.length && isTableRowCandidate(cur) && TABLE_SEP_RE.test(lines[i + 1])))
      ) {
        break;
      }
      paraLines.push(parseInlineMarkdown(cur));
      i += 1;
    }
    if (paraLines.length > 0) {
      blocks.push({ type: 'paragraph', lines: paraLines });
    }
  }

  return blocks;
}

/**
 * Extracts clean plain text (stripping markdown delimiters) for accessibility labels.
 */
export function stripMarkdownToPlainText(raw: string): string {
  if (!raw) return '';
  return raw
    .replace(/```[A-Za-z0-9_-]*\n?([\s\S]*?)```/g, '$1')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g, '$1')
    .replace(/(\*\*\*|___)(.*?)\1/g, '$2')
    .replace(/(\*\*|__)(.*?)\1/g, '$2')
    .replace(/~~(.*?)~~/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/^\s{0,3}#{1,4}\s+/gm, '')
    .trim();
}
