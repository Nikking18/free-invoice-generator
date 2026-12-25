import { and, asc, eq, gte, inArray, lte, or } from 'drizzle-orm';
import { getEffectivePlan, getEntitlements, type Plan } from '../entitlements';
import { getTaxYearBounds, type TaxYearRegime } from '../taxYear';
import type { BusinessProfile } from '../types';
import { ensureDbReady, type DbOrTx } from './db';
import * as schema from './db/schema';
import { ApiError } from './http';
import { fromMinorUnits } from './money';
import {
  formatPaymentMethodLabel,
  serializeCreditNote,
  serializePayment,
} from './payments';
import { sanitizeSafeUrl } from './schemas';
import {
  resolveCurrencySymbol,
  serializeClient,
  serializeProfile,
} from './serializers';
import { getObjectStorage } from './storage';

export interface TaxYearRangeFilter {
  taxYear: number;
  regime: TaxYearRegime;
  startIso: string;
  endIso: string;
}

export interface CurrencyStatementTotals {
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

export interface OpenCurrencyBalance {
  currencyCode: string;
  currencySymbol: string;
  invoiceCount: number;
  invoicedMu: number;
  paidMu: number;
  balanceDueMu: number;
  invoiced: number;
  paid: number;
  balanceDue: number;
}

export interface StatementInvoiceItem {
  id: string;
  invoiceNumber: string;
  publicToken: string;
  documentType: string;
  status: string;
  issueDate: string;
  dueDate: string | null;
  currencyCode: string;
  currencySymbol: string;
  grandTotalMu: number;
  amountPaidMu: number;
  balanceDueMu: number;
  grandTotal: number;
  amountPaid: number;
  balanceDue: number;
  paymentLink: string;
  sentAt: string | null;
  voidedAt: string | null;
}

export interface PublicPaidReceiptPayment {
  id: string;
  amount: number;
  currencyCode: string;
  method: string;
  methodLabel: string;
  reference: string;
  paidAt: string;
}

export interface StatementPaidItem {
  id: string;
  invoiceNumber: string;
  publicToken: string;
  documentType: string;
  status: string;
  issueDate: string;
  currencyCode: string;
  currencySymbol: string;
  grandTotalMu: number;
  amountPaidMu: number;
  grandTotal: number;
  amountPaid: number;
  paidAt: string | null;
  payments: PublicPaidReceiptPayment[];
}

export interface StatementEstimateItem {
  id: string;
  invoiceNumber: string;
  publicToken: string;
  documentType: 'quote' | 'estimate';
  status: string;
  issueDate: string;
  dueDate: string | null;
  currencyCode: string;
  currencySymbol: string;
  grandTotalMu: number;
  grandTotal: number;
  estimateApprovedAt: string | null;
  estimateApprovedBy: string | null;
}

export function resolveTaxYearRange(
  taxYearRaw: string | number | null | undefined,
  regimeRaw: string | null | undefined
): TaxYearRangeFilter | null {
  if (taxYearRaw === null || taxYearRaw === undefined || taxYearRaw === '') {
    return null;
  }
  const year = Number(taxYearRaw);
  if (!Number.isInteger(year) || year < 2000 || year > 2100) {
    throw new ApiError(
      400,
      'validation_error',
      'taxYear must be a valid 4-digit year (2000–2100).'
    );
  }
  const regime = (regimeRaw || 'calendar').trim().toLowerCase();
  if (regime !== 'calendar' && regime !== 'uk' && regime !== 'au' && regime !== 'nz') {
    throw new ApiError(400, 'validation_error', 'regime must be calendar, uk, au, or nz.');
  }
  const bounds = getTaxYearBounds(year, regime);
  return {
    taxYear: year,
    regime,
    startIso: bounds.startDate,
    endIso: bounds.endDate,
  };
}

function isIssuedOpenInvoice(inv: typeof schema.invoices.$inferSelect): boolean {
  if (
    inv.voidedAt ||
    inv.status === 'Cancelled' ||
    inv.status === 'Paid' ||
    inv.status === 'Draft'
  ) {
    return false;
  }
  const docType = inv.issuerSnapshot?.documentType ?? 'invoice';
  if (docType === 'quote' || docType === 'estimate') {
    return false;
  }
  if (inv.balanceDueMu <= 0) {
    return false;
  }
  // Publicly visible open & partial invoices must have been issued/sent (never unsent Drafts)
  return (
    inv.sentAt !== null ||
    inv.status === 'Sent' ||
    inv.status === 'Viewed' ||
    inv.status === 'Overdue'
  );
}

function isPublicPaidOrReceipt(inv: typeof schema.invoices.$inferSelect): boolean {
  if (inv.voidedAt || inv.status === 'Cancelled' || inv.status === 'Draft') {
    return false;
  }
  const docType = inv.issuerSnapshot?.documentType ?? 'invoice';
  if (docType === 'quote' || docType === 'estimate') {
    return false;
  }
  if (inv.status === 'Paid') return true;
  if (docType === 'receipt' && (inv.sentAt !== null || inv.status === 'Sent' || inv.status === 'Viewed')) {
    return true;
  }
  return false;
}

function isPublicIssuedEstimate(inv: typeof schema.invoices.$inferSelect): boolean {
  if (inv.voidedAt || inv.status === 'Cancelled' || inv.status === 'Draft') {
    return false;
  }
  const docType = inv.issuerSnapshot?.documentType ?? 'invoice';
  if (docType !== 'quote' && docType !== 'estimate') {
    return false;
  }
  // Strictly exclude unsent Draft quotes/estimates
  return (
    inv.sentAt !== null ||
    inv.status === 'Sent' ||
    inv.status === 'Viewed' ||
    inv.status === 'Paid' ||
    inv.estimateApprovedAt !== null
  );
}

export async function buildClientStatementData(
  db: DbOrTx,
  organizationId: string,
  clientId: string,
  opts?: {
    taxYear?: string | number | null;
    regime?: string | null;
  }
) {
  const [clientRow] = await db
    .select()
    .from(schema.clients)
    .where(
      and(
        eq(schema.clients.organizationId, organizationId),
        eq(schema.clients.id, clientId)
      )
    )
    .limit(1);

  if (!clientRow) return null;

  const range = resolveTaxYearRange(opts?.taxYear, opts?.regime);

  const invRows = await db
    .select()
    .from(schema.invoices)
    .where(
      range
        ? and(
            eq(schema.invoices.organizationId, organizationId),
            eq(schema.invoices.clientId, clientId),
            gte(schema.invoices.issueDate, range.startIso),
            lte(schema.invoices.issueDate, range.endIso)
          )
        : and(
            eq(schema.invoices.organizationId, organizationId),
            eq(schema.invoices.clientId, clientId)
          )
    )
    .orderBy(asc(schema.invoices.issueDate), asc(schema.invoices.createdAt));

  const invoiceIds = invRows.map((i) => i.id);
  const paymentRows =
    invoiceIds.length > 0
      ? await db
          .select()
          .from(schema.payments)
          .where(
            and(
              eq(schema.payments.organizationId, organizationId),
              inArray(schema.payments.invoiceId, invoiceIds)
            )
          )
          .orderBy(asc(schema.payments.paidAt))
      : [];

  const creditConditions =
    invoiceIds.length > 0
      ? or(
          eq(schema.creditNotes.clientId, clientId),
          inArray(schema.creditNotes.invoiceId, invoiceIds)
        )
      : eq(schema.creditNotes.clientId, clientId);

  const creditRows = await db
    .select()
    .from(schema.creditNotes)
    .where(
      and(
        eq(schema.creditNotes.organizationId, organizationId),
        creditConditions
      )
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
  const openInvoices: StatementInvoiceItem[] = [];
  const paidInvoices: StatementPaidItem[] = [];
  const estimates: StatementEstimateItem[] = [];
  const openBalanceMap = new Map<string, OpenCurrencyBalance>();

  const publicPaymentsByInv = new Map<string, PublicPaidReceiptPayment[]>();
  for (const p of paymentRows) {
    if (!p.invoiceId || p.direction !== 'inbound' || p.status !== 'succeeded') continue;
    const netMu = Math.max(0, p.amountMu - p.refundedMu);
    if (netMu <= 0) continue;
    const cc = p.currencyCode.trim().toUpperCase() || 'USD';
    const arr = publicPaymentsByInv.get(p.invoiceId) ?? [];
    arr.push({
      id: p.id,
      amount: fromMinorUnits(netMu, cc),
      currencyCode: cc,
      method: p.method,
      methodLabel: formatPaymentMethodLabel(p.method),
      reference: p.reference || '',
      paidAt: p.paidAt.toISOString(),
    });
    publicPaymentsByInv.set(p.invoiceId, arr);
  }

  for (const inv of invRows) {
    if (inv.voidedAt || inv.status === 'Cancelled') continue;
    const docType = inv.issuerSnapshot?.documentType ?? 'invoice';
    const cc = inv.currencyCode.trim().toUpperCase() || 'USD';
    const sym = resolveCurrencySymbol(cc, inv.currencySymbol);

    if (docType === 'quote' || docType === 'estimate') {
      if (isPublicIssuedEstimate(inv)) {
        estimates.push({
          id: inv.id,
          invoiceNumber: inv.invoiceNumber,
          publicToken: inv.publicToken,
          documentType: docType,
          status: inv.status,
          issueDate: inv.issueDate,
          dueDate: inv.dueDate,
          currencyCode: cc,
          currencySymbol: sym,
          grandTotalMu: inv.grandTotalMu,
          grandTotal: fromMinorUnits(inv.grandTotalMu, cc),
          estimateApprovedAt: inv.estimateApprovedAt
            ? inv.estimateApprovedAt.toISOString()
            : null,
          estimateApprovedBy: inv.estimateApprovedBy ?? null,
        });
      }
      continue;
    }

    billableInvIds.add(inv.id);
    const t = ensureCurrency(cc);
    t.invoiceCount += 1;
    t.invoicedMu += inv.grandTotalMu;
    t.paidMu += inv.amountPaidMu;
    t.balanceDueMu += inv.balanceDueMu;

    if (isPublicPaidOrReceipt(inv)) {
      const invPayments = publicPaymentsByInv.get(inv.id) ?? [];
      const latestPaidAt =
        invPayments.length > 0
          ? invPayments[invPayments.length - 1].paidAt
          : inv.updatedAt.toISOString();
      paidInvoices.push({
        id: inv.id,
        invoiceNumber: inv.invoiceNumber,
        publicToken: inv.publicToken,
        documentType: docType,
        status: inv.status,
        issueDate: inv.issueDate,
        currencyCode: cc,
        currencySymbol: sym,
        grandTotalMu: inv.grandTotalMu,
        amountPaidMu: inv.amountPaidMu,
        grandTotal: fromMinorUnits(inv.grandTotalMu, cc),
        amountPaid: fromMinorUnits(inv.amountPaidMu, cc),
        paidAt: latestPaidAt,
        payments: invPayments,
      });
    }

    if (isIssuedOpenInvoice(inv)) {
      const safeLink =
        sanitizeSafeUrl(inv.paymentLink, ['https:', 'http:', 'upi:']) || '';
      openInvoices.push({
        id: inv.id,
        invoiceNumber: inv.invoiceNumber,
        publicToken: inv.publicToken,
        documentType: docType,
        status: inv.status,
        issueDate: inv.issueDate,
        dueDate: inv.dueDate,
        currencyCode: cc,
        currencySymbol: sym,
        grandTotalMu: inv.grandTotalMu,
        amountPaidMu: inv.amountPaidMu,
        balanceDueMu: inv.balanceDueMu,
        grandTotal: fromMinorUnits(inv.grandTotalMu, cc),
        amountPaid: fromMinorUnits(inv.amountPaidMu, cc),
        balanceDue: fromMinorUnits(inv.balanceDueMu, cc),
        paymentLink: safeLink,
        sentAt: inv.sentAt ? inv.sentAt.toISOString() : null,
        voidedAt: null,
      });

      let openBucket = openBalanceMap.get(cc);
      if (!openBucket) {
        openBucket = {
          currencyCode: cc,
          currencySymbol: sym,
          invoiceCount: 0,
          invoicedMu: 0,
          paidMu: 0,
          balanceDueMu: 0,
          invoiced: 0,
          paid: 0,
          balanceDue: 0,
        };
        openBalanceMap.set(cc, openBucket);
      }
      openBucket.invoiceCount += 1;
      openBucket.invoicedMu += inv.grandTotalMu;
      openBucket.paidMu += inv.amountPaidMu;
      openBucket.balanceDueMu += inv.balanceDueMu;
    }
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

  const openBalanceByCurrency: Record<string, OpenCurrencyBalance> = {};
  for (const [code, b] of openBalanceMap) {
    openBalanceByCurrency[code] = {
      ...b,
      invoiced: fromMinorUnits(b.invoicedMu, code),
      paid: fromMinorUnits(b.paidMu, code),
      balanceDue: fromMinorUnits(b.balanceDueMu, code),
    };
  }

  const invoices = invRows.map((inv) => {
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
  });

  return {
    clientRow,
    client: serializeClient(clientRow),
    filter: range,
    invoices,
    openInvoices,
    paidInvoices,
    estimates,
    openBalanceByCurrency,
    payments: paymentRows.map(serializePayment),
    credits: scopedCredits.map(serializeCreditNote),
    totalsByCurrency,
  };
}

export interface PublicStatementClient {
  id: string;
  name: string;
  company: string;
  email: string;
  phone: string;
  taxId: string;
  address: string;
}

export interface PublicStatementBundle {
  token: string;
  client: PublicStatementClient;
  profile: BusinessProfile;
  organizationId: string;
  organizationName: string;
  effectivePlan: Plan;
  watermark: boolean;
  allowLogoOnExport: boolean;
  logoBase64: string;
  openInvoices: StatementInvoiceItem[];
  paidInvoices: StatementPaidItem[];
  estimates: StatementEstimateItem[];
  openBalanceByCurrency: Record<string, OpenCurrencyBalance>;
  stripeConnectChargesEnabled: boolean;
  /** Internal server-only identifier for checkout session creation; do not pass to client components. */
  stripeConnectAccountId: string | null;
  onlinePayEnabled: boolean;
}

export async function loadPublicStatementByToken(
  token: string
): Promise<PublicStatementBundle | null> {
  if (!token || token.length < 16 || token.length > 120) return null;
  const db = await ensureDbReady();

  const [row] = await db
    .select({
      client: schema.clients,
      org: schema.organization,
    })
    .from(schema.clients)
    .innerJoin(
      schema.organization,
      eq(schema.clients.organizationId, schema.organization.id)
    )
    .where(eq(schema.clients.statementToken, token))
    .limit(1);

  if (!row) return null;

  const [profileRow, statementData] = await Promise.all([
    db
      .select()
      .from(schema.businessProfiles)
      .where(
        and(
          eq(schema.businessProfiles.organizationId, row.org.id),
          eq(schema.businessProfiles.isDefault, true)
        )
      )
      .limit(1)
      .then((rows) => rows[0] ?? null),
    buildClientStatementData(db, row.org.id, row.client.id),
  ]);

  if (!statementData) return null;

  const effectivePlan = getEffectivePlan(row.org);
  const entitlements = getEntitlements(effectivePlan);
  const profile = serializeProfile(profileRow);

  let logoBase64 = '';
  if (entitlements.logoOnExport && profileRow?.logoStorageKey) {
    try {
      const stored = await getObjectStorage().get(profileRow.logoStorageKey);
      if (stored) {
        logoBase64 = `data:image/png;base64,${stored.body.toString('base64')}`;
      }
    } catch {
      // Non-fatal: statement still renders without logo
    }
  }

  profile.logoUrl = null;
  profile.logoBase64 = logoBase64;
  profile.defaultNotes = '';
  profile.defaultTerms = '';
  profile.defaultPaymentLink = '';
  profile.emailVerified = undefined;

  const stripeConnectChargesEnabled = Boolean(row.org.stripeConnectChargesEnabled);
  const stripeConnectAccountId = row.org.stripeConnectAccountId?.trim() || null;
  const onlinePayEnabled =
    (effectivePlan === 'pro' || effectivePlan === 'business') &&
    Boolean(stripeConnectAccountId) &&
    stripeConnectChargesEnabled;

  return {
    token,
    client: {
      id: row.client.id,
      name: row.client.name,
      company: row.client.company,
      email: row.client.email,
      phone: row.client.phone,
      taxId: row.client.taxId,
      address: row.client.address,
    },
    profile,
    organizationId: row.org.id,
    organizationName: row.org.name,
    effectivePlan,
    watermark: entitlements.watermark,
    allowLogoOnExport: entitlements.logoOnExport,
    logoBase64,
    openInvoices: statementData.openInvoices,
    paidInvoices: statementData.paidInvoices,
    estimates: statementData.estimates,
    openBalanceByCurrency: statementData.openBalanceByCurrency,
    stripeConnectChargesEnabled,
    stripeConnectAccountId,
    onlinePayEnabled,
  };
}
