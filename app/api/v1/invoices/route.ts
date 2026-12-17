import { FREE_CLOUD_LIMITS, getEffectivePlan } from '../../../../lib/entitlements';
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
import { InvoiceWriteSchema } from '../../../../lib/server/schemas';
import {
  encodeInvoiceWrite,
  generatePublicToken,
  serializeInvoice,
} from '../../../../lib/server/serializers';
import { assertOrgRole, requireOrgContext } from '../../../../lib/server/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export async function GET(req: Request) {
  try {
    const ctx = await requireOrgContext(req);
    const { searchParams } = new URL(req.url);
    const todayParam = searchParams.get('today')?.trim();
    const todayIso =
      todayParam && ISO_DATE_RE.test(todayParam)
        ? todayParam
        : new Date().toISOString().slice(0, 10);

    await ctx.scoped.markOverdueInvoices(todayIso);
    const records = await ctx.scoped.listInvoicesWithItems();

    return jsonNoStore({
      invoices: records.map((r) => serializeInvoice(r.invoice, r.lineItems)),
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const ctx = await requireOrgContext(req);
    assertOrgRole(ctx, ['owner', 'admin', 'member']);

    const input = await parseJsonBody(req, InvoiceWriteSchema, 512_000);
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

      const [insertedInv] = await tx
        .insert(schema.invoices)
        .values({
          ...encoded.invoiceValues,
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
