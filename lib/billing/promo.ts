export interface PromoDefinition {
  code: string;
  percentOff: number;
  /** Discount percentage in Dodo Payments basis points (e.g. 2500 = 25%). */
  basisPoints: number;
  badge: string;
  headline: string;
  description: string;
}

export const EARLY_ADOPTER_CODE = 'EARLY25';
export const PROMO_COOKIE_NAME = 'fig_promo_code';
export const PROMO_SOURCE_COOKIE_NAME = 'fig_promo_source';
export const PROMO_STORAGE_KEY = 'fig_promo_code_v1';
export const PROMO_SOURCE_STORAGE_KEY = 'fig_promo_source_v1';
const PROMO_CHANGE_EVENT = 'fig-promo-change';
const PROMO_COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24 * 30; // 30 days
const PROMO_URL_PARAMS = ['promo', 'coupon', 'code', 'discount'] as const;

let memoryPromoCode: string | null = null;
let memoryPromoSource: string | null = null;

const EARLY_ADOPTER_PROMO: PromoDefinition = {
  code: EARLY_ADOPTER_CODE,
  percentOff: 25,
  basisPoints: 2500,
  badge: 'Early Adopter · 25% Off',
  headline: 'Early Adopter Offer Active — 25% Off Pro & Business',
  description:
    'Your 25% marketing discount (code EARLY25) is locked in and applied automatically at Dodo Payments checkout.',
};

const PROMO_ALIASES: Record<string, PromoDefinition> = {
  EARLY25: EARLY_ADOPTER_PROMO,
  LAUNCH25: EARLY_ADOPTER_PROMO,
  FOUNDER25: EARLY_ADOPTER_PROMO,
};

export function normalizePromoCode(raw: string | null | undefined): PromoDefinition | null {
  if (!raw || typeof raw !== 'string') return null;
  const cleaned = raw.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
  if (!cleaned) return null;
  return PROMO_ALIASES[cleaned] ?? null;
}

export function sanitizePromoSource(raw: string | null | undefined): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const cleaned = raw.trim().toLowerCase().replace(/[^a-z0-9_.-]/g, '').slice(0, 48);
  return cleaned.length > 0 ? cleaned : null;
}

export function applyPromoDiscountCents(
  amountCents: number,
  promo: PromoDefinition | null
): number {
  if (!promo || amountCents <= 0) return amountCents;
  return Math.max(0, Math.round((amountCents * (10_000 - promo.basisPoints)) / 10_000));
}

function safeDecodeURIComponent(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

export function parsePromoFromCookieHeader(cookieHeader: string | null | undefined): {
  promo: PromoDefinition | null;
  source: string | null;
} {
  if (!cookieHeader) return { promo: null, source: null };
  let rawCode: string | null = null;
  let rawSource: string | null = null;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    if (key !== PROMO_COOKIE_NAME && key !== PROMO_SOURCE_COOKIE_NAME) continue;
    const val = safeDecodeURIComponent(part.slice(idx + 1).trim());
    if (key === PROMO_COOKIE_NAME) rawCode = val;
    if (key === PROMO_SOURCE_COOKIE_NAME) rawSource = val;
  }
  return {
    promo: normalizePromoCode(rawCode),
    source: sanitizePromoSource(rawSource),
  };
}

function writeCookie(name: string, value: string, maxAgeSeconds: number): void {
  if (typeof document === 'undefined') return;
  const secure = typeof window !== 'undefined' && window.location.protocol === 'https:' ? '; Secure' : '';
  document.cookie = `${name}=${encodeURIComponent(value)}; Path=/; Max-Age=${maxAgeSeconds}; SameSite=Lax${secure}`;
}

export function getActivePromoCodeSnapshot(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const fromStorage = normalizePromoCode(window.localStorage.getItem(PROMO_STORAGE_KEY));
    if (fromStorage) return fromStorage.code;
  } catch {
    /* ignore storage errors */
  }
  if (typeof document !== 'undefined') {
    const { promo } = parsePromoFromCookieHeader(document.cookie);
    if (promo) return promo.code;
  }
  return memoryPromoCode;
}

export function getActivePromoServerSnapshot(): string | null {
  return null;
}

export function getActivePromo(): PromoDefinition | null {
  return normalizePromoCode(getActivePromoCodeSnapshot());
}

export function getActivePromoSource(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const s = sanitizePromoSource(window.localStorage.getItem(PROMO_SOURCE_STORAGE_KEY));
    if (s) return s;
  } catch {
    /* ignore */
  }
  if (typeof document !== 'undefined') {
    const fromCookie = parsePromoFromCookieHeader(document.cookie).source;
    if (fromCookie) return fromCookie;
  }
  return memoryPromoSource;
}

export function stripPromoParamsFromUrl(urlLike: string): string | null {
  try {
    const parsed = new URL(urlLike, 'https://freeinvoice.local');
    let mutated = false;
    for (const key of PROMO_URL_PARAMS) {
      if (parsed.searchParams.has(key)) {
        parsed.searchParams.delete(key);
        mutated = true;
      }
    }
    if (!mutated) return null;
    const qs = parsed.searchParams.toString();
    return `${parsed.pathname}${qs ? `?${qs}` : ''}${parsed.hash}`;
  } catch {
    return null;
  }
}

export function setActivePromo(
  rawCode: string,
  rawSource?: string | null
): PromoDefinition | null {
  const promo = normalizePromoCode(rawCode);
  if (!promo) return null;
  const source = sanitizePromoSource(rawSource);

  if (typeof window !== 'undefined') {
    memoryPromoCode = promo.code;
    if (source) {
      memoryPromoSource = source;
    }
    try {
      window.localStorage.setItem(PROMO_STORAGE_KEY, promo.code);
      if (source) {
        window.localStorage.setItem(PROMO_SOURCE_STORAGE_KEY, source);
      }
    } catch {
      /* ignore storage errors */
    }
    writeCookie(PROMO_COOKIE_NAME, promo.code, PROMO_COOKIE_MAX_AGE_SECONDS);
    if (source) {
      writeCookie(PROMO_SOURCE_COOKIE_NAME, source, PROMO_COOKIE_MAX_AGE_SECONDS);
    }
    window.dispatchEvent(new Event(PROMO_CHANGE_EVENT));
  }
  return promo;
}

export function clearActivePromo(): void {
  memoryPromoCode = null;
  memoryPromoSource = null;
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(PROMO_STORAGE_KEY);
    window.localStorage.removeItem(PROMO_SOURCE_STORAGE_KEY);
  } catch {
    /* ignore */
  }
  writeCookie(PROMO_COOKIE_NAME, '', 0);
  writeCookie(PROMO_SOURCE_COOKIE_NAME, '', 0);
  try {
    const cleaned = stripPromoParamsFromUrl(window.location.href);
    if (cleaned !== null && window.history?.replaceState) {
      window.history.replaceState(window.history.state, '', cleaned);
    }
  } catch {
    /* ignore history errors */
  }
  window.dispatchEvent(new Event(PROMO_CHANGE_EVENT));
}

export function subscribePromoChange(callback: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const onPromoEvent = () => callback();
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === PROMO_STORAGE_KEY) {
      memoryPromoCode = normalizePromoCode(event.newValue)?.code ?? null;
    }
    if (event.key === null || event.key === PROMO_SOURCE_STORAGE_KEY) {
      memoryPromoSource = sanitizePromoSource(event.newValue);
    }
    callback();
  };
  window.addEventListener('storage', onStorage);
  window.addEventListener(PROMO_CHANGE_EVENT, onPromoEvent);
  return () => {
    window.removeEventListener('storage', onStorage);
    window.removeEventListener(PROMO_CHANGE_EVENT, onPromoEvent);
  };
}

export function capturePromoFromSearchParams(
  params: Pick<URLSearchParams, 'get'>
): PromoDefinition | null {
  const candidate =
    params.get('promo') ??
    params.get('coupon') ??
    params.get('code') ??
    params.get('discount');
  const source = params.get('utm_source') ?? params.get('ref') ?? params.get('source');
  if (!candidate) return null;
  return setActivePromo(candidate, source);
}
