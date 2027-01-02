import { describe, expect, it } from 'vitest';
import {
  autoMapCsvHeaders,
  buildCsvImport,
  buildSampleCsv,
  CSV_IMPORT_MAX_COLUMNS,
  CSV_IMPORT_MAX_ROWS,
  CsvImportError,
  parseCsvDate,
  parseCsvFile,
  parseCsvNumber,
  parseCsvRows,
  type CsvImportKind,
} from '../csvImport';
import { CLIENTS_CSV_HEADERS, QBO_CSV_HEADERS, serializeInvoicesToCsv, XERO_CSV_HEADERS } from '../csvExport';
import { sanitizeBackupPayload } from '../invoiceDefaults';

const NOW = new Date('2026-12-31T12:00:00.000Z');

function csv(rows: string[][]): string {
  return rows.map((r) => r.join(',')).join('\r\n');
}

function importText(kind: CsvImportKind, text: string, extra: Parameters<typeof buildCsvImport>[3] = {}) {
  const parsed = parseCsvFile(text);
  return buildCsvImport(kind, parsed, autoMapCsvHeaders(kind, parsed.headers), { now: NOW, ...extra });
}

describe('csvImport: RFC 4180 parsing & safety limits', () => {
  it('handles quotes, escaped quotes, embedded commas/newlines, BOM, CRLF/LF, and semicolon files', () => {
    const text = '\uFEFFName,Notes\r\n"Lee, Jordan","Says ""hi""\nsecond line"\nAmélie,plain\r\n\r\n';
    expect(parseCsvRows(text)).toEqual([
      ['Name', 'Notes'],
      ['Lee, Jordan', 'Says "hi"\nsecond line'],
      ['Amélie', 'plain'],
    ]);
    expect(parseCsvRows('Name;Price\nWidget;12,50\n')).toEqual([
      ['Name', 'Price'],
      ['Widget', '12,50'],
    ]);
    expect(() => parseCsvRows('Name\n"unterminated')).toThrow(CsvImportError);
  });

  it('rejects empty, header-only, oversized, and >500-row files with plain-English errors', () => {
    expect(() => parseCsvFile('')).toThrow(/empty/i);
    expect(() => parseCsvFile('Client Name,Email\r\n')).toThrow(/only has a header row/i);
    const tooMany = ['Client Name', ...Array.from({ length: CSV_IMPORT_MAX_ROWS + 1 }, (_, i) => `Client ${i}`)].join('\n');
    expect(() => parseCsvFile(tooMany)).toThrow(/up to 500 rows/i);
    const okRows = ['Client Name', ...Array.from({ length: CSV_IMPORT_MAX_ROWS }, (_, i) => `Client ${i}`)].join('\n');
    expect(parseCsvFile(okRows).rows).toHaveLength(500);
    const huge = `Client Name,Notes\nA,${'x'.repeat(2 * 1024 * 1024)}`;
    expect(() => parseCsvFile(huge)).toThrow(/2 MB/);
  });

  it('parses money and dates across US/EU formats', () => {
    expect(parseCsvNumber('$1,234.56')).toBe(1234.56);
    expect(parseCsvNumber('€1.234,56')).toBe(1234.56);
    expect(parseCsvNumber('1 234,56')).toBe(1234.56);
    expect(parseCsvNumber('12,5')).toBe(12.5);
    expect(parseCsvNumber('(50.00)')).toBe(-50);
    expect(parseCsvNumber('CA$ 20')).toBe(20);
    expect(parseCsvNumber('abc')).toBeNull();
    expect(parseCsvDate('2026-03-15')).toBe('2026-03-15');
    expect(parseCsvDate('03/15/2026')).toBe('2026-03-15');
    expect(parseCsvDate('15/03/2026')).toBe('2026-03-15');
    expect(parseCsvDate('31.12.2026')).toBe('2026-12-31');
    expect(parseCsvDate('2026-02-31')).toBe('');
    expect(parseCsvDate('46096')).toBe('2026-03-15');
    expect(parseCsvDate('Mar 5, 2026')).toBe('2026-03-05');
  });
});

describe('csvImport: clients & items auto-mapping', () => {
  it('maps EgretBill, QuickBooks, and Xero client headers and combines split address columns', () => {
    const egret = autoMapCsvHeaders('clients', [...CLIENTS_CSV_HEADERS]);
    expect(egret).toMatchObject({ name: 0, company: 1, email: 2, phone: 3, taxId: 4, address: 5, notes: 6 });

    const qbo = importText(
      'clients',
      csv([
        ['Customer', 'Company', 'Street Address', 'City', 'State', 'Zip', 'Country', 'Phone', 'Email'],
        ['Jordan Lee', 'Lee Plumbing', '123 Main St', 'Austin', 'TX', '78701', 'USA', "'+1 512 555 0100", 'jordan@example.com'],
      ])
    );
    expect(qbo.readyCount).toBe(1);
    expect(qbo.data.clients[0]).toMatchObject({
      name: 'Jordan Lee',
      company: 'Lee Plumbing',
      address: '123 Main St, Austin, TX 78701, USA',
      phone: '+1 512 555 0100',
      email: 'jordan@example.com',
    });

    const xero = autoMapCsvHeaders('clients', ['*ContactName', 'EmailAddress', 'POAddressLine1', 'POCity', 'PORegion', 'POPostalCode', 'POCountry']);
    expect(xero).toMatchObject({ name: 0, email: 1, address: 2, city: 3, region: 4, postal: 5, country: 6 });
  });

  it('sanitizes control characters, bidi overrides, emails, and preserves accented Unicode names', () => {
    const result = importText(
      'clients',
      csv([
        ['Client Name', 'Email', 'Notes'],
        ['Zoë\u0000 Ångström\u202E', 'mailto:zoe@example.se', 'VIP'],
        ['Bad Email Co', 'not-an-email', ''],
        ['', 'nobody@example.com', ''],
      ])
    );
    expect(result.readyCount).toBe(2);
    expect(result.data.clients[0].name).toBe('Zoë Ångström');
    expect(result.data.clients[0].email).toBe('zoe@example.se');
    expect(result.data.clients[1].email).toBe('');
    expect(result.skippedRows).toBe(1);
    expect(result.warnings.join(' ')).toMatch(/Row 4: skipped — no client name/);
    expect(result.warnings.join(' ')).toMatch(/email address that doesn’t look valid/);
    expect(result.data.businessProfile).toBeUndefined();
  });

  it('skips clients and items that already exist in the workspace', () => {
    const clients = importText(
      'clients',
      csv([
        ['Client Name', 'Email'],
        ['Jordan Lee', 'JORDAN@example.com'],
        ['New Client', ''],
      ]),
      { existingClients: [{ name: 'Jordan', email: 'jordan@example.com' }] }
    );
    expect(clients.data.clients.map((c) => c.name)).toEqual(['New Client']);

    const items = importText(
      'items',
      csv([
        ['Product/Service Name', 'Sales Description', 'Sales Price / Rate', 'Taxable'],
        ['Labor', 'Hourly', '$85.00', 'Yes'],
        ['Service Call', 'Flat visit', '95', 'NON'],
        ['Bad Price', '', 'twelve', ''],
        ['Refund', '', '-5', ''],
      ]),
      { existingItems: [{ name: 'labor' }] }
    );
    expect(items.data.items).toHaveLength(1);
    expect(items.data.items[0]).toMatchObject({ name: 'Service Call', defaultUnitPrice: 95, taxable: false });
    expect(items.skippedRows).toBe(3);
    expect(items.warnings.join(' ')).toMatch(/couldn’t read the price/);
    expect(items.warnings.join(' ')).toMatch(/can’t be negative/);
  });
});

describe('csvImport: past invoices', () => {
  it('groups line-item rows by invoice number, detects currency symbols, and never enables reminders', () => {
    const result = importText(
      'invoices',
      csv([
        ['Invoice Number', 'Invoice Date', 'Customer', 'Description', 'Quantity', 'Rate', 'Tax Rate %', 'Discount', 'Status'],
        ['INV-9', '03/01/2026', 'Jordan Lee', 'Install', '1', '"€850,00"', '10', '-50', 'Open'],
        ['INV-9', '', '', 'Labor', '2', '"€100,00"', '', '', ''],
        ['INV-10', '2026-03-02', 'Amélie', '', '', '', '', '', 'Paid'],
      ])
    );
    expect(result.readyCount).toBe(1);
    const inv = result.data.invoices[0];
    expect(inv.invoiceNumber).toBe('INV-9');
    expect(inv.lineItems).toHaveLength(2);
    expect(inv.currencyCode).toBe('EUR');
    expect(inv.date).toBe('2026-03-01');
    expect(inv.status).toBe('Sent');
    expect(inv.lineItems[0]).toMatchObject({ unitPrice: 850, discount: 50, taxable: true });
    expect(inv.grandTotal).toBe(1100);
    expect(inv.reminderEnabled).toBe(false);
    expect(inv.lateFeeOptOut).toBe(true);
    expect(result.warnings.join(' ')).toMatch(/Invoice INV-10 \(row 4\): skipped — no line items/);
  });

  it('auto-maps QuickBooks batch, Xero sales, Wave, and FreshBooks invoice headers', () => {
    expect(autoMapCsvHeaders('invoices', [...QBO_CSV_HEADERS])).toMatchObject({
      invoiceNumber: 0,
      clientName: 1,
      date: 2,
      dueDate: 3,
      paymentTerms: 4,
      itemName: 5,
      description: 6,
      quantity: 7,
      unitPrice: 8,
      lineAmount: 9,
      taxable: 10,
      currency: 12,
      notes: 13,
    });
    expect(autoMapCsvHeaders('invoices', [...XERO_CSV_HEADERS])).toMatchObject({
      clientName: 0,
      clientEmail: 1,
      invoiceNumber: 2,
      poNumber: 3,
      date: 4,
      dueDate: 5,
      description: 6,
      quantity: 7,
      unitPrice: 8,
      discount: 9,
      taxable: 11,
      currency: 13,
    });
    expect(
      autoMapCsvHeaders('invoices', ['Invoice Number', 'Customer', 'Invoice Date', 'Due Date', 'Product', 'Description', 'Quantity', 'Price', 'Amount', 'Currency'])
    ).toMatchObject({ invoiceNumber: 0, clientName: 1, date: 2, dueDate: 3, itemName: 4, description: 5, quantity: 6, unitPrice: 7, lineAmount: 8, currency: 9 });
    expect(
      autoMapCsvHeaders('invoices', ['Client Name', 'Invoice #', 'Date Issued', 'Invoice Status', 'Item Name', 'Item Description', 'Rate', 'Quantity', 'Line Subtotal', 'Currency'])
    ).toMatchObject({ clientName: 0, invoiceNumber: 1, date: 2, status: 3, itemName: 4, description: 5, unitPrice: 6, quantity: 7, lineAmount: 8, currency: 9 });
  });

  it('round-trips EgretBill 20-column invoice exports', () => {
    const first = importText('invoices', buildSampleCsv('invoices'));
    expect(first.readyCount).toBe(2);
    const exported = serializeInvoicesToCsv(first.data.invoices);
    const second = importText('invoices', exported);
    expect(second.readyCount).toBe(2);
    expect(second.data.invoices.map((i) => [i.invoiceNumber, i.status, i.currencyCode, i.grandTotal])).toEqual(
      first.data.invoices.map((i) => [i.invoiceNumber, i.status, i.currencyCode, i.grandTotal])
    );
  });

  it('reports malformed rows, bad dates, and strips unsafe payment links', () => {
    const result = importText(
      'invoices',
      csv([
        ['Invoice Number', 'Date', 'Description', 'Qty', 'Amount', 'Payment Link'],
        ['', '2026-01-01', 'No number', '1', '10', ''],
        ['A-1', 'someday', 'Bad date', '1', '10', 'javascript:alert(1)'],
        ['A-2', '2026-01-02', 'Bad qty', 'lots', '10', 'data:text/html,hi'],
        ['A-3', '2026-01-03', 'Negative', '1', '-10', ''],
        ['A-4', '2026-01-04', 'Split amount', '3', '100', 'https://pay.example.com/a4'],
      ])
    );
    const notes = result.warnings.join(' ');
    expect(notes).toMatch(/Row 2: skipped — no invoice number/);
    expect(notes).toMatch(/couldn’t read the date “someday” — used today/);
    expect(notes).toMatch(/Row 4: skipped a line on invoice A-2/);
    expect(notes).toMatch(/negative line on invoice A-3/);
    expect(notes).toMatch(/removed an unsafe or invalid payment link/);
    expect(result.data.invoices.map((i) => i.invoiceNumber)).toEqual(['A-1', 'A-4']);
    expect(result.data.invoices[0].paymentLink).toBe('');
    const a4 = result.data.invoices[1];
    expect(a4.paymentLink).toBe('https://pay.example.com/a4');
    expect(a4.lineItems[0]).toMatchObject({ quantity: 1, unitPrice: 100 });
    expect(a4.grandTotal).toBe(100);
  });

  it('skips invoice numbers already in the workspace and requires an invoice number column', () => {
    const dup = importText(
      'invoices',
      csv([
        ['Invoice Number', 'Amount'],
        ['INV-1', '10'],
        ['INV-2', '20'],
      ]),
      { existingInvoiceNumbers: ['inv-1'] }
    );
    expect(dup.data.invoices.map((i) => i.invoiceNumber)).toEqual(['INV-2']);
    expect(dup.warnings.join(' ')).toMatch(/already exists/);

    const parsed = parseCsvFile(csv([['Customer', 'Amount'], ['Jordan', '10']]));
    const missing = buildCsvImport('invoices', parsed, autoMapCsvHeaders('invoices', parsed.headers));
    expect(missing.missingRequired).toEqual(['Invoice Number']);
    expect(missing.readyCount).toBe(0);
  });
});

describe('csvImport: sample templates & backup contract', () => {
  it.each([
    ['clients', 2],
    ['items', 3],
    ['invoices', 2],
  ] as const)('round-trips the %s sample CSV with zero warnings and a valid merge payload', (kind, expected) => {
    const sample = buildSampleCsv(kind);
    expect(sample.startsWith('\uFEFF')).toBe(true);
    const result = importText(kind, sample);
    expect(result.readyCount).toBe(expected);
    expect(result.warnings).toEqual([]);
    expect(result.data.businessProfile).toBeUndefined();

    const { sanitized, hasValidData, skippedCorrupt } = sanitizeBackupPayload(result.data);
    expect(hasValidData).toBe(true);
    expect(skippedCorrupt.total).toBe(0);
    expect(sanitized.businessProfile).toBeUndefined();
    expect(sanitized.clients.length + sanitized.items.length + sanitized.invoices.length).toBe(expected);
    if (kind === 'invoices') {
      expect(sanitized.invoices.every((inv) => inv.reminderEnabled === false)).toBe(true);
    }
  });

  it('keeps the Montréal sample note with its embedded quotes and comma intact', () => {
    const result = importText('clients', buildSampleCsv('clients'));
    expect(result.data.clients[1]).toMatchObject({
      name: 'Amélie Tremblay',
      notes: 'Bills in CAD, "Net 30"',
      address: '45 Rue Sainte-Catherine, Montréal, QC H2X 1K4',
    });
  });
});

describe('csvImport: pre-launch audit hardening', () => {
  it('rejects files wider than the column cap', () => {
    const wide = `${Array.from({ length: CSV_IMPORT_MAX_COLUMNS + 1 }, (_, i) => `C${i}`).join(',')}\nx`;
    expect(() => parseCsvFile(wide)).toThrow(/more than 200 columns/);
    const ok = `${Array.from({ length: CSV_IMPORT_MAX_COLUMNS }, (_, i) => `C${i}`).join(',')}\nx`;
    expect(parseCsvFile(ok).headers).toHaveLength(200);
  });

  it('reads 0.0825 as 8.25% (with a note) but keeps 0.5 as 0.5%', () => {
    const result = importText(
      'invoices',
      csv([
        ['Invoice Number', 'Amount', 'Tax Rate'],
        ['T-1', '100', '0.0825'],
        ['T-2', '100', '0.5'],
      ])
    );
    const [t1, t2] = result.data.invoices;
    expect(t1.taxRate).toBe(8.25);
    expect(t2.taxRate).toBe(0.5);
    expect(result.warnings.join(' ')).toMatch(/read tax rate “0.0825” as 8.25%/);
  });

  it('clamps amount paid to the total, caps 100 lines per invoice, and rejects private-IP payment links', () => {
    const rows = [['Invoice Number', 'Description', 'Amount', 'Amount Paid', 'Payment Link']];
    rows.push(['P-1', 'Job', '50', '999', 'http://127.0.0.1/pay']);
    for (let i = 0; i < 101; i += 1) rows.push(['L-1', `Line ${i}`, '1', '', '']);
    const result = importText('invoices', csv(rows));
    const p1 = result.data.invoices.find((i) => i.invoiceNumber === 'P-1')!;
    expect(p1.amountPaid).toBe(50);
    expect(p1.paymentLink).toBe('');
    const l1 = result.data.invoices.find((i) => i.invoiceNumber === 'L-1')!;
    expect(l1.lineItems).toHaveLength(100);
    expect(result.warnings.join(' ')).toMatch(/kept the first 100 line items/);
  });

  it('uses options.now for missing dates, enforces the 254-char email limit, and notes ambiguous slash dates', () => {
    const longEmail = `${'a'.repeat(245)}@example.com`;
    const result = importText(
      'invoices',
      csv([
        ['Invoice Number', 'Date', 'Client Email', 'Amount', 'Discount'],
        ['D-1', '', longEmail, '10', 'lots'],
        ['D-2', '03/04/2026', 'ok@example.com', '10', ''],
      ]),
      { now: new Date(2026, 5, 15, 12) }
    );
    const [d1, d2] = result.data.invoices;
    expect(d1.date).toBe('2026-06-15');
    expect(d1.clientEmail).toBe('');
    expect(d2.date).toBe('2026-03-04');
    const notes = result.warnings.join(' ');
    expect(notes).toMatch(/left out a client email/);
    expect(notes).toMatch(/couldn’t read the discount “lots”/);
    expect(notes).toMatch(/read as month\/day/);
  });

  it('shows invoice status in the preview', () => {
    const result = importText('invoices', buildSampleCsv('invoices'));
    expect(result.preview.columns).toContain('Status');
    expect(result.preview.rows[0]).toContain('Paid');
  });

  it('stamps historical invoices with their issue date instead of today', () => {
    const result = importText(
      'invoices',
      csv([
        ['Invoice Number', 'Date', 'Status', 'Amount'],
        ['HIST-1', '2024-03-15', 'Paid', '250'],
      ]),
      { now: new Date(2026, 5, 15, 12) }
    );
    expect(result.data.invoices[0].createdAt).toBe('2024-03-15T00:00:00.000Z');
    expect(result.data.invoices[0].updatedAt).toBe('2024-03-15T00:00:00.000Z');
  });
});
