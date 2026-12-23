import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { POST as INVOICES_POST } from '../../app/api/v1/invoices/route';
import {
  PATCH as INVOICE_PATCH,
  PUT as INVOICE_PUT,
} from '../../app/api/v1/invoices/[id]/route';
import { POST as SEND_EMAIL_POST } from '../../app/api/v1/invoices/[id]/send-email/route';
import { POST as SHARE_EVENT_POST } from '../../app/api/v1/invoices/[id]/share-event/route';
import { POST as MIGRATION_IMPORT_POST } from '../../app/api/v1/migration/import/route';
import * as pdfRenderMod from '../pdf/render';
import * as schema from '../server/db/schema';
import * as emailMod from '../server/email';
import { resetRateLimitStoreForTests } from '../server/rateLimit';
import { applyIssuerSnapshot, buildIssuerSnapshot, serializeProfile } from '../server/serializers';
import * as sessionMod from '../server/session';
import type { OrgContext } from '../server/session';
import { createTestDb, seedWorkspace, type TestDbHandle } from './helpers/testDb';

function baseInvoiceBody(overrides: Record<string, unknown> = {}) {
  return {
    invoiceNumber: 'INV-REV-1',
    date: '2026-12-20',
    dueDate: '2027-01-04',
    status: 'Draft',
    clientName: 'Review Client',
    clientAddress: '1 Test Way',
    lineItems: [{ description: 'Work', quantity: 1, unitType: 'flat', unitPrice: 200 }],
    ...overrides,
  };
}

describe('R1a Independent Review Fixes (TDD RED -> GREEN)', () => {
  let dbHandle: TestDbHandle | null = null;

  beforeEach(() => {
    resetRateLimitStoreForTests();
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    resetRateLimitStoreForTests();
    if (dbHandle) {
      await dbHandle.close();
      dbHandle = null;
    }
  });

  it('C1: PUT blocks member payment/status bypasses, blocks editing voided invoices, preserves issued issuerSnapshot, and logs audit_logs', async () => {
    dbHandle = await createTestDb();
    const ownerCtx = await seedWorkspace(dbHandle.db, { email: 'owner@c1.test', plan: 'business' });
    const memberCtx: OrgContext = { ...ownerCtx, role: 'member' };

    await dbHandle.db
      .update(schema.businessProfiles)
      .set({
        name: 'Original Co',
        email: 'owner@c1.test',
        emailVerified: true,
        address: '10 Original Rd',
        taxId: 'ORIG-TAX',
      })
      .where(eq(schema.businessProfiles.organizationId, ownerCtx.organization.id));

    const [sentInv] = await dbHandle.db
      .insert(schema.invoices)
      .values({
        organizationId: ownerCtx.organization.id,
        createdByUserId: ownerCtx.user.id,
        invoiceNumber: 'INV-C1-SENT',
        publicToken: 'tok_c1_sent',
        status: 'Sent',
        issueDate: '2026-12-20',
        currencyCode: 'USD',
        currencySymbol: '$',
        clientSnapshot: { name: 'Client A', address: '' },
        issuerSnapshot: {
          name: 'Original Co',
          ownerName: 'Orig',
          email: 'owner@c1.test',
          phone: '',
          website: '',
          address: '10 Original Rd',
          taxId: 'ORIG-TAX',
        },
        grandTotalMu: 20000,
        balanceDueMu: 20000,
      })
      .returning();

    // Member cannot set Paid via PUT
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(memberCtx);
    expect(
      (
        await INVOICE_PUT(
          new Request(`http://localhost:3000/api/v1/invoices/${sentInv.id}`, {
            method: 'PUT',
            headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
            body: JSON.stringify(baseInvoiceBody({ invoiceNumber: 'INV-C1-SENT', status: 'Paid', amountPaid: 200 })),
          }),
          { params: Promise.resolve({ id: sentInv.id }) }
        )
      ).status
    ).toBe(403);

    // Member cannot downgrade Sent -> Draft via PUT
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(memberCtx);
    expect(
      (
        await INVOICE_PUT(
          new Request(`http://localhost:3000/api/v1/invoices/${sentInv.id}`, {
            method: 'PUT',
            headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
            body: JSON.stringify(baseInvoiceBody({ invoiceNumber: 'INV-C1-SENT', status: 'Draft' })),
          }),
          { params: Promise.resolve({ id: sentInv.id }) }
        )
      ).status
    ).toBe(403);

    // Mutate live profile, then owner PUT on Sent invoice preserves frozen issuerSnapshot & logs audit
    await dbHandle.db
      .update(schema.businessProfiles)
      .set({ name: 'Mutated Corp', address: '999 New St', taxId: 'MUTATED-TAX' })
      .where(eq(schema.businessProfiles.organizationId, ownerCtx.organization.id));

    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(ownerCtx);
    const ownerPutRes = await INVOICE_PUT(
      new Request(`http://localhost:3000/api/v1/invoices/${sentInv.id}`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
        body: JSON.stringify(baseInvoiceBody({ invoiceNumber: 'INV-C1-SENT', status: 'Sent', notes: 'Updated note' })),
      }),
      { params: Promise.resolve({ id: sentInv.id }) }
    );
    expect(ownerPutRes.status).toBe(200);

    const [reloaded] = await dbHandle.db
      .select()
      .from(schema.invoices)
      .where(eq(schema.invoices.id, sentInv.id));
    expect(reloaded.issuerSnapshot?.name).toBe('Original Co');
    expect(reloaded.issuerSnapshot?.taxId).toBe('ORIG-TAX');

    const auditRows = await dbHandle.db
      .select()
      .from(schema.auditLogs)
      .where(eq(schema.auditLogs.entityId, sentInv.id));
    expect(auditRows.some((r) => r.action === 'invoice.updated')).toBe(true);

    // Voided invoice cannot be edited via PUT even by owner
    await dbHandle.db
      .update(schema.invoices)
      .set({ voidedAt: new Date(), voidReason: 'Cancelled test', status: 'Cancelled' })
      .where(eq(schema.invoices.id, sentInv.id));

    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(ownerCtx);
    expect(
      (
        await INVOICE_PUT(
          new Request(`http://localhost:3000/api/v1/invoices/${sentInv.id}`, {
            method: 'PUT',
            headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
            body: JSON.stringify(baseInvoiceBody({ invoiceNumber: 'INV-C1-SENT', status: 'Sent' })),
          }),
          { params: Promise.resolve({ id: sentInv.id }) }
        )
      ).status
    ).toBe(409);
  });

  it('C2: PATCH blocks member from downgrading Sent -> Draft or un-cancelling Cancelled invoices', async () => {
    dbHandle = await createTestDb();
    const ownerCtx = await seedWorkspace(dbHandle.db, { email: 'owner@c2.test', plan: 'business' });
    const memberCtx: OrgContext = { ...ownerCtx, role: 'member' };

    const [sentInv] = await dbHandle.db
      .insert(schema.invoices)
      .values({
        organizationId: ownerCtx.organization.id,
        createdByUserId: ownerCtx.user.id,
        invoiceNumber: 'INV-C2-SENT',
        publicToken: 'tok_c2_sent',
        status: 'Sent',
        issueDate: '2026-12-20',
        currencyCode: 'USD',
        currencySymbol: '$',
        clientSnapshot: { name: 'Client', address: '' },
        grandTotalMu: 10000,
        balanceDueMu: 10000,
      })
      .returning();

    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(memberCtx);
    expect(
      (
        await INVOICE_PATCH(
          new Request(`http://localhost:3000/api/v1/invoices/${sentInv.id}`, {
            method: 'PATCH',
            headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
            body: JSON.stringify({ status: 'Draft' }),
          }),
          { params: Promise.resolve({ id: sentInv.id }) }
        )
      ).status
    ).toBe(403);

    const [cancelledInv] = await dbHandle.db
      .insert(schema.invoices)
      .values({
        organizationId: ownerCtx.organization.id,
        createdByUserId: ownerCtx.user.id,
        invoiceNumber: 'INV-C2-CANCEL',
        publicToken: 'tok_c2_cancel',
        status: 'Cancelled',
        issueDate: '2026-12-20',
        currencyCode: 'USD',
        currencySymbol: '$',
        clientSnapshot: { name: 'Client', address: '' },
        grandTotalMu: 10000,
        balanceDueMu: 0,
      })
      .returning();

    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(memberCtx);
    expect(
      (
        await INVOICE_PATCH(
          new Request(`http://localhost:3000/api/v1/invoices/${cancelledInv.id}`, {
            method: 'PATCH',
            headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
            body: JSON.stringify({ status: 'Sent' }),
          }),
          { params: Promise.resolve({ id: cancelledInv.id }) }
        )
      ).status
    ).toBe(403);
  });

  it('C3: POST /api/v1/invoices blocks member from creating Paid, Cancelled, or amountPaid > 0 invoices', async () => {
    dbHandle = await createTestDb();
    const ownerCtx = await seedWorkspace(dbHandle.db, { email: 'owner@c3.test', plan: 'business' });
    const memberCtx: OrgContext = { ...ownerCtx, role: 'member' };

    for (const override of [
      { invoiceNumber: 'INV-C3-1', status: 'Paid' },
      { invoiceNumber: 'INV-C3-2', status: 'Cancelled' },
      { invoiceNumber: 'INV-C3-3', status: 'Sent', amountPaid: 50 },
    ]) {
      vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(memberCtx);
      const res = await INVOICES_POST(
        new Request('http://localhost:3000/api/v1/invoices', {
          method: 'POST',
          headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
          body: JSON.stringify(baseInvoiceBody(override)),
        })
      );
      expect(res.status).toBe(403);
    }
  });

  it('C4: migration/import enforces Free brandAccentColor & invoiceNumberPrefix grandfather rule', async () => {
    dbHandle = await createTestDb();
    const freeCtx = await seedWorkspace(dbHandle.db, { email: 'free@c4.test', plan: 'free' });

    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(freeCtx);
    const res = await MIGRATION_IMPORT_POST(
      new Request('http://localhost:3000/api/v1/migration/import', {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
        body: JSON.stringify({
          source: 'json_backup',
          chunkIndex: 0,
          businessProfile: {
            name: 'Free Co',
            brandAccentColor: '#047857',
            invoiceNumberPrefix: 'FREE-',
          },
          clients: [],
          items: [],
          invoices: [],
        }),
      })
    );
    expect(res.status).toBe(200);
    const [profile] = await dbHandle.db
      .select()
      .from(schema.businessProfiles)
      .where(eq(schema.businessProfiles.organizationId, freeCtx.organization.id));
    expect(profile.brandAccentColor).toBe('#111827');
    expect(profile.invoiceNumberPrefix).toBe('INV-');
  });

  it('C6: buildIssuerSnapshot + applyIssuerSnapshot keep empty taxId blank instead of leaking mutated live profile', () => {
    const emptyTaxProfileRow = {
      id: 'prof-1',
      organizationId: 'org-1',
      name: 'Alpha Studio',
      ownerName: 'Ada',
      email: 'ada@alpha.test',
      emailVerified: true,
      emailVerifyTokenHash: null,
      emailVerifyPending: null,
      emailVerifyExpiresAt: null,
      phone: '',
      website: '',
      address: '1 Main St',
      taxId: '',
      logoStorageKey: null,
      logoContentType: null,
      logoUpdatedAt: null,
      defaultCurrency: 'USD',
      defaultCurrencySymbol: '$',
      defaultTaxRateBps: 0,
      defaultPaymentTerms: 'Net 15 Days',
      defaultNotes: '',
      defaultTerms: '',
      defaultTemplateStyle: 'classic' as const,
      defaultInvoiceLanguage: 'en',
      defaultPaymentLink: '',
      brandAccentColor: '#111827',
      invoiceNumberPrefix: 'INV-',
      isDefault: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    const snap = buildIssuerSnapshot(emptyTaxProfileRow);
    const mutatedLiveProfile = {
      ...serializeProfile(emptyTaxProfileRow),
      name: 'Renamed Beta',
      phone: '555-9999',
      taxId: 'NEW-VAT-999',
    };
    const merged = applyIssuerSnapshot(mutatedLiveProfile, snap);
    expect(merged.name).toBe('Alpha Studio');
    expect(merged.phone).toBe('');
    expect(merged.taxId).toBe('');
  });

  it('I1: send-email and share-event reject voided invoices with 409', async () => {
    dbHandle = await createTestDb();
    const proCtx = await seedWorkspace(dbHandle.db, { email: 'owner@i1.test', plan: 'pro' });
    await dbHandle.db
      .update(schema.businessProfiles)
      .set({ email: 'owner@i1.test', emailVerified: true })
      .where(eq(schema.businessProfiles.organizationId, proCtx.organization.id));

    const [voidedInv] = await dbHandle.db
      .insert(schema.invoices)
      .values({
        organizationId: proCtx.organization.id,
        createdByUserId: proCtx.user.id,
        invoiceNumber: 'INV-VOID-SEND',
        publicToken: 'tok_void_send',
        status: 'Cancelled',
        voidedAt: new Date(),
        voidReason: 'Mistake',
        issueDate: '2026-12-20',
        currencyCode: 'USD',
        currencySymbol: '$',
        clientSnapshot: { name: 'Client', address: '' },
        grandTotalMu: 10000,
        balanceDueMu: 0,
      })
      .returning();

    vi.spyOn(pdfRenderMod, 'renderInvoicePdf').mockResolvedValue(Buffer.from('%PDF-1.4'));
    vi.spyOn(emailMod, 'sendInvoiceEmail').mockResolvedValue({ id: 'msg_should_not_send' });

    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(proCtx);
    expect(
      (
        await SEND_EMAIL_POST(
          new Request(`http://localhost:3000/api/v1/invoices/${voidedInv.id}/send-email`, {
            method: 'POST',
            headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
            body: JSON.stringify({ to: 'client@example.com' }),
          }),
          { params: Promise.resolve({ id: voidedInv.id }) }
        )
      ).status
    ).toBe(409);

    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(proCtx);
    expect(
      (
        await SHARE_EVENT_POST(
          new Request(`http://localhost:3000/api/v1/invoices/${voidedInv.id}/share-event`, {
            method: 'POST',
            headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
            body: JSON.stringify({ channel: 'whatsapp' }),
          }),
          { params: Promise.resolve({ id: voidedInv.id }) }
        )
      ).status
    ).toBe(409);
  });
});
