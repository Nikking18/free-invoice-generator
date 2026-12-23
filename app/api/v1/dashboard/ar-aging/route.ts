import { and, eq, gte, notLike } from 'drizzle-orm';
import { getDb } from '../../../../../lib/server/db';
import * as schema from '../../../../../lib/server/db/schema';
import { handleApiError, jsonNoStore } from '../../../../../lib/server/http';
import { fromMinorUnits } from '../../../../../lib/server/money';
import { computeAgingBucket, type AgingBucketKey } from '../../../../../lib/server/payments';
import { assertPermission } from '../../../../../lib/server/permissions';
import { requireOrgContext } from '../../../../../lib/server/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

interface BucketStats {
  count: number;
  amountMu: number;
  amount: number;
}

interface CurrencyAgingSummary {
  currencyCode: string;
  buckets: Record<AgingBucketKey, BucketStats>;
  totalOutstandingMu: number;
  totalOutstanding: number;
  openInvoicesCount: number;
  overdueCount: number;
  paidLast30DaysMu: number;
  paidLast30Days: number;
}

function emptyBuckets(): Record<AgingBucketKey, BucketStats> {
  return {
    current: { count: 0, amountMu: 0, amount: 0 },
    '1-30': { count: 0, amountMu: 0, amount: 0 },
    '31-60': { count: 0, amountMu: 0, amount: 0 },
    '61-90': { count: 0, amountMu: 0, amount: 0 },
    '90+': { count: 0, amountMu: 0, amount: 0 },
  };
}

export async function GET(req: Request) {
  try {
    const ctx = await requireOrgContext(req);
    assertPermission(ctx, 'invoice:read');

    const db = getDb();
    const now = new Date();
    const todayIso = now.toISOString().slice(0, 10);
    const thirtyDaysAgo = new Date(now.getTime() - 30 * 86_400_000);

    const [invRows, recentPayments, clientsCount, defaultProfile, orgRow, anyPaymentRows] =
      await Promise.all([
        db
          .select({
            id: schema.invoices.id,
            status: schema.invoices.status,
            dueDate: schema.invoices.dueDate,
            currencyCode: schema.invoices.currencyCode,
            balanceDueMu: schema.invoices.balanceDueMu,
            amountPaidMu: schema.invoices.amountPaidMu,
            sentAt: schema.invoices.sentAt,
            voidedAt: schema.invoices.voidedAt,
            issuerSnapshot: schema.invoices.issuerSnapshot,
          })
          .from(schema.invoices)
          .where(ctx.scoped.eqOrg(schema.invoices)),
        db
          .select({
            currencyCode: schema.payments.currencyCode,
            amountMu: schema.payments.amountMu,
            refundedMu: schema.payments.refundedMu,
          })
          .from(schema.payments)
          .where(
            and(
              eq(schema.payments.organizationId, ctx.organization.id),
              eq(schema.payments.direction, 'inbound'),
              eq(schema.payments.status, 'succeeded'),
              notLike(schema.payments.idempotencyKey, 'deposit_carryover:%'),
              gte(schema.payments.paidAt, thirtyDaysAgo)
            )
          ),
        ctx.scoped.countClients(),
        ctx.scoped.getDefaultProfile(),
        db
          .select({
            ftuChecklistDismissedAt: schema.organization.ftuChecklistDismissedAt,
            reviewLinkUrl: schema.organization.reviewLinkUrl,
          })
          .from(schema.organization)
          .where(eq(schema.organization.id, ctx.organization.id))
          .limit(1)
          .then((r) => r[0] ?? null),
        db
          .select({ id: schema.payments.id })
          .from(schema.payments)
          .where(
            and(
              eq(schema.payments.organizationId, ctx.organization.id),
              eq(schema.payments.status, 'succeeded')
            )
          )
          .limit(1),
      ]);

    const map = new Map<string, CurrencyAgingSummary>();
    const ensure = (codeRaw: string): CurrencyAgingSummary => {
      const code = codeRaw.trim().toUpperCase() || 'USD';
      let item = map.get(code);
      if (!item) {
        item = {
          currencyCode: code,
          buckets: emptyBuckets(),
          totalOutstandingMu: 0,
          totalOutstanding: 0,
          openInvoicesCount: 0,
          overdueCount: 0,
          paidLast30DaysMu: 0,
          paidLast30Days: 0,
        };
        map.set(code, item);
      }
      return item;
    };

    let hasSentInvoice = false;
    let hasInvoicePaidField = false;

    for (const inv of invRows) {
      if (
        inv.sentAt ||
        inv.status === 'Sent' ||
        inv.status === 'Viewed' ||
        inv.status === 'Paid' ||
        inv.status === 'Overdue'
      ) {
        hasSentInvoice = true;
      }
      if (inv.amountPaidMu > 0 || inv.status === 'Paid') {
        hasInvoicePaidField = true;
      }

      if (
        inv.voidedAt ||
        inv.status === 'Cancelled' ||
        inv.status === 'Paid' ||
        inv.status === 'Draft'
      ) {
        continue;
      }
      if (inv.balanceDueMu <= 0) continue;

      const docType = inv.issuerSnapshot?.documentType ?? 'invoice';
      if (docType === 'quote' || docType === 'estimate') continue;

      const entry = ensure(inv.currencyCode);
      const bucket = computeAgingBucket(inv.dueDate, todayIso);
      entry.buckets[bucket].count += 1;
      entry.buckets[bucket].amountMu += inv.balanceDueMu;
      entry.totalOutstandingMu += inv.balanceDueMu;
      entry.openInvoicesCount += 1;
      if (bucket !== 'current') {
        entry.overdueCount += 1;
      }
    }

    for (const p of recentPayments) {
      const netMu = Math.max(0, p.amountMu - p.refundedMu);
      if (netMu <= 0) continue;
      const entry = ensure(p.currencyCode);
      entry.paidLast30DaysMu += netMu;
    }

    const byCurrency: Record<string, CurrencyAgingSummary> = {};
    for (const [code, entry] of map) {
      const formattedBuckets = emptyBuckets();
      for (const k of ['current', '1-30', '31-60', '61-90', '90+'] as const) {
        formattedBuckets[k] = {
          count: entry.buckets[k].count,
          amountMu: entry.buckets[k].amountMu,
          amount: fromMinorUnits(entry.buckets[k].amountMu, code),
        };
      }
      byCurrency[code] = {
        ...entry,
        buckets: formattedBuckets,
        totalOutstanding: fromMinorUnits(entry.totalOutstandingMu, code),
        paidLast30Days: fromMinorUnits(entry.paidLast30DaysMu, code),
      };
    }

    return jsonNoStore({
      asOfDate: todayIso,
      byCurrency,
      ftu: {
        hasBusinessProfile: Boolean(defaultProfile?.name?.trim()),
        hasClient: clientsCount > 0,
        hasInvoice: invRows.length > 0,
        hasSentInvoice,
        hasRecordedPayment: anyPaymentRows.length > 0 || hasInvoicePaidField,
        dismissed: Boolean(orgRow?.ftuChecklistDismissedAt),
        dismissedAt: orgRow?.ftuChecklistDismissedAt
          ? orgRow.ftuChecklistDismissedAt.toISOString()
          : null,
        reviewLinkUrl: orgRow?.reviewLinkUrl ?? null,
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
