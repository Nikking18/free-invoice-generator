import { and, asc, eq, gte, inArray, lte, or } from 'drizzle-orm';
import { getTaxYearBounds, type TaxYearRegime } from '../../../../../../lib/taxYear';
import { getDb } from '../../../../../../lib/server/db';
import * as schema from '../../../../../../lib/server/db/schema';
import { ApiError, handleApiError, jsonNoStore, parseUuidParam } from '../../../../../../lib/server/http';
import { fromMinorUnits } from '../../../../../../lib/server/money';
import { serializeCreditNote, serializePayment } from '../../../../../../lib/server/payments';
import { assertPermission } from '../../../../../../lib/server/permissions';
import { serializeClient } from '../../../../../../lib/server/serializers';
import { requireOrgContext } from '../../../../../../lib/server/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ id: string }> };

function resolveTaxYearRange(
  taxYearRaw: string | null,
  regimeRaw: string | null
): { taxYear: number; regime: TaxYearRegime; startIso: string; endIso: string } | null {
  if (!taxYearRaw) return null;
  const year = Number(taxYearRaw);
  if (!Number.isInteger(year) || year < 2000 || year > 2100) {
    throw new ApiError(400, 'validation_error', 'taxYear must be a valid 4-digit year (2000–2100).');
  }
  const regime = (regimeRaw || 'calendar').trim().toLowerCase();
  if (regime !== 'calendar' && regime !== 'uk' && regime !== 'au') {
    throw new ApiError(400, 'validation_error', 'regime must be calendar, uk, or au.');
  }
  const bounds = getTaxYearBounds(year, regime);
  return {
    taxYear: year,
    regime,
    startIso: bounds.startDate,
    endIso: bounds.endDate,
  };
}

interface CurrencyStatementTotals {
  currencyCode: string;
  invoiceCount: number;
  invoicedMu: number;
  paymentsMu: number;
  creditsMu: number;
  paidMu: number;
  balanceDueMu: number;
  invoiced: number;
  payments: number;
  credits: number;
  paid: number;
  balanceDue: number;
}

export async function GET(req: Request, context: RouteContext) {
  try {
    const ctx = await requireOrgContext(req);
    assertPermission(ctx, 'client:read');
    assertPermission(ctx, 'invoice:read');

    const { id } = await context.params;
    const validClientId = parseUuidParam(id);
    const client = await ctx.scoped.getClient(validClientId);
    if (!client) {
      throw new ApiError(404, 'not_found', 'Client not found.');
    }

    const { searchParams } = new URL(req.url);
    const range = resolveTaxYearRange(
      searchParams.get('taxYear'),
      searchParams.get('regime')
    );

    const db = getDb();
    const invRows = await db
      .select()
      .from(schema.invoices)
      .where(
        range
          ? ctx.scoped.whereOrg(
              schema.invoices,
              eq(schema.invoices.clientId, validClientId),
              gte(schema.invoices.issueDate, range.startIso),
              lte(schema.invoices.issueDate, range.endIso)
            )
          : ctx.scoped.whereOrg(schema.invoices, eq(schema.invoices.clientId, validClientId))
      )
      .orderBy(asc(schema.invoices.issueDate), asc(schema.invoices.createdAt));

    const invoiceIds = invRows.map((i) => i.id);
    const paymentRows =
      invoiceIds.length > 0
        ? await db
            .select()
            .from(schema.payments)
            .where(
              ctx.scoped.whereOrg(
                schema.payments,
                inArray(schema.payments.invoiceId, invoiceIds)
              )
            )
            .orderBy(asc(schema.payments.paidAt))
        : [];

    const creditConditions =
      invoiceIds.length > 0
        ? or(
            eq(schema.creditNotes.clientId, validClientId),
            inArray(schema.creditNotes.invoiceId, invoiceIds)
          )
        : eq(schema.creditNotes.clientId, validClientId);

    const creditRows = await db
      .select()
      .from(schema.creditNotes)
      .where(
        and(eq(schema.creditNotes.organizationId, ctx.organization.id), creditConditions)
      )
      .orderBy(asc(schema.creditNotes.createdAt));

    const scopedCredits = range
      ? creditRows.filter((c) => {
          if (c.invoiceId && invoiceIds.includes(c.invoiceId)) return true;
          const iso = c.createdAt.toISOString().slice(0, 10);
          return iso >= range.startIso && iso <= range.endIso;
        })
      : creditRows;

    const totalsMap = new Map<string, CurrencyStatementTotals>();
    const ensureCurrency = (codeRaw: string): CurrencyStatementTotals => {
      const code = codeRaw.trim().toUpperCase() || 'USD';
      let entry = totalsMap.get(code);
      if (!entry) {
        entry = {
          currencyCode: code,
          invoiceCount: 0,
          invoicedMu: 0,
          paymentsMu: 0,
          creditsMu: 0,
          paidMu: 0,
          balanceDueMu: 0,
          invoiced: 0,
          payments: 0,
          credits: 0,
          paid: 0,
          balanceDue: 0,
        };
        totalsMap.set(code, entry);
      }
      return entry;
    };

    const billableInvIds = new Set<string>();
    for (const inv of invRows) {
      if (inv.voidedAt || inv.status === 'Cancelled') continue;
      const docType = inv.issuerSnapshot?.documentType ?? 'invoice';
      if (docType === 'quote' || docType === 'estimate') continue;
      billableInvIds.add(inv.id);
      const t = ensureCurrency(inv.currencyCode);
      t.invoiceCount += 1;
      t.invoicedMu += inv.grandTotalMu;
      t.paidMu += inv.amountPaidMu;
      t.balanceDueMu += inv.balanceDueMu;
    }

    for (const p of paymentRows) {
      if (p.direction !== 'inbound' || p.status !== 'succeeded') continue;
      if (p.invoiceId && !billableInvIds.has(p.invoiceId)) continue;
      const t = ensureCurrency(p.currencyCode);
      t.paymentsMu += Math.max(0, p.amountMu - p.refundedMu);
    }

    for (const cn of scopedCredits) {
      if (cn.status !== 'applied') continue;
      if (cn.invoiceId && !billableInvIds.has(cn.invoiceId)) {
        continue;
      }
      const t = ensureCurrency(cn.currencyCode);
      t.creditsMu += cn.amountMu;
    }

    const totalsByCurrency: Record<string, CurrencyStatementTotals> = {};
    for (const [code, t] of totalsMap) {
      totalsByCurrency[code] = {
        ...t,
        invoiced: fromMinorUnits(t.invoicedMu, code),
        payments: fromMinorUnits(t.paymentsMu, code),
        credits: fromMinorUnits(t.creditsMu, code),
        paid: fromMinorUnits(t.paidMu, code),
        balanceDue: fromMinorUnits(t.balanceDueMu, code),
      };
    }

    return jsonNoStore({
      client: serializeClient(client),
      filter: range,
      invoices: invRows.map((inv) => {
        const cc = inv.currencyCode.trim() || 'USD';
        return {
          id: inv.id,
          invoiceNumber: inv.invoiceNumber,
          documentType: inv.issuerSnapshot?.documentType ?? 'invoice',
          status: inv.status,
          issueDate: inv.issueDate,
          dueDate: inv.dueDate,
          currencyCode: cc,
          grandTotalMu: inv.grandTotalMu,
          amountPaidMu: inv.amountPaidMu,
          balanceDueMu: inv.balanceDueMu,
          grandTotal: fromMinorUnits(inv.grandTotalMu, cc),
          amountPaid: fromMinorUnits(inv.amountPaidMu, cc),
          balanceDue: fromMinorUnits(inv.balanceDueMu, cc),
          voidedAt: inv.voidedAt ? inv.voidedAt.toISOString() : null,
        };
      }),
      payments: paymentRows.map(serializePayment),
      credits: scopedCredits.map(serializeCreditNote),
      totalsByCurrency,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
