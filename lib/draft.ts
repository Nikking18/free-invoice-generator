import type { BusinessProfile, Invoice } from './types';

export type DraftScope = { mode: 'guest' } | { mode: 'cloud'; orgId: string };

const LEGACY_GUEST_DRAFT_KEY = 'fig_draft_invoice';
const GUEST_DRAFT_KEY = 'fig_draft_invoice:guest';

function keyForScope(scope: DraftScope): string {
  if (scope.mode === 'cloud') {
    return `fig_draft_invoice:org:${scope.orgId}`;
  }
  return GUEST_DRAFT_KEY;
}

let pendingTimer: ReturnType<typeof setTimeout> | null = null;
let pendingWrite: { key: string; inv: Invoice; isGuest: boolean } | null = null;
let pagehideRegistered = false;

function writeNow(entry: { key: string; inv: Invoice; isGuest: boolean }): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(entry.key, JSON.stringify(entry.inv));
    if (entry.isGuest) {
      localStorage.removeItem(LEGACY_GUEST_DRAFT_KEY);
    }
  } catch {
    /* storage full or blocked — draft persistence is best-effort */
  }
}

function ensurePagehideFlush(): void {
  if (typeof window === 'undefined' || pagehideRegistered) return;
  pagehideRegistered = true;
  window.addEventListener('pagehide', flushDraftInvoice);
}

/** Synchronously flush any debounced draft write before navigation or sign-in. */
export function flushDraftInvoice(): void {
  if (pendingTimer) {
    clearTimeout(pendingTimer);
    pendingTimer = null;
  }
  if (pendingWrite) {
    const entry = pendingWrite;
    pendingWrite = null;
    writeNow(entry);
  }
}

/** Persist the in-progress invoice scoped to Guest or a Cloud organization (debounced). */
export function saveDraftInvoice(inv: Invoice, scope: DraftScope = { mode: 'guest' }): void {
  if (typeof window === 'undefined') return;
  ensurePagehideFlush();

  const nextKey = keyForScope(scope);
  if (pendingWrite && pendingWrite.key !== nextKey) {
    flushDraftInvoice();
  }

  if (pendingTimer) {
    clearTimeout(pendingTimer);
    pendingTimer = null;
  }

  pendingWrite = { key: nextKey, inv, isGuest: scope.mode === 'guest' };
  pendingTimer = setTimeout(() => {
    pendingTimer = null;
    if (pendingWrite) {
      const entry = pendingWrite;
      pendingWrite = null;
      writeNow(entry);
    }
  }, 400);
}

function parseDraft(raw: string | null): Invoice | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Invoice;
    if (!parsed || typeof parsed !== 'object' || !parsed.id || !Array.isArray(parsed.lineItems)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function loadDraftInvoice(scope: DraftScope = { mode: 'guest' }): Invoice | null {
  if (typeof window === 'undefined') return null;
  const key = keyForScope(scope);

  if (pendingWrite && pendingWrite.key === key) {
    return pendingWrite.inv;
  }

  try {
    const direct = parseDraft(localStorage.getItem(key));
    if (direct) return direct;

    // Migrate legacy Stage 1 guest draft seamlessly on first read
    if (scope.mode === 'guest') {
      const legacy = parseDraft(localStorage.getItem(LEGACY_GUEST_DRAFT_KEY));
      if (legacy) {
        try {
          localStorage.setItem(GUEST_DRAFT_KEY, JSON.stringify(legacy));
          localStorage.removeItem(LEGACY_GUEST_DRAFT_KEY);
        } catch {
          /* ignore storage quota failure during migration */
        }
        return legacy;
      }
    }
  } catch {
    return null;
  }

  return null;
}

export function clearDraftInvoice(scope: DraftScope = { mode: 'guest' }): void {
  if (typeof window === 'undefined') return;
  const key = keyForScope(scope);

  if (pendingWrite && pendingWrite.key === key) {
    if (pendingTimer) {
      clearTimeout(pendingTimer);
      pendingTimer = null;
    }
    pendingWrite = null;
  }

  try {
    localStorage.removeItem(key);
    if (scope.mode === 'guest') {
      localStorage.removeItem(LEGACY_GUEST_DRAFT_KEY);
    }
  } catch {
    /* ignore */
  }
}

/**
 * Returns true if the draft contains real user edits (as opposed to an untouched blank
 * or starter sample invoice), so Guest -> Cloud sign-in knows whether to hand it off.
 */
export function isMeaningfulDraft(inv: Invoice | null, defaultProfile?: BusinessProfile): boolean {
  if (!inv) return false;

  if (
    inv.clientName?.trim() ||
    inv.clientCompany?.trim() ||
    inv.clientEmail?.trim() ||
    inv.clientPhone?.trim() ||
    inv.clientTaxId?.trim() ||
    inv.clientAddress?.trim() ||
    inv.projectTitle?.trim() ||
    inv.poNumber?.trim() ||
    inv.paymentInstructions?.trim()
  ) {
    return true;
  }

  if (inv.invoiceDiscountValue > 0 || inv.shippingFee > 0 || inv.amountPaid > 0) {
    return true;
  }

  if (Array.isArray(inv.lineItems)) {
    if (inv.lineItems.length > 1) return true;
    if (inv.lineItems.length === 1) {
      const item = inv.lineItems[0];
      const desc = (item.description || '').trim();
      const isUntouchedSample =
        desc === 'Professional Services' &&
        item.quantity === 1 &&
        item.unitPrice === 100 &&
        (item.discount || 0) === 0;
      const isCompletelyBlank =
        desc === '' &&
        item.unitPrice === 0 &&
        (item.discount || 0) === 0 &&
        (item.quantity === 1 || item.quantity === 0);

      if (!isUntouchedSample && !isCompletelyBlank) {
        return true;
      }
    }
  }

  if (defaultProfile) {
    if (inv.notes?.trim() && inv.notes.trim() !== (defaultProfile.defaultNotes || '').trim()) {
      return true;
    }
    if (inv.terms?.trim() && inv.terms.trim() !== (defaultProfile.defaultTerms || '').trim()) {
      return true;
    }
  }

  return false;
}
