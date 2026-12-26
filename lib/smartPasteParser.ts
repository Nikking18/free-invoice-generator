import { CURRENCIES, type UnitType } from './types';

export interface SmartPasteLineItem {
  description: string;
  quantity: number;
  unitType: UnitType;
  unitPrice: number;
}

export interface SmartPasteResult {
  clientName?: string;
  clientEmail?: string;
  clientPhone?: string;
  clientAddress?: string;
  poNumber?: string;
  currencyCode?: string;
  taxRate?: number;
  paymentTerms?: string;
  lineItems: SmartPasteLineItem[];
  notes?: string;
  source?: string;
  matchedFieldCount: number;
}

const VALID_CURRENCY_CODES = new Set(CURRENCIES.map((c) => c.code));
const VALID_UNIT_TYPES: ReadonlySet<UnitType> = new Set([
  'hour',
  'item',
  'service',
  'day',
  'flat',
  'sq ft',
  'mile',
  'custom',
]);

function stripControlChars(raw: string): string {
  return raw.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim();
}

function clampText(raw: string | undefined | null, maxLen: number): string | undefined {
  if (!raw) return undefined;
  const cleaned = stripControlChars(raw).replace(/\s+/g, ' ').trim();
  if (!cleaned) return undefined;
  return cleaned.slice(0, maxLen);
}

function clampMultiline(raw: string | undefined | null, maxLen: number): string | undefined {
  if (!raw) return undefined;
  const cleaned = raw
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .join('\n')
    .trim();
  if (!cleaned) return undefined;
  return cleaned.slice(0, maxLen);
}

function parseNumberSafe(raw: string | undefined | null): number | undefined {
  if (!raw) return undefined;
  const num = Number(raw.replace(/,/g, '').trim());
  return Number.isFinite(num) ? num : undefined;
}

function mapUnitWord(word: string | undefined): UnitType {
  const w = (word || '').toLowerCase();
  if (/^(hr|hrs|hour|hours)$/.test(w)) return 'hour';
  if (/^(day|days)$/.test(w)) return 'day';
  if (/^(sqft|sq\.?\s*ft|square\s*feet?)$/.test(w)) return 'sq ft';
  if (/^(mile|miles|mi)$/.test(w)) return 'mile';
  if (/^(flat|fixed|project|lump)$/.test(w)) return 'flat';
  if (/^(service|services|session)$/.test(w)) return 'service';
  return 'item';
}

function detectCurrencyCode(text: string): string | undefined {
  const isoMatch = /\b(CAD|AUD|NZD|GBP|EUR|USD|INR|CHF|SGD|SEK|DKK|NOK|JPY|CNY|BRL|MXN|ZAR|AED)\b/i.exec(text);
  if (isoMatch) {
    const code = isoMatch[1].toUpperCase();
    if (VALID_CURRENCY_CODES.has(code)) return code;
  }
  if (/CA\$|C\$/i.test(text)) return 'CAD';
  if (/A\$|AU\$/i.test(text)) return 'AUD';
  if (/NZ\$/i.test(text)) return 'NZD';
  if (/£/.test(text)) return 'GBP';
  if (/€/.test(text)) return 'EUR';
  if (/₹/.test(text)) return 'INR';
  if (/\$/.test(text)) return 'USD';
  return undefined;
}

function countMatchedFields(result: Omit<SmartPasteResult, 'matchedFieldCount'>): number {
  let count = 0;
  if (result.clientName) count++;
  if (result.clientEmail) count++;
  if (result.clientPhone) count++;
  if (result.clientAddress) count++;
  if (result.poNumber) count++;
  if (result.currencyCode) count++;
  if (result.taxRate !== undefined) count++;
  if (result.paymentTerms) count++;
  if (result.lineItems.length > 0) count += result.lineItems.length;
  return count;
}

function parseLineItems(lines: string[]): SmartPasteLineItem[] {
  const items: SmartPasteLineItem[] = [];
  const moneySym = '(?:CA\\$|AU\\$|NZ\\$|C\\$|A\\$|[$£€₹])?';

  for (const rawLine of lines) {
    const line = rawLine.replace(/^[\s•*\-–—]+/, '').trim();
    if (!line) continue;
    // Skip explicit header/metadata lines
    if (/^(from|to|bill\s*to|client|email|phone|tel|address|addr|po|purchase\s*order|tax|gst|hst|qst|vat|terms|payment\s*terms|due|note|notes|subject|date|hi|hello|hey|thanks|regards|best|cheers)\b\s*[:#]?/i.test(line)) {
      continue;
    }

    // Pattern 1: "5 hrs @ $120/hr - Kitchen rewiring" or "5 hours at £95 - Consulting"
    const p1 = new RegExp(
      `^(\\d+(?:\\.\\d+)?)\\s*(hrs?|hours?|days?|units?|items?|sq\\.?\\s*ft|miles?|mi)?\\s*(?:@|at)\\s*${moneySym}\\s*([\\d,]+(?:\\.\\d{1,2})?)(?:\\s*\\/\\s*(?:hr|hour|day|item|unit|mi|mile))?\\s*(?:[-–—:]\\s*(.+))?$`,
      'i'
    ).exec(line);
    if (p1) {
      const qty = parseNumberSafe(p1[1]);
      const price = parseNumberSafe(p1[3]);
      if (qty && qty > 0 && price !== undefined && price >= 0) {
        items.push({
          description: clampText(p1[4] || 'Service', 200) || 'Service',
          quantity: Math.min(100000, qty),
          unitType: mapUnitWord(p1[2]),
          unitPrice: Math.min(10000000, price),
        });
        continue;
      }
    }

    // Pattern 2: "Logo design (3 x $150)" or "Consulting: 4 hours at $95/hr" or "Pipe repair, 2 hrs @ $110"
    const p2 = new RegExp(
      `^(.{2,140}?)[,:(\\-–—]+\\s*(\\d+(?:\\.\\d+)?)\\s*(hrs?|hours?|days?|units?|items?|sq\\.?\\s*ft|miles?|mi)?\\s*(?:x|×|@|at)\\s*${moneySym}\\s*([\\d,]+(?:\\.\\d{1,2})?)(?:\\s*\\/\\s*(?:hr|hour|day|item|unit))?\\)?$`,
      'i'
    ).exec(line);
    if (p2) {
      const qty = parseNumberSafe(p2[2]);
      const price = parseNumberSafe(p2[4]);
      const desc = clampText(p2[1].replace(/[(\s,:;\-–—]+$/, ''), 200);
      if (desc && qty && qty > 0 && price !== undefined && price >= 0) {
        items.push({
          description: desc,
          quantity: Math.min(100000, qty),
          unitType: mapUnitWord(p2[3]),
          unitPrice: Math.min(10000000, price),
        });
        continue;
      }
    }

    // Pattern 3: "Website audit: £450" or "Emergency pipe repair — $285.00" or "Banner design $300 USD"
    const p3 = new RegExp(
      `^(.{3,140}?)\\s*(?:[:\\-–—]+\\s*|\\s+)(?:(?:CA\\$|AU\\$|NZ\\$|C\\$|A\\$|[$£€₹])\\s*([\\d,]+(?:\\.\\d{1,2})?)|([\\d,]+(?:\\.\\d{1,2})?)\\s*(?:USD|CAD|AUD|NZD|GBP|EUR|INR))\\s*(?:USD|CAD|AUD|NZD|GBP|EUR|INR)?$`,
      'i'
    ).exec(line);
    if (p3) {
      const price = parseNumberSafe(p3[2] || p3[3]);
      const desc = clampText(p3[1].replace(/[:\-–—\s]+$/, ''), 200);
      if (desc && price !== undefined && price > 0 && !/total|subtotal|balance|deposit|tax|gst|hst|vat/i.test(desc)) {
        items.push({
          description: desc,
          quantity: 1,
          unitType: 'flat',
          unitPrice: Math.min(10000000, price),
        });
      }
    }
  }

  return items.slice(0, 25);
}

export function parseSmartPasteText(rawText: string): SmartPasteResult {
  const cleaned = stripControlChars(rawText.replace(/\r\n/g, '\n'));
  if (!cleaned) {
    return { lineItems: [], matchedFieldCount: 0 };
  }

  const lines = cleaned
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  let clientName: string | undefined;
  let clientEmail: string | undefined;
  let clientPhone: string | undefined;
  let clientAddress: string | undefined;
  let poNumber: string | undefined;
  let taxRate: number | undefined;
  let paymentTerms: string | undefined;

  // Email Header: "From: Sarah Chen <sarah@northstar.co>"
  const fromAngleMatch = /^from\s*:\s*([^<\n]+?)\s*<\s*([^\s<>@]+@[^\s<>@]+\.[^\s<>@]+)\s*>/im.exec(cleaned);
  if (fromAngleMatch) {
    clientName = clampText(fromAngleMatch[1].replace(/^["']|["']$/g, ''), 120);
    clientEmail = clampText(fromAngleMatch[2], 160);
  }

  // Explicit Client / Bill To label
  const clientMatch = /^(?:client|bill\s*to|customer|company|attn)\s*:\s*(.+)$/im.exec(cleaned);
  if (clientMatch) {
    const val = clientMatch[1].trim();
    const emailInside = /<\s*([^\s<>@]+@[^\s<>@]+\.[^\s<>@]+)\s*>/.exec(val);
    if (emailInside) {
      clientName = clampText(val.replace(emailInside[0], '').trim(), 120);
      clientEmail = clientEmail ?? clampText(emailInside[1], 160);
    } else {
      clientName = clampText(val, 120);
    }
  }

  // Fallback Email anywhere in text
  if (!clientEmail) {
    const emailMatch = /\b([A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,})\b/.exec(cleaned);
    if (emailMatch) clientEmail = clampText(emailMatch[1], 160);
  }

  // Phone number
  const phoneLabeled = /^(?:phone|tel|mobile|cell|call)\s*:\s*([+\d][\d\s().\-]{6,22}\d)/im.exec(cleaned);
  const phoneAny = /(\+?\d{1,3}[\s.-]?)?\(?\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}/.exec(cleaned);
  if (phoneLabeled) {
    clientPhone = clampText(phoneLabeled[1], 40);
  } else if (phoneAny) {
    clientPhone = clampText(phoneAny[0], 40);
  }

  // PO Number
  const poMatch = /\b(?:PO|P\.O\.|Purchase\s*Order)\s*(?:#|No\.?|Number)?\s*[:\-]?\s*([A-Za-z0-9][A-Za-z0-9\-/]{1,28})/i.exec(cleaned);
  if (poMatch) {
    poNumber = clampText(poMatch[1], 40);
  }

  // Tax Rate (supports 3-decimal rates like 8.875% and 9.975%)
  const taxMatch = /\b(?:sales\s*tax|tax|VAT|GST|HST|QST|PST)\s*[:@]?\s*(\d{1,2}(?:\.\d{1,3})?)\s*%/i.exec(cleaned);
  if (taxMatch) {
    const parsedTax = parseNumberSafe(taxMatch[1]);
    if (parsedTax !== undefined && parsedTax >= 0 && parsedTax <= 100) {
      taxRate = parsedTax;
    }
  }

  // Payment Terms
  const termsMatch = /\b(Net\s*(?:7|14|15|30|45|60|90)|Due\s+(?:on|upon)\s+Receipt)\b/i.exec(cleaned);
  if (termsMatch) {
    const raw = termsMatch[1].replace(/\s+/g, ' ').trim();
    paymentTerms = /^due/i.test(raw) ? 'Due on Receipt' : raw.replace(/^net/i, 'Net');
  }

  // Labeled Address (optionally captures following street/city line)
  const addrIdx = lines.findIndex((l) => /^(?:address|addr|location|billing\s*address)\s*:/i.test(l));
  if (addrIdx !== -1) {
    const first = lines[addrIdx].replace(/^(?:address|addr|location|billing\s*address)\s*:\s*/i, '').trim();
    const parts = first ? [first] : [];
    const nextLine = lines[addrIdx + 1];
    if (
      nextLine &&
      !/^(from|to|email|phone|tel|po|tax|gst|hst|vat|terms|due|note|notes)\b\s*[:#]?/i.test(nextLine) &&
      /\d{4,6}|[A-Z]\d[A-Z]\s*\d[A-Z]\d|\b[A-Z]{2}\s+\d{5}\b/i.test(nextLine)
    ) {
      parts.push(nextLine);
    }
    clientAddress = clampMultiline(parts.join('\n'), 260);
  } else {
    // Unlabeled street address heuristic (line with street suffix)
    const streetIdx = lines.findIndex((l) =>
      /^\d{1,5}\s+[A-Za-z0-9.'\s]{2,40}\b(?:St|Street|Ave|Avenue|Rd|Road|Blvd|Boulevard|Dr|Drive|Ln|Lane|Way|Ct|Court|Hwy|Highway|High\s+St)\b/i.test(l)
    );
    if (streetIdx !== -1) {
      const parts = [lines[streetIdx]];
      const next = lines[streetIdx + 1];
      if (next && /,|^[A-Za-z\s]+,\s*[A-Z]{2}\b|\b[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}\b|\b\d{4,5}\b/.test(next)) {
        parts.push(next);
      }
      clientAddress = clampMultiline(parts.join('\n'), 260);
    }
  }

  // Fallback Client Name from closing signature ("Thanks, Mike Carter") if still empty
  if (!clientName) {
    const sigIdx = lines.findIndex((l) => /^(?:thanks|thank\s+you|best|regards|cheers|sincerely)[,!.]?$/i.test(l));
    if (sigIdx !== -1 && lines[sigIdx + 1]) {
      const candidate = lines[sigIdx + 1];
      if (
        candidate.length >= 2 &&
        candidate.length <= 60 &&
        !candidate.includes('@') &&
        !/\d/.test(candidate)
      ) {
        clientName = clampText(candidate, 120);
      }
    }
  }

  const currencyCode = detectCurrencyCode(cleaned);
  const lineItems = parseLineItems(lines);

  const partial: Omit<SmartPasteResult, 'matchedFieldCount'> = {
    ...(clientName ? { clientName } : {}),
    ...(clientEmail ? { clientEmail } : {}),
    ...(clientPhone ? { clientPhone } : {}),
    ...(clientAddress ? { clientAddress } : {}),
    ...(poNumber ? { poNumber } : {}),
    ...(currencyCode ? { currencyCode } : {}),
    ...(taxRate !== undefined ? { taxRate } : {}),
    ...(paymentTerms ? { paymentTerms } : {}),
    lineItems,
  };

  return {
    ...partial,
    matchedFieldCount: countMatchedFields(partial),
  };
}

export function parseBuilderPrefillParams(params: URLSearchParams): SmartPasteResult | null {
  const clientName = clampText(params.get('sp_client'), 200);
  const clientEmailRaw = clampText(params.get('sp_email'), 200);
  const clientEmail =
    clientEmailRaw && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clientEmailRaw)
      ? clientEmailRaw
      : undefined;
  const clientPhone = clampText(params.get('sp_phone'), 60);
  const clientAddress = clampMultiline(params.get('sp_address'), 300);
  const poNumber = clampText(params.get('sp_po'), 60);

  const currencyRaw = params.get('sp_currency')?.trim().toUpperCase();
  const currencyCode =
    currencyRaw && VALID_CURRENCY_CODES.has(currencyRaw) ? currencyRaw : undefined;

  const taxNum = parseNumberSafe(params.get('sp_tax'));
  const taxRate =
    taxNum !== undefined && taxNum >= 0 && taxNum <= 100
      ? Math.round(taxNum * 1000) / 1000
      : undefined;

  const notes = clampMultiline(params.get('sp_notes'), 500);
  const source = clampText(params.get('sp_source'), 40);

  const desc = clampText(params.get('sp_desc'), 200);
  const rawQty = parseNumberSafe(params.get('sp_qty'));
  const rawRate = parseNumberSafe(params.get('sp_rate'));
  const rawUnit = params.get('sp_unit')?.trim().toLowerCase() as UnitType | undefined;
  const unitType: UnitType =
    rawUnit && VALID_UNIT_TYPES.has(rawUnit) ? rawUnit : 'hour';

  const lineItems: SmartPasteLineItem[] = [];
  if (desc || rawRate !== undefined || rawQty !== undefined) {
    const quantity =
      rawQty !== undefined ? Math.min(100000, Math.max(0.01, rawQty)) : 1;
    const unitPrice =
      rawRate !== undefined ? Math.min(10000000, Math.max(0, rawRate)) : 0;
    lineItems.push({
      description: desc || 'Services rendered',
      quantity,
      unitType,
      unitPrice,
    });
  }

  const partial: Omit<SmartPasteResult, 'matchedFieldCount'> = {
    ...(clientName ? { clientName } : {}),
    ...(clientEmail ? { clientEmail } : {}),
    ...(clientPhone ? { clientPhone } : {}),
    ...(clientAddress ? { clientAddress } : {}),
    ...(poNumber ? { poNumber } : {}),
    ...(currencyCode ? { currencyCode } : {}),
    ...(taxRate !== undefined ? { taxRate } : {}),
    ...(notes ? { notes } : {}),
    ...(source ? { source } : {}),
    lineItems,
  };

  const matchedFieldCount = countMatchedFields(partial) + (notes ? 1 : 0);
  if (matchedFieldCount === 0) return null;

  return {
    ...partial,
    matchedFieldCount,
  };
}
