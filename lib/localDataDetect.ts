import type { BusinessProfile, Client, Invoice, ReusableItem } from './types';
import { STARTER_PRESETS, clearAllAppData } from './db';
import { DEFAULT_BUSINESS_PROFILE, clearStoredBusinessProfile } from './storage';
import { clearDraftInvoice } from './draft';

const DB_NAME = 'FreeInvoiceGeneratorDB';
const PROFILE_KEY = 'fig_business_profile';
const LS_FALLBACK_KEYS = {
  CLIENTS: 'fig_fallback_clients',
  ITEMS: 'fig_fallback_items',
  INVOICES: 'fig_fallback_invoices',
};

const MIGRATED_ORGS_KEY = 'fig_migrated_orgs';
const DISMISSED_ORGS_KEY = 'fig_migration_dismissed_orgs';

export interface LocalDataDetectionResult {
  hasRealData: boolean;
  hasCustomProfile: boolean;
  hasLocalLogo: boolean;
  profile: BusinessProfile | null;
  clients: Client[];
  customItems: ReusableItem[];
  invoices: Invoice[];
  totalRecords: number;
}

export interface MigratedOrgRecord {
  migratedAt: string;
  summary: {
    profile: boolean;
    clients: number;
    items: number;
    invoices: number;
  };
}

function normStr(value: string | undefined | null): string {
  return (value ?? '').trim().toLowerCase();
}

/** True when an item exactly matches one of the 5 auto-seeded starter presets. */
export function isStarterPresetMatch(item: Pick<ReusableItem, 'name' | 'description' | 'unitType' | 'defaultUnitPrice' | 'taxable'>): boolean {
  return STARTER_PRESETS.some(
    (preset) =>
      normStr(item.name) === normStr(preset.name) &&
      normStr(item.description) === normStr(preset.description) &&
      normStr(item.unitType) === normStr(preset.unitType) &&
      Number(item.defaultUnitPrice) === Number(preset.defaultUnitPrice) &&
      Boolean(item.taxable) === Boolean(preset.taxable)
  );
}

/** Exclude untouched auto-seeded starter presets so brand-new visitors aren't flagged as returning users. */
export function filterCustomItems(items: ReusableItem[]): ReusableItem[] {
  return items.filter((item) => !isStarterPresetMatch(item));
}

/** True when a stored local business profile differs from the Acme defaults. */
export function isCustomBusinessProfile(profile: BusinessProfile | null | undefined): boolean {
  if (!profile) return false;
  if (profile.logoBase64?.trim()) return true;

  const strFields: Array<keyof BusinessProfile> = [
    'name',
    'ownerName',
    'email',
    'phone',
    'website',
    'address',
    'taxId',
    'defaultCurrency',
    'defaultPaymentTerms',
    'defaultNotes',
    'defaultTerms',
  ];

  for (const field of strFields) {
    const val = ((profile[field] as string | undefined) ?? '').trim();
    const def = ((DEFAULT_BUSINESS_PROFILE[field] as string | undefined) ?? '').trim();
    if (val !== def) return true;
  }

  if (Number(profile.defaultTaxRate ?? 0) !== Number(DEFAULT_BUSINESS_PROFILE.defaultTaxRate)) {
    return true;
  }

  const style = profile.defaultTemplateStyle || 'classic';
  const defStyle = DEFAULT_BUSINESS_PROFILE.defaultTemplateStyle || 'classic';
  if (style !== defStyle) return true;

  const lang = profile.defaultInvoiceLanguage || 'en';
  const defLang = DEFAULT_BUSINESS_PROFILE.defaultInvoiceLanguage || 'en';
  if (lang !== defLang) return true;

  return false;
}

function readLsArray<T>(key: string): T[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

function readStoredProfileRaw(): BusinessProfile | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(PROFILE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    return { ...DEFAULT_BUSINESS_PROFILE, ...parsed };
  } catch {
    return null;
  }
}

async function readIdbStoresReadOnly(): Promise<{
  clients: Client[];
  items: ReusableItem[];
  invoices: Invoice[];
} | null> {
  if (typeof window === 'undefined') return null;
  try {
    if (!('indexedDB' in window) || !window.indexedDB) return null;

    // If supported, verify the DB already exists before opening so we never create an empty DB
    if (typeof window.indexedDB.databases === 'function') {
      const dbs = await window.indexedDB.databases();
      if (!dbs.some((db) => db.name === DB_NAME)) {
        return { clients: [], items: [], invoices: [] };
      }
    }

    return await new Promise((resolve) => {
      let abortedNewDb = false;
      const req = window.indexedDB.open(DB_NAME);

      req.onupgradeneeded = () => {
        // DB did not exist prior to this check — abort immediately without creating it
        abortedNewDb = true;
        try {
          req.transaction?.abort();
        } catch {
          /* ignore */
        }
      };

      req.onerror = () => {
        if (abortedNewDb) {
          resolve({ clients: [], items: [], invoices: [] });
        } else {
          resolve(null);
        }
      };

      req.onsuccess = () => {
        const db = req.result;
        const available = Array.from(db.objectStoreNames);
        const targetStores = ['clients', 'items', 'invoices'].filter((s) => available.includes(s));

        if (targetStores.length === 0) {
          db.close();
          resolve({ clients: [], items: [], invoices: [] });
          return;
        }

        try {
          const tx = db.transaction(targetStores, 'readonly');
          const result: { clients: Client[]; items: ReusableItem[]; invoices: Invoice[] } = {
            clients: [],
            items: [],
            invoices: [],
          };

          if (targetStores.includes('clients')) {
            const r = tx.objectStore('clients').getAll();
            r.onsuccess = () => {
              result.clients = (r.result as Client[]) || [];
            };
          }
          if (targetStores.includes('items')) {
            const r = tx.objectStore('items').getAll();
            r.onsuccess = () => {
              result.items = (r.result as ReusableItem[]) || [];
            };
          }
          if (targetStores.includes('invoices')) {
            const r = tx.objectStore('invoices').getAll();
            r.onsuccess = () => {
              result.invoices = (r.result as Invoice[]) || [];
            };
          }

          tx.oncomplete = () => {
            db.close();
            resolve(result);
          };
          tx.onerror = () => {
            db.close();
            resolve(null);
          };
        } catch {
          db.close();
          resolve(null);
        }
      };
    });
  } catch {
    return null;
  }
}

/**
 * Inspect local IndexedDB and localStorage strictly read-only (never auto-seeds starter presets)
 * to determine whether the signed-in user has real returning-user data to migrate.
 */
export async function detectLocalBrowserData(): Promise<LocalDataDetectionResult> {
  const idbData = await readIdbStoresReadOnly();

  const rawClients =
    idbData && idbData.clients.length > 0
      ? idbData.clients
      : readLsArray<Client>(LS_FALLBACK_KEYS.CLIENTS);

  const rawItems =
    idbData && idbData.items.length > 0
      ? idbData.items
      : readLsArray<ReusableItem>(LS_FALLBACK_KEYS.ITEMS);

  const rawInvoices =
    idbData && idbData.invoices.length > 0
      ? idbData.invoices
      : readLsArray<Invoice>(LS_FALLBACK_KEYS.INVOICES);

  const profile = readStoredProfileRaw();
  const hasCustomProfile = isCustomBusinessProfile(profile);
  const hasLocalLogo = Boolean(profile?.logoBase64?.trim());
  const customItems = filterCustomItems(rawItems);

  const totalRecords =
    rawInvoices.length + rawClients.length + customItems.length + (hasCustomProfile ? 1 : 0);

  return {
    hasRealData: totalRecords > 0,
    hasCustomProfile,
    hasLocalLogo,
    profile: hasCustomProfile ? profile : null,
    clients: rawClients,
    customItems,
    invoices: rawInvoices,
    totalRecords,
  };
}

/* ================= PER-ORG MIGRATION & DISMISSAL TRACKING ================= */

function readRecordMap<T>(key: string): Record<string, T> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, T>) : {};
  } catch {
    return {};
  }
}

function writeRecordMap<T>(key: string, map: Record<string, T>): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(key, JSON.stringify(map));
  } catch {
    /* ignore */
  }
}

export function isOrgMigrated(orgId: string): boolean {
  if (!orgId) return false;
  const map = readRecordMap<MigratedOrgRecord>(MIGRATED_ORGS_KEY);
  return Boolean(map[orgId]);
}

export function markOrgMigrated(
  orgId: string,
  summary: MigratedOrgRecord['summary']
): void {
  if (!orgId) return;
  const map = readRecordMap<MigratedOrgRecord>(MIGRATED_ORGS_KEY);
  map[orgId] = { migratedAt: new Date().toISOString(), summary };
  writeRecordMap(MIGRATED_ORGS_KEY, map);
  clearOrgDismissal(orgId);
}

export function isOrgDismissed(orgId: string): boolean {
  if (!orgId) return false;
  const map = readRecordMap<string>(DISMISSED_ORGS_KEY);
  return Boolean(map[orgId]);
}

export function dismissOrgMigration(orgId: string): void {
  if (!orgId) return;
  const map = readRecordMap<string>(DISMISSED_ORGS_KEY);
  map[orgId] = new Date().toISOString();
  writeRecordMap(DISMISSED_ORGS_KEY, map);
}

export function clearOrgDismissal(orgId: string): void {
  if (!orgId) return;
  const map = readRecordMap<string>(DISMISSED_ORGS_KEY);
  if (orgId in map) {
    delete map[orgId];
    writeRecordMap(DISMISSED_ORGS_KEY, map);
  }
}

/** Explicit user-triggered wipe of local browser storage (leaves cloud workspace untouched). */
export async function clearLocalBrowserData(): Promise<void> {
  await clearAllAppData();
  clearStoredBusinessProfile();
  clearDraftInvoice({ mode: 'guest' });
}
