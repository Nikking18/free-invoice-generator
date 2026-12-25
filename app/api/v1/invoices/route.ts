import { FREE_CLOUD_LIMITS, getEffectivePlan } from '../../../../lib/entitlements';
import { getLatestInvoiceApprovals } from '../../../../lib/server/approvals';
import { getDb } from '../../../../lib/server/db';
import { withOrgScope } from '../../../../lib/server/db/orgScope';
import * as schema from '../../../../lib/server/db/schema';
import {
  ApiError,
  assertSameOrigin,
  extractPgErrorCode,
  handleApiError,
  jsonNoStore,
  parseJsonBody,
  planLimitError,
} from '../../../../lib/server/http';
import { validateInvoiceStatusAndPayment } from '../../../../lib/server/invoiceStatus';
import { toMinorUnits } from '../../../../lib/server/money';
import { assertPermission } from '../../../../lib/server/permissions';
import { InvoiceWriteSchema } from '../../../../lib/server/schemas';
import { enforceRateLimit } from '../../../../lib/server/rateLimit';
import {
  encodeInvoiceWrite,
  generatePublicToken,
  serializeInvoice,
} from '../../../../lib/server/serializers';
import { requireOrgContext } from '../../../../lib/server/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function resolveClampedTodayIso(todayParam: string | undefined, now: Date = new Date()): string {
  const serverIso = now.toISOString().slice(0, 10);
  if (!todayParam || !ISO_DATE_RE.test(todayParam)) return serverIso;
  const parsedMs = Date.parse(`${todayParam}T00:00:00.000Z`);
  if (!Number.isFinite(parsedMs) || new Date(parsedMs).toISOString().slice(0, 10) !== todayParam) {
    return serverIso;
  }
  const serverMs = Date.parse(`${serverIso}T00:00:00.000Z`);
  const diffDays = Math.abs(parsedMs - serverMs) / 86_400_000;
  return diffDays <= 2 ? todayParam : serverIso;
}

export async function GET(req: Request) {
  try {
    const ctx = await requireOrgContext(req);
    const { searchParams } = new URL(req.url);
    const todayParam = searchParams.get('today')?.trim();
    const todayIso = resolveClampedTodayIso(todayParam);

    await ctx.scoped.markOverdueInvoices(todayIso);
    const records = await ctx.scoped.listInvoicesWithItems();
    const approvalsMap = await getLatestInvoiceApprovals(
      getDb(),
      ctx.organization.id,
      records.map((r) => r.invoice.id)
    );

    return jsonNoStore({
      invoices: records.map((r) =>
        serializeInvoice(r.invoice, r.lineItems, undefined, approvalsMap.get(r.invoice.id))
      ),
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const ctx = await requireOrgContext(req);
    assertPermission(ctx, 'invoice:write_draft');
    await enforceRateLimit({
      key: `crud-write:${ctx.organization.id}`,
      limit: 120,
      windowSeconds: 60,
      req,
    });

    const input = await parseJsonBody(req, InvoiceWriteSchema, 512_000);
    if (
      input.status === 'Paid' ||
      input.status === 'Cancelled' ||
      input.amountPaid > 0
    ) {
      assertPermission(ctx, 'invoice:privileged_state');
    }
    const db = getDb();

    const created = await db.transaction(async (tx) => {
      const scoped = withOrgScope(ctx.organization.id, tx);
      const lockedOrg = await scoped.lockOrgForUpdate();
      const effectivePlan = getEffectivePlan(lockedOrg ?? ctx.organization);

      if (effectivePlan === 'free') {
        const current = await scoped.countInvoices();
        if (current >= FREE_CLOUD_LIMITS.maxInvoices) {
          throw planLimitError('invoices', current, FREE_CLOUD_LIMITS.maxInvoices);
        }
      }

      const verifiedClientId = await scoped.assertClientBelongsToOrg(input.clientId);
      const defaultProfile = await scoped.getDefaultProfile();
      const encoded = encodeInvoiceWrite(input, {
        defaultProfile,
        verifiedClientId,
      });

      const validatedState = validateInvoiceStatusAndPayment({
        currentStatus: null,
        requestedStatus: input.status,
        grandTotalMu: encoded.invoiceValues.grandTotalMu ?? 0,
        withholdingRateBps: encoded.invoiceValues.withholdingRateBps ?? 0,
        currentAmountPaidMu: 0,
        requestedAmountPaidMu: toMinorUnits(
          input.amountPaid,
          encoded.invoiceValues.currencyCode || 'USD'
        ),
      });

      const [insertedInv] = await tx
        .insert(schema.invoices)
        .values({
          ...encoded.invoiceValues,
          status: validatedState.status,
          amountPaidMu: validatedState.amountPaidMu,
          balanceDueMu: validatedState.balanceDueMu,
          organizationId: ctx.organization.id,
          createdByUserId: ctx.user.id,
          publicToken: generatePublicToken(),
        })
        .returning();

      let insertedLines: (typeof schema.invoiceLineItems.$inferSelect)[] = [];
      if (encoded.lineItemValues.length > 0) {
        insertedLines = await tx
          .insert(schema.invoiceLineItems)
          .values(
            encoded.lineItemValues.map((li) => ({
              ...li,
              invoiceId: insertedInv.id,
              organizationId: ctx.organization.id,
            }))
          )
          .returning();
      }

      return { invoice: insertedInv, lineItems: insertedLines };
    });

    return jsonNoStore(
      { invoice: serializeInvoice(created.invoice, created.lineItems) },
      201
    );
  } catch (err) {
    if (extractPgErrorCode(err) === '23505') {
      return handleApiError(
        new ApiError(
          409,
          'conflict',
          'An invoice with this invoice number already exists.'
        )
      );
    }
    return handleApiError(err);
  }
}
