import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { POST as CREATE_CLIENT } from '../../app/api/v1/clients/route';
import { POST as CREATE_ITEM } from '../../app/api/v1/items/route';
import {
  GET as LIST_INVOICES,
  POST as CREATE_INVOICE,
} from '../../app/api/v1/invoices/route';
import {
  DELETE as DELETE_INVOICE,
  PATCH as PATCH_INVOICE,
  PUT as UPDATE_INVOICE,
} from '../../app/api/v1/invoices/[id]/route';
import { getEffectivePlan, getTrialInfo } from '../entitlements';
import * as schema from '../server/db/schema';
import type { OrgContext } from '../server/session';
import { createTestDb, seedWorkspace, type TestDbHandle } from './helpers/testDb';

let activeCtx: OrgContext | null = null;

vi.mock('../server/session', async () => {
  const actual = await vi.importActual<typeof import('../server/session')>(
    '../server/session'
  );
  return {
    ...actual,
    requireOrgContext: vi.fn(async () => {
      if (!activeCtx) {
        const { ApiError } = await import('../server/http');
        throw new ApiError(401, 'unauthorized', 'Please sign in.');
      }
      return activeCtx;
    }),
  };
});

function postJson(url: string, body: unknown, method = 'POST'): Request {
  return new Request(url, {
    method,
    headers: {
      'content-type': 'application/json',
      origin: 'http://localhost',
    },
    body: JSON.stringify(body),
  });
}

function makeInvoicePayload(num: string) {
  return {
    invoiceNumber: num,
    date: '2026-06-01',
    dueDate: '2026-06-15',
    status: 'Draft' as const,
    clientName: 'Acme Buyer',
    clientAddress: '123 Road',
    lineItems: [
      {
        description: 'Service',
        quantity: 1,
        unitType: 'hour',
        unitPrice: 100,
        discount: 0,
        taxable: false,
      },
    ],
    invoiceDiscountType: 'flat' as const,
    invoiceDiscountValue: 0,
    taxRate: 0,
    shippingFee: 0,
    amountPaid: 0,
  };
}

describe('cloudLimits (Free 25 invoices / 5 clients / 10 items + trial expiry)', () => {
  let handle: TestDbHandle;

  beforeEach(async () => {
    handle = await createTestDb();
    activeCtx = null;
  });

  afterEach(async () => {
    activeCtx = null;
    await handle.close();
  });

  it('enforces Free caps: 5 clients, 10 items, and 25 invoices with 403 plan_limit', async () => {
    activeCtx = await seedWorkspace(handle.db, { plan: 'free' });

    // Clients: 5 allowed, 6th blocked
    for (let i = 1; i <= 5; i++) {
      const res = await CREATE_CLIENT(
        postJson('http://localhost/api/v1/clients', { name: `Client ${i}` })
      );
      expect(res.status).toBe(201);
    }
    const sixthClient = await CREATE_CLIENT(
      postJson('http://localhost/api/v1/clients', { name: 'Client 6' })
    );
    expect(sixthClient.status).toBe(403);
    expect(await sixthClient.json()).toMatchObject({
      error: 'plan_limit',
      resource: 'clients',
      current: 5,
      limit: 5,
    });

    // Items: 10 allowed, 11th blocked
    for (let i = 1; i <= 10; i++) {
      const res = await CREATE_ITEM(
        postJson('http://localhost/api/v1/items', {
          name: `Item ${i}`,
          defaultUnitPrice: i * 10,
        })
      );
      expect(res.status).toBe(201);
    }
    const eleventhItem = await CREATE_ITEM(
      postJson('http://localhost/api/v1/items', {
        name: 'Item 11',
        defaultUnitPrice: 110,
      })
    );
    expect(eleventhItem.status).toBe(403);
    expect(await eleventhItem.json()).toMatchObject({
      error: 'plan_limit',
      resource: 'items',
      current: 10,
      limit: 10,
    });

    // Invoices: 25 allowed, 26th blocked
    for (let i = 1; i <= 25; i++) {
      const res = await CREATE_INVOICE(
        postJson(
          'http://localhost/api/v1/invoices',
          makeInvoicePayload(`INV-${String(i).padStart(4, '0')}`)
        )
      );
      expect(res.status).toBe(201);
    }
    const twentySixth = await CREATE_INVOICE(
      postJson('http://localhost/api/v1/invoices', makeInvoicePayload('INV-0026'))
    );
    expect(twentySixth.status).toBe(403);
    expect(await twentySixth.json()).toMatchObject({
      error: 'plan_limit',
      resource: 'invoices',
      current: 25,
      limit: 25,
    });
  });

  it('serializes 8 parallel POST /api/v1/clients on empty Free org -> exactly 5 succeed and 3 fail', async () => {
    activeCtx = await seedWorkspace(handle.db, { plan: 'free' });

    const responses = await Promise.all(
      Array.from({ length: 8 }, (_, idx) =>
        CREATE_CLIENT(
          postJson('http://localhost/api/v1/clients', { name: `Race Client ${idx + 1}` })
        )
      )
    );

    const statuses = responses.map((r) => r.status).sort();
    expect(statuses.filter((s) => s === 201)).toHaveLength(5);
    expect(statuses.filter((s) => s === 403)).toHaveLength(3);
  });

  it('keeps all 30 trial invoices readable, editable, and deletable after trial expires, while blocking #31', async () => {
    const futureTrialEnd = new Date(Date.now() + 7 * 86_400_000);
    const trialCtx = await seedWorkspace(handle.db, {
      plan: 'pro',
      subscriptionStatus: 'trialing',
      trialEndsAt: futureTrialEnd,
    });
    activeCtx = trialCtx;

    // Create 30 invoices during active Pro trial (> Free 25 cap)
    const createdIds: string[] = [];
    for (let i = 1; i <= 30; i++) {
      const res = await CREATE_INVOICE(
        postJson(
          'http://localhost/api/v1/invoices',
          makeInvoicePayload(`INV-${String(i).padStart(4, '0')}`)
        )
      );
      expect(res.status).toBe(201);
      const { invoice } = await res.json();
      createdIds.push(invoice.id);
    }

    // Expire the trial in DB (simulating clock passing trialEndsAt)
    const pastTrialEnd = new Date(Date.now() - 60_000);
    const [expiredOrg] = await handle.db
      .update(schema.organization)
      .set({ trialEndsAt: pastTrialEnd })
      .where(eq(schema.organization.id, trialCtx.organization.id))
      .returning();

    activeCtx = {
      ...trialCtx,
      organization: expiredOrg,
      effectivePlan: getEffectivePlan(expiredOrg),
      trial: getTrialInfo(expiredOrg),
    };
    expect(activeCtx.effectivePlan).toBe('free');
    expect(activeCtx.trial.expired).toBe(true);

    // All 30 remain readable
    const listRes = await LIST_INVOICES(new Request('http://localhost/api/v1/invoices'));
    expect(listRes.status).toBe(200);
    expect((await listRes.json()).invoices).toHaveLength(30);

    // Existing invoice remains editable via PUT & PATCH
    const targetId = createdIds[0];
    const putRes = await UPDATE_INVOICE(
      postJson(
        `http://localhost/api/v1/invoices/${targetId}`,
        { ...makeInvoicePayload('INV-0001'), notes: 'Edited post-trial' },
        'PUT'
      ),
      { params: Promise.resolve({ id: targetId }) }
    );
    expect(putRes.status).toBe(200);
    expect((await putRes.json()).invoice.notes).toBe('Edited post-trial');

    const patchRes = await PATCH_INVOICE(
      postJson(`http://localhost/api/v1/invoices/${targetId}`, { status: 'Paid' }, 'PATCH'),
      { params: Promise.resolve({ id: targetId }) }
    );
    expect(patchRes.status).toBe(200);
    expect((await patchRes.json()).invoice.status).toBe('Paid');

    // Creating #31 is blocked with 403 plan_limit
    const thirtyFirst = await CREATE_INVOICE(
      postJson('http://localhost/api/v1/invoices', makeInvoicePayload('INV-0031'))
    );
    expect(thirtyFirst.status).toBe(403);
    expect(await thirtyFirst.json()).toMatchObject({
      error: 'plan_limit',
      resource: 'invoices',
      current: 30,
      limit: 25,
    });

    // Existing invoice remains deletable
    const delRes = await DELETE_INVOICE(
      new Request(`http://localhost/api/v1/invoices/${createdIds[29]}`, {
        method: 'DELETE',
        headers: { origin: 'http://localhost' },
      }),
      { params: Promise.resolve({ id: createdIds[29] }) }
    );
    expect(delRes.status).toBe(200);
  });
});
