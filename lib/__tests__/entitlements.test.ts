import { describe, expect, it } from 'vitest';
import { ENTITLEMENTS, getEntitlements, isProTemplate, isTemplateAllowed, resolveTemplate } from '../entitlements';

describe('entitlements', () => {
  it('guest: 2 PDFs/day, watermarked, no logo on export', () => {
    const e = getEntitlements('guest');
    expect(e.pdfLimit).toEqual({ count: 2, per: 'day' });
    expect(e.watermark).toBe(true);
    expect(e.logoOnExport).toBe(false);
  });

  it('free account: 10 PDFs/month, no watermark, no logo on export', () => {
    const e = getEntitlements('free');
    expect(e.pdfLimit).toEqual({ count: 10, per: 'month' });
    expect(e.watermark).toBe(false);
    expect(e.logoOnExport).toBe(false);
  });

  it('pro & business: unlimited, logo, email and WhatsApp', () => {
    for (const plan of ['pro', 'business'] as const) {
      const e = getEntitlements(plan);
      expect(e.pdfLimit).toBeNull();
      expect(e.watermark).toBe(false);
      expect(e.logoOnExport).toBe(true);
      expect(e.email).toBe(true);
      expect(e.whatsapp).toBe(true);
    }
    expect(ENTITLEMENTS.business.seatsIncluded).toBe(3);
  });

  it('Modern & Bold are Pro templates; the 3 existing templates stay available to everyone', () => {
    expect(isProTemplate('modern')).toBe(true);
    expect(isProTemplate('bold')).toBe(true);
    for (const style of ['classic', 'minimal', 'compact'] as const) {
      expect(isTemplateAllowed('guest', style)).toBe(true);
      expect(isTemplateAllowed('free', style)).toBe(true);
    }
    expect(isTemplateAllowed('guest', 'modern')).toBe(false);
    expect(isTemplateAllowed('pro', 'bold')).toBe(true);
  });

  it('falls back to Classic when a plan cannot use the requested template', () => {
    expect(resolveTemplate('guest', 'bold')).toBe('classic');
    expect(resolveTemplate('guest', 'minimal')).toBe('minimal');
    expect(resolveTemplate('business', 'modern')).toBe('modern');
    expect(resolveTemplate('free', undefined)).toBe('classic');
  });
});
