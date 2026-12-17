import { describe, expect, it } from 'vitest';
import { computeDueDate, createBlankInvoice } from '../invoiceDefaults';
import { DEFAULT_BUSINESS_PROFILE } from '../storage';

describe('computeDueDate', () => {
  it('adds the payment-term days', () => {
    expect(computeDueDate('2026-12-17', 'Net 30 Days')).toBe('2027-01-16');
    expect(computeDueDate('2026-12-17', 'Due on Receipt')).toBe('2026-12-17');
    expect(computeDueDate('2026-02-20', 'Net 15 Days')).toBe('2026-03-07');
  });
  it('falls back to 15 days for custom/unknown terms', () => {
    expect(computeDueDate('2026-12-17', 'Custom Date')).toBe('2027-01-01');
  });
});

describe('createBlankInvoice', () => {
  const now = new Date(2026, 11, 17, 10, 0, 0);

  it("respects the profile's payment terms instead of a hardcoded +15 days", () => {
    const inv = createBlankInvoice({ ...DEFAULT_BUSINESS_PROFILE, defaultPaymentTerms: 'Net 30 Days' }, 'INV-0007', { now });
    expect(inv.invoiceNumber).toBe('INV-0007');
    expect(inv.date).toBe('2026-12-17');
    expect(inv.dueDate).toBe('2027-01-16');
    expect(inv.status).toBe('Draft');
  });

  it('computes correct totals for the starter invoice with global-friendly 0% default tax', () => {
    const inv = createBlankInvoice(DEFAULT_BUSINESS_PROFILE, 'INV-0001', { now, withSampleItem: true });
    expect(inv.taxRate).toBe(0);
    expect(inv.subtotal).toBe(100);
    expect(inv.taxTotal).toBe(0);
    expect(inv.grandTotal).toBe(100);
    expect(inv.balanceDue).toBe(100);
  });

  it('applies a custom profile defaultTaxRate when configured', () => {
    const inv = createBlankInvoice(
      { ...DEFAULT_BUSINESS_PROFILE, defaultTaxRate: 8.25 },
      'INV-0002',
      { now, withSampleItem: true }
    );
    expect(inv.taxRate).toBe(8.25);
    expect(inv.subtotal).toBe(100);
    expect(inv.taxTotal).toBe(8.25);
    expect(inv.grandTotal).toBe(108.25);
    expect(inv.balanceDue).toBe(108.25);
  });

  it('snapshots the currency onto the invoice', () => {
    const inv = createBlankInvoice({ ...DEFAULT_BUSINESS_PROFILE, defaultCurrency: 'INR', defaultCurrencySymbol: '₹' }, 'INV-1', { now });
    expect(inv.currencyCode).toBe('INR');
    expect(inv.currencySymbol).toBe('₹');
  });
});
