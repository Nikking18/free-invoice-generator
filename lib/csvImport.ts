/**
 * Browser-side guided spreadsheet (CSV) importer.
 *
 * Parses RFC 4180 CSV text, auto-maps common QuickBooks / FreshBooks / Wave / Xero / Harvest /
 * Excel headers (plus EgretBill's own exports), and turns rows into a merge-only backup payload
 * for the existing `importBackup(..., 'merge')` path. Nothing here touches the network.
 */
import { calculateInvoiceTotals, formatCurrency, roundToCurrency } from './calculations';
import { escapeCsvField, UTF8_BOM } from './csvExport';
import { computeDueDate, isValidISODate } from './invoiceDefaults';
import type { ImportBackupInput } from './repo/types';
import { sanitizeSafeUrl } from './safeUrl';
import {
  CURRENCIES,
  type Client,
  type DocumentType,
  type Invoice,
  type InvoiceStatus,
  type LineItem,
  type ReusableItem,
} from './types';

export type CsvImportKind = 'clients' | 'items' | 'invoices';

export const CSV_IMPORT_MAX_BYTES = 2 * 1024 * 1024;
export const CSV_IMPORT_MAX_ROWS = 500;
export const CSV_IMPORT_MAX_COLUMNS = 200;
const MAX_WARNINGS = 40;
const MAX_LINES_PER_INVOICE = 100;
const PREVIEW_ROWS = 5;

export class CsvImportError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CsvImportError';
  }
}

export interface CsvFieldDef {
  key: string;
  label: string;
  required?: boolean;
  aliases: readonly string[];
}

/** Field key -> zero-based column index (-1 or missing = not imported). */
export type CsvColumnMapping = Record<string, number>;

export interface CsvParsedFile {
  headers: string[];
  rows: string[][];
}

export interface CsvImportOptions {
  defaultCurrency?: string;
  existingClients?: ReadonlyArray<Pick<Client, 'name' | 'email'>>;
  existingItems?: ReadonlyArray<Pick<ReusableItem, 'name'>>;
  existingInvoiceNumbers?: readonly string[];
  now?: Date;
}

export interface CsvImportResult {
  kind: CsvImportKind;
  data: ImportBackupInput;
  totalRows: number;
  readyCount: number;
  skippedRows: number;
  missingRequired: string[];
  warnings: string[];
  preview: { columns: string[]; rows: string[][] };
}

// ---------------------------------------------------------------------------
// Field definitions (aliases are normalized: lowercase letters + digits only)
// ---------------------------------------------------------------------------

const CLIENT_FIELDS: readonly CsvFieldDef[] = [
  {
    key: 'name',
    label: 'Client Name',
    required: true,
    aliases: ['clientname', 'name', 'customer', 'customername', 'contactname', 'displayname', 'client', 'fullname', 'contact', 'customerfullname'],
  },
  { key: 'company', label: 'Company', aliases: ['company', 'companyname', 'organization', 'organisation', 'business', 'businessname'] },
  { key: 'email', label: 'Email', aliases: ['email', 'emailaddress', 'clientemail', 'customeremail', 'contactemail', 'mainemail', 'primaryemail'] },
  { key: 'phone', label: 'Phone', aliases: ['phone', 'phonenumber', 'mobile', 'mobilephone', 'telephone', 'tel', 'cell', 'mainphone', 'businessphone'] },
  { key: 'taxId', label: 'Tax ID', aliases: ['taxid', 'vatnumber', 'vat', 'vatid', 'gstnumber', 'hstnumber', 'ein', 'taxnumber', 'businessnumber', 'abn', 'taxregistrationnumber'] },
  {
    key: 'address',
    label: 'Address',
    aliases: ['address', 'billingaddress', 'streetaddress', 'street', 'address1', 'addressline1', 'billingstreet', 'fulladdress', 'billingaddressline1', 'poaddressline1', 'saaddressline1'],
  },
  { key: 'city', label: 'City', aliases: ['city', 'billingcity', 'town', 'pocity', 'sacity'] },
  { key: 'region', label: 'State / Province', aliases: ['state', 'province', 'region', 'stateprovince', 'billingstate', 'billingprovince', 'poregion', 'saregion'] },
  { key: 'postal', label: 'ZIP / Postal Code', aliases: ['zip', 'zipcode', 'postalcode', 'postcode', 'billingzip', 'billingpostalcode', 'popostalcode', 'sapostalcode'] },
  { key: 'country', label: 'Country', aliases: ['country', 'billingcountry', 'pocountry', 'sacountry'] },
  { key: 'notes', label: 'Notes', aliases: ['notes', 'note', 'memo', 'comments', 'comment'] },
];

const ITEM_FIELDS: readonly CsvFieldDef[] = [
  {
    key: 'name',
    label: 'Item Name',
    required: true,
    aliases: ['itemname', 'name', 'item', 'product', 'productname', 'service', 'servicename', 'productservice', 'productservicename', 'itemproductservice', 'productorservice', 'title'],
  },
  { key: 'description', label: 'Description', aliases: ['description', 'itemdescription', 'salesdescription', 'details', 'productdescription'] },
  { key: 'unitType', label: 'Unit', aliases: ['unit', 'unittype', 'uom', 'unitofmeasure', 'unitofmeasurement'] },
  {
    key: 'price',
    label: 'Price',
    aliases: ['price', 'unitprice', 'rate', 'salesprice', 'salespricerate', 'defaultunitprice', 'defaultprice', 'unitamount', 'amount', 'cost', 'priceperunit'],
  },
  { key: 'taxable', label: 'Taxable', aliases: ['taxable', 'istaxable', 'salestax', 'tax', 'taxableyesno', 'taxcode'] },
];

const INVOICE_FIELDS: readonly CsvFieldDef[] = [
  {
    key: 'invoiceNumber',
    label: 'Invoice Number',
    required: true,
    aliases: ['invoicenumber', 'invoiceno', 'invoice', 'invoicenum', 'invoiceid', 'number', 'no', 'docnumber', 'documentnumber', 'refnumber'],
  },
  { key: 'date', label: 'Issue Date', aliases: ['issuedate', 'invoicedate', 'date', 'dateissued', 'createddate', 'txndate', 'created'] },
  { key: 'dueDate', label: 'Due Date', aliases: ['duedate', 'due', 'paymentdue', 'datedue', 'paymentduedate'] },
  { key: 'status', label: 'Status', aliases: ['status', 'invoicestatus', 'paymentstatus'] },
  { key: 'clientName', label: 'Client Name', aliases: ['clientname', 'customer', 'client', 'customername', 'contactname', 'billto', 'billtoname', 'name'] },
  { key: 'clientCompany', label: 'Client Company', aliases: ['clientcompany', 'company', 'companyname', 'customercompany'] },
  { key: 'clientEmail', label: 'Client Email', aliases: ['clientemail', 'email', 'emailaddress', 'customeremail', 'contactemail'] },
  { key: 'clientAddress', label: 'Client Address', aliases: ['clientaddress', 'billingaddress', 'address', 'billtoaddress', 'customeraddress'] },
  { key: 'currency', label: 'Currency', aliases: ['currency', 'currencycode', 'curr'] },
  { key: 'paymentTerms', label: 'Payment Terms', aliases: ['paymentterms', 'terms'] },
  { key: 'itemName', label: 'Item / Product', aliases: ['itemname', 'item', 'product', 'productname', 'service', 'productservice', 'itemproductservice'] },
  { key: 'description', label: 'Line Description', aliases: ['description', 'itemdescription', 'linedescription', 'details', 'subject', 'lineitem', 'lineitemdescription'] },
  { key: 'quantity', label: 'Quantity', aliases: ['quantity', 'qty', 'itemquantity', 'hours', 'units'] },
  { key: 'unitPrice', label: 'Unit Price', aliases: ['unitprice', 'rate', 'price', 'itemrate', 'unitamount', 'unitcost', 'priceperunit', 'hourlyrate'] },
  {
    key: 'lineAmount',
    label: 'Line Amount',
    aliases: ['amount', 'lineamount', 'itemamount', 'linesubtotal', 'linetotal', 'subtotal', 'total', 'grandtotal', 'invoicetotal', 'invoiceamount', 'totalamount'],
  },
  { key: 'discount', label: 'Discount', aliases: ['discount', 'linediscount', 'discountamount'] },
  { key: 'taxRate', label: 'Tax Rate %', aliases: ['taxrate', 'taxpercent', 'taxpercentage', 'vatrate', 'gstrate', 'hstrate', 'salestaxrate', 'taxratepercent'] },
  { key: 'taxable', label: 'Taxable', aliases: ['taxable', 'istaxable', 'itemtaxcode', 'taxcode', 'taxtype'] },
  { key: 'shipping', label: 'Shipping', aliases: ['shipping', 'shippingfee', 'freight', 'delivery'] },
  { key: 'amountPaid', label: 'Amount Paid', aliases: ['amountpaid', 'paid', 'paidamount', 'paymentsreceived', 'totalpaid'] },
  { key: 'documentType', label: 'Document Type', aliases: ['documenttype', 'doctype', 'type'] },
  { key: 'poNumber', label: 'PO / Reference', aliases: ['ponumber', 'po', 'reference', 'purchaseorder', 'purchaseordernumber', 'ref', 'customerref'] },
  { key: 'paymentLink', label: 'Payment Link', aliases: ['paymentlink', 'paylink', 'paymenturl', 'payurl'] },
  { key: 'notes', label: 'Notes', aliases: ['notes', 'note', 'memo', 'comments', 'message', 'customermemo'] },
];

const FIELDS_BY_KIND: Record<CsvImportKind, readonly CsvFieldDef[]> = {
  clients: CLIENT_FIELDS,
  items: ITEM_FIELDS,
  invoices: INVOICE_FIELDS,
};

export function getCsvImportFields(kind: CsvImportKind): readonly CsvFieldDef[] {
  return FIELDS_BY_KIND[kind];
}

function normalizeCsvHeader(header: string): string {
  return header.replace(/^\uFEFF/, '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');
}

/** Auto-maps each field to the first matching header (in column order) not claimed by an earlier field. */
export function autoMapCsvHeaders(kind: CsvImportKind, headers: readonly string[]): CsvColumnMapping {
  const normalized = headers.map(normalizeCsvHeader);
  const used = new Set<number>();
  const mapping: CsvColumnMapping = {};
  for (const field of FIELDS_BY_KIND[kind]) {
    const aliases = new Set(field.aliases);
    const idx = normalized.findIndex((h, i) => !used.has(i) && h !== '' && aliases.has(h));
    mapping[field.key] = idx;
    if (idx >= 0) used.add(idx);
  }
  return mapping;
}

// ---------------------------------------------------------------------------
// RFC 4180 parsing
// ---------------------------------------------------------------------------

function detectDelimiter(src: string): string {
  let inQuotes = false;
  const counts: Record<string, number> = { ',': 0, ';': 0, '\t': 0 };
  for (let i = 0; i < src.length; i += 1) {
    const ch = src[i];
    if (ch === '"') inQuotes = !inQuotes;
    else if (!inQuotes && (ch === '\n' || ch === '\r')) break;
    else if (!inQuotes && ch in counts) counts[ch] += 1;
  }
  if (counts[';'] > counts[','] && counts[';'] >= counts['\t']) return ';';
  if (counts['\t'] > counts[','] && counts['\t'] > counts[';']) return '\t';
  return ',';
}

/** Parses CSV text into rows (quoted fields, "" escapes, embedded delimiters/newlines, BOM, CRLF/LF). */
export function parseCsvRows(text: string): string[][] {
  const src = text.startsWith('\uFEFF') ? text.slice(1) : text;
  const delimiter = detectDelimiter(src);
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        }
        inQuotes = false;
        i += 1;
        continue;
      }
      field += ch;
      i += 1;
      continue;
    }
    if (ch === '"' && field.length === 0) {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(field);
      field = '';
    } else if (ch === '\r' || ch === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
      if (ch === '\r' && src[i + 1] === '\n') i += 1;
    } else {
      field += ch;
    }
    i += 1;
  }
  if (inQuotes) {
    throw new CsvImportError(
      'This file has a quote mark (") that never closes, so the rows can’t be read safely. Re-save it from your spreadsheet app as CSV and try again.'
    );
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((cell) => cell.trim() !== ''));
}

export function parseCsvFile(text: string): CsvParsedFile {
  if (typeof text !== 'string' || !text.trim()) {
    throw new CsvImportError('This file is empty. Export your spreadsheet as CSV and try again.');
  }
  if (new TextEncoder().encode(text).length > CSV_IMPORT_MAX_BYTES) {
    throw new CsvImportError('This file is larger than 2 MB. Split it into smaller files and import them one at a time.');
  }
  const all = parseCsvRows(text);
  if (all.length === 0) {
    throw new CsvImportError('This file is empty. Export your spreadsheet as CSV and try again.');
  }
  if (all.some((r) => r.length > CSV_IMPORT_MAX_COLUMNS)) {
    throw new CsvImportError(
      `This file has more than ${CSV_IMPORT_MAX_COLUMNS} columns. Remove the extra columns and keep only names, contact details, items, and amounts.`
    );
  }
  const [headerRow, ...dataRows] = all;
  const headers = headerRow.map((h) => cleanText(h, 120));
  if (headers.every((h) => !h)) {
    throw new CsvImportError('The first row needs column names (for example “Client Name” or “Email”).');
  }
  if (dataRows.length === 0) {
    throw new CsvImportError('This file only has a header row. Add at least one row of data below the column names.');
  }
  if (dataRows.length > CSV_IMPORT_MAX_ROWS) {
    throw new CsvImportError(
      `This file has ${dataRows.length} rows. You can import up to ${CSV_IMPORT_MAX_ROWS} rows at a time — split it into smaller files.`
    );
  }
  return { headers, rows: dataRows };
}

// ---------------------------------------------------------------------------
// Value cleaning & parsing
// ---------------------------------------------------------------------------

const CONTROL_CHARS_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u202A-\u202E\u2066-\u2069]/g;

export function cleanText(raw: string | undefined, maxLen: number, multiline = false): string {
  if (!raw) return '';
  let s = raw.normalize('NFC').replace(CONTROL_CHARS_RE, '').replace(/\r\n?/g, '\n');
  if (!multiline) s = s.replace(/\s*\n\s*/g, ' ');
  s = s.trim();
  // Undo the leading apostrophe spreadsheets (and our own export) add to neutralize formulas.
  if (/^'[=+\-@]/.test(s)) s = s.slice(1);
  return s.slice(0, maxLen);
}

/** Parses money/number cells: $ € £ ¥, thousands separators, comma or dot decimals, (negatives). */
export function parseCsvNumber(raw: string | undefined): number | null {
  if (!raw) return null;
  let s = raw.trim();
  if (!s) return null;
  let negative = false;
  if (/^\(.*\)$/.test(s)) {
    negative = true;
    s = s.slice(1, -1);
  }
  s = s.replace(/[^0-9,.\-+]/g, '');
  if (s.startsWith('-')) {
    negative = !negative;
    s = s.slice(1);
  } else if (s.startsWith('+')) {
    s = s.slice(1);
  }
  if (!/\d/.test(s) || /[-+]/.test(s)) return null;

  const lastComma = s.lastIndexOf(',');
  const lastDot = s.lastIndexOf('.');
  let normalized = s;
  if (lastComma >= 0 && lastDot >= 0) {
    normalized = lastComma > lastDot ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  } else if (lastComma >= 0) {
    const parts = s.split(',');
    const isDecimal = parts.length === 2 && (parts[1].length !== 3 || parts[0] === '' || parts[0] === '0');
    normalized = isDecimal ? parts.join('.') : parts.join('');
  } else if (lastDot >= 0) {
    const parts = s.split('.');
    normalized = parts.length > 2 ? parts.join('') : s;
  }
  const n = Number(normalized);
  if (!normalized || !Number.isFinite(n)) return null;
  return negative ? -n : n;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function toIsoDate(y: number, m: number, d: number): string {
  const iso = `${String(y).padStart(4, '0')}-${pad2(m)}-${pad2(d)}`;
  return isValidISODate(iso) ? iso : '';
}

/** Parses ISO, MM/DD/YYYY (DD/MM when the first part is > 12), dotted, Excel serial, or "Jan 5, 2026". */
export function parseCsvDate(raw: string | undefined): string {
  const s = (raw ?? '').trim();
  if (!s) return '';
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[T\s].*)?$/.exec(s);
  if (m) return toIsoDate(Number(m[1]), Number(m[2]), Number(m[3]));
  m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})(?:\s.*)?$/.exec(s);
  if (m) {
    const a = Number(m[1]);
    const b = Number(m[2]);
    let year = Number(m[3]);
    if (m[3].length === 2) year += year >= 70 ? 1900 : 2000;
    return a > 12 && b <= 12 ? toIsoDate(year, b, a) : toIsoDate(year, a, b);
  }
  if (/^\d{5}$/.test(s)) {
    const serial = Number(s);
    if (serial > 20000 && serial < 80000) {
      const d = new Date(Date.UTC(1899, 11, 30) + serial * 86_400_000);
      return toIsoDate(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
    }
  }
  if (/[a-z]/i.test(s)) {
    const d = new Date(s);
    if (!Number.isNaN(d.getTime())) return toIsoDate(d.getFullYear(), d.getMonth() + 1, d.getDate());
  }
  return '';
}

/** True for dd/mm-vs-mm/dd ambiguous dates such as 03/04/2026 (both parts 1-12 and different). */
function isAmbiguousDayMonth(raw: string): boolean {
  const m = /^\s*(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})\b/.exec(raw);
  return Boolean(m && Number(m[1]) <= 12 && Number(m[2]) <= 12 && Number(m[1]) !== Number(m[2]));
}

function parseBool(raw: string | undefined): boolean | null {
  const s = (raw ?? '').trim().toLowerCase();
  if (!s) return null;
  if (/exempt|^non|^no\b|^n$|none|^false$|^0$|^f$|^off$|zero/.test(s)) return false;
  if (/^(yes|y|true|1|x|t|on|✓)$/.test(s) || s.includes('tax')) return true;
  return null;
}

function parseStatus(raw: string | undefined): InvoiceStatus {
  const s = (raw ?? '').trim().toLowerCase();
  if (!s) return 'Draft';
  if (/void|cancel|deleted|written ?off/.test(s)) return 'Cancelled';
  if (/overdue|past ?due|late/.test(s)) return 'Overdue';
  if (/viewed|seen/.test(s)) return 'Viewed';
  if (/unpaid|partial|open|outstanding|due|awaiting|sent|approved|authori[sz]ed|pending|issued/.test(s)) return 'Sent';
  if (/paid|closed|complete/.test(s)) return 'Paid';
  return 'Draft';
}

function parseDocumentType(raw: string | undefined): DocumentType {
  const s = (raw ?? '').toLowerCase();
  if (s.includes('quote')) return 'quote';
  if (s.includes('estimate')) return 'estimate';
  if (s.includes('receipt')) return 'receipt';
  return 'invoice';
}

const KNOWN_CURRENCIES = new Set(CURRENCIES.map((c) => c.code));
const SYMBOL_CURRENCIES: ReadonlyArray<[string, string]> = [
  ['CA$', 'CAD'],
  ['C$', 'CAD'],
  ['AU$', 'AUD'],
  ['A$', 'AUD'],
  ['NZ$', 'NZD'],
  ['US$', 'USD'],
  ['MX$', 'MXN'],
  ['S$', 'SGD'],
  ['R$', 'BRL'],
  ['€', 'EUR'],
  ['£', 'GBP'],
  ['₹', 'INR'],
  ['¥', 'JPY'],
];

/** Detects a currency code from a currency cell or an amount like "€1.234,56" / "CA$ 20" / "100 EUR". */
function detectCurrency(raw: string | undefined): string | null {
  const s = (raw ?? '').trim().toUpperCase();
  if (!s) return null;
  if (KNOWN_CURRENCIES.has(s)) return s;
  const code = /\b([A-Z]{3})\b/.exec(s)?.[1];
  if (code && KNOWN_CURRENCIES.has(code)) return code;
  for (const [symbol, cur] of SYMBOL_CURRENCIES) {
    if (s.includes(symbol.toUpperCase())) return cur;
  }
  return null;
}

const EMAIL_RE = /^[^\s@<>()[\]\\,;:"']+@[^\s@<>()[\]\\,;:"']+\.[^\s@<>()[\]\\,;:"'.]{2,}$/;

function cleanEmail(raw: string | undefined): { value: string; invalid: boolean } {
  const s = cleanText(raw, 640).replace(/^mailto:/i, '');
  if (!s) return { value: '', invalid: false };
  const first = s.split(/[;,\s]+/).find((part) => EMAIL_RE.test(part));
  return first && first.length <= 254 ? { value: first, invalid: false } : { value: '', invalid: true };
}

function cleanPaymentLink(raw: string | undefined): { value: string; invalid: boolean } {
  const s = cleanText(raw, 600);
  if (!s) return { value: '', invalid: false };
  const safe = sanitizeSafeUrl(s, ['https:', 'http:', 'upi:'], { rejectPrivateHosts: true });
  return safe ? { value: safe.slice(0, 500), invalid: false } : { value: '', invalid: true };
}

const UNIT_ALIASES: Record<string, string> = {
  hour: 'hour', hours: 'hour', hr: 'hour', hrs: 'hour', h: 'hour',
  item: 'item', items: 'item', each: 'item', ea: 'item', qty: 'item', pc: 'item', pcs: 'item', piece: 'item', pieces: 'item', unit: 'item', units: 'item',
  service: 'service', services: 'service',
  day: 'day', days: 'day',
  flat: 'flat', fixed: 'flat', flatfee: 'flat', flatrate: 'flat',
  sqft: 'sq ft', squarefeet: 'sq ft', squarefoot: 'sq ft',
  mile: 'mile', miles: 'mile', mi: 'mile',
};

function normalizeUnit(raw: string | undefined, fallback: string): string {
  const cleaned = cleanText(raw, 40);
  if (!cleaned) return fallback;
  return UNIT_ALIASES[cleaned.toLowerCase().replace(/[^a-z]/g, '')] ?? cleaned;
}

let idCounter = 0;
function newId(prefix: string): string {
  const uuid = globalThis.crypto?.randomUUID?.();
  idCounter += 1;
  return uuid ?? `${prefix}-csv-${Date.now().toString(36)}-${idCounter}`;
}

class WarningList {
  readonly items: string[] = [];
  private overflow = 0;
  add(message: string) {
    if (this.items.includes(message)) return;
    if (this.items.length < MAX_WARNINGS) this.items.push(message);
    else this.overflow += 1;
  }
  finish(): string[] {
    return this.overflow > 0 ? [...this.items, `…and ${this.overflow} more notes.`] : this.items;
  }
}

// ---------------------------------------------------------------------------
// Row -> record builders
// ---------------------------------------------------------------------------

function emptyData(nowIso: string): ImportBackupInput {
  return { version: '1.0', exportedAt: nowIso, clients: [], items: [], invoices: [] };
}

export function buildCsvImport(
  kind: CsvImportKind,
  parsed: CsvParsedFile,
  mapping: CsvColumnMapping,
  options: CsvImportOptions = {}
): CsvImportResult {
  const nowIso = (options.now ?? new Date()).toISOString();
  const warnings = new WarningList();
  const fields = FIELDS_BY_KIND[kind];
  const get = (row: string[], key: string): string => {
    const idx = mapping[key];
    return typeof idx === 'number' && idx >= 0 ? (row[idx] ?? '') : '';
  };
  const missingRequired = fields
    .filter((f) => f.required && !(typeof mapping[f.key] === 'number' && mapping[f.key] >= 0))
    .map((f) => f.label);

  const base: CsvImportResult = {
    kind,
    data: emptyData(nowIso),
    totalRows: parsed.rows.length,
    readyCount: 0,
    skippedRows: 0,
    missingRequired,
    warnings: [],
    preview: { columns: [], rows: [] },
  };
  if (missingRequired.length > 0) {
    return {
      ...base,
      skippedRows: parsed.rows.length,
      warnings: [`Choose which column holds ${missingRequired.join(' and ')} to continue.`],
    };
  }

  if (kind === 'clients') {
    const seen = new Set<string>();
    const keyFor = (name: string, email: string) => (email ? `e:${email.toLowerCase()}` : `n:${name.toLowerCase()}`);
    for (const c of options.existingClients ?? []) seen.add(keyFor(c.name.trim(), (c.email ?? '').trim()));
    const clients: Client[] = [];
    let skipped = 0;
    let duplicates = 0;
    parsed.rows.forEach((row, idx) => {
      const rowNo = idx + 2;
      const name = cleanText(get(row, 'name'), 200);
      if (!name) {
        skipped += 1;
        warnings.add(`Row ${rowNo}: skipped — no client name.`);
        return;
      }
      const email = cleanEmail(get(row, 'email'));
      if (email.invalid) warnings.add(`Row ${rowNo}: left out an email address that doesn’t look valid.`);
      const key = keyFor(name, email.value);
      if (seen.has(key)) {
        skipped += 1;
        duplicates += 1;
        return;
      }
      seen.add(key);
      const regionLine = [cleanText(get(row, 'region'), 100), cleanText(get(row, 'postal'), 40)].filter(Boolean).join(' ');
      const address = [
        cleanText(get(row, 'address'), 600, true),
        cleanText(get(row, 'city'), 120),
        regionLine,
        cleanText(get(row, 'country'), 100),
      ]
        .filter(Boolean)
        .join(', ')
        .slice(0, 1000);
      clients.push({
        id: newId('cli'),
        name,
        company: cleanText(get(row, 'company'), 200),
        email: email.value,
        phone: cleanText(get(row, 'phone'), 60),
        taxId: cleanText(get(row, 'taxId'), 80),
        address,
        notes: cleanText(get(row, 'notes'), 3000, true),
        createdAt: nowIso,
        updatedAt: nowIso,
      });
    });
    if (duplicates > 0) {
      warnings.add(`Skipped ${duplicates} ${duplicates === 1 ? 'client that already exists' : 'clients that already exist'} or repeat in this file.`);
    }
    return {
      ...base,
      data: { ...emptyData(nowIso), clients },
      readyCount: clients.length,
      skippedRows: skipped,
      warnings: warnings.finish(),
      preview: {
        columns: ['Name', 'Company', 'Email', 'Phone'],
        rows: clients.slice(0, PREVIEW_ROWS).map((c) => [c.name, c.company ?? '', c.email, c.phone ?? '']),
      },
    };
  }

  if (kind === 'items') {
    const seen = new Set((options.existingItems ?? []).map((it) => it.name.trim().toLowerCase()));
    const items: ReusableItem[] = [];
    let skipped = 0;
    let duplicates = 0;
    parsed.rows.forEach((row, idx) => {
      const rowNo = idx + 2;
      const name = cleanText(get(row, 'name'), 200);
      if (!name) {
        skipped += 1;
        warnings.add(`Row ${rowNo}: skipped — no item name.`);
        return;
      }
      const priceRaw = get(row, 'price');
      const price = parseCsvNumber(priceRaw);
      if (priceRaw.trim() && price === null) {
        skipped += 1;
        warnings.add(`Row ${rowNo}: skipped “${name}” — couldn’t read the price “${cleanText(priceRaw, 40)}”.`);
        return;
      }
      if (price !== null && price < 0) {
        skipped += 1;
        warnings.add(`Row ${rowNo}: skipped “${name}” — prices can’t be negative.`);
        return;
      }
      const key = name.toLowerCase();
      if (seen.has(key)) {
        skipped += 1;
        duplicates += 1;
        return;
      }
      seen.add(key);
      items.push({
        id: newId('itm'),
        name,
        description: cleanText(get(row, 'description'), 1000, true),
        unitType: normalizeUnit(get(row, 'unitType'), 'item'),
        defaultUnitPrice: Math.min(price ?? 0, 1e11),
        taxable: parseBool(get(row, 'taxable')) ?? false,
        createdAt: nowIso,
        updatedAt: nowIso,
      });
    });
    if (duplicates > 0) {
      warnings.add(`Skipped ${duplicates} ${duplicates === 1 ? 'item that already exists' : 'items that already exist'} or repeat in this file.`);
    }
    const defaultCurrency = (options.defaultCurrency || 'USD').toUpperCase();
    const symbol = CURRENCIES.find((c) => c.code === defaultCurrency)?.symbol ?? '$';
    return {
      ...base,
      data: { ...emptyData(nowIso), items },
      readyCount: items.length,
      skippedRows: skipped,
      warnings: warnings.finish(),
      preview: {
        columns: ['Item', 'Unit', 'Price', 'Taxable'],
        rows: items
          .slice(0, PREVIEW_ROWS)
          .map((it) => [it.name, String(it.unitType), formatCurrency(it.defaultUnitPrice, defaultCurrency, symbol), it.taxable ? 'Yes' : 'No']),
      },
    };
  }

  // Invoices: rows sharing an invoice number become one multi-line invoice.
  const defaultCurrency = KNOWN_CURRENCIES.has((options.defaultCurrency || '').toUpperCase())
    ? (options.defaultCurrency as string).toUpperCase()
    : 'USD';
  const existingNumbers = new Set((options.existingInvoiceNumbers ?? []).map((n) => n.trim().toLowerCase()));
  const groups = new Map<string, { number: string; rows: Array<{ row: string[]; rowNo: number }> }>();
  let skipped = 0;
  const duplicateInvoices = new Set<string>();

  parsed.rows.forEach((row, idx) => {
    const rowNo = idx + 2;
    const number = cleanText(get(row, 'invoiceNumber'), 60);
    if (!number) {
      skipped += 1;
      warnings.add(`Row ${rowNo}: skipped — no invoice number.`);
      return;
    }
    const key = number.toLowerCase();
    if (existingNumbers.has(key)) {
      skipped += 1;
      duplicateInvoices.add(key);
      return;
    }
    const group = groups.get(key) ?? { number, rows: [] };
    group.rows.push({ row, rowNo });
    groups.set(key, group);
  });

  const invoices: Invoice[] = [];
  const nowDate = options.now ?? new Date();
  const today = toIsoDate(nowDate.getFullYear(), nowDate.getMonth() + 1, nowDate.getDate());
  let sawAmbiguousDate = false;
  for (const group of groups.values()) {
    const firstRowNo = group.rows[0].rowNo;
    const pick = (key: string): string => {
      for (const { row } of group.rows) {
        const value = get(row, key);
        if (value.trim()) return value;
      }
      return '';
    };

    const currencyCell = pick('currency');
    let currencyCode = detectCurrency(currencyCell);
    if (currencyCell.trim() && !currencyCode) {
      warnings.add(`Invoice ${group.number}: currency “${cleanText(currencyCell, 20)}” isn’t supported yet — used ${defaultCurrency}.`);
    }
    if (!currencyCode) {
      for (const { row } of group.rows) {
        currencyCode = detectCurrency(get(row, 'unitPrice')) ?? detectCurrency(get(row, 'lineAmount'));
        if (currencyCode) break;
      }
    }
    const currency = currencyCode ?? defaultCurrency;
    const currencySymbol = CURRENCIES.find((c) => c.code === currency)?.symbol ?? '$';

    const taxRaw = pick('taxRate');
    let taxRate = parseCsvNumber(taxRaw) ?? 0;
    if (!taxRaw.includes('%') && taxRate > 0 && taxRate < 1 && (taxRaw.split(/[.,]/)[1]?.replace(/\D/g, '').length ?? 0) >= 3) {
      taxRate *= 100;
      warnings.add(`Invoice ${group.number}: read tax rate “${cleanText(taxRaw, 20)}” as ${Math.round(taxRate * 10_000) / 10_000}%.`);
    }
    if (taxRate < 0 || taxRate > 100) {
      warnings.add(`Invoice ${group.number}: tax rate “${cleanText(taxRaw, 20)}” is out of range — set to 0%.`);
      taxRate = 0;
    }
    taxRate = Math.round(taxRate * 10_000) / 10_000;

    const lines: LineItem[] = [];
    let skippedLineRows = 0;
    for (const { row, rowNo } of group.rows) {
      const itemName = cleanText(get(row, 'itemName'), 200);
      const desc = cleanText(get(row, 'description'), 800, true);
      const qtyRaw = get(row, 'quantity');
      const priceRaw = get(row, 'unitPrice');
      const amountRaw = get(row, 'lineAmount');
      if (!itemName && !desc && !qtyRaw.trim() && !priceRaw.trim() && !amountRaw.trim()) continue;

      const qtyParsed = parseCsvNumber(qtyRaw);
      const price = parseCsvNumber(priceRaw);
      const amount = parseCsvNumber(amountRaw);
      if ((qtyRaw.trim() && qtyParsed === null) || (priceRaw.trim() && price === null) || (amountRaw.trim() && amount === null)) {
        skippedLineRows += 1;
        warnings.add(`Row ${rowNo}: skipped a line on invoice ${group.number} — couldn’t read the quantity or amount.`);
        continue;
      }
      if ((qtyParsed ?? 0) < 0 || (price ?? 0) < 0 || (amount ?? 0) < 0) {
        skippedLineRows += 1;
        warnings.add(`Row ${rowNo}: skipped a negative line on invoice ${group.number} — record refunds as a credit note instead.`);
        continue;
      }
      let quantity = qtyParsed ?? 1;
      let unitPrice = 0;
      if (price !== null) {
        unitPrice = price;
      } else if (amount !== null) {
        const perUnit = quantity > 0 ? roundToCurrency(amount / quantity, currency) : amount;
        if (quantity > 0 && Math.abs(roundToCurrency(perUnit * quantity, currency) - amount) < 0.005) {
          unitPrice = perUnit;
        } else {
          quantity = 1;
          unitPrice = amount;
        }
      }
      const label =
        itemName && desc && itemName.toLowerCase() !== desc.toLowerCase()
          ? `${itemName} — ${desc}`
          : itemName || desc || 'Imported line item';
      const discountRaw = get(row, 'discount');
      const discount = parseCsvNumber(discountRaw);
      if (discountRaw.trim() && discount === null) {
        warnings.add(`Row ${rowNo}: couldn’t read the discount “${cleanText(discountRaw, 30)}” — used no discount.`);
      }
      lines.push({
        id: newId('line'),
        description: label.slice(0, 1000),
        quantity: Math.min(quantity, 1e9),
        unitType: 'item',
        unitPrice: Math.min(unitPrice, 1e11),
        discount: Math.min(Math.abs(discount ?? 0), 1e11),
        taxable: parseBool(get(row, 'taxable')) ?? taxRate > 0,
      });
    }

    if (lines.length === 0) {
      skipped += group.rows.length;
      warnings.add(`Invoice ${group.number} (row ${firstRowNo}): skipped — no line items or amounts.`);
      continue;
    }
    skipped += skippedLineRows;
    if (lines.length > MAX_LINES_PER_INVOICE) {
      warnings.add(`Invoice ${group.number}: kept the first ${MAX_LINES_PER_INVOICE} line items.`);
      lines.length = MAX_LINES_PER_INVOICE;
    }

    const dateRaw = pick('date');
    const dueRaw = pick('dueDate');
    if (isAmbiguousDayMonth(dateRaw) || isAmbiguousDayMonth(dueRaw)) sawAmbiguousDate = true;
    let date = parseCsvDate(dateRaw);
    if (!date) {
      if (dateRaw.trim()) warnings.add(`Invoice ${group.number}: couldn’t read the date “${cleanText(dateRaw, 30)}” — used today.`);
      date = today;
    }
    const paymentTerms = cleanText(pick('paymentTerms'), 60) || 'Net 15 Days';
    const parsedDue = parseCsvDate(dueRaw);
    if (dueRaw.trim() && !parsedDue) {
      warnings.add(`Invoice ${group.number}: couldn’t read the due date “${cleanText(dueRaw, 30)}” — calculated it from the payment terms.`);
    }
    const dueDate = parsedDue || computeDueDate(date, paymentTerms);

    const email = cleanEmail(pick('clientEmail'));
    if (email.invalid) warnings.add(`Invoice ${group.number}: left out a client email that doesn’t look valid.`);
    const link = cleanPaymentLink(pick('paymentLink'));
    if (link.invalid) warnings.add(`Invoice ${group.number}: removed an unsafe or invalid payment link.`);

    const status = parseStatus(pick('status'));
    const documentType = parseDocumentType(pick('documentType'));
    const shippingFee = Math.min(Math.max(0, parseCsvNumber(pick('shipping')) ?? 0), 1e11);
    let amountPaid = Math.min(Math.max(0, parseCsvNumber(pick('amountPaid')) ?? 0), 1e11);
    let totals = calculateInvoiceTotals(lines, 'flat', 0, taxRate, shippingFee, amountPaid, status, currency);
    if (amountPaid > totals.grandTotal) {
      amountPaid = totals.grandTotal;
      totals = calculateInvoiceTotals(lines, 'flat', 0, taxRate, shippingFee, amountPaid, status, currency);
    }

    const historyIso = date < today ? `${date}T00:00:00.000Z` : nowIso;
    invoices.push({
      id: newId('inv'),
      invoiceNumber: group.number,
      date,
      dueDate,
      paymentTerms,
      status,
      clientName: cleanText(pick('clientName'), 200),
      clientCompany: cleanText(pick('clientCompany'), 200),
      clientEmail: email.value,
      clientAddress: cleanText(pick('clientAddress'), 1000, true),
      poNumber: cleanText(pick('poNumber'), 80),
      ...(documentType !== 'invoice' ? { documentType } : {}),
      currencyCode: currency,
      currencySymbol,
      lineItems: lines,
      invoiceDiscountType: 'flat',
      invoiceDiscountValue: 0,
      taxRate,
      shippingFee,
      amountPaid,
      // Imported history never triggers automatic reminder emails or late fees.
      reminderEnabled: false,
      lateFeeOptOut: true,
      notes: cleanText(pick('notes'), 3000, true),
      paymentInstructions: '',
      paymentLink: link.value,
      terms: '',
      ...totals,
      createdAt: historyIso,
      updatedAt: historyIso,
    });
  }

  if (duplicateInvoices.size > 0) {
    warnings.add(
      `Skipped ${duplicateInvoices.size} ${duplicateInvoices.size === 1 ? 'invoice number that already exists' : 'invoice numbers that already exist'} in your workspace.`
    );
  }
  if (sawAmbiguousDate) {
    warnings.add('Dates like 03/04/2026 were read as month/day (US style). Use YYYY-MM-DD if your file uses day/month.');
  }

  return {
    ...base,
    data: { ...emptyData(nowIso), invoices },
    readyCount: invoices.length,
    skippedRows: skipped,
    warnings: warnings.finish(),
    preview: {
      columns: ['Invoice #', 'Client', 'Date', 'Status', 'Lines', 'Total'],
      rows: invoices
        .slice(0, PREVIEW_ROWS)
        .map((inv) => [
          inv.invoiceNumber,
          inv.clientName || inv.clientCompany || '',
          inv.date,
          inv.status,
          String(inv.lineItems.length),
          formatCurrency(inv.grandTotal, inv.currencyCode, inv.currencySymbol),
        ]),
    },
  };
}

// ---------------------------------------------------------------------------
// Starter templates
// ---------------------------------------------------------------------------

const SAMPLE_CSV: Record<CsvImportKind, { headers: string[]; rows: string[][] }> = {
  clients: {
    headers: ['Client Name', 'Company', 'Email', 'Phone', 'Tax ID', 'Address', 'Notes'],
    rows: [
      ['Jordan Lee', 'Lee Plumbing LLC', 'jordan@example.com', '(555) 010-0100', '', '123 Main St, Austin, TX 78701', 'Prefers email'],
      ['Amélie Tremblay', 'Tremblay Design', 'amelie@example.ca', '(514) 555-0142', '', '45 Rue Sainte-Catherine, Montréal, QC H2X 1K4', 'Bills in CAD, "Net 30"'],
    ],
  },
  items: {
    headers: ['Item Name', 'Description', 'Unit', 'Price', 'Taxable'],
    rows: [
      ['Service Call', 'On-site diagnostic visit', 'flat', '95.00', 'Yes'],
      ['Labor', 'Hourly labor rate', 'hour', '85.00', 'Yes'],
      ['Design Consultation', 'Strategy session, per hour', 'hour', '120.00', 'No'],
    ],
  },
  invoices: {
    headers: ['Invoice Number', 'Issue Date', 'Due Date', 'Status', 'Client Name', 'Client Email', 'Currency', 'Description', 'Quantity', 'Unit Price', 'Tax Rate %', 'Notes'],
    rows: [
      ['INV-1001', '2026-11-03', '2026-11-18', 'Paid', 'Jordan Lee', 'jordan@example.com', 'USD', 'Water heater install', '1', '850.00', '8.25', 'Thanks for your business!'],
      ['INV-1001', '2026-11-03', '2026-11-18', 'Paid', 'Jordan Lee', 'jordan@example.com', 'USD', 'Labor', '3', '85.00', '8.25', ''],
      ['INV-1002', '2026-12-01', '2026-12-31', 'Sent', 'Amélie Tremblay', 'amelie@example.ca', 'CAD', 'Brand refresh, phase 1', '1', '2400.00', '13', ''],
    ],
  },
};

/** 1-click downloadable starter template (UTF-8 BOM so Excel keeps accents). */
export function buildSampleCsv(kind: CsvImportKind): string {
  const { headers, rows } = SAMPLE_CSV[kind];
  const lines = [headers, ...rows].map((row) => row.map((cell) => escapeCsvField(cell)).join(','));
  return `${UTF8_BOM}${lines.join('\r\n')}\r\n`;
}
