export const FREE_INVOICE_BUILDER_URL = 'https://www.freeinvoice.live/builder';

export const EXT_CURRENCIES = [
  { code: 'USD', symbol: '$' },
  { code: 'CAD', symbol: 'CA$' },
  { code: 'GBP', symbol: '£' },
  { code: 'AUD', symbol: 'A$' },
  { code: 'NZD', symbol: 'NZ$' },
  { code: 'EUR', symbol: '€' },
  { code: 'INR', symbol: '₹' },
  { code: 'JPY', symbol: '¥' },
  { code: 'CNY', symbol: 'CN¥' },
  { code: 'CHF', symbol: 'CHF ' },
  { code: 'SGD', symbol: 'S$' },
  { code: 'BRL', symbol: 'R$' },
  { code: 'MXN', symbol: 'MX$' },
  { code: 'ZAR', symbol: 'R' },
  { code: 'AED', symbol: 'AED ' },
  { code: 'SEK', symbol: 'SEK ' },
  { code: 'DKK', symbol: 'DKK ' },
  { code: 'NOK', symbol: 'NOK ' },
];

export const EXT_TAX_PRESETS = [
  { id: 'none', label: 'No tax (0%)', primary: 0, secondary: 0, secondaryLabel: '' },
  { id: 'us_nyc', label: 'US — NYC Sales Tax (8.875%)', primary: 8.875, secondary: 0, secondaryLabel: '' },
  { id: 'ca_qc', label: 'Canada — Quebec GST 5% + QST 9.975%', primary: 5, secondary: 9.975, secondaryLabel: 'QST' },
  { id: 'ca_on', label: 'Canada — Ontario HST (13%)', primary: 13, secondary: 0, secondaryLabel: '' },
  { id: 'uk_vat', label: 'UK — Standard VAT (20%)', primary: 20, secondary: 0, secondaryLabel: '' },
  { id: 'au_gst', label: 'Australia — GST (10%)', primary: 10, secondary: 0, secondaryLabel: '' },
  { id: 'nz_gst', label: 'New Zealand — GST (15%)', primary: 15, secondary: 0, secondaryLabel: '' },
  { id: 'ie_vat', label: 'Ireland — Standard VAT (23%)', primary: 23, secondary: 0, secondaryLabel: '' },
  { id: 'custom', label: 'Custom rate…', primary: 0, secondary: 0, secondaryLabel: '' },
];

const VALID_CODES = new Set(EXT_CURRENCIES.map((c) => c.code));

function cleanText(raw, maxLen) {
  if (!raw) return '';
  return String(raw)
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

export function computeTaxTotals({ quantity = 1, unitPrice = 0, primaryRate = 0, secondaryRate = 0 }) {
  const qty = Math.max(0, Number.isFinite(Number(quantity)) ? Number(quantity) : 0);
  const price = Math.max(0, Number.isFinite(Number(unitPrice)) ? Number(unitPrice) : 0);
  const pRate = Math.min(100, Math.max(0, Number.isFinite(Number(primaryRate)) ? Number(primaryRate) : 0));
  const sRate = Math.min(100, Math.max(0, Number.isFinite(Number(secondaryRate)) ? Number(secondaryRate) : 0));

  const subtotal = Math.round((qty * price + Number.EPSILON) * 100) / 100;
  const primaryTax = Math.round((subtotal * (pRate / 100) + Number.EPSILON) * 100) / 100;
  const secondaryTax = Math.round((subtotal * (sRate / 100) + Number.EPSILON) * 100) / 100;
  const total = Math.round((subtotal + primaryTax + secondaryTax + Number.EPSILON) * 100) / 100;
  return { subtotal, primaryTax, secondaryTax, total };
}

export function parseSelectionText(rawText) {
  const text = String(rawText || '').replace(/\r\n/g, '\n').trim();
  if (!text) return {};

  const result = {};

  const fromMatch = /^from\s*:\s*([^<\n]+?)\s*<\s*([^\s<>@]+@[^\s<>@]+\.[^\s<>@]+)\s*>/im.exec(text);
  if (fromMatch) {
    result.clientName = cleanText(fromMatch[1], 120);
    result.clientEmail = cleanText(fromMatch[2], 160);
  }

  const clientMatch = /^(?:client|bill\s*to|customer|company)\s*:\s*(.+)$/im.exec(text);
  if (clientMatch) {
    const val = clientMatch[1].trim();
    const angle = /<\s*([^\s<>@]+@[^\s<>@]+\.[^\s<>@]+)\s*>/.exec(val);
    if (angle) {
      result.clientName = cleanText(val.replace(angle[0], ''), 120);
      result.clientEmail = result.clientEmail || cleanText(angle[1], 160);
    } else {
      result.clientName = cleanText(val, 120);
    }
  }

  if (!result.clientEmail) {
    const emailMatch = /\b([A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,})\b/.exec(text);
    if (emailMatch) result.clientEmail = cleanText(emailMatch[1], 160);
  }

  const phoneMatch = /(\+?\d{1,3}[\s.-]?)?\(?\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}/.exec(text);
  if (phoneMatch) result.clientPhone = cleanText(phoneMatch[0], 40);

  const poMatch = /\b(?:PO|P\.O\.|Purchase\s*Order)\s*(?:#|No\.?)?\s*[:\-]?\s*([A-Za-z0-9][A-Za-z0-9\-/]{1,28})/i.exec(text);
  if (poMatch) result.poNumber = cleanText(poMatch[1], 40);

  const taxMatch = /\b(?:sales\s*tax|tax|VAT|GST|HST|QST)\s*[:@]?\s*(\d{1,2}(?:\.\d{1,3})?)\s*%/i.exec(text);
  if (taxMatch) {
    const taxVal = Number(taxMatch[1]);
    if (Number.isFinite(taxVal) && taxVal >= 0 && taxVal <= 100) {
      result.taxRate = taxVal;
    }
  }

  const isoMatch = /\b(CAD|AUD|NZD|GBP|EUR|USD|INR|CHF|SGD|SEK|DKK|NOK|JPY|CNY|BRL|MXN|ZAR|AED)\b/i.exec(text);
  if (isoMatch && VALID_CODES.has(isoMatch[1].toUpperCase())) {
    result.currencyCode = isoMatch[1].toUpperCase();
  } else if (/CA\$|C\$/i.test(text)) {
    result.currencyCode = 'CAD';
  } else if (/A\$|AU\$/i.test(text)) {
    result.currencyCode = 'AUD';
  } else if (/NZ\$/i.test(text)) {
    result.currencyCode = 'NZD';
  } else if (/£/.test(text)) {
    result.currencyCode = 'GBP';
  } else if (/€/.test(text)) {
    result.currencyCode = 'EUR';
  } else if (/\$/.test(text)) {
    result.currencyCode = 'USD';
  }

  const qtyRateMatch = /(\d+(?:\.\d+)?)\s*(hrs?|hours?|days?|units?|items?)?\s*(?:@|at|x|×)\s*(?:CA\$|AU\$|NZ\$|[$£€₹])?\s*([\d,]+(?:\.\d{1,2})?)/i.exec(text);
  if (qtyRateMatch) {
    result.quantity = Number(qtyRateMatch[1]);
    result.unitPrice = Number(qtyRateMatch[3].replace(/,/g, ''));
    result.description = cleanText(
      text.split('\n').find((l) => l.includes(qtyRateMatch[0])) || 'Services rendered',
      160
    );
  } else {
    const flatMatch = /(?:CA\$|AU\$|NZ\$|[$£€₹])\s*([\d,]+(?:\.\d{1,2})?)/.exec(text);
    if (flatMatch) {
      const amt = Number(flatMatch[1].replace(/,/g, ''));
      if (Number.isFinite(amt) && amt > 0) {
        result.quantity = 1;
        result.unitPrice = amt;
        result.description = cleanText(
          text.split('\n').find((l) => l.includes(flatMatch[0])) || 'Services rendered',
          160
        );
      }
    }
  }

  if (!result.clientName && !result.clientEmail && !result.unitPrice) {
    result.notes = cleanText(text, 240);
  }

  return result;
}

export function buildPrefillUrl(fields = {}) {
  const params = new URLSearchParams();
  params.set('sp_source', 'extension');

  if (fields.clientName) params.set('sp_client', cleanText(fields.clientName, 160));
  if (fields.clientEmail) params.set('sp_email', cleanText(fields.clientEmail, 160));
  if (fields.clientPhone) params.set('sp_phone', cleanText(fields.clientPhone, 40));
  if (fields.clientAddress) params.set('sp_address', cleanText(fields.clientAddress, 240));
  if (fields.poNumber) params.set('sp_po', cleanText(fields.poNumber, 40));
  if (fields.currencyCode && VALID_CODES.has(String(fields.currencyCode).toUpperCase())) {
    params.set('sp_currency', String(fields.currencyCode).toUpperCase());
  }
  if (fields.taxRate !== undefined && Number.isFinite(Number(fields.taxRate))) {
    const t = Math.min(100, Math.max(0, Number(fields.taxRate)));
    if (t > 0) params.set('sp_tax', String(t));
  }
  if (fields.description) params.set('sp_desc', cleanText(fields.description, 160));
  if (fields.quantity !== undefined && Number.isFinite(Number(fields.quantity)) && Number(fields.quantity) > 0) {
    params.set('sp_qty', String(Math.round(Number(fields.quantity) * 100) / 100));
  }
  if (fields.unitType) params.set('sp_unit', cleanText(fields.unitType, 16));
  if (fields.unitPrice !== undefined && Number.isFinite(Number(fields.unitPrice)) && Number(fields.unitPrice) >= 0) {
    params.set('sp_rate', String(Math.round(Number(fields.unitPrice) * 100) / 100));
  }
  if (fields.notes) params.set('sp_notes', cleanText(fields.notes, 240));

  return `${FREE_INVOICE_BUILDER_URL}?${params.toString()}`;
}
