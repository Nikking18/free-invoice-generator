import { and, desc, eq, gt, gte, isNull, notLike, sql } from 'drizzle-orm';
import {
  buildMonthlyVelocityBuckets,
  computeFeeSavings,
} from '../../../../../lib/arPipeline';
import { getDb } from '../../../../../lib/server/db';
import * as schema from '../../../../../lib/server/db/schema';
import { handleApiError, jsonNoStore } from '../../../../../lib/server/http';
import { fromMinorUnits } from '../../../../../lib/server/money';
import { computeAgingBucket, type AgingBucketKey } from '../../../../../lib/server/payments';
import { assertPermission } from '../../../../../lib/server/permissions';
import { enforceRateLimit } from '../../../../../lib/server/rateLimit';
import { requireOrgContext } from '../../../../../lib/server/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

interface BucketStats {
  count: number;
  amountMu: number;
  amount: number;
}

interface PipelineStageStats {
  count: number;
  amountMu: number;
  amount: number;
}

interface OpenInvoiceRow {
  id: string;
  invoiceNumber: string;
  clientName: string;
  status: string;
  documentType: string;
  dueDate: string;
  lastViewedAt: string | null;
  grandTotal: number;
  balanceDue: number;
  agingBucket: AgingBucketKey;
  publicToken: string;
}

interface SignedEstimateRow {
  id: string;
  invoiceNumber: string;
  clientName: string;
  grandTotal: number;
  approvedAt: string;
  approvedBy: string | null;
}

interface MonthlySettledPoint {
  monthKey: string;
  label: string;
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
  pipeline: {
    drafting: PipelineStageStats;
    sent: PipelineStageStats;
    viewed: PipelineStageStats;
    settledLast6m: PipelineStageStats;
  };
  feeSavingsLast6m: number;
  openInvoices: OpenInvoiceRow[];
  openInvoicesTotal: number;
  signedEstimates: SignedEstimateRow[];
  signedEstimatesTotal: number;
  monthlySettled: MonthlySettledPoint[];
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

function emptyStage(): PipelineStageStats {
  return { count: 0, amountMu: 0, amount: 0 };
}

function urgencyRank(inv: OpenInvoiceRow): number {
  if (inv.agingBucket === '90+') return 0;
  if (inv.agingBucket === '61-90') return 1;
  if (inv.agingBucket === '31-60') return 2;
  if (inv.agingBucket === '1-30') return 3;
  if (inv.lastViewedAt) return 4;
  if (inv.status === 'Sent') return 5;
  return 6;
}

export async function GET(req: Request) {
  try {
    const ctx = await requireOrgContext(req);
    assertPermission(ctx, 'invoice:read');
    await enforceRateLimit({
      key: `ar-aging:${ctx.organization.id}`,
      limit: 60,
      windowSeconds: 60,
      req,
    });

    const db = getDb();
    const now = new Date();
    const todayIso = now.toISOString().slice(0, 10);
    const thirtyDaysAgo = new Date(now.getTime() - 30 * 86_400_000);
    const velocityBuckets = buildMonthlyVelocityBuckets(now, 6);
    const oldestMonthKey = velocityBuckets[0].monthKey;
    const sixMonthsStart = new Date(`${oldestMonthKey}-01T00:00:00.000Z`);

    const [
      invRows,
      sixMonthPayments,
      clientsCount,
      defaultProfile,
      orgRow,
      anyPaymentRows,
      paidWithoutPaymentRows,
    ] = await Promise.all([
        db
          .select({
            id: schema.invoices.id,
            invoiceNumber: schema.invoices.invoiceNumber,
            clientSnapshot: schema.invoices.clientSnapshot,
            status: schema.invoices.status,
            dueDate: schema.invoices.dueDate,
            currencyCode: schema.invoices.currencyCode,
            grandTotalMu: schema.invoices.grandTotalMu,
            balanceDueMu: schema.invoices.balanceDueMu,
            amountPaidMu: schema.invoices.amountPaidMu,
            sentAt: schema.invoices.sentAt,
            voidedAt: schema.invoices.voidedAt,
            lastViewedAt: schema.invoices.lastViewedAt,
            estimateApprovedAt: schema.invoices.estimateApprovedAt,
            estimateApprovedBy: schema.invoices.estimateApprovedBy,
            convertedFromId: schema.invoices.convertedFromId,
            publicToken: schema.invoices.publicToken,
            issuerSnapshot: schema.invoices.issuerSnapshot,
          })
          .from(schema.invoices)
          .where(ctx.scoped.eqOrg(schema.invoices))
          .orderBy(desc(schema.invoices.updatedAt))
          .limit(5000),
        db
          .select({
            currencyCode: schema.payments.currencyCode,
            provider: schema.payments.provider,
            monthKey: sql<string>`to_char(${schema.payments.paidAt} AT TIME ZONE 'UTC', 'YYYY-MM')`,
            txCount: sql<number>`count(*)::int`,
            netMu: sql<number>`coalesce(sum(greatest(0, ${schema.payments.amountMu} - ${schema.payments.refundedMu})), 0)::bigint`,
            recentNetMu: sql<number>`coalesce(sum(case when ${schema.payments.paidAt} >= ${thirtyDaysAgo} then greatest(0, ${schema.payments.amountMu} - ${schema.payments.refundedMu}) else 0 end), 0)::bigint`,
          })
          .from(schema.payments)
          .where(
            and(
              eq(schema.payments.organizationId, ctx.organization.id),
              eq(schema.payments.direction, 'inbound'),
              eq(schema.payments.status, 'succeeded'),
              notLike(schema.payments.idempotencyKey, 'deposit_carryover:%'),
              gte(schema.payments.paidAt, sixMonthsStart),
              gt(sql`${schema.payments.amountMu} - ${schema.payments.refundedMu}`, 0)
            )
          )
          .groupBy(
            schema.payments.currencyCode,
            schema.payments.provider,
            sql`to_char(${schema.payments.paidAt} AT TIME ZONE 'UTC', 'YYYY-MM')`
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
        // Imported or directly-marked-Paid invoices have amountPaidMu but no payment rows;
        // without this they'd show as $0 settled. Invoices with any payment row are counted above.
        db
          .select({
            currencyCode: schema.invoices.currencyCode,
            amountPaidMu: schema.invoices.amountPaidMu,
            updatedAt: schema.invoices.updatedAt,
            issueDate: schema.invoices.issueDate,
            issuerSnapshot: schema.invoices.issuerSnapshot,
          })
          .from(schema.invoices)
          .where(
            and(
              ctx.scoped.eqOrg(schema.invoices),
              eq(schema.invoices.status, 'Paid'),
              gt(schema.invoices.amountPaidMu, 0),
              isNull(schema.invoices.voidedAt),
              sql`not exists (select 1 from ${schema.payments} where ${schema.payments.organizationId} = ${schema.invoices.organizationId} and ${schema.payments.invoiceId} = ${schema.invoices.id})`
            )
          )
          .orderBy(desc(schema.invoices.issueDate), desc(schema.invoices.id))
          .limit(5000),
      ]);

    const map = new Map<string, CurrencyAgingSummary>();
    const monthlyMaps = new Map<string, Map<string, number>>();
    const zeroFeeSettledMuMap = new Map<string, number>();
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
          pipeline: {
            drafting: emptyStage(),
            sent: emptyStage(),
            viewed: emptyStage(),
            settledLast6m: emptyStage(),
          },
          feeSavingsLast6m: 0,
          openInvoices: [],
          openInvoicesTotal: 0,
          signedEstimates: [],
          signedEstimatesTotal: 0,
          monthlySettled: velocityBuckets.map((b) => ({
            monthKey: b.monthKey,
            label: b.label,
            amountMu: 0,
            amount: 0,
          })),
        };
        map.set(code, item);
        monthlyMaps.set(code, new Map());
      }
      return item;
    };

    let hasSentInvoice = false;
    let hasInvoicePaidField = false;
    const convertedSourceIds = new Set<string>();
    for (const inv of invRows) {
      if (inv.convertedFromId) {
        convertedSourceIds.add(inv.convertedFromId);
      }
    }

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

      if (inv.voidedAt || inv.status === 'Cancelled') {
        continue;
      }

      const docType = inv.issuerSnapshot?.documentType ?? 'invoice';
      const clientName =
        (inv.clientSnapshot as { name?: string } | null)?.name?.trim() || 'Unnamed client';

      if (docType === 'quote' || docType === 'estimate') {
        if (inv.estimateApprovedAt && !convertedSourceIds.has(inv.id)) {
          const entry = ensure(inv.currencyCode);
          entry.signedEstimates.push({
            id: inv.id,
            invoiceNumber: inv.invoiceNumber,
            clientName,
            grandTotal: fromMinorUnits(inv.grandTotalMu, entry.currencyCode),
            approvedAt:
              inv.estimateApprovedAt instanceof Date
                ? inv.estimateApprovedAt.toISOString()
                : String(inv.estimateApprovedAt),
            approvedBy: inv.estimateApprovedBy ?? null,
          });
        }
        continue;
      }

      if (inv.status === 'Draft') {
        const entry = ensure(inv.currencyCode);
        entry.pipeline.drafting.count += 1;
        entry.pipeline.drafting.amountMu += inv.balanceDueMu > 0 ? inv.balanceDueMu : inv.grandTotalMu;
        entry.openInvoices.push({
          id: inv.id,
          invoiceNumber: inv.invoiceNumber,
          clientName,
          status: inv.status,
          documentType: docType,
          dueDate: inv.dueDate ?? todayIso,
          lastViewedAt:
            inv.lastViewedAt instanceof Date
              ? inv.lastViewedAt.toISOString()
              : inv.lastViewedAt ?? null,
          grandTotal: fromMinorUnits(inv.grandTotalMu, entry.currencyCode),
          balanceDue: fromMinorUnits(
            inv.balanceDueMu > 0 ? inv.balanceDueMu : inv.grandTotalMu,
            entry.currencyCode
          ),
          agingBucket: 'current',
          publicToken: inv.publicToken,
        });
        continue;
      }

      if (inv.status === 'Paid' || inv.balanceDueMu <= 0) {
        continue;
      }

      const entry = ensure(inv.currencyCode);
      const bucket = computeAgingBucket(inv.dueDate, todayIso);
      entry.buckets[bucket].count += 1;
      entry.buckets[bucket].amountMu += inv.balanceDueMu;
      entry.totalOutstandingMu += inv.balanceDueMu;
      entry.openInvoicesCount += 1;
      if (bucket !== 'current') {
        entry.overdueCount += 1;
      }

      if (inv.lastViewedAt || inv.status === 'Viewed') {
        entry.pipeline.viewed.count += 1;
        entry.pipeline.viewed.amountMu += inv.balanceDueMu;
      } else {
        entry.pipeline.sent.count += 1;
        entry.pipeline.sent.amountMu += inv.balanceDueMu;
      }

      entry.openInvoices.push({
        id: inv.id,
        invoiceNumber: inv.invoiceNumber,
        clientName,
        status: inv.status,
        documentType: docType,
        dueDate: inv.dueDate ?? todayIso,
        lastViewedAt:
          inv.lastViewedAt instanceof Date
            ? inv.lastViewedAt.toISOString()
            : inv.lastViewedAt ?? null,
        grandTotal: fromMinorUnits(inv.grandTotalMu, entry.currencyCode),
        balanceDue: fromMinorUnits(inv.balanceDueMu, entry.currencyCode),
        agingBucket: bucket,
        publicToken: inv.publicToken,
      });
    }

    for (const p of sixMonthPayments) {
      const netMu = Number(p.netMu ?? 0);
      const recentNetMu = Number(p.recentNetMu ?? 0);
      const txCount = Number(p.txCount ?? 0);
      if (netMu <= 0 || txCount <= 0) continue;
      const entry = ensure(p.currencyCode);

      entry.pipeline.settledLast6m.count += txCount;
      entry.pipeline.settledLast6m.amountMu += netMu;
      if (p.provider !== 'stripe_connect') {
        zeroFeeSettledMuMap.set(
          entry.currencyCode,
          (zeroFeeSettledMuMap.get(entry.currencyCode) ?? 0) + netMu
        );
      }

      if (recentNetMu > 0) {
        entry.paidLast30DaysMu += recentNetMu;
      }

      const mMap = monthlyMaps.get(entry.currencyCode);
      if (mMap && p.monthKey) {
        mMap.set(p.monthKey, (mMap.get(p.monthKey) ?? 0) + netMu);
      }
    }

    for (const inv of paidWithoutPaymentRows) {
      const docType = inv.issuerSnapshot?.documentType ?? 'invoice';
      if (docType === 'quote' || docType === 'estimate') continue;
      // Use issueDate instead of updatedAt so historical CSV/backup imports and later note edits
      // on directly-marked-Paid invoices never inflate recent 30-day or current-month totals.
      const issueAt = new Date(`${inv.issueDate}T00:00:00.000Z`);
      const updatedAt = inv.updatedAt instanceof Date ? inv.updatedAt : null;
      const settledAt = !Number.isNaN(issueAt.getTime()) ? issueAt : updatedAt;
      if (!settledAt || Number.isNaN(settledAt.getTime()) || settledAt < sixMonthsStart) continue;
      const amountMu = Number(inv.amountPaidMu);
      const entry = ensure(inv.currencyCode);
      entry.pipeline.settledLast6m.count += 1;
      entry.pipeline.settledLast6m.amountMu += amountMu;
      if (settledAt >= thirtyDaysAgo) {
        entry.paidLast30DaysMu += amountMu;
      }
      const monthKey = settledAt.toISOString().slice(0, 7);
      const mMap = monthlyMaps.get(entry.currencyCode);
      if (mMap) {
        mMap.set(monthKey, (mMap.get(monthKey) ?? 0) + amountMu);
      }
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
      const mMap = monthlyMaps.get(code) ?? new Map<string, number>();
      const settledLast6mAmt = fromMinorUnits(entry.pipeline.settledLast6m.amountMu, code);
      const zeroFeeSettledAmt = fromMinorUnits(zeroFeeSettledMuMap.get(code) ?? 0, code);
      const sortedOpen = [...entry.openInvoices]
        .sort((a, b) => {
          const rankDiff = urgencyRank(a) - urgencyRank(b);
          if (rankDiff !== 0) return rankDiff;
          return a.dueDate.localeCompare(b.dueDate);
        })
        .slice(0, 15);

      byCurrency[code] = {
        ...entry,
        buckets: formattedBuckets,
        totalOutstanding: fromMinorUnits(entry.totalOutstandingMu, code),
        paidLast30Days: fromMinorUnits(entry.paidLast30DaysMu, code),
        pipeline: {
          drafting: {
            count: entry.pipeline.drafting.count,
            amountMu: entry.pipeline.drafting.amountMu,
            amount: fromMinorUnits(entry.pipeline.drafting.amountMu, code),
          },
          sent: {
            count: entry.pipeline.sent.count,
            amountMu: entry.pipeline.sent.amountMu,
            amount: fromMinorUnits(entry.pipeline.sent.amountMu, code),
          },
          viewed: {
            count: entry.pipeline.viewed.count,
            amountMu: entry.pipeline.viewed.amountMu,
            amount: fromMinorUnits(entry.pipeline.viewed.amountMu, code),
          },
          settledLast6m: {
            count: entry.pipeline.settledLast6m.count,
            amountMu: entry.pipeline.settledLast6m.amountMu,
            amount: settledLast6mAmt,
          },
        },
        feeSavingsLast6m: computeFeeSavings(zeroFeeSettledAmt, 0.035),
        openInvoices: sortedOpen,
        openInvoicesTotal: entry.openInvoices.length,
        signedEstimates: entry.signedEstimates.slice(0, 6),
        signedEstimatesTotal: entry.signedEstimates.length,
        monthlySettled: velocityBuckets.map((b) => {
          const amtMu = mMap.get(b.monthKey) ?? 0;
          return {
            monthKey: b.monthKey,
            label: b.label,
            amountMu: amtMu,
            amount: fromMinorUnits(amtMu, code),
          };
        }),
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
