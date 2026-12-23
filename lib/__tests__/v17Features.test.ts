import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  calculateInvoiceTotals,
  getDocumentLabels,
  getSecondaryTaxLabel,
  REVERSE_CHARGE_NOTICE,
} from '../calculations';
import { createBlankInvoice, sanitizeBackupPayload } from '../invoiceDefaults';
import { renderInvoicePdf, policyFor } from '../pdf/render';
import { runMigrationImport } from '../server/migration';
import { RenderRequestSchema } from '../server/renderRequest';
import { InvoiceWriteSchema, MigrationImportSchema } from '../server/schemas';
import {
  encodeInvoiceWrite,
  serializeInvoice,
  type InvoiceRow,
  type LineItemRow,
  type ProfileRow,
} from '../server/serializers';
import { createTestDb, seedWorkspace } from './helpers/testDb';
import { DEFAULT_BUSINESS_PROFILE } from '../storage';
import { ALL_TEMPLATE_STYLES, type Invoice, type LineItem } from '../types';
import { BoldTemplate } from '../../components/templates/BoldTemplate';
import { ClassicTemplate } from '../../components/templates/ClassicTemplate';
import { CompactTemplate } from '../../components/templates/CompactTemplate';
import { MinimalTemplate } from '../../components/templates/MinimalTemplate';
import { ModernTemplate } from '../../components/templates/ModernTemplate';

const item = (over: Partial<LineItem> = {}): LineItem => ({
  id: 'i1',
  description: 'Consulting Services',
  quantity: 1,
  unitType: 'service',
  unitPrice: 1000,
  discount: 0,
  taxable: true,
  ...over,
});

function sampleInvoice(over: Partial<Invoice> = {}): Invoice {
  const base = createBlankInvoice(
    { ...DEFAULT_BUSINESS_PROFILE, defaultCurrency: 'CAD', defaultCurrencySymbol: 'CA$' },
    'INV-2026-001',
    { withSampleItem: false, now: new Date(2026, 11, 22) }
  );
  return {
    ...base,
    clientName: 'Nordic Co',
    date: '2026-12-22',
    dueDate: '2027-01-21',
    lineItems: [item()],
    taxRate: 5,
    ...over,
  };
}

function toMockRows(
  encoded: ReturnType<typeof encodeInvoiceWrite>,
  id = 'inv-row-1'
): { row: InvoiceRow; lineRows: LineItemRow[] } {
  const now = new Date('2026-12-22T12:00:00.000Z');
  const row: InvoiceRow = {
    id,
    organizationId: 'org-1',
    createdByUserId: 'user-1',
    businessProfileId: encoded.invoiceValues.businessProfileId ?? null,
    clientId: encoded.invoiceValues.clientId ?? null,
    externalLocalId: null,
    invoiceNumber: encoded.invoiceValues.invoiceNumber,
    publicToken: 'tok_test_1234567890abcdef',
    status: encoded.invoiceValues.status ?? 'Draft',
    issueDate: encoded.invoiceValues.issueDate,
    dueDate: encoded.invoiceValues.dueDate ?? null,
    paymentTerms: encoded.invoiceValues.paymentTerms ?? 'Net 15 Days',
    currencyCode: encoded.invoiceValues.currencyCode ?? 'USD',
    currencySymbol: encoded.invoiceValues.currencySymbol ?? '$',
    templateStyle: encoded.invoiceValues.templateStyle ?? 'classic',
    invoiceLanguage: encoded.invoiceValues.invoiceLanguage ?? 'en',
    clientSnapshot: encoded.invoiceValues.clientSnapshot,
    issuerSnapshot: encoded.invoiceValues.issuerSnapshot ?? null,
    projectTitle: encoded.invoiceValues.projectTitle ?? '',
    poNumber: encoded.invoiceValues.poNumber ?? '',
    discountType: encoded.invoiceValues.discountType ?? 'flat',
    discountValue: encoded.invoiceValues.discountValue ?? 0,
    taxRateBps: encoded.invoiceValues.taxRateBps ?? 0,
    shippingFeeMu: encoded.invoiceValues.shippingFeeMu ?? 0,
    subtotalMu: encoded.invoiceValues.subtotalMu ?? 0,
    discountTotalMu: encoded.invoiceValues.discountTotalMu ?? 0,
    taxableSubtotalMu: encoded.invoiceValues.taxableSubtotalMu ?? 0,
    taxTotalMu: encoded.invoiceValues.taxTotalMu ?? 0,
    grandTotalMu: encoded.invoiceValues.grandTotalMu ?? 0,
    amountPaidMu: encoded.invoiceValues.amountPaidMu ?? 0,
    balanceDueMu: encoded.invoiceValues.balanceDueMu ?? 0,
    notes: encoded.invoiceValues.notes ?? '',
    paymentInstructions: encoded.invoiceValues.paymentInstructions ?? '',
    terms: encoded.invoiceValues.terms ?? '',
    paymentLink: encoded.invoiceValues.paymentLink ?? '',
    sentAt: null,
    cachedPdfStorageKey: null,
    pdfContentHash: null,
    lastViewedAt: null,
    voidedAt: null,
    voidReason: null,
    depositRequiredMu: null,
    estimateApprovedAt: null,
    estimateApprovedBy: null,
    convertedFromId: null,
    reminderEnabled: true,
    taxMode: 'exclusive',
    withholdingRateBps: 0,
    createdAt: now,
    updatedAt: now,
  };
  const lineRows: LineItemRow[] = encoded.lineItemValues.map((li, idx) => ({
    id: `li-${idx}`,
    invoiceId: id,
    organizationId: 'org-1',
    position: li.position,
    description: li.description ?? '',
    quantityMilli: li.quantityMilli ?? 1000,
    unitType: li.unitType ?? 'hour',
    unitPriceMu: li.unitPriceMu ?? 0,
    discountMu: li.discountMu ?? 0,
    taxable: li.taxable ?? false,
  }));
  return { row, lineRows };
}

const mockProfileRow: ProfileRow = {
  id: 'prof-1',
  organizationId: 'org-1',
  name: 'Maple Studio Inc.',
  ownerName: 'Alex',
  email: 'billing@maplestudio.test',
  emailVerified: true,
  emailVerifyTokenHash: null,
  emailVerifyPending: null,
  emailVerifyExpiresAt: null,
  phone: '+1 514 555 0100',
  website: 'https://maplestudio.test',
  address: '100 Rue Saint-Jacques, Montreal',
  taxId: 'GST-12345',
  logoStorageKey: null,
  logoContentType: null,
  logoUpdatedAt: null,
  defaultCurrency: 'CAD',
  defaultCurrencySymbol: 'CA$',
  defaultTaxRateBps: 500,
  defaultPaymentTerms: 'Net 30 Days',
  defaultNotes: '',
  defaultTerms: '',
  defaultTemplateStyle: 'classic',
  defaultInvoiceLanguage: 'en',
  defaultPaymentLink: '',
  brandAccentColor: '#111827',
  invoiceNumberPrefix: 'INV-',
  isDefault: true,
  createdAt: new Date('2026-12-01T00:00:00.000Z'),
  updatedAt: new Date('2026-12-01T00:00:00.000Z'),
};

describe('v17 dual tax & reverse charge calculations', () => {
  it('computes additive non-compound Canada dual tax (GST 5% + QST 9.975%)', () => {
    const t = calculateInvoiceTotals(
      [item({ unitPrice: 1000, taxable: true })],
      'flat',
      0,
      5,
      0,
      0,
      'Draft',
      'CAD',
      { secondaryTaxRate: 9.975 }
    );
    expect(t.taxableSubtotal).toBe(1000);
    expect(t.taxTotal).toBe(50);
    expect(t.secondaryTaxTotal).toBe(99.75);
    expect(t.grandTotal).toBe(1149.75);
    expect(t.balanceDue).toBe(1149.75);
  });

  it('rounds dual tax accurately per currency (CAD cents & mixed taxable discount)', () => {
    const small = calculateInvoiceTotals(
      [item({ unitPrice: 100, taxable: true })],
      'flat',
      0,
      5,
      0,
      0,
      'Draft',
      'CAD',
      { secondaryTaxRate: 9.975 }
    );
    expect(small.taxTotal).toBe(5);
    expect(small.secondaryTaxTotal).toBe(9.98);
    expect(small.grandTotal).toBe(114.98);

    const discounted = calculateInvoiceTotals(
      [
        item({ id: 't1', unitPrice: 100, taxable: true }),
        item({ id: 't2', unitPrice: 100, taxable: false }),
      ],
      'percent',
      10,
      5,
      10,
      20,
      'Sent',
      'CAD',
      { secondaryTaxRate: 9.975 }
    );
    expect(discounted.taxableSubtotal).toBe(90);
    expect(discounted.taxTotal).toBe(4.5);
    expect(discounted.secondaryTaxTotal).toBe(8.98);
    expect(discounted.grandTotal).toBe(203.48);
    expect(discounted.balanceDue).toBe(183.48);
  });

  it('forces both primary and secondary taxes to 0 under reverseCharge', () => {
    const t = calculateInvoiceTotals(
      [item({ unitPrice: 1000, taxable: true })],
      'flat',
      100,
      20,
      25,
      0,
      'Sent',
      'EUR',
      { reverseCharge: true, secondaryTaxRate: 9.975 }
    );
    expect(t.taxTotal).toBe(0);
    expect(t.secondaryTaxTotal).toBe(0);
    expect(t.grandTotal).toBe(925);
    expect(t.balanceDue).toBe(925);
  });

  it('preserves full backward compatibility when options are omitted', () => {
    const t = calculateInvoiceTotals([item({ unitPrice: 100 })], 'flat', 0, 10, 0, 0);
    expect(t.taxTotal).toBe(10);
    expect(t.secondaryTaxTotal).toBe(0);
    expect(t.grandTotal).toBe(110);
  });
});

describe('v17 document labels & secondary tax label helpers', () => {
  it('resolves document type headings and due date labels across languages', () => {
    const fallback = { title: 'INVOICE', dateDue: 'DATE DUE' };
    expect(getDocumentLabels(undefined, 'en', fallback).title).toBe('INVOICE');
    expect(getDocumentLabels(undefined, 'en', fallback).dateDue).toBe('DATE DUE');

    expect(getDocumentLabels('quote', 'en', fallback)).toMatchObject({
      title: 'QUOTE',
      dateDue: 'VALID UNTIL',
      serviceDate: 'SUPPLY / DELIVERY DATE',
    });
    expect(getDocumentLabels('estimate', 'en', fallback)).toMatchObject({
      title: 'ESTIMATE',
      dateDue: 'VALID UNTIL',
    });
    expect(getDocumentLabels('receipt', 'en', fallback)).toMatchObject({
      title: 'RECEIPT',
      dateDue: 'DATE',
    });
    expect(getDocumentLabels('quote', 'de', fallback).title).toBe('ANGEBOT');
    expect(getDocumentLabels('quote', 'fr', fallback).title).toBe('DEVIS');
    expect(getDocumentLabels('quote', 'es', fallback).title).toBe('PRESUPUESTO');
  });

  it('falls back to Tax 2 when secondary tax label is blank', () => {
    expect(getSecondaryTaxLabel('QST')).toBe('QST');
    expect(getSecondaryTaxLabel('   ')).toBe('Tax 2');
    expect(getSecondaryTaxLabel(undefined)).toBe('Tax 2');
  });
});

describe('v17 zero-migration serializers round-trip & Zod validation', () => {
  it('round-trips documentType, serviceDate, and 3-decimal QST 9.975% inside issuerSnapshot', () => {
    const input = InvoiceWriteSchema.parse({
      invoiceNumber: 'QT-2026-009',
      date: '2026-12-22',
      dueDate: '2027-01-21',
      paymentTerms: 'Net 30 Days',
      status: 'Sent',
      clientName: 'Quebec Client',
      clientAddress: 'Montreal, QC',
      documentType: 'quote',
      serviceDate: '2026-12-30',
      reverseCharge: false,
      secondaryTaxLabel: 'QST',
      secondaryTaxRate: 9.975,
      currencyCode: 'CAD',
      currencySymbol: 'CA$',
      taxRate: 5,
      lineItems: [
        { description: 'Build', quantity: 1, unitType: 'flat', unitPrice: 1000, discount: 0, taxable: true },
      ],
    });

    const encoded = encodeInvoiceWrite(input, {
      defaultProfile: mockProfileRow,
      verifiedClientId: null,
    });
    expect(encoded.invoiceValues.issuerSnapshot).toMatchObject({
      name: 'Maple Studio Inc.',
      documentType: 'quote',
      serviceDate: '2026-12-30',
      secondaryTaxLabel: 'QST',
      secondaryTaxRate: 9.975,
    });

    const { row, lineRows } = toMockRows(encoded);
    const out = serializeInvoice(row, lineRows);
    expect(out.documentType).toBe('quote');
    expect(out.serviceDate).toBe('2026-12-30');
    expect(out.reverseCharge).toBeUndefined();
    expect(out.secondaryTaxLabel).toBe('QST');
    expect(out.secondaryTaxRate).toBe(9.975);
    expect(out.taxTotal).toBe(50);
    expect(out.secondaryTaxTotal).toBe(99.75);
    expect(out.grandTotal).toBe(1149.75);
  });

  it('persists reverseCharge metadata even when defaultProfile is null and zeroes both taxes', () => {
    const input = InvoiceWriteSchema.parse({
      invoiceNumber: 'INV-EU-1',
      date: '2026-12-22',
      dueDate: '',
      status: 'Draft',
      clientName: 'Berlin GmbH',
      clientAddress: 'Berlin, DE',
      documentType: 'receipt',
      serviceDate: '2026-12-18',
      reverseCharge: true,
      secondaryTaxLabel: 'PST',
      secondaryTaxRate: 7,
      currencyCode: 'EUR',
      taxRate: 19,
      lineItems: [
        { description: 'Advisory', quantity: 1, unitType: 'flat', unitPrice: 500, discount: 0, taxable: true },
      ],
    });

    const encoded = encodeInvoiceWrite(input, {
      defaultProfile: null,
      verifiedClientId: null,
    });
    expect(encoded.invoiceValues.issuerSnapshot).toMatchObject({
      documentType: 'receipt',
      serviceDate: '2026-12-18',
      reverseCharge: true,
      secondaryTaxLabel: 'PST',
      secondaryTaxRate: 7,
    });
    const { row, lineRows } = toMockRows(encoded);
    const out = serializeInvoice(row, lineRows);
    expect(out.reverseCharge).toBe(true);
    expect(out.taxRate).toBe(19);
    expect(out.taxTotal).toBe(0);
    expect(out.secondaryTaxTotal).toBe(0);
    expect(out.grandTotal).toBe(500);
  });

  it('remains backward-compatible with older rows lacking issuerSnapshot fields', () => {
    const encoded = encodeInvoiceWrite(
      InvoiceWriteSchema.parse({
        invoiceNumber: 'INV-OLD-1',
        date: '2026-01-10',
        lineItems: [{ description: 'Legacy', quantity: 1, unitPrice: 200, taxable: true }],
        taxRate: 10,
      }),
      { defaultProfile: null, verifiedClientId: null }
    );
    expect(encoded.invoiceValues.issuerSnapshot).toBeNull();
    const { row, lineRows } = toMockRows(encoded);
    const out = serializeInvoice(row, lineRows);
    expect(out.documentType).toBeUndefined();
    expect(out.serviceDate).toBeUndefined();
    expect(out.reverseCharge).toBeUndefined();
    expect(out.secondaryTaxLabel).toBeUndefined();
    expect(out.secondaryTaxRate).toBeUndefined();
    expect(out.secondaryTaxTotal).toBe(0);
    expect(out.taxTotal).toBe(20);
    expect(out.grandTotal).toBe(220);
  });

  it('validates bounds (0..100) and enums in render, write, and migration schemas', () => {
    const valid = sampleInvoice({
      documentType: 'estimate',
      serviceDate: '2026-12-25',
      reverseCharge: false,
      secondaryTaxLabel: 'QST',
      secondaryTaxRate: 9.975,
    });
    expect(RenderRequestSchema.safeParse({ invoice: valid, profile: DEFAULT_BUSINESS_PROFILE }).success).toBe(true);

    expect(
      RenderRequestSchema.safeParse({
        invoice: sampleInvoice({ secondaryTaxRate: 101 }),
        profile: DEFAULT_BUSINESS_PROFILE,
      }).success
    ).toBe(false);
    expect(
      InvoiceWriteSchema.safeParse({
        invoiceNumber: 'INV-BAD',
        date: '2026-12-22',
        secondaryTaxRate: -1,
        lineItems: [],
      }).success
    ).toBe(false);
    expect(
      InvoiceWriteSchema.safeParse({
        invoiceNumber: 'INV-BAD2',
        date: '2026-12-22',
        serviceDate: '22-12-2026',
        lineItems: [],
      }).success
    ).toBe(false);
    expect(
      RenderRequestSchema.safeParse({
        invoice: { ...valid, documentType: 'proforma' },
        profile: DEFAULT_BUSINESS_PROFILE,
      }).success
    ).toBe(false);

    const mig = MigrationImportSchema.safeParse({
      source: 'json_backup',
      invoices: [valid],
    });
    expect(mig.success).toBe(true);
    if (mig.success) {
      expect(mig.data.invoices[0]).toMatchObject({
        documentType: 'estimate',
        serviceDate: '2026-12-25',
        secondaryTaxLabel: 'QST',
        secondaryTaxRate: 9.975,
      });
    }
  });
});

describe('v18 backup restore & cloud migration round-trip', () => {
  it('sanitizeBackupPayload preserves all 5 v17 fields and recomputes dual tax & reverseCharge', () => {
    const dualTaxInv = sampleInvoice({
      id: 'bkp-dual-1',
      invoiceNumber: 'QTE-0001',
      documentType: 'quote',
      serviceDate: '2026-12-30',
      reverseCharge: false,
      secondaryTaxLabel: 'QST',
      secondaryTaxRate: 9.975,
      currencyCode: 'CAD',
      currencySymbol: 'CA$',
      taxRate: 5,
      lineItems: [item({ unitPrice: 1000, taxable: true })],
    });
    const rcInv = sampleInvoice({
      id: 'bkp-rc-1',
      invoiceNumber: 'INV-0099',
      documentType: 'receipt',
      serviceDate: '2026-02-31', // impossible date should be repaired & omitted
      reverseCharge: true,
      taxRate: 19,
      secondaryTaxLabel: 'PST',
      secondaryTaxRate: 7,
      currencyCode: 'EUR',
      currencySymbol: '€',
      lineItems: [item({ unitPrice: 500, taxable: true })],
    });

    const res = sanitizeBackupPayload({
      version: '1.0',
      exportedAt: '2026-12-22T12:00:00.000Z',
      invoices: [dualTaxInv, rcInv],
    });
    expect(res.skippedCorrupt.total).toBe(0);
    expect(res.sanitized.invoices).toHaveLength(2);

    const outDual = res.sanitized.invoices[0];
    expect(outDual.documentType).toBe('quote');
    expect(outDual.serviceDate).toBe('2026-12-30');
    expect(outDual.reverseCharge).toBeUndefined();
    expect(outDual.secondaryTaxLabel).toBe('QST');
    expect(outDual.secondaryTaxRate).toBe(9.975);
    expect(outDual.taxTotal).toBe(50);
    expect(outDual.secondaryTaxTotal).toBe(99.75);
    expect(outDual.grandTotal).toBe(1149.75);

    const outRc = res.sanitized.invoices[1];
    expect(outRc.documentType).toBe('receipt');
    expect(outRc.serviceDate).toBeUndefined();
    expect(outRc.reverseCharge).toBe(true);
    expect(outRc.taxRate).toBe(19);
    expect(outRc.taxTotal).toBe(0);
    expect(outRc.secondaryTaxTotal).toBe(0);
    expect(outRc.grandTotal).toBe(500);
    expect(res.warnings.some((w) => w.includes('date'))).toBe(true);
  });

  it('runMigrationImport persists quote, serviceDate, GST 5% + QST 9.975%, and reverseCharge cleanly', async () => {
    const handle = await createTestDb();
    try {
      const ws = await seedWorkspace(handle.db, { plan: 'free' });
      const payload = MigrationImportSchema.parse({
        source: 'json_backup',
        chunkIndex: 0,
        claimTrial: false,
        invoices: [
          {
            id: 'mig-dual-1',
            invoiceNumber: 'QTE-2026-1',
            date: '2026-12-22',
            dueDate: '2027-01-21',
            clientName: 'Montreal Inc',
            documentType: 'quote',
            serviceDate: '2026-12-30',
            currencyCode: 'CAD',
            currencySymbol: 'CA$',
            taxRate: 5,
            secondaryTaxLabel: 'QST',
            secondaryTaxRate: 9.975,
            lineItems: [{ description: 'Build', quantity: 1, unitPrice: 1000, taxable: true }],
          },
          {
            id: 'mig-rc-1',
            invoiceNumber: 'INV-2026-2',
            date: '2026-12-22',
            clientName: 'Berlin GmbH',
            documentType: 'invoice',
            serviceDate: '2026-12-18',
            reverseCharge: true,
            currencyCode: 'EUR',
            currencySymbol: '€',
            taxRate: 19,
            secondaryTaxLabel: 'PST',
            secondaryTaxRate: 7,
            lineItems: [{ description: 'Advisory', quantity: 1, unitPrice: 500, taxable: true }],
          },
        ],
      });

      const imported = await runMigrationImport(ws, payload);
      expect(imported.imported.invoices).toBe(2);
      expect(imported.trial.activated).toBe(false);
      expect(imported.effectivePlan).toBe('free');

      const records = await ws.scoped.listInvoicesWithItems();
      const serialized = records.map((r) => serializeInvoice(r.invoice, r.lineItems));
      const dual = serialized.find((i) => i.invoiceNumber === 'QTE-2026-1')!;
      const rc = serialized.find((i) => i.invoiceNumber === 'INV-2026-2')!;

      expect(dual).toMatchObject({
        documentType: 'quote',
        serviceDate: '2026-12-30',
        secondaryTaxLabel: 'QST',
        secondaryTaxRate: 9.975,
        taxTotal: 50,
        secondaryTaxTotal: 99.75,
        grandTotal: 1149.75,
      });
      expect(dual.reverseCharge).toBeUndefined();

      expect(rc).toMatchObject({
        documentType: 'invoice',
        serviceDate: '2026-12-18',
        reverseCharge: true,
        taxRate: 19,
        taxTotal: 0,
        secondaryTaxTotal: 0,
        grandTotal: 500,
      });
    } finally {
      await handle.close();
    }
  });
});

describe('v17 templates & server PDF rendering', () => {
  const templates = [
    ['classic', ClassicTemplate],
    ['minimal', MinimalTemplate],
    ['compact', CompactTemplate],
    ['modern', ModernTemplate],
    ['bold', BoldTemplate],
  ] as const;

  it.each(templates)('%s template renders QUOTE, VALID UNTIL, serviceDate, and dual tax', (_name, Comp) => {
    const inv = sampleInvoice({
      documentType: 'quote',
      serviceDate: '2026-12-30',
      secondaryTaxLabel: 'QST',
      secondaryTaxRate: 9.975,
    });
    const html = renderToStaticMarkup(
      React.createElement(Comp, { invoice: inv, businessProfile: DEFAULT_BUSINESS_PROFILE })
    );
    expect(html).toContain('QUOTE');
    expect(html).toContain('VALID UNTIL');
    expect(html).toContain('SUPPLY / DELIVERY DATE');
    expect(html).toContain('Dec 30, 2026');
    expect(html).toContain('QST (9.975%)');
    expect(html).toContain('99.75');
    expect(html).toContain('1,149.75');
  });

  it.each(templates)('%s template prints EU reverse charge notice and zeroes tax', (_name, Comp) => {
    const inv = sampleInvoice({
      documentType: 'receipt',
      dueDate: '',
      reverseCharge: true,
      taxRate: 20,
      secondaryTaxLabel: 'QST',
      secondaryTaxRate: 9.975,
    });
    const html = renderToStaticMarkup(
      React.createElement(Comp, { invoice: inv, businessProfile: DEFAULT_BUSINESS_PROFILE })
    );
    expect(html).toContain('RECEIPT');
    expect(html).toContain(REVERSE_CHARGE_NOTICE);
    expect(html).not.toContain('QST (9.975%)');
    expect(html).not.toContain('1,149.75');
    expect(html).toContain('1,000.00');
  });

  it.each(ALL_TEMPLATE_STYLES)('renders valid PDF bytes with %s template for dual tax & reverse charge', async (style) => {
    const dualPdf = await renderInvoicePdf(
      sampleInvoice({
        templateStyle: style,
        documentType: 'estimate',
        serviceDate: '2026-12-30',
        secondaryTaxLabel: 'QST',
        secondaryTaxRate: 9.975,
      }),
      DEFAULT_BUSINESS_PROFILE,
      policyFor('pro')
    );
    expect(dualPdf.subarray(0, 5).toString()).toBe('%PDF-');
    expect(dualPdf.length).toBeGreaterThan(2_000);

    const rcPdf = await renderInvoicePdf(
      sampleInvoice({
        templateStyle: style,
        documentType: 'quote',
        serviceDate: '2026-12-30',
        reverseCharge: true,
        taxRate: 20,
        secondaryTaxLabel: 'PST',
        secondaryTaxRate: 7,
      }),
      DEFAULT_BUSINESS_PROFILE,
      policyFor('free')
    );
    expect(rcPdf.subarray(0, 5).toString()).toBe('%PDF-');
    expect(rcPdf.length).toBeGreaterThan(2_000);
  });
});
