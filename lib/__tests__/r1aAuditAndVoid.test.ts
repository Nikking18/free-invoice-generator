import fs from 'node:fs';
import path from 'node:path';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PATCH as ADMIN_WORKSPACE_PATCH } from '../../app/api/admin/workspaces/[id]/route';
import { GET as AUDIT_LOGS_GET } from '../../app/api/v1/audit-logs/route';
import { PATCH as INVOICE_PATCH } from '../../app/api/v1/invoices/[id]/route';
import { POST as INVOICE_VOID_POST } from '../../app/api/v1/invoices/[id]/void/route';
import * as adminMod from '../server/admin';
import { redactAuditDiff, writeAuditLog } from '../server/audit';
import { withOrgScope } from '../server/db/orgScope';
import * as schema from '../server/db/schema';
import { resetRateLimitStoreForTests } from '../server/rateLimit';
import * as sessionMod from '../server/session';
import type { OrgContext } from '../server/session';
import { createTestDb, seedWorkspace, type TestDbHandle } from './helpers/testDb';

describe('R1a Audit Logs, Soft-Void & Reversible Migration 0004', () => {
  let dbHandle: TestDbHandle | null = null;

  beforeEach(() => {
    resetRateLimitStoreForTests();
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    resetRateLimitStoreForTests();
    if (dbHandle) {
      await dbHandle.close();
      dbHandle = null;
    }
  });

  it('redacts sensitive fields recursively before persisting diffJson', () => {
    const clean = redactAuditDiff({
      invoiceNumber: 'INV-0001',
      apiKey: 'sk_live_secret',
      nested: {
        token: 'tok_abc',
        password: 'pw',
        authorization: 'Bearer xyz',
        safeNote: 'Duplicate invoice',
      },
    }) as Record<string, unknown>;

    expect(clean.invoiceNumber).toBe('INV-0001');
    expect(clean.apiKey).toBe('[REDACTED]');
    const nested = clean.nested as Record<string, unknown>;
    expect(nested.token).toBe('[REDACTED]');
    expect(nested.password).toBe('[REDACTED]');
    expect(nested.authorization).toBe('[REDACTED]');
    expect(nested.safeNote).toBe('Duplicate invoice');
  });

  it('rolls back audit_logs entry when enclosing transaction fails', async () => {
    dbHandle = await createTestDb();
    const ctx = await seedWorkspace(dbHandle.db, { email: 'tx@audit.test', plan: 'pro' });

    await expect(
      dbHandle.db.transaction(async (tx) => {
        await writeAuditLog(
          {
            organizationId: ctx.organization.id,
            actorUserId: ctx.user.id,
            action: 'invoice.test_rollback',
            entityType: 'invoice',
            entityId: 'inv-rollback-1',
          },
          tx
        );
        throw new Error('simulated failure');
      })
    ).rejects.toThrow('simulated failure');

    const rows = await dbHandle.db
      .select()
      .from(schema.auditLogs)
      .where(eq(schema.auditLogs.organizationId, ctx.organization.id));
    expect(rows).toHaveLength(0);
  });

  it('soft-voids invoices with reason, RBAC, double-void 409, immutable PATCH 409, preserved numbering, and audit log', async () => {
    dbHandle = await createTestDb();
    const ownerCtx = await seedWorkspace(dbHandle.db, { email: 'owner@void.test', plan: 'business' });
    const [inv] = await dbHandle.db
      .insert(schema.invoices)
      .values({
        organizationId: ownerCtx.organization.id,
        createdByUserId: ownerCtx.user.id,
        invoiceNumber: 'INV-0005',
        publicToken: 'tok_void_test_5',
        status: 'Sent',
        issueDate: '2026-12-20',
        currencyCode: 'USD',
        currencySymbol: '$',
        clientSnapshot: { name: 'Void Client', address: '' },
        grandTotalMu: 50000,
        balanceDueMu: 50000,
      })
      .returning();

    // Member cannot void -> 403
    const memberCtx: OrgContext = { ...ownerCtx, role: 'member' };
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(memberCtx);
    const forbiddenRes = await INVOICE_VOID_POST(
      new Request(`http://localhost:3000/api/v1/invoices/${inv.id}/void`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
        body: JSON.stringify({ reason: 'Unauthorized attempt' }),
      }),
      { params: Promise.resolve({ id: inv.id }) }
    );
    expect(forbiddenRes.status).toBe(403);

    // Owner without reason -> 400
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(ownerCtx);
    const badReasonRes = await INVOICE_VOID_POST(
      new Request(`http://localhost:3000/api/v1/invoices/${inv.id}/void`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
        body: JSON.stringify({ reason: 'x' }),
      }),
      { params: Promise.resolve({ id: inv.id }) }
    );
    expect(badReasonRes.status).toBe(400);

    // Owner voids successfully -> 200
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(ownerCtx);
    const voidRes = await INVOICE_VOID_POST(
      new Request(`http://localhost:3000/api/v1/invoices/${inv.id}/void`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
        body: JSON.stringify({ reason: 'Duplicate billing' }),
      }),
      { params: Promise.resolve({ id: inv.id }) }
    );
    expect(voidRes.status).toBe(200);
    const voidBody = await voidRes.json();
    expect(voidBody.invoice.status).toBe('Cancelled');
    expect(voidBody.invoice.voidedAt).toBeTruthy();
    expect(voidBody.invoice.voidReason).toBe('Duplicate billing');
    expect(voidBody.invoice.balanceDue).toBe(0);
    expect(voidBody.invoice.invoiceNumber).toBe('INV-0005');

    // Double-void -> 409
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(ownerCtx);
    const dupRes = await INVOICE_VOID_POST(
      new Request(`http://localhost:3000/api/v1/invoices/${inv.id}/void`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
        body: JSON.stringify({ reason: 'Retry void' }),
      }),
      { params: Promise.resolve({ id: inv.id }) }
    );
    expect(dupRes.status).toBe(409);

    // PATCH on voided invoice -> 409
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(ownerCtx);
    const patchRes = await INVOICE_PATCH(
      new Request(`http://localhost:3000/api/v1/invoices/${inv.id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
        body: JSON.stringify({ status: 'Paid' }),
      }),
      { params: Promise.resolve({ id: inv.id }) }
    );
    expect(patchRes.status).toBe(409);

    // Invoice numbering MUST skip INV-0005
    const nextNum = await withOrgScope(ownerCtx.organization.id, dbHandle.db).computeNextInvoiceNumber('INV-');
    expect(nextNum).toBe('INV-0006');

    // Audit log recorded & tenant-isolated via GET /api/v1/audit-logs
    const otherCtx = await seedWorkspace(dbHandle.db, { email: 'other@void.test', plan: 'business' });
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(ownerCtx);
    const ownerLogsRes = await AUDIT_LOGS_GET(
      new Request('http://localhost:3000/api/v1/audit-logs')
    );
    expect(ownerLogsRes.status).toBe(200);
    const ownerLogs = (await ownerLogsRes.json()).auditLogs;
    expect(ownerLogs).toHaveLength(1);
    expect(ownerLogs[0].action).toBe('invoice.voided');

    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(otherCtx);
    const otherLogsRes = await AUDIT_LOGS_GET(
      new Request('http://localhost:3000/api/v1/audit-logs')
    );
    expect(otherLogsRes.status).toBe(200);
    expect((await otherLogsRes.json()).auditLogs).toHaveLength(0);

    // Member/viewer cannot read audit logs -> 403
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(memberCtx);
    const memberLogsRes = await AUDIT_LOGS_GET(
      new Request('http://localhost:3000/api/v1/audit-logs')
    );
    expect(memberLogsRes.status).toBe(403);
  });

  it('persists admin workspace actions into audit_logs', async () => {
    dbHandle = await createTestDb();
    const targetCtx = await seedWorkspace(dbHandle.db, { email: 'target@admin.test', plan: 'free' });
    vi.spyOn(adminMod, 'requireAdminContext').mockResolvedValueOnce({
      user: {
        id: targetCtx.user.id,
        email: adminMod.SUPER_ADMIN_EMAIL,
        emailVerified: true,
        name: 'Super Admin',
        image: null,
        trialClaimedAt: null,
        activeOrganizationId: null,
      },
      sessionId: null,
      provider: 'clerk',
    });

    const res = await ADMIN_WORKSPACE_PATCH(
      new Request(`http://localhost:3000/api/admin/workspaces/${targetCtx.organization.id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
        body: JSON.stringify({ action: 'set_email_pause', paused: true, reason: 'QA test' }),
      }),
      { params: Promise.resolve({ id: targetCtx.organization.id }) }
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.auditEvent.persistedTo).toBe('audit_logs');

    const rows = await dbHandle.db
      .select()
      .from(schema.auditLogs)
      .where(eq(schema.auditLogs.organizationId, targetCtx.organization.id));
    expect(rows).toHaveLength(1);
    expect(rows[0].action).toBe('admin.set_email_pause');
  });

  it('executes reversible 0004 down migration cleanly without losing existing invoices', async () => {
    dbHandle = await createTestDb();
    const ctx = await seedWorkspace(dbHandle.db, { email: 'mig@down.test', plan: 'pro' });
    const [inv] = await dbHandle.db
      .insert(schema.invoices)
      .values({
        organizationId: ctx.organization.id,
        createdByUserId: ctx.user.id,
        invoiceNumber: 'INV-KEEP-1',
        publicToken: 'tok_keep_1',
        status: 'Sent',
        issueDate: '2026-12-20',
        currencyCode: 'USD',
        currencySymbol: '$',
        clientSnapshot: { name: 'Keep Client', address: '' },
        grandTotalMu: 9900,
        balanceDueMu: 9900,
      })
      .returning();

    const downSql = fs.readFileSync(
      path.resolve(process.cwd(), 'drizzle/rollback/0004_r1a_audit_and_soft_void.down.sql'),
      'utf8'
    );
    await dbHandle.client.exec(downSql);

    // Existing invoice row remains intact after rollback
    const check = await dbHandle.client.query<{ invoice_number: string; grand_total_mu: string }>(
      `SELECT invoice_number, grand_total_mu FROM invoices WHERE id = $1`,
      [inv.id]
    );
    expect(check.rows).toHaveLength(1);
    expect(check.rows[0].invoice_number).toBe('INV-KEEP-1');
    expect(Number(check.rows[0].grand_total_mu)).toBe(9900);

    // audit_logs table dropped cleanly
    const tables = await dbHandle.client.query<{ tablename: string }>(
      `SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename = 'audit_logs'`
    );
    expect(tables.rows).toHaveLength(0);
  });
});
