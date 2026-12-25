const ZERO_DECIMAL_CURRENCIES = new Set([
  'BIF',
  'CLP',
  'DJF',
  'GNF',
  'ISK',
  'JPY',
  'KMF',
  'KRW',
  'PYG',
  'RWF',
  'UGX',
  'VND',
  'VUV',
  'XAF',
  'XOF',
  'XPF',
]);

const THREE_DECIMAL_CURRENCIES = new Set([
  'BHD',
  'IQD',
  'JOD',
  'KWD',
  'LYD',
  'OMR',
  'TND',
]);

export function currencyMinorDigits(currencyCode: string): 0 | 2 | 3 {
  const code = (currencyCode || 'USD').trim().toUpperCase();
  if (ZERO_DECIMAL_CURRENCIES.has(code)) return 0;
  if (THREE_DECIMAL_CURRENCIES.has(code)) return 3;
  return 2;
}

export function currencyFactor(currencyCode: string): 1 | 100 | 1000 {
  const digits = currencyMinorDigits(currencyCode);
  if (digits === 0) return 1;
  if (digits === 3) return 1000;
  return 100;
}

/** Major unit float -> non-negative safe integer minor units (cents / paise / yen). */
export function toMinorUnits(major: number, currencyCode: string): number {
  if (!Number.isFinite(major)) {
    throw new RangeError(`Invalid monetary amount: ${major}`);
  }
  if (major < 0) {
    throw new RangeError(`Monetary amount cannot be negative: ${major} (${currencyCode})`);
  }
  const factor = currencyFactor(currencyCode);
  // Avoid IEEE-754 half-cent drift like 19.99 * 100 = 1998.9999999999998
  const scaled = (major + Math.sign(major) * Number.EPSILON * Math.max(1, Math.abs(major))) * factor;
  const minor = Math.round(scaled);
  if (!Number.isSafeInteger(minor) || minor < 0) {
    throw new RangeError(`Monetary amount out of safe bounds: ${major} (${currencyCode})`);
  }
  return minor;
}

/** Integer minor units -> exact major unit number rounded to currency's decimals. */
export function fromMinorUnits(minor: number, currencyCode: string): number {
  if (!Number.isSafeInteger(minor)) {
    throw new RangeError(`Invalid minor unit integer: ${minor}`);
  }
  const digits = currencyMinorDigits(currencyCode);
  const factor = currencyFactor(currencyCode);
  return Number((minor / factor).toFixed(digits));
}

/** Percentage (0..100, up to 2 decimals e.g. 8.25) -> basis points (0..10000 e.g. 825). */
export function percentToBps(percent: number): number {
  if (!Number.isFinite(percent) || percent < 0 || percent > 100) {
    throw new RangeError(`Percentage out of range (0..100): ${percent}`);
  }
  return Math.round((percent + Number.EPSILON * Math.max(1, percent)) * 100);
}

export function bpsToPercent(bps: number): number {
  if (!Number.isSafeInteger(bps)) {
    throw new RangeError(`Invalid basis points integer: ${bps}`);
  }
  return Number((bps / 100).toFixed(2));
}

/** Percentage (0..100, up to 4 decimals e.g. 8.875 or 9.975) -> integer parts-per-million (0..1000000). */
export function percentToPpm(percent: number): number {
  if (!Number.isFinite(percent) || percent < 0 || percent > 100) {
    throw new RangeError(`Percentage out of range (0..100): ${percent}`);
  }
  return Math.round((percent + Number.EPSILON * Math.max(1, percent)) * 10_000);
}

/** Integer parts-per-million (0..1000000) -> exact percentage up to 4 decimal places. */
export function ppmToPercent(ppm: number): number {
  if (!Number.isSafeInteger(ppm) || ppm < 0 || ppm > 1_000_000) {
    throw new RangeError(`Invalid parts-per-million integer: ${ppm}`);
  }
  return Number((ppm / 10_000).toFixed(4));
}

/**
 * Resolves exact primary tax rate percent from `taxRatePpm` when present,
 * falling back cleanly to legacy `taxRateBps` rows where `taxRatePpm` is null.
 */
export function resolveEffectiveTaxRatePercent(
  taxRateBps: number,
  taxRatePpm?: number | null
): number {
  if (typeof taxRatePpm === 'number' && Number.isSafeInteger(taxRatePpm) && taxRatePpm >= 0) {
    return ppmToPercent(taxRatePpm);
  }
  return bpsToPercent(taxRateBps);
}

/** Quantity (e.g. 1.5 hours, 0.333 days) -> integer milli-units (x1000). */
export function quantityToMilli(qty: number): number {
  if (!Number.isFinite(qty) || qty < 0) {
    throw new RangeError(`Invalid quantity: ${qty}`);
  }
  const milli = Math.round((qty + Number.EPSILON * Math.max(1, qty)) * 1000);
  if (!Number.isSafeInteger(milli)) {
    throw new RangeError(`Quantity out of safe bounds: ${qty}`);
  }
  return milli;
}

export function milliToQuantity(milli: number): number {
  if (!Number.isSafeInteger(milli)) {
    throw new RangeError(`Invalid milli-quantity integer: ${milli}`);
  }
  return Number((milli / 1000).toFixed(3));
}
