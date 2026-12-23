import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { POST as BILLING_SYNC_POST } from '../../app/api/billing/sync/route';
import { POST as BILLING_WEBHOOK_POST } from '../../app/api/billing/webhook/route';
import { POST as RESEND_WEBHOOK_POST } from '../../app/api/webhooks/resend/route';
import {
  DELETE as INVOICE_DELETE,
  PATCH as INVOICE_PATCH,
} from '../../app/api/v1/invoices/[id]/route';
import { POST as SEND_EMAIL_POST } from '../../app/api/v1/invoices/[id]/send-email/route';
import { PUT as PROFILE_PUT } from '../../app/api/v1/profile/route';
import * as pdfRenderMod from '../pdf/render';
import * as schema from '../server/db/schema';
import * as emailMod from '../server/email';
import { ApiError, assertSameOrigin } from '../server/http';
import { resetRateLimitStoreForTests } from '../server/rateLimit';
import * as sessionMod from '../server/session';
import type { OrgContext, OrgRole } from '../server/session';
import { createTestDb, seedWorkspace, type TestDbHandle } from './helpers/testDb';

describe('R1a Security Findings (TDD RED -> GREEN)', () => {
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

  it('F1: rejects admin role on POST /api/billing/sync (owner-only)', async () => {
    dbHandle = await createTestDb();
    const ownerCtx = await seedWorkspace(dbHandle.db, { email: 'owner@f1.test', plan: 'pro' });
    const adminCtx: OrgContext = { ...ownerCtx, role: 'admin' as OrgRole };

    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(adminCtx);
    const res = await BILLING_SYNC_POST(
      new Request('http://localhost:3000/api/billing/sync', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: 'http://localhost:3000',
        },
        body: JSON.stringify({ sessionId: 'cs_test_admin_blocked' }),
      })
    );
    expect(res.status).toBe(403);
  });

  it('F2a: blocks hard-DELETE of issued (non-Draft) invoices with 409', async () => {
    dbHandle = await createTestDb();
    const ownerCtx = await seedWorkspace(dbHandle.db, { email: 'owner@f2a.test', plan: 'pro' });

    const [sentInv] = await dbHandle.db
      .insert(schema.invoices)
      .values({
        organizationId: ownerCtx.organization.id,
        createdByUserId: ownerCtx.user.id,
        invoiceNumber: 'INV-SENT-1',
        publicToken: 'tok_r1a_sent_1',
        status: 'Sent',
        issueDate: '2026-12-20',
        currencyCode: 'USD',
        currencySymbol: '$',
        clientSnapshot: { name: 'Acme Client', address: '' },
        grandTotalMu: 15000,
        balanceDueMu: 15000,
      })
      .returning();

    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(ownerCtx);
    const res = await INVOICE_DELETE(
      new Request(`http://localhost:3000/api/v1/invoices/${sentInv.id}`, {
        method: 'DELETE',
        headers: { origin: 'http://localhost:3000' },
      }),
      { params: Promise.resolve({ id: sentInv.id }) }
    );
    expect(res.status).toBe(409);
  });

  it('F2b: blocks member from hard-deleting another user Draft invoice', async () => {
    dbHandle = await createTestDb();
    const ownerCtx = await seedWorkspace(dbHandle.db, { email: 'owner@f2b.test', plan: 'business' });
    const [otherUser] = await dbHandle.db
      .insert(schema.user)
      .values({
        id: 'usr_member_f2b',
        email: 'member@f2b.test',
        name: 'Member User',
        emailVerified: true,
      })
      .returning();
    await dbHandle.db.insert(schema.member).values({
      id: 'mem_member_f2b',
      organizationId: ownerCtx.organization.id,
      userId: otherUser.id,
      role: 'member',
    });

    const [ownersDraft] = await dbHandle.db
      .insert(schema.invoices)
      .values({
        organizationId: ownerCtx.organization.id,
        createdByUserId: ownerCtx.user.id,
        invoiceNumber: 'INV-DRAFT-OWNER',
        publicToken: 'tok_r1a_draft_owner',
        status: 'Draft',
        issueDate: '2026-12-20',
        currencyCode: 'USD',
        currencySymbol: '$',
        clientSnapshot: { name: 'Draft Client', address: '' },
        grandTotalMu: 5000,
        balanceDueMu: 5000,
      })
      .returning();

    const memberCtx: OrgContext = {
      ...ownerCtx,
      user: { ...ownerCtx.user, id: otherUser.id, email: otherUser.email, name: otherUser.name },
      role: 'member',
    };
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(memberCtx);
    const res = await INVOICE_DELETE(
      new Request(`http://localhost:3000/api/v1/invoices/${ownersDraft.id}`, {
        method: 'DELETE',
        headers: { origin: 'http://localhost:3000' },
      }),
      { params: Promise.resolve({ id: ownersDraft.id }) }
    );
    expect(res.status).toBe(403);
  });

  it('F2c: blocks member from marking invoice Paid or editing amountPaid', async () => {
    dbHandle = await createTestDb();
    const ownerCtx = await seedWorkspace(dbHandle.db, { email: 'owner@f2c.test', plan: 'business' });
    const [inv] = await dbHandle.db
      .insert(schema.invoices)
      .values({
        organizationId: ownerCtx.organization.id,
        createdByUserId: ownerCtx.user.id,
        invoiceNumber: 'INV-PAY-1',
        publicToken: 'tok_r1a_pay_1',
        status: 'Sent',
        issueDate: '2026-12-20',
        currencyCode: 'USD',
        currencySymbol: '$',
        clientSnapshot: { name: 'Pay Client', address: '' },
        grandTotalMu: 20000,
        balanceDueMu: 20000,
      })
      .returning();

    const memberCtx: OrgContext = { ...ownerCtx, role: 'member' };
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(memberCtx);
    const paidRes = await INVOICE_PATCH(
      new Request(`http://localhost:3000/api/v1/invoices/${inv.id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
        body: JSON.stringify({ status: 'Paid' }),
      }),
      { params: Promise.resolve({ id: inv.id }) }
    );
    expect(paidRes.status).toBe(403);

    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(memberCtx);
    const amtRes = await INVOICE_PATCH(
      new Request(`http://localhost:3000/api/v1/invoices/${inv.id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
        body: JSON.stringify({ amountPaid: 100 }),
      }),
      { params: Promise.resolve({ id: inv.id }) }
    );
    expect(amtRes.status).toBe(403);
  });

  it('F2d: auto-flips invoice status to Paid when amountPaid >= grandTotal via PATCH', async () => {
    dbHandle = await createTestDb();
    const ownerCtx = await seedWorkspace(dbHandle.db, { email: 'owner@f2d.test', plan: 'pro' });
    const [inv] = await dbHandle.db
      .insert(schema.invoices)
      .values({
        organizationId: ownerCtx.organization.id,
        createdByUserId: ownerCtx.user.id,
        invoiceNumber: 'INV-AUTO-PAID',
        publicToken: 'tok_r1a_auto_paid',
        status: 'Sent',
        issueDate: '2026-12-20',
        currencyCode: 'USD',
        currencySymbol: '$',
        clientSnapshot: { name: 'Client', address: '' },
        grandTotalMu: 10000,
        balanceDueMu: 10000,
      })
      .returning();

    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(ownerCtx);
    const res = await INVOICE_PATCH(
      new Request(`http://localhost:3000/api/v1/invoices/${inv.id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
        body: JSON.stringify({ amountPaid: 100 }),
      }),
      { params: Promise.resolve({ id: inv.id }) }
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.invoice.status).toBe('Paid');
    expect(body.invoice.balanceDue).toBe(0);
  });

  it('F3: blocks new Free edits to brandAccentColor / invoiceNumberPrefix while grandfathering existing saved values', async () => {
    dbHandle = await createTestDb();
    const freeCtx = await seedWorkspace(dbHandle.db, { email: 'free@f3.test', plan: 'free' });

    // Free org at defaults tries to change accent color -> 403
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(freeCtx);
    const blockColorRes = await PROFILE_PUT(
      new Request('http://localhost:3000/api/v1/profile', {
        method: 'PUT',
        headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
        body: JSON.stringify({
          name: 'Free Studio',
          brandAccentColor: '#047857',
          invoiceNumberPrefix: 'INV-',
        }),
      })
    );
    expect(blockColorRes.status).toBe(403);
    expect((await blockColorRes.json()).error).toBe('plan_required');

    // Free org at defaults tries to change prefix -> 403
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(freeCtx);
    const blockPrefixRes = await PROFILE_PUT(
      new Request('http://localhost:3000/api/v1/profile', {
        method: 'PUT',
        headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
        body: JSON.stringify({
          name: 'Free Studio',
          brandAccentColor: '#111827',
          invoiceNumberPrefix: 'ACME-',
        }),
      })
    );
    expect(blockPrefixRes.status).toBe(403);

    // Simulate pre-existing grandfathered Free org values
    await dbHandle.db
      .update(schema.businessProfiles)
      .set({
        brandAccentColor: '#047857',
        invoiceNumberPrefix: 'LEG-',
      })
      .where(eq(schema.businessProfiles.organizationId, freeCtx.organization.id));

    // Saving profile while keeping grandfathered values unchanged -> 200
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(freeCtx);
    const keepGrandfatheredRes = await PROFILE_PUT(
      new Request('http://localhost:3000/api/v1/profile', {
        method: 'PUT',
        headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
        body: JSON.stringify({
          name: 'Free Studio Updated',
          brandAccentColor: '#047857',
          invoiceNumberPrefix: 'LEG-',
        }),
      })
    );
    expect(keepGrandfatheredRes.status).toBe(200);

    // Changing grandfathered prefix to a DIFFERENT custom prefix -> 403
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(freeCtx);
    const changeGrandfatheredRes = await PROFILE_PUT(
      new Request('http://localhost:3000/api/v1/profile', {
        method: 'PUT',
        headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
        body: JSON.stringify({
          name: 'Free Studio Updated',
          brandAccentColor: '#047857',
          invoiceNumberPrefix: 'NEW-',
        }),
      })
    );
    expect(changeGrandfatheredRes.status).toBe(403);

    // Resetting grandfathered values back to defaults -> 200
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(freeCtx);
    const resetRes = await PROFILE_PUT(
      new Request('http://localhost:3000/api/v1/profile', {
        method: 'PUT',
        headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
        body: JSON.stringify({
          name: 'Free Studio Updated',
          brandAccentColor: '#111827',
          invoiceNumberPrefix: 'INV-',
        }),
      })
    );
    expect(resetRes.status).toBe(200);
  });

  it('F4: renders send-email PDF using frozen issuerSnapshot instead of mutated live profile', async () => {
    dbHandle = await createTestDb();
    const proCtx = await seedWorkspace(dbHandle.db, { email: 'owner@f4.test', plan: 'pro' });

    await dbHandle.db
      .update(schema.businessProfiles)
      .set({
        name: 'Renamed Corp LLC',
        ownerName: 'New Owner',
        email: 'owner@f4.test',
        emailVerified: true,
        address: '999 New Ave',
        taxId: 'TAX-NEW-999',
      })
      .where(eq(schema.businessProfiles.organizationId, proCtx.organization.id));

    const [inv] = await dbHandle.db
      .insert(schema.invoices)
      .values({
        organizationId: proCtx.organization.id,
        createdByUserId: proCtx.user.id,
        invoiceNumber: 'INV-SNAP-1',
        publicToken: 'tok_r1a_snap_1',
        status: 'Draft',
        issueDate: '2026-12-20',
        currencyCode: 'USD',
        currencySymbol: '$',
        clientSnapshot: { name: 'Client Co', address: '1 Client Way' },
        issuerSnapshot: {
          name: 'Original Studio LLC',
          ownerName: 'Orig Owner',
          email: 'owner@f4.test',
          phone: '555-0100',
          website: 'https://orig.test',
          address: '100 Old St',
          taxId: 'TAX-ORIG-111',
        },
        grandTotalMu: 10000,
        balanceDueMu: 10000,
      })
      .returning();

    const pdfSpy = vi
      .spyOn(pdfRenderMod, 'renderInvoicePdf')
      .mockResolvedValue(Buffer.from('%PDF-1.4'));
    vi.spyOn(emailMod, 'sendInvoiceEmail').mockResolvedValue({ id: 'msg_r1a_1' });
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(proCtx);

    const res = await SEND_EMAIL_POST(
      new Request(`http://localhost:3000/api/v1/invoices/${inv.id}/send-email`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
        body: JSON.stringify({ to: 'client@example.com' }),
      }),
      { params: Promise.resolve({ id: inv.id }) }
    );
    expect(res.status).toBe(200);
    expect(pdfSpy).toHaveBeenCalledTimes(1);
    const passedProfile = pdfSpy.mock.calls[0][1];
    expect(passedProfile.name).toBe('Original Studio LLC');
    expect(passedProfile.address).toBe('100 Old St');
    expect(passedProfile.taxId).toBe('TAX-ORIG-111');
  });

  it('F5: assertSameOrigin rejects mutating requests missing both Origin and Sec-Fetch-Site', () => {
    expect(() =>
      assertSameOrigin(
        new Request('https://www.freeinvoice.live/api/v1/clients', {
          method: 'POST',
        })
      )
    ).toThrowError(ApiError);
  });

  it('F5b: non-browser signed webhook routes remain exempt from Origin/Sec-Fetch-Site checks', async () => {
    const dodoRes = await BILLING_WEBHOOK_POST(
      new Request('https://www.freeinvoice.live/api/billing/webhook', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{}',
      })
    );
    expect(dodoRes.status).toBe(400);
    expect((await dodoRes.json()).error).toBe('missing_signature');

    const resendRes = await RESEND_WEBHOOK_POST(
      new Request('https://www.freeinvoice.live/api/webhooks/resend', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{}',
      })
    );
    expect(resendRes.status).not.toBe(403);
    expect((await resendRes.json()).message).not.toBe('Cross-origin request blocked.');
  });
});
