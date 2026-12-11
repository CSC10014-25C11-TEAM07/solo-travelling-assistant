import assert from 'node:assert/strict';
import test from 'node:test';

import {
  formatPosterMetaLine,
  formatShortAreaTag,
  sanitizeSvgId,
} from '../src/utils/poster-card.ts';

test('formatShortAreaTag maps area codes and extracts concise Vietnamese district tags', () => {
  assert.equal(formatShortAreaTag('DALAT_CENTER', ''), 'Trung tâm');
  assert.equal(formatShortAreaTag('DALAT_TUYENLAM', ''), 'Hồ Tuyền Lâm');
  assert.equal(formatShortAreaTag('', '12 Trần Phú, Phường 3, Đà Lạt'), 'Phường 3');
  assert.equal(formatShortAreaTag('Hồ Xuân Hương', ''), 'Hồ Xuân Hương');
  assert.equal(formatShortAreaTag('', '', 'Đà Lạt'), 'Đà Lạt');
});

test('formatPosterMetaLine composes clean Trip-style rating and price subtitle', () => {
  assert.equal(
    formatPosterMetaLine({ rating: 4.7, priceLabel: '120k – 250k' }),
    '4.7/5 · 120k – 250k'
  );
  assert.equal(
    formatPosterMetaLine({ rating: 4.8, priceLabel: 'Miễn phí' }),
    '4.8/5 · Miễn phí'
  );
  assert.equal(
    formatPosterMetaLine({ rating: 0, priceLabel: 'Miễn phí', distanceKm: 1.4 }),
    'Miễn phí · 1.4 km'
  );
});

test('sanitizeSvgId produces safe DOM gradient identifiers', () => {
  assert.equal(sanitizeSvgId('dl/sg:001?x=1'), 'dlsg001x1');
  assert.equal(sanitizeSvgId(''), 'card');
});
