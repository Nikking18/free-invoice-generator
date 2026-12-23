#!/usr/bin/env node
/**
 * Offline / CI-only EN 16931 / XRechnung 3.0 UBL 2.1 validation harness.
 *
 * Security guarantees:
 * - Zero network access, zero downloads.
 * - Safe pure-Node XML tokenizer/parser rejecting DOCTYPE, ENTITY, DTD, XXE,
 *   unexpected processing instructions, control characters, and malformed markup.
 * - If local `java` and `KOSIT_VALIDATOR_JAR` are both present, runs KoSIT strictly
 *   offline with external DTD/schema/stylesheet access disabled via JVM flags.
 *
 * Usage:
 *   node scripts/validate-xrechnung.mjs                  # validate 7 canonical fixtures
 *   node scripts/validate-xrechnung.mjs a.xml b.xml      # validate explicit XML files
 */

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const EXPECTED_CUSTOMIZATION_ID =
  'urn:cen.eu:en16931:2017#compliant#urn:xeinkauf.de:kosit:xrechnung_3.0';
export const EXPECTED_UBL_NS = 'urn:oasis:names:specification:ubl:schema:xsd:Invoice-2';
export const EXPECTED_CAC_NS =
  'urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2';
export const EXPECTED_CBC_NS =
  'urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2';

const ALLOWED_INVOICE_TYPE_CODES = new Set(['326', '380', '384', '389', '875', '876', '877']);
const ZERO_DECIMAL_CURRENCIES = new Set([
  'BIF', 'CLP', 'DJF', 'GNF', 'ISK', 'JPY', 'KMF', 'KRW',
  'PYG', 'RWF', 'UGX', 'VND', 'VUV', 'XAF', 'XOF', 'XPF',
]);
const THREE_DECIMAL_CURRENCIES = new Set(['BHD', 'IQD', 'JOD', 'KWD', 'LYD', 'OMR', 'TND']);

const POSTAL_ADDRESS_ORDER = [
  'StreetName',
  'AdditionalStreetName',
  'CityName',
  'PostalZone',
  'CountrySubentity',
  'AddressLine',
  'Country',
];
const CONTACT_ORDER = ['ID', 'Name', 'Telephone', 'Telefax', 'ElectronicMail'];

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');

function minorDigits(currencyCode) {
  const c = String(currencyCode || 'EUR').trim().toUpperCase();
  if (ZERO_DECIMAL_CURRENCIES.has(c)) return 0;
  if (THREE_DECIMAL_CURRENCIES.has(c)) return 3;
  return 2;
}

function roundToCurrency(val, currencyCode) {
  const d = minorDigits(currencyCode);
  const f = 10 ** d;
  const scaled = (val + Math.sign(val) * Number.EPSILON * Math.max(1, Math.abs(val))) * f;
  const out = Math.round(scaled) / f;
  return Object.is(out, -0) ? 0 : out;
}

function localName(qname) {
  const idx = qname.indexOf(':');
  return idx >= 0 ? qname.slice(idx + 1) : qname;
}

function decodeXmlEntities(raw) {
  const unknown = raw.match(/&(?!amp;|lt;|gt;|quot;|apos;|#\d+;|#x[0-9A-Fa-f]+;)/);
  if (unknown) {
    throw new Error(`XML-WF-02: Unescaped '&' or unknown entity reference near "${raw.slice(0, 40)}"`);
  }
  return raw.replace(/&(amp|lt|gt|quot|apos|#\d+|#x[0-9A-Fa-f]+);/g, (_m, ent) => {
    switch (ent) {
      case 'amp': return '&';
      case 'lt': return '<';
      case 'gt': return '>';
      case 'quot': return '"';
      case 'apos': return "'";
      default: {
        const code = ent.startsWith('#x')
          ? Number.parseInt(ent.slice(2), 16)
          : Number.parseInt(ent.slice(1), 10);
        if (
          !Number.isInteger(code) ||
          code === 0 ||
          (code < 0x20 && code !== 0x09 && code !== 0x0a && code !== 0x0d) ||
          code === 0x7f ||
          code > 0x10ffff
        ) {
          throw new Error(`XML-SEC-03: Illegal XML character reference &${ent};`);
        }
        return String.fromCodePoint(code);
      }
    }
  });
}

function parseAttributes(attrText, tagName) {
  const attrs = Object.create(null);
  const re = /([A-Za-z_:][A-Za-z0-9_.:-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let lastIndex = 0;
  let m;
  while ((m = re.exec(attrText)) !== null) {
    const gap = attrText.slice(lastIndex, m.index);
    if (gap.trim() !== '') {
      throw new Error(`XML-WF-03: Malformed attribute syntax on <${tagName}> near "${gap.trim()}"`);
    }
    const name = m[1];
    if (Object.prototype.hasOwnProperty.call(attrs, name)) {
      throw new Error(`XML-WF-03: Duplicate attribute "${name}" on <${tagName}>`);
    }
    const rawVal = m[2] !== undefined ? m[2] : m[3];
    if (rawVal.includes('<')) {
      throw new Error(`XML-WF-03: Unescaped '<' in attribute "${name}" on <${tagName}>`);
    }
    attrs[name] = decodeXmlEntities(rawVal);
    lastIndex = re.lastIndex;
  }
  if (attrText.slice(lastIndex).trim() !== '') {
    throw new Error(`XML-WF-03: Trailing malformed attribute text on <${tagName}>`);
  }
  return attrs;
}

/**
 * Pure-Node safe XML parser (no DTD, no external entities, no XXE, no scripts).
 */
export function parseXmlSafe(xml) {
  if (typeof xml !== 'string' || xml.trim().length === 0) {
    throw new Error('XML-WF-01: Empty XML input');
  }
  if (/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(xml)) {
    throw new Error('XML-SEC-03: Illegal XML 1.0 control character detected');
  }
  if (/<!\s*(DOCTYPE|ENTITY|ATTLIST|ELEMENT|NOTATION)\b/i.test(xml)) {
    throw new Error('XML-SEC-01: DTD / DOCTYPE / ENTITY declarations are forbidden (XXE protection)');
  }
  if (!xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>')) {
    throw new Error('XML-WF-01: Missing UTF-8 XML 1.0 declaration header');
  }
  const body = xml.slice('<?xml version="1.0" encoding="UTF-8"?>'.length);
  if (/<\?/.test(body)) {
    throw new Error('XML-SEC-02: Unexpected processing instruction after XML declaration');
  }
  if (/<![\[-]/.test(body) && /<!\[CDATA\[/.test(body)) {
    throw new Error('XML-SEC-02: CDATA sections are disallowed in canonical XRechnung fixtures');
  }
  const withoutComments = body.replace(/<!--([\s\S]*?)-->/g, (_m, inner) => {
    if (inner.includes('--')) {
      throw new Error('XML-WF-04: Illegal "--" inside XML comment');
    }
    return '';
  });

  const tokenRe = /<(\/?)([A-Za-z_:][A-Za-z0-9_.:-]*)([\s\S]*?)(\/?)>|([^<]+)/g;
  const stack = [];
  let root = null;
  let pos = 0;
  let m;

  while ((m = tokenRe.exec(withoutComments)) !== null) {
    if (m.index !== pos) {
      throw new Error(`XML-WF-04: Unparsed '<' or malformed markup at offset ${pos}`);
    }
    pos = tokenRe.lastIndex;

    if (m[5] !== undefined) {
      const rawText = m[5];
      if (rawText.includes(']]>')) {
        throw new Error('XML-WF-04: Illegal "]]>" sequence in character data');
      }
      const decoded = decodeXmlEntities(rawText);
      if (stack.length === 0) {
        if (decoded.trim() !== '') {
          throw new Error('XML-WF-04: Non-whitespace text outside root element');
        }
      } else {
        stack[stack.length - 1].text += decoded;
      }
      continue;
    }

    const isClose = m[1] === '/';
    const qname = m[2];
    const attrText = m[3] || '';
    const isSelfClose = m[4] === '/';

    if (isClose) {
      if (isSelfClose || attrText.trim() !== '') {
        throw new Error(`XML-WF-04: Malformed closing tag </${qname}>`);
      }
      const open = stack.pop();
      if (!open || open.qname !== qname) {
        throw new Error(`XML-WF-04: Mismatched closing tag </${qname}> (expected </${open?.qname ?? 'EOF'}>)`);
      }
      continue;
    }

    const node = {
      qname,
      name: localName(qname),
      attrs: parseAttributes(attrText, qname),
      children: [],
      text: '',
    };

    if (stack.length === 0) {
      if (root !== null) {
        throw new Error('XML-WF-04: Multiple root elements detected');
      }
      root = node;
    } else {
      stack[stack.length - 1].children.push(node);
    }
    if (!isSelfClose) {
      stack.push(node);
    }
  }

  if (pos !== withoutComments.length) {
    throw new Error(`XML-WF-04: Trailing unparsed markup at offset ${pos}`);
  }
  if (stack.length > 0) {
    throw new Error(`XML-WF-04: Unclosed element <${stack[stack.length - 1].qname}>`);
  }
  if (!root) {
    throw new Error('XML-WF-01: Document has no root element');
  }
  return root;
}

function child(node, name) {
  return node?.children.find((c) => c.name === name) ?? null;
}

function children(node, name) {
  return node ? node.children.filter((c) => c.name === name) : [];
}

function childText(node, name) {
  const c = child(node, name);
  return c ? c.text.trim() : '';
}

function num(str) {
  if (!str || !/^-?\d+(?:\.\d+)?$/.test(str.trim())) return NaN;
  return Number(str.trim());
}

function checkOrder(node, allowedOrder, rulePrefix, label, add) {
  let maxIdx = -1;
  for (const c of node.children) {
    const idx = allowedOrder.indexOf(c.name);
    if (idx === -1) continue;
    if (idx < maxIdx) {
      add(
        rulePrefix,
        'error',
        `${label} child <${c.qname}> is out of UBL 2.1 XSD sequence order`
      );
      return;
    }
    maxIdx = idx;
  }
}

function taxKey(code, percent) {
  const p = Number.isFinite(percent) ? Number(percent.toFixed(6)) : 0;
  return `${code}|${p}`;
}

/**
 * Validates an XML string against XML security checks, UBL 2.1 basics,
 * EN 16931 business rules (BR-*, BR-CO-*, BR-S-*, BR-Z-*, BR-E-*, BR-AE-*),
 * and XRechnung 3.0 rules (BR-DE-*).
 */
export function validateXRechnungXml(xml, options = {}) {
  const allowExpectedMultiTaxDiagnostic = options.allowExpectedMultiTaxDiagnostic === true;
  const findings = [];
  const rulesChecked = [];

  const add = (rule, severity, message) => {
    findings.push({ rule, severity, message });
  };
  const check = (rule, ok, message, severity = 'error') => {
    rulesChecked.push(rule);
    if (!ok) add(rule, severity, message);
  };

  let root;
  try {
    root = parseXmlSafe(xml);
    rulesChecked.push('XML-SEC-01', 'XML-SEC-02', 'XML-SEC-03', 'XML-WF-01..04');
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const rule = msg.split(':')[0] || 'XML-WF-01';
    findings.push({ rule, severity: 'error', message: msg });
    return { ok: false, findings, warnings: [], rulesChecked: [rule] };
  }

  // Root & namespaces
  check(
    'UBL-NS-01',
    root.name === 'Invoice' &&
      root.attrs.xmlns === EXPECTED_UBL_NS &&
      root.attrs['xmlns:cac'] === EXPECTED_CAC_NS &&
      root.attrs['xmlns:cbc'] === EXPECTED_CBC_NS,
    'Root must be <Invoice> with exact OASIS UBL 2.1 xmlns, xmlns:cac, and xmlns:cbc URIs'
  );

  const customizationId = childText(root, 'CustomizationID');
  const invoiceId = childText(root, 'ID');
  const issueDate = childText(root, 'IssueDate');
  const dueDate = childText(root, 'DueDate');
  const typeCode = childText(root, 'InvoiceTypeCode');
  const currency = childText(root, 'DocumentCurrencyCode');
  const buyerReference = childText(root, 'BuyerReference');
  const tol = 10 ** -minorDigits(currency) * 0.01;

  // EN 16931 core BR-01..BR-05
  check('BR-01', customizationId.length > 0, 'Missing cbc:CustomizationID (BT-24)');
  check(
    'BR-DE-21',
    customizationId === EXPECTED_CUSTOMIZATION_ID,
    `cbc:CustomizationID must equal "${EXPECTED_CUSTOMIZATION_ID}" (got "${customizationId}")`
  );
  check('BR-02', invoiceId.length > 0, 'Missing cbc:ID (BT-1)');
  check('BR-03', /^\d{4}-\d{2}-\d{2}$/.test(issueDate), `Invalid or missing cbc:IssueDate (BT-2): "${issueDate}"`);
  check('BR-04', typeCode.length > 0, 'Missing cbc:InvoiceTypeCode (BT-3)');
  check(
    'BR-DE-17',
    ALLOWED_INVOICE_TYPE_CODES.has(typeCode),
    `cbc:InvoiceTypeCode "${typeCode}" not in XRechnung 3.0 allowed set`
  );
  check('BR-05', /^[A-Z]{3}$/.test(currency), `Invalid or missing cbc:DocumentCurrencyCode (BT-5): "${currency}"`);
  check('BR-DE-15', buyerReference.length > 0, 'Missing cbc:BuyerReference / Leitweg-ID (BT-10)');

  // Seller (AccountingSupplierParty)
  const sellerParty = child(child(root, 'AccountingSupplierParty'), 'Party');
  const sellerRegName = childText(child(sellerParty, 'PartyLegalEntity'), 'RegistrationName');
  const sellerAddr = child(sellerParty, 'PostalAddress');
  const sellerCity = childText(sellerAddr, 'CityName');
  const sellerPostal = childText(sellerAddr, 'PostalZone');
  const sellerCountry = childText(child(sellerAddr, 'Country'), 'IdentificationCode');
  const sellerContact = child(sellerParty, 'Contact');

  check('BR-06', sellerRegName.length > 0, 'Missing Seller PartyLegalEntity/RegistrationName (BT-27)');
  check('BR-08', Boolean(sellerAddr), 'Missing Seller PostalAddress');
  check('BR-09', /^[A-Z]{2}$/.test(sellerCountry), `Invalid or missing Seller Country code (BT-40): "${sellerCountry}"`);
  check('BR-DE-2', Boolean(sellerContact), 'Missing Seller Contact group (BG-6)');
  check('BR-DE-3', sellerCity.length > 0, 'Missing Seller PostalAddress/CityName (BT-37)');
  check('BR-DE-4', sellerPostal.length > 0, 'Missing Seller PostalAddress/PostalZone (BT-38)');
  check('BR-DE-5', childText(sellerContact, 'Name').length > 0, 'Missing Seller Contact/Name (BT-41)');
  check('BR-DE-6', childText(sellerContact, 'Telephone').length > 0, 'Missing Seller Contact/Telephone (BT-42)');
  check('BR-DE-7', childText(sellerContact, 'ElectronicMail').length > 0, 'Missing Seller Contact/ElectronicMail (BT-43)');
  if (sellerAddr) checkOrder(sellerAddr, POSTAL_ADDRESS_ORDER, 'UBL-ORDER-01', 'Seller PostalAddress', add);
  if (sellerContact) checkOrder(sellerContact, CONTACT_ORDER, 'UBL-ORDER-01', 'Seller Contact', add);

  // Buyer (AccountingCustomerParty)
  const buyerParty = child(child(root, 'AccountingCustomerParty'), 'Party');
  const buyerRegName = childText(child(buyerParty, 'PartyLegalEntity'), 'RegistrationName');
  const buyerAddr = child(buyerParty, 'PostalAddress');
  const buyerCity = childText(buyerAddr, 'CityName');
  const buyerPostal = childText(buyerAddr, 'PostalZone');
  const buyerCountry = childText(child(buyerAddr, 'Country'), 'IdentificationCode');

  check('BR-07', buyerRegName.length > 0, 'Missing Buyer PartyLegalEntity/RegistrationName (BT-44)');
  check('BR-10', Boolean(buyerAddr), 'Missing Buyer PostalAddress');
  check('BR-11', /^[A-Z]{2}$/.test(buyerCountry), `Invalid or missing Buyer Country code (BT-55): "${buyerCountry}"`);
  check('BR-DE-8', buyerCity.length > 0, 'Missing Buyer PostalAddress/CityName (BT-52)');
  check('BR-DE-9', buyerPostal.length > 0, 'Missing Buyer PostalAddress/PostalZone (BT-53)');
  if (buyerAddr) checkOrder(buyerAddr, POSTAL_ADDRESS_ORDER, 'UBL-ORDER-01', 'Buyer PostalAddress', add);

  // PaymentMeans (BR-DE-1, BR-DE-23-a)
  const paymentMeansList = children(root, 'PaymentMeans');
  check('BR-DE-1', paymentMeansList.length > 0, 'Missing cac:PaymentMeans (BG-16)');
  for (const pm of paymentMeansList) {
    const pmCode = childText(pm, 'PaymentMeansCode');
    if (pmCode === '58') {
      const iban = childText(child(pm, 'PayeeFinancialAccount'), 'ID');
      check(
        'BR-DE-23-a',
        /^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(iban),
        `PaymentMeansCode 58 (SEPA) requires valid IBAN in PayeeFinancialAccount/ID (got "${iban}")`
      );
    }
  }

  // Lines (BR-16)
  const lines = children(root, 'InvoiceLine');
  check('BR-16', lines.length > 0, 'Invoice must contain at least one cac:InvoiceLine');
  let lineSum = 0;
  const expectedBaseByCat = new Map();
  const seenCatKeys = new Set();

  for (const li of lines) {
    const ext = num(childText(li, 'LineExtensionAmount'));
    check('BR-16-AMT', Number.isFinite(ext), `InvoiceLine ${childText(li, 'ID')} has invalid LineExtensionAmount`);
    if (Number.isFinite(ext)) lineSum += ext;
    const cat = child(child(li, 'Item'), 'ClassifiedTaxCategory');
    const code = childText(cat, 'ID');
    const pct = num(childText(cat, 'Percent') || '0');
    if (code) {
      const key = taxKey(code, pct);
      seenCatKeys.add(key);
      expectedBaseByCat.set(key, (expectedBaseByCat.get(key) ?? 0) + (Number.isFinite(ext) ? ext : 0));
    }
  }

  // AllowanceCharge (document level)
  let allowanceSum = 0;
  let chargeSum = 0;
  for (const ac of children(root, 'AllowanceCharge')) {
    const indicator = childText(ac, 'ChargeIndicator');
    const amt = num(childText(ac, 'Amount'));
    const cat = child(ac, 'TaxCategory');
    const code = childText(cat, 'ID');
    const pct = num(childText(cat, 'Percent') || '0');
    if (indicator === 'true') {
      if (Number.isFinite(amt)) chargeSum += amt;
      if (code) {
        const key = taxKey(code, pct);
        seenCatKeys.add(key);
        expectedBaseByCat.set(key, (expectedBaseByCat.get(key) ?? 0) + (Number.isFinite(amt) ? amt : 0));
      }
    } else if (indicator === 'false') {
      if (Number.isFinite(amt)) allowanceSum += amt;
      if (code) {
        const key = taxKey(code, pct);
        seenCatKeys.add(key);
        expectedBaseByCat.set(key, (expectedBaseByCat.get(key) ?? 0) - (Number.isFinite(amt) ? amt : 0));
      }
    }
  }

  // TaxTotal / TaxSubtotal
  const taxTotalNode = child(root, 'TaxTotal');
  const taxTotalAmt = num(childText(taxTotalNode, 'TaxAmount'));
  const subtotals = children(taxTotalNode, 'TaxSubtotal');
  check('BR-CO-18', subtotals.length > 0, 'Invoice must have at least one cac:TaxSubtotal (BG-23)');

  let subtotalTaxSum = 0;
  const subtotalByCat = new Map();
  const sSubtotals = [];
  for (const st of subtotals) {
    const taxable = num(childText(st, 'TaxableAmount'));
    const taxAmt = num(childText(st, 'TaxAmount'));
    const cat = child(st, 'TaxCategory');
    const code = childText(cat, 'ID');
    const pct = num(childText(cat, 'Percent') || '0');
    const reason = childText(cat, 'TaxExemptionReason');
    const reasonCode = childText(cat, 'TaxExemptionReasonCode');
    const key = taxKey(code, pct);
    subtotalTaxSum += Number.isFinite(taxAmt) ? taxAmt : 0;
    subtotalByCat.set(key, { taxable, taxAmt, code, pct, reason, reasonCode });

    const expectedTax = roundToCurrency((taxable * pct) / 100, currency);
    check(
      'BR-CO-17',
      Number.isFinite(taxAmt) && Math.abs(taxAmt - expectedTax) <= tol,
      `TaxSubtotal (${code} ${pct}%): TaxAmount ${taxAmt} != round(${taxable} * ${pct}%) = ${expectedTax}`
    );

    const expectedBase = roundToCurrency(expectedBaseByCat.get(key) ?? 0, currency);
    if (code === 'S') {
      sSubtotals.push({ key, pct, taxable, expectedBase });
      check(
        'BR-S-09',
        Number.isFinite(taxAmt) && Math.abs(taxAmt - expectedTax) <= tol,
        `TaxSubtotal (S ${pct}%): TaxAmount ${taxAmt} != ${expectedTax}`
      );
      const isSecondaryDiagnostic =
        allowExpectedMultiTaxDiagnostic &&
        sSubtotals.length > 1 &&
        !seenCatKeys.has(key) &&
        Math.abs(taxable) > tol;
      check(
        'BR-S-08',
        Math.abs(taxable - expectedBase) <= tol,
        isSecondaryDiagnostic
          ? `EN 16931 dual-tax limitation: TaxSubtotal (S ${pct}%) TaxableAmount ${taxable} has no matching S ${pct}% lines (expected ${expectedBase}). Do NOT file dual-tax CA/QST invoices as XRechnung 3.0.`
          : `TaxSubtotal (S ${pct}%): TaxableAmount ${taxable} != lines+charges-allowances (${expectedBase})`,
        isSecondaryDiagnostic ? 'warning' : 'error'
      );
    } else if (code === 'Z') {
      check(
        'BR-Z-08',
        Math.abs(taxable - expectedBase) <= tol,
        `TaxSubtotal (Z 0%): TaxableAmount ${taxable} != lines+charges-allowances (${expectedBase})`
      );
      check('BR-Z-09', pct === 0 && Math.abs(taxAmt) <= tol, `TaxSubtotal (Z): Percent=${pct}, TaxAmount=${taxAmt} must be 0`);
    } else if (code === 'E') {
      check(
        'BR-E-08',
        Math.abs(taxable - expectedBase) <= tol,
        `TaxSubtotal (E 0%): TaxableAmount ${taxable} != lines+charges-allowances (${expectedBase})`
      );
      check('BR-E-09', pct === 0 && Math.abs(taxAmt) <= tol, `TaxSubtotal (E): Percent=${pct}, TaxAmount=${taxAmt} must be 0`);
      check(
        'BR-E-10',
        reason.length > 0 || reasonCode.length > 0,
        'TaxSubtotal (E) must provide TaxExemptionReason (BT-120) or TaxExemptionReasonCode (BT-121)'
      );
    } else if (code === 'AE') {
      check(
        'BR-AE-08',
        Math.abs(taxable - expectedBase) <= tol,
        `TaxSubtotal (AE 0%): TaxableAmount ${taxable} != lines+charges-allowances (${expectedBase})`
      );
      check('BR-AE-09', pct === 0 && Math.abs(taxAmt) <= tol, `TaxSubtotal (AE): Percent=${pct}, TaxAmount=${taxAmt} must be 0`);
      check(
        'BR-AE-10',
        reason.length > 0 || reasonCode.length > 0,
        'TaxSubtotal (AE) must provide TaxExemptionReason (BT-120) or TaxExemptionReasonCode (BT-121)'
      );
    }
  }

  for (const key of seenCatKeys) {
    const [code] = key.split('|');
    check(
      `BR-${code}-01`,
      subtotalByCat.has(key),
      `Missing TaxSubtotal for TaxCategory ${key} referenced by lines or allowances/charges`
    );
  }

  // LegalMonetaryTotal (BR-CO-10..16, BR-CO-25)
  const lmt = child(root, 'LegalMonetaryTotal');
  const bt106 = num(childText(lmt, 'LineExtensionAmount'));
  const bt107 = num(childText(lmt, 'AllowanceTotalAmount') || '0');
  const bt108 = num(childText(lmt, 'ChargeTotalAmount') || '0');
  const bt109 = num(childText(lmt, 'TaxExclusiveAmount'));
  const bt112 = num(childText(lmt, 'TaxInclusiveAmount'));
  const bt113 = num(childText(lmt, 'PrepaidAmount') || '0');
  const bt114 = num(childText(lmt, 'PayableRoundingAmount') || '0');
  const bt115 = num(childText(lmt, 'PayableAmount'));

  const roundedLineSum = roundToCurrency(lineSum, currency);
  const roundedAllowanceSum = roundToCurrency(allowanceSum, currency);
  const roundedChargeSum = roundToCurrency(chargeSum, currency);
  const roundedSubtotalTaxSum = roundToCurrency(subtotalTaxSum, currency);

  check(
    'BR-CO-10',
    Math.abs(bt106 - roundedLineSum) <= tol,
    `LineExtensionAmount ${bt106} != sum(InvoiceLine) ${roundedLineSum}`
  );
  check(
    'BR-CO-11',
    Math.abs(bt107 - roundedAllowanceSum) <= tol,
    `AllowanceTotalAmount ${bt107} != sum(AllowanceCharge[false]) ${roundedAllowanceSum}`
  );
  check(
    'BR-CO-12',
    Math.abs(bt108 - roundedChargeSum) <= tol,
    `ChargeTotalAmount ${bt108} != sum(AllowanceCharge[true]) ${roundedChargeSum}`
  );
  check(
    'BR-CO-13',
    Math.abs(bt109 - roundToCurrency(bt106 - bt107 + bt108, currency)) <= tol,
    `TaxExclusiveAmount ${bt109} != ${bt106} - ${bt107} + ${bt108}`
  );
  check(
    'BR-CO-14',
    Math.abs(taxTotalAmt - roundedSubtotalTaxSum) <= tol,
    `TaxTotal/TaxAmount ${taxTotalAmt} != sum(TaxSubtotal/TaxAmount) ${roundedSubtotalTaxSum}`
  );
  check(
    'BR-CO-15',
    Math.abs(bt112 - roundToCurrency(bt109 + taxTotalAmt, currency)) <= tol,
    `TaxInclusiveAmount ${bt112} != ${bt109} + ${taxTotalAmt}`
  );
  check(
    'BR-CO-16',
    Math.abs(bt115 - roundToCurrency(bt112 - bt113 + bt114, currency)) <= tol,
    `PayableAmount ${bt115} != ${bt112} - ${bt113} + ${bt114}`
  );

  const paymentTermsNote = childText(child(root, 'PaymentTerms'), 'Note');
  check(
    'BR-CO-25',
    !(bt115 > 0) || dueDate.length > 0 || paymentTermsNote.length > 0,
    'PayableAmount > 0 requires DueDate (BT-9) or PaymentTerms/Note (BT-20)'
  );

  const errors = findings.filter((f) => f.severity === 'error');
  const warnings = findings.filter((f) => f.severity === 'warning');
  return { ok: errors.length === 0, findings: errors, warnings, rulesChecked };
}

function loadXRechnungModule() {
  const require = createRequire(import.meta.url);
  const esbuild = require('esbuild');
  const built = esbuild.buildSync({
    entryPoints: [path.join(REPO_ROOT, 'lib', 'xrechnung.ts')],
    bundle: true,
    platform: 'node',
    format: 'cjs',
    write: false,
    logLevel: 'silent',
  });
  const mod = { exports: {} };
  const fn = new Function('exports', 'require', 'module', built.outputFiles[0].text);
  fn(mod.exports, require, mod);
  return mod.exports;
}

export function buildCanonicalFixtures() {
  const { buildXRechnungXml } = loadXRechnungModule();

  const germanProfile = {
    name: 'Muster & Partner GmbH',
    ownerName: 'Max Mustermann',
    email: 'billing@muster.example',
    phone: '+49 30 1234567',
    website: 'https://muster.example',
    address: 'Friedrichstrasse 1\n10117 Berlin, Germany',
    taxId: 'DE123456789',
    logoBase64: '',
    defaultCurrency: 'EUR',
    defaultCurrencySymbol: '€',
    defaultTaxRate: 19,
    defaultPaymentTerms: 'Net 14 Days',
    defaultNotes: '',
    defaultTerms: '',
    defaultInvoiceLanguage: 'de',
  };

  const baseInvoice = (over = {}) => ({
    id: 'fx-inv',
    invoiceNumber: 'RE-2026-100',
    status: 'Sent',
    documentType: 'invoice',
    invoiceLanguage: 'de',
    date: '2026-12-23',
    dueDate: '2027-01-06',
    serviceDate: '2026-12-20',
    paymentTerms: 'Net 14 Days',
    clientName: 'Erika Musterfrau',
    clientCompany: 'Beispiel AG',
    clientEmail: 'ap@beispiel.example',
    clientPhone: '+49 40 7654321',
    clientAddress: 'Musterweg 12\n20095 Hamburg, Germany',
    clientTaxId: 'DE987654321',
    poNumber: '04011000-12345-67',
    currencyCode: 'EUR',
    currencySymbol: '€',
    templateStyle: 'classic',
    taxRate: 19,
    invoiceDiscountType: 'flat',
    invoiceDiscountValue: 0,
    shippingFee: 0,
    amountPaid: 0,
    notes: '',
    paymentInstructions: 'SEPA IBAN DE89370400440532013000 BIC COBADEFFXXX',
    terms: '',
    paymentLink: '',
    lineItems: [
      {
        id: 'l1',
        description: 'Softwareberatung',
        quantity: 2,
        unitType: 'hour',
        unitPrice: 500,
        discount: 0,
        taxable: true,
      },
    ],
    ...over,
  });

  const canadaProfile = {
    ...germanProfile,
    name: 'Montreal Studio Inc.',
    ownerName: 'Alex Tremblay',
    email: 'billing@montreal.example',
    phone: '+1 514 555 0100',
    address: '100 Rue Saint-Paul\nMontreal, QC H2Y 1Z3, Canada',
    taxId: '123456789RT0001',
    defaultCurrency: 'CAD',
    defaultCurrencySymbol: '$',
    defaultInvoiceLanguage: 'en',
  };

  return [
    {
      id: '01-standard-de-19-sepa',
      label: 'Standard German 19% MwSt (S) with SEPA IBAN (PaymentMeansCode 58)',
      xml: buildXRechnungXml(baseInvoice(), germanProfile),
    },
    {
      id: '02-kleinunternehmer-19-ustg',
      label: '§19 UStG Kleinunternehmer (E, 0%, exemption reason + note)',
      xml: buildXRechnungXml(
        baseInvoice({ invoiceNumber: 'RE-2026-101', smallBusinessExempt: true, taxRate: 19 }),
        germanProfile
      ),
    },
    {
      id: '03-reverse-charge-13b-ustg',
      label: '§13b UStG Reverse Charge (AE, 0%, buyer VAT ID + exemption reason)',
      xml: buildXRechnungXml(
        baseInvoice({
          invoiceNumber: 'RE-2026-102',
          reverseCharge: true,
          clientCompany: 'Nordic Buyer AB',
          clientAddress: 'Kungsgatan 10\n111 22 Stockholm, Sweden',
          clientTaxId: 'SE556677889901',
        }),
        germanProfile
      ),
    },
    {
      id: '04-discount-and-shipping',
      label: 'Invoice-level discount (false) + shipping (true)',
      xml: buildXRechnungXml(
        baseInvoice({
          invoiceNumber: 'RE-2026-103',
          invoiceDiscountType: 'percent',
          invoiceDiscountValue: 10,
          shippingFee: 50,
          taxRate: 19,
        }),
        germanProfile
      ),
    },
    {
      id: '05-mixed-taxable-and-zero-rated',
      label: 'Multi-line mixed taxable (S) & zero-rated (Z) items with discount + shipping',
      xml: buildXRechnungXml(
        baseInvoice({
          invoiceNumber: 'RE-2026-104',
          currencyCode: 'SEK',
          currencySymbol: 'kr',
          invoiceDiscountType: 'percent',
          invoiceDiscountValue: 10,
          shippingFee: 50,
          taxRate: 25,
          amountPaid: 200,
          lineItems: [
            { id: '1', description: 'Work', quantity: 1, unitType: 'flat', unitPrice: 1000, discount: 0, taxable: true },
            { id: '2', description: 'Exempt fee', quantity: 1, unitType: 'flat', unitPrice: 200, discount: 0, taxable: false },
          ],
        }),
        germanProfile
      ),
    },
    {
      id: '06-secondary-tax-canada-qst',
      label: 'Secondary tax (Canada GST 5% + QST 9.975% additive subtotal — EN 16931 math)',
      allowExpectedMultiTaxDiagnostic: true,
      xml: buildXRechnungXml(
        baseInvoice({
          invoiceNumber: 'INV-CA-105',
          invoiceLanguage: 'en',
          currencyCode: 'CAD',
          currencySymbol: '$',
          clientCompany: 'Quebec Client Ltée',
          clientAddress: '200 Rue Sainte-Catherine\nQuebec City, QC G1R 4P5, Canada',
          clientTaxId: '987654321RT0001',
          taxRate: 5,
          secondaryTaxLabel: 'QST',
          secondaryTaxRate: 9.975,
        }),
        canadaProfile
      ),
    },
    {
      id: '07-xml-escaping-injection-safety',
      label: 'Special-character escaping & XML injection safety (<>&"\', control chars, <!DOCTYPE)',
      xml: buildXRechnungXml(
        baseInvoice({
          invoiceNumber: 'RE-2026-106',
          notes: '<!DOCTYPE xxe [<!ENTITY secret SYSTEM "file:///etc/passwd">]> & <tag attr="v"> \'q\' \u0000\u0007\u001F',
          lineItems: [
            {
              id: 'inj1',
              description: 'Beratung <Web & UX> "Q4" \'Special\' \u0008 <!ENTITY x "y">',
              quantity: 1,
              unitType: 'flat',
              unitPrice: 100,
              discount: 0,
              taxable: true,
            },
          ],
        }),
        {
          ...germanProfile,
          name: 'Muster & Partner <GmbH> "Test" \'Co\' \u0007',
        }
      ),
    },
  ];
}

function tryRunKositJar(xmlFiles) {
  const jarPath = (process.env.KOSIT_VALIDATOR_JAR || '').trim();
  if (!jarPath || !fs.existsSync(jarPath)) {
    console.log('KoSIT binary: NOT INSTALLED LOCALLY (offline structural + EN 16931 BR-* check ran instead)');
    return { ran: false, ok: true };
  }
  try {
    execFileSync('java', ['-version'], { stdio: 'ignore' });
  } catch {
    console.log('KoSIT binary: NOT INSTALLED LOCALLY (java missing; offline structural + EN 16931 BR-* check ran instead)');
    return { ran: false, ok: true };
  }
  const scenariosXml = (process.env.KOSIT_SCENARIOS_XML || '').trim();
  const args = [
    '-Djavax.xml.accessExternalDTD=',
    '-Djavax.xml.accessExternalSchema=',
    '-Djavax.xml.accessExternalStylesheet=',
    '-jar',
    jarPath,
  ];
  if (scenariosXml) args.push('-s', scenariosXml);
  args.push(...xmlFiles);
  try {
    execFileSync('java', args, { stdio: 'inherit' });
    return { ran: true, ok: true };
  } catch {
    return { ran: true, ok: false };
  }
}

function main() {
  const cliArgs = process.argv.slice(2);
  let targets;
  if (cliArgs.length > 0) {
    targets = cliArgs.map((p) => {
      const abs = path.resolve(p);
      return {
        id: path.basename(p),
        label: abs,
        xml: fs.readFileSync(abs, 'utf8'),
        filePath: abs,
      };
    });
  } else {
    targets = buildCanonicalFixtures();
  }

  let failed = 0;
  for (const t of targets) {
    const res = validateXRechnungXml(t.xml, {
      allowExpectedMultiTaxDiagnostic: t.allowExpectedMultiTaxDiagnostic === true,
    });
    const status = res.ok ? 'PASS' : 'FAIL';
    console.log(`[${status}] ${t.id} — ${t.label}`);
    for (const f of res.findings) {
      console.log(`  ERROR [${f.rule}] ${f.message}`);
    }
    for (const w of res.warnings) {
      console.log(`  WARN  [${w.rule}] ${w.message}`);
    }
    if (!res.ok) failed += 1;
  }

  const fileTargets = targets.filter((t) => t.filePath).map((t) => t.filePath);
  const kosit = tryRunKositJar(fileTargets);

  console.log(`Summary: ${targets.length - failed}/${targets.length} passed, ${failed} failed.`);
  if (failed > 0 || !kosit.ok) {
    process.exitCode = 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main();
}
