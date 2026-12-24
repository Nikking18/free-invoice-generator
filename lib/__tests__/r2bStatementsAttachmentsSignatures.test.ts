import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { eq } from 'drizzle-orm';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { POST as APPROVE_POST } from '../../app/api/i/[token]/approve/route';
import { GET as PUBLIC_ATTACHMENT_GET } from '../../app/api/i/[token]/attachments/[attachmentId]/route';
import { POST as STATEMENT_CHECKOUT_POST } from '../../app/api/s/[token]/checkout/route';
import {
  DELETE as CLIENT_STATEMENT_DELETE,
  GET as CLIENT_STATEMENT_GET,
  POST as CLIENT_STATEMENT_POST,
} from '../../app/api/v1/clients/[id]/statement/route';
import {
  DELETE as INVOICE_DELETE,
  GET as INVOICE_GET,
  PUT as INVOICE_PUT,
} from '../../app/api/v1/invoices/[id]/route';
import {
  GET as ATTACHMENTS_GET,
  POST as ATTACHMENTS_POST,
} from '../../app/api/v1/invoices/[id]/attachments/route';
import {
  DELETE as ATTACHMENT_DELETE,
  GET as ATTACHMENT_GET,
} from '../../app/api/v1/invoices/[id]/attachments/[attachmentId]/route';
import { POST as CONVERT_POST } from '../../app/api/v1/invoices/[id]/convert/route';
import { GET as STATEMENT_PDF_GET } from '../../app/s/[token]/pdf/route';
import PublicStatementPage from '../../app/s/[token]/page';
import { ClassicTemplate } from '../../components/templates/ClassicTemplate';
import { calculateInvoiceTotals } from '../calculations';
import { createBlankInvoice } from '../invoiceDefaults';
import { policyFor, renderInvoicePdf } from '../pdf/render';
import * as schema from '../server/db/schema';
import { loadPublicInvoiceByToken } from '../server/delivery';
import { resetRateLimitStoreForTests } from '../server/rateLimit';
import * as sessionMod from '../server/session';
import {
  LocalDevObjectStorage,
  setObjectStorageForTests,
} from '../server/storage';
import { setStripeFetchForTests } from '../server/stripeConnect';
import { DEFAULT_BUSINESS_PROFILE } from '../storage';
import { createTestDb, seedWorkspace, type TestDbHandle } from './helpers/testDb';

function jsonReq(url: string, method: string, body?: unknown) {
  return new Request(url, {
    method,
    headers: {
      origin: 'http://localhost:3000',
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

function uploadReq(
  url: string,
  file: File,
  extraHeaders?: Record<string, string>
): Request {
  const form = new FormData();
  form.append('file', file);
  return new Request(url, {
    method: 'POST',
    headers: {
      origin: 'http://localhost:3000',
      ...(extraHeaders ?? {}),
    },
    body: form,
  });
}

describe('R2b Milestone 4: Payable Client Statements, Attachments & Estimate E-Signatures', () => {
  let dbHandle: TestDbHandle | null = null;
  const tempDirs: string[] = [];
  const origStripeKey = process.env.STRIPE_SECRET_KEY;
  const origStripeWebhook = process.env.STRIPE_WEBHOOK_SECRET;

  beforeEach(async () => {
    resetRateLimitStoreForTests();
    setStripeFetchForTests(null);
    delete process.env.STRIPE_SECRET_KEY;
    delete process.env.STRIPE_WEBHOOK_SECRET;
    const dir = await mkdtemp(path.join(os.tmpdir(), 'fig-r2b-test-'));
    tempDirs.push(dir);
    setObjectStorageForTests(new LocalDevObjectStorage(dir));
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    setStripeFetchForTests(null);
    setObjectStorageForTests(null);
    resetRateLimitStoreForTests();
    if (origStripeKey === undefined) delete process.env.STRIPE_SECRET_KEY;
    else process.env.STRIPE_SECRET_KEY = origStripeKey;
    if (origStripeWebhook === undefined) delete process.env.STRIPE_WEBHOOK_SECRET;
    else process.env.STRIPE_WEBHOOK_SECRET = origStripeWebhook;
    if (dbHandle) {
      await dbHandle.close();
      dbHandle = null;
    }
    while (tempDirs.length > 0) {
      await rm(tempDirs.pop()!, { recursive: true, force: true });
    }
  });

  // =========================================================================
  // 1. Payable Client Statements
  // =========================================================================
  it('generates/rotates/revokes statementToken, aggregates open/partial invoices by currency (excluding drafts/voids/estimates), renders $0.00 & PDF bytes, and creates multi-invoice checkout', async () => {
    dbHandle = await createTestDb();
    process.env.STRIPE_SECRET_KEY = 'sk_test_stmt_123';
    process.env.STRIPE_WEBHOOK_SECRET = 'whsec_test_stmt_123';

    const org = await seedWorkspace(dbHandle.db, { email: 'stmt@test.local', plan: 'pro' });
    await dbHandle.db
      .update(schema.organization)
      .set({
        stripeConnectAccountId: 'acct_stmt_1',
        stripeConnectChargesEnabled: true,
      })
      .where(eq(schema.organization.id, org.organization.id));

    const [client] = await dbHandle.db
      .insert(schema.clients)
      .values({
        organizationId: org.organization.id,
        name: 'Statement Corp',
        email: 'ap@statement.test',
      })
      .returning();

    const [emptyClient] = await dbHandle.db
      .insert(schema.clients)
      .values({
        organizationId: org.organization.id,
        name: 'Zero Balance Client',
        email: 'zero@statement.test',
      })
      .returning();

    const [usdOpen, usdPartial, cadOpen] = await dbHandle.db
      .insert(schema.invoices)
      .values([
        {
          organizationId: org.organization.id,
          clientId: client.id,
          invoiceNumber: 'INV-STMT-1',
          publicToken: 'tok_stmt_1_abcdefghij',
          status: 'Sent',
          sentAt: new Date(),
          issueDate: '2026-12-10',
          dueDate: '2026-12-25',
          currencyCode: 'USD',
          currencySymbol: '$',
          clientSnapshot: { name: 'Statement Corp', address: '' },
          grandTotalMu: 10000,
          amountPaidMu: 0,
          balanceDueMu: 10000,
        },
        {
          organizationId: org.organization.id,
          clientId: client.id,
          invoiceNumber: 'INV-STMT-2',
          publicToken: 'tok_stmt_2_abcdefghij',
          status: 'Overdue',
          sentAt: new Date(),
          issueDate: '2026-12-01',
          dueDate: '2026-12-15',
          currencyCode: 'USD',
          currencySymbol: '$',
          clientSnapshot: { name: 'Statement Corp', address: '' },
          grandTotalMu: 20000,
          amountPaidMu: 5000,
          balanceDueMu: 15000,
        },
        {
          organizationId: org.organization.id,
          clientId: client.id,
          invoiceNumber: 'INV-STMT-CAD',
          publicToken: 'tok_stmt_cad_abcdefgh',
          status: 'Sent',
          sentAt: new Date(),
          issueDate: '2026-12-12',
          currencyCode: 'CAD',
          currencySymbol: 'CA$',
          clientSnapshot: { name: 'Statement Corp', address: '' },
          grandTotalMu: 30000,
          balanceDueMu: 30000,
          paymentLink: 'https://pay.example.com/cad',
        },
        // Excluded: Draft, Voided, Cancelled, Quote, Estimate, Paid
        {
          organizationId: org.organization.id,
          clientId: client.id,
          invoiceNumber: 'INV-DRAFT-SKIP',
          publicToken: 'tok_stmt_draft_abcdef',
          status: 'Draft',
          issueDate: '2026-12-12',
          currencyCode: 'USD',
          currencySymbol: '$',
          clientSnapshot: { name: 'Statement Corp', address: '' },
          grandTotalMu: 99900,
          balanceDueMu: 99900,
        },
        {
          organizationId: org.organization.id,
          clientId: client.id,
          invoiceNumber: 'INV-VOID-SKIP',
          publicToken: 'tok_stmt_void_abcdefg',
          status: 'Cancelled',
          voidedAt: new Date(),
          issueDate: '2026-12-12',
          currencyCode: 'USD',
          currencySymbol: '$',
          clientSnapshot: { name: 'Statement Corp', address: '' },
          grandTotalMu: 88800,
          balanceDueMu: 88800,
        },
        {
          organizationId: org.organization.id,
          clientId: client.id,
          invoiceNumber: 'EST-SKIP',
          publicToken: 'tok_stmt_est_abcdefgh',
          status: 'Sent',
          sentAt: new Date(),
          issueDate: '2026-12-12',
          currencyCode: 'USD',
          currencySymbol: '$',
          clientSnapshot: { name: 'Statement Corp', address: '' },
          issuerSnapshot: {
            name: '',
            ownerName: '',
            email: '',
            phone: '',
            website: '',
            address: '',
            documentType: 'estimate',
          },
          grandTotalMu: 77700,
          balanceDueMu: 77700,
        },
      ])
      .returning();

    // Generate statementToken
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(org);
    const genRes = await CLIENT_STATEMENT_POST(
      jsonReq(`http://localhost:3000/api/v1/clients/${client.id}/statement`, 'POST', {}),
      { params: Promise.resolve({ id: client.id }) }
    );
    expect(genRes.status).toBe(200);
    const { statementToken: tok1, publicUrl } = await genRes.json();
    expect(tok1.length).toBeGreaterThanOrEqual(16);
    expect(publicUrl).toContain(`/s/${tok1}`);

    // GET statement returns openInvoices (only the 3 open/partial issued invoices) + openBalanceByCurrency
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(org);
    const getStmt = await (
      await CLIENT_STATEMENT_GET(
        new Request(`http://localhost:3000/api/v1/clients/${client.id}/statement`),
        { params: Promise.resolve({ id: client.id }) }
      )
    ).json();
    expect(getStmt.openInvoices.map((i: { id: string }) => i.id)).toEqual([
      usdPartial.id,
      usdOpen.id,
      cadOpen.id,
    ]);
    expect(getStmt.openBalanceByCurrency.USD.balanceDueMu).toBe(25000);
    expect(getStmt.openBalanceByCurrency.CAD.balanceDueMu).toBe(30000);

    // Public statement page HTML renders currency cards and Pay buttons
    const pageHtml = renderToStaticMarkup(
      await PublicStatementPage({ params: Promise.resolve({ token: tok1 }) })
    );
    expect(pageHtml).toContain('Statement Corp');
    expect(pageHtml).toContain('INV-STMT-1');
    expect(pageHtml).toContain('INV-STMT-2');
    expect(pageHtml).toContain('INV-STMT-CAD');
    expect(pageHtml).not.toContain('INV-DRAFT-SKIP');
    expect(pageHtml).not.toContain('INV-VOID-SKIP');
    expect(pageHtml).not.toContain('EST-SKIP');
    expect(pageHtml).toContain('Pay Full USD Balance');
    expect(pageHtml).toContain('Pay Full CAD Balance');

    // Public statement PDF returns valid %PDF- bytes
    const pdfRes = await STATEMENT_PDF_GET(
      new Request(`http://localhost:3000/s/${tok1}/pdf`),
      { params: Promise.resolve({ token: tok1 }) }
    );
    expect(pdfRes.status).toBe(200);
    expect(pdfRes.headers.get('content-type')).toBe('application/pdf');
    expect(pdfRes.headers.get('x-robots-tag')).toBe('noindex, nofollow');
    const pdfBytes = Buffer.from(await pdfRes.arrayBuffer());
    expect(pdfBytes.subarray(0, 5).toString()).toBe('%PDF-');

    // Statement checkout creates multi-invoice Stripe Connect Checkout Session (0% fee, no application_fee_amount)
    const capturedBodies: string[] = [];
    setStripeFetchForTests(async (_url, init) => {
      const body = typeof init?.body === 'string' ? init.body : '';
      capturedBodies.push(body);
      return new Response(
        JSON.stringify({ id: 'cs_stmt_usd', url: 'https://checkout.stripe.com/c/pay/cs_stmt_usd' }),
        { status: 200 }
      );
    });
    const chkRes = await STATEMENT_CHECKOUT_POST(
      jsonReq(`http://localhost:3000/api/s/${tok1}/checkout`, 'POST', { currencyCode: 'USD' }),
      { params: Promise.resolve({ token: tok1 }) }
    );
    expect(chkRes.status).toBe(200);
    expect(await chkRes.json()).toMatchObject({
      provider: 'stripe_connect',
      feePercent: 0,
      sessionId: 'cs_stmt_usd',
    });
    const chkParams = new URLSearchParams(capturedBodies[0]);
    expect(chkParams.get('line_items[0][price_data][unit_amount]')).toBe('25000');
    expect(chkParams.get('metadata[invoiceIdsCsv]')?.split(',').sort()).toEqual(
      [usdOpen.id, usdPartial.id].sort()
    );
    expect(capturedBodies[0]).not.toContain('application_fee_amount');

    // BYO fallback when provider='byo_link' for single invoice with paymentLink
    const byoStmtRes = await STATEMENT_CHECKOUT_POST(
      jsonReq(`http://localhost:3000/api/s/${tok1}/checkout`, 'POST', {
        invoiceId: cadOpen.id,
        provider: 'byo_link',
      }),
      { params: Promise.resolve({ token: tok1 }) }
    );
    expect(byoStmtRes.status).toBe(200);
    expect(await byoStmtRes.json()).toMatchObject({
      provider: 'byo_link',
      url: 'https://pay.example.com/cad',
      feePercent: 0,
    });

    // Rotate token -> old token returns 404
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(org);
    const rotRes = await CLIENT_STATEMENT_POST(
      jsonReq(`http://localhost:3000/api/v1/clients/${client.id}/statement`, 'POST', {
        rotate: true,
      }),
      { params: Promise.resolve({ id: client.id }) }
    );
    const { statementToken: tok2 } = await rotRes.json();
    expect(tok2).not.toBe(tok1);
    const oldPdfRes = await STATEMENT_PDF_GET(
      new Request(`http://localhost:3000/s/${tok1}/pdf`),
      { params: Promise.resolve({ token: tok1 }) }
    );
    expect(oldPdfRes.status).toBe(404);

    // Revoke token -> 404 on tok2
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(org);
    const delRes = await CLIENT_STATEMENT_DELETE(
      jsonReq(`http://localhost:3000/api/v1/clients/${client.id}/statement`, 'DELETE'),
      { params: Promise.resolve({ id: client.id }) }
    );
    expect(delRes.status).toBe(200);
    const revokedPdf = await STATEMENT_PDF_GET(
      new Request(`http://localhost:3000/s/${tok2}/pdf`),
      { params: Promise.resolve({ token: tok2 }) }
    );
    expect(revokedPdf.status).toBe(404);

    // Zero open balance renders $0.00 and valid PDF
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(org);
    const emptyGen = await (
      await CLIENT_STATEMENT_POST(
        jsonReq(`http://localhost:3000/api/v1/clients/${emptyClient.id}/statement`, 'POST', {}),
        { params: Promise.resolve({ id: emptyClient.id }) }
      )
    ).json();
    const zeroHtml = renderToStaticMarkup(
      await PublicStatementPage({ params: Promise.resolve({ token: emptyGen.statementToken }) })
    );
    expect(zeroHtml).toContain('$0.00');
    expect(zeroHtml).toContain('No open invoices due');

    const zeroPdf = await STATEMENT_PDF_GET(
      new Request(`http://localhost:3000/s/${emptyGen.statementToken}/pdf`),
      { params: Promise.resolve({ token: emptyGen.statementToken }) }
    );
    expect(zeroPdf.status).toBe(200);
    expect(Buffer.from(await zeroPdf.arrayBuffer()).subarray(0, 5).toString()).toBe('%PDF-');
  });

  // =========================================================================
  // 2. Invoice File Attachments
  // =========================================================================
  it('enforces attachment magic-byte validation, 6MB Content-Length pre-check, hardened headers, cross-org isolation, max 5 limit, public invoice match, and Draft delete cleanup', async () => {
    dbHandle = await createTestDb();
    const orgA = await seedWorkspace(dbHandle.db, { email: 'att-a@test.local', plan: 'pro' });
    const orgB = await seedWorkspace(dbHandle.db, { email: 'att-b@test.local', plan: 'pro' });

    const [invA, invA2] = await dbHandle.db
      .insert(schema.invoices)
      .values([
        {
          organizationId: orgA.organization.id,
          createdByUserId: orgA.user.id,
          invoiceNumber: 'INV-ATT-1',
          publicToken: 'tok_att_1_abcdefghijkl',
          status: 'Draft',
          sentAt: new Date(),
          issueDate: '2026-12-24',
          currencyCode: 'USD',
          currencySymbol: '$',
          clientSnapshot: { name: 'Att Client', address: '' },
          grandTotalMu: 10000,
          balanceDueMu: 10000,
        },
        {
          organizationId: orgA.organization.id,
          createdByUserId: orgA.user.id,
          invoiceNumber: 'INV-ATT-2',
          publicToken: 'tok_att_2_abcdefghijkl',
          status: 'Sent',
          sentAt: new Date(),
          issueDate: '2026-12-24',
          currencyCode: 'USD',
          currencySymbol: '$',
          clientSnapshot: { name: 'Att Client 2', address: '' },
          grandTotalMu: 10000,
          balanceDueMu: 10000,
        },
      ])
      .returning();

    const validPdfBytes = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n', 'utf8');
    const validPngBytes = await sharp({
      create: { width: 10, height: 10, channels: 4, background: { r: 4, g: 120, b: 87, alpha: 1 } },
    })
      .png()
      .toBuffer();
    const validJpegBytes = await sharp({
      create: { width: 10, height: 10, channels: 3, background: { r: 15, g: 23, b: 42 } },
    })
      .jpeg()
      .toBuffer();
    const validWebpBytes = await sharp({
      create: { width: 10, height: 10, channels: 4, background: { r: 20, g: 80, b: 140, alpha: 1 } },
    })
      .webp()
      .toBuffer();

    // Rejects HTML, SVG, corrupt polyglot with 400
    for (const [label, buf, name, mime] of [
      ['html', Buffer.from('<!doctype html><html><script>alert(1)</script></html>'), 'evil.pdf', 'application/pdf'],
      ['svg', Buffer.from('<?xml version="1.0"?><svg onload="alert(1)"></svg>'), 'icon.png', 'image/png'],
      ['polyglot', Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00]), 'bad.png', 'image/png'],
    ] as const) {
      vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(orgA);
      const res = await ATTACHMENTS_POST(
        uploadReq(
          `http://localhost:3000/api/v1/invoices/${invA.id}/attachments`,
          new File([new Uint8Array(buf)], name, { type: mime })
        ),
        { params: Promise.resolve({ id: invA.id }) }
      );
      expect(res.status, label).toBe(400);
    }

    // Content-Length > 6_000_000 rejected 413
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(orgA);
    const tooBigRes = await ATTACHMENTS_POST(
      uploadReq(
        `http://localhost:3000/api/v1/invoices/${invA.id}/attachments`,
        new File([new Uint8Array(validPdfBytes)], 'big.pdf', { type: 'application/pdf' }),
        { 'content-length': '6000001' }
      ),
      { params: Promise.resolve({ id: invA.id }) }
    );
    expect(tooBigRes.status).toBe(413);

    // Upload PDF (with header-injection attempt in filename), PNG, JPEG, WebP, and 5th PDF
    const uploadedIds: string[] = [];
    const uploadedStorageKeys: string[] = [];

    for (const [name, buf, mime] of [
      ['scope"\r\n;evil.pdf', validPdfBytes, 'application/pdf'],
      ['photo.png', validPngBytes, 'image/png'],
      ['site.jpg', validJpegBytes, 'image/jpeg'],
      ['scan.webp', validWebpBytes, 'image/webp'],
      ['addendum.pdf', validPdfBytes, 'application/pdf'],
    ] as const) {
      vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(orgA);
      const upRes = await ATTACHMENTS_POST(
        uploadReq(
          `http://localhost:3000/api/v1/invoices/${invA.id}/attachments`,
          new File([new Uint8Array(buf)], name, { type: mime })
        ),
        { params: Promise.resolve({ id: invA.id }) }
      );
      expect(upRes.status, name).toBe(201);
      const upJson = await upRes.json();
      uploadedIds.push(upJson.attachment.id);
    }

    // 6th attachment rejected with 400 max 5 limit
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(orgA);
    const sixthRes = await ATTACHMENTS_POST(
      uploadReq(
        `http://localhost:3000/api/v1/invoices/${invA.id}/attachments`,
        new File([new Uint8Array(validPdfBytes)], 'sixth.pdf', { type: 'application/pdf' })
      ),
      { params: Promise.resolve({ id: invA.id }) }
    );
    expect(sixthRes.status).toBe(400);

    // Capture storageKeys from DB for cleanup verification
    const attDbRows = await dbHandle.db
      .select()
      .from(schema.invoiceAttachments)
      .where(eq(schema.invoiceAttachments.invoiceId, invA.id));
    expect(attDbRows).toHaveLength(5);
    for (const r of attDbRows) uploadedStorageKeys.push(r.storageKey);

    // Authenticated download headers strip \r / \n / " / ; and enforce nosniff + sandbox CSP
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(orgA);
    const dlRes = await ATTACHMENT_GET(
      new Request(`http://localhost:3000/api/v1/invoices/${invA.id}/attachments/${uploadedIds[0]}`),
      { params: Promise.resolve({ id: invA.id, attachmentId: uploadedIds[0] }) }
    );
    expect(dlRes.status).toBe(200);
    const cd = dlRes.headers.get('content-disposition') ?? '';
    expect(cd).toMatch(/^attachment; filename="/);
    expect(cd).not.toContain('\r');
    expect(cd).not.toContain('\n');
    expect(cd).not.toContain(';evil');
    expect(dlRes.headers.get('x-content-type-options')).toBe('nosniff');
    expect(dlRes.headers.get('content-security-policy')).toContain('sandbox');

    // Cross-org isolation (Org B gets 404 on list, download, delete)
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(orgB);
    expect(
      (
        await ATTACHMENTS_GET(
          new Request(`http://localhost:3000/api/v1/invoices/${invA.id}/attachments`),
          { params: Promise.resolve({ id: invA.id }) }
        )
      ).status
    ).toBe(404);

    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(orgB);
    expect(
      (
        await ATTACHMENT_GET(
          new Request(`http://localhost:3000/api/v1/invoices/${invA.id}/attachments/${uploadedIds[0]}`),
          { params: Promise.resolve({ id: invA.id, attachmentId: uploadedIds[0] }) }
        )
      ).status
    ).toBe(404);

    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(orgB);
    expect(
      (
        await ATTACHMENT_DELETE(
          jsonReq(
            `http://localhost:3000/api/v1/invoices/${invA.id}/attachments/${uploadedIds[0]}`,
            'DELETE'
          ),
          { params: Promise.resolve({ id: invA.id, attachmentId: uploadedIds[0] }) }
        )
      ).status
    ).toBe(404);

    // Public attachment download enforces invoice match (invA2's token cannot access invA's attachment)
    const pubWrongInv = await PUBLIC_ATTACHMENT_GET(
      new Request(`http://localhost:3000/api/i/${invA2.publicToken}/attachments/${uploadedIds[1]}`),
      { params: Promise.resolve({ token: invA2.publicToken, attachmentId: uploadedIds[1] }) }
    );
    expect(pubWrongInv.status).toBe(404);

    // Public attachment download works for matching invoice (make invA Sent temporarily or test via invA2)
    await dbHandle.db
      .update(schema.invoices)
      .set({ status: 'Sent' })
      .where(eq(schema.invoices.id, invA.id));
    const pubOk = await PUBLIC_ATTACHMENT_GET(
      new Request(`http://localhost:3000/api/i/${invA.publicToken}/attachments/${uploadedIds[1]}`),
      { params: Promise.resolve({ token: invA.publicToken, attachmentId: uploadedIds[1] }) }
    );
    expect(pubOk.status).toBe(200);
    expect(pubOk.headers.get('content-disposition')).toMatch(/^attachment;/);
    expect(pubOk.headers.get('x-content-type-options')).toBe('nosniff');

    // Revert to Draft so we can test single attachment DELETE + Draft DELETE storage cleanup
    await dbHandle.db
      .update(schema.invoices)
      .set({ status: 'Draft' })
      .where(eq(schema.invoices.id, invA.id));

    const { getObjectStorage } = await import('../server/storage');
    const storage = getObjectStorage();

    // Single attachment DELETE cleans up its storage object
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(orgA);
    const delAttRes = await ATTACHMENT_DELETE(
      jsonReq(
        `http://localhost:3000/api/v1/invoices/${invA.id}/attachments/${uploadedIds[0]}`,
        'DELETE'
      ),
      { params: Promise.resolve({ id: invA.id, attachmentId: uploadedIds[0] }) }
    );
    expect(delAttRes.status).toBe(200);
    const deletedRowKey = attDbRows.find((r) => r.id === uploadedIds[0])!.storageKey;
    expect(await storage.get(deletedRowKey)).toBeNull();

    // Draft invoice DELETE cleans up all remaining attachment objects in getObjectStorage()
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(orgA);
    const delDraftRes = await INVOICE_DELETE(
      jsonReq(`http://localhost:3000/api/v1/invoices/${invA.id}`, 'DELETE'),
      { params: Promise.resolve({ id: invA.id }) }
    );
    expect(delDraftRes.status).toBe(200);
    for (const key of uploadedStorageKeys) {
      expect(await storage.get(key)).toBeNull();
    }
  });

  // =========================================================================
  // 3. Estimate E-Signatures
  // =========================================================================
  it('captures typed & drawn PNG signatures, rejects SVG/HTML/oversized, omits PII on serializers & public portal, invalidates on material PUT, carries over on convert (without duplicating attachments), and renders HTML & PDF', async () => {
    dbHandle = await createTestDb();
    const org = await seedWorkspace(dbHandle.db, { email: 'sig@test.local', plan: 'pro' });

    const [est1, est2] = await dbHandle.db
      .insert(schema.invoices)
      .values([
        {
          organizationId: org.organization.id,
          createdByUserId: org.user.id,
          invoiceNumber: 'EST-SIG-1',
          publicToken: 'tok_est_sig_1_abcdefgh',
          status: 'Sent',
          sentAt: new Date(),
          issueDate: '2026-12-24',
          currencyCode: 'USD',
          currencySymbol: '$',
          clientSnapshot: { name: 'Sig Buyer', email: 'buyer@sig.test', address: '' },
          issuerSnapshot: {
            name: 'Sig Studio',
            ownerName: 'Alex',
            email: 'sig@test.local',
            phone: '',
            website: '',
            address: '',
            documentType: 'estimate',
          },
          subtotalMu: 50000,
          grandTotalMu: 50000,
          balanceDueMu: 50000,
        },
        {
          organizationId: org.organization.id,
          createdByUserId: org.user.id,
          invoiceNumber: 'EST-SIG-2',
          publicToken: 'tok_est_sig_2_abcdefgh',
          status: 'Sent',
          sentAt: new Date(),
          issueDate: '2026-12-24',
          currencyCode: 'USD',
          currencySymbol: '$',
          clientSnapshot: { name: 'Sig Buyer 2', email: 'buyer2@sig.test', address: '' },
          issuerSnapshot: {
            name: 'Sig Studio',
            ownerName: 'Alex',
            email: 'sig@test.local',
            phone: '',
            website: '',
            address: '',
            documentType: 'estimate',
          },
          subtotalMu: 30000,
          grandTotalMu: 30000,
          balanceDueMu: 30000,
        },
      ])
      .returning();

    await dbHandle.db.insert(schema.invoiceLineItems).values([
      {
        organizationId: org.organization.id,
        invoiceId: est1.id,
        position: 0,
        description: 'Custom cabinetry',
        quantityMilli: 1000,
        unitType: 'job',
        unitPriceMu: 50000,
        discountMu: 0,
        taxable: false,
      },
      {
        organizationId: org.organization.id,
        invoiceId: est2.id,
        position: 0,
        description: 'Roof inspection',
        quantityMilli: 1000,
        unitType: 'job',
        unitPriceMu: 30000,
        discountMu: 0,
        taxable: false,
      },
    ]);

    // Attach 1 file to est1 to verify convert does NOT duplicate attachments
    await dbHandle.db.insert(schema.invoiceAttachments).values({
      organizationId: org.organization.id,
      invoiceId: est1.id,
      storageKey: `attachments/${org.organization.id}/${est1.id}/scope.pdf`,
      fileName: 'scope.pdf',
      contentType: 'application/pdf',
      sizeBytes: 120,
      sha256: 'a'.repeat(64),
    });

    // Rejects SVG/HTML/oversized drawn signatures with 400
    const svgUri = `data:image/svg+xml;base64,${Buffer.from('<svg></svg>').toString('base64')}`;
    const htmlUri = `data:text/html;base64,${Buffer.from('<script>1</script>').toString('base64')}`;
    const hugePngUri = `data:image/png;base64,${Buffer.alloc(155 * 1024, 1).toString('base64')}`;

    for (const badData of [svgUri, htmlUri, hugePngUri]) {
      const badRes = await APPROVE_POST(
        jsonReq(`http://localhost:3000/api/i/${est1.publicToken}/approve`, 'POST', {
          approverName: 'Jordan',
          signatureType: 'drawn',
          signatureData: badData,
        }),
        { params: Promise.resolve({ token: est1.publicToken }) }
      );
      expect(badRes.status).toBe(400);
    }

    // 1. Drawn PNG signature accepted & verified via sharp
    const sigPngBuf = await sharp({
      create: { width: 120, height: 40, channels: 4, background: { r: 255, g: 255, b: 255, alpha: 0 } },
    })
      .png()
      .toBuffer();
    const sigDataUri = `data:image/png;base64,${sigPngBuf.toString('base64')}`;

    const drawnApproveRes = await APPROVE_POST(
      jsonReq(`http://localhost:3000/api/i/${est1.publicToken}/approve`, 'POST', {
        approverName: 'Jordan Lee',
        signatureType: 'drawn',
        signatureData: sigDataUri,
        signerTitle: 'VP Operations',
        signerEmail: 'jordan.private@client.test',
      }),
      { params: Promise.resolve({ token: est1.publicToken }) }
    );
    expect(drawnApproveRes.status).toBe(200);
    const drawnJson = await drawnApproveRes.json();
    expect(drawnJson.approvedBy).toBe('Jordan Lee');
    expect(drawnJson.signatureType).toBe('drawn');
    expect(drawnJson.signatureData).toMatch(/^data:image\/png;base64,/);
    expect(drawnJson.signerTitle).toBe('VP Operations');

    // Persisted timestamp & estimateSignedIpHash in DB, omitted in serializer & public bundle
    const [est1Db] = await dbHandle.db
      .select()
      .from(schema.invoices)
      .where(eq(schema.invoices.id, est1.id));
    expect(est1Db.estimateApprovedAt).toBeInstanceOf(Date);
    expect(est1Db.estimateSignedIpHash).toBeTruthy();

    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(org);
    const authGetJson = await (
      await INVOICE_GET(
        new Request(`http://localhost:3000/api/v1/invoices/${est1.id}`),
        { params: Promise.resolve({ id: est1.id }) }
      )
    ).json();
    expect(authGetJson.invoice.estimateSignedIpHash).toBeUndefined();
    expect(authGetJson.invoice.estimateSignerEmail).toBe('jordan.private@client.test');

    const publicBundle = await loadPublicInvoiceByToken(est1.publicToken);
    expect(publicBundle).toBeTruthy();
    expect(publicBundle!.invoice.estimateSignerEmail).toBeNull();
    expect((publicBundle!.invoice as unknown as Record<string, unknown>).estimateSignedIpHash).toBeUndefined();

    // 2. Typed signature (<= 120 chars) + material PUT invalidation
    const typedRes = await APPROVE_POST(
      jsonReq(`http://localhost:3000/api/i/${est2.publicToken}/approve`, 'POST', {
        approverName: 'Sam Rivera',
        signatureType: 'typed',
        signatureData: 'Sam Rivera',
        signerTitle: 'Director',
      }),
      { params: Promise.resolve({ token: est2.publicToken }) }
    );
    expect(typedRes.status).toBe(200);

    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(org);
    const putRes = await INVOICE_PUT(
      jsonReq(`http://localhost:3000/api/v1/invoices/${est2.id}`, 'PUT', {
        invoiceNumber: 'EST-SIG-2',
        date: '2026-12-24',
        dueDate: '',
        paymentTerms: 'Net 15 Days',
        status: 'Sent',
        documentType: 'estimate',
        clientName: 'Sig Buyer 2',
        clientAddress: '',
        currencyCode: 'USD',
        currencySymbol: '$',
        invoiceDiscountType: 'flat',
        invoiceDiscountValue: 0,
        taxRate: 0,
        shippingFee: 0,
        amountPaid: 0,
        notes: '',
        paymentInstructions: '',
        terms: '',
        lineItems: [
          {
            id: 'li-changed',
            description: 'Roof inspection + gutters',
            quantity: 1,
            unitType: 'job',
            unitPrice: 450,
            discount: 0,
            taxable: false,
          },
        ],
      }),
      { params: Promise.resolve({ id: est2.id }) }
    );
    expect(putRes.status).toBe(200);
    const putJson = await putRes.json();
    expect(putJson.invoice.estimateApprovedAt).toBeNull();
    expect(putJson.invoice.estimateApprovedBy).toBeNull();
    expect(putJson.invoice.estimateSignatureType).toBeNull();
    expect(putJson.invoice.estimateSignatureData).toBeNull();

    const invalidationAudits = await dbHandle.db
      .select()
      .from(schema.auditLogs)
      .where(eq(schema.auditLogs.action, 'estimate.approval_invalidated'));
    expect(invalidationAudits).toHaveLength(1);

    // 3. Convert signed est1 -> invoice carries signature cleanly WITHOUT duplicating attachments
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(org);
    const convRes = await CONVERT_POST(
      jsonReq(`http://localhost:3000/api/v1/invoices/${est1.id}/convert`, 'POST', {}),
      { params: Promise.resolve({ id: est1.id }) }
    );
    expect(convRes.status).toBe(201);
    const convJson = await convRes.json();
    expect(convJson.invoice.estimateApprovedBy).toBe('Jordan Lee');
    expect(convJson.invoice.estimateSignatureType).toBe('drawn');
    expect(convJson.invoice.estimateSignatureData).toMatch(/^data:image\/png;base64,/);
    expect(convJson.invoice.estimateSignerTitle).toBe('VP Operations');

    const convertedAtts = await dbHandle.db
      .select()
      .from(schema.invoiceAttachments)
      .where(eq(schema.invoiceAttachments.invoiceId, convJson.invoice.id));
    expect(convertedAtts).toHaveLength(0);

    // 4. HTML template & InvoiceDocument PDF render signature block + valid %PDF- bytes
    const sampleInv = {
      ...createBlankInvoice(DEFAULT_BUSINESS_PROFILE, 'INV-SIG-PDF', { withSampleItem: true }),
      estimateApprovedAt: '2026-12-24T10:30:00.000Z',
      estimateApprovedBy: 'Jordan Lee',
      estimateSignatureType: 'drawn' as const,
      estimateSignatureData: sigDataUri,
      estimateSignerTitle: 'VP Operations',
    };

    const htmlTemplate = renderToStaticMarkup(
      React.createElement(ClassicTemplate, {
        invoice: sampleInv,
        businessProfile: DEFAULT_BUSINESS_PROFILE,
      })
    );
    expect(htmlTemplate).toContain('Approved &amp; Signed');
    expect(htmlTemplate).toContain('Jordan Lee');
    expect(htmlTemplate).toContain('VP Operations');
    expect(htmlTemplate).toContain('data:image/png;base64,');

    const pdfDrawn = await renderInvoicePdf(sampleInv, DEFAULT_BUSINESS_PROFILE, policyFor('pro'));
    expect(pdfDrawn.subarray(0, 5).toString()).toBe('%PDF-');

    const typedInv = {
      ...sampleInv,
      estimateSignatureType: 'typed' as const,
      estimateSignatureData: 'Sam Rivera',
    };
    const pdfTyped = await renderInvoicePdf(typedInv, DEFAULT_BUSINESS_PROFILE, policyFor('pro'));
    expect(pdfTyped.subarray(0, 5).toString()).toBe('%PDF-');

    const totals = calculateInvoiceTotals(
      sampleInv.lineItems,
      sampleInv.invoiceDiscountType,
      sampleInv.invoiceDiscountValue,
      sampleInv.taxRate,
      sampleInv.shippingFee,
      sampleInv.amountPaid,
      sampleInv.status,
      'USD'
    );
    expect(totals.grandTotal).toBeGreaterThan(0);
  });
});
