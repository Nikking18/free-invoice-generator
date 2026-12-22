import { eq } from 'drizzle-orm';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { POST as MIGRATION_IMPORT_POST } from '../../app/api/v1/migration/import/route';
import { STARTER_PRESETS } from '../db';
import * as schema from '../server/db/schema';
import { hasSubstantiveLocalData, runMigrationImport } from '../server/migration';
import { MigrationImportSchema } from '../server/schemas';
import * as sessionMod from '../server/session';
import {
  setObjectStorageForTests,
  type ObjectStorage,
  type StoredObject,
} from '../server/storage';
import { DEFAULT_BUSINESS_PROFILE } from '../storage';
import { createTestDb, seedWorkspace, type TestDbHandle } from './helpers/testDb';

class MemoryObjectStorage implements ObjectStorage {
  readonly provider = 'local-dev' as const;
  readonly files = new Map<string, StoredObject>();
  readonly deletedKeys: string[] = [];

  async put(key: string, body: Buffer, contentType: string): Promise<void> {
    this.files.set(key, { body, contentType });
  }
  async get(key: string): Promise<StoredObject | null> {
    return this.files.get(key) ?? null;
  }
  async delete(key: string): Promise<void> {
    this.deletedKeys.push(key);
    this.files.delete(key);
  }
}

describe('migration (substantive data guard, retired trial bypass, idempotency, rollback)', () => {
  let handle: TestDbHandle;
  let memStorage: MemoryObjectStorage;

  beforeEach(async () => {
    handle = await createTestDb();
    memStorage = new MemoryObjectStorage();
    setObjectStorageForTests(memStorage);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    setObjectStorageForTests(null);
    await handle.close();
  });

  it('hasSubstantiveLocalData returns false for empty, untouched Acme profile, and starter presets only', () => {
    expect(
      hasSubstantiveLocalData({
        businessProfile: null,
        clients: [],
        items: [],
        invoices: [],
      })
    ).toBe(false);

    expect(
      hasSubstantiveLocalData({
        businessProfile: { ...DEFAULT_BUSINESS_PROFILE },
        clients: [],
        items: STARTER_PRESETS.map((p, idx) => ({ ...p, id: `preset-${idx}` })),
        invoices: [],
      })
    ).toBe(false);

    // Customized profile -> true
    expect(
      hasSubstantiveLocalData({
        businessProfile: { ...DEFAULT_BUSINESS_PROFILE, name: 'Bright Plumbing LLC' },
        clients: [],
        items: [],
        invoices: [],
      })
    ).toBe(true);

    // 1 client -> true
    expect(
      hasSubstantiveLocalData({
        businessProfile: { ...DEFAULT_BUSINESS_PROFILE },
        clients: [{ id: 'c1', name: 'Customer One', company: '', email: '', phone: '', taxId: '', address: '', notes: '' }],
        items: [],
        invoices: [],
      })
    ).toBe(true);

    // 1 custom item -> true
    expect(
      hasSubstantiveLocalData({
        businessProfile: { ...DEFAULT_BUSINESS_PROFILE },
        clients: [],
        items: [
          ...STARTER_PRESETS.map((p, idx) => ({ ...p, id: `preset-${idx}` })),
          {
            id: 'custom-1',
            name: 'Emergency Repair',
            description: 'After-hours visit',
            unitType: 'flat',
            defaultUnitPrice: 250,
            taxable: true,
          },
        ],
        invoices: [],
      })
    ).toBe(true);
  });

  it('ignores claimTrial: true on import without activating Pro or setting trialClaimedAt, keeps drafts & Free caps intact', async () => {
    const ws = await seedWorkspace(handle.db, { plan: 'free' });
    const now = new Date('2026-07-01T12:00:00.000Z');

    const invoices = Array.from({ length: 30 }, (_, idx) => ({
      id: `local-inv-${idx + 1}`,
      invoiceNumber: `INV-${String(idx + 1).padStart(4, '0')}`,
      date: '2026-06-15',
      dueDate: '2026-06-30',
      status: 'Sent' as const,
      clientName: `Buyer ${idx + 1}`,
      lineItems: [
        {
          description: 'Consulting',
          quantity: 2,
          unitType: 'hour',
          unitPrice: 100,
          discount: 0,
          taxable: false,
        },
      ],
    }));

    const payload = MigrationImportSchema.parse({
      source: 'browser_migration',
      chunkIndex: 0,
      claimTrial: true,
      skipUnmodifiedStarterPresets: true,
      businessProfile: {
        ...DEFAULT_BUSINESS_PROFILE,
        name: 'My Real Agency',
      },
      items: STARTER_PRESETS.map((p, idx) => ({ ...p, id: `preset-${idx}` })),
      invoices,
    });

    const firstRes = await runMigrationImport(ws, payload, { now });
    expect(firstRes.trial).toEqual({
      activated: false,
      active: false,
      endsAt: null,
      daysRemaining: 0,
    });
    expect(firstRes.effectivePlan).toBe('free');
    expect(firstRes.imported.profile).toBe(true);
    expect(firstRes.imported.invoices).toBe(25);
    expect(firstRes.skippedStarterPresets).toBe(5);
    expect(firstRes.skippedDueToLimit.invoices).toBe(5);
    expect(firstRes.warnings.some((w) => w.includes('/pricing'))).toBe(true);

    const [dbUser] = await handle.db
      .select({ trialClaimedAt: schema.user.trialClaimedAt })
      .from(schema.user)
      .where(eq(schema.user.id, ws.user.id));
    expect(dbUser.trialClaimedAt).toBeNull();

    const [dbOrg] = await handle.db
      .select({
        plan: schema.organization.plan,
        subscriptionStatus: schema.organization.subscriptionStatus,
        trialEndsAt: schema.organization.trialEndsAt,
      })
      .from(schema.organization)
      .where(eq(schema.organization.id, ws.organization.id));
    expect(dbOrg).toEqual({
      plan: 'free',
      subscriptionStatus: 'active',
      trialEndsAt: null,
    });

    // Retry exact same chunk: 100% idempotent, zero duplicates, trial still inactive
    const retryRes = await runMigrationImport(ws, payload, {
      now: new Date(now.getTime() + 5 * 86_400_000),
    });
    expect(retryRes.imported.invoices).toBe(0);
    expect(retryRes.skippedDuplicates.invoices).toBe(25);
    expect(retryRes.trial.activated).toBe(false);
    expect(retryRes.effectivePlan).toBe('free');
  });

  it('POST /api/v1/migration/import with claimTrial: true imports drafts without granting Pro or trialClaimedAt', async () => {
    const ws = await seedWorkspace(handle.db, { plan: 'free' });
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValue(ws);

    const res = await MIGRATION_IMPORT_POST(
      new Request('http://localhost:3000/api/v1/migration/import', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: 'http://localhost:3000',
        },
        body: JSON.stringify({
          source: 'browser_migration',
          chunkIndex: 0,
          claimTrial: true,
          businessProfile: {
            ...DEFAULT_BUSINESS_PROFILE,
            name: 'Nordic Studio AB',
            defaultCurrency: 'SEK',
            defaultCurrencySymbol: 'kr',
          },
          invoices: [
            {
              id: 'draft-sek-1',
              invoiceNumber: 'INV-0001',
              date: '2026-07-01',
              clientName: 'Svenska AB',
              currencyCode: 'SEK',
              currencySymbol: 'kr',
              lineItems: [
                { description: 'Design', quantity: 2, unitType: 'hour', unitPrice: 1200 },
              ],
            },
          ],
        }),
      })
    );

    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      imported: { profile: boolean; invoices: number };
      trial: { activated: boolean; active: boolean; endsAt: string | null; daysRemaining: number };
      effectivePlan: string;
      warnings: string[];
    };
    expect(body.imported.profile).toBe(true);
    expect(body.imported.invoices).toBe(1);
    expect(body.trial).toEqual({
      activated: false,
      active: false,
      endsAt: null,
      daysRemaining: 0,
    });
    expect(body.effectivePlan).toBe('free');
    expect(body.warnings.some((w) => w.includes('7-day free Pro trial') && w.includes('/pricing'))).toBe(true);

    const [dbUser] = await handle.db
      .select({ trialClaimedAt: schema.user.trialClaimedAt })
      .from(schema.user)
      .where(eq(schema.user.id, ws.user.id));
    expect(dbUser.trialClaimedAt).toBeNull();
  });

  it('remaps local clientId across chunks, renames colliding invoiceNumber, and backfills v1.0.0 currency', async () => {
    const ws = await seedWorkspace(handle.db, { plan: 'pro', subscriptionStatus: 'active' });

    // Chunk 0: imports client + profile with EUR + INV-0001 (v1.0.0 backup with NO currencyCode on invoice)
    const chunk0 = MigrationImportSchema.parse({
      source: 'json_backup',
      chunkIndex: 0,
      claimTrial: false,
      businessProfile: {
        name: 'Euro Freelancer',
        defaultCurrency: 'EUR',
        defaultCurrencySymbol: '€',
      },
      clients: [
        {
          id: 'local-client-42',
          name: 'Berlin GmbH',
          email: 'ap@berlin.example',
        },
      ],
      invoices: [
        {
          id: 'device-a-inv-1',
          invoiceNumber: 'INV-0001',
          date: '2026-03-01',
          clientId: 'local-client-42',
          clientName: 'Berlin GmbH',
          // currencyCode intentionally omitted (v1.0.0 backup format)
          lineItems: [
            {
              description: 'Design',
              quantity: 1,
              unitType: 'flat',
              unitPrice: 500,
              discount: 0,
              taxable: false,
            },
          ],
        },
      ],
    });

    const res0 = await runMigrationImport(ws, chunk0);
    expect(res0.imported.clients).toBe(1);
    expect(res0.imported.invoices).toBe(1);

    // Chunk 1 (or second laptop import): different local ID, same invoiceNumber INV-0001, references local-client-42
    const chunk1 = MigrationImportSchema.parse({
      source: 'json_backup',
      chunkIndex: 1,
      claimTrial: false,
      invoices: [
        {
          id: 'device-b-inv-1',
          invoiceNumber: 'INV-0001',
          date: '2026-04-01',
          clientId: 'local-client-42',
          clientName: 'Berlin GmbH',
          lineItems: [],
        },
      ],
    });

    const res1 = await runMigrationImport(ws, chunk1);
    expect(res1.imported.invoices).toBe(1);
    expect(res1.renamedInvoices).toEqual([
      { original: 'INV-0001', renamedTo: 'INV-0001-IMP2' },
    ]);
    expect(res1.warnings.length).toBeGreaterThan(0);

    // Verify DB records: currency backfilled to EUR, clientId remapped to real cloud UUID
    const cloudClients = await ws.scoped.listClients();
    expect(cloudClients).toHaveLength(1);
    const cloudInvoices = await ws.scoped.listInvoicesWithItems();
    expect(cloudInvoices).toHaveLength(2);

    const inv1 = cloudInvoices.find((i) => i.invoice.invoiceNumber === 'INV-0001')!;
    const inv2 = cloudInvoices.find((i) => i.invoice.invoiceNumber === 'INV-0001-IMP2')!;
    expect(inv1.invoice.currencyCode.trim()).toBe('EUR');
    expect(inv1.invoice.clientId).toBe(cloudClients[0].id);
    expect(inv2.invoice.clientId).toBe(cloudClients[0].id);
  });

  it('rolls back uploaded logo blob if DB transaction fails after upload', async () => {
    const ws = await seedWorkspace(handle.db, { plan: 'free' });
    const png = await sharp({
      create: { width: 80, height: 40, channels: 4, background: { r: 100, g: 50, b: 20, alpha: 1 } },
    })
      .png()
      .toBuffer();

    const payload = MigrationImportSchema.parse({
      source: 'browser_migration',
      chunkIndex: 0,
      claimTrial: false,
      businessProfile: {
        name: 'Logo Studio',
        logoBase64: `data:image/png;base64,${png.toString('base64')}`,
      },
    });

    // Force DB transaction to fail after pre-transaction logo upload
    const txSpy = vi
      .spyOn(handle.db, 'transaction')
      .mockRejectedValueOnce(new Error('Simulated DB failure'));

    await expect(runMigrationImport(ws, payload)).rejects.toThrow(
      'Simulated DB failure'
    );
    txSpy.mockRestore();

    // Verify logo was uploaded and then rolled back via storage.delete(newKey)
    expect(memStorage.deletedKeys).toHaveLength(1);
    expect(memStorage.files.size).toBe(0);
  });
});
