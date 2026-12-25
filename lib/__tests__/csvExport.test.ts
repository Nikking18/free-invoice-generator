import { describe, expect, it } from 'vitest';
import {
  INVOICE_CSV_HEADERS,
  UTF8_BOM,
  buildInvoicesCsvFilename,
  escapeCsvField,
  formatCsvAmount,
  formatCsvDate,
  neutralizeCsvFormula,
  serializeInvoicesToCsv,
} from '../csvExport';
import type { BusinessProfile, Invoice } from '../types';

function makeInvoice(overrides: Partial<Invoice> = {}): Invoice {
  return {
    id: 'inv-1',
    invoiceNumber: 'INV-0001',
    date: '2026-03-15',
    dueDate: '2026-03-30',
    paymentTerms: 'Net 15 Days',
    status: 'Sent',
    clientName: 'Acme Corp',
    clientEmail: 'ap@acme.test',
    clientAddress: '123 Main St',
    currencyCode: 'USD',
    currencySymbol: '$',
    lineItems: [
      {
        id: 'li-1',
        description: 'Design Sprint',
        quantity: 10,
        unitType: 'hour',
        unitPrice: 125,
        discount: 0,
        taxable: true,
      },
    ],
    invoiceDiscountType: 'flat',
    invoiceDiscountValue: 50,
    taxRate: 10,
    shippingFee: 25,
    amountPaid: 300,
    notes: '',
    paymentInstructions: '',
    terms: '',
    subtotal: 1250,
    discountTotal: 50,
    taxableSubtotal: 1200,
    taxTotal: 120,
    grandTotal: 1345,
    balanceDue: 1045,
    createdAt: '2026-03-15T10:00:00.000Z',
    updatedAt: '2026-03-15T10:00:00.000Z',
    ...overrides,
  };
}

const DEFAULT_PROFILE: Pick<BusinessProfile, 'defaultCurrency' | 'defaultCurrencySymbol'> = {
  defaultCurrency: 'USD',
  defaultCurrencySymbol: '$',
};

/** Minimal RFC-4180 CSV parser for verifying round-trip field fidelity in tests. */
function parseRfc4180Csv(input: string): string[][] {
  const text = input.startsWith(UTF8_BOM) ? input.slice(1) : input;
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\r' && text[i + 1] === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
      i += 1;
    } else if (ch === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  row.push(field);
  rows.push(row);
  return rows;
}

describe('csvExport — formula-injection neutralization', () => {
  it('prefixes leading =, +, -, @, tab, and CR with a single quote', () => {
    expect(neutralizeCsvFormula('=CMD()')).toBe("'=CMD()");
    expect(neutralizeCsvFormula('+1+1')).toBe("'+1+1");
    expect(neutralizeCsvFormula('-100+20')).toBe("'-100+20");
    expect(neutralizeCsvFormula('@SUM(A1:A5)')).toBe("'@SUM(A1:A5)");
    expect(neutralizeCsvFormula('\t=1+1')).toBe("'\t=1+1");
    expect(neutralizeCsvFormula('\r=1+1')).toBe("'\r=1+1");
  });

  it('also neutralizes leading spaces followed by a formula trigger', () => {
    expect(neutralizeCsvFormula('  =HYPERLINK("http://evil.test")')).toBe(
      '\'  =HYPERLINK("http://evil.test")'
    );
    expect(neutralizeCsvFormula(" +cmd|' /C calc'!A0")).toBe("' +cmd|' /C calc'!A0");
  });

  it('leaves normal text values untouched', () => {
    expect(neutralizeCsvFormula('Acme Corp')).toBe('Acme Corp');
    expect(neutralizeCsvFormula('INV-0001')).toBe('INV-0001');
    expect(neutralizeCsvFormula('1250.00')).toBe('1250.00');
    expect(neutralizeCsvFormula('')).toBe('');
  });

  it('neutralizes formula injection combined with commas, quotes, and newlines inside RFC-4180 quotes', () => {
    const payload = '=HYPERLINK("https://evil.test","Click, here")\nLine 2';
    const serialized = escapeCsvField(payload);
    expect(serialized).toBe('"\'=HYPERLINK(""https://evil.test"",""Click, here"")\nLine 2"');

    const parsed = parseRfc4180Csv(serialized);
    expect(parsed[0][0]).toBe(`'${payload}`);
  });
});

describe('csvExport — RFC-4180 quoting & escaping', () => {
  it('quotes fields with commas, double quotes, CR, and LF', () => {
    expect(escapeCsvField('Smith, Jones & Co.')).toBe('"Smith, Jones & Co."');
    expect(escapeCsvField('Project "Alpha"')).toBe('"Project ""Alpha"""');
    expect(escapeCsvField('Line 1\nLine 2')).toBe('"Line 1\nLine 2"');
    expect(escapeCsvField('Line 1\r\nLine 2')).toBe('"Line 1\r\nLine 2"');
    expect(escapeCsvField('\rleading-cr')).toBe('"\'\rleading-cr"');
  });

  it('handles null, undefined, and non-finite numbers cleanly', () => {
    expect(escapeCsvField(null)).toBe('');
    expect(escapeCsvField(undefined)).toBe('');
    expect(escapeCsvField(Number.NaN)).toBe('');
    expect(escapeCsvField(Number.POSITIVE_INFINITY)).toBe('');
  });
});

describe('csvExport — date & multi-currency formatting', () => {
  it('formats valid ISO dates and timestamps cleanly and never outputs Invalid Date', () => {
    expect(formatCsvDate('2026-03-15')).toBe('2026-03-15');
    expect(formatCsvDate('2026-03-15T14:30:00.000Z')).toBe('2026-03-15');
    expect(formatCsvDate('2026-02-31')).toBe('');
    expect(formatCsvDate('not-a-date')).toBe('');
    expect(formatCsvDate('')).toBe('');
    expect(formatCsvDate(undefined)).toBe('');
  });

  it('respects ISO-4217 currency precision across 0-, 2-, and 3-decimal currencies', () => {
    expect(formatCsvAmount(1250, 'USD')).toBe('1250.00');
    expect(formatCsvAmount(1.005, 'EUR')).toBe('1.01');
    expect(formatCsvAmount(49999.5, 'INR')).toBe('49999.50');
    expect(formatCsvAmount(15000, 'JPY')).toBe('15000');
    expect(formatCsvAmount(15000.4, 'JPY')).toBe('15000');
    expect(formatCsvAmount(12.345, 'KWD')).toBe('12.345');
    expect(formatCsvAmount(-0, 'USD')).toBe('0.00');
    expect(formatCsvAmount(Number.NaN, 'USD')).toBe('0.00');
  });
});

describe('serializeInvoicesToCsv', () => {
  it('returns UTF-8 BOM + exact 20-column header row for an empty invoice list', () => {
    const csv = serializeInvoicesToCsv([], DEFAULT_PROFILE);
    expect(csv.startsWith(UTF8_BOM)).toBe(true);
    const rows = parseRfc4180Csv(csv);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toEqual([...INVOICE_CSV_HEADERS]);
  });

  it('exports all 20 columns accurately with UTF-8 BOM and CRLF line endings', () => {
    const inv = makeInvoice();
    const csv = serializeInvoicesToCsv([inv], DEFAULT_PROFILE);

    expect(csv.startsWith(UTF8_BOM)).toBe(true);
    expect(csv.includes('\r\n')).toBe(true);

    const rows = parseRfc4180Csv(csv);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toEqual([...INVOICE_CSV_HEADERS]);
    expect(rows[1]).toEqual([
      'INV-0001',
      'Sent',
      '2026-03-15',
      '2026-03-30',
      'Acme Corp',
      'ap@acme.test',
      'USD',
      '1250.00',
      '50.00',
      '120.00',
      '25.00',
      '1345.00',
      '300.00',
      '1045.00',
      'Net 15 Days',
      'invoice',
      '10',
      '0.00',
      '0.00',
      '',
    ]);
  });

  it('neutralizes malicious formulas and escapes commas/quotes/newlines in invoice fields', () => {
    const hostile = makeInvoice({
      invoiceNumber: '=CMD("calc")',
      clientName: '+1+1, "Evil"\nLLC',
      clientEmail: '@SUM(A1:A2)@evil.test',
      paymentTerms: '-Net 30',
    });

    const csv = serializeInvoicesToCsv([hostile], DEFAULT_PROFILE);
    const rows = parseRfc4180Csv(csv);

    expect(rows).toHaveLength(2);
    expect(rows[1][0]).toBe('\'=CMD("calc")');
    expect(rows[1][4]).toBe('\'+1+1, "Evil"\nLLC');
    expect(rows[1][5]).toBe("'@SUM(A1:A2)@evil.test");
    expect(rows[1][14]).toBe("'-Net 30");
  });

  it('handles multi-currency invoices, Paid status settlement, and profile fallback currency', () => {
    const jpyPaid = makeInvoice({
      id: 'inv-jpy',
      invoiceNumber: 'INV-JPY-1',
      status: 'Paid',
      currencyCode: 'JPY',
      currencySymbol: '¥',
      subtotal: 50000,
      discountTotal: 0,
      taxTotal: 5000,
      shippingFee: 0,
      grandTotal: 55000,
      amountPaid: 0, // Paid status must reconcile amountPaid = grandTotal, balanceDue = 0
      balanceDue: 0,
      clientName: '株式会社テスト',
    });

    const eurFallback = makeInvoice({
      id: 'inv-eur',
      invoiceNumber: 'INV-EUR-2',
      status: 'Overdue',
      currencyCode: undefined,
      currencySymbol: undefined,
      subtotal: 1000.5,
      discountTotal: 0.5,
      taxTotal: 190,
      shippingFee: 10,
      grandTotal: 1200,
      amountPaid: 200,
      balanceDue: 1000,
      clientName: 'Müller & Söhne GmbH',
    });

    const csv = serializeInvoicesToCsv([jpyPaid, eurFallback], {
      defaultCurrency: 'EUR',
      defaultCurrencySymbol: '€',
    });

    const rows = parseRfc4180Csv(csv);
    expect(rows).toHaveLength(3);

    // JPY zero-decimal precision & Paid reconciliation
    expect(rows[1][4]).toBe('株式会社テスト');
    expect(rows[1][6]).toBe('JPY');
    expect(rows[1][7]).toBe('50000');
    expect(rows[1][9]).toBe('5000');
    expect(rows[1][11]).toBe('55000');
    expect(rows[1][12]).toBe('55000');
    expect(rows[1][13]).toBe('0');

    // EUR fallback from businessProfile & 2-decimal precision
    expect(rows[2][4]).toBe('Müller & Söhne GmbH');
    expect(rows[2][6]).toBe('EUR');
    expect(rows[2][7]).toBe('1000.50');
    expect(rows[2][8]).toBe('0.50');
    expect(rows[2][11]).toBe('1200.00');
    expect(rows[2][12]).toBe('200.00');
    expect(rows[2][13]).toBe('1000.00');
  });

  it('builds a clean local ISO filename for downloads', () => {
    const filename = buildInvoicesCsvFilename(new Date(2026, 11, 18, 12, 0, 0));
    expect(filename).toBe('freeinvoice-ledger-2026-12-18.csv');
  });
});
