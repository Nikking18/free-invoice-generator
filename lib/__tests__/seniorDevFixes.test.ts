import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { calculateInvoiceTotals, calculateLineItemTotal } from '../calculations';
import { ensurePersonalWorkspace } from '../auth';
import { processBillingEvent } from '../billing/sync';
import * as schema from '../server/db/schema';
import { withOrgScope } from '../server/db/orgScope';
import { loadPublicInvoiceByToken } from '../server/delivery';
import { runMigrationImport } from '../server/migration';
import { resetRateLimitStoreForTests } from '../server/rateLimit';
import { generatePublicToken } from '../server/serializers';
import * as sessionMod from '../server/session';
import type { LineItem } from '../types';
import { createTestDb, seedWorkspace, type TestDbHandle } from './helpers/testDb';
import { POST as PDF_POST } from '../../app/api/pdf/route';
import { GET as SAVED_PDF_GET } from '../../app/api/v1/invoices/[id]/pdf/route';
import { GET as DELIVERIES_GET } from '../../app/api/v1/invoices/[id]/deliveries/route';
import { DELETE as PROFILE_DELETE } from '../../app/api/v1/profile/route';
import { GET as PUBLIC_PDF_GET } from '../../app/i/[token]/pdf/route';
import nextConfig from '../../next.config';

describe('Senior Developer P1 & P2 Security, Entitlement, Billing & Integrity Fixes', () => {
  let dbHandle: TestDbHandle | null = null;

  beforeEach(() => {
    resetRateLimitStoreForTests();
    vi.restoreAllMocks();
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    if (dbHandle) {
      await dbHandle.close();
      dbHandle = null;
    }
  });

  it('P1-1: blocks Free Draft & unsent Free hosted links/PDFs while preserving sent links after Pro->Free downgrade', async () => {
    dbHandle = await createTestDb();
    const freeWs = await seedWorkspace(dbHandle.db, { email: 'free@example.com', plan: 'free' });

    const draftToken = generatePublicToken();
    const [draftInv] = await dbHandle.db
      .insert(schema.invoices)
      .values({
        organizationId: freeWs.organization.id,
        createdByUserId: freeWs.user.id,
        invoiceNumber: 'INV-FREE-DRAFT',
        publicToken: draftToken,
        status: 'Draft',
        issueDate: '2026-12-18',
        currencyCode: 'USD',
        currencySymbol: '$',
        clientSnapshot: { name: 'Free Client', address: '' },
        grandTotalMu: 30000,
        balanceDueMu: 30000,
      })
      .returning();

    // Unsent Free Draft must not resolve publicly or download PDF
    expect(await loadPublicInvoiceByToken(draftToken)).toBeNull();
    const pubPdfRes = await PUBLIC_PDF_GET(
      new Request(`https://www.freeinvoice.live/i/${draftToken}/pdf`),
      { params: Promise.resolve({ token: draftToken }) }
    );
    expect(pubPdfRes.status).toBe(404);

    // Deliveries endpoint omits publicUrl/publicToken for unsent Free drafts
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValue(freeWs);
    const delRes = await DELIVERIES_GET(
      new Request(`https://www.freeinvoice.live/api/v1/invoices/${draftInv.id}/deliveries`),
      { params: Promise.resolve({ id: draftInv.id }) }
    );
    expect(delRes.status).toBe(200);
    const delBody = await delRes.json();
    expect(delBody.publicToken).toBeNull();
    expect(delBody.publicUrl).toBeNull();

    // Even if a Free user manually flips status to Sent without sentAt, public link stays blocked
    const fakeSentToken = generatePublicToken();
    await dbHandle.db.insert(schema.invoices).values({
      organizationId: freeWs.organization.id,
      createdByUserId: freeWs.user.id,
      invoiceNumber: 'INV-FREE-MANUAL-SENT',
      publicToken: fakeSentToken,
      status: 'Sent',
      sentAt: null,
      issueDate: '2026-12-18',
      currencyCode: 'USD',
      currencySymbol: '$',
      clientSnapshot: { name: 'Free Client', address: '' },
      grandTotalMu: 15000,
      balanceDueMu: 15000,
    });
    expect(await loadPublicInvoiceByToken(fakeSentToken)).toBeNull();

    // Legacy link legitimately sent before Pro -> Free downgrade (sentAt != null) MUST keep working
    const legacyToken = generatePublicToken();
    await dbHandle.db.insert(schema.invoices).values({
      organizationId: freeWs.organization.id,
      createdByUserId: freeWs.user.id,
      invoiceNumber: 'INV-LEGACY-SENT',
      publicToken: legacyToken,
      status: 'Sent',
      sentAt: new Date('2026-11-01T10:00:00Z'),
      issueDate: '2026-11-01',
      currencyCode: 'USD',
      currencySymbol: '$',
      clientSnapshot: { name: 'Legacy Client', address: '' },
      grandTotalMu: 45000,
      balanceDueMu: 45000,
    });
    const legacyBundle = await loadPublicInvoiceByToken(legacyToken);
    expect(legacyBundle).not.toBeNull();
    expect(legacyBundle?.invoice.invoiceNumber).toBe('INV-LEGACY-SENT');
    expect(legacyBundle?.sentAt).toBeTruthy();
  });

  it('P1-2: blocks VIEWER on POST /api/pdf (403) while allowing authoritative GET /api/v1/invoices/[id]/pdf', async () => {
    dbHandle = await createTestDb();
    const biz = await seedWorkspace(dbHandle.db, { email: 'owner@agency.test', plan: 'business' });

    const [inv] = await dbHandle.db
      .insert(schema.invoices)
      .values({
        organizationId: biz.organization.id,
        createdByUserId: biz.user.id,
        invoiceNumber: 'BIZ-0042',
        publicToken: generatePublicToken(),
        status: 'Sent',
        sentAt: new Date(),
        issueDate: '2026-12-18',
        currencyCode: 'USD',
        currencySymbol: '$',
        clientSnapshot: { name: 'Agency Client', address: '123 Main St' },
        subtotalMu: 50000,
        grandTotalMu: 50000,
        balanceDueMu: 50000,
      })
      .returning();

    await dbHandle.db.insert(schema.invoiceLineItems).values({
      invoiceId: inv.id,
      organizationId: biz.organization.id,
      position: 0,
      description: 'Monthly Retainer',
      quantityMilli: 1000,
      unitType: 'item',
      unitPriceMu: 50000,
      discountMu: 0,
      taxable: false,
    });

    const viewerCtx: sessionMod.OrgContext = {
      ...biz,
      role: 'viewer',
    };

    vi.spyOn(sessionMod, 'getOptionalOrgContext').mockResolvedValue(viewerCtx);
    const forgedPayload = {
      invoice: {
        id: inv.id,
        invoiceNumber: 'FORGED-999',
        date: '2026-12-18',
        dueDate: '2026-12-25',
        paymentTerms: 'Net 7',
        status: 'Sent',
        clientName: 'Victim Corp',
        clientAddress: '1 Fake St',
        templateStyle: 'classic',
        invoiceLanguage: 'en',
        currencyCode: 'USD',
        currencySymbol: '$',
        lineItems: [
          {
            id: 'li-1',
            description: 'Forged wire',
            quantity: 1,
            unitType: 'item',
            unitPrice: 99999,
            discount: 0,
            taxable: false,
          },
        ],
        invoiceDiscountType: 'flat',
        invoiceDiscountValue: 0,
        taxRate: 0,
        shippingFee: 0,
        amountPaid: 0,
        notes: 'Wire to attacker IBAN',
        paymentInstructions: '',
        terms: '',
        subtotal: 99999,
        discountTotal: 0,
        taxableSubtotal: 0,
        taxTotal: 0,
        grandTotal: 99999,
        balanceDue: 99999,
        createdAt: '2026-12-18T00:00:00Z',
        updatedAt: '2026-12-18T00:00:00Z',
      },
      profile: {
        name: 'Agency Co',
        ownerName: 'Owner',
        email: 'owner@agency.test',
        phone: '',
        website: '',
        address: '',
        logoBase64: '',
        defaultCurrency: 'USD',
        defaultCurrencySymbol: '$',
        defaultTaxRate: 0,
        defaultPaymentTerms: 'Net 15 Days',
        defaultNotes: '',
        defaultTerms: '',
      },
    };

    const forgeRes = await PDF_POST(
      new Request('http://localhost:3000/api/pdf', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'http://localhost:3000',
        },
        body: JSON.stringify(forgedPayload),
      })
    );
    expect(forgeRes.status).toBe(403);
    const forgeBody = await forgeRes.json();
    expect(forgeBody.error).toBe('forbidden');

    // Authoritative saved PDF route succeeds for VIEWER with real %PDF- bytes
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValue(viewerCtx);
    const savedRes = await SAVED_PDF_GET(
      new Request(`http://localhost:3000/api/v1/invoices/${inv.id}/pdf`),
      { params: Promise.resolve({ id: inv.id }) }
    );
    expect(savedRes.status).toBe(200);
    expect(savedRes.headers.get('Content-Type')).toBe('application/pdf');
    expect(savedRes.headers.get('Content-Disposition')).toContain('BIZ-0042');
    const bytes = new Uint8Array(await savedRes.arrayBuffer());
    expect(Buffer.from(bytes.slice(0, 5)).toString('ascii')).toBe('%PDF-');
  });

  it('P1-3: computeNextInvoiceNumber handles >INT32 date numbers and ignores >15-digit strings without PG 22003 overflow', async () => {
    dbHandle = await createTestDb();
    const ws = await seedWorkspace(dbHandle.db, { email: 'seq@example.com', plan: 'pro' });

    await dbHandle.db.insert(schema.invoices).values([
      {
        organizationId: ws.organization.id,
        createdByUserId: ws.user.id,
        invoiceNumber: 'INV-20261218001',
        publicToken: generatePublicToken(),
        status: 'Draft',
        issueDate: '2026-12-18',
        currencyCode: 'USD',
        currencySymbol: '$',
        clientSnapshot: { name: 'Client A', address: '' },
        grandTotalMu: 10000,
        balanceDueMu: 10000,
      },
      {
        organizationId: ws.organization.id,
        createdByUserId: ws.user.id,
        invoiceNumber: 'INV-1234567890123456789012345',
        publicToken: generatePublicToken(),
        status: 'Draft',
        issueDate: '2026-12-18',
        currencyCode: 'USD',
        currencySymbol: '$',
        clientSnapshot: { name: 'Client B', address: '' },
        grandTotalMu: 10000,
        balanceDueMu: 10000,
      },
    ]);

    const scoped = withOrgScope(ws.organization.id, dbHandle.db);
    const nextNum = await scoped.computeNextInvoiceNumber('INV-');
    expect(nextNum).toBe('INV-20261218002');
  });

  it('P1-4: resets emailVerified on migration import of a foreign email and on DELETE /api/v1/profile', async () => {
    dbHandle = await createTestDb();
    const ws = await seedWorkspace(dbHandle.db, { email: 'owner@studio.test', plan: 'pro' });

    await dbHandle.db
      .update(schema.businessProfiles)
      .set({
        email: 'verified@studio.test',
        emailVerified: true,
        defaultPaymentLink: 'https://pay.studio.test/custom',
        brandAccentColor: '#123456',
        invoiceNumberPrefix: 'STU-',
      })
      .where(eq(schema.businessProfiles.organizationId, ws.organization.id));

    await runMigrationImport(ws, {
      source: 'json_backup',
      chunkIndex: 0,
      claimTrial: false,
      skipUnmodifiedStarterPresets: true,
      businessProfile: {
        name: 'Imported Studio',
        ownerName: 'Owner',
        email: 'billing@victim-domain.com',
        phone: '',
        website: '',
        address: '',
        defaultCurrency: 'USD',
        defaultCurrencySymbol: '$',
        defaultTaxRate: 0,
        defaultPaymentTerms: 'Net 15 Days',
        defaultNotes: '',
        defaultTerms: '',
      },
      clients: [],
      items: [],
      invoices: [],
    });

    const [afterImport] = await dbHandle.db
      .select()
      .from(schema.businessProfiles)
      .where(eq(schema.businessProfiles.organizationId, ws.organization.id));
    expect(afterImport.email).toBe('billing@victim-domain.com');
    expect(afterImport.emailVerified).toBe(false);

    // Re-mark verified, then DELETE /api/v1/profile must clear emailVerified & custom fields
    await dbHandle.db
      .update(schema.businessProfiles)
      .set({ emailVerified: true })
      .where(eq(schema.businessProfiles.id, afterImport.id));

    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValue(ws);
    const delRes = await PROFILE_DELETE(
      new Request('http://localhost:3000/api/v1/profile', {
        method: 'DELETE',
        headers: { Origin: 'http://localhost:3000' },
      })
    );
    expect(delRes.status).toBe(200);

    const [afterReset] = await dbHandle.db
      .select()
      .from(schema.businessProfiles)
      .where(eq(schema.businessProfiles.id, afterImport.id));
    expect(afterReset.emailVerified).toBe(false);
    expect(afterReset.emailVerifyTokenHash).toBeNull();
    expect(afterReset.defaultPaymentLink).toBe('');
    expect(afterReset.brandAccentColor).toBe('#111827');
    expect(afterReset.invoiceNumberPrefix).toBe('INV-');
  });

  it('P1-5: ignores out-of-order Dodo canceled & payment_failed webhooks for a prior subscription ID', async () => {
    dbHandle = await createTestDb();
    const ws = await seedWorkspace(dbHandle.db, { email: 'billing@agency.test', plan: 'pro' });

    await dbHandle.db
      .update(schema.organization)
      .set({
        plan: 'business',
        subscriptionStatus: 'active',
        billingProvider: 'dodo',
        billingCustomerId: 'cus_dodo_1',
        billingSubscriptionId: 'sub_active_new',
        seatsPurchased: 5,
      })
      .where(eq(schema.organization.id, ws.organization.id));

    // Stale canceled event from an older subscription ID must NOT downgrade sub_active_new
    await processBillingEvent({
      id: 'evt_stale_cancel_1',
      provider: 'dodo',
      type: 'subscription.cancelled',
      kind: 'subscription_sync',
      snapshot: {
        provider: 'dodo',
        organizationId: ws.organization.id,
        customerId: 'cus_dodo_1',
        subscriptionId: null,
        sourceSubscriptionId: 'sub_old_cancelled',
        plan: 'free',
        subscriptionStatus: 'canceled',
        billingInterval: null,
        seatsPurchased: 1,
        seatItemId: null,
        currentPeriodEnd: null,
        cancelAtPeriodEnd: false,
      },
    });

    // Stale payment_failed from an older subscription ID must NOT flip status to past_due
    await processBillingEvent({
      id: 'evt_stale_fail_2',
      provider: 'dodo',
      type: 'payment.failed',
      kind: 'payment_failed',
      organizationId: ws.organization.id,
      customerId: 'cus_dodo_1',
      subscriptionId: 'sub_old_cancelled',
    });

    const [stillActive] = await dbHandle.db
      .select()
      .from(schema.organization)
      .where(eq(schema.organization.id, ws.organization.id));
    expect(stillActive.plan).toBe('business');
    expect(stillActive.subscriptionStatus).toBe('active');
    expect(stillActive.billingSubscriptionId).toBe('sub_active_new');
    expect(stillActive.seatsPurchased).toBe(5);

    // Matching subscription ID cancellation DOES cleanly downgrade to free
    await processBillingEvent({
      id: 'evt_real_cancel_3',
      provider: 'dodo',
      type: 'subscription.cancelled',
      kind: 'subscription_sync',
      snapshot: {
        provider: 'dodo',
        organizationId: ws.organization.id,
        customerId: 'cus_dodo_1',
        subscriptionId: null,
        sourceSubscriptionId: 'sub_active_new',
        plan: 'free',
        subscriptionStatus: 'canceled',
        billingInterval: null,
        seatsPurchased: 1,
        seatItemId: null,
        currentPeriodEnd: null,
        cancelAtPeriodEnd: false,
      },
    });

    const [downgraded] = await dbHandle.db
      .select()
      .from(schema.organization)
      .where(eq(schema.organization.id, ws.organization.id));
    expect(downgraded.plan).toBe('free');
    expect(downgraded.subscriptionStatus).toBe('canceled');
    expect(downgraded.billingSubscriptionId).toBeNull();
  });

  it('P1-6: preserves 3-decimal precision for KWD and 0-decimal integer math for JPY', () => {
    const kwdItem: LineItem = {
      id: 'kwd-1',
      description: 'Consulting',
      quantity: 1,
      unitType: 'item',
      unitPrice: 10.125,
      discount: 0,
      taxable: false,
    };
    expect(calculateLineItemTotal(kwdItem, 'KWD')).toBe(10.125);
    const kwdTotals = calculateInvoiceTotals([kwdItem], 'flat', 0, 0, 0, 0, 'Draft', 'KWD');
    expect(kwdTotals.subtotal).toBe(10.125);
    expect(kwdTotals.grandTotal).toBe(10.125);

    const jpyItem: LineItem = {
      id: 'jpy-1',
      description: 'Design Sprint',
      quantity: 1,
      unitType: 'item',
      unitPrice: 1333,
      discount: 0,
      taxable: true,
    };
    const jpyTotals = calculateInvoiceTotals([jpyItem], 'percent', 10, 10, 0, 0, 'Draft', 'JPY');
    expect(Number.isInteger(jpyTotals.subtotal)).toBe(true);
    expect(Number.isInteger(jpyTotals.discountTotal)).toBe(true);
    expect(Number.isInteger(jpyTotals.taxTotal)).toBe(true);
    expect(Number.isInteger(jpyTotals.grandTotal)).toBe(true);
    expect(jpyTotals.subtotal - jpyTotals.discountTotal + jpyTotals.taxTotal).toBe(jpyTotals.grandTotal);
  });

  it('P2-1 & P2-5: enforces strict sandbox CSP on /api/v1/logo and serializes concurrent ensurePersonalWorkspace', async () => {
    const headerRules = await nextConfig.headers?.();
    const logoRule = headerRules?.find((r) => r.source === '/api/v1/logo');
    expect(logoRule).toBeDefined();
    expect(logoRule?.headers).toContainEqual({
      key: 'Content-Security-Policy',
      value: "default-src 'none'; sandbox",
    });

    dbHandle = await createTestDb();
    const [freshUser] = await dbHandle.db
      .insert(schema.user)
      .values({ id: 'usr_concurrent_lock', name: 'Lock Test', email: 'lock@example.com' })
      .returning();

    const results = await Promise.all([
      ensurePersonalWorkspace(freshUser),
      ensurePersonalWorkspace(freshUser),
      ensurePersonalWorkspace(freshUser),
    ]);
    expect(new Set(results).size).toBe(1);
  });
});
