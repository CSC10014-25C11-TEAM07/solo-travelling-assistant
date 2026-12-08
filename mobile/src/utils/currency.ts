/**
 * Currency & expense display helpers for VND values.
 *
 * - Admission / attraction prices default to `'Miễn phí'` when zero.
 * - Expense tracking & trip budget summaries pass `'0 VND'` (or use `formatExpenseVnd`)
 *   so zero logged spending never reads as "Free" / "Miễn phí".
 */

export const ZERO_EXPENSE_LABEL = '0 VND';

export function formatCurrencyVnd(amount?: number | null, zeroLabel = 'Miễn phí'): string {
  if (!amount || amount <= 0) return zeroLabel;
  return `${Math.round(amount).toLocaleString('vi-VN')}đ`;
}

export function formatCompactVnd(amount?: number | null, zeroLabel = 'Miễn phí'): string {
  if (!amount || amount <= 0) return zeroLabel;
  if (amount >= 1_000_000) {
    const m = amount / 1_000_000;
    return `${m % 1 === 0 ? m.toFixed(0) : m.toFixed(1)}tr`;
  }
  if (amount < 1000) {
    return `${Math.round(amount)}đ`;
  }
  return `${Math.round(amount / 1000)}k`;
}

export function formatExpenseVnd(amount?: number | null, compact = false): string {
  return compact
    ? formatCompactVnd(amount, ZERO_EXPENSE_LABEL)
    : formatCurrencyVnd(amount, ZERO_EXPENSE_LABEL);
}

export function formatPriceRangeV3(min?: number, max?: number, suffix = ''): string {
  if ((!min || min === 0) && (!max || max === 0)) return 'Miễn phí';
  if (!max || max === min) return `${formatCompactVnd(min)}${suffix}`;
  if (!min || min === 0) return `Đến ${formatCompactVnd(max)}${suffix}`;
  return `${formatCompactVnd(min)} – ${formatCompactVnd(max)}${suffix}`;
}
