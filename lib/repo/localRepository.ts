import type { BusinessProfile, Client, Invoice, ReusableItem } from '../types';
import {
  checkAndUpdateOverdueInvoices,
  clearAllAppData,
  deleteClient as dbDeleteClient,
  deleteInvoice as dbDeleteInvoice,
  deleteItem as dbDeleteItem,
  generateNextInvoiceNumber,
  getAllClients,
  getAllInvoices,
  getAllItems,
  saveClient as dbSaveClient,
  saveInvoice as dbSaveInvoice,
  saveItem as dbSaveItem,
  seedStarterPresets,
} from '../db';
import {
  clearStoredBusinessProfile,
  DEFAULT_BUSINESS_PROFILE,
  getStoredBusinessProfile,
  saveStoredBusinessProfile,
} from '../storage';
import { sanitizeBackupPayload } from '../invoiceDefaults';
import {
  ImportBackupInput,
  ImportBackupOptions,
  ImportSummary,
  InvoiceRepository,
  RepoError,
} from './types';

const ALLOWED_LOGO_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);
const MAX_LOGO_BYTES = 2 * 1024 * 1024;

function computeNextFromList(invoices: Invoice[]): string {
  let maxNum = 0;
  for (const inv of invoices) {
    const match = inv.invoiceNumber.match(/INV-(\d+)/i);
    if (match) {
      const num = parseInt(match[1], 10);
      if (!Number.isNaN(num) && num > maxNum) maxNum = num;
    }
  }
  return `INV-${String(maxNum + 1).padStart(4, '0')}`;
}

export class LocalRepository implements InvoiceRepository {
  readonly mode = 'guest' as const;
  private overdueChecked = false;

  async getProfile(): Promise<BusinessProfile> {
    return getStoredBusinessProfile();
  }

  async saveProfile(profile: BusinessProfile): Promise<BusinessProfile> {
    saveStoredBusinessProfile(profile);
    return profile;
  }

  async resetProfile(): Promise<BusinessProfile> {
    clearStoredBusinessProfile();
    return { ...DEFAULT_BUSINESS_PROFILE };
  }

  async uploadLogo(file: File): Promise<{ logoBase64?: string }> {
    if (!ALLOWED_LOGO_TYPES.has(file.type)) {
      throw new RepoError(
        'VALIDATION_ERROR',
        'Please upload a PNG, JPG, or WebP logo image.'
      );
    }
    if (file.size > MAX_LOGO_BYTES) {
      throw new RepoError('PAYLOAD_TOO_LARGE', 'Logo file size must be under 2 MB.');
    }

    const logoBase64 = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () =>
        reject(new RepoError('VALIDATION_ERROR', 'Could not read logo image file.'));
      reader.readAsDataURL(file);
    });

    const current = getStoredBusinessProfile();
    saveStoredBusinessProfile({ ...current, logoBase64, logoUrl: null });
    return { logoBase64 };
  }

  async removeLogo(): Promise<void> {
    const current = getStoredBusinessProfile();
    saveStoredBusinessProfile({ ...current, logoBase64: '', logoUrl: null });
  }

  async listClients(): Promise<Client[]> {
    return getAllClients();
  }

  async saveClient(client: Client): Promise<Client> {
    await dbSaveClient(client);
    return client;
  }

  async deleteClient(id: string): Promise<void> {
    await dbDeleteClient(id);
  }

  async listItems(): Promise<ReusableItem[]> {
    return getAllItems();
  }

  async saveItem(item: ReusableItem): Promise<ReusableItem> {
    await dbSaveItem(item);
    return item;
  }

  async deleteItem(id: string): Promise<void> {
    await dbDeleteItem(id);
  }

  async restoreStarterPresets(): Promise<ReusableItem[]> {
    await seedStarterPresets();
    return getAllItems();
  }

  async listInvoices(): Promise<Invoice[]> {
    if (!this.overdueChecked) {
      this.overdueChecked = true;
      await checkAndUpdateOverdueInvoices();
    }
    return getAllInvoices();
  }

  async saveInvoice(invoice: Invoice): Promise<Invoice> {
    await dbSaveInvoice(invoice);
    return invoice;
  }

  async deleteInvoice(id: string): Promise<void> {
    await dbDeleteInvoice(id);
  }

  async getNextInvoiceNumber(existing?: Invoice[]): Promise<string> {
    if (existing) {
      return computeNextFromList(existing);
    }
    return generateNextInvoiceNumber();
  }

  async importBackup(
    data: ImportBackupInput,
    mode: 'merge' | 'replace',
    options?: ImportBackupOptions
  ): Promise<ImportSummary> {
    const { sanitized, warnings } = sanitizeBackupPayload(data);

    if (mode === 'replace') {
      await clearAllAppData();
    }

    const currentProfile = getStoredBusinessProfile();
    const fallbackCurrency =
      sanitized.businessProfile?.defaultCurrency || currentProfile.defaultCurrency || 'USD';
    const fallbackSymbol =
      sanitized.businessProfile?.defaultCurrencySymbol || currentProfile.defaultCurrencySymbol || '$';

    let profileImported = false;
    if (sanitized.businessProfile) {
      const sanitizedProfile = {
        ...DEFAULT_BUSINESS_PROFILE,
        ...sanitized.businessProfile,
        // Strip private cloud-only logo URLs on Guest restore so embedded logoBase64 renders cleanly
        logoUrl:
          sanitized.businessProfile.logoUrl?.trim().startsWith('/api/v1/logo')
            ? ''
            : sanitized.businessProfile.logoUrl || '',
      };
      saveStoredBusinessProfile(sanitizedProfile);
      profileImported = true;
    } else if (mode === 'replace') {
      saveStoredBusinessProfile({ ...DEFAULT_BUSINESS_PROFILE });
    }

    let clientsImported = 0;
    for (const c of sanitized.clients) {
      await dbSaveClient(c);
      clientsImported += 1;
    }

    let itemsImported = 0;
    for (const it of sanitized.items) {
      await dbSaveItem(it);
      itemsImported += 1;
    }

    let invoicesImported = 0;
    for (const inv of sanitized.invoices) {
      await dbSaveInvoice({
        ...inv,
        currencyCode: inv.currencyCode || fallbackCurrency,
        currencySymbol: inv.currencySymbol || fallbackSymbol,
      });
      invoicesImported += 1;
    }

    options?.onProgress?.({
      phase: 'done',
      batchIndex: 1,
      totalBatches: 1,
      processedInvoices: invoicesImported,
      totalInvoices: sanitized.invoices.length,
    });

    return {
      imported: {
        profile: profileImported,
        clients: clientsImported,
        items: itemsImported,
        invoices: invoicesImported,
      },
      skippedDuplicates: { clients: 0, items: 0, invoices: 0 },
      skippedStarterPresets: 0,
      skippedDueToLimit: { clients: 0, items: 0, invoices: 0 },
      renamedInvoices: [],
      warnings,
      trial: { activated: false, active: false, endsAt: null, daysRemaining: 0 },
      effectivePlan: 'guest',
    };
  }
}
