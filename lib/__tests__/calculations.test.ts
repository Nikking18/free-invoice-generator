import { describe, expect, it } from 'vitest';
import {
  calculateInvoiceTotals,
  calculateLineItemTotal,
  formatCurrency,
  formatDate,
  getInvoiceCurrency,
  parseLocalDate,
  toLocalISODate,
} from '../calculations';
import type { LineItem } from '../types';

const item = (over: Partial<LineItem> = {}): LineItem => ({
  id: 'i1',
  description: 'Work',
  quantity: 1,
  unitType: 'hour',
  unitPrice: 100,
  discount: 0,
  taxable: true,
  ...over,
});

describe('calculateLineItemTotal', () => {
  it('subtracts the per-line discount', () => {
    expect(calculateLineItemTotal(item({ quantity: 3, unitPrice: 50, discount: 20 }))).toBe(130);
  });
  it('never goes negative', () => {
    expect(calculateLineItemTotal(item({ unitPrice: 10, discount: 50 }))).toBe(0);
  });
});

describe('calculateInvoiceTotals', () => {
  it('applies tax only to taxable items, after proportional invoice discount', () => {
    const t = calculateInvoiceTotals(
      [item({ unitPrice: 100, taxable: true }), item({ id: 'i2', unitPrice: 100, taxable: false })],
      'percent',
      10,
      10,
      0,
      0
    );
    expect(t.subtotal).toBe(200);
    expect(t.discountTotal).toBe(20);
    expect(t.taxableSubtotal).toBe(90);
    expect(t.taxTotal).toBe(9);
    expect(t.grandTotal).toBe(189);
    expect(t.balanceDue).toBe(189);
  });

  it('caps a flat discount at the subtotal', () => {
    const t = calculateInvoiceTotals([item({ unitPrice: 50 })], 'flat', 80, 0, 0, 0);
    expect(t.discountTotal).toBe(50);
    expect(t.grandTotal).toBe(0);
  });

  it('adds shipping and subtracts partial payments', () => {
    const t = calculateInvoiceTotals([item()], 'flat', 0, 0, 15, 40);
    expect(t.grandTotal).toBe(115);
    expect(t.balanceDue).toBe(75);
  });

  it('treats a Paid invoice as fully paid even when amountPaid was not entered', () => {
    const t = calculateInvoiceTotals([item()], 'flat', 0, 8.25, 0, 0, 'Paid');
    expect(t.grandTotal).toBe(108.25);
    expect(t.balanceDue).toBe(0);
  });
});

describe('dates', () => {
  it('parses YYYY-MM-DD as a local date (no off-by-one in western timezones)', () => {
    const d = parseLocalDate('2026-03-01')!;
    expect(d.getFullYear()).toBe(2026);
    expect(d.getMonth()).toBe(2);
    expect(d.getDate()).toBe(1);
    expect(toLocalISODate(d)).toBe('2026-03-01');
  });
  it('formats dates for display', () => {
    expect(formatDate('2026-12-17')).toBe('Dec 17, 2026');
    expect(formatDate('')).toBe('');
  });
});

describe('currency', () => {
  const profile = { defaultCurrency: 'USD', defaultCurrencySymbol: '$' };

  it("uses the invoice's own currency over the profile default", () => {
    expect(getInvoiceCurrency({ currencyCode: 'EUR', currencySymbol: '€' }, profile)).toEqual({ code: 'EUR', symbol: '€' });
  });
  it('falls back to the profile for older invoices', () => {
    expect(getInvoiceCurrency({}, profile)).toEqual({ code: 'USD', symbol: '$' });
  });
  it('looks up the symbol when only the code was saved', () => {
    expect(getInvoiceCurrency({ currencyCode: 'INR' }, profile)).toEqual({ code: 'INR', symbol: '₹' });
  });
  it('formats zero-decimal and symbol currencies', () => {
    expect(formatCurrency(1234, 'JPY', '¥')).toMatch(/1,234/);
    expect(formatCurrency(1234.5, 'INR', '₹')).toContain('₹');
    expect(formatCurrency(10, 'AED', 'AED')).toMatch(/AED/);
  });
  it('supports Nordic currencies SEK, DKK, and NOK with kr symbol', () => {
    for (const code of ['SEK', 'DKK', 'NOK'] as const) {
      expect(getInvoiceCurrency({ currencyCode: code }, profile)).toEqual({ code, symbol: 'kr' });
      expect(formatCurrency(1234.5, code, 'kr')).toMatch(/kr/);
    }
  });
});
