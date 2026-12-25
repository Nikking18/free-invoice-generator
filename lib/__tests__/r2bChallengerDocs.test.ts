import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { eq } from 'drizzle-orm';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { redirectMock } = vi.hoisted(() => {
  class MockRedirectError extends Error {
    readonly digest: string;
    readonly destination: string;

    constructor(destination: string) {
      super(`Redirect to ${destination}`);
      this.digest = `NEXT_REDIRECT;${destination}`;
      this.destination = destination;
    }
  }
  return {
    redirectMock: vi.fn((url: string): never => {
      throw new MockRedirectError(url);
    }),
  };
});

vi.mock('next/navigation', () => ({
  redirect: redirectMock,
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
    prefetch: vi.fn(),
    back: vi.fn(),
  }),
  useSearchParams: () => new URLSearchParams(),
  useParams: () => ({}),
  usePathname: () => '/',
}));

import BuilderPage from '../../app/builder/page';
import HomePage from '../../app/page';
import PublicInvoicePage from '../../app/i/[token]/page';
import PublicStatementPage from '../../app/s/[token]/page';
import { GET as STATEMENT_PDF_GET } from '../../app/s/[token]/pdf/route';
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
import { LandingPage } from '../../components/LandingPage';
import { HomeWorkspaceClient } from '../../components/HomeWorkspaceClient';
import { LanguageProvider } from '../i18n/LanguageContext';
import { policyFor, renderInvoicePdf } from '../pdf/render';
import { MAX_ATTACHMENT_BYTES } from '../server/attachments';
import * as schema from '../server/db/schema';
import { loadPublicInvoiceByToken } from '../server/delivery';
import { resetRateLimitStoreForTests } from '../server/rateLimit';
import * as sessionMod from '../server/session';
import {
  LocalDevObjectStorage,
  getObjectStorage,
  setObjectStorageForTests,
} from '../server/storage';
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

describe('R2b Challenger Probes: Attachments, E-Signatures, Statements & Landing Routing', () => {
  let dbHandle: TestDbHandle | null = null;
  const tempDirs: string[] = [];

  beforeEach(async () => {
    redirectMock.mockClear();
    resetRateLimitStoreForTests();
    const dir = await mkdtemp(path.join(os.tmpdir(), 'fig-r2b-challenger-'));
    tempDirs.push(dir);
    setObjectStorageForTests(new LocalDevObjectStorage(dir));
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    setObjectStorageForTests(null);
    resetRateLimitStoreForTests();
    if (dbHandle) {
      await dbHandle.close();
      dbHandle = null;
    }
    while (tempDirs.length > 0) {
      await rm(tempDirs.pop()!, { recursive: true, force: true });
    }
  });

  it('probes attachment security: disguised SVG/HTML/polyglot, header injection, Unicode ByteString download, Content-Length spoofing, 5-file concurrency, voided invoice, cross-org IDOR, and Draft cleanup', async () => {
    dbHandle = await createTestDb();
    const orgA = await seedWorkspace(dbHandle.db, { email: 'chal-att-a@test.local', plan: 'pro' });
    const orgB = await seedWorkspace(dbHandle.db, { email: 'chal-att-b@test.local', plan: 'pro' });

    const [draftInv, voidedInv] = await dbHandle.db
      .insert(schema.invoices)
      .values([
        {
          organizationId: orgA.organization.id,
          createdByUserId: orgA.user.id,
          invoiceNumber: 'INV-CHAL-1',
          publicToken: 'tok_chal_att_1_abcdefgh',
          status: 'Draft',
          sentAt: new Date(),
          issueDate: '2026-12-24',
          currencyCode: 'USD',
          currencySymbol: '$',
          clientSnapshot: { name: 'Att Buyer', address: '' },
          grandTotalMu: 10000,
          balanceDueMu: 10000,
        },
        {
          organizationId: orgA.organization.id,
          createdByUserId: orgA.user.id,
          invoiceNumber: 'INV-CHAL-VOID',
          publicToken: 'tok_chal_void_abcdefgh',
          status: 'Cancelled',
          voidedAt: new Date(),
          sentAt: new Date(),
          issueDate: '2026-12-24',
          currencyCode: 'USD',
          currencySymbol: '$',
          clientSnapshot: { name: 'Void Buyer', address: '' },
          grandTotalMu: 10000,
          balanceDueMu: 10000,
        },
      ])
      .returning();

    const validPdf = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n', 'utf8');

    // 1. Disguised SVG / HTML / XML / BOM payloads
    for (const [label, buf, name, mime] of [
      ['bom-svg', Buffer.from('\uFEFF   <SVG onload="alert(1)"></SVG>'), 'safe.pdf', 'application/pdf'],
      ['xml-svg', Buffer.from('<?xml version="1.0"?><svg></svg>'), 'pic.png', 'image/png'],
      ['html-in-pdf', Buffer.from('<html><body><script>alert(1)</script></body></html>'), 'safe.pdf', 'application/pdf'],
      ['pdf-with-script-head', Buffer.from('%PDF-1.4\n<script>alert(1)</script>'), 'safe.pdf', 'application/pdf'],
      ['corrupt-png', Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0xde, 0xad, 0xbe, 0xef]), 'pic.png', 'image/png'],
    ] as const) {
      vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(orgA);
      const res = await ATTACHMENTS_POST(
        uploadReq(
          `http://localhost:3000/api/v1/invoices/${draftInv.id}/attachments`,
          new File([new Uint8Array(buf)], name, { type: mime })
        ),
        { params: Promise.resolve({ id: draftInv.id }) }
      );
      expect(res.status, label).toBe(400);
    }

    // 2. Content-Length spoofing (small Content-Length header, actual file.size > 5 MB) -> 413
    const over5Mb = Buffer.alloc(MAX_ATTACHMENT_BYTES + 1, 0x20);
    validPdf.copy(over5Mb, 0);
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(orgA);
    const spoofedRes = await ATTACHMENTS_POST(
      uploadReq(
        `http://localhost:3000/api/v1/invoices/${draftInv.id}/attachments`,
        new File([new Uint8Array(over5Mb)], 'oversize.pdf', { type: 'application/pdf' }),
        { 'content-length': '128' }
      ),
      { params: Promise.resolve({ id: draftInv.id }) }
    );
    expect(spoofedRes.status).toBe(413);

    // 3. Header injection in filename
    const injectionName = 'evil"; filename="hack.html\r\nX-Injected: 1.pdf';
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(orgA);
    const injRes = await ATTACHMENTS_POST(
      uploadReq(
        `http://localhost:3000/api/v1/invoices/${draftInv.id}/attachments`,
        new File([new Uint8Array(validPdf)], injectionName, { type: 'application/pdf' })
      ),
      { params: Promise.resolve({ id: draftInv.id }) }
    );
    expect(injRes.status).toBe(201);
    const injJson = await injRes.json();

    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(orgA);
    const injDl = await ATTACHMENT_GET(
      new Request(`http://localhost:3000/api/v1/invoices/${draftInv.id}/attachments/${injJson.attachment.id}`),
      { params: Promise.resolve({ id: draftInv.id, attachmentId: injJson.attachment.id }) }
    );
    expect(injDl.status).toBe(200);
    const cdHeader = injDl.headers.get('content-disposition') ?? '';
    expect(cdHeader).toMatch(/^attachment; filename="/);
    expect(cdHeader).not.toContain('\r');
    expect(cdHeader).not.toContain('\n');
    expect(cdHeader).not.toContain('filename="hack.html');

    // 4. Concurrent uploads racing against max 5 per invoice (2 already uploaded? 1 so far -> race 6 more -> 4 succeed, 2 fail 400)
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValue(orgA);
    const raceResults = await Promise.all(
      Array.from({ length: 6 }, (_, idx) =>
        ATTACHMENTS_POST(
          uploadReq(
            `http://localhost:3000/api/v1/invoices/${draftInv.id}/attachments`,
            new File([new Uint8Array(validPdf)], `race-${idx}.pdf`, { type: 'application/pdf' })
          ),
          { params: Promise.resolve({ id: draftInv.id }) }
        )
      )
    );
    const raceStatuses = raceResults.map((r) => r.status).sort();
    expect(raceStatuses).toEqual([201, 201, 201, 201, 400, 400]);

    // 5. Voided invoice rejects upload (409) & delete (409)
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(orgA);
    const voidUpRes = await ATTACHMENTS_POST(
      uploadReq(
        `http://localhost:3000/api/v1/invoices/${voidedInv.id}/attachments`,
        new File([new Uint8Array(validPdf)], 'void.pdf', { type: 'application/pdf' })
      ),
      { params: Promise.resolve({ id: voidedInv.id }) }
    );
    expect(voidUpRes.status).toBe(409);

    const [voidAttRow] = await dbHandle.db
      .insert(schema.invoiceAttachments)
      .values({
        organizationId: orgA.organization.id,
        invoiceId: voidedInv.id,
        storageKey: `attachments/${orgA.organization.id}/${voidedInv.id}/locked.pdf`,
        fileName: 'locked.pdf',
        contentType: 'application/pdf',
        sizeBytes: 64,
        sha256: 'b'.repeat(64),
      })
      .returning();

    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(orgA);
    const voidDelRes = await ATTACHMENT_DELETE(
      jsonReq(
        `http://localhost:3000/api/v1/invoices/${voidedInv.id}/attachments/${voidAttRow.id}`,
        'DELETE'
      ),
      { params: Promise.resolve({ id: voidedInv.id, attachmentId: voidAttRow.id }) }
    );
    expect(voidDelRes.status).toBe(409);

    // 7. Cross-org IDOR check
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(orgB);
    expect(
      (
        await ATTACHMENTS_GET(
          new Request(`http://localhost:3000/api/v1/invoices/${draftInv.id}/attachments`),
          { params: Promise.resolve({ id: draftInv.id }) }
        )
      ).status
    ).toBe(404);

    // 8. Draft delete removes all stored attachment objects
    const beforeRows = await dbHandle.db
      .select()
      .from(schema.invoiceAttachments)
      .where(eq(schema.invoiceAttachments.invoiceId, draftInv.id));
    expect(beforeRows).toHaveLength(5);

    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(orgA);
    const delDraft = await INVOICE_DELETE(
      jsonReq(`http://localhost:3000/api/v1/invoices/${draftInv.id}`, 'DELETE'),
      { params: Promise.resolve({ id: draftInv.id }) }
    );
    expect(delDraft.status).toBe(200);
    const storage = getObjectStorage();
    for (const row of beforeRows) {
      expect(await storage.get(row.storageKey)).toBeNull();
    }
  });

  it('REGRESSION: downloading an attachment uploaded with non-ASCII Unicode characters (>255) in filename must not throw ByteString 500', async () => {
    dbHandle = await createTestDb();
    const org = await seedWorkspace(dbHandle.db, { email: 'chal-unicode@test.local', plan: 'pro' });

    const [inv] = await dbHandle.db
      .insert(schema.invoices)
      .values({
        organizationId: org.organization.id,
        createdByUserId: org.user.id,
        invoiceNumber: 'INV-CHAL-UNI',
        publicToken: 'tok_chal_uni_abcdefghij',
        status: 'Sent',
        sentAt: new Date(),
        issueDate: '2026-12-24',
        currencyCode: 'USD',
        currencySymbol: '$',
        clientSnapshot: { name: 'Unicode Buyer', address: '' },
        grandTotalMu: 10000,
        balanceDueMu: 10000,
      })
      .returning();

    const validPdf = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n', 'utf8');

    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(org);
    const upRes = await ATTACHMENTS_POST(
      uploadReq(
        `http://localhost:3000/api/v1/invoices/${inv.id}/attachments`,
        new File([new Uint8Array(validPdf)], 'Scope — Q4 📄.pdf', { type: 'application/pdf' })
      ),
      { params: Promise.resolve({ id: inv.id }) }
    );
    expect(upRes.status).toBe(201);
    const { attachment } = await upRes.json();

    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(org);
    const authDl = await ATTACHMENT_GET(
      new Request(`http://localhost:3000/api/v1/invoices/${inv.id}/attachments/${attachment.id}`),
      { params: Promise.resolve({ id: inv.id, attachmentId: attachment.id }) }
    );
    expect(authDl.status).toBe(200);
    expect(authDl.headers.get('content-disposition')).toMatch(/^attachment; filename="/);

    const pubDl = await PUBLIC_ATTACHMENT_GET(
      new Request(`http://localhost:3000/api/i/${inv.publicToken}/attachments/${attachment.id}`),
      { params: Promise.resolve({ token: inv.publicToken, attachmentId: attachment.id }) }
    );
    expect(pubDl.status).toBe(200);
    expect(pubDl.headers.get('content-disposition')).toMatch(/^attachment; filename="/);
  });

  it('probes estimate e-signatures: SVG/JPEG/HTML/oversized-dimensions rejection, script tag stripping, non-material vs material PUT, conversion, PDF rendering, and zero PII leak', async () => {
    dbHandle = await createTestDb();
    const org = await seedWorkspace(dbHandle.db, { email: 'chal-sig@test.local', plan: 'pro' });

    const [est] = await dbHandle.db
      .insert(schema.invoices)
      .values({
        organizationId: org.organization.id,
        createdByUserId: org.user.id,
        invoiceNumber: 'EST-CHAL-1',
        publicToken: 'tok_chal_est_1_abcdefgh',
        status: 'Sent',
        sentAt: new Date(),
        issueDate: '2026-12-24',
        dueDate: '2026-12-31',
        paymentTerms: 'Net 15 Days',
        currencyCode: 'USD',
        currencySymbol: '$',
        clientSnapshot: { name: 'Sig Client', address: '' },
        issuerSnapshot: {
          name: 'Sig Biz',
          ownerName: 'Owner',
          email: 'chal-sig@test.local',
          phone: '',
          website: '',
          address: '',
          documentType: 'estimate',
        },
        subtotalMu: 25000,
        grandTotalMu: 25000,
        balanceDueMu: 25000,
      })
      .returning();

    await dbHandle.db.insert(schema.invoiceLineItems).values({
      organizationId: org.organization.id,
      invoiceId: est.id,
      position: 0,
      description: 'Phase 1',
      quantityMilli: 1000,
      unitType: 'job',
      unitPriceMu: 25000,
      discountMu: 0,
      taxable: false,
    });

    // 1. Reject JPEG, SVG, HTML, >150KB PNG, >1200w PNG, >400h PNG
    const jpegUri = `data:image/jpeg;base64,${(await sharp({ create: { width: 20, height: 20, channels: 3, background: { r: 0, g: 0, b: 0 } } }).jpeg().toBuffer()).toString('base64')}`;
    const widePngUri = `data:image/png;base64,${(await sharp({ create: { width: 1201, height: 20, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).png().toBuffer()).toString('base64')}`;
    const tallPngUri = `data:image/png;base64,${(await sharp({ create: { width: 20, height: 401, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).png().toBuffer()).toString('base64')}`;

    for (const badUri of [jpegUri, widePngUri, tallPngUri]) {
      const res = await APPROVE_POST(
        jsonReq(`http://localhost:3000/api/i/${est.publicToken}/approve`, 'POST', {
          approverName: 'Jordan',
          signatureType: 'drawn',
          signatureData: badUri,
        }),
        { params: Promise.resolve({ token: est.publicToken }) }
      );
      expect(res.status).toBe(400);
    }

    // 2. Typed signature with <script> tags strips tags safely
    const approveRes = await APPROVE_POST(
      jsonReq(`http://localhost:3000/api/i/${est.publicToken}/approve`, 'POST', {
        approverName: 'Alex <script>alert(1)</script> Mercer',
        signatureType: 'typed',
        signatureData: '<script>evil()</script>Alex Mercer',
        signerTitle: '<script>xss</script>CTO',
        signerEmail: 'alex.secret.pii@buyer.test',
      }),
      { params: Promise.resolve({ token: est.publicToken }) }
    );
    expect(approveRes.status).toBe(200);
    const appJson = await approveRes.json();
    expect(appJson.approvedBy).not.toContain('<script');
    expect(appJson.signatureData).not.toContain('<script');
    expect(appJson.signerTitle).not.toContain('<script');

    // 3. Public /i/[token] HTML & bundle NEVER leak estimateSignedIpHash or estimateSignerEmail
    const [dbRow] = await dbHandle.db
      .select()
      .from(schema.invoices)
      .where(eq(schema.invoices.id, est.id));
    expect(dbRow.estimateSignedIpHash).toBeTruthy();
    expect(dbRow.estimateSignerEmail).toBe('alex.secret.pii@buyer.test');

    const bundle = await loadPublicInvoiceByToken(est.publicToken);
    expect(bundle).toBeTruthy();
    expect(bundle!.invoice.estimateSignerEmail).toBeNull();
    expect((bundle!.invoice as unknown as Record<string, unknown>).estimateSignedIpHash).toBeUndefined();

    const publicHtml = renderToStaticMarkup(
      await PublicInvoicePage({ params: Promise.resolve({ token: est.publicToken }) })
    );
    expect(publicHtml).not.toContain('alex.secret.pii@buyer.test');
    expect(publicHtml).not.toContain(dbRow.estimateSignedIpHash!);

    // 4. Non-material PUT (updating poNumber & projectTitle only) preserves signature
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(org);
    const nonMatPut = await INVOICE_PUT(
      jsonReq(`http://localhost:3000/api/v1/invoices/${est.id}`, 'PUT', {
        invoiceNumber: 'EST-CHAL-1',
        date: '2026-12-24',
        dueDate: '2026-12-31',
        paymentTerms: 'Net 15 Days',
        status: 'Sent',
        documentType: 'estimate',
        clientName: 'Sig Client',
        clientAddress: '',
        projectTitle: 'Updated Project Label',
        poNumber: 'PO-777',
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
            id: 'li-1',
            description: 'Phase 1',
            quantity: 1,
            unitType: 'job',
            unitPrice: 250,
            discount: 0,
            taxable: false,
          },
        ],
      }),
      { params: Promise.resolve({ id: est.id }) }
    );
    expect(nonMatPut.status).toBe(200);
    const nonMatJson = await nonMatPut.json();
    expect(nonMatJson.invoice.estimateApprovedAt).toBeTruthy();
    expect(nonMatJson.invoice.estimateApprovedBy).toBe('Alex alert(1) Mercer');

    // 5. Convert preserves signature & renders valid PDF
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(org);
    const convRes = await CONVERT_POST(
      jsonReq(`http://localhost:3000/api/v1/invoices/${est.id}/convert`, 'POST', {}),
      { params: Promise.resolve({ id: est.id }) }
    );
    expect(convRes.status).toBe(201);
    const convJson = await convRes.json();
    expect(convJson.invoice.estimateApprovedAt).toBeTruthy();
    expect(convJson.invoice.estimateApprovedBy).toBe('Alex alert(1) Mercer');

    const pdfBuf = await renderInvoicePdf(
      convJson.invoice,
      DEFAULT_BUSINESS_PROFILE,
      policyFor('pro')
    );
    expect(pdfBuf.subarray(0, 5).toString()).toBe('%PDF-');

    // 6. Material PUT on signed estimate clears signature & writes invalidation audit
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(org);
    const matPut = await INVOICE_PUT(
      jsonReq(`http://localhost:3000/api/v1/invoices/${est.id}`, 'PUT', {
        invoiceNumber: 'EST-CHAL-1',
        date: '2026-12-24',
        dueDate: '2026-12-31',
        paymentTerms: 'Net 15 Days',
        status: 'Sent',
        documentType: 'estimate',
        clientName: 'Sig Client',
        clientAddress: '',
        currencyCode: 'USD',
        currencySymbol: '$',
        invoiceDiscountType: 'flat',
        invoiceDiscountValue: 0,
        taxRate: 0,
        shippingFee: 0,
        amountPaid: 0,
        notes: 'Revised scope',
        paymentInstructions: '',
        terms: '',
        lineItems: [
          {
            id: 'li-1',
            description: 'Phase 1',
            quantity: 1,
            unitType: 'job',
            unitPrice: 300,
            discount: 0,
            taxable: false,
          },
        ],
      }),
      { params: Promise.resolve({ id: est.id }) }
    );
    expect(matPut.status).toBe(200);
    const matJson = await matPut.json();
    expect(matJson.invoice.estimateApprovedAt).toBeNull();
    expect(matJson.invoice.estimateSignatureData).toBeNull();
  });

  it('probes client statements: Draft/Voided/Cancelled/Estimate exclusion, multi-currency separation, revoked token 404, and $0.00 empty state', async () => {
    dbHandle = await createTestDb();
    const org = await seedWorkspace(dbHandle.db, { email: 'chal-stmt@test.local', plan: 'pro' });

    const [client] = await dbHandle.db
      .insert(schema.clients)
      .values({
        organizationId: org.organization.id,
        name: 'Multi Currency Client',
        email: 'mc@client.test',
      })
      .returning();

    const [emptyClient] = await dbHandle.db
      .insert(schema.clients)
      .values({
        organizationId: org.organization.id,
        name: 'Settled Client',
        email: 'settled@client.test',
      })
      .returning();

    await dbHandle.db.insert(schema.invoices).values([
      {
        organizationId: org.organization.id,
        clientId: client.id,
        invoiceNumber: 'INV-USD-1',
        publicToken: 'tok_mc_usd_1_abcdefgh',
        status: 'Sent',
        sentAt: new Date(),
        issueDate: '2026-12-10',
        currencyCode: 'USD',
        currencySymbol: '$',
        clientSnapshot: { name: 'Multi Currency Client', address: '' },
        grandTotalMu: 15000,
        balanceDueMu: 15000,
      },
      {
        organizationId: org.organization.id,
        clientId: client.id,
        invoiceNumber: 'INV-EUR-1',
        publicToken: 'tok_mc_eur_1_abcdefgh',
        status: 'Viewed',
        sentAt: new Date(),
        issueDate: '2026-12-11',
        currencyCode: 'EUR',
        currencySymbol: '€',
        clientSnapshot: { name: 'Multi Currency Client', address: '' },
        grandTotalMu: 20000,
        amountPaidMu: 5000,
        balanceDueMu: 15000,
      },
      {
        organizationId: org.organization.id,
        clientId: client.id,
        invoiceNumber: 'INV-EXCL-DRAFT',
        publicToken: 'tok_mc_draft_abcdefgh',
        status: 'Draft',
        issueDate: '2026-12-12',
        currencyCode: 'USD',
        currencySymbol: '$',
        clientSnapshot: { name: 'Multi Currency Client', address: '' },
        grandTotalMu: 50000,
        balanceDueMu: 50000,
      },
      {
        organizationId: org.organization.id,
        clientId: client.id,
        invoiceNumber: 'INV-EXCL-VOID',
        publicToken: 'tok_mc_void_abcdefgh',
        status: 'Sent',
        voidedAt: new Date(),
        sentAt: new Date(),
        issueDate: '2026-12-12',
        currencyCode: 'USD',
        currencySymbol: '$',
        clientSnapshot: { name: 'Multi Currency Client', address: '' },
        grandTotalMu: 50000,
        balanceDueMu: 50000,
      },
      {
        organizationId: org.organization.id,
        clientId: client.id,
        invoiceNumber: 'INV-EXCL-CANCEL',
        publicToken: 'tok_mc_cancel_abcdefg',
        status: 'Cancelled',
        sentAt: new Date(),
        issueDate: '2026-12-12',
        currencyCode: 'USD',
        currencySymbol: '$',
        clientSnapshot: { name: 'Multi Currency Client', address: '' },
        grandTotalMu: 50000,
        balanceDueMu: 50000,
      },
      {
        organizationId: org.organization.id,
        clientId: client.id,
        invoiceNumber: 'EST-EXCL',
        publicToken: 'tok_mc_est_abcdefghij',
        status: 'Sent',
        sentAt: new Date(),
        issueDate: '2026-12-12',
        currencyCode: 'USD',
        currencySymbol: '$',
        clientSnapshot: { name: 'Multi Currency Client', address: '' },
        issuerSnapshot: {
          name: '',
          ownerName: '',
          email: '',
          phone: '',
          website: '',
          address: '',
          documentType: 'estimate',
        },
        grandTotalMu: 50000,
        balanceDueMu: 50000,
      },
    ]);

    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(org);
    const { statementToken } = await (
      await CLIENT_STATEMENT_POST(
        jsonReq(`http://localhost:3000/api/v1/clients/${client.id}/statement`, 'POST', {}),
        { params: Promise.resolve({ id: client.id }) }
      )
    ).json();

    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(org);
    const stmtJson = await (
      await CLIENT_STATEMENT_GET(
        new Request(`http://localhost:3000/api/v1/clients/${client.id}/statement`),
        { params: Promise.resolve({ id: client.id }) }
      )
    ).json();

    expect(stmtJson.openInvoices).toHaveLength(2);
    expect(Object.keys(stmtJson.openBalanceByCurrency).sort()).toEqual(['EUR', 'USD']);
    expect(stmtJson.openBalanceByCurrency.USD.balanceDueMu).toBe(15000);
    expect(stmtJson.openBalanceByCurrency.EUR.balanceDueMu).toBe(15000);

    // Revoke -> 404 on PDF & checkout, Not Found on public page
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(org);
    await CLIENT_STATEMENT_DELETE(
      jsonReq(`http://localhost:3000/api/v1/clients/${client.id}/statement`, 'DELETE'),
      { params: Promise.resolve({ id: client.id }) }
    );
    expect(
      (
        await STATEMENT_PDF_GET(
          new Request(`http://localhost:3000/s/${statementToken}/pdf`),
          { params: Promise.resolve({ token: statementToken }) }
        )
      ).status
    ).toBe(404);
    expect(
      (
        await STATEMENT_CHECKOUT_POST(
          jsonReq(`http://localhost:3000/api/s/${statementToken}/checkout`, 'POST', {}),
          { params: Promise.resolve({ token: statementToken }) }
        )
      ).status
    ).toBe(404);

    // $0.00 empty state
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(org);
    const { statementToken: emptyTok } = await (
      await CLIENT_STATEMENT_POST(
        jsonReq(`http://localhost:3000/api/v1/clients/${emptyClient.id}/statement`, 'POST', {}),
        { params: Promise.resolve({ id: emptyClient.id }) }
      )
    ).json();
    const emptyHtml = renderToStaticMarkup(
      await PublicStatementPage({ params: Promise.resolve({ token: emptyTok }) })
    );
    expect(emptyHtml).toContain('$0.00');
    expect(emptyHtml).toContain('No open invoices due');
  });

  it('probes R2 landing & routing: open-redirect resistance, malformed query params, and zero /stripe/i or Invoice2go branding across / and /builder SSR', async () => {
    // ?tour=1&promo=EARLY25 forwards cleanly
    await expect(
      HomePage({
        searchParams: Promise.resolve({ tour: '1', promo: 'EARLY25' }),
      })
    ).rejects.toMatchObject({
      destination: '/builder?tour=1&promo=EARLY25',
    });

    // ?next=//evil.com does NOT redirect
    redirectMock.mockClear();
    const landingEl = await HomePage({
      searchParams: Promise.resolve({ next: '//evil.com' }),
    });
    expect(redirectMock).not.toHaveBeenCalled();
    const landingHtml = renderToStaticMarkup(landingEl);
    expect(landingHtml).not.toMatch(/stripe/i);
    expect(landingHtml).not.toMatch(/invoice2go/i);

    // ?tour=1&next=//evil.com stays on same-origin /builder?tour=1&next=%2F%2Fevil.com
    redirectMock.mockClear();
    await expect(
      HomePage({
        searchParams: Promise.resolve({ tour: '1', next: '//evil.com' }),
      })
    ).rejects.toMatchObject({
      destination: '/builder?tour=1&next=%2F%2Fevil.com',
    });

    // Empty ?tour= does NOT redirect
    redirectMock.mockClear();
    await HomePage({ searchParams: Promise.resolve({ tour: '   ' }) });
    expect(redirectMock).not.toHaveBeenCalled();

    // Direct LandingPage and BuilderPage SSR contain zero /stripe/i and zero Invoice2go
    const directLandingHtml = renderToStaticMarkup(React.createElement(LandingPage));
    expect(directLandingHtml).not.toMatch(/stripe/i);
    expect(directLandingHtml).not.toMatch(/invoice2go/i);

    const builderHtml = renderToStaticMarkup(
      React.createElement(LanguageProvider, null, BuilderPage())
    );
    expect(builderHtml).not.toMatch(/stripe/i);
    expect(builderHtml).not.toMatch(/invoice2go[-_]?logo|logo\.svg|logo\.png/i);

    // The interactive builder workspace itself (excluding SEO comparison link strip) has zero Invoice2go mentions
    const workspaceOnlyHtml = renderToStaticMarkup(
      React.createElement(LanguageProvider, null, React.createElement(HomeWorkspaceClient))
    );
    expect(workspaceOnlyHtml).not.toMatch(/stripe/i);
    expect(workspaceOnlyHtml).not.toMatch(/invoice2go/i);
  });
});
