import assert from 'node:assert/strict';
import test from 'node:test';

import {
  ZERO_EXPENSE_LABEL,
  formatCompactVnd,
  formatCurrencyVnd,
  formatExpenseVnd,
  formatPriceRangeV3,
} from '../src/utils/currency.ts';

test('expense formatting shows "0 VND" (never "Miễn phí" or "Free") when zero or empty', () => {
  assert.equal(ZERO_EXPENSE_LABEL, '0 VND');
  assert.equal(formatExpenseVnd(0), '0 VND');
  assert.equal(formatExpenseVnd(0, true), '0 VND');
  assert.equal(formatExpenseVnd(null, true), '0 VND');
  assert.equal(formatExpenseVnd(undefined, true), '0 VND');
  assert.equal(formatCompactVnd(0, '0 VND'), '0 VND');
  assert.equal(formatCurrencyVnd(0, '0 VND'), '0 VND');
});

test('positive expense and currency amounts format cleanly in compact and full VND', () => {
  assert.equal(formatCompactVnd(500, '0 VND'), '500đ');
  assert.equal(formatCompactVnd(150_000, '0 VND'), '150k');
  assert.equal(formatCompactVnd(2_000_000, '0 VND'), '2tr');
  assert.equal(formatCompactVnd(2_500_000, '0 VND'), '2.5tr');
  assert.equal(formatExpenseVnd(350_000, true), '350k');
  assert.match(formatCurrencyVnd(150_000, '0 VND'), /^150[.,]000đ$/);
});

test('place admission price defaults remain "Miễn phí" when zero', () => {
  assert.equal(formatCompactVnd(0), 'Miễn phí');
  assert.equal(formatCurrencyVnd(0), 'Miễn phí');
  assert.equal(formatPriceRangeV3(0, 0), 'Miễn phí');
  assert.equal(formatPriceRangeV3(50_000, 120_000), '50k – 120k');
});
