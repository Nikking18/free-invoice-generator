import type { InvoiceStatus } from '../types';
import { ApiError } from './http';
import { computeNetPayableMu } from './payments';

/**
 * Allowed invoice lifecycle transitions for standard CRUD endpoints (POST/PUT/PATCH).
 *
 * - Transitioning to `Cancelled` is intentionally disallowed outside `POST /api/v1/invoices/[id]/void`
 *   so every cancellation captures a mandatory void reason and immutable audit trail.
 * - `Cancelled` is terminal and cannot transition to any other status.
 */
export const ALLOWED_STATUS_TRANSITIONS: Readonly<
  Record<InvoiceStatus, readonly InvoiceStatus[]>
> = {
  Draft: ['Draft', 'Sent', 'Viewed', 'Paid', 'Overdue'],
  Sent: ['Draft', 'Sent', 'Viewed', 'Paid', 'Overdue'],
  Viewed: ['Draft', 'Sent', 'Viewed', 'Paid', 'Overdue'],
  Overdue: ['Draft', 'Sent', 'Viewed', 'Paid', 'Overdue'],
  Paid: ['Draft', 'Sent', 'Viewed', 'Paid', 'Overdue'],
  Cancelled: [],
};

export interface ValidateInvoiceStatusAndPaymentInput {
  currentStatus: InvoiceStatus | null;
  requestedStatus?: InvoiceStatus;
  grandTotalMu: number;
  withholdingRateBps?: number;
  currentAmountPaidMu: number;
  requestedAmountPaidMu?: number;
  allowVoidEndpoint?: boolean;
}

export interface ValidatedInvoiceStatusAndPayment {
  status: InvoiceStatus;
  amountPaidMu: number;
  balanceDueMu: number;
}

/**
 * Validates invoice status transitions and payment/status consistency rules.
 *
 * Rules enforced outside `/void`:
 * 1. Rejects transitioning to `Cancelled` (`400 validation_error`, directing callers to Void).
 * 2. Rejects leaving `Cancelled` (terminal state).
 * 3. Allows `PATCH { status: 'Paid' }` with `amountPaid` omitted to auto-set `amountPaidMu = grandTotalMu`.
 * 4. Allows `PATCH { amountPaid: grandTotal }` with `status` omitted to auto-flip to `Paid`.
 * 5. Rejects explicit `status: 'Paid'` when `grandTotalMu > 0 && amountPaidMu < grandTotalMu`.
 * 6. Rejects explicit non-`Paid` `status` when `grandTotalMu > 0 && amountPaidMu >= grandTotalMu`.
 */
export function validateInvoiceStatusAndPayment(
  input: ValidateInvoiceStatusAndPaymentInput
): ValidatedInvoiceStatusAndPayment {
  const {
    currentStatus,
    requestedStatus,
    grandTotalMu,
    withholdingRateBps = 0,
    currentAmountPaidMu,
    requestedAmountPaidMu,
    allowVoidEndpoint = false,
  } = input;

  const payableTotalMu = computeNetPayableMu(grandTotalMu, withholdingRateBps);
  const hasExplicitStatus = requestedStatus !== undefined;
  const hasExplicitAmountPaid = requestedAmountPaidMu !== undefined;

  if (!allowVoidEndpoint) {
    if (requestedStatus === 'Cancelled' && currentStatus !== 'Cancelled') {
      throw new ApiError(
        400,
        'validation_error',
        'Invoices cannot be set to Cancelled here. Use the Void action with a reason to preserve your audit trail.'
      );
    }

    if (currentStatus === 'Cancelled' && requestedStatus !== 'Cancelled') {
      throw new ApiError(
        400,
        'validation_error',
        'Cancelled invoices are terminal and cannot be transitioned to another status.'
      );
    }

    if (
      currentStatus !== null &&
      requestedStatus !== undefined &&
      requestedStatus !== currentStatus &&
      !ALLOWED_STATUS_TRANSITIONS[currentStatus].includes(requestedStatus)
    ) {
      throw new ApiError(
        400,
        'validation_error',
        `Cannot change invoice status from "${currentStatus}" to "${requestedStatus}".`
      );
    }
  }

  let nextStatus: InvoiceStatus = requestedStatus ?? currentStatus ?? 'Draft';
  let nextAmountPaidMu = requestedAmountPaidMu ?? currentAmountPaidMu;

  // PATCH { status: 'Paid' } with amountPaid omitted auto-fills payment to the payable total.
  if (hasExplicitStatus && requestedStatus === 'Paid' && !hasExplicitAmountPaid) {
    nextAmountPaidMu = Math.max(0, payableTotalMu);
  }

  // Reject explicit Paid when recorded payment does not cover payable total or exceeds it.
  if (
    hasExplicitStatus &&
    requestedStatus === 'Paid' &&
    hasExplicitAmountPaid &&
    payableTotalMu > 0 &&
    nextAmountPaidMu < payableTotalMu
  ) {
    throw new ApiError(
      400,
      'validation_error',
      'Cannot mark an invoice as Paid when amount paid is less than the grand total.'
    );
  }

  if (
    hasExplicitStatus &&
    requestedStatus === 'Paid' &&
    hasExplicitAmountPaid &&
    nextAmountPaidMu > payableTotalMu
  ) {
    throw new ApiError(
      400,
      'validation_error',
      'Amount paid cannot exceed the net payable invoice total.'
    );
  }

  // Reject explicit non-Paid status when recorded payment covers the full payable total.
  // Applies even if amountPaid is omitted (e.g. PATCH { status: 'Draft' } on a Paid invoice).
  if (
    hasExplicitStatus &&
    requestedStatus !== 'Paid' &&
    payableTotalMu > 0 &&
    nextAmountPaidMu >= payableTotalMu
  ) {
    throw new ApiError(
      400,
      'validation_error',
      `Status cannot be "${requestedStatus}" when amount paid covers the full grand total. Set status to "Paid" or reduce amount paid.`
    );
  }

  // PATCH { amountPaid: netPayable } with status omitted auto-flips non-Cancelled invoices to Paid.
  if (
    !hasExplicitStatus &&
    hasExplicitAmountPaid &&
    nextStatus !== 'Cancelled' &&
    payableTotalMu > 0 &&
    nextAmountPaidMu >= payableTotalMu
  ) {
    nextStatus = 'Paid';
  }

  const balanceDueMu =
    nextStatus === 'Paid' || nextStatus === 'Cancelled'
      ? 0
      : Math.max(0, payableTotalMu - nextAmountPaidMu);

  return {
    status: nextStatus,
    amountPaidMu: nextAmountPaidMu,
    balanceDueMu,
  };
}
