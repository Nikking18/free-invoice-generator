import { z } from 'zod';
import { getPaymentProvider } from '../../../../../lib/adapters/paymentProvider';
import { loadPublicInvoiceByToken } from '../../../../../lib/server/delivery';
import {
  ApiError,
  handleApiError,
  jsonNoStore,
  resolveAppOrigin,
} from '../../../../../lib/server/http';
import { toMinorUnits } from '../../../../../lib/server/money';
import { enforceRateLimit, ipRateLimitIdentifier } from '../../../../../lib/server/rateLimit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ token: string }> };

const PublicCheckoutSchema = z.object({
  provider: z.enum(['stripe_connect', 'byo_link']).optional(),
  payDeposit: z.boolean().optional().default(false),
});

export async function POST(req: Request, context: RouteContext) {
  try {
    await enforceRateLimit({
      key: `pubchk:${ipRateLimitIdentifier(req)}`,
      limit: 30,
      windowSeconds: 60,
      req,
    });

    const { token } = await context.params;
    const bundle = await loadPublicInvoiceByToken(token);
    if (!bundle) {
      throw new ApiError(404, 'not_found', 'Invoice not found.');
    }

    if (bundle.invoice.voidedAt || bundle.invoice.status === 'Cancelled') {
      throw new ApiError(409, 'already_voided', 'This invoice has been voided.');
    }

    if (
      bundle.invoice.documentType === 'estimate' ||
      bundle.invoice.documentType === 'quote'
    ) {
      throw new ApiError(
        409,
        'conflict',
        'Estimates and quotes must be converted to an invoice before online payment.'
      );
    }

    if (bundle.invoice.status === 'Paid') {
      throw new ApiError(409, 'conflict', 'This invoice is already paid in full.');
    }

    const rawBody = await req.text();
    let input: z.infer<typeof PublicCheckoutSchema>;
    if (!rawBody.trim()) {
      input = { payDeposit: false };
    } else {
      let json: unknown;
      try {
        json = JSON.parse(rawBody);
      } catch {
        throw new ApiError(400, 'validation_error', 'Request body must be valid JSON.');
      }
      input = PublicCheckoutSchema.parse(json);
    }

    const currencyCode = (
      bundle.invoice.currencyCode ||
      bundle.profile.defaultCurrency ||
      'USD'
    )
      .trim()
      .toUpperCase();
    const balanceDueMu = toMinorUnits(
      Math.max(0, bundle.invoice.balanceDue),
      currencyCode
    );
    if (balanceDueMu <= 0) {
      throw new ApiError(409, 'conflict', 'No balance is due on this invoice.');
    }

    let payAmountMu = balanceDueMu;
    if (
      input.payDeposit &&
      typeof bundle.invoice.depositRequired === 'number' &&
      bundle.invoice.depositRequired > 0
    ) {
      const depositMu = toMinorUnits(bundle.invoice.depositRequired, currencyCode);
      const paidMu = toMinorUnits(
        Math.max(0, bundle.invoice.amountPaid || 0),
        currencyCode
      );
      const remainingDepositMu = Math.max(0, depositMu - paidMu);
      if (remainingDepositMu > 0) {
        payAmountMu = Math.min(balanceDueMu, remainingDepositMu);
      }
    }

    const stripeProvider = getPaymentProvider('stripe_connect');
    const canUseStripe =
      bundle.onlinePayEnabled &&
      Boolean(bundle.stripeConnectAccountId) &&
      stripeProvider.isConfigured();

    if (input.provider !== 'byo_link' && canUseStripe) {
      const origin = resolveAppOrigin(req);
      const encodedToken = encodeURIComponent(token);
      const session = await stripeProvider.createCheckoutSession({
        invoiceId: bundle.invoice.id,
        invoiceIds: [bundle.invoice.id],
        invoiceNumber: bundle.invoice.invoiceNumber,
        amountMu: payAmountMu,
        currencyCode,
        customerEmail: bundle.invoice.clientEmail?.trim() || undefined,
        successUrl: `${origin}/i/${encodedToken}?pay=success`,
        cancelUrl: `${origin}/i/${encodedToken}?pay=cancel`,
        connectedAccountId: bundle.stripeConnectAccountId!,
        organizationId: bundle.organizationId,
      });
      return jsonNoStore(session);
    }

    if (input.provider === 'stripe_connect') {
      throw new ApiError(
        503,
        'billing_unavailable',
        'Online card & ACH checkout is not available for this invoice.'
      );
    }

    if (bundle.invoice.paymentLink?.trim()) {
      const byoProvider = getPaymentProvider('byo_link');
      const session = await byoProvider.createCheckoutSession({
        invoiceId: bundle.invoice.id,
        invoiceNumber: bundle.invoice.invoiceNumber,
        amountMu: payAmountMu,
        currencyCode,
        paymentLink: bundle.invoice.paymentLink,
      });
      return jsonNoStore(session);
    }

    return jsonNoStore(
      {
        error: 'no_payment_method',
        message: 'No online payment method is configured for this invoice.',
      },
      400
    );
  } catch (err) {
    return handleApiError(err);
  }
}
