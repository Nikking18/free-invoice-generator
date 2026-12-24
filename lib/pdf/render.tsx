import { renderToBuffer } from '@react-pdf/renderer';
import type { BusinessProfile, Invoice } from '../types';
import { calculateInvoiceTotals, getInvoiceCurrency } from '../calculations';
import { getEntitlements, resolveTemplate, type Plan } from '../entitlements';
import type { PublicStatementBundle } from '../server/statements';
import { registerPdfFonts } from './fonts';
import { InvoiceDocument } from './InvoiceDocument';
import { StatementDocument } from './StatementDocument';

export interface RenderPolicy {
  plan: Plan;
  watermark: boolean;
  logoOnExport: boolean;
}

export function policyFor(plan: Plan): RenderPolicy {
  const e = getEntitlements(plan);
  return { plan, watermark: e.watermark, logoOnExport: e.logoOnExport };
}

/**
 * Render an invoice to PDF bytes on the server.
 * Everything that matters for tiers is decided here, never by the browser:
 * - totals are recomputed from line items
 * - the logo is stripped unless the plan allows it
 * - Pro-only templates fall back to Classic
 * - the guest watermark is drawn into the PDF
 */
export async function renderInvoicePdf(invoice: Invoice, profile: BusinessProfile, policy: RenderPolicy): Promise<Buffer> {
  registerPdfFonts();

  const currency = getInvoiceCurrency(invoice, profile);
  const totals = calculateInvoiceTotals(
    invoice.lineItems,
    invoice.invoiceDiscountType,
    invoice.invoiceDiscountValue,
    invoice.taxRate,
    invoice.shippingFee,
    invoice.amountPaid,
    invoice.status,
    currency.code,
    {
      reverseCharge: invoice.reverseCharge,
      smallBusinessExempt: invoice.smallBusinessExempt,
      secondaryTaxRate: invoice.secondaryTaxRate,
      taxInclusive: invoice.taxMode === 'inclusive',
      withholdingTaxRate: (invoice.withholdingRateBps ?? 0) / 100,
    }
  );

  const safeProfile: BusinessProfile = policy.logoOnExport ? profile : { ...profile, logoBase64: '' };

  return renderToBuffer(
    <InvoiceDocument
      invoice={invoice}
      profile={safeProfile}
      totals={totals}
      templateStyle={resolveTemplate(policy.plan, invoice.templateStyle)}
      currency={currency}
      watermark={policy.watermark}
      showLogo={policy.logoOnExport}
    />
  );
}

/**
 * Render a client statement PDF summarizing open & partial invoices grouped by currency.
 */
export async function renderStatementPdf(
  bundle: Pick<
    PublicStatementBundle,
    | 'profile'
    | 'client'
    | 'openInvoices'
    | 'openBalanceByCurrency'
    | 'effectivePlan'
  >,
  generatedAtIso: string = new Date().toISOString()
): Promise<Buffer> {
  registerPdfFonts();
  const policy = policyFor(bundle.effectivePlan);
  const safeProfile: BusinessProfile = policy.logoOnExport
    ? bundle.profile
    : { ...bundle.profile, logoBase64: '' };

  return renderToBuffer(
    <StatementDocument
      profile={safeProfile}
      client={bundle.client}
      openInvoices={bundle.openInvoices}
      openBalanceByCurrency={bundle.openBalanceByCurrency}
      generatedAtIso={generatedAtIso}
      watermark={policy.watermark}
      showLogo={policy.logoOnExport}
    />
  );
}
