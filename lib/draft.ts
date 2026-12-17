import type { Invoice } from './types';

const DRAFT_KEY = 'fig_draft_invoice';

let pendingTimer: ReturnType<typeof setTimeout> | null = null;

/** Persist the in-progress invoice so a refresh or tab switch never loses unsaved edits (debounced). */
export function saveDraftInvoice(inv: Invoice): void {
  if (typeof window === 'undefined') return;
  if (pendingTimer) clearTimeout(pendingTimer);
  pendingTimer = setTimeout(() => {
    try {
      localStorage.setItem(DRAFT_KEY, JSON.stringify(inv));
    } catch {
      /* storage full or blocked — draft persistence is best-effort */
    }
  }, 400);
}

export function loadDraftInvoice(): Invoice | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(DRAFT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Invoice;
    if (!parsed || typeof parsed !== 'object' || !parsed.id || !Array.isArray(parsed.lineItems)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function clearDraftInvoice(): void {
  if (typeof window === 'undefined') return;
  if (pendingTimer) clearTimeout(pendingTimer);
  try {
    localStorage.removeItem(DRAFT_KEY);
  } catch {
    /* ignore */
  }
}
