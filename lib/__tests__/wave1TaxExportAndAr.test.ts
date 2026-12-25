import fs from 'node:fs';
import path from 'node:path';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET as INVOICES_GET, POST as INVOICES_POST } from '../../app/api/v1/invoices/route';
import {
  GET as INVOICE_GET,
  PATCH as INVOICE_PATCH,
  PUT as INVOICE_PUT,
} from '../../app/api/v1/invoices/[id]/route';
import { POST as BATCH_POST } from '../../app/api/v1/invoices/batch/route';
import { POST as SEND_EMAIL_POST } from '../../app/api/v1/invoices/[id]/send-email/route';
import { GET as TAX_SUMMARY_GET } from '../../app/api/v1/reports/tax-summary/route';
import { GET as EXPORT_PACK_GET } from '../../app/api/v1/exports/pack/route';
import {
  GET as REMINDERS_CONFIG_GET,
  PUT as REMINDERS_CONFIG_PUT,
} from '../../app/api/v1/reminders/config/route';
import { POST as RECURRING_POST } from '../../app/api/v1/recurring/route';
import { calculateInvoiceTotals } from '../calculations';
import {
  INVOICE_CSV_HEADERS,
  QBO_CSV_HEADERS,
  UTF8_BOM,
  XERO_CSV_HEADERS,
  serializeInvoicesToCsv,
  serializeInvoicesToQboCsv,
  serializeInvoicesToXeroCsv,
} from '../csvExport';
import * as pdfRenderMod from '../pdf/render';
import {
  resolveReminderBucket,
  runArAutomation,
} from '../server/arAutomation';
import * as schema from '../server/db/schema';
import * as emailMod from '../server/email';
import {
  percentToPpm,
  ppmToPercent,
  resolveEffectiveTaxRatePercent,
} from '../server/money';
import { resetRateLimitStoreForTests } from '../server/rateLimit';
import * as remindersEmailMod from '../server/remindersEmail';
import * as sessionMod from '../server/session';
import type { OrgContext } from '../server/session';
import { loadPublicStatementByToken } from '../server/statements';
import {
  setObjectStorageForTests,
  type ObjectStorage,
  type StoredObject,
} from '../server/storage';
import {
  crc32,
  createStoreZip,
  parseStoreZipEntries,
} from '../server/zipWriter';
import { TAX_RATE_PRESETS } from '../taxRatePresets';
import {
  TAX_YEAR_REGIMES,
  getTaxYearBounds,
  isDateInTaxYear,
} from '../taxYear';
import type { Invoice } from '../types';
import { createTestDb, seedWorkspace, type TestDbHandle } from './helpers/testDb';

function jsonReq(url: string, method: string, body: unknown): Request {
  return new Request(url, {
    method,
    headers: {
      'content-type': 'application/json',
      origin: 'http://localhost:3000',
    },
    body: JSON.stringify(body),
  });
}

function makeMemoryStorage(): ObjectStorage & { map: Map<string, StoredObject> } {
  const map = new Map<string, StoredObject>();
  return {
    provider: 'local-dev',
    map,
    async put(key, body, contentType) {
      map.set(key, { body: Buffer.from(body), contentType });
    },
    async get(key) {
      return map.get(key) ?? null;
    },
    async delete(key) {
      map.delete(key);
    },
  };
}

function makeInvoicePayload(overrides: Record<string, unknown> = {}) {
  return {
    invoiceNumber: 'INV-W1-0001',
    date: '2026-06-15',
    dueDate: '2026-06-30',
    paymentTerms: 'Net 15 Days',
    status: 'Sent',
    clientName: 'Acme Builders',
    clientEmail: 'ap@acme.test',
    clientAddress: '100 Market St',
    currencyCode: 'USD',
    currencySymbol: '$',
    lineItems: [
      {
        id: 'li-1',
        description: 'Structural site inspection',
        quantity: 1,
        unitType: 'flat',
        unitPrice: 1000,
        discount: 0,
        taxable: true,
      },
    ],
    invoiceDiscountType: 'flat',
    invoiceDiscountValue: 0,
    taxRate: 8.875,
    shippingFee: 0,
    amountPaid: 0,
    notes: '',
    paymentInstructions: '',
    terms: '',
    ...overrides,
  };
}

function makeCsvInvoice(overrides: Partial<Invoice> = {}): Invoice {
  return {
    id: 'inv-csv-1',
    invoiceNumber: 'INV-1001',
    documentType: 'invoice',
    date: '2026-05-10',
    dueDate: '2026-05-25',
    paymentTerms: 'Net 15 Days',
    status: 'Sent',
    clientName: 'Northstar Studio',
    clientEmail: 'billing@northstar.test',
    clientAddress: '45 King St',
    currencyCode: 'CAD',
    currencySymbol: 'CA$',
    lineItems: [
      {
        id: 'li-1',
        description: 'Monthly design retainer',
        quantity: 10,
        unitType: 'hour',
        unitPrice: 100,
        discount: 0,
        taxable: true,
      },
    ],
    invoiceDiscountType: 'flat',
    invoiceDiscountValue: 0,
    taxRate: 5,
    taxRatePpm: 50_000,
    secondaryTaxLabel: 'QST',
    secondaryTaxRate: 9.975,
    secondaryTaxTotal: 99.75,
    withholdingRateBps: 0,
    withholdingTaxTotal: 0,
    shippingFee: 0,
    amountPaid: 0,
    notes: 'Thank you',
    paymentInstructions: '',
    terms: '',
    subtotal: 1000,
    discountTotal: 0,
    taxableSubtotal: 1000,
    taxTotal: 50,
    grandTotal: 1149.75,
    balanceDue: 1149.75,
    createdAt: '2026-05-10T10:00:00.000Z',
    updatedAt: '2026-05-10T10:00:00.000Z',
    ...overrides,
  };
}

describe('Wave 1B — Migration 0008, English-Market Tax Precision, ZIP/CSV Exports, Batch Actions, Reminders & Client Hub', () => {
  let dbHandle: TestDbHandle | null = null;
  const origEnv = { ...process.env };

  beforeEach(() => {
    resetRateLimitStoreForTests();
    process.env = { ...origEnv };
    delete process.env.DISABLE_AR_CRON;
    delete process.env.RESEND_API_KEY;
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    setObjectStorageForTests(null);
    resetRateLimitStoreForTests();
    process.env = { ...origEnv };
    if (dbHandle) {
      await dbHandle.close();
      dbHandle = null;
    }
  });

  // =========================================================================
  // 1. Additive DB Migration 0008 + Reversible Rollback
  // =========================================================================
  it('applies migration 0008, rolls back cleanly via .down.sql without losing existing rows, and re-applies cleanly', async () => {
    dbHandle = await createTestDb();
    const org = await seedWorkspace(dbHandle.db, { email: 'mig0008@test.local', plan: 'pro' });

    const [inv] = await dbHandle.db
      .insert(schema.invoices)
      .values({
        organizationId: org.organization.id,
        invoiceNumber: 'INV-0008-KEEP',
        publicToken: 'tok_keep_0008_1234567890',
        status: 'Sent',
        issueDate: '2026-06-01',
        dueDate: '2026-06-15',
        clientSnapshot: { name: 'Preserve Client', address: '1 Main St' },
        taxRateBps: 888,
        taxRatePpm: 88_750,
        reminderSnoozedUntil: '2026-06-20',
      })
      .returning();

    await dbHandle.db
      .update(schema.organization)
      .set({ reminderConfigJson: { offsets: [-5, 2, 10] } })
      .where(eq(schema.organization.id, org.organization.id));

    await dbHandle.db.insert(schema.recurringSchedules).values({
      organizationId: org.organization.id,
      sourceInvoiceId: inv.id,
      frequency: 'monthly',
      nextRunDate: '2026-07-01',
      endDate: '2026-12-31',
      maxRuns: 6,
    });

    const colsBefore = await dbHandle.client.query<{ table_name: string; column_name: string }>(
      `SELECT table_name, column_name FROM information_schema.columns
       WHERE (table_name = 'invoices' AND column_name IN ('tax_rate_ppm', 'reminder_snoozed_until'))
          OR (table_name = 'organization' AND column_name = 'reminder_config_json')
          OR (table_name = 'recurring_schedules' AND column_name IN ('end_date', 'max_runs'))`
    );
    expect(colsBefore.rows).toHaveLength(5);

    const downSql = fs.readFileSync(
      path.resolve(process.cwd(), 'drizzle/rollback/0008_wave1_tax_reminders_recurring.down.sql'),
      'utf8'
    );
    await dbHandle.client.exec(downSql);

    const colsAfterDown = await dbHandle.client.query<{ column_name: string }>(
      `SELECT column_name FROM information_schema.columns
       WHERE column_name IN ('tax_rate_ppm', 'reminder_snoozed_until', 'reminder_config_json', 'end_date', 'max_runs')`
    );
    expect(colsAfterDown.rows).toHaveLength(0);

    // Existing rows preserved with zero data loss
    const keptInv = await dbHandle.client.query<{ invoice_number: string }>(
      `SELECT invoice_number FROM invoices WHERE id = $1`,
      [inv.id]
    );
    expect(keptInv.rows[0]?.invoice_number).toBe('INV-0008-KEEP');

    // Re-apply 0008 up migration cleanly (and test idempotency by running it twice!)
    const upSql = fs.readFileSync(
      path.resolve(process.cwd(), 'drizzle/0008_wave1_tax_reminders_recurring.sql'),
      'utf8'
    );
    for (let pass = 0; pass < 2; pass += 1) {
      for (const stmt of upSql.split('--> statement-breakpoint')) {
        const trimmed = stmt.trim();
        if (trimmed) await dbHandle.client.exec(trimmed);
      }
    }

    const colsRestored = await dbHandle.client.query<{ column_name: string }>(
      `SELECT column_name FROM information_schema.columns
       WHERE column_name IN ('tax_rate_ppm', 'reminder_snoozed_until', 'reminder_config_json', 'end_date', 'max_runs')`
    );
    expect(colsRestored.rows).toHaveLength(5);
  });

  // =========================================================================
  // 2. English-Market Tax Presets, NZ Tax Year & Exact 3-Decimal Tax Math
  // =========================================================================
  it('includes AU, NZ, IE, and UK CIS 20% presets and computes NZ Apr 1 - Mar 31 tax year boundaries', () => {
    const byId = new Map(TAX_RATE_PRESETS.map((p) => [p.id, p]));
    expect(byId.get('au-gst')).toMatchObject({ regionCode: 'AU', ratePercent: 10, rateBps: 1000, ratePpm: 100_000 });
    expect(byId.get('nz-gst')).toMatchObject({ regionCode: 'NZ', ratePercent: 15, rateBps: 1500, ratePpm: 150_000 });
    expect(byId.get('ie-vat')).toMatchObject({ regionCode: 'IE', ratePercent: 23, rateBps: 2300, ratePpm: 230_000 });
    expect(byId.get('ie-vat-reduced')).toMatchObject({ regionCode: 'IE', ratePercent: 13.5, rateBps: 1350, ratePpm: 135_000 });
    expect(byId.get('gb-cis-20')).toMatchObject({
      regionCode: 'GB',
      ratePercent: 20,
      rateBps: 2000,
      ratePpm: 200_000,
      calculationMode: 'withholding',
    });

    expect(TAX_YEAR_REGIMES.map((r) => r.id)).toEqual(['calendar', 'uk', 'au', 'nz']);
    expect(getTaxYearBounds(2026, 'nz')).toMatchObject({
      startDate: '2026-04-01',
      endDate: '2027-03-31',
    });
    expect(isDateInTaxYear('2026-03-31', 2025, 'nz')).toBe(true);
    expect(isDateInTaxYear('2026-03-31', 2026, 'nz')).toBe(false);
    expect(isDateInTaxYear('2026-04-01', 2026, 'nz')).toBe(true);
    expect(isDateInTaxYear('2027-03-31', 2026, 'nz')).toBe(true);
    expect(isDateInTaxYear('2027-04-01', 2026, 'nz')).toBe(false);
  });

  it('persists and calculates exact 3-decimal primary tax rates (8.875% NYC & 9.975% QST) with legacy taxRateBps fallback', async () => {
    expect(percentToPpm(8.875)).toBe(88_750);
    expect(ppmToPercent(88_750)).toBe(8.875);
    expect(percentToPpm(9.975)).toBe(99_750);
    expect(ppmToPercent(99_750)).toBe(9.975);
    expect(resolveEffectiveTaxRatePercent(888, 88_750)).toBe(8.875);
    expect(resolveEffectiveTaxRatePercent(825, null)).toBe(8.25);

    const nycTotals = calculateInvoiceTotals(
      [{ id: '1', description: 'NYC Consulting', quantity: 1, unitType: 'flat', unitPrice: 1000, discount: 0, taxable: true }],
      'flat',
      0,
      8.875,
      0,
      0,
      'Sent',
      'USD',
      { ratePpm: 88_750 }
    );
    expect(nycTotals.taxTotal).toBe(88.75);
    expect(nycTotals.grandTotal).toBe(1088.75);

    const qstTotals = calculateInvoiceTotals(
      [{ id: '1', description: 'Montreal Service', quantity: 1, unitType: 'flat', unitPrice: 1000, discount: 0, taxable: true }],
      'flat',
      0,
      9.975,
      0,
      0,
      'Sent',
      'CAD',
      { ratePpm: 99_750 }
    );
    expect(qstTotals.taxTotal).toBe(99.75);
    expect(qstTotals.grandTotal).toBe(1099.75);

    // Round-trip through API + Postgres
    dbHandle = await createTestDb();
    const org = await seedWorkspace(dbHandle.db, { email: 'ppm@test.local', plan: 'pro' });
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValue(org);

    const createRes = await INVOICES_POST(
      jsonReq('http://localhost:3000/api/v1/invoices', 'POST', makeInvoicePayload({
        invoiceNumber: 'INV-NYC-8875',
        taxRate: 8.875,
      }))
    );
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as { invoice: Invoice };
    expect(created.invoice.taxRate).toBe(8.875);
    expect(created.invoice.taxRatePpm).toBe(88_750);
    expect(created.invoice.taxTotal).toBe(88.75);
    expect(created.invoice.grandTotal).toBe(1088.75);

    // Legacy row with NULL tax_rate_ppm falls back cleanly to tax_rate_bps
    const [legacyRow] = await dbHandle.db
      .insert(schema.invoices)
      .values({
        organizationId: org.organization.id,
        invoiceNumber: 'INV-LEGACY-BPS',
        publicToken: 'tok_legacy_bps_1234567890',
        status: 'Sent',
        issueDate: '2026-06-01',
        clientSnapshot: { name: 'Legacy Co', address: '1 Old St' },
        taxRateBps: 825,
        taxRatePpm: null,
        subtotalMu: 100_000,
        taxableSubtotalMu: 100_000,
        taxTotalMu: 8250,
        grandTotalMu: 108_250,
        balanceDueMu: 108_250,
      })
      .returning();

    const legacyGet = await INVOICE_GET(
      new Request(`http://localhost:3000/api/v1/invoices/${legacyRow.id}`),
      { params: Promise.resolve({ id: legacyRow.id }) }
    );
    expect(legacyGet.status).toBe(200);
    const legacyBody = (await legacyGet.json()) as { invoice: Invoice };
    expect(legacyBody.invoice.taxRate).toBe(8.25);
    expect(legacyBody.invoice.taxRatePpm).toBe(82_500);
  });

  // =========================================================================
  // 3. Expanded Standard CSV, QBO/Xero CSVs, Formula Neutralization & CRC32 ZIP
  // =========================================================================
  it('generates expanded standard CSV, QuickBooks Online CSV, and Xero CSV with formula-injection neutralization', () => {
    const inv = makeCsvInvoice({
      invoiceNumber: '=CMD("evil")',
      clientName: '+Danger, "LLC"',
      reverseCharge: true,
      withholdingRateBps: 2000,
      withholdingTaxTotal: 229.95,
    });

    const stdCsv = serializeInvoicesToCsv([inv]);
    expect(stdCsv.startsWith(UTF8_BOM)).toBe(true);
    expect(INVOICE_CSV_HEADERS).toContain('Document Type');
    expect(INVOICE_CSV_HEADERS).toContain('Tax Rate %');
    expect(INVOICE_CSV_HEADERS).toContain('Secondary Tax');
    expect(INVOICE_CSV_HEADERS).toContain('Withholding Tax');
    expect(INVOICE_CSV_HEADERS).toContain('Tax Exempt / Reverse Charge');
    expect(stdCsv).toContain("'=CMD");
    expect(stdCsv).toContain('Reverse Charge');
    expect(stdCsv).toContain('99.75');
    expect(stdCsv).toContain('229.95');

    const qboCsv = serializeInvoicesToQboCsv([inv]);
    expect(qboCsv.startsWith(UTF8_BOM)).toBe(true);
    expect(qboCsv.slice(1).split('\r\n')[0]).toBe(QBO_CSV_HEADERS.join(','));
    expect(qboCsv).toContain("'=CMD");
    expect(qboCsv).toContain('"\'+Danger, ""LLC"""');

    const xeroCsv = serializeInvoicesToXeroCsv([inv]);
    expect(xeroCsv.startsWith(UTF8_BOM)).toBe(true);
    expect(xeroCsv.slice(1).split('\r\n')[0]).toBe(XERO_CSV_HEADERS.join(','));
    expect(xeroCsv).toContain('Reverse Charge');
    expect(xeroCsv).toContain("'=CMD");
  });

  it('builds valid CRC32 STORE-mode ZIP archives with UTF-8 filenames and safe path sanitization', () => {
    const payloadA = Buffer.from('Hello FreeInvoice ZIP!', 'utf8');
    const payloadB = Buffer.from([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34]); // %PDF-1.4
    const zip = createStoreZip([
      { name: 'reports/tax-summary.csv', data: payloadA },
      { name: '../../evil\\..\\Invoice_001.pdf', data: payloadB },
      { name: 'reports/tax-summary.csv', data: Buffer.from('duplicate-name') },
    ]);

    // Verify PK\x03\x04 local header and PK\x05\x06 EOCD
    expect(zip.readUInt32LE(0)).toBe(0x04034b50);
    const parsed = parseStoreZipEntries(zip);
    expect(parsed).toHaveLength(3);
    expect(parsed[0].name).toBe('reports/tax-summary.csv');
    expect(parsed[0].method).toBe(0);
    expect(parsed[0].crc32).toBe(crc32(payloadA));
    expect(parsed[0].data.equals(payloadA)).toBe(true);
    // Path traversal sanitized
    expect(parsed[1].name).not.toContain('..');
    expect(parsed[1].name).not.toContain('\\');
    expect(parsed[1].data.equals(payloadB)).toBe(true);
    // Colliding filename deduplicated cleanly
    expect(parsed[2].name).not.toBe(parsed[0].name);
  });

  it('computes workspace Tax-Period Summary by currency/tax-type and builds 1-click Export Pack ZIP with org isolation', async () => {
    dbHandle = await createTestDb();
    const orgA = await seedWorkspace(dbHandle.db, { email: 'tax-a@test.local', plan: 'pro' });
    const orgB = await seedWorkspace(dbHandle.db, { email: 'tax-b@test.local', plan: 'pro' });

    const memStorage = makeMemoryStorage();
    setObjectStorageForTests(memStorage);
    vi.spyOn(pdfRenderMod, 'renderInvoicePdf').mockResolvedValue(Buffer.from('%PDF-1.4\nMOCKPDF'));

    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValue(orgA);

    // 1. Standard NYC 8.875% invoice in NZ 2026 tax year (2026-04-01 .. 2027-03-31)
    const inv1Res = await INVOICES_POST(
      jsonReq('http://localhost:3000/api/v1/invoices', 'POST', makeInvoicePayload({
        invoiceNumber: 'INV-TAX-1',
        date: '2026-06-15',
        currencyCode: 'USD',
        taxRate: 8.875,
        secondaryTaxLabel: 'Local',
        secondaryTaxRate: 1.5,
        withholdingRateBps: 1000,
      }))
    );
    expect(inv1Res.status).toBe(201);
    const inv1 = ((await inv1Res.json()) as { invoice: Invoice }).invoice;

    // Upload a supporting attachment for inv1
    const attKey = `attachments/${orgA.organization.id}/${inv1.id}/scope.pdf`;
    await memStorage.put(attKey, Buffer.from('%PDF-1.4\nSCOPE'), 'application/pdf');
    await dbHandle.db.insert(schema.invoiceAttachments).values({
      organizationId: orgA.organization.id,
      invoiceId: inv1.id,
      storageKey: attKey,
      fileName: 'scope.pdf',
      contentType: 'application/pdf',
      sizeBytes: 14,
      sha256: 'abc123',
    });

    // 2. Reverse-charge EUR invoice in same period
    const inv2Res = await INVOICES_POST(
      jsonReq('http://localhost:3000/api/v1/invoices', 'POST', makeInvoicePayload({
        invoiceNumber: 'INV-TAX-EU',
        date: '2026-09-01',
        currencyCode: 'EUR',
        currencySymbol: '€',
        taxRate: 19,
        reverseCharge: true,
      }))
    );
    expect(inv2Res.status).toBe(201);

    // 3. Draft invoice (must be excluded from tax summary)
    await INVOICES_POST(
      jsonReq('http://localhost:3000/api/v1/invoices', 'POST', makeInvoicePayload({
        invoiceNumber: 'INV-DRAFT-SKIP',
        date: '2026-09-05',
        status: 'Draft',
      }))
    );

    // 4. Org B invoice (must NEVER leak into Org A summary or ZIP!)
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(orgB);
    await INVOICES_POST(
      jsonReq('http://localhost:3000/api/v1/invoices', 'POST', makeInvoicePayload({
        invoiceNumber: 'INV-ORGB-SECRET',
        date: '2026-06-15',
      }))
    );

    // Query Tax Summary for Org A (NZ regime 2026: 2026-04-01 .. 2027-03-31)
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(orgA);
    const summaryRes = await TAX_SUMMARY_GET(
      new Request('http://localhost:3000/api/v1/reports/tax-summary?taxYear=2026&regime=nz')
    );
    expect(summaryRes.status).toBe(200);
    const summary = (await summaryRes.json()) as {
      period: { startDate: string; endDate: string; regime: string };
      byCurrency: Record<string, {
        invoiceCount: number;
        taxableSales: number;
        primaryTaxCollected: number;
        secondaryTaxCollected: number;
        withholdingTaxTotal: number;
        reverseChargeSales: number;
      }>;
    };
    expect(summary.period.startDate).toBe('2026-04-01');
    expect(summary.period.endDate).toBe('2027-03-31');
    expect(summary.byCurrency.USD.invoiceCount).toBe(1);
    expect(summary.byCurrency.USD.primaryTaxCollected).toBe(88.75);
    expect(summary.byCurrency.USD.secondaryTaxCollected).toBe(15);
    expect(summary.byCurrency.USD.withholdingTaxTotal).toBe(110.38); // 10% of 1103.75
    expect(summary.byCurrency.EUR.invoiceCount).toBe(1);
    expect(summary.byCurrency.EUR.reverseChargeSales).toBe(1000);
    expect(summary.byCurrency.EUR.primaryTaxCollected).toBe(0);

    // Download 1-click ZIP Pack for Org A
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(orgA);
    const zipRes = await EXPORT_PACK_GET(
      new Request('http://localhost:3000/api/v1/exports/pack?taxYear=2026&regime=nz&csvFormat=xero')
    );
    expect(zipRes.status).toBe(200);
    expect(zipRes.headers.get('content-type')).toBe('application/zip');
    const zipBuf = Buffer.from(await zipRes.arrayBuffer());
    const entries = parseStoreZipEntries(zipBuf);
    const names = entries.map((e) => e.name);

    expect(names).toContain('invoices/Invoice_INV-TAX-1.pdf');
    expect(names).toContain('invoices/Invoice_INV-TAX-EU.pdf');
    expect(names).toContain('attachments/INV-TAX-1/scope.pdf');
    expect(names).toContain('reports/tax-summary.csv');
    expect(names).toContain('ledgers/invoices-xero.csv');
    expect(names).toContain('ledgers/payments.csv');
    expect(names).toContain('ledgers/credit-notes.csv');
    expect(names).toContain('ledgers/clients.csv');
    // Zero Org B leak
    expect(names.some((n) => n.includes('INV-ORGB-SECRET'))).toBe(false);
  });

  // =========================================================================
  // 4. Multi-Select Batch Actions + Strict RBAC + Org Isolation + Audit Logs
  // =========================================================================
  it('enforces RBAC denial for Viewer/Approver/Member, isolates orgs, and audits batch mark_paid / send / export_zip', async () => {
    dbHandle = await createTestDb();
    const orgA = await seedWorkspace(dbHandle.db, { email: 'batch-a@test.local', plan: 'pro' });
    orgA.user.emailVerified = true;
    const orgB = await seedWorkspace(dbHandle.db, { email: 'batch-b@test.local', plan: 'pro' });
    const viewerA: OrgContext = { ...orgA, role: 'viewer' };
    const approverA: OrgContext = { ...orgA, role: 'approver' };
    const memberA: OrgContext = { ...orgA, role: 'member' };

    vi.spyOn(pdfRenderMod, 'renderInvoicePdf').mockResolvedValue(Buffer.from('%PDF-1.4\nBATCHPDF'));
    vi.spyOn(emailMod, 'sendInvoiceEmail').mockResolvedValue({ id: 'msg_batch_1' });

    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValue(orgA);
    const r1 = await INVOICES_POST(
      jsonReq('http://localhost:3000/api/v1/invoices', 'POST', makeInvoicePayload({
        invoiceNumber: 'INV-BATCH-1',
        status: 'Draft',
      }))
    );
    const r2 = await INVOICES_POST(
      jsonReq('http://localhost:3000/api/v1/invoices', 'POST', makeInvoicePayload({
        invoiceNumber: 'INV-BATCH-2',
        status: 'Sent',
      }))
    );
    const inv1 = ((await r1.json()) as { invoice: Invoice }).invoice;
    const inv2 = ((await r2.json()) as { invoice: Invoice }).invoice;

    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(orgB);
    const rB = await INVOICES_POST(
      jsonReq('http://localhost:3000/api/v1/invoices', 'POST', makeInvoicePayload({
        invoiceNumber: 'INV-BATCH-ORGB',
        status: 'Sent',
      }))
    );
    const invB = ((await rB.json()) as { invoice: Invoice }).invoice;

    // Viewer & Approver denied mark_paid AND send; Member denied mark_paid
    for (const denied of [viewerA, approverA, memberA]) {
      vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(denied);
      const res = await BATCH_POST(
        jsonReq('http://localhost:3000/api/v1/invoices/batch', 'POST', {
          action: 'mark_paid',
          invoiceIds: [inv2.id],
        })
      );
      expect(res.status).toBe(403);
    }

    for (const denied of [viewerA, approverA]) {
      vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(denied);
      const res = await BATCH_POST(
        jsonReq('http://localhost:3000/api/v1/invoices/batch', 'POST', {
          action: 'send',
          invoiceIds: [inv1.id],
        })
      );
      expect(res.status).toBe(403);
    }

    // Viewer CAN run read-only export_zip
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(viewerA);
    const viewerZip = await BATCH_POST(
      jsonReq('http://localhost:3000/api/v1/invoices/batch', 'POST', {
        action: 'export_zip',
        invoiceIds: [inv1.id, invB.id],
      })
    );
    expect(viewerZip.status).toBe(200);
    const viewerZipEntries = parseStoreZipEntries(Buffer.from(await viewerZip.arrayBuffer()));
    expect(viewerZipEntries.some((e) => e.name.includes('INV-BATCH-1'))).toBe(true);
    expect(viewerZipEntries.some((e) => e.name.includes('INV-BATCH-ORGB'))).toBe(false);

    // Owner marks inv2 paid (cross-org invB safely skipped!)
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(orgA);
    const paidRes = await BATCH_POST(
      jsonReq('http://localhost:3000/api/v1/invoices/batch', 'POST', {
        action: 'mark_paid',
        invoiceIds: [inv2.id, invB.id],
      })
    );
    expect(paidRes.status).toBe(200);
    const paidBody = (await paidRes.json()) as { succeeded: string[]; skipped: Array<{ id: string }> };
    expect(paidBody.succeeded).toEqual([inv2.id]);
    expect(paidBody.skipped.some((s) => s.id === invB.id)).toBe(true);

    // Verify invB untouched and audit_logs recorded for inv2
    const [invBRow] = await dbHandle.db
      .select()
      .from(schema.invoices)
      .where(eq(schema.invoices.id, invB.id));
    expect(invBRow.status).toBe('Sent');

    const logs = await dbHandle.db
      .select()
      .from(schema.auditLogs)
      .where(eq(schema.auditLogs.organizationId, orgA.organization.id));
    expect(logs.some((l) => l.action === 'invoice.batch_marked_paid' && l.entityId === inv2.id)).toBe(true);

    // Owner batch-sends inv1 (Draft -> Sent)
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(orgA);
    const sendRes = await BATCH_POST(
      jsonReq('http://localhost:3000/api/v1/invoices/batch', 'POST', {
        action: 'send',
        invoiceIds: [inv1.id],
      })
    );
    expect(sendRes.status).toBe(200);
    const sendBody = (await sendRes.json()) as { succeeded: string[] };
    expect(sendBody.succeeded).toEqual([inv1.id]);
    const [inv1After] = await dbHandle.db
      .select()
      .from(schema.invoices)
      .where(eq(schema.invoices.id, inv1.id));
    expect(inv1After.status).toBe('Sent');
  });

  // =========================================================================
  // 5. Custom Reminders + ACH Snooze + Recurring endDate/maxRuns + PDF Attach
  // =========================================================================
  it('honors custom org reminder offsets/templates, skips ACH-snoozed invoices, enforces recurring endDate/maxRuns, and attaches PDF on recurring auto-send', async () => {
    expect(resolveReminderBucket('2026-12-28', '2026-12-23', [-5, 0, 5])).toBe('-5d');
    expect(resolveReminderBucket('2026-12-23', '2026-12-23', [-5, 0, 5])).toBe('0d');
    expect(resolveReminderBucket('2026-12-18', '2026-12-23', [-5, 0, 5])).toBe('+5d');
    expect(resolveReminderBucket('2026-12-22', '2026-12-23', [-5, 0, 5])).toBeNull();

    dbHandle = await createTestDb();
    const org = await seedWorkspace(dbHandle.db, { email: 'ar-w1@test.local', plan: 'pro' });
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValue(org);

    // Configure custom reminder offsets via API
    const cfgPut = await REMINDERS_CONFIG_PUT(
      jsonReq('http://localhost:3000/api/v1/reminders/config', 'PUT', {
        offsets: [-5, 3],
        subjectTemplate: 'Custom Reminder for {{invoiceNumber}}',
        bodyTemplate: 'Please review invoice {{invoiceNumber}} ({{amount}}).',
      })
    );
    expect(cfgPut.status).toBe(200);

    const cfgGet = await REMINDERS_CONFIG_GET(
      new Request('http://localhost:3000/api/v1/reminders/config')
    );
    expect(cfgGet.status).toBe(200);
    const cfgData = (await cfgGet.json()) as { config: { offsets: number[]; subjectTemplate?: string } };
    expect(cfgData.config.offsets).toEqual([-5, 3]);

    // Seed two invoices both 3 days past due on 2026-07-10 (dueDate 2026-07-07)
    // invActive: NOT snoozed -> should fire custom +3d reminder
    // invSnoozed: reminderSnoozedUntil = 2026-07-15 (> 2026-07-10) -> must be skipped!
    const [invActive] = await dbHandle.db
      .insert(schema.invoices)
      .values({
        organizationId: org.organization.id,
        invoiceNumber: 'INV-REM-ACTIVE',
        publicToken: 'tok_rem_active_1234567890',
        status: 'Sent',
        issueDate: '2026-06-20',
        dueDate: '2026-07-07',
        clientSnapshot: { name: 'Active Client', email: 'active@client.test', address: '1 A St' },
        grandTotalMu: 50_000,
        balanceDueMu: 50_000,
        reminderEnabled: true,
      })
      .returning();

    const [invSnoozed] = await dbHandle.db
      .insert(schema.invoices)
      .values({
        organizationId: org.organization.id,
        invoiceNumber: 'INV-REM-SNOOZED',
        publicToken: 'tok_rem_snoozed_1234567890',
        status: 'Sent',
        issueDate: '2026-06-20',
        dueDate: '2026-07-07',
        clientSnapshot: { name: 'ACH Client', email: 'ach@client.test', address: '2 B St' },
        grandTotalMu: 50_000,
        balanceDueMu: 50_000,
        reminderEnabled: true,
      })
      .returning();

    // Snooze invSnoozed via PATCH API
    const snoozeRes = await INVOICE_PATCH(
      jsonReq(`http://localhost:3000/api/v1/invoices/${invSnoozed.id}`, 'PATCH', {
        reminderSnoozedUntil: '2026-07-15',
      }),
      { params: Promise.resolve({ id: invSnoozed.id }) }
    );
    expect(snoozeRes.status).toBe(200);

    // Create recurring schedule with maxRuns = 1, endDate = 2026-07-20, autoSend = true
    const recRes = await RECURRING_POST(
      jsonReq('http://localhost:3000/api/v1/recurring', 'POST', {
        sourceInvoiceId: invActive.id,
        frequency: 'monthly',
        nextRunDate: '2026-07-10',
        autoSend: true,
        endDate: '2026-07-20',
        maxRuns: 1,
      })
    );
    expect(recRes.status).toBe(201);
    const recSchedule = ((await recRes.json()) as { schedule: { id: string; maxRuns: number; endDate: string } }).schedule;
    expect(recSchedule.maxRuns).toBe(1);
    expect(recSchedule.endDate).toBe('2026-07-20');

    const remSpy = vi
      .spyOn(remindersEmailMod, 'sendReminderEmail')
      .mockResolvedValue({ id: 'rem_custom_1', delivered: true });
    const recSpy = vi
      .spyOn(remindersEmailMod, 'sendRecurringInvoiceNoticeEmail')
      .mockResolvedValue({ id: 'rec_pdf_1', delivered: true });
    vi.spyOn(pdfRenderMod, 'renderInvoicePdf').mockResolvedValue(Buffer.from('%PDF-1.4\nRECURRINGPDF'));

    const run = await runArAutomation(new Date('2026-07-10T12:00:00Z'));
    expect(run.reminders.sent).toBe(1);
    expect(remSpy).toHaveBeenCalledTimes(1);
    expect(remSpy.mock.calls[0][0]).toMatchObject({
      to: 'active@client.test',
      bucket: '+3d',
      subjectTemplate: 'Custom Reminder for {{invoiceNumber}}',
    });

    // Recurring invoice generated, auto-sent WITH rendered PDF buffer, and schedule auto-deactivated after maxRuns=1!
    expect(run.recurring.generated).toBe(1);
    expect(run.recurring.sent).toBe(1);
    expect(recSpy).toHaveBeenCalledTimes(1);
    expect(recSpy.mock.calls[0][0].pdfBuffer?.toString('utf8')).toContain('%PDF-1.4');
    expect(recSpy.mock.calls[0][0].pdfFilename).toMatch(/\.pdf$/);

    const [schedAfter] = await dbHandle.db
      .select()
      .from(schema.recurringSchedules)
      .where(eq(schema.recurringSchedules.id, recSchedule.id));
    expect(schedAfter.runCount).toBe(1);
    expect(schedAfter.active).toBe(false);

    // Also verify endDate auto-deactivation when nextRunDate > endDate
    const [endDateSched] = await dbHandle.db
      .insert(schema.recurringSchedules)
      .values({
        organizationId: org.organization.id,
        sourceInvoiceId: invActive.id,
        frequency: 'monthly',
        nextRunDate: '2026-07-10',
        endDate: '2026-07-05',
        active: true,
      })
      .returning();

    const run2 = await runArAutomation(new Date('2026-07-10T13:00:00Z'));
    expect(run2.recurring.generated).toBe(0);
    const [endDateAfter] = await dbHandle.db
      .select()
      .from(schema.recurringSchedules)
      .where(eq(schema.recurringSchedules.id, endDateSched.id));
    expect(endDateAfter.active).toBe(false);
  });

  // =========================================================================
  // 6. Email Supporting Attachments (<= 10 MB direct attach vs > 10 MB links)
  // =========================================================================
  it('attaches supporting invoice files directly when <= 10 MB and falls back to safe download links when > 10 MB', async () => {
    dbHandle = await createTestDb();
    const org = await seedWorkspace(dbHandle.db, { email: 'att-mail@test.local', plan: 'pro' });
    org.user.emailVerified = true;
    const memStorage = makeMemoryStorage();
    setObjectStorageForTests(memStorage);
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValue(org);
    vi.spyOn(pdfRenderMod, 'renderInvoicePdf').mockResolvedValue(Buffer.from('%PDF-1.4\nMAINPDF'));
    const sendSpy = vi.spyOn(emailMod, 'sendInvoiceEmail').mockResolvedValue({ id: 'em_att_1' });

    const r = await INVOICES_POST(
      jsonReq('http://localhost:3000/api/v1/invoices', 'POST', makeInvoicePayload({
        invoiceNumber: 'INV-ATT-MAIL',
        status: 'Draft',
      }))
    );
    const inv = ((await r.json()) as { invoice: Invoice }).invoice;

    // Case A: Small attachment (under 10 MB cap) -> attached directly
    const smallKey = `attachments/${org.organization.id}/${inv.id}/sow.pdf`;
    const smallBuf = Buffer.from('%PDF-1.4\nSMALL_SOW');
    await memStorage.put(smallKey, smallBuf, 'application/pdf');
    const [smallAtt] = await dbHandle.db
      .insert(schema.invoiceAttachments)
      .values({
        organizationId: org.organization.id,
        invoiceId: inv.id,
        storageKey: smallKey,
        fileName: 'sow.pdf',
        contentType: 'application/pdf',
        sizeBytes: smallBuf.byteLength,
        sha256: 'smallhash',
      })
      .returning();

    const resA = await SEND_EMAIL_POST(
      jsonReq(`http://localhost:3000/api/v1/invoices/${inv.id}/send-email`, 'POST', {
        to: 'client@example.test',
        note: 'See attached SOW',
      }),
      { params: Promise.resolve({ id: inv.id }) }
    );
    expect(resA.status).toBe(200);
    expect(sendSpy).toHaveBeenCalledTimes(1);
    expect(sendSpy.mock.calls[0][0].extraAttachments).toHaveLength(1);
    expect(sendSpy.mock.calls[0][0].extraAttachments?.[0].filename).toBe('sow.pdf');
    expect(sendSpy.mock.calls[0][0].attachmentLinks ?? []).toHaveLength(0);

    // Case B: Combined attachments exceed 10 MB -> PDF only + safe download links in email body
    const bigKey1 = `attachments/${org.organization.id}/${inv.id}/photo1.jpg`;
    const bigKey2 = `attachments/${org.organization.id}/${inv.id}/photo2.jpg`;
    const sixMb = Buffer.alloc(6 * 1024 * 1024, 0x41);
    await memStorage.put(bigKey1, sixMb, 'image/jpeg');
    await memStorage.put(bigKey2, sixMb, 'image/jpeg');
    await dbHandle.db.insert(schema.invoiceAttachments).values([
      {
        organizationId: org.organization.id,
        invoiceId: inv.id,
        storageKey: bigKey1,
        fileName: 'photo1.jpg',
        contentType: 'image/jpeg',
        sizeBytes: sixMb.byteLength,
        sha256: 'bighash1',
      },
      {
        organizationId: org.organization.id,
        invoiceId: inv.id,
        storageKey: bigKey2,
        fileName: 'photo2.jpg',
        contentType: 'image/jpeg',
        sizeBytes: sixMb.byteLength,
        sha256: 'bighash2',
      },
    ]);

    const resB = await SEND_EMAIL_POST(
      jsonReq(`http://localhost:3000/api/v1/invoices/${inv.id}/send-email`, 'POST', {
        to: 'client@example.test',
        note: 'Photos linked',
      }),
      { params: Promise.resolve({ id: inv.id }) }
    );
    expect(resB.status).toBe(200);
    expect(sendSpy).toHaveBeenCalledTimes(2);
    expect(sendSpy.mock.calls[1][0].extraAttachments ?? []).toHaveLength(0);
    expect(sendSpy.mock.calls[1][0].attachmentLinks).toHaveLength(3);
    expect(sendSpy.mock.calls[1][0].attachmentLinks?.[0].url).toContain(
      `/api/i/${inv.publicToken}/attachments/${smallAtt.id}`
    );
  });

  // =========================================================================
  // 7. 3-Tab Zero-Login Client Hub (/s/[token]) Isolation
  // =========================================================================
  it('populates 3-tab Client Hub (Open Balances, Paid & Receipts, Estimates) and strictly excludes Drafts & Voided/Cancelled records', async () => {
    dbHandle = await createTestDb();
    const org = await seedWorkspace(dbHandle.db, { email: 'hub@test.local', plan: 'pro' });
    const statementToken = 'stmt_hub_token_1234567890abcdef';

    const [client] = await dbHandle.db
      .insert(schema.clients)
      .values({
        organizationId: org.organization.id,
        name: 'Hub Client',
        email: 'hub@client.test',
        address: '10 Bay St',
        statementToken,
      })
      .returning();

    const now = new Date('2026-07-01T10:00:00Z');
    const [paidInv] = await dbHandle.db
      .insert(schema.invoices)
      .values([
        // 1. Open Sent invoice -> Open Balances
        {
          organizationId: org.organization.id,
          clientId: client.id,
          invoiceNumber: 'INV-HUB-OPEN',
          publicToken: 'tok_hub_open_1234567890',
          status: 'Sent',
          sentAt: now,
          issueDate: '2026-06-20',
          dueDate: '2026-07-05',
          clientSnapshot: { name: 'Hub Client', address: '10 Bay St' },
          grandTotalMu: 40_000,
          balanceDueMu: 40_000,
        },
        // 2. Paid invoice -> Paid & Receipts
        {
          organizationId: org.organization.id,
          clientId: client.id,
          invoiceNumber: 'INV-HUB-PAID',
          publicToken: 'tok_hub_paid_1234567890',
          status: 'Paid',
          sentAt: now,
          issueDate: '2026-05-10',
          clientSnapshot: { name: 'Hub Client', address: '10 Bay St' },
          grandTotalMu: 30_000,
          amountPaidMu: 30_000,
          balanceDueMu: 0,
        },
        // 3. Sent Estimate -> Estimates
        {
          organizationId: org.organization.id,
          clientId: client.id,
          invoiceNumber: 'EST-HUB-SENT',
          publicToken: 'tok_hub_est_1234567890',
          status: 'Sent',
          sentAt: now,
          issueDate: '2026-06-25',
          dueDate: '2026-07-25',
          clientSnapshot: { name: 'Hub Client', address: '10 Bay St' },
          issuerSnapshot: {
            name: 'Sender LLC',
            ownerName: 'Owner',
            email: 'owner@sender.test',
            phone: '',
            website: '',
            address: '',
            documentType: 'estimate',
          },
          grandTotalMu: 120_000,
          balanceDueMu: 120_000,
        },
        // 4. Unsent Draft Invoice -> MUST BE EXCLUDED from all 3 tabs!
        {
          organizationId: org.organization.id,
          clientId: client.id,
          invoiceNumber: 'INV-HUB-DRAFT-SECRET',
          publicToken: 'tok_hub_draft_1234567890',
          status: 'Draft',
          sentAt: null,
          issueDate: '2026-06-28',
          clientSnapshot: { name: 'Hub Client', address: '10 Bay St' },
          grandTotalMu: 99_000,
          balanceDueMu: 99_000,
        },
        // 5. Unsent Draft Estimate -> MUST BE EXCLUDED!
        {
          organizationId: org.organization.id,
          clientId: client.id,
          invoiceNumber: 'EST-HUB-DRAFT-SECRET',
          publicToken: 'tok_hub_est_draft_1234567890',
          status: 'Draft',
          sentAt: null,
          issueDate: '2026-06-28',
          clientSnapshot: { name: 'Hub Client', address: '10 Bay St' },
          issuerSnapshot: {
            name: 'Sender LLC',
            ownerName: 'Owner',
            email: 'owner@sender.test',
            phone: '',
            website: '',
            address: '',
            documentType: 'estimate',
          },
          grandTotalMu: 88_000,
          balanceDueMu: 88_000,
        },
        // 6. Voided/Cancelled invoice -> MUST BE EXCLUDED!
        {
          organizationId: org.organization.id,
          clientId: client.id,
          invoiceNumber: 'INV-HUB-VOID-SECRET',
          publicToken: 'tok_hub_void_1234567890',
          status: 'Cancelled',
          sentAt: now,
          voidedAt: now,
          issueDate: '2026-05-01',
          clientSnapshot: { name: 'Hub Client', address: '10 Bay St' },
          grandTotalMu: 50_000,
          balanceDueMu: 0,
        },
        // 7. Reverted Draft invoice (previously Sent so sentAt is non-null!) -> MUST BE EXCLUDED!
        {
          organizationId: org.organization.id,
          clientId: client.id,
          invoiceNumber: 'INV-HUB-REVERTED-DRAFT',
          publicToken: 'tok_hub_rev_draft_1234567890',
          status: 'Draft',
          sentAt: now,
          issueDate: '2026-06-22',
          dueDate: '2026-07-10',
          clientSnapshot: { name: 'Hub Client', address: '10 Bay St' },
          grandTotalMu: 60_000,
          balanceDueMu: 60_000,
        },
        // 8. Reverted Draft estimate (previously Sent so sentAt is non-null!) -> MUST BE EXCLUDED!
        {
          organizationId: org.organization.id,
          clientId: client.id,
          invoiceNumber: 'EST-HUB-REVERTED-DRAFT',
          publicToken: 'tok_hub_est_rev_draft_1234567890',
          status: 'Draft',
          sentAt: now,
          issueDate: '2026-06-26',
          clientSnapshot: { name: 'Hub Client', address: '10 Bay St' },
          issuerSnapshot: {
            name: 'Sender LLC',
            ownerName: 'Owner',
            email: 'owner@sender.test',
            phone: '',
            website: '',
            address: '',
            documentType: 'estimate',
          },
          grandTotalMu: 75_000,
          balanceDueMu: 75_000,
        },
      ])
      .returning();

    // Add a payment receipt record on the paid invoice
    const paidRow = (
      await dbHandle.db
        .select()
        .from(schema.invoices)
        .where(eq(schema.invoices.invoiceNumber, 'INV-HUB-PAID'))
    )[0];
    expect(paidInv).toBeTruthy();
    await dbHandle.db.insert(schema.payments).values({
      organizationId: org.organization.id,
      invoiceId: paidRow.id,
      direction: 'inbound',
      provider: 'manual',
      idempotencyKey: 'hub_paid_1',
      amountMu: 30_000,
      currencyCode: 'USD',
      method: 'ach',
      reference: 'ACH-9981',
      status: 'succeeded',
      paidAt: now,
    });

    const bundle = await loadPublicStatementByToken(statementToken);
    expect(bundle).not.toBeNull();
    expect(bundle!.openInvoices.map((i) => i.invoiceNumber)).toEqual(['INV-HUB-OPEN']);
    expect(bundle!.paidInvoices.map((i) => i.invoiceNumber)).toEqual(['INV-HUB-PAID']);
    expect(bundle!.paidInvoices[0].payments).toHaveLength(1);
    expect(bundle!.paidInvoices[0].payments[0]).toMatchObject({
      amount: 300,
      method: 'ach',
      reference: 'ACH-9981',
    });
    expect(bundle!.estimates.map((e) => e.invoiceNumber)).toEqual(['EST-HUB-SENT']);

    // Verify zero Draft/Voided leakage across all 3 collections
    const allExposedNumbers = [
      ...bundle!.openInvoices.map((i) => i.invoiceNumber),
      ...bundle!.paidInvoices.map((i) => i.invoiceNumber),
      ...bundle!.estimates.map((e) => e.invoiceNumber),
    ];
    expect(allExposedNumbers).not.toContain('INV-HUB-DRAFT-SECRET');
    expect(allExposedNumbers).not.toContain('EST-HUB-DRAFT-SECRET');
    expect(allExposedNumbers).not.toContain('INV-HUB-VOID-SECRET');
    expect(allExposedNumbers).not.toContain('INV-HUB-REVERTED-DRAFT');
    expect(allExposedNumbers).not.toContain('EST-HUB-REVERTED-DRAFT');
    // Verify reverted Draft balance is NOT counted in openBalanceByCurrency either
    expect(bundle!.openBalanceByCurrency.USD?.balanceDueMu).toBe(40_000);
  });

  // =========================================================================
  // 8. Post-read ZIP attachment byte cap + Ledger-backed PATCH snooze persistence
  // =========================================================================
  it('enforces post-read actual buffer byte cap in export-pack and batch ZIP builders and persists reminderSnoozedUntil on ledger-backed PATCH', async () => {
    dbHandle = await createTestDb();
    const org = await seedWorkspace(dbHandle.db, { email: 'cap-ledger@test.local', plan: 'pro' });
    const memStorage = makeMemoryStorage();
    setObjectStorageForTests(memStorage);
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValue(org);
    vi.spyOn(pdfRenderMod, 'renderInvoicePdf').mockResolvedValue(Buffer.from('%PDF-1.4\nCAPTEST'));

    const createRes = await INVOICES_POST(
      jsonReq('http://localhost:3000/api/v1/invoices', 'POST', makeInvoicePayload({
        invoiceNumber: 'INV-CAP-LEDGER',
        date: '2026-06-15',
        status: 'Sent',
      }))
    );
    expect(createRes.status).toBe(201);
    const inv = ((await createRes.json()) as { invoice: Invoice }).invoice;

    // Seed attachment whose DB sizeBytes is small (100 bytes), but actual stored buffer is 26 MB (> 25 MB cap)
    const oversizedKey = `attachments/${org.organization.id}/${inv.id}/oversized.pdf`;
    const oversizedBuf = Buffer.alloc(26 * 1024 * 1024, 0x25);
    await memStorage.put(oversizedKey, oversizedBuf, 'application/pdf');
    await dbHandle.db.insert(schema.invoiceAttachments).values({
      organizationId: org.organization.id,
      invoiceId: inv.id,
      storageKey: oversizedKey,
      fileName: 'oversized.pdf',
      contentType: 'application/pdf',
      sizeBytes: 100, // stale/spoofed metadata smaller than actual stored blob
      sha256: 'oversizedhash',
    });

    // Export pack must omit oversized buffer post-read and include README notice
    const packRes = await EXPORT_PACK_GET(
      new Request('http://localhost:3000/api/v1/exports/pack?taxYear=2026&regime=calendar')
    );
    expect(packRes.status).toBe(200);
    const packEntries = parseStoreZipEntries(Buffer.from(await packRes.arrayBuffer()));
    expect(packEntries.some((e) => e.name.includes('oversized.pdf'))).toBe(false);
    expect(packEntries.some((e) => e.name === 'README_EXPORT_SUMMARY.txt')).toBe(true);

    // Batch export_zip must also omit oversized buffer post-read
    const batchZipRes = await BATCH_POST(
      jsonReq('http://localhost:3000/api/v1/invoices/batch', 'POST', {
        action: 'export_zip',
        invoiceIds: [inv.id],
      })
    );
    expect(batchZipRes.status).toBe(200);
    const batchEntries = parseStoreZipEntries(Buffer.from(await batchZipRes.arrayBuffer()));
    expect(batchEntries.some((e) => e.name.includes('oversized.pdf'))).toBe(false);

    // Seed a partial payment so ledgerExists === true, then PATCH status + reminderSnoozedUntil together
    await dbHandle.db.insert(schema.payments).values({
      organizationId: org.organization.id,
      invoiceId: inv.id,
      direction: 'inbound',
      provider: 'manual',
      idempotencyKey: 'partial_ledger_snooze_1',
      amountMu: 10_000,
      currencyCode: 'USD',
      method: 'ach',
      status: 'succeeded',
    });

    const patchLedgerRes = await INVOICE_PATCH(
      jsonReq(`http://localhost:3000/api/v1/invoices/${inv.id}`, 'PATCH', {
        status: 'Overdue',
        reminderSnoozedUntil: '2026-08-15',
      }),
      { params: Promise.resolve({ id: inv.id }) }
    );
    expect(patchLedgerRes.status).toBe(200);
    const patchLedgerBody = (await patchLedgerRes.json()) as { invoice: Invoice };
    expect(patchLedgerBody.invoice.status).toBe('Overdue');
    expect(patchLedgerBody.invoice.reminderSnoozedUntil).toBe('2026-08-15');

    // Also test ledger-backed Paid settlement combined with clearing snooze
    const patchPaidRes = await INVOICE_PATCH(
      jsonReq(`http://localhost:3000/api/v1/invoices/${inv.id}`, 'PATCH', {
        status: 'Paid',
        reminderSnoozedUntil: null,
      }),
      { params: Promise.resolve({ id: inv.id }) }
    );
    expect(patchPaidRes.status).toBe(200);
    const patchPaidBody = (await patchPaidRes.json()) as { invoice: Invoice };
    expect(patchPaidBody.invoice.status).toBe('Paid');
    expect(patchPaidBody.invoice.reminderSnoozedUntil).toBeNull();
  });

  // =========================================================================
  // 8. Ensure PUT /invoices/[id] preserves exact taxRatePpm & snooze updates
  // =========================================================================
  it('updates taxRatePpm cleanly via PUT /api/v1/invoices/[id] and returns exact rates in GET /api/v1/invoices', async () => {
    dbHandle = await createTestDb();
    const org = await seedWorkspace(dbHandle.db, { email: 'put-ppm@test.local', plan: 'pro' });
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValue(org);

    const createRes = await INVOICES_POST(
      jsonReq('http://localhost:3000/api/v1/invoices', 'POST', makeInvoicePayload({
        invoiceNumber: 'INV-PUT-PPM',
        taxRate: 8.875,
        status: 'Draft',
      }))
    );
    const created = ((await createRes.json()) as { invoice: Invoice }).invoice;

    const putRes = await INVOICE_PUT(
      jsonReq(`http://localhost:3000/api/v1/invoices/${created.id}`, 'PUT', makeInvoicePayload({
        invoiceNumber: 'INV-PUT-PPM',
        taxRate: 9.975,
        status: 'Draft',
        reminderSnoozedUntil: '2026-07-30',
      })),
      { params: Promise.resolve({ id: created.id }) }
    );
    expect(putRes.status).toBe(200);
    const updated = ((await putRes.json()) as { invoice: Invoice }).invoice;
    expect(updated.taxRate).toBe(9.975);
    expect(updated.taxRatePpm).toBe(99_750);
    expect(updated.taxTotal).toBe(99.75);
    expect(updated.reminderSnoozedUntil).toBe('2026-07-30');

    const listRes = await INVOICES_GET(new Request('http://localhost:3000/api/v1/invoices'));
    expect(listRes.status).toBe(200);
    const list = ((await listRes.json()) as { invoices: Invoice[] }).invoices;
    expect(list[0].taxRate).toBe(9.975);
    expect(list[0].reminderSnoozedUntil).toBe('2026-07-30');
  });
});
