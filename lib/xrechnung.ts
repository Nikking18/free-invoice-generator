import {
  calculateInvoiceTotals,
  calculateLineItemTotal,
  getInvoiceCurrency,
  getReverseChargeNotice,
  getSmallBusinessNotice,
} from './calculations';
import { currencyMinorDigits } from './server/money';
import type { BusinessProfile, Invoice, InvoiceLanguage } from './types';

export const XRECHNUNG_CUSTOMIZATION_ID =
  'urn:cen.eu:en16931:2017#compliant#urn:xeinkauf.de:kosit:xrechnung_3.0';
export const XRECHNUNG_PROFILE_ID =
  'urn:fdc:peppol.eu:2017:poacc:billing:01:1.0';

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const EU_VAT_PREFIX_RE = /^(AT|BE|BG|CY|CZ|DE|DK|EE|EL|ES|FI|FR|HR|HU|IE|IT|LT|LU|LV|MT|NL|PL|PT|RO|SE|SI|SK|XI|GB|CH|NO)\b/i;

const COUNTRY_PATTERNS: ReadonlyArray<readonly [RegExp, string]> = [
  [/\b(germany|deutschland)\b/i, 'DE'],
  [/\b(austria|österreich|osterreich)\b/i, 'AT'],
  [/\b(switzerland|schweiz|suisse|svizzera)\b/i, 'CH'],
  [/\b(france)\b/i, 'FR'],
  [/\b(spain|españa|espana)\b/i, 'ES'],
  [/\b(sweden|sverige)\b/i, 'SE'],
  [/\b(denmark|danmark)\b/i, 'DK'],
  [/\b(norway|norge)\b/i, 'NO'],
  [/\b(netherlands|nederland|holland)\b/i, 'NL'],
  [/\b(united kingdom|great britain|\buk\b|england|scotland|wales)\b/i, 'GB'],
  [/\b(ireland)\b/i, 'IE'],
  [/\b(italy|italia)\b/i, 'IT'],
  [/\b(belgium|belgië|belgique)\b/i, 'BE'],
  [/\b(poland|polska)\b/i, 'PL'],
  [/\b(canada)\b/i, 'CA'],
  [/\b(united states|\busa\b|\bu\.s\.a\.?\b)\b/i, 'US'],
];

const IBAN_RE = /\b([A-Z]{2}\d{2}(?:\s?[A-Z0-9]{4}){2,7}(?:\s?[A-Z0-9]{1,3})?)\b/;

/** Escapes XML 1.0 special characters and strips illegal control characters. */
export function escapeXml(raw: string): string {
  return raw
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function fmtAmount(amount: number, currencyCode: string): string {
  const digits = currencyMinorDigits(currencyCode);
  const safe = Number.isFinite(amount) ? amount : 0;
  const normalized = Object.is(safe, -0) ? 0 : safe;
  return normalized.toFixed(digits);
}

function fmtQty(qty: number): string {
  const safe = Number.isFinite(qty) && qty >= 0 ? qty : 0;
  return Number(safe.toFixed(3)).toString();
}

function unitCodeFor(unitType: string): string {
  switch ((unitType || '').trim().toLowerCase()) {
    case 'hour':
      return 'HUR';
    case 'day':
      return 'DAY';
    case 'mile':
      return 'SMI';
    case 'sq ft':
      return 'FTK';
    case 'flat':
    case 'service':
      return 'LS';
    default:
      return 'C62';
  }
}

function resolveCountryCode(taxId?: string, address?: string): string {
  const cleanTax = (taxId || '').trim().replace(/\s+/g, '');
  const prefixMatch = /^([A-Z]{2})[A-Z0-9]{6,}$/i.exec(cleanTax);
  if (prefixMatch && EU_VAT_PREFIX_RE.test(prefixMatch[1])) {
    const code = prefixMatch[1].toUpperCase();
    return code === 'EL' ? 'GR' : code;
  }
  const addr = (address || '').trim();
  for (const [re, code] of COUNTRY_PATTERNS) {
    if (re.test(addr)) return code;
  }
  return 'DE';
}

function resolveTaxCategory(
  invoice: Pick<Invoice, 'reverseCharge' | 'smallBusinessExempt' | 'taxRate'>,
  lang: InvoiceLanguage
): { code: 'AE' | 'E' | 'S' | 'Z'; percent: number; exemptionReason?: string } {
  if (invoice.reverseCharge) {
    return {
      code: 'AE',
      percent: 0,
      exemptionReason: getReverseChargeNotice(lang),
    };
  }
  if (invoice.smallBusinessExempt) {
    return {
      code: 'E',
      percent: 0,
      exemptionReason: getSmallBusinessNotice(lang),
    };
  }
  const rate = Math.max(0, invoice.taxRate || 0);
  if (rate > 0) {
    return { code: 'S', percent: rate };
  }
  return { code: 'Z', percent: 0 };
}

function roundAmount(amount: number, currencyCode: string): number {
  const digits = currencyMinorDigits(currencyCode);
  const factor = 10 ** digits;
  const safe = Number.isFinite(amount) ? amount : 0;
  const scaled =
    (safe + Math.sign(safe) * Number.EPSILON * Math.max(1, Math.abs(safe))) * factor;
  const rounded = Math.round(scaled) / factor;
  return Object.is(rounded, -0) ? 0 : rounded;
}

const KNOWN_COUNTRY_SUFFIX_RE =
  /,\s*(?:germany|deutschland|austria|österreich|osterreich|switzerland|schweiz|suisse|svizzera|france|spain|españa|espana|sweden|sverige|denmark|danmark|norway|norge|netherlands|nederland|holland|united kingdom|great britain|uk|england|scotland|wales|ireland|italy|italia|belgium|belgië|belgique|poland|polska|canada|united states|usa|u\.s\.a\.?)\s*$/i;

function parsePostalAddress(rawAddress: string): {
  street: string;
  city: string;
  postalZone: string;
} {
  const lines = (rawAddress || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return { street: '', city: '', postalZone: '' };

  const lastRaw = lines[lines.length - 1];
  const last = lastRaw.replace(KNOWN_COUNTRY_SUFFIX_RE, '').trim();
  const streetLines = lines.slice(0, -1);

  // EU / German / Swedish: "10117 Berlin" or "111 22 Stockholm"
  const euMatch = /^(\d{3}\s?\d{2}|\d{4,6})\s+(.+)$/.exec(last);
  if (euMatch) {
    return {
      street: streetLines.join(', '),
      postalZone: euMatch[1].trim(),
      city: euMatch[2].trim(),
    };
  }

  // US / Canada: "Austin, TX 78701" or "Montreal, QC H2Y 1Z3"
  const naMatch = /^([^,]+),\s*[A-Z]{2}\s+(\d{5}(?:-\d{4})?|[A-Z]\d[A-Z]\s?\d[A-Z]\d)$/i.exec(last);
  if (naMatch) {
    return {
      street: streetLines.join(', '),
      city: naMatch[1].trim(),
      postalZone: naMatch[2].trim().toUpperCase(),
    };
  }

  // Single-line comma-separated: "Street, 10117 Berlin" or "Street, Stockholm"
  if (streetLines.length === 0) {
    const parts = last.split(',').map((p) => p.trim()).filter(Boolean);
    if (parts.length >= 2) {
      const tail = parts[parts.length - 1];
      const tailEu = /^(\d{3}\s?\d{2}|\d{4,6})\s+(.+)$/.exec(tail);
      if (tailEu) {
        return {
          street: parts.slice(0, -1).join(', '),
          postalZone: tailEu[1].trim(),
          city: tailEu[2].trim(),
        };
      }
      return {
        street: parts.slice(0, -1).join(', '),
        city: tail,
        postalZone: '',
      };
    }
  }

  return { street: lines.join(', '), city: '', postalZone: '' };
}

function renderPartyXml(
  tag: 'AccountingSupplierParty' | 'AccountingCustomerParty',
  party: {
    name: string;
    contactName?: string;
    address: string;
    email?: string;
    phone?: string;
    taxId?: string;
  }
): string {
  const name = party.name.trim() || (tag === 'AccountingSupplierParty' ? 'Seller' : 'Buyer');
  const contactName = (party.contactName || '').trim() || name;
  const parsedAddr = parsePostalAddress(party.address);
  const country = resolveCountryCode(party.taxId, party.address);
  const email = (party.email || '').trim();
  const phone = (party.phone || '').trim();
  const taxId = (party.taxId || '').trim();

  const lines: string[] = [
    `  <cac:${tag}>`,
    '    <cac:Party>',
  ];
  if (email) {
    lines.push(`      <cbc:EndpointID schemeID="EM">${escapeXml(email)}</cbc:EndpointID>`);
  }
  lines.push(
    '      <cac:PartyName>',
    `        <cbc:Name>${escapeXml(name)}</cbc:Name>`,
    '      </cac:PartyName>',
    '      <cac:PostalAddress>'
  );
  // Strict UBL 2.1 PostalAddress order: StreetName, CityName, PostalZone, Country
  if (parsedAddr.street) {
    lines.push(`        <cbc:StreetName>${escapeXml(parsedAddr.street)}</cbc:StreetName>`);
  }
  if (parsedAddr.city) {
    lines.push(`        <cbc:CityName>${escapeXml(parsedAddr.city)}</cbc:CityName>`);
  }
  if (parsedAddr.postalZone) {
    lines.push(`        <cbc:PostalZone>${escapeXml(parsedAddr.postalZone)}</cbc:PostalZone>`);
  }
  lines.push(
    '        <cac:Country>',
    `          <cbc:IdentificationCode>${escapeXml(country)}</cbc:IdentificationCode>`,
    '        </cac:Country>',
    '      </cac:PostalAddress>'
  );
  if (taxId) {
    lines.push(
      '      <cac:PartyTaxScheme>',
      `        <cbc:CompanyID>${escapeXml(taxId)}</cbc:CompanyID>`,
      '        <cac:TaxScheme>',
      '          <cbc:ID>VAT</cbc:ID>',
      '        </cac:TaxScheme>',
      '      </cac:PartyTaxScheme>'
    );
  }
  lines.push(
    '      <cac:PartyLegalEntity>',
    `        <cbc:RegistrationName>${escapeXml(name)}</cbc:RegistrationName>`,
    '      </cac:PartyLegalEntity>'
  );
  // XRechnung 3.0 BR-DE-2 / BR-DE-5: Seller Contact group with Name (BT-41) is mandatory.
  // Strict UBL 2.1 Contact order: Name, Telephone, ElectronicMail.
  if (tag === 'AccountingSupplierParty' || phone || email) {
    lines.push('      <cac:Contact>');
    if (tag === 'AccountingSupplierParty') {
      lines.push(`        <cbc:Name>${escapeXml(contactName)}</cbc:Name>`);
    }
    if (phone) lines.push(`        <cbc:Telephone>${escapeXml(phone)}</cbc:Telephone>`);
    if (email) lines.push(`        <cbc:ElectronicMail>${escapeXml(email)}</cbc:ElectronicMail>`);
    lines.push('      </cac:Contact>');
  }
  lines.push('    </cac:Party>', `  </cac:${tag}>`);
  return lines.join('\n');
}

export function canExportXRechnung(
  invoice: Pick<Invoice, 'documentType'>
): boolean {
  return !invoice.documentType || invoice.documentType === 'invoice' || invoice.documentType === 'receipt';
}

export function buildXRechnungFilename(invoiceNumber: string): string {
  const cleaned = (invoiceNumber || '')
    .replace(/[^A-Za-z0-9._-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return `XRechnung_${cleaned || 'Draft'}.xml`;
}

/**
 * Generates a browser-local EN 16931 / XRechnung 3.0 compliant UBL 2.1 XML invoice.
 * Performs zero network calls and escapes all user-supplied text.
 */
export function buildXRechnungXml(invoice: Invoice, profile: BusinessProfile): string {
  if (!canExportXRechnung(invoice)) {
    throw new Error(
      'XRechnung XML export is only supported for invoices and receipts, not quotes or estimates.'
    );
  }

  const { code: currencyCode } = getInvoiceCurrency(invoice, profile);
  const lang: InvoiceLanguage =
    invoice.invoiceLanguage || profile.defaultInvoiceLanguage || 'en';
  const cur = escapeXml(currencyCode);
  const totals = calculateInvoiceTotals(
    invoice.lineItems,
    invoice.invoiceDiscountType,
    invoice.invoiceDiscountValue,
    invoice.taxRate,
    invoice.shippingFee,
    invoice.amountPaid,
    invoice.status,
    currencyCode,
    {
      reverseCharge: invoice.reverseCharge,
      smallBusinessExempt: invoice.smallBusinessExempt,
      secondaryTaxRate: invoice.secondaryTaxRate,
    }
  );

  const primaryCat = resolveTaxCategory(invoice, lang);
  const secondaryRate =
    !invoice.reverseCharge && !invoice.smallBusinessExempt
      ? Math.max(0, invoice.secondaryTaxRate || 0)
      : 0;
  const secondaryTaxTotal = totals.secondaryTaxTotal ?? 0;
  const combinedTaxTotal = totals.taxTotal + secondaryTaxTotal;
  const safeShipping = Math.max(0, invoice.shippingFee || 0);
  const taxExclusiveAmount = Math.max(
    0,
    totals.subtotal - totals.discountTotal + safeShipping
  );
  const paidAmount = Math.max(0, totals.grandTotal - totals.balanceDue);

  const invoiceNumber = invoice.invoiceNumber?.trim() || 'INV-0000';
  const issueDate = ISO_DATE_RE.test(invoice.date || '') ? invoice.date : '';
  const dueDate = ISO_DATE_RE.test(invoice.dueDate || '') ? invoice.dueDate : '';
  const serviceDate = ISO_DATE_RE.test(invoice.serviceDate || '')
    ? invoice.serviceDate!
    : '';
  const buyerReference = invoice.poNumber?.trim() || invoiceNumber;

  const instructions = invoice.paymentInstructions || '';
  const isSepa = /\b(iban|bic|sepa)\b/i.test(instructions);
  const ibanMatch = IBAN_RE.exec(instructions.toUpperCase());
  const iban = ibanMatch ? ibanMatch[1].replace(/\s+/g, '') : '';

  const notes: string[] = [];
  if (primaryCat.exemptionReason) notes.push(primaryCat.exemptionReason);
  if (invoice.notes?.trim()) notes.push(invoice.notes.trim());

  const parts: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2"',
    '  xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2"',
    '  xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2">',
    `  <cbc:CustomizationID>${XRECHNUNG_CUSTOMIZATION_ID}</cbc:CustomizationID>`,
    `  <cbc:ProfileID>${XRECHNUNG_PROFILE_ID}</cbc:ProfileID>`,
    `  <cbc:ID>${escapeXml(invoiceNumber)}</cbc:ID>`,
    `  <cbc:IssueDate>${escapeXml(issueDate)}</cbc:IssueDate>`,
  ];
  if (dueDate) {
    parts.push(`  <cbc:DueDate>${escapeXml(dueDate)}</cbc:DueDate>`);
  }
  parts.push(
    '  <cbc:InvoiceTypeCode>380</cbc:InvoiceTypeCode>'
  );
  for (const n of notes) {
    parts.push(`  <cbc:Note>${escapeXml(n)}</cbc:Note>`);
  }
  parts.push(
    `  <cbc:DocumentCurrencyCode>${cur}</cbc:DocumentCurrencyCode>`,
    `  <cbc:BuyerReference>${escapeXml(buyerReference)}</cbc:BuyerReference>`
  );
  if (invoice.poNumber?.trim()) {
    parts.push(
      '  <cac:OrderReference>',
      `    <cbc:ID>${escapeXml(invoice.poNumber.trim())}</cbc:ID>`,
      '  </cac:OrderReference>'
    );
  }

  parts.push(
    renderPartyXml('AccountingSupplierParty', {
      name: profile.name || profile.ownerName || 'Seller',
      contactName: profile.ownerName || profile.name || 'Seller',
      address: profile.address || '',
      email: profile.email,
      phone: profile.phone,
      taxId: profile.taxId,
    }),
    renderPartyXml('AccountingCustomerParty', {
      name: invoice.clientCompany?.trim() || invoice.clientName || 'Buyer',
      address: invoice.clientAddress || '',
      email: invoice.clientEmail,
      phone: invoice.clientPhone,
      taxId: invoice.clientTaxId,
    })
  );

  // BT-72 Supply / Delivery Date
  if (serviceDate) {
    parts.push(
      '  <cac:Delivery>',
      `    <cbc:ActualDeliveryDate>${escapeXml(serviceDate)}</cbc:ActualDeliveryDate>`,
      '  </cac:Delivery>'
    );
  }

  // PaymentMeans (58 = SEPA credit transfer, 30 = Credit transfer)
  parts.push(
    '  <cac:PaymentMeans>',
    `    <cbc:PaymentMeansCode>${isSepa ? '58' : '30'}</cbc:PaymentMeansCode>`,
    `    <cbc:PaymentID>${escapeXml(invoiceNumber)}</cbc:PaymentID>`
  );
  if (iban) {
    parts.push(
      '    <cac:PayeeFinancialAccount>',
      `      <cbc:ID>${escapeXml(iban)}</cbc:ID>`,
      '    </cac:PayeeFinancialAccount>'
    );
  }
  parts.push('  </cac:PaymentMeans>');

  if (invoice.paymentTerms?.trim()) {
    parts.push(
      '  <cac:PaymentTerms>',
      `    <cbc:Note>${escapeXml(invoice.paymentTerms.trim())}</cbc:Note>`,
      '  </cac:PaymentTerms>'
    );
  }

  // Invoice-level discount (Allowance) & shipping (Charge)
  // For standard-rated (S) invoices with mixed taxable & zero-rated lines,
  // split the proportional discount across S and Z so EN 16931 BR-S-08 / BR-Z-08 reconcile.
  const rawTaxableSubtotal = roundAmount(
    invoice.lineItems.reduce((sum, li) => {
      const isLineTaxable = li.taxable === true || String(li.taxable) === 'true';
      return isLineTaxable ? sum + calculateLineItemTotal(li, currencyCode) : sum;
    }, 0),
    currencyCode
  );
  const taxableDiscount =
    primaryCat.code === 'S'
      ? Math.min(
          totals.discountTotal,
          Math.max(0, roundAmount(rawTaxableSubtotal - totals.taxableSubtotal, currencyCode))
        )
      : totals.discountTotal;
  const zeroDiscount =
    primaryCat.code === 'S'
      ? Math.max(0, roundAmount(totals.discountTotal - taxableDiscount, currencyCode))
      : 0;

  if (totals.discountTotal > 0) {
    if (taxableDiscount > 0) {
      parts.push(
        '  <cac:AllowanceCharge>',
        '    <cbc:ChargeIndicator>false</cbc:ChargeIndicator>',
        '    <cbc:AllowanceChargeReason>Invoice discount</cbc:AllowanceChargeReason>',
        `    <cbc:Amount currencyID="${cur}">${fmtAmount(taxableDiscount, currencyCode)}</cbc:Amount>`,
        '    <cac:TaxCategory>',
        `      <cbc:ID>${primaryCat.code}</cbc:ID>`,
        `      <cbc:Percent>${primaryCat.percent}</cbc:Percent>`,
        '      <cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme>',
        '    </cac:TaxCategory>',
        '  </cac:AllowanceCharge>'
      );
    }
    if (zeroDiscount > 0) {
      parts.push(
        '  <cac:AllowanceCharge>',
        '    <cbc:ChargeIndicator>false</cbc:ChargeIndicator>',
        '    <cbc:AllowanceChargeReason>Invoice discount (zero-rated portion)</cbc:AllowanceChargeReason>',
        `    <cbc:Amount currencyID="${cur}">${fmtAmount(zeroDiscount, currencyCode)}</cbc:Amount>`,
        '    <cac:TaxCategory>',
        '      <cbc:ID>Z</cbc:ID>',
        '      <cbc:Percent>0</cbc:Percent>',
        '      <cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme>',
        '    </cac:TaxCategory>',
        '  </cac:AllowanceCharge>'
      );
    }
  }
  if (safeShipping > 0) {
    parts.push(
      '  <cac:AllowanceCharge>',
      '    <cbc:ChargeIndicator>true</cbc:ChargeIndicator>',
      '    <cbc:AllowanceChargeReason>Shipping / Fees</cbc:AllowanceChargeReason>',
      `    <cbc:Amount currencyID="${cur}">${fmtAmount(safeShipping, currencyCode)}</cbc:Amount>`,
      '    <cac:TaxCategory>',
      '      <cbc:ID>Z</cbc:ID>',
      '      <cbc:Percent>0</cbc:Percent>',
      '      <cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme>',
      '    </cac:TaxCategory>',
      '  </cac:AllowanceCharge>'
    );
  }

  // TaxTotal + TaxSubtotal(s)
  const taxableBase =
    primaryCat.code === 'AE' || primaryCat.code === 'E'
      ? Math.max(0, roundAmount(totals.subtotal - totals.discountTotal, currencyCode))
      : primaryCat.code === 'Z'
        ? taxExclusiveAmount
        : totals.taxableSubtotal;
  const untaxedRemainder =
    primaryCat.code === 'Z'
      ? 0
      : Math.max(0, roundAmount(taxExclusiveAmount - taxableBase, currencyCode));
  const emitPrimarySubtotal =
    primaryCat.code !== 'S' || rawTaxableSubtotal > 0 || untaxedRemainder <= 0.0001;

  parts.push(
    '  <cac:TaxTotal>',
    `    <cbc:TaxAmount currencyID="${cur}">${fmtAmount(combinedTaxTotal, currencyCode)}</cbc:TaxAmount>`
  );
  if (emitPrimarySubtotal) {
    parts.push(
      '    <cac:TaxSubtotal>',
      `      <cbc:TaxableAmount currencyID="${cur}">${fmtAmount(taxableBase, currencyCode)}</cbc:TaxableAmount>`,
      `      <cbc:TaxAmount currencyID="${cur}">${fmtAmount(totals.taxTotal, currencyCode)}</cbc:TaxAmount>`,
      '      <cac:TaxCategory>',
      `        <cbc:ID>${primaryCat.code}</cbc:ID>`,
      `        <cbc:Percent>${primaryCat.percent}</cbc:Percent>`
    );
    if (primaryCat.exemptionReason) {
      parts.push(
        `        <cbc:TaxExemptionReason>${escapeXml(primaryCat.exemptionReason)}</cbc:TaxExemptionReason>`
      );
    }
    parts.push(
      '        <cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme>',
      '      </cac:TaxCategory>',
      '    </cac:TaxSubtotal>'
    );
  }

  // Additive secondary tax subtotal (e.g. Canada QST/PST) when active.
  // Note: EN 16931 allows only one VAT rate per InvoiceLine, so dual additive
  // sub-national taxes trigger a BR-S-08 incompatibility warning in XRechnung validators.
  if (secondaryRate > 0 && secondaryTaxTotal > 0) {
    parts.push(
      '    <cac:TaxSubtotal>',
      `      <cbc:TaxableAmount currencyID="${cur}">${fmtAmount(totals.taxableSubtotal, currencyCode)}</cbc:TaxableAmount>`,
      `      <cbc:TaxAmount currencyID="${cur}">${fmtAmount(secondaryTaxTotal, currencyCode)}</cbc:TaxAmount>`,
      '      <cac:TaxCategory>',
      '        <cbc:ID>S</cbc:ID>',
      `        <cbc:Percent>${secondaryRate}</cbc:Percent>`,
      '        <cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme>',
      '      </cac:TaxCategory>',
      '    </cac:TaxSubtotal>'
    );
  }

  // Separate zero-rated subtotal for non-taxable items or shipping (on S, AE, or E invoices)
  if (untaxedRemainder > 0.0001) {
    parts.push(
      '    <cac:TaxSubtotal>',
      `      <cbc:TaxableAmount currencyID="${cur}">${fmtAmount(untaxedRemainder, currencyCode)}</cbc:TaxableAmount>`,
      `      <cbc:TaxAmount currencyID="${cur}">${fmtAmount(0, currencyCode)}</cbc:TaxAmount>`,
      '      <cac:TaxCategory>',
      '        <cbc:ID>Z</cbc:ID>',
      '        <cbc:Percent>0</cbc:Percent>',
      '        <cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme>',
      '      </cac:TaxCategory>',
      '    </cac:TaxSubtotal>'
    );
  }
  parts.push('  </cac:TaxTotal>');

  // LegalMonetaryTotal
  parts.push(
    '  <cac:LegalMonetaryTotal>',
    `    <cbc:LineExtensionAmount currencyID="${cur}">${fmtAmount(totals.subtotal, currencyCode)}</cbc:LineExtensionAmount>`,
    `    <cbc:TaxExclusiveAmount currencyID="${cur}">${fmtAmount(taxExclusiveAmount, currencyCode)}</cbc:TaxExclusiveAmount>`,
    `    <cbc:TaxInclusiveAmount currencyID="${cur}">${fmtAmount(totals.grandTotal, currencyCode)}</cbc:TaxInclusiveAmount>`
  );
  if (totals.discountTotal > 0) {
    parts.push(
      `    <cbc:AllowanceTotalAmount currencyID="${cur}">${fmtAmount(totals.discountTotal, currencyCode)}</cbc:AllowanceTotalAmount>`
    );
  }
  if (safeShipping > 0) {
    parts.push(
      `    <cbc:ChargeTotalAmount currencyID="${cur}">${fmtAmount(safeShipping, currencyCode)}</cbc:ChargeTotalAmount>`
    );
  }
  parts.push(
    `    <cbc:PrepaidAmount currencyID="${cur}">${fmtAmount(paidAmount, currencyCode)}</cbc:PrepaidAmount>`,
    `    <cbc:PayableAmount currencyID="${cur}">${fmtAmount(totals.balanceDue, currencyCode)}</cbc:PayableAmount>`,
    '  </cac:LegalMonetaryTotal>'
  );

  // InvoiceLine elements
  invoice.lineItems.forEach((li, idx) => {
    const lineExt = calculateLineItemTotal(li, currencyCode);
    const isLineTaxable = li.taxable === true || String(li.taxable) === 'true';
    const lineCat =
      primaryCat.code === 'AE' || primaryCat.code === 'E'
        ? primaryCat
        : isLineTaxable && primaryCat.code === 'S'
          ? primaryCat
          : { code: 'Z' as const, percent: 0 };

    parts.push(
      '  <cac:InvoiceLine>',
      `    <cbc:ID>${idx + 1}</cbc:ID>`,
      `    <cbc:InvoicedQuantity unitCode="${unitCodeFor(li.unitType)}">${fmtQty(li.quantity)}</cbc:InvoicedQuantity>`,
      `    <cbc:LineExtensionAmount currencyID="${cur}">${fmtAmount(lineExt, currencyCode)}</cbc:LineExtensionAmount>`,
      '    <cac:Item>',
      `      <cbc:Name>${escapeXml(li.description?.trim() || `Item ${idx + 1}`)}</cbc:Name>`,
      '      <cac:ClassifiedTaxCategory>',
      `        <cbc:ID>${lineCat.code}</cbc:ID>`,
      `        <cbc:Percent>${lineCat.percent}</cbc:Percent>`,
      '        <cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme>',
      '      </cac:ClassifiedTaxCategory>',
      '    </cac:Item>',
      '    <cac:Price>',
      `      <cbc:PriceAmount currencyID="${cur}">${fmtAmount(Math.max(0, li.unitPrice || 0), currencyCode)}</cbc:PriceAmount>`,
      '    </cac:Price>',
      '  </cac:InvoiceLine>'
    );
  });

  parts.push('</Invoice>');
  return parts.join('\n');
}

/** Triggers a 100% browser-local Blob download of the XRechnung 3.0 XML file. */
export function downloadXRechnungXml(
  invoice: Invoice,
  profile: BusinessProfile
): { filename: string; xml: string } {
  const xml = buildXRechnungXml(invoice, profile);
  const filename = buildXRechnungFilename(invoice.invoiceNumber);
  const blob = new Blob([xml], { type: 'application/xml;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
  return { filename, xml };
}
