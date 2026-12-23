import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  calculateInvoiceTotals,
  getReverseChargeNotice,
  getSmallBusinessNotice,
} from '../calculations';
import { createBlankInvoice, sanitizeBackupPayload } from '../invoiceDefaults';
import { renderInvoicePdf, policyFor } from '../pdf/render';
import { RenderRequestSchema } from '../server/renderRequest';
import { InvoiceWriteSchema } from '../server/schemas';
import { encodeInvoiceWrite, serializeInvoice, type InvoiceRow, type LineItemRow } from '../server/serializers';
import { DEFAULT_BUSINESS_PROFILE } from '../storage';
import type { BusinessProfile, Invoice } from '../types';
import {
  buildXRechnungFilename,
  buildXRechnungXml,
  canExportXRechnung,
  escapeXml,
  XRECHNUNG_CUSTOMIZATION_ID,
} from '../xrechnung';
import { ClassicTemplate } from '../../components/templates/ClassicTemplate';
import { ModernTemplate } from '../../components/templates/ModernTemplate';

const germanProfile: BusinessProfile = {
  ...DEFAULT_BUSINESS_PROFILE,
  name: 'Muster & Partner <GmbH> "Test"',
  email: 'billing@muster.example',
  address: 'Friedrichstrasse 1\n10117 Berlin, Germany',
  taxId: 'DE123456789',
  defaultCurrency: 'EUR',
  defaultCurrencySymbol: '€',
  defaultInvoiceLanguage: 'de',
};

function makeEuInvoice(over: Partial<Invoice> = {}): Invoice {
  const base = createBlankInvoice(germanProfile, 'RE-2026-042', {
    withSampleItem: false,
    now: new Date(2026, 11, 22),
  });
  return {
    ...base,
    invoiceLanguage: 'de',
    date: '2026-12-22',
    dueDate: '2027-01-05',
    serviceDate: '2026-12-20',
    clientName: "O'Brien & Co",
    clientCompany: 'Nordic Buyer AB',
    clientEmail: 'ap@nordic.example',
    clientAddress: 'Kungsgatan 10, Stockholm, Sweden',
    clientTaxId: 'SE556677889901',
    poNumber: 'PO-900',
    currencyCode: 'EUR',
    currencySymbol: '€',
    taxRate: 19,
    paymentInstructions: 'SEPA IBAN DE89370400440532013000 BIC COBADEFFXXX',
    lineItems: [
      {
        id: 'l1',
        description: 'Beratung <Web & UX> "Q4"',
        quantity: 2,
        unitType: 'hour',
        unitPrice: 500,
        discount: 0,
        taxable: true,
      },
    ],
    ...over,
  };
}

/** Strict sanity check: every tag balances and no unescaped & / < remain in text content. */
function assertWellFormedBasicXml(xml: string): void {
  expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true);
  const withoutDecl = xml.replace(/^<\?xml[^>]*\?>\s*/, '');
  const stack: string[] = [];
  const tokenRe = /<(\/?)([A-Za-z_:][A-Za-z0-9_.:-]*)(?:\s+[^<>]*)?(\/?)>|([^<>]+)/g;
  let m: RegExpExecArray | null;
  while ((m = tokenRe.exec(withoutDecl))) {
    if (m[4] !== undefined) {
      expect(m[4]).not.toMatch(/&(?!amp;|lt;|gt;|quot;|apos;)/);
    } else if (m[1] === '/') {
      expect(stack.pop()).toBe(m[2]);
    } else if (m[3] !== '/') {
      stack.push(m[2]);
    }
  }
  expect(stack).toEqual([]);
}

function toMockRows(encoded: ReturnType<typeof encodeInvoiceWrite>): { row: InvoiceRow; lineRows: LineItemRow[] } {
  const now = new Date('2026-12-22T12:00:00.000Z');
  const row: InvoiceRow = {
    id: 'inv-v19-1',
    organizationId: 'org-1',
    createdByUserId: 'u1',
    businessProfileId: null,
    clientId: null,
    externalLocalId: null,
    invoiceNumber: encoded.invoiceValues.invoiceNumber,
    publicToken: 'tok_v19_1234567890abcdef',
    status: encoded.invoiceValues.status ?? 'Draft',
    issueDate: encoded.invoiceValues.issueDate,
    dueDate: encoded.invoiceValues.dueDate ?? null,
    paymentTerms: encoded.invoiceValues.paymentTerms ?? 'Net 15 Days',
    currencyCode: encoded.invoiceValues.currencyCode ?? 'EUR',
    currencySymbol: encoded.invoiceValues.currencySymbol ?? '€',
    templateStyle: encoded.invoiceValues.templateStyle ?? 'classic',
    invoiceLanguage: encoded.invoiceValues.invoiceLanguage ?? 'de',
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
    invoiceId: row.id,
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

describe('lib/xrechnung — EN 16931 / XRechnung 3.0 UBL 2.1 generator', () => {
  it('escapes XML special characters, strips control chars, and builds safe filenames', () => {
    expect(escapeXml('<a&b>"\' \u0007ok')).toBe('&lt;a&amp;b&gt;&quot;&apos; ok');
    expect(buildXRechnungFilename('RE-2026/001 "../x"')).toBe('XRechnung_RE-2026_001_.._x.xml');
    expect(buildXRechnungFilename('')).toBe('XRechnung_Draft.xml');
  });

  it('generates well-formed XRechnung 3.0 XML with standard S 19% VAT, BT-72, SEPA, and escaped fields', () => {
    const xml = buildXRechnungXml(makeEuInvoice(), germanProfile);
    assertWellFormedBasicXml(xml);
    expect(xml).toContain(`<cbc:CustomizationID>${XRECHNUNG_CUSTOMIZATION_ID}</cbc:CustomizationID>`);
    expect(xml).toContain('<cbc:ID>RE-2026-042</cbc:ID>');
    expect(xml).toContain('<cbc:IssueDate>2026-12-22</cbc:IssueDate>');
    expect(xml).toContain('<cbc:DueDate>2027-01-05</cbc:DueDate>');
    expect(xml).toContain('<cbc:ActualDeliveryDate>2026-12-20</cbc:ActualDeliveryDate>');
    expect(xml).toContain('<cbc:DocumentCurrencyCode>EUR</cbc:DocumentCurrencyCode>');
    expect(xml).toContain('<cbc:CompanyID>DE123456789</cbc:CompanyID>');
    expect(xml).toContain('<cbc:IdentificationCode>SE</cbc:IdentificationCode>');
    expect(xml).toContain('<cbc:PaymentMeansCode>58</cbc:PaymentMeansCode>');
    expect(xml).toContain('<cbc:ID>DE89370400440532013000</cbc:ID>');
    expect(xml).toContain('Muster &amp; Partner &lt;GmbH&gt; &quot;Test&quot;');
    expect(xml).toContain('Beratung &lt;Web &amp; UX&gt; &quot;Q4&quot;');
    expect(xml).toContain('<cbc:ID>S</cbc:ID>');
    expect(xml).toContain('<cbc:Percent>19</cbc:Percent>');
    expect(xml).toContain('<cbc:LineExtensionAmount currencyID="EUR">1000.00</cbc:LineExtensionAmount>');
    expect(xml).toContain('<cbc:TaxExclusiveAmount currencyID="EUR">1000.00</cbc:TaxExclusiveAmount>');
    expect(xml).toContain('<cbc:TaxAmount currencyID="EUR">190.00</cbc:TaxAmount>');
    expect(xml).toContain('<cbc:TaxInclusiveAmount currencyID="EUR">1190.00</cbc:TaxInclusiveAmount>');
    expect(xml).toContain('<cbc:PayableAmount currencyID="EUR">1190.00</cbc:PayableAmount>');
  });

  it('emits AE category and §13b UStG exemption reason for reverseCharge invoices', () => {
    const xml = buildXRechnungXml(makeEuInvoice({ reverseCharge: true }), germanProfile);
    assertWellFormedBasicXml(xml);
    expect(xml).toContain('<cbc:ID>AE</cbc:ID>');
    expect(xml).toContain('<cbc:Percent>0</cbc:Percent>');
    expect(xml).toContain(getReverseChargeNotice('de'));
    expect(xml).toContain('<cbc:TaxAmount currencyID="EUR">0.00</cbc:TaxAmount>');
    expect(xml).toContain('<cbc:TaxInclusiveAmount currencyID="EUR">1000.00</cbc:TaxInclusiveAmount>');
  });

  it('emits E category and §19 UStG exemption reason for smallBusinessExempt invoices', () => {
    const xml = buildXRechnungXml(
      makeEuInvoice({ smallBusinessExempt: true, taxRate: 19 }),
      germanProfile
    );
    assertWellFormedBasicXml(xml);
    expect(xml).toContain('<cbc:ID>E</cbc:ID>');
    expect(xml).toContain('<cbc:Percent>0</cbc:Percent>');
    expect(xml).toContain('§19 UStG');
    expect(xml).toContain('<cbc:TaxAmount currencyID="EUR">0.00</cbc:TaxAmount>');
    expect(xml).toContain('<cbc:PayableAmount currencyID="EUR">1000.00</cbc:PayableAmount>');
  });

  it('supports SEK currency, mixed taxable/discount/shipping math, and guards quotes/estimates', () => {
    const sekInv = makeEuInvoice({
      currencyCode: 'SEK',
      currencySymbol: 'kr',
      paymentInstructions: 'Bankgiro 123-4567',
      invoiceDiscountType: 'percent',
      invoiceDiscountValue: 10,
      shippingFee: 50,
      taxRate: 25,
      amountPaid: 200,
      lineItems: [
        { id: '1', description: 'Work', quantity: 1, unitType: 'flat', unitPrice: 1000, discount: 0, taxable: true },
        { id: '2', description: 'Exempt fee', quantity: 1, unitType: 'flat', unitPrice: 200, discount: 0, taxable: false },
      ],
    });
    const xml = buildXRechnungXml(sekInv, germanProfile);
    assertWellFormedBasicXml(xml);
    expect(xml).toContain('<cbc:DocumentCurrencyCode>SEK</cbc:DocumentCurrencyCode>');
    expect(xml).toContain('<cbc:PaymentMeansCode>30</cbc:PaymentMeansCode>');
    // Subtotal 1200, 10% discount = 120, taxableSubtotal = 900 -> 25% VAT = 225, shipping = 50 -> grand = 1355, balance = 1155
    expect(xml).toContain('<cbc:LineExtensionAmount currencyID="SEK">1200.00</cbc:LineExtensionAmount>');
    expect(xml).toContain('<cbc:AllowanceTotalAmount currencyID="SEK">120.00</cbc:AllowanceTotalAmount>');
    expect(xml).toContain('<cbc:ChargeTotalAmount currencyID="SEK">50.00</cbc:ChargeTotalAmount>');
    expect(xml).toContain('<cbc:TaxExclusiveAmount currencyID="SEK">1130.00</cbc:TaxExclusiveAmount>');
    expect(xml).toContain('<cbc:TaxAmount currencyID="SEK">225.00</cbc:TaxAmount>');
    expect(xml).toContain('<cbc:TaxInclusiveAmount currencyID="SEK">1355.00</cbc:TaxInclusiveAmount>');
    expect(xml).toContain('<cbc:PrepaidAmount currencyID="SEK">200.00</cbc:PrepaidAmount>');
    expect(xml).toContain('<cbc:PayableAmount currencyID="SEK">1155.00</cbc:PayableAmount>');

    expect(canExportXRechnung({ documentType: 'quote' })).toBe(false);
    expect(canExportXRechnung({ documentType: 'estimate' })).toBe(false);
    expect(canExportXRechnung({ documentType: 'invoice' })).toBe(true);
    expect(() => buildXRechnungXml(makeEuInvoice({ documentType: 'quote' }), germanProfile)).toThrow(/quotes or estimates/);
  });
});

describe('v19 §19 UStG smallBusinessExempt & §13b UStG localization', () => {
  it('forces both primary and secondary taxes to 0 under smallBusinessExempt', () => {
    const t = calculateInvoiceTotals(
      makeEuInvoice().lineItems,
      'flat',
      0,
      19,
      0,
      0,
      'Draft',
      'EUR',
      { smallBusinessExempt: true, secondaryTaxRate: 9.975 }
    );
    expect(t.taxTotal).toBe(0);
    expect(t.secondaryTaxTotal).toBe(0);
    expect(t.grandTotal).toBe(1000);
  });

  it('round-trips smallBusinessExempt through schemas, serializers, and sanitizeBackupPayload', () => {
    const parsed = InvoiceWriteSchema.parse({
      invoiceNumber: 'RE-KU-1',
      date: '2026-12-22',
      smallBusinessExempt: true,
      taxRate: 19,
      secondaryTaxRate: 7,
      currencyCode: 'EUR',
      lineItems: [{ description: 'Design', quantity: 1, unitPrice: 800, taxable: true }],
    });
    const encoded = encodeInvoiceWrite(parsed, { defaultProfile: null, verifiedClientId: null });
    expect(encoded.invoiceValues.issuerSnapshot?.smallBusinessExempt).toBe(true);

    const { row, lineRows } = toMockRows(encoded);
    const out = serializeInvoice(row, lineRows);
    expect(out.smallBusinessExempt).toBe(true);
    expect(out.taxTotal).toBe(0);
    expect(out.secondaryTaxTotal).toBe(0);
    expect(out.grandTotal).toBe(800);

    const inv = makeEuInvoice({ smallBusinessExempt: true });
    expect(RenderRequestSchema.safeParse({ invoice: inv, profile: germanProfile }).success).toBe(true);

    const bkp = sanitizeBackupPayload({ version: '1.0', exportedAt: '2026-12-22T00:00:00Z', invoices: [inv] });
    expect(bkp.sanitized.invoices[0].smallBusinessExempt).toBe(true);
    expect(bkp.sanitized.invoices[0].taxTotal).toBe(0);
    expect(bkp.sanitized.invoices[0].grandTotal).toBe(1000);
  });

  it('renders localized §13b UStG & §19 UStG notices in templates and valid PDF bytes', async () => {
    const rcHtml = renderToStaticMarkup(
      React.createElement(ClassicTemplate, {
        invoice: makeEuInvoice({ reverseCharge: true }),
        businessProfile: germanProfile,
      })
    );
    expect(rcHtml).toContain('§13b UStG');

    const kuHtml = renderToStaticMarkup(
      React.createElement(ModernTemplate, {
        invoice: makeEuInvoice({ smallBusinessExempt: true }),
        businessProfile: germanProfile,
      })
    );
    expect(kuHtml).toContain(getSmallBusinessNotice('de'));
    expect(kuHtml).toContain('§19 UStG');

    const pdf = await renderInvoicePdf(
      makeEuInvoice({ smallBusinessExempt: true }),
      germanProfile,
      policyFor('free')
    );
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    expect(pdf.length).toBeGreaterThan(2_000);
  });
});
