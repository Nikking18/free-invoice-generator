import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearDraftInvoice,
  flushDraftInvoice,
  isMeaningfulDraft,
  loadDraftInvoice,
  saveDraftInvoice,
} from '../draft';
import { createBlankInvoice } from '../invoiceDefaults';
import { DEFAULT_BUSINESS_PROFILE } from '../storage';
import type { Invoice } from '../types';

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
}

function makeDraft(overrides: Partial<Invoice> = {}): Invoice {
  const base = createBlankInvoice(DEFAULT_BUSINESS_PROFILE, 'INV-0001', {
    withSampleItem: true,
    now: new Date('2026-12-17T12:00:00Z'),
  });
  return { ...base, ...overrides };
}

describe('workspace-scoped draft persistence', () => {
  let storage: Storage;

  beforeEach(() => {
    vi.useFakeTimers();
    storage = createMemoryStorage();
    Object.defineProperty(globalThis, 'window', {
      value: {
        localStorage: storage,
        addEventListener: vi.fn(),
      },
      writable: true,
      configurable: true,
    });
    Object.defineProperty(globalThis, 'localStorage', {
      value: storage,
      writable: true,
      configurable: true,
    });
  });

  afterEach(() => {
    flushDraftInvoice();
    clearDraftInvoice({ mode: 'guest' });
    storage.clear();
    vi.useRealTimers();
  });

  it('isolates guest and per-organization cloud drafts under distinct keys', () => {
    const guestInv = makeDraft({ id: 'inv-guest', clientName: 'Guest Client' });
    const orgAInv = makeDraft({ id: 'inv-org-a', clientName: 'Org A Client' });
    const orgBInv = makeDraft({ id: 'inv-org-b', clientName: 'Org B Client' });

    saveDraftInvoice(guestInv, { mode: 'guest' });
    flushDraftInvoice();

    saveDraftInvoice(orgAInv, { mode: 'cloud', orgId: 'org-a' });
    flushDraftInvoice();

    saveDraftInvoice(orgBInv, { mode: 'cloud', orgId: 'org-b' });
    flushDraftInvoice();

    expect(loadDraftInvoice({ mode: 'guest' })?.clientName).toBe('Guest Client');
    expect(loadDraftInvoice({ mode: 'cloud', orgId: 'org-a' })?.clientName).toBe('Org A Client');
    expect(loadDraftInvoice({ mode: 'cloud', orgId: 'org-b' })?.clientName).toBe('Org B Client');
    expect(localStorage.getItem('fig_draft_invoice:guest')).not.toBeNull();
    expect(localStorage.getItem('fig_draft_invoice:org:org-a')).not.toBeNull();
    expect(localStorage.getItem('fig_draft_invoice:org:org-b')).not.toBeNull();
  });

  it('migrates legacy Stage 1 fig_draft_invoice cleanly on first guest read', () => {
    const legacy = makeDraft({ id: 'inv-legacy', clientName: 'Legacy Client' });
    localStorage.setItem('fig_draft_invoice', JSON.stringify(legacy));

    const loaded = loadDraftInvoice({ mode: 'guest' });
    expect(loaded?.id).toBe('inv-legacy');
    expect(loaded?.clientName).toBe('Legacy Client');
    expect(localStorage.getItem('fig_draft_invoice')).toBeNull();
    expect(localStorage.getItem('fig_draft_invoice:guest')).not.toBeNull();
  });

  it('returns pending debounced writes immediately and flushes cleanly', () => {
    const draft = makeDraft({ id: 'inv-fast', clientName: 'Typed Before Click' });
    saveDraftInvoice(draft, { mode: 'guest' });

    // Before 400ms timer fires, localStorage isn't written yet, but loadDraftInvoice sees pendingWrite
    expect(localStorage.getItem('fig_draft_invoice:guest')).toBeNull();
    expect(loadDraftInvoice({ mode: 'guest' })?.clientName).toBe('Typed Before Click');

    // Flushing writes synchronously (used before navigating to /login)
    flushDraftInvoice();
    expect(localStorage.getItem('fig_draft_invoice:guest')).toContain('Typed Before Click');
  });

  it('clears only the signed-out cloud organization draft while preserving guest draft', () => {
    saveDraftInvoice(makeDraft({ clientName: 'Guest Work' }), { mode: 'guest' });
    flushDraftInvoice();
    saveDraftInvoice(makeDraft({ clientName: 'Cloud Secret' }), { mode: 'cloud', orgId: 'org-1' });
    flushDraftInvoice();

    clearDraftInvoice({ mode: 'cloud', orgId: 'org-1' });

    expect(loadDraftInvoice({ mode: 'cloud', orgId: 'org-1' })).toBeNull();
    expect(loadDraftInvoice({ mode: 'guest' })?.clientName).toBe('Guest Work');
  });

  it('distinguishes untouched starter/blank drafts from meaningful user edits', () => {
    const untouchedSample = createBlankInvoice(DEFAULT_BUSINESS_PROFILE, 'INV-0001', {
      withSampleItem: true,
    });
    const untouchedBlank = createBlankInvoice(DEFAULT_BUSINESS_PROFILE, 'INV-0001', {
      withSampleItem: false,
    });

    expect(isMeaningfulDraft(null, DEFAULT_BUSINESS_PROFILE)).toBe(false);
    expect(isMeaningfulDraft(untouchedSample, DEFAULT_BUSINESS_PROFILE)).toBe(false);
    expect(isMeaningfulDraft(untouchedBlank, DEFAULT_BUSINESS_PROFILE)).toBe(false);

    // Meaningful edits: client name, modified line item, extra item, project title, custom notes
    expect(
      isMeaningfulDraft({ ...untouchedSample, clientName: 'Acme Corp' }, DEFAULT_BUSINESS_PROFILE)
    ).toBe(true);

    expect(
      isMeaningfulDraft(
        {
          ...untouchedSample,
          lineItems: [{ ...untouchedSample.lineItems[0], unitPrice: 250 }],
        },
        DEFAULT_BUSINESS_PROFILE
      )
    ).toBe(true);

    expect(
      isMeaningfulDraft(
        {
          ...untouchedSample,
          lineItems: [
            untouchedSample.lineItems[0],
            { ...untouchedSample.lineItems[0], id: 'item-2', description: 'Hosting' },
          ],
        },
        DEFAULT_BUSINESS_PROFILE
      )
    ).toBe(true);

    expect(
      isMeaningfulDraft({ ...untouchedSample, projectTitle: 'Q4 Redesign' }, DEFAULT_BUSINESS_PROFILE)
    ).toBe(true);

    expect(
      isMeaningfulDraft({ ...untouchedSample, notes: 'Custom payment memo' }, DEFAULT_BUSINESS_PROFILE)
    ).toBe(true);
  });
});
