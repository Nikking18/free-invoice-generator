import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import * as schema from '../server/db/schema';
import { withOrgScope } from '../server/db/orgScope';
import { setBillingProviderForTests } from '../billing/dodo';
import { resetRateLimitStoreForTests } from '../server/rateLimit';
import * as sessionMod from '../server/session';
import { POST as checkoutPost } from '../../app/api/billing/checkout/route';
import { createTestDb, seedWorkspace, type TestDbHandle } from './helpers/testDb';

const REPO_ROOT = path.resolve(__dirname, '../..');

function readRepoFile(relPath: string): string {
  return readFileSync(path.join(REPO_ROOT, relPath), 'utf8');
}

const LEGAL_SLUGS = [
  'terms',
  'privacy',
  'refund-policy',
  'accessibility',
  'dpa',
  'cookies',
  'security',
  'dmca',
  'imprint',
] as const;

describe('Compliance pages, brand hygiene, and clickwrap checkout audit logging', () => {
  let handle: TestDbHandle;

  beforeAll(async () => {
    handle = await createTestDb();
  });

  beforeEach(() => {
    setBillingProviderForTests(null);
    resetRateLimitStoreForTests();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    resetRateLimitStoreForTests();
  });

  afterAll(async () => {
    setBillingProviderForTests(null);
    await handle.close();
  });

  it('keeps all 9 SaaS legal/trust pages present with revalidate = 300, v2.0 operator copy, attorney notice, and zero legacy leaks', () => {
    for (const slug of LEGAL_SLUGS) {
      const rel = `app/${slug}/page.tsx`;
      const src = readRepoFile(rel);

      expect(src, `${rel} must export revalidate = 300`).toMatch(/export const revalidate\s*=\s*300\s*;/);
      expect(src, `${rel} must name sole proprietor Nikhil Khanpara`).toContain('Nikhil Khanpara');
      expect(src, `${rel} must include v2.0 or v2.1 version date`).toMatch(
        /v2\.(?:0 — December 28|1 — December 31), 2026/
      );
      expect(src, `${rel} must include attorney review notice`).toContain(
        'have a qualified attorney review before relying on it for regulated markets'
      );
      expect(src, `${rel} must not leak Free%20Invoice`).not.toContain('Free%20Invoice');
      expect(src, `${rel} must not leak freeinvoice.live`).not.toMatch(/freeinvoice\.live/i);
      expect(src, `${rel} must not mention Stripe`).not.toMatch(/stripe/i);
      expect(src, `${rel} must not mention Google Ads`).not.toMatch(/Google Ads/i);
    }

    // Explicitly verify N/A policies were NOT created
    const appDirs = readdirSync(path.join(REPO_ROOT, 'app'));
    expect(appDirs).not.toContain('shipping');
    expect(appDirs).not.toContain('shipping-policy');
    expect(appDirs).not.toContain('marketplace');
    expect(appDirs).not.toContain('affiliate-disclosure');
  });

  it('creates all 5 internal compliance SOP docs with attorney notice and zero legacy brand leaks', () => {
    const docs = [
      'docs/compliance/DSAR_SOP.md',
      'docs/compliance/INCIDENT_RESPONSE_GUIDE.md',
      'docs/compliance/CONTENT_ASSET_CLEARANCE.md',
      'docs/compliance/MODERATION_TAKEDOWN_PLAYBOOK.md',
      'docs/compliance/POLICY_CHANGE_LOG.md',
    ];
    for (const rel of docs) {
      const src = readRepoFile(rel);
      expect(src, `${rel} must carry attorney review notice`).toContain(
        'have a qualified attorney review before relying on it for regulated markets'
      );
      expect(src, `${rel} must not leak Free%20Invoice`).not.toContain('Free%20Invoice');
      expect(src, `${rel} must not leak freeinvoice.live`).not.toMatch(/freeinvoice\.live/i);
    }
  });

  it('wires clickwrap gates into sign-up, pricing, upgrade modal, footer, and consent banner', () => {
    const termsSrc = readRepoFile('lib/terms.ts');
    expect(termsSrc).toContain("TERMS_STORAGE_KEY = 'eb_terms_accepted_v2'");
    expect(termsSrc).toContain("TERMS_VERSION = '2026-12-28-v2'");

    const signUpSrc = readRepoFile('app/sign-up/[[...sign-up]]/page.tsx');
    expect(signUpSrc).toContain('TERMS_STORAGE_KEY');
    expect(signUpSrc).toContain('TERMS_VERSION');
    expect(signUpSrc).toContain('termsAccepted');

    const pricingSrc = readRepoFile('components/PricingPageClient.tsx');
    expect(pricingSrc).toContain('acceptedTermsVersion: TERMS_VERSION');
    expect(pricingSrc).toContain("from '../lib/terms'");

    const modalSrc = readRepoFile('components/UpgradeModal.tsx');
    expect(modalSrc).toContain('acceptedTermsVersion: TERMS_VERSION');
    expect(modalSrc).toContain("from '../lib/terms'");

    const footerSrc = readRepoFile('components/SiteFooter.tsx');
    for (const href of ['/cookies', '/security', '/dmca', '/imprint']) {
      expect(footerSrc, `SiteFooter missing ${href}`).toContain(`href="${href}"`);
    }
    expect(footerSrc).toContain('Your Privacy Choices');

    const consentSrc = readRepoFile('components/ConsentBanner.tsx');
    expect(consentSrc).toContain('Your Privacy Choices');
    expect(consentSrc).toContain('do <strong>not</strong> sell or share');
  });

  it('accepts optional acceptedTermsVersion on POST /api/billing/checkout and writes billing.terms_accepted audit log only when provided', async () => {
    const ws = await seedWorkspace(handle.db, {
      email: 'clickwrap@example.com',
      plan: 'free',
    });
    const orgId = ws.organization.id;

    let sessionSeq = 0;
    setBillingProviderForTests({
      providerName: 'dodo',
      isConfigured: () => true,
      createCheckoutSession: async () => {
        sessionSeq += 1;
        return {
          url: `https://checkout.dodopayments.com/session/cks_cw_${sessionSeq}`,
          sessionId: `cks_cw_${sessionSeq}`,
        };
      },
      createPortalSession: async () => ({ url: 'https://customer.dodopayments.com/portal/1' }),
      updateSubscriptionSeats: async ({ totalSeats }) => ({
        seatsPurchased: totalSeats,
        seatItemId: null,
      }),
      cancelSubscriptionAtPeriodEnd: async () => {
        throw new Error('not called');
      },
      applySubscriptionDiscount: async () => {},
      retrieveCheckoutSession: async () => null,
      verifyAndParseWebhook: async () => ({
        id: 'evt_noop',
        provider: 'dodo',
        type: 'noop',
        kind: 'ignored',
      }),
    });

    const mockCtx = {
      user: {
        id: ws.user.id,
        email: ws.user.email,
        emailVerified: true,
        name: ws.user.name,
        image: null,
        trialClaimedAt: null,
      },
      sessionId: 'sess_clickwrap',
      organization: ws.organization,
      role: 'owner' as const,
      effectivePlan: 'free' as const,
      trial: { active: false, expired: false, daysRemaining: 0, endsAt: null },
      scoped: withOrgScope(orgId, handle.db),
    };

    // 1. Without acceptedTermsVersion -> still succeeds (backwards compatible), zero audit rows
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(mockCtx);
    const resWithout = await checkoutPost(
      new Request('http://localhost:3000/api/billing/checkout', {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
        body: JSON.stringify({ plan: 'pro', interval: 'year' }),
      })
    );
    expect(resWithout.status).toBe(200);

    let logs = await handle.db
      .select()
      .from(schema.auditLogs)
      .where(eq(schema.auditLogs.organizationId, orgId));
    expect(logs).toHaveLength(0);

    // 2. With acceptedTermsVersion -> writes billing.terms_accepted audit log
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(mockCtx);
    const resWith = await checkoutPost(
      new Request('http://localhost:3000/api/billing/checkout', {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
        body: JSON.stringify({
          plan: 'business',
          interval: 'year',
          seats: 4,
          acceptedTermsVersion: '2026-12-28-v2',
        }),
      })
    );
    expect(resWith.status).toBe(200);

    logs = await handle.db
      .select()
      .from(schema.auditLogs)
      .where(eq(schema.auditLogs.organizationId, orgId));
    expect(logs).toHaveLength(1);
    expect(logs[0].action).toBe('billing.terms_accepted');
    expect(logs[0].entityType).toBe('billing_checkout');
    expect(logs[0].entityId).toBe('cks_cw_2');
    expect(logs[0].diffJson).toMatchObject({
      termsVersion: '2026-12-28-v2',
      plan: 'business',
      interval: 'year',
      seats: 4,
    });
    expect(typeof (logs[0].diffJson as Record<string, unknown>).acceptedAt).toBe('string');
  });
});
