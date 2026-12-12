import assert from 'node:assert/strict';
import test from 'node:test';

import { FLAT_CONTROL_METRICS, resolveFlatIconWeight } from '../src/utils/icon-style.ts';

test('resolveFlatIconWeight renders pictorial & nav icons in flat solid fill style and keeps pure strokes bold', () => {
  assert.equal(resolveFlatIconWeight('duotone', 'compass'), 'fill');
  assert.equal(resolveFlatIconWeight('regular', 'home'), 'fill');
  assert.equal(resolveFlatIconWeight('bold', 'sparkle'), 'fill');
  assert.equal(resolveFlatIconWeight(undefined, 'heart'), 'fill');
  assert.equal(resolveFlatIconWeight('fill', 'caretDown'), 'fill');

  // Pure geometric stroke icons avoid Phosphor's double-boxed fill tile
  assert.equal(resolveFlatIconWeight('fill', 'plus'), 'bold');
  assert.equal(resolveFlatIconWeight('regular', 'close'), 'bold');
  assert.equal(resolveFlatIconWeight('duotone', 'check'), 'bold');
  assert.equal(resolveFlatIconWeight('fill', 'list'), 'bold');
  assert.equal(resolveFlatIconWeight('fill', 'dotsThree'), 'bold');

  // Unchecked square remains hollow vs solid checkSquare
  assert.equal(resolveFlatIconWeight('regular', 'square'), 'regular');
  assert.equal(resolveFlatIconWeight('regular', 'checkSquare'), 'fill');
});

test('FLAT_CONTROL_METRICS defines consistent, proportional button and chip dimensions', () => {
  assert.equal(FLAT_CONTROL_METRICS.ctaHeight, 44);
  assert.equal(FLAT_CONTROL_METRICS.toolbarHeight, 40);
  assert.equal(FLAT_CONTROL_METRICS.compactBtnHeight, 32);
  assert.ok(FLAT_CONTROL_METRICS.radiusCompact < FLAT_CONTROL_METRICS.radiusButton);
});
