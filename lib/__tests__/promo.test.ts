import { describe, it, expect } from 'vitest';
import {
  applyPromoDiscountCents,
  EARLY_ADOPTER_CODE,
  normalizePromoCode,
  parsePromoFromCookieHeader,
  PROMO_COOKIE_NAME,
  PROMO_SOURCE_COOKIE_NAME,
  sanitizePromoSource,
} from '../billing/promo';

describe('Early Adopter 25% marketing promo (EARLY25)', () => {
  it('normalizes EARLY25 and supported launch aliases cleanly and rejects unknown codes', () => {
    expect(normalizePromoCode('early25')?.code).toBe(EARLY_ADOPTER_CODE);
    expect(normalizePromoCode('  EARLY25  ')?.basisPoints).toBe(2500);
    expect(normalizePromoCode('launch25')?.code).toBe(EARLY_ADOPTER_CODE);
    expect(normalizePromoCode('founder25')?.code).toBe(EARLY_ADOPTER_CODE);
    expect(normalizePromoCode('RANDOM99')).toBeNull();
    expect(normalizePromoCode('')).toBeNull();
    expect(normalizePromoCode(null)).toBeNull();
  });

  it('calculates exact 25% discounted USD cents across Pro & Business intervals', () => {
    const promo = normalizePromoCode('EARLY25');
    expect(applyPromoDiscountCents(1000, promo)).toBe(750); // $10.00 -> $7.50/mo
    expect(applyPromoDiscountCents(9600, promo)).toBe(7200); // $96.00 -> $72.00/yr ($6/mo)
    expect(applyPromoDiscountCents(1999, promo)).toBe(1499); // $19.99 -> $14.99/mo
    expect(applyPromoDiscountCents(19200, promo)).toBe(14400); // $192.00 -> $144.00/yr ($12/mo)
    expect(applyPromoDiscountCents(1000, null)).toBe(1000);
  });

  it('parses promo code and utm source from Cookie header safely', () => {
    const parsed = parsePromoFromCookieHeader(
      `other=1; ${PROMO_COOKIE_NAME}=early25; ${PROMO_SOURCE_COOKIE_NAME}=LinkedIn_Organic!`
    );
    expect(parsed.promo?.code).toBe('EARLY25');
    expect(parsed.source).toBe('linkedin_organic');

    const empty = parsePromoFromCookieHeader('session=abc');
    expect(empty.promo).toBeNull();
    expect(empty.source).toBeNull();
  });

  it('sanitizes promo attribution sources against injection characters', () => {
    expect(sanitizePromoSource('  sellbird-email/2026 ')).toBe('sellbird-email2026');
    expect(sanitizePromoSource('')).toBeNull();
  });
});
