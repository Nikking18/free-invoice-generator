import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  clearOrgDismissal,
  detectLocalBrowserData,
  dismissOrgMigration,
  filterCustomItems,
  isCustomBusinessProfile,
  isOrgDismissed,
  isOrgMigrated,
  isStarterPresetMatch,
  markOrgMigrated,
} from '../localDataDetect';
import { STARTER_PRESETS } from '../db';
import { DEFAULT_BUSINESS_PROFILE } from '../storage';
import type { BusinessProfile, Client, Invoice, ReusableItem } from '../types';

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

function makeStarterItems(): ReusableItem[] {
  const now = '2026-12-17T00:00:00.000Z';
  return STARTER_PRESETS.map((preset, idx) => ({
    ...preset,
    id: `item-preset-${idx + 1}-1700000000000`,
    createdAt: now,
    updatedAt: now,
  }));
}

function makeSampleInvoice(id = 'inv-1'): Invoice {
  const now = '2026-12-17T00:00:00.000Z';
  return {
    id,
    invoiceNumber: 'INV-0001',
    date: '2026-12-17',
    dueDate: '2027-01-01',
    paymentTerms: 'Net 15 Days',
    status: 'Draft',
    clientName: 'Sarah Jenkins',
    clientAddress: '450 Pine Ave',
    lineItems: [
      {
        id: 'li-1',
        description: 'Website Audit',
        quantity: 2,
        unitType: 'hour',
        unitPrice: 150,
        discount: 0,
        taxable: true,
      },
    ],
    invoiceDiscountType: 'flat',
    invoiceDiscountValue: 0,
    taxRate: 0,
    shippingFee: 0,
    amountPaid: 0,
    notes: '',
    paymentInstructions: '',
    terms: '',
    subtotal: 300,
    discountTotal: 0,
    taxableSubtotal: 300,
    taxTotal: 0,
    grandTotal: 300,
    balanceDue: 300,
    createdAt: now,
    updatedAt: now,
  };
}

function makeSampleClient(id = 'client-1'): Client {
  const now = '2026-12-17T00:00:00.000Z';
  return {
    id,
    name: 'Sarah Jenkins',
    company: 'Jenkins Media',
    email: 'sarah@jenkins.example',
    address: '450 Pine Ave',
    createdAt: now,
    updatedAt: now,
  };
}

describe('localDataDetect', () => {
  let storage: Storage;

  beforeEach(() => {
    storage = createMemoryStorage();
    Object.defineProperty(globalThis, 'window', {
      value: { localStorage: storage },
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
    storage.clear();
  });

  it('returns hasRealData === false for a brand-new visitor with only auto-seeded starter presets', async () => {
    localStorage.setItem('fig_fallback_items', JSON.stringify(makeStarterItems()));

    const result = await detectLocalBrowserData();
    expect(result.hasRealData).toBe(false);
    expect(result.hasCustomProfile).toBe(false);
    expect(result.hasLocalLogo).toBe(false);
    expect(result.customItems).toHaveLength(0);
    expect(result.clients).toHaveLength(0);
    expect(result.invoices).toHaveLength(0);
    expect(result.totalRecords).toBe(0);
  });

  it('detects a modified starter preset as real custom item data', async () => {
    const items = makeStarterItems();
    items[0] = { ...items[0], defaultUnitPrice: 150 }; // changed from 125 to 150
    localStorage.setItem('fig_fallback_items', JSON.stringify(items));

    const result = await detectLocalBrowserData();
    expect(result.hasRealData).toBe(true);
    expect(result.customItems).toHaveLength(1);
    expect(result.customItems[0].defaultUnitPrice).toBe(150);
    expect(result.totalRecords).toBe(1);
  });

  it('filters untouched starter presets while keeping custom user items', () => {
    const items = [
      ...makeStarterItems(),
      {
        id: 'item-custom-1',
        name: 'Brand Guidelines Package',
        description: 'Full typography and color guide',
        unitType: 'flat',
        defaultUnitPrice: 800,
        taxable: false,
        createdAt: '2026-12-17T00:00:00.000Z',
        updatedAt: '2026-12-17T00:00:00.000Z',
      },
    ];

    expect(isStarterPresetMatch(items[0])).toBe(true);
    const custom = filterCustomItems(items);
    expect(custom).toHaveLength(1);
    expect(custom[0].name).toBe('Brand Guidelines Package');
  });

  it('treats verbatim DEFAULT_BUSINESS_PROFILE (including default classic/en) as non-custom', async () => {
    const untouched: BusinessProfile = {
      ...DEFAULT_BUSINESS_PROFILE,
      defaultTemplateStyle: 'classic',
      defaultInvoiceLanguage: 'en',
    };
    localStorage.setItem('fig_business_profile', JSON.stringify(untouched));

    expect(isCustomBusinessProfile(untouched)).toBe(false);
    const result = await detectLocalBrowserData();
    expect(result.hasCustomProfile).toBe(false);
    expect(result.hasRealData).toBe(false);
  });

  it('detects customized business name or uploaded logo as real local data', async () => {
    const customNameProfile: BusinessProfile = {
      ...DEFAULT_BUSINESS_PROFILE,
      name: 'Northstar Design Studio',
    };
    localStorage.setItem('fig_business_profile', JSON.stringify(customNameProfile));

    const res1 = await detectLocalBrowserData();
    expect(res1.hasCustomProfile).toBe(true);
    expect(res1.hasLocalLogo).toBe(false);
    expect(res1.hasRealData).toBe(true);
    expect(res1.profile?.name).toBe('Northstar Design Studio');

    const logoOnlyProfile: BusinessProfile = {
      ...DEFAULT_BUSINESS_PROFILE,
      logoBase64: 'data:image/png;base64,iVBORw0KGgo=',
    };
    localStorage.setItem('fig_business_profile', JSON.stringify(logoOnlyProfile));

    const res2 = await detectLocalBrowserData();
    expect(res2.hasCustomProfile).toBe(true);
    expect(res2.hasLocalLogo).toBe(true);
    expect(res2.hasRealData).toBe(true);
  });

  it('detects saved invoices and clients as real user data', async () => {
    localStorage.setItem('fig_fallback_invoices', JSON.stringify([makeSampleInvoice()]));
    const invResult = await detectLocalBrowserData();
    expect(invResult.hasRealData).toBe(true);
    expect(invResult.invoices).toHaveLength(1);
    expect(invResult.totalRecords).toBe(1);

    localStorage.clear();
    localStorage.setItem('fig_fallback_clients', JSON.stringify([makeSampleClient()]));
    const clientResult = await detectLocalBrowserData();
    expect(clientResult.hasRealData).toBe(true);
    expect(clientResult.clients).toHaveLength(1);
    expect(clientResult.totalRecords).toBe(1);
  });

  it('tracks migration and dismissal flags independently per organization', () => {
    expect(isOrgMigrated('org-a')).toBe(false);
    expect(isOrgMigrated('org-b')).toBe(false);

    dismissOrgMigration('org-a');
    expect(isOrgDismissed('org-a')).toBe(true);
    expect(isOrgDismissed('org-b')).toBe(false);

    markOrgMigrated('org-a', { profile: true, clients: 2, items: 1, invoices: 3 });
    expect(isOrgMigrated('org-a')).toBe(true);
    expect(isOrgDismissed('org-a')).toBe(false); // cleared on completion
    expect(isOrgMigrated('org-b')).toBe(false);

    dismissOrgMigration('org-b');
    expect(isOrgDismissed('org-b')).toBe(true);
    clearOrgDismissal('org-b');
    expect(isOrgDismissed('org-b')).toBe(false);
  });
});
