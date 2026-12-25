import { and, asc, eq, gte, inArray, lte, notLike } from 'drizzle-orm';
import { calculateInvoiceTotals } from '../calculations';
import { formatTaxRatePercent } from '../taxRatePresets';
import { getTaxYearBounds, type TaxYearRegime } from '../taxYear';
import type { DbOrTx } from './db';
import * as schema from './db/schema';
import { ApiError } from './http';
import {
  bpsToPercent,
  fromMinorUnits,
  milliToQuantity,
  resolveEffectiveTaxRatePercent,
  toMinorUnits,
} from './money';
import { computeNetPayableMu } from './payments';

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export interface TaxSummaryPeriod {
  mode: 'tax_year' | 'custom' | 'all_time';
  taxYear: number | null;
  regime: TaxYearRegime | null;
  startDate: string | null;
  endDate: string | null;
  label: string;
}

export interface TaxRateBreakdownItem {
  key: string;
  label: string;
  invoiceCount: number;
  taxableMu: number;
  taxable: number;
  taxMu: number;
  tax: number;
}

export interface CurrencyTaxSummary {
  currencyCode: string;
  invoiceCount: number;
  paidCount: number;
  unpaidCount: number;
  grossSalesMu: number;
  grossSales: number;
  netSubtotalMu: number;
  netSubtotal: number;
  taxableSalesMu: number;
  taxableSales: number;
  exemptSalesMu: number;
  exemptSales: number;
  reverseChargeSalesMu: number;
  reverseChargeSales: number;
  primaryTaxCollectedMu: number;
  primaryTaxCollected: number;
  secondaryTaxCollectedMu: number;
  secondaryTaxCollected: number;
  withholdingTaxTotalMu: number;
  withholdingTaxTotal: number;
  netPayableTotalMu: number;
  netPayableTotal: number;
  collectedCashMu: number;
  collectedCash: number;
  creditsAppliedMu: number;
  creditsApplied: number;
  rateBreakdown: TaxRateBreakdownItem[];
}

export interface WorkspaceTaxSummaryResult {
  period: TaxSummaryPeriod;
  byCurrency: Record<string, CurrencyTaxSummary>;
  matchingInvoiceIds: string[];
}

function isValidIsoCalendarDate(raw: string): boolean {
  if (!ISO_DATE_RE.test(raw)) return false;
  const [y, m, d] = raw.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function resolveTaxPeriodFilter(params: {
  taxYear?: string | number | null;
  regime?: string | null;
  from?: string | null;
  to?: string | null;
}): TaxSummaryPeriod {
  const hasFrom = Boolean(params.from?.trim());
  const hasTo = Boolean(params.to?.trim());

  if (hasFrom || hasTo) {
    const startDate = params.from?.trim() || null;
    const endDate = params.to?.trim() || null;
    if (startDate && !isValidIsoCalendarDate(startDate)) {
      throw new ApiError(400, 'validation_error', 'from must be a valid YYYY-MM-DD date.');
    }
    if (endDate && !isValidIsoCalendarDate(endDate)) {
      throw new ApiError(400, 'validation_error', 'to must be a valid YYYY-MM-DD date.');
    }
    if (startDate && endDate && startDate > endDate) {
      throw new ApiError(400, 'validation_error', 'from date cannot be after to date.');
    }
    return {
      mode: 'custom',
      taxYear: null,
      regime: null,
      startDate,
      endDate,
      label: `${startDate || 'Start'} – ${endDate || 'Present'}`,
    };
  }

  if (params.taxYear !== undefined && params.taxYear !== null && String(params.taxYear).trim() !== '') {
    const year = Number(params.taxYear);
    if (!Number.isInteger(year) || year < 2000 || year > 2100) {
      throw new ApiError(400, 'validation_error', 'taxYear must be a 4-digit year (2000–2100).');
    }
    const rawRegime = (params.regime || 'calendar').trim().toLowerCase();
    if (
      rawRegime !== 'calendar' &&
      rawRegime !== 'uk' &&
      rawRegime !== 'au' &&
      rawRegime !== 'nz'
    ) {
      throw new ApiError(400, 'validation_error', 'regime must be calendar, uk, au, or nz.');
    }
    const bounds = getTaxYearBounds(year, rawRegime);
    return {
      mode: 'tax_year',
      taxYear: year,
      regime: rawRegime,
      startDate: bounds.startDate,
      endDate: bounds.endDate,
      label: bounds.label,
    };
  }

  return {
    mode: 'all_time',
    taxYear: null,
    regime: null,
    startDate: null,
    endDate: null,
    label: 'All Time',
  };
}

export async function buildWorkspaceTaxSummary(
  db: DbOrTx,
  organizationId: string,
  params: {
    taxYear?: string | number | null;
    regime?: string | null;
    from?: string | null;
    to?: string | null;
    includeDrafts?: boolean;
  } = {}
): Promise<WorkspaceTaxSummaryResult> {
  const period = resolveTaxPeriodFilter(params);

  const conditions = [eq(schema.invoices.organizationId, organizationId)];
  if (period.startDate) {
    conditions.push(gte(schema.invoices.issueDate, period.startDate));
  }
  if (period.endDate) {
    conditions.push(lte(schema.invoices.issueDate, period.endDate));
  }

  const invRows = await db
    .select()
    .from(schema.invoices)
    .where(and(...conditions))
    .orderBy(asc(schema.invoices.issueDate), asc(schema.invoices.createdAt));

  const eligibleInvoices = invRows.filter((inv) => {
    if (inv.voidedAt || inv.status === 'Cancelled') return false;
    if (!params.includeDrafts && inv.status === 'Draft') return false;
    const docType = inv.issuerSnapshot?.documentType ?? 'invoice';
    if (docType === 'quote' || docType === 'estimate') return false;
    return true;
  });

  const eligibleIds = eligibleInvoices.map((i) => i.id);

  // Load line items only for invoices that have a secondaryTaxRate so secondary tax is exact
  const secondaryIds = eligibleInvoices
    .filter((i) => {
      const snap = i.issuerSnapshot;
      return Boolean(
        snap &&
          !snap.reverseCharge &&
          !snap.smallBusinessExempt &&
          typeof snap.secondaryTaxRate === 'number' &&
          snap.secondaryTaxRate > 0
      );
    })
    .map((i) => i.id);

  const [secondaryLines, paymentRows, creditRows] = await Promise.all([
    secondaryIds.length > 0
      ? db
          .select()
          .from(schema.invoiceLineItems)
          .where(
            and(
              eq(schema.invoiceLineItems.organizationId, organizationId),
              inArray(schema.invoiceLineItems.invoiceId, secondaryIds)
            )
          )
          .orderBy(asc(schema.invoiceLineItems.position))
      : Promise.resolve([]),
    eligibleIds.length > 0
      ? db
          .select()
          .from(schema.payments)
          .where(
            and(
              eq(schema.payments.organizationId, organizationId),
              inArray(schema.payments.invoiceId, eligibleIds),
              eq(schema.payments.direction, 'inbound'),
              eq(schema.payments.status, 'succeeded'),
              notLike(schema.payments.idempotencyKey, 'deposit_carryover:%')
            )
          )
      : Promise.resolve([]),
    eligibleIds.length > 0
      ? db
          .select()
          .from(schema.creditNotes)
          .where(
            and(
              eq(schema.creditNotes.organizationId, organizationId),
              inArray(schema.creditNotes.invoiceId, eligibleIds),
              eq(schema.creditNotes.status, 'applied')
            )
          )
      : Promise.resolve([]),
  ]);

  const linesByInv = new Map<string, Array<typeof schema.invoiceLineItems.$inferSelect>>();
  for (const li of secondaryLines) {
    const arr = linesByInv.get(li.invoiceId) ?? [];
    arr.push(li);
    linesByInv.set(li.invoiceId, arr);
  }

  interface MutableCurrencyBucket {
    currencyCode: string;
    invoiceCount: number;
    paidCount: number;
    unpaidCount: number;
    grossSalesMu: number;
    netSubtotalMu: number;
    taxableSalesMu: number;
    exemptSalesMu: number;
    reverseChargeSalesMu: number;
    primaryTaxCollectedMu: number;
    secondaryTaxCollectedMu: number;
    withholdingTaxTotalMu: number;
    netPayableTotalMu: number;
    collectedCashMu: number;
    creditsAppliedMu: number;
    rates: Map<string, { key: string; label: string; invoiceCount: number; taxableMu: number; taxMu: number }>;
  }

  const byCurrencyMap = new Map<string, MutableCurrencyBucket>();
  const ensureCurrency = (rawCode: string): MutableCurrencyBucket => {
    const code = rawCode.trim().toUpperCase() || 'USD';
    let entry = byCurrencyMap.get(code);
    if (!entry) {
      entry = {
        currencyCode: code,
        invoiceCount: 0,
        paidCount: 0,
        unpaidCount: 0,
        grossSalesMu: 0,
        netSubtotalMu: 0,
        taxableSalesMu: 0,
        exemptSalesMu: 0,
        reverseChargeSalesMu: 0,
        primaryTaxCollectedMu: 0,
        secondaryTaxCollectedMu: 0,
        withholdingTaxTotalMu: 0,
        netPayableTotalMu: 0,
        collectedCashMu: 0,
        creditsAppliedMu: 0,
        rates: new Map(),
      };
      byCurrencyMap.set(code, entry);
    }
    return entry;
  };

  for (const inv of eligibleInvoices) {
    const cc = inv.currencyCode.trim().toUpperCase() || 'USD';
    const bucket = ensureCurrency(cc);
    const snap = inv.issuerSnapshot;
    const isReverseCharge = snap?.reverseCharge === true;
    const isSmallBizExempt = snap?.smallBusinessExempt === true;

    const netSubtotalMu = Math.max(0, inv.subtotalMu - inv.discountTotalMu);
    const netPayableMu = computeNetPayableMu(inv.grandTotalMu, inv.withholdingRateBps);
    const withholdingMu = Math.max(0, inv.grandTotalMu - netPayableMu);

    let secondaryTaxMu = 0;
    if (!isReverseCharge && !isSmallBizExempt && snap?.secondaryTaxRate && snap.secondaryTaxRate > 0) {
      const lines = (linesByInv.get(inv.id) ?? []).map((li) => ({
        id: li.id,
        description: li.description,
        quantity: milliToQuantity(li.quantityMilli),
        unitType: li.unitType,
        unitPrice: fromMinorUnits(li.unitPriceMu, cc),
        discount: fromMinorUnits(li.discountMu, cc),
        taxable: li.taxable,
      }));
      const discountVal =
        inv.discountType === 'percent'
          ? bpsToPercent(inv.discountValue)
          : fromMinorUnits(inv.discountValue, cc);
      const effectiveRate = resolveEffectiveTaxRatePercent(inv.taxRateBps, inv.taxRatePpm);
      const computed = calculateInvoiceTotals(
        lines,
        inv.discountType,
        discountVal,
        effectiveRate,
        fromMinorUnits(inv.shippingFeeMu, cc),
        fromMinorUnits(inv.amountPaidMu, cc),
        inv.status,
        cc,
        {
          secondaryTaxRate: snap.secondaryTaxRate,
          taxInclusive: inv.taxMode === 'inclusive',
          withholdingTaxRate: bpsToPercent(inv.withholdingRateBps),
          ratePpm: inv.taxRatePpm ?? inv.taxRateBps * 100,
        }
      );
      secondaryTaxMu = toMinorUnits(computed.secondaryTaxTotal ?? 0, cc);
    }

    bucket.invoiceCount += 1;
    if (inv.status === 'Paid' || inv.balanceDueMu <= 0) {
      bucket.paidCount += 1;
    } else {
      bucket.unpaidCount += 1;
    }

    bucket.grossSalesMu += inv.grandTotalMu;
    bucket.netSubtotalMu += netSubtotalMu;
    bucket.primaryTaxCollectedMu += inv.taxTotalMu;
    bucket.secondaryTaxCollectedMu += secondaryTaxMu;
    bucket.withholdingTaxTotalMu += withholdingMu;
    bucket.netPayableTotalMu += netPayableMu;

    if (isReverseCharge) {
      bucket.reverseChargeSalesMu += netSubtotalMu;
    } else if (isSmallBizExempt) {
      bucket.exemptSalesMu += netSubtotalMu;
    } else {
      const taxableMu = Math.max(0, inv.taxableSubtotalMu);
      bucket.taxableSalesMu += taxableMu;
      const nonTaxableMu = Math.max(0, netSubtotalMu - taxableMu);
      if (nonTaxableMu > 0) {
        bucket.exemptSalesMu += nonTaxableMu;
      }
    }

    // Group by primary tax rate / exemption status
    const rateKey = isReverseCharge
      ? 'reverse_charge'
      : isSmallBizExempt
        ? 'small_business_exempt'
        : `rate_${inv.taxRatePpm ?? inv.taxRateBps * 100}`;
    const rateLabel = isReverseCharge
      ? '0% (Reverse Charge)'
      : isSmallBizExempt
        ? '0% (Small Business Exempt)'
        : formatTaxRatePercent(inv.taxRateBps, inv.taxRatePpm);

    let rateRow = bucket.rates.get(rateKey);
    if (!rateRow) {
      rateRow = {
        key: rateKey,
        label: rateLabel,
        invoiceCount: 0,
        taxableMu: 0,
        taxMu: 0,
      };
      bucket.rates.set(rateKey, rateRow);
    }
    rateRow.invoiceCount += 1;
    rateRow.taxableMu += isReverseCharge || isSmallBizExempt ? netSubtotalMu : inv.taxableSubtotalMu;
    rateRow.taxMu += inv.taxTotalMu;
  }

  for (const p of paymentRows) {
    const netMu = Math.max(0, p.amountMu - p.refundedMu);
    if (netMu <= 0) continue;
    ensureCurrency(p.currencyCode).collectedCashMu += netMu;
  }

  for (const cn of creditRows) {
    if (cn.amountMu <= 0) continue;
    ensureCurrency(cn.currencyCode).creditsAppliedMu += cn.amountMu;
  }

  const byCurrency: Record<string, CurrencyTaxSummary> = {};
  for (const [code, b] of byCurrencyMap) {
    const rateBreakdown: TaxRateBreakdownItem[] = [...b.rates.values()]
      .sort((a, z) => a.label.localeCompare(z.label))
      .map((r) => ({
        key: r.key,
        label: r.label,
        invoiceCount: r.invoiceCount,
        taxableMu: r.taxableMu,
        taxable: fromMinorUnits(r.taxableMu, code),
        taxMu: r.taxMu,
        tax: fromMinorUnits(r.taxMu, code),
      }));

    byCurrency[code] = {
      currencyCode: code,
      invoiceCount: b.invoiceCount,
      paidCount: b.paidCount,
      unpaidCount: b.unpaidCount,
      grossSalesMu: b.grossSalesMu,
      grossSales: fromMinorUnits(b.grossSalesMu, code),
      netSubtotalMu: b.netSubtotalMu,
      netSubtotal: fromMinorUnits(b.netSubtotalMu, code),
      taxableSalesMu: b.taxableSalesMu,
      taxableSales: fromMinorUnits(b.taxableSalesMu, code),
      exemptSalesMu: b.exemptSalesMu,
      exemptSales: fromMinorUnits(b.exemptSalesMu, code),
      reverseChargeSalesMu: b.reverseChargeSalesMu,
      reverseChargeSales: fromMinorUnits(b.reverseChargeSalesMu, code),
      primaryTaxCollectedMu: b.primaryTaxCollectedMu,
      primaryTaxCollected: fromMinorUnits(b.primaryTaxCollectedMu, code),
      secondaryTaxCollectedMu: b.secondaryTaxCollectedMu,
      secondaryTaxCollected: fromMinorUnits(b.secondaryTaxCollectedMu, code),
      withholdingTaxTotalMu: b.withholdingTaxTotalMu,
      withholdingTaxTotal: fromMinorUnits(b.withholdingTaxTotalMu, code),
      netPayableTotalMu: b.netPayableTotalMu,
      netPayableTotal: fromMinorUnits(b.netPayableTotalMu, code),
      collectedCashMu: b.collectedCashMu,
      collectedCash: fromMinorUnits(b.collectedCashMu, code),
      creditsAppliedMu: b.creditsAppliedMu,
      creditsApplied: fromMinorUnits(b.creditsAppliedMu, code),
      rateBreakdown,
    };
  }

  return {
    period,
    byCurrency,
    matchingInvoiceIds: eligibleIds,
  };
}
