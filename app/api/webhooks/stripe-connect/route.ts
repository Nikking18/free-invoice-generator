import { and, asc, eq, inArray } from 'drizzle-orm';
import {
  getPaymentProvider,
  type VerifiedPaymentWebhookEvent,
} from '../../../../lib/adapters/paymentProvider';
import { writeAuditLog } from '../../../../lib/server/audit';
import { ensureDbReady } from '../../../../lib/server/db';
import * as schema from '../../../../lib/server/db/schema';
import { ApiError, isUuid, jsonNoStore, resolveAppOrigin } from '../../../../lib/server/http';
import {
  computeNetPayableMu,
  ensureLegacyPaymentBackfill,
  recomputeInvoiceSettlement,
  sumInvoiceSettledAmounts,
} from '../../../../lib/server/payments';
import { dispatchPaymentReceiptEmail } from '../../../../lib/server/receipts';
import {
  claimWebhookEvent,
  finalizeWebhookEvent,
} from '../../../../lib/server/webhooks';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function resolveVerifiedConnectOrg(
  db: Awaited<ReturnType<typeof ensureDbReady>>,
  event: VerifiedPaymentWebhookEvent
): Promise<typeof schema.organization.$inferSelect | null> {
  const connectedAccountId = event.connectedAccountId?.trim() || null;
  if (!connectedAccountId) {
    return null;
  }

  if (event.organizationId) {
    const [org] = await db
      .select()
      .from(schema.organization)
      .where(eq(schema.organization.id, event.organizationId))
      .limit(1);
    if (!org || org.stripeConnectAccountId?.trim() !== connectedAccountId) {
      return null;
    }
    return org;
  }

  const [org] = await db
    .select()
    .from(schema.organization)
    .where(eq(schema.organization.stripeConnectAccountId, connectedAccountId))
    .limit(1);
  return org ?? null;
}

export async function POST(req: Request) {
  let rawBody: string;
  try {
    rawBody = await req.text();
  } catch {
    return jsonNoStore({ error: 'invalid_body' }, 400);
  }

  const provider = getPaymentProvider('stripe_connect');
  if (!provider.isConfigured()) {
    return jsonNoStore(
      { error: 'billing_unavailable', message: 'Stripe Connect is not configured.' },
      503
    );
  }

  let event: VerifiedPaymentWebhookEvent;
  try {
    event = await provider.verifyWebhook(rawBody, req.headers);
  } catch (err) {
    if (err instanceof ApiError) {
      return jsonNoStore({ error: err.code, message: err.message }, err.status);
    }
    return jsonNoStore({ error: 'invalid_signature' }, 400);
  }

  const db = await ensureDbReady();
  const now = new Date();

  const claim = await claimWebhookEvent(
    {
      provider: 'stripe_connect',
      providerEventId: event.providerEventId,
      eventType: event.eventType,
      organizationId: event.organizationId ?? null,
      signatureValid: true,
      payloadSummary: {
        eventType: event.eventType,
        connectedAccountId: event.connectedAccountId ?? null,
        invoiceId: event.invoiceId ?? null,
        amountMu: event.amountMu ?? null,
        currencyCode: event.currencyCode ?? null,
        paymentStatus: event.paymentStatus ?? null,
      },
      now,
    },
    db
  );

  if (!claim.claimed) {
    return jsonNoStore({ received: true, duplicate: true, status: 'ignored_dup' });
  }

  try {
    // 1. Account onboarding status sync (`account.updated`)
    if (event.eventType === 'account.updated') {
      const accountUpdate = event.accountUpdated;
      const targetAccountId = accountUpdate?.accountId || event.connectedAccountId;
      if (!targetAccountId) {
        await finalizeWebhookEvent(
          claim.event.id,
          'failed',
          { lastError: 'missing_connected_account', processedAt: now },
          db
        );
        return jsonNoStore({ error: 'missing_connected_account' }, 400);
      }
      if (event.connectedAccountId && event.connectedAccountId !== targetAccountId) {
        await finalizeWebhookEvent(
          claim.event.id,
          'failed',
          { lastError: 'account_mismatch', processedAt: now },
          db
        );
        return jsonNoStore({ error: 'account_mismatch' }, 400);
      }

      const [org] = await db
        .select()
        .from(schema.organization)
        .where(eq(schema.organization.stripeConnectAccountId, targetAccountId))
        .limit(1);

      if (!org) {
        await finalizeWebhookEvent(
          claim.event.id,
          'processed',
          { processedAt: now },
          db
        );
        return jsonNoStore({ received: true, matched: false });
      }

      await db.transaction(async (tx) => {
        await tx
          .update(schema.organization)
          .set({
            stripeConnectChargesEnabled: Boolean(accountUpdate?.chargesEnabled),
            stripeConnectPayoutsEnabled: Boolean(accountUpdate?.payoutsEnabled),
            stripeConnectDetailsSubmitted: Boolean(accountUpdate?.detailsSubmitted),
            updatedAt: now,
          })
          .where(eq(schema.organization.id, org.id));

        await writeAuditLog(
          {
            organizationId: org.id,
            actorType: 'webhook',
            action: 'stripe_connect.account_updated',
            entityType: 'organization',
            entityId: org.id,
            diff: {
              accountId: targetAccountId,
              chargesEnabled: Boolean(accountUpdate?.chargesEnabled),
              payoutsEnabled: Boolean(accountUpdate?.payoutsEnabled),
              detailsSubmitted: Boolean(accountUpdate?.detailsSubmitted),
            },
            req,
          },
          tx
        );

        await finalizeWebhookEvent(
          claim.event.id,
          'processed',
          { organizationId: org.id, processedAt: now },
          tx
        );
      });

      return jsonNoStore({ received: true, updated: true });
    }

    // All payment/checkout/charge events MUST carry verified event.account matching org.stripeConnectAccountId
    const org = await resolveVerifiedConnectOrg(db, event);
    if (!org) {
      await finalizeWebhookEvent(
        claim.event.id,
        'failed',
        { lastError: 'connected_account_mismatch', processedAt: now },
        db
      );
      return jsonNoStore(
        { error: 'validation_error', message: 'Connected account verification failed.' },
        400
      );
    }

    // 2. Async ACH pending guard on checkout.session.completed
    if (
      event.eventType === 'checkout.session.completed' &&
      event.paymentStatus !== 'paid'
    ) {
      await db.transaction(async (tx) => {
        await writeAuditLog(
          {
            organizationId: org.id,
            actorType: 'webhook',
            action: 'payment.async_pending',
            entityType: 'organization',
            entityId: org.id,
            diff: {
              providerEventId: event.providerEventId,
              providerPaymentId: event.providerPaymentId,
              invoiceIds: event.invoiceIds ?? [],
              paymentStatus: event.paymentStatus ?? null,
            },
            req,
          },
          tx
        );
        await finalizeWebhookEvent(
          claim.event.id,
          'processed',
          { organizationId: org.id, processedAt: now },
          tx
        );
      });
      return jsonNoStore({ received: true, pending: true });
    }

    // 3. Async ACH failure
    if (event.eventType === 'checkout.session.async_payment_failed') {
      await db.transaction(async (tx) => {
        await writeAuditLog(
          {
            organizationId: org.id,
            actorType: 'webhook',
            action: 'payment.async_failed',
            entityType: 'organization',
            entityId: org.id,
            diff: {
              providerEventId: event.providerEventId,
              providerPaymentId: event.providerPaymentId,
              invoiceIds: event.invoiceIds ?? [],
            },
            req,
          },
          tx
        );
        await finalizeWebhookEvent(
          claim.event.id,
          'processed',
          { organizationId: org.id, processedAt: now },
          tx
        );
      });
      return jsonNoStore({ received: true, failed: true });
    }

    // 4. Paid settlement (checkout.session.completed w/ paid OR async_payment_succeeded)
    if (
      event.eventType === 'checkout.session.completed' ||
      event.eventType === 'checkout.session.async_payment_succeeded'
    ) {
      const sortedInvoiceIds = Array.from(
        new Set(
          (event.invoiceIds && event.invoiceIds.length > 0
            ? event.invoiceIds
            : event.invoiceId
              ? [event.invoiceId]
              : []
          ).filter((id) => isUuid(id))
        )
      ).sort();

      if (
        sortedInvoiceIds.length === 0 ||
        event.amountMu === null ||
        event.amountMu <= 0 ||
        !event.currencyCode
      ) {
        await finalizeWebhookEvent(
          claim.event.id,
          'failed',
          { lastError: 'invalid_settlement_payload', processedAt: now },
          db
        );
        return jsonNoStore({ error: 'validation_error', message: 'Invalid payment payload.' }, 400);
      }

      const settledAmountMu = event.amountMu;
      const eventCurrency = event.currencyCode.trim().toUpperCase();

      const insertedRecords = await db.transaction(async (tx) => {
        // Lock all target invoices FOR UPDATE in ascending UUID order (deadlock-free)
        const lockedInvoices = await tx
          .select()
          .from(schema.invoices)
          .where(
            and(
              eq(schema.invoices.organizationId, org.id),
              inArray(schema.invoices.id, sortedInvoiceIds)
            )
          )
          .orderBy(asc(schema.invoices.id))
          .for('update');

        if (lockedInvoices.length !== sortedInvoiceIds.length) {
          throw new ApiError(400, 'validation_error', 'One or more target invoices were not found.');
        }

        const openInvoices = lockedInvoices.filter(
          (inv) => !inv.voidedAt && inv.status !== 'Cancelled'
        );

        for (const inv of openInvoices) {
          const invCurrency = inv.currencyCode.trim().toUpperCase() || 'USD';
          if (invCurrency !== eventCurrency) {
            throw new ApiError(
              400,
              'validation_error',
              `Currency mismatch for invoice ${inv.invoiceNumber}.`
            );
          }
        }

        let remainingCents = settledAmountMu;
        const created: Array<{
          payment: typeof schema.payments.$inferSelect;
          invoice: typeof schema.invoices.$inferSelect;
        }> = [];

        for (const inv of openInvoices) {
          if (remainingCents <= 0) break;

          await ensureLegacyPaymentBackfill(tx, inv);
          const settledBefore = await sumInvoiceSettledAmounts(tx, org.id, inv.id);
          const netPayableMu = computeNetPayableMu(
            inv.grandTotalMu,
            inv.withholdingRateBps
          );
          const remainingInvDueMu = Math.max(
            0,
            netPayableMu - settledBefore.totalSettledMu
          );
          const allocMu = Math.min(remainingCents, remainingInvDueMu);

          if (allocMu <= 0) continue;

          const [paymentRow] = await tx
            .insert(schema.payments)
            .values({
              organizationId: org.id,
              direction: 'inbound',
              invoiceId: inv.id,
              provider: 'stripe_connect',
              providerPaymentId: event.providerPaymentId,
              idempotencyKey: `stripe_connect:${event.providerEventId}:${inv.id}`,
              amountMu: allocMu,
              refundedMu: 0,
              currencyCode: inv.currencyCode.trim() || eventCurrency,
              method: event.paymentMethodType === 'ach' ? 'ach' : 'card',
              reference: event.providerPaymentId || event.providerEventId,
              status: 'succeeded',
              evidenceType: 'webhook_verified',
              paidAt: now,
            })
            .returning();

          const recomputed = await recomputeInvoiceSettlement(tx, org.id, inv.id);
          const updatedInvoice = recomputed?.invoice ?? inv;

          await writeAuditLog(
            {
              organizationId: org.id,
              actorType: 'webhook',
              action: 'payment.webhook_settled',
              entityType: 'payment',
              entityId: paymentRow.id,
              diff: {
                providerEventId: event.providerEventId,
                providerPaymentId: event.providerPaymentId,
                invoiceId: inv.id,
                invoiceNumber: inv.invoiceNumber,
                amountMu: allocMu,
                currencyCode: eventCurrency,
                method: paymentRow.method,
                nextStatus: updatedInvoice.status,
                nextBalanceDueMu: updatedInvoice.balanceDueMu,
              },
              req,
            },
            tx
          );

          created.push({ payment: paymentRow, invoice: updatedInvoice });
          remainingCents -= allocMu;
        }

        if (remainingCents > 0) {
          await writeAuditLog(
            {
              organizationId: org.id,
              actorType: 'webhook',
              action: 'payment.overpayment_unallocated',
              entityType: 'organization',
              entityId: org.id,
              diff: {
                providerEventId: event.providerEventId,
                providerPaymentId: event.providerPaymentId,
                unallocatedMu: remainingCents,
                invoiceIds: sortedInvoiceIds,
              },
              req,
            },
            tx
          );
        }

        await finalizeWebhookEvent(
          claim.event.id,
          'processed',
          { organizationId: org.id, processedAt: now },
          tx
        );

        return created;
      });

      // Post-commit: send R3.3 auto-emailed payment receipt for each newly inserted payment
      const origin = resolveAppOrigin(req);
      for (const item of insertedRecords) {
        try {
          await dispatchPaymentReceiptEmail({
            organizationId: org.id,
            invoiceId: item.invoice.id,
            paymentId: item.payment.id,
            origin,
            req,
            organization: org,
            invoice: item.invoice,
            payment: item.payment,
            db,
          });
        } catch (receiptErr) {
          console.error('[stripe-connect] post-commit receipt error:', receiptErr);
        }
      }

      return jsonNoStore({
        received: true,
        settledCount: insertedRecords.length,
      });
    }

    // 5. Refunds (`charge.refunded`)
    if (event.eventType === 'charge.refunded' && event.providerPaymentId) {
      const providerPaymentId = event.providerPaymentId;
      await db.transaction(async (tx) => {
        const paymentRows = await tx
          .select()
          .from(schema.payments)
          .where(
            and(
              eq(schema.payments.organizationId, org.id),
              eq(schema.payments.provider, 'stripe_connect'),
              eq(schema.payments.providerPaymentId, providerPaymentId)
            )
          )
          .orderBy(asc(schema.payments.invoiceId))
          .for('update');

        if (paymentRows.length > 0) {
          const totalPaymentMu = paymentRows.reduce((s, p) => s + p.amountMu, 0);
          let remainingRefundMu = Math.max(
            0,
            event.refundAmountMu ?? totalPaymentMu
          );
          const touchedInvoiceIds = new Set<string>();

          for (const row of paymentRows) {
            const rowRefundedMu = Math.min(row.amountMu, remainingRefundMu);
            remainingRefundMu -= rowRefundedMu;
            const nextStatus =
              rowRefundedMu >= row.amountMu ? ('refunded' as const) : ('succeeded' as const);

            await tx
              .update(schema.payments)
              .set({
                refundedMu: rowRefundedMu,
                status: nextStatus,
                updatedAt: now,
              })
              .where(eq(schema.payments.id, row.id));

            if (row.invoiceId) {
              touchedInvoiceIds.add(row.invoiceId);
            }
          }

          for (const invId of Array.from(touchedInvoiceIds).sort()) {
            await recomputeInvoiceSettlement(tx, org.id, invId);
          }

          await writeAuditLog(
            {
              organizationId: org.id,
              actorType: 'webhook',
              action: 'payment.refunded',
              entityType: 'organization',
              entityId: org.id,
              diff: {
                providerEventId: event.providerEventId,
                providerPaymentId,
                refundAmountMu: event.refundAmountMu ?? totalPaymentMu,
                affectedInvoiceIds: Array.from(touchedInvoiceIds).sort(),
              },
              req,
            },
            tx
          );
        }

        await finalizeWebhookEvent(
          claim.event.id,
          'processed',
          { organizationId: org.id, processedAt: now },
          tx
        );
      });

      return jsonNoStore({ received: true, refunded: true });
    }

    // 6. Disputes (`charge.dispute.created`)
    if (event.eventType === 'charge.dispute.created' && event.providerPaymentId) {
      const providerPaymentId = event.providerPaymentId;
      await db.transaction(async (tx) => {
        const paymentRows = await tx
          .select()
          .from(schema.payments)
          .where(
            and(
              eq(schema.payments.organizationId, org.id),
              eq(schema.payments.provider, 'stripe_connect'),
              eq(schema.payments.providerPaymentId, providerPaymentId)
            )
          )
          .orderBy(asc(schema.payments.invoiceId))
          .for('update');

        if (paymentRows.length > 0) {
          const touchedInvoiceIds = new Set<string>();
          for (const row of paymentRows) {
            await tx
              .update(schema.payments)
              .set({
                status: 'disputed',
                updatedAt: now,
              })
              .where(eq(schema.payments.id, row.id));
            if (row.invoiceId) {
              touchedInvoiceIds.add(row.invoiceId);
            }
          }

          for (const invId of Array.from(touchedInvoiceIds).sort()) {
            await recomputeInvoiceSettlement(tx, org.id, invId);
          }

          await writeAuditLog(
            {
              organizationId: org.id,
              actorType: 'webhook',
              action: 'payment.disputed',
              entityType: 'organization',
              entityId: org.id,
              diff: {
                providerEventId: event.providerEventId,
                providerPaymentId,
                amountMu: event.amountMu,
                affectedInvoiceIds: Array.from(touchedInvoiceIds).sort(),
              },
              req,
            },
            tx
          );
        }

        await finalizeWebhookEvent(
          claim.event.id,
          'processed',
          { organizationId: org.id, processedAt: now },
          tx
        );
      });

      return jsonNoStore({ received: true, disputed: true });
    }

    await finalizeWebhookEvent(
      claim.event.id,
      'processed',
      { organizationId: org.id, processedAt: now },
      db
    );
    return jsonNoStore({ received: true, ignored: true });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const isValidation = err instanceof ApiError && err.status >= 400 && err.status < 500;
    await finalizeWebhookEvent(
      claim.event.id,
      'failed',
      { lastError: msg, processedAt: now },
      db
    ).catch(() => {});

    if (isValidation) {
      return jsonNoStore({ error: err.code, message: err.message }, err.status);
    }
    console.error('[stripe-connect-webhook] processing failed:', msg);
    return jsonNoStore({ error: 'webhook_processing_error' }, 500);
  }
}
