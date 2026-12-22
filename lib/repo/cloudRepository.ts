import type { BusinessProfile, Client, Invoice, ReusableItem } from '../types';
import { STARTER_PRESETS } from '../db';
import { sanitizeBackupPayload } from '../invoiceDefaults';
import {
  ImportBackupInput,
  ImportBackupOptions,
  ImportSummary,
  InvoiceRepository,
  RepoError,
  RepoErrorCode,
  WorkspaceApiResponse,
} from './types';

export const API_ROUTES = {
  workspace: '/api/v1/workspace',
  profile: '/api/v1/profile',
  logo: '/api/v1/logo',
  clients: '/api/v1/clients',
  clientById: (id: string) => `/api/v1/clients/${encodeURIComponent(id)}`,
  items: '/api/v1/items',
  itemById: (id: string) => `/api/v1/items/${encodeURIComponent(id)}`,
  invoices: '/api/v1/invoices',
  invoiceById: (id: string) => `/api/v1/invoices/${encodeURIComponent(id)}`,
  nextInvoiceNumber: '/api/v1/invoices/next-number',
  migrationImport: '/api/v1/migration/import',
} as const;

const ALLOWED_LOGO_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);
const MAX_LOGO_BYTES = 2 * 1024 * 1024;
const MIGRATION_INVOICE_CHUNK_SIZE = 100;
const MIGRATION_CATALOG_CHUNK_SIZE = 200;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function chunkArray<T>(items: T[], size: number): T[][] {
  if (items.length === 0) return [];
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

interface ApiErrorPayload {
  error?: string;
  message?: string;
  resource?: 'invoices' | 'clients' | 'items';
  current?: number;
  limit?: number;
  details?: string[];
}

function mapStatusToError(status: number, body: ApiErrorPayload): RepoError {
  const errKey = (body.error || '').toLowerCase();

  if (status === 401 || errKey === 'unauthorized') {
    return new RepoError(
      'UNAUTHORIZED',
      body.message || 'Your session has expired. Your current draft is safe — please sign in again.'
    );
  }

  if (
    (status === 403 && (errKey === 'plan_limit' || errKey === 'plan_limit_reached')) ||
    errKey === 'plan_limit' ||
    errKey === 'plan_limit_reached'
  ) {
    return new RepoError(
      'PLAN_LIMIT_REACHED',
      body.message || 'You have reached the Free plan storage limit for this resource.',
      {
        resource: body.resource,
        current: body.current,
        limit: body.limit,
      }
    );
  }

  if (status === 409 || errKey === 'conflict') {
    return new RepoError(
      'CONFLICT',
      body.message || 'That invoice number already exists in your workspace.'
    );
  }

  if (status === 413 || errKey === 'payload_too_large') {
    return new RepoError(
      'PAYLOAD_TOO_LARGE',
      body.message || 'File or request is too large.'
    );
  }

  if (status === 400 || errKey === 'validation_error') {
    return new RepoError(
      'VALIDATION_ERROR',
      body.message || 'Please check the entered details and try again.',
      { details: body.details }
    );
  }

  const fallbackCode: RepoErrorCode = status >= 500 ? 'SERVER_ERROR' : 'VALIDATION_ERROR';
  return new RepoError(
    fallbackCode,
    body.message || 'Something went wrong on our server. Please try again.'
  );
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      ...init,
      credentials: 'same-origin',
      cache: 'no-store',
      headers: {
        ...(init?.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
        ...(init?.headers ?? {}),
      },
    });
  } catch {
    throw new RepoError(
      'NETWORK_ERROR',
      'Could not reach the server. Check your internet connection and try again.'
    );
  }

  if (!res.ok) {
    let body: ApiErrorPayload = {};
    try {
      body = (await res.json()) as ApiErrorPayload;
    } catch {
      /* non-JSON error */
    }
    throw mapStatusToError(res.status, body);
  }

  return (await res.json()) as T;
}

function dataUrlToLogoFile(dataUrl: string): File | null {
  const match = /^data:(image\/(?:png|jpeg|jpg|webp));base64,(.+)$/i.exec(dataUrl.trim());
  if (!match) return null;
  const rawMime = match[1].toLowerCase();
  const mime = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;
  const b64 = match[2];
  try {
    const binary = atob(b64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    if (bytes.byteLength > MAX_LOGO_BYTES) return null;
    const ext = mime === 'image/webp' ? 'webp' : mime === 'image/jpeg' ? 'jpg' : 'png';
    return new File([bytes], `migrated-logo.${ext}`, { type: mime });
  } catch {
    return null;
  }
}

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

export class CloudRepository implements InvoiceRepository {
  readonly mode = 'cloud' as const;

  private readonly persistedClientIds = new Set<string>();
  private readonly persistedItemIds = new Set<string>();
  private readonly persistedInvoiceIds = new Set<string>();

  async getWorkspace(): Promise<WorkspaceApiResponse> {
    return requestJson<WorkspaceApiResponse>(API_ROUTES.workspace, { method: 'GET' });
  }

  async getProfile(): Promise<BusinessProfile> {
    const data = await requestJson<{ profile: BusinessProfile }>(API_ROUTES.profile, {
      method: 'GET',
    });
    return data.profile;
  }

  async saveProfile(profile: BusinessProfile): Promise<BusinessProfile> {
    const payload = { ...profile, logoBase64: undefined };
    const data = await requestJson<{ profile: BusinessProfile }>(API_ROUTES.profile, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
    return data.profile;
  }

  async resetProfile(): Promise<BusinessProfile> {
    const data = await requestJson<{ profile: BusinessProfile }>(API_ROUTES.profile, {
      method: 'DELETE',
    });
    return data.profile;
  }

  async uploadLogo(file: File): Promise<{ logoUrl?: string }> {
    if (!ALLOWED_LOGO_TYPES.has(file.type)) {
      throw new RepoError(
        'VALIDATION_ERROR',
        'Please upload a PNG, JPG, or WebP logo image.'
      );
    }
    if (file.size > MAX_LOGO_BYTES) {
      throw new RepoError('PAYLOAD_TOO_LARGE', 'Logo file size must be under 2 MB.');
    }

    const form = new FormData();
    form.append('file', file);

    const data = await requestJson<{ logoUrl: string }>(API_ROUTES.logo, {
      method: 'POST',
      body: form,
    });

    const url = data.logoUrl.includes('?')
      ? data.logoUrl
      : `${data.logoUrl}?v=${Date.now()}`;
    return { logoUrl: url };
  }

  async removeLogo(): Promise<void> {
    await requestJson<{ ok: boolean }>(API_ROUTES.logo, { method: 'DELETE' });
  }

  async listClients(): Promise<Client[]> {
    const data = await requestJson<{ clients: Client[] }>(API_ROUTES.clients, {
      method: 'GET',
    });
    this.persistedClientIds.clear();
    for (const c of data.clients) {
      this.persistedClientIds.add(c.id);
    }
    return data.clients;
  }

  async saveClient(client: Client): Promise<Client> {
    const isExisting = this.persistedClientIds.has(client.id) && UUID_RE.test(client.id);
    const data = isExisting
      ? await requestJson<{ client: Client }>(API_ROUTES.clientById(client.id), {
          method: 'PUT',
          body: JSON.stringify(client),
        })
      : await requestJson<{ client: Client }>(API_ROUTES.clients, {
          method: 'POST',
          body: JSON.stringify(client),
        });

    this.persistedClientIds.add(data.client.id);
    return data.client;
  }

  async deleteClient(id: string): Promise<void> {
    await requestJson<{ ok: boolean }>(API_ROUTES.clientById(id), { method: 'DELETE' });
    this.persistedClientIds.delete(id);
  }

  async listItems(): Promise<ReusableItem[]> {
    const data = await requestJson<{ items: ReusableItem[] }>(API_ROUTES.items, {
      method: 'GET',
    });
    this.persistedItemIds.clear();
    for (const item of data.items) {
      this.persistedItemIds.add(item.id);
    }
    return data.items;
  }

  async saveItem(item: ReusableItem): Promise<ReusableItem> {
    const isExisting = this.persistedItemIds.has(item.id) && UUID_RE.test(item.id);
    const data = isExisting
      ? await requestJson<{ item: ReusableItem }>(API_ROUTES.itemById(item.id), {
          method: 'PUT',
          body: JSON.stringify(item),
        })
      : await requestJson<{ item: ReusableItem }>(API_ROUTES.items, {
          method: 'POST',
          body: JSON.stringify(item),
        });

    this.persistedItemIds.add(data.item.id);
    return data.item;
  }

  async deleteItem(id: string): Promise<void> {
    await requestJson<{ ok: boolean }>(API_ROUTES.itemById(id), { method: 'DELETE' });
    this.persistedItemIds.delete(id);
  }

  async restoreStarterPresets(): Promise<ReusableItem[]> {
    const now = new Date().toISOString();
    let createdAny = false;

    for (let idx = 0; idx < STARTER_PRESETS.length; idx += 1) {
      const preset = STARTER_PRESETS[idx];
      try {
        await this.saveItem({
          ...preset,
          id: `item-preset-${idx + 1}-${Date.now()}`,
          createdAt: now,
          updatedAt: now,
        });
        createdAny = true;
      } catch (err) {
        if (err instanceof RepoError && err.code === 'PLAN_LIMIT_REACHED') {
          if (!createdAny) throw err;
          break;
        }
        throw err;
      }
    }

    return this.listItems();
  }

  async listInvoices(): Promise<Invoice[]> {
    const data = await requestJson<{ invoices: Invoice[] }>(API_ROUTES.invoices, {
      method: 'GET',
    });
    this.persistedInvoiceIds.clear();
    for (const inv of data.invoices) {
      this.persistedInvoiceIds.add(inv.id);
    }
    return data.invoices;
  }

  async saveInvoice(invoice: Invoice): Promise<Invoice> {
    const isExisting = this.persistedInvoiceIds.has(invoice.id) && UUID_RE.test(invoice.id);
    // Only send clientId if it's a valid persisted cloud UUID
    const cleanInvoice: Invoice = {
      ...invoice,
      clientId:
        invoice.clientId && UUID_RE.test(invoice.clientId) ? invoice.clientId : undefined,
    };

    const data = isExisting
      ? await requestJson<{ invoice: Invoice }>(API_ROUTES.invoiceById(invoice.id), {
          method: 'PUT',
          body: JSON.stringify(cleanInvoice),
        })
      : await requestJson<{ invoice: Invoice }>(API_ROUTES.invoices, {
          method: 'POST',
          body: JSON.stringify(cleanInvoice),
        });

    this.persistedInvoiceIds.add(data.invoice.id);
    return data.invoice;
  }

  async deleteInvoice(id: string): Promise<void> {
    await requestJson<{ ok: boolean }>(API_ROUTES.invoiceById(id), { method: 'DELETE' });
    this.persistedInvoiceIds.delete(id);
  }

  async getNextInvoiceNumber(existing?: Invoice[]): Promise<string> {
    try {
      const data = await requestJson<{ invoiceNumber: string }>(API_ROUTES.nextInvoiceNumber, {
        method: 'GET',
      });
      if (data.invoiceNumber) return data.invoiceNumber;
    } catch {
      if (existing) return computeNextFromList(existing);
    }
    if (existing) return computeNextFromList(existing);
    const list = await this.listInvoices();
    return computeNextFromList(list);
  }

  async importBackup(
    data: ImportBackupInput,
    _mode: 'merge' | 'replace',
    options?: ImportBackupOptions
  ): Promise<ImportSummary> {
    const source = options?.source ?? 'json_backup';
    const claimTrial = options?.claimTrial ?? false;

    const { sanitized, warnings: validationWarnings } = sanitizeBackupPayload(data);
    const clients = sanitized.clients;
    const items = sanitized.items;
    const invoices = sanitized.invoices;
    const warnings: string[] = [...validationWarnings];
    const seenWarnings = new Set<string>(warnings);

    const clientChunks = chunkArray(clients, MIGRATION_CATALOG_CHUNK_SIZE);
    const itemChunks = chunkArray(items, MIGRATION_CATALOG_CHUNK_SIZE);
    const invoiceChunks = chunkArray(invoices, MIGRATION_INVOICE_CHUNK_SIZE);

    interface MigrationBatch {
      clients: Client[];
      items: ReusableItem[];
      invoices: Invoice[];
    }

    const batches: MigrationBatch[] = [];
    const hasMultiCatalogChunks = clientChunks.length > 1 || itemChunks.length > 1;

    if (!hasMultiCatalogChunks) {
      // Standard case (<=200 clients, <=200 items): keep chunk 0 unified with first 100 invoices
      batches.push({
        clients: clientChunks[0] ?? [],
        items: itemChunks[0] ?? [],
        invoices: invoiceChunks[0] ?? [],
      });
      for (let i = 1; i < invoiceChunks.length; i += 1) {
        batches.push({
          clients: [],
          items: [],
          invoices: invoiceChunks[i],
        });
      }
    } else {
      // Large catalog (>200 clients or >200 items): import ALL client & item batches (<=200 each)
      // FIRST so every invoice batch can remap clientId -> cloud UUID cleanly.
      const catalogBatchCount = Math.max(clientChunks.length, itemChunks.length);
      for (let i = 0; i < catalogBatchCount; i += 1) {
        batches.push({
          clients: clientChunks[i] ?? [],
          items: itemChunks[i] ?? [],
          invoices: [],
        });
      }
      for (const invChunk of invoiceChunks) {
        batches.push({
          clients: [],
          items: [],
          invoices: invChunk,
        });
      }
    }

    const totalBatches = Math.max(1, batches.length);

    // Decide whether to pass logoBase64 inline on chunk 0 (so migration.ts counts it for Pro Trial
    // and sanitizes it in one round-trip) or upload it separately via /api/v1/logo if payload is huge.
    let profileForChunk0 = sanitized.businessProfile ? { ...sanitized.businessProfile } : undefined;
    const rawLogo = profileForChunk0?.logoBase64?.trim();

    if (rawLogo && rawLogo.startsWith('data:image/')) {
      const approxChunk0Bytes =
        rawLogo.length +
        JSON.stringify({
          clients: batches[0].clients,
          items: batches[0].items,
          invoices: batches[0].invoices,
        }).length;

      if (rawLogo.length > 2_800_000) {
        profileForChunk0 = { ...profileForChunk0!, logoBase64: undefined };
        warnings.push('Skipped oversized (>2 MB) local logo image; you can upload a smaller one in Settings.');
      } else if (approxChunk0Bytes > 3_800_000) {
        // Upload logo separately so chunk 0 stays comfortably below the 4.5 MB body limit
        options?.onProgress?.({
          phase: 'logo',
          batchIndex: 0,
          totalBatches,
          processedInvoices: 0,
          totalInvoices: invoices.length,
        });
        const logoFile = dataUrlToLogoFile(rawLogo);
        if (logoFile) {
          try {
            await this.uploadLogo(logoFile);
          } catch {
            warnings.push('Could not upload your local logo image; you can re-upload it in Settings.');
          }
        } else {
          warnings.push('Skipped unreadable local logo image.');
        }
        profileForChunk0 = { ...profileForChunk0!, logoBase64: undefined };
      }
    } else if (profileForChunk0) {
      profileForChunk0 = { ...profileForChunk0, logoBase64: undefined };
    }

    const summary: ImportSummary = {
      imported: { profile: false, clients: 0, items: 0, invoices: 0 },
      skippedDuplicates: { clients: 0, items: 0, invoices: 0 },
      skippedStarterPresets: 0,
      skippedDueToLimit: { clients: 0, items: 0, invoices: 0 },
      renamedInvoices: [],
      warnings,
      trial: { activated: false, active: false, endsAt: null, daysRemaining: 0 },
      effectivePlan: 'free',
    };

    let processedInvoices = 0;

    for (let chunkIndex = 0; chunkIndex < batches.length; chunkIndex += 1) {
      const batch = batches[chunkIndex];

      options?.onProgress?.({
        phase:
          chunkIndex === 0 || batch.clients.length > 0 || batch.items.length > 0
            ? 'profile_and_catalog'
            : 'invoices',
        batchIndex: chunkIndex + 1,
        totalBatches,
        processedInvoices,
        totalInvoices: invoices.length,
      });

      const body: Record<string, unknown> = {
        source,
        chunkIndex,
        claimTrial: chunkIndex === 0 && claimTrial,
        skipUnmodifiedStarterPresets: true,
        clients: batch.clients,
        items: batch.items,
        invoices: batch.invoices,
      };

      if (chunkIndex === 0 && profileForChunk0) {
        body.businessProfile = profileForChunk0;
      }

      const res = await requestJson<ImportSummary>(API_ROUTES.migrationImport, {
        method: 'POST',
        body: JSON.stringify(body),
      });

      processedInvoices += batch.invoices.length;

      summary.imported.profile = summary.imported.profile || Boolean(res.imported?.profile);
      summary.imported.clients += res.imported?.clients ?? 0;
      summary.imported.items += res.imported?.items ?? 0;
      summary.imported.invoices += res.imported?.invoices ?? 0;

      summary.skippedDuplicates.clients += res.skippedDuplicates?.clients ?? 0;
      summary.skippedDuplicates.items += res.skippedDuplicates?.items ?? 0;
      summary.skippedDuplicates.invoices += res.skippedDuplicates?.invoices ?? 0;

      summary.skippedStarterPresets += res.skippedStarterPresets ?? 0;

      summary.skippedDueToLimit.clients += res.skippedDueToLimit?.clients ?? 0;
      summary.skippedDueToLimit.items += res.skippedDueToLimit?.items ?? 0;
      summary.skippedDueToLimit.invoices += res.skippedDueToLimit?.invoices ?? 0;

      if (Array.isArray(res.renamedInvoices) && res.renamedInvoices.length > 0) {
        summary.renamedInvoices.push(...res.renamedInvoices);
      }
      if (Array.isArray(res.warnings) && res.warnings.length > 0) {
        for (const w of res.warnings) {
          if (!seenWarnings.has(w)) {
            seenWarnings.add(w);
            summary.warnings.push(w);
          }
        }
      }

      if (res.trial) {
        summary.trial = {
          activated: summary.trial.activated || Boolean(res.trial.activated),
          active: Boolean(res.trial.active),
          endsAt: res.trial.endsAt ?? summary.trial.endsAt,
          daysRemaining: res.trial.daysRemaining ?? summary.trial.daysRemaining,
        };
      }

      if (res.effectivePlan) {
        summary.effectivePlan = res.effectivePlan;
      }
    }

    options?.onProgress?.({
      phase: 'done',
      batchIndex: totalBatches,
      totalBatches,
      processedInvoices: invoices.length,
      totalInvoices: invoices.length,
    });

    return summary;
  }
}
