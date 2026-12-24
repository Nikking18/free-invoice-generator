import { and, count, desc, eq, gt, inArray, lt, sql, type SQL } from 'drizzle-orm';
import { getDb, type DbOrTx } from './index';
import {
  businessProfiles,
  clients,
  creditNotes,
  invoiceAttachments,
  invoiceLineItems,
  invoices,
  notifications,
  organization,
  payments,
  recurringSchedules,
  reusableItems,
} from './schema';

type OrgScopedTable =
  | typeof businessProfiles
  | typeof clients
  | typeof reusableItems
  | typeof invoices
  | typeof invoiceLineItems
  | typeof invoiceAttachments
  | typeof payments
  | typeof creditNotes
  | typeof recurringSchedules
  | typeof notifications;

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function withOrgScope(organizationId: string, executor: DbOrTx = getDb()) {
  if (!organizationId || !organizationId.trim()) {
    throw new Error('withOrgScope requires a non-empty organizationId');
  }

  const eqOrg = (table: OrgScopedTable) => eq(table.organizationId, organizationId);
  const whereOrg = (table: OrgScopedTable, ...conditions: Array<SQL | undefined>) =>
    and(eq(table.organizationId, organizationId), ...conditions);

  return {
    organizationId,
    db: executor,
    eqOrg,
    whereOrg,

    /** Serializes concurrent Free-tier cap checks & imports for THIS org only (PgBouncer tx-safe). */
    async lockOrgForUpdate() {
      const [row] = await executor
        .select()
        .from(organization)
        .where(eq(organization.id, organizationId))
        .for('update');
      return row ?? null;
    },

    // --- Counts (for Free-tier 25 / 5 / 10 caps & /api/v1/workspace) ---
    async countClients(): Promise<number> {
      const [row] = await executor.select({ total: count() }).from(clients).where(eqOrg(clients));
      return Number(row?.total ?? 0);
    },
    async countItems(): Promise<number> {
      const [row] = await executor
        .select({ total: count() })
        .from(reusableItems)
        .where(eqOrg(reusableItems));
      return Number(row?.total ?? 0);
    },
    async countInvoices(): Promise<number> {
      const [row] = await executor.select({ total: count() }).from(invoices).where(eqOrg(invoices));
      return Number(row?.total ?? 0);
    },

    // --- Business Profile ---
    async getDefaultProfile() {
      const [row] = await executor
        .select()
        .from(businessProfiles)
        .where(whereOrg(businessProfiles, eq(businessProfiles.isDefault, true)))
        .limit(1);
      return row ?? null;
    },

    // --- Clients ---
    async listClients() {
      return executor
        .select()
        .from(clients)
        .where(eqOrg(clients))
        .orderBy(clients.name);
    },
    async getClient(id: string) {
      if (!UUID_REGEX.test(id)) return null;
      const [row] = await executor
        .select()
        .from(clients)
        .where(whereOrg(clients, eq(clients.id, id)))
        .limit(1);
      return row ?? null;
    },
    async assertClientBelongsToOrg(clientId: string | null | undefined): Promise<string | null> {
      const trimmed = clientId?.trim();
      if (!trimmed) return null;
      if (!UUID_REGEX.test(trimmed)) {
        throw new Error('INVALID_CLIENT_REFERENCE');
      }
      const found = await executor
        .select({ id: clients.id })
        .from(clients)
        .where(whereOrg(clients, eq(clients.id, trimmed)))
        .limit(1);
      if (!found[0]) {
        throw new Error('INVALID_CLIENT_REFERENCE');
      }
      return found[0].id;
    },

    // --- Reusable Items ---
    async listItems() {
      return executor
        .select()
        .from(reusableItems)
        .where(eqOrg(reusableItems))
        .orderBy(reusableItems.name);
    },
    async getItem(id: string) {
      if (!UUID_REGEX.test(id)) return null;
      const [row] = await executor
        .select()
        .from(reusableItems)
        .where(whereOrg(reusableItems, eq(reusableItems.id, id)))
        .limit(1);
      return row ?? null;
    },

    // --- Invoices + Line Items (batched, no N+1) ---
    async markOverdueInvoices(todayIso: string) {
      await executor
        .update(invoices)
        .set({ status: 'Overdue', updatedAt: new Date() })
        .where(
          whereOrg(
            invoices,
            inArray(invoices.status, ['Sent', 'Viewed']),
            lt(invoices.dueDate, todayIso),
            gt(invoices.balanceDueMu, 0)
          )
        );
    },

    async listInvoicesWithItems() {
      const invRows = await executor
        .select()
        .from(invoices)
        .where(eqOrg(invoices))
        .orderBy(desc(invoices.updatedAt));

      if (invRows.length === 0) return [];

      const ids = invRows.map((i) => i.id);
      const lineRows = await executor
        .select()
        .from(invoiceLineItems)
        .where(whereOrg(invoiceLineItems, inArray(invoiceLineItems.invoiceId, ids)))
        .orderBy(invoiceLineItems.position);

      const byInvoice = new Map<string, (typeof lineRows)[number][]>();
      for (const li of lineRows) {
        const list = byInvoice.get(li.invoiceId) ?? [];
        list.push(li);
        byInvoice.set(li.invoiceId, list);
      }

      return invRows.map((inv) => ({
        invoice: inv,
        lineItems: byInvoice.get(inv.id) ?? [],
      }));
    },

    async getInvoiceWithItems(id: string, opts?: { forUpdate?: boolean }) {
      if (!UUID_REGEX.test(id)) return null;
      const baseQuery = executor
        .select()
        .from(invoices)
        .where(whereOrg(invoices, eq(invoices.id, id)));
      const [inv] = await (opts?.forUpdate ? baseQuery.for('update') : baseQuery).limit(1);
      if (!inv) return null;

      const lines = await executor
        .select()
        .from(invoiceLineItems)
        .where(whereOrg(invoiceLineItems, eq(invoiceLineItems.invoiceId, inv.id)))
        .orderBy(invoiceLineItems.position);

      return { invoice: inv, lineItems: lines };
    },

    async computeNextInvoiceNumber(prefixOverride?: string): Promise<string> {
      const profile = prefixOverride ? null : await this.getDefaultProfile();
      const rawPrefix = (prefixOverride || profile?.invoiceNumberPrefix || 'INV-').trim();
      const prefix = rawPrefix || 'INV-';
      const escaped = prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      // Anchor full invoice_number and cap to 15 digits (safe for both PG BIGINT and JS MAX_SAFE_INTEGER)
      const pattern = `(?i)^${escaped}([0-9]{1,15})$`;

      const res = await executor.execute(sql`
        SELECT COALESCE(
          MAX(CAST(substring(invoice_number FROM ${pattern}) AS BIGINT)),
          0
        ) AS max_num
        FROM invoices
        WHERE organization_id = ${organizationId}
      `);
      const maxNum = Number(
        (res.rows[0] as { max_num?: number | string } | undefined)?.max_num ?? 0
      );
      return `${prefix}${String(maxNum + 1).padStart(4, '0')}`;
    },
  };
}
