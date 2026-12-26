import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  parseBuilderPrefillParams,
  parseSmartPasteText,
} from '../smartPasteParser';

const REPO_ROOT = path.resolve(__dirname, '../..');
const EXT_DIR = path.join(REPO_ROOT, 'extensions/chrome-quick-invoice');

describe('PR #19: Smart Paste Parser, URL Pre-Fill & Chrome Extension MV3', () => {
  it('parses contractor email headers, PO #, Canadian HST, phone, address, and line items', () => {
    const sample = `From: Mike Carter <mike@harborviewplumbing.example>
Phone: (416) 555-0194
Address: 214 Queen St W, Suite 300
Toronto, ON M5V 1Z4
PO #4821
Currency: CAD
HST 13%
Net 15

- 5 hrs @ $120/hr - Kitchen sink rough-in
- Emergency call-out - $185.00`;

    const res = parseSmartPasteText(sample);
    expect(res.clientName).toBe('Mike Carter');
    expect(res.clientEmail).toBe('mike@harborviewplumbing.example');
    expect(res.clientPhone).toBe('(416) 555-0194');
    expect(res.clientAddress).toContain('214 Queen St W');
    expect(res.clientAddress).toContain('Toronto, ON M5V 1Z4');
    expect(res.poNumber).toBe('4821');
    expect(res.currencyCode).toBe('CAD');
    expect(res.taxRate).toBe(13);
    expect(res.paymentTerms).toBe('Net 15');
    expect(res.lineItems).toHaveLength(2);
    expect(res.lineItems[0]).toMatchObject({
      description: 'Kitchen sink rough-in',
      quantity: 5,
      unitType: 'hour',
      unitPrice: 120,
    });
    expect(res.lineItems[1]).toMatchObject({
      description: 'Emergency call-out',
      quantity: 1,
      unitType: 'flat',
      unitPrice: 185,
    });
    expect(res.matchedFieldCount).toBeGreaterThanOrEqual(8);
  });

  it('parses UK GBP/VAT scope, parenthesized quantities, 3-decimal tax, and closing signature names', () => {
    const sample = `VAT 20%
Website audit: £450
Landing page copy (3 x £160)

Thanks,
Sarah Chen`;
    const res = parseSmartPasteText(sample);
    expect(res.currencyCode).toBe('GBP');
    expect(res.taxRate).toBe(20);
    expect(res.clientName).toBe('Sarah Chen');
    expect(res.lineItems).toHaveLength(2);
    expect(res.lineItems[0]).toMatchObject({ description: 'Website audit', quantity: 1, unitPrice: 450 });
    expect(res.lineItems[1]).toMatchObject({ description: 'Landing page copy', quantity: 3, unitPrice: 160 });

    const qst = parseSmartPasteText('QST 9.975%\nAdvisory: 1000 CAD');
    expect(qst.taxRate).toBe(9.975);
    expect(qst.currencyCode).toBe('CAD');

    const empty = parseSmartPasteText('   \n  ');
    expect(empty.matchedFieldCount).toBe(0);
    expect(empty.lineItems).toEqual([]);
  });

  it('sanitizes URL pre-fill params strictly and rejects invalid emails/currencies/out-of-range values', () => {
    const valid = parseBuilderPrefillParams(
      new URLSearchParams({
        sp_source: 'extension',
        sp_client: 'Apex Roofing\u0007',
        sp_email: 'ap@apex.example',
        sp_currency: 'aud',
        sp_tax: '10',
        sp_desc: 'Roof inspection',
        sp_qty: '3.5',
        sp_unit: 'hour',
        sp_rate: '140',
      })
    );
    expect(valid).not.toBeNull();
    expect(valid?.clientName).toBe('Apex Roofing');
    expect(valid?.clientEmail).toBe('ap@apex.example');
    expect(valid?.currencyCode).toBe('AUD');
    expect(valid?.taxRate).toBe(10);
    expect(valid?.lineItems[0]).toEqual({
      description: 'Roof inspection',
      quantity: 3.5,
      unitType: 'hour',
      unitPrice: 140,
    });

    const hostile = parseBuilderPrefillParams(
      new URLSearchParams({
        sp_email: 'not-an-email',
        sp_currency: 'ZZZ',
        sp_tax: '999',
      })
    );
    expect(hostile).toBeNull();
  });

  it('ships a compliant Manifest V3 Chrome Extension with zero host_permissions, real PNG icons, and no inline JS/eval', async () => {
    const manifestRaw = fs.readFileSync(path.join(EXT_DIR, 'manifest.json'), 'utf8');
    const manifest = JSON.parse(manifestRaw) as {
      manifest_version: number;
      permissions: string[];
      host_permissions?: string[];
      icons: Record<string, string>;
      background: { service_worker: string; type?: string };
    };
    expect(manifest.manifest_version).toBe(3);
    expect(manifest.host_permissions).toBeUndefined();
    expect(manifest.permissions).not.toContain('tabs');
    expect(manifest.permissions).not.toContain('<all_urls>');
    expect(manifest.background.service_worker).toBe('background.js');

    // Verify exact PNG dimensions via PNG IHDR header (bytes 16..24 big-endian)
    for (const size of [16, 48, 128]) {
      const iconPath = path.join(EXT_DIR, manifest.icons[String(size)]);
      expect(fs.existsSync(iconPath), iconPath).toBe(true);
      const buf = fs.readFileSync(iconPath);
      expect(buf.subarray(1, 4).toString('ascii')).toBe('PNG');
      expect(buf.readUInt32BE(16)).toBe(size);
      expect(buf.readUInt32BE(20)).toBe(size);
    }

    const popupHtml = fs.readFileSync(path.join(EXT_DIR, 'popup/popup.html'), 'utf8');
    expect(popupHtml).not.toMatch(/<script(?![^>]*\bsrc=)/i);
    expect(popupHtml).not.toMatch(/\bonclick\s*=/i);

    const bgJs = fs.readFileSync(path.join(EXT_DIR, 'background.js'), 'utf8');
    const popupJs = fs.readFileSync(path.join(EXT_DIR, 'popup/popup.js'), 'utf8');
    expect(bgJs).not.toMatch(/\beval\s*\(|new\s+Function|setTimeout\s*\(|setInterval\s*\(/);
    expect(popupJs).not.toMatch(/\beval\s*\(|new\s+Function|\.then\s*\(/);

    // Import shared ES module directly and test URL generation & Quebec dual-tax math
    const parserMod = (await import(
      pathToFileURL(path.join(EXT_DIR, 'shared/parser.js')).href
    )) as {
      computeTaxTotals: (input: {
        quantity: number;
        unitPrice: number;
        primaryRate: number;
        secondaryRate: number;
      }) => { subtotal: number; primaryTax: number; secondaryTax: number; total: number };
      parseSelectionText: (raw: string) => Record<string, unknown>;
      buildPrefillUrl: (fields: Record<string, unknown>) => string;
    };

    expect(
      parserMod.computeTaxTotals({
        quantity: 10,
        unitPrice: 125,
        primaryRate: 5,
        secondaryRate: 9.975,
      })
    ).toEqual({
      subtotal: 1250,
      primaryTax: 62.5,
      secondaryTax: 124.69,
      total: 1437.19,
    });

    const parsed = parserMod.parseSelectionText('From: Alex <alex@acme.example>\nPO #991\n3 hrs @ $120/hr');
    const url = parserMod.buildPrefillUrl(parsed);
    expect(url.startsWith('https://www.freeinvoice.live/builder?')).toBe(true);
    const parsedBack = parseBuilderPrefillParams(new URL(url).searchParams);
    expect(parsedBack?.clientName).toBe('Alex');
    expect(parsedBack?.clientEmail).toBe('alex@acme.example');
    expect(parsedBack?.poNumber).toBe('991');
    expect(parsedBack?.lineItems[0]?.quantity).toBe(3);
    expect(parsedBack?.lineItems[0]?.unitPrice).toBe(120);
  });

  it('preserves Quebec dual-tax totals on builder handoff, keeps icons clean, and discloses extension on /privacy', async () => {
    const popupJs = fs.readFileSync(path.join(EXT_DIR, 'popup/popup.js'), 'utf8');
    expect(popupJs).toContain('getCombinedTaxPayload');
    expect(popupJs).not.toMatch(/taxRate:\s*tax\.primary\b/);

    const parserMod = (await import(
      pathToFileURL(path.join(EXT_DIR, 'shared/parser.js')).href
    )) as {
      buildPrefillUrl: (fields: Record<string, unknown>) => string;
    };
    const qcUrl = parserMod.buildPrefillUrl({
      currencyCode: 'CAD',
      taxRate: Math.round((5 + 9.975) * 1000) / 1000,
      notes: 'Includes 5% GST + 9.975% QST',
      description: 'Advisory sprint',
      quantity: 2,
      unitPrice: 500,
      unitType: 'item',
    });
    const qcParsed = parseBuilderPrefillParams(new URL(qcUrl).searchParams);
    expect(qcParsed?.currencyCode).toBe('CAD');
    expect(qcParsed?.taxRate).toBe(14.975);
    expect(qcParsed?.notes).toContain('5% GST + 9.975% QST');

    const manifestRaw = fs.readFileSync(path.join(EXT_DIR, 'manifest.json'), 'utf8');
    const manifest = JSON.parse(manifestRaw) as { icons: Record<string, string> };
    const expectedIcons = Object.values(manifest.icons)
      .map((p) => path.basename(p))
      .sort();
    const actualIcons = fs.readdirSync(path.join(EXT_DIR, 'icons')).sort();
    expect(actualIcons).toEqual(expectedIcons);

    const privacyPage = fs.readFileSync(path.join(REPO_ROOT, 'app/privacy/page.tsx'), 'utf8');
    expect(privacyPage).toContain('Quick Invoice');
    expect(privacyPage).toContain('contextMenus');
    expect(privacyPage).toContain('storage');
    expect(privacyPage).toContain('alarms');
    expect(privacyPage).toContain('chrome.storage.local');
  });
});
