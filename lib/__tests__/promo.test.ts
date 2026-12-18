import { describe, it, expect, vi, afterEach } from 'vitest';
import { computePlanCostCents, formatUsdCents } from '../billing/plans';
import {
  applyPromoDiscountCents,
  clearActivePromo,
  EARLY_ADOPTER_CODE,
  getActivePromoCodeSnapshot,
  getActivePromoSource,
  normalizePromoCode,
  parsePromoFromCookieHeader,
  PROMO_COOKIE_NAME,
  PROMO_SOURCE_COOKIE_NAME,
  sanitizePromoSource,
  setActivePromo,
  stripPromoParamsFromUrl,
} from '../billing/promo';

describe('Early Adopter 25% marketing promo (EARLY25)', () => {
  it('normalizes EARLY25 and supported launch aliases cleanly and rejects unknown codes', () => {
    expect(normalizePromoCode('early25')?.code).toBe(EARLY_ADOPTER_CODE);
    expect(normalizePromoCode('  EARLY25  ')?.basisPoints).toBe(2500);
    expect(normalizePromoCode('early 25')?.code).toBe(EARLY_ADOPTER_CODE);
    expect(normalizePromoCode('launch25')?.code).toBe(EARLY_ADOPTER_CODE);
    expect(normalizePromoCode('founder25')?.code).toBe(EARLY_ADOPTER_CODE);
    expect(normalizePromoCode('EARLY-25')).toBeNull();
    expect(normalizePromoCode('RANDOM99')).toBeNull();
    expect(normalizePromoCode('')).toBeNull();
    expect(normalizePromoCode(null)).toBeNull();
    expect(normalizePromoCode(undefined)).toBeNull();
  });

  it('calculates exact 25% discounted USD cents across Pro & Business intervals', () => {
    const promo = normalizePromoCode('EARLY25');
    expect(applyPromoDiscountCents(1000, promo)).toBe(750); // $10.00 -> $7.50/mo
    expect(applyPromoDiscountCents(9600, promo)).toBe(7200); // $96.00 -> $72.00/yr ($6/mo)
    expect(applyPromoDiscountCents(800, promo)).toBe(600); // $8/mo -> $6/mo
    expect(applyPromoDiscountCents(1999, promo)).toBe(1499); // $19.99 -> $14.99/mo
    expect(applyPromoDiscountCents(19200, promo)).toBe(14400); // $192.00 -> $144.00/yr ($12/mo)
    expect(applyPromoDiscountCents(1600, promo)).toBe(1200); // $16/mo -> $12/mo
    expect(applyPromoDiscountCents(1000, null)).toBe(1000);
    expect(applyPromoDiscountCents(0, promo)).toBe(0);
    expect(applyPromoDiscountCents(-500, promo)).toBe(-500);
  });

  it('calculates 25% discounts accurately for multi-seat Business plans (5-seat & 10-seat)', () => {
    const promo = normalizePromoCode('EARLY25');

    // Business 5 seats yearly: $192 base + 2*$48 extra = $288/yr ($24/mo) -> $216/yr ($18/mo)
    const biz5Year = computePlanCostCents('business', 'year', 5);
    expect(biz5Year.totalCents).toBe(28800);
    expect(biz5Year.effectiveMonthlyCents).toBe(2400);
    expect(applyPromoDiscountCents(biz5Year.totalCents, promo)).toBe(21600);
    expect(applyPromoDiscountCents(biz5Year.effectiveMonthlyCents, promo)).toBe(1800);
    expect(formatUsdCents(applyPromoDiscountCents(biz5Year.totalCents, promo))).toBe('$216');
    expect(formatUsdCents(applyPromoDiscountCents(biz5Year.effectiveMonthlyCents, promo))).toBe('$18');

    // Business 5 seats monthly: $19.99 base + 2*$4.99 extra = $29.97/mo -> $22.48/mo
    const biz5Month = computePlanCostCents('business', 'month', 5);
    expect(biz5Month.totalCents).toBe(2997);
    expect(applyPromoDiscountCents(biz5Month.totalCents, promo)).toBe(2248);
    expect(formatUsdCents(applyPromoDiscountCents(biz5Month.totalCents, promo))).toBe('$22.48');

    // Business 10 seats yearly: $192 base + 7*$48 extra = $528/yr ($44/mo) -> $396/yr ($33/mo)
    const biz10Year = computePlanCostCents('business', 'year', 10);
    expect(biz10Year.totalCents).toBe(52800);
    expect(applyPromoDiscountCents(biz10Year.totalCents, promo)).toBe(39600);
    expect(applyPromoDiscountCents(biz10Year.effectiveMonthlyCents, promo)).toBe(3300);
  });

  it('parses promo code and utm source from Cookie header safely including malformed cookies', () => {
    const parsed = parsePromoFromCookieHeader(
      `other=1; ${PROMO_COOKIE_NAME}=early25; ${PROMO_SOURCE_COOKIE_NAME}=LinkedIn_Organic!`
    );
    expect(parsed.promo?.code).toBe('EARLY25');
    expect(parsed.source).toBe('linkedin_organic');

    // Malformed percent-encoding in unrelated cookies must never throw
    const malformedOther = parsePromoFromCookieHeader(
      `broken=%E0%A4%A; ${PROMO_COOKIE_NAME}=EARLY25; ${PROMO_SOURCE_COOKIE_NAME}=reddit_post`
    );
    expect(malformedOther.promo?.code).toBe('EARLY25');
    expect(malformedOther.source).toBe('reddit_post');

    // Malformed percent-encoding in promo cookie itself degrades gracefully
    const malformedPromo = parsePromoFromCookieHeader(`${PROMO_COOKIE_NAME}=%E0%A4%A`);
    expect(malformedPromo.promo).toBeNull();

    const empty = parsePromoFromCookieHeader('session=abc');
    expect(empty.promo).toBeNull();
    expect(empty.source).toBeNull();

    expect(parsePromoFromCookieHeader(null)).toEqual({ promo: null, source: null });
    expect(parsePromoFromCookieHeader('')).toEqual({ promo: null, source: null });
  });

  it('sanitizes promo attribution sources against injection characters and truncates long values', () => {
    expect(sanitizePromoSource('  sellbird-email/2026 ')).toBe('sellbird-email2026');
    expect(sanitizePromoSource('<script>alert(1)</script>')).toBe('scriptalert1script');
    expect(sanitizePromoSource('a'.repeat(80))).toHaveLength(48);
    expect(sanitizePromoSource('')).toBeNull();
    expect(sanitizePromoSource(null)).toBeNull();
  });

  it('strips promo query params cleanly while preserving unrelated params and hash', () => {
    expect(
      stripPromoParamsFromUrl(
        'https://www.freeinvoice.live/pricing?plan=pro&interval=year&promo=EARLY25&coupon=LAUNCH25#plans'
      )
    ).toBe('/pricing?plan=pro&interval=year#plans');
    expect(stripPromoParamsFromUrl('https://www.freeinvoice.live/pricing?promo=EARLY25')).toBe(
      '/pricing'
    );
    expect(
      stripPromoParamsFromUrl('https://www.freeinvoice.live/pricing?code=EARLY25&discount=EARLY25')
    ).toBe('/pricing');
    expect(stripPromoParamsFromUrl('https://www.freeinvoice.live/pricing?plan=pro')).toBeNull();
  });

  describe('browser fallback & URL cleanup on clearActivePromo', () => {
    afterEach(() => {
      vi.unstubAllGlobals();
      clearActivePromo();
    });

    it('falls back to in-memory promo state when localStorage & cookies are blocked and strips URL on clear', () => {
      const replaceState = vi.fn();
      const dispatchEvent = vi.fn();
      const blockedStorage = {
        getItem: () => {
          throw new Error('SecurityError');
        },
        setItem: () => {
          throw new Error('SecurityError');
        },
        removeItem: () => {
          throw new Error('SecurityError');
        },
      };

      vi.stubGlobal('window', {
        localStorage: blockedStorage,
        location: {
          href: 'https://www.freeinvoice.live/pricing?plan=pro&promo=EARLY25',
          protocol: 'https:',
        },
        history: {
          state: { idx: 0 },
          replaceState,
        },
        dispatchEvent,
      });
      vi.stubGlobal('document', {
        get cookie() {
          return '';
        },
        set cookie(_val: string) {
          // Simulates blocked cookies in strict private mode
        },
      });

      expect(setActivePromo('EARLY25', 'linkedin')?.code).toBe('EARLY25');
      expect(getActivePromoCodeSnapshot()).toBe('EARLY25');
      expect(getActivePromoSource()).toBe('linkedin');

      clearActivePromo();
      expect(getActivePromoCodeSnapshot()).toBeNull();
      expect(getActivePromoSource()).toBeNull();
      expect(replaceState).toHaveBeenCalledWith({ idx: 0 }, '', '/pricing?plan=pro');
      expect(dispatchEvent).toHaveBeenCalledTimes(2);
    });
  });
});
