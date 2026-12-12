import assert from 'node:assert/strict';
import test from 'node:test';

import {
  isSafeLinkUrl,
  parseInlineMarkdown,
  parseMarkdownBlocks,
  stripMarkdownToPlainText,
} from '../src/utils/chat-markdown.ts';

test('parseInlineMarkdown parses bold, italic, bold-italic, strike, inline code, and Vietnamese punctuation', () => {
  const tokens = parseInlineMarkdown(
    '✅ `08:30–10:00` · **Hồ Xuân Hương** (*mát mẻ*, ***rất đẹp***, ~~đóng cửa~~) · chạm **«Áp dụng»**.'
  );
  const types = tokens.map(t => t.type);
  assert.deepEqual(types, [
    'text',
    'code',
    'text',
    'bold',
    'text',
    'italic',
    'text',
    'bold_italic',
    'text',
    'strike',
    'text',
    'bold',
    'text',
  ]);
  assert.equal(tokens[1].type === 'code' && tokens[1].text, '08:30–10:00');
  assert.equal(
    tokens[3].type === 'bold' &&
      tokens[3].children[0].type === 'text' &&
      tokens[3].children[0].text,
    'Hồ Xuân Hương'
  );
  assert.equal(
    tokens[11].type === 'bold' &&
      tokens[11].children[0].type === 'text' &&
      tokens[11].children[0].text,
    '«Áp dụng»'
  );
});

test('parseInlineMarkdown preserves snake_case identifiers and rejects unsafe javascript: URLs', () => {
  const snake = parseInlineMarkdown('Tài khoản demo_rider tại city_center rất ổn.');
  assert.deepEqual(snake, [{ type: 'text', text: 'Tài khoản demo_rider tại city_center rất ổn.' }]);

  assert.equal(isSafeLinkUrl('https://maps.google.com/?q=Da+Lat'), true);
  assert.equal(isSafeLinkUrl('javascript:alert(1)'), false);

  const safeLink = parseInlineMarkdown('Xem [Bản đồ](https://maps.google.com/?q=Da+Lat) hoặc https://dalat.vn.');
  const links = safeLink.filter(t => t.type === 'link');
  assert.equal(links.length, 2);
  assert.equal(links[0].type === 'link' && links[0].label, 'Bản đồ');
  assert.equal(links[1].type === 'link' && links[1].url, 'https://dalat.vn');

  const unsafeLink = parseInlineMarkdown('Click [here](javascript:alert(1))');
  assert.equal(unsafeLink.some(t => t.type === 'link'), false);
});

test('parseMarkdownBlocks handles headings, bullet/numbered lists, quotes, code fences, hr, and pipe tables', () => {
  const sample = [
    '### Lịch trình **Đà Lạt**',
    '',
    'Dưới đây là gợi ý tối ưu:',
    '- **Ngày 1**: `08:00–10:00` Đồi chè Cầu Đất',
    '  - Nhớ mang áo khoác ấm',
    '- **Ngày 2**: Hồ Tuyền Lâm',
    '',
    '1. Đặt phòng trước',
    '2. Kiểm tra thời tiết',
    '',
    '> Mẹo: Chiều Đà Lạt thường có mưa rào nhẹ.',
    '',
    '| Buổi | Địa điểm | Chi phí |',
    '| --- | --- | --- |',
    '| Sáng | **Quảng trường Lâm Viên** | `0đ` |',
    '| Tối | Chợ đêm Đà Lạt | `150.000đ` |',
    '',
    '---',
    '```text',
    'SOS: 113 / 115',
    '```',
  ].join('\n');

  const blocks = parseMarkdownBlocks(sample);
  assert.deepEqual(
    blocks.map(b => b.type),
    ['heading', 'paragraph', 'bullet_list', 'ordered_list', 'blockquote', 'table', 'hr', 'code_block']
  );

  const heading = blocks[0];
  assert.equal(heading.type, 'heading');
  if (heading.type === 'heading') {
    assert.equal(heading.level, 3);
  }

  const bullets = blocks[2];
  assert.equal(bullets.type, 'bullet_list');
  if (bullets.type === 'bullet_list') {
    assert.equal(bullets.items.length, 3);
    assert.equal(bullets.items[0].indent, 0);
    assert.equal(bullets.items[1].indent, 1);
  }

  const table = blocks[5];
  assert.equal(table.type, 'table');
  if (table.type === 'table') {
    assert.equal(table.headers.length, 3);
    assert.equal(table.rows.length, 2);
  }
});

test('stripMarkdownToPlainText removes raw delimiters cleanly', () => {
  const clean = stripMarkdownToPlainText('### **Đà Lạt** · `08:00` [Maps](https://maps.google.com)');
  assert.equal(clean, 'Đà Lạt · 08:00 Maps');
});
