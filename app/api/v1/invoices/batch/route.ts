import { randomUUID } from 'node:crypto';
import { and, asc, count, eq, inArray, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';
import { formatCurrency, formatDate, getInvoiceCurrency } from '../../../../../lib/calculations';
import { serializeInvoicesCsvByFormat, type CsvExportFormat } from '../../../../../lib/csvExport';
import { getEntitlements } from '../../../../../lib/entitlements';
import { policyFor, renderInvoicePdf } from '../../../../../lib/pdf/render';
import { sanitizeAttachmentFileName } from '../../../../../lib/server/attachments';
import { writeAuditLog } from '../../../../../lib/server/audit';
import { ensureDbReady, type DbOrTx } from '../../../../../lib/server/db';
import { withOrgScope } from '../../../../../lib/server/db/orgScope';
import * as schema from '../../../../../lib/server/db/schema';
import { countEmailsSentToday, getDailyEmailLimit } from '../../../../../lib/server/delivery';
import {
  sendInvoiceEmail,
  type InvoiceEmailAttachment,
  type InvoiceEmailAttachmentLink,
} from '../../../../../lib/server/email';
import {
  ApiError,
  assertSameOrigin,
  handleApiError,
  jsonNoStore,
  parseJsonBody,
  resolveAppOrigin,
} from '../../../../../lib/server/http';
import { utcMonth } from '../../../../../lib/server/monthlyQuota';
import {
  computeNetPayableMu,
  recomputeInvoiceSettlement,
  sumInvoiceSettledAmounts,
} from '../../../../../lib/server/payments';
import { assertPermission } from '../../../../../lib/server/permissions';
import { enforceRateLimit } from '../../../../../lib/server/rateLimit';
import { safeFileName } from '../../../../../lib/server/renderRequest';
import { sanitizeSafeUrl } from '../../../../../lib/server/schemas';
import {
  applyIssuerSnapshot,
  serializeInvoice,
  serializeProfile,
} from '../../../../../lib/server/serializers';
import { requireOrgContext } from '../../../../../lib/server/session';
import { getObjectStorage } from '../../../../../lib/server/storage';
import {
  createStoreZip,
  sanitizeZipEntryName,
  type ZipEntryInput,
} from '../../../../../lib/server/zipWriter';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { isValidIsoDate } from '../../../../../lib/server/arAutomation';
const MAX_BATCH_SIZE = 100;
const MAX_EMAIL_ATTACHMENTS_BYTES = 10 * 1024 * 1024;
const MAX_ZIP_ATTACHMENTS_BYTES = 25 * 1024 * 1024;

const BatchActionSchema = z.object({
  action: z.enum(['mark_paid', 'send', 'export_zip', 'snooze_reminders']),
  invoiceIds: z
    .array(z.string().uuid('Each invoiceId must be a valid UUID.'))
    .min(1, 'Select at least one invoice.')
    .max(MAX_BATCH_SIZE, `Batch actions support up to ${MAX_BATCH_SIZE} invoices at once.`),
  snoozeUntil: z
    .union([
      z.literal(''),
      z.string().refine(isValidIsoDate, 'snoozeUntil must be a valid YYYY-MM-DD calendar date.'),
    ])
    .nullable()
    .optional(),
  csvFormat: z.enum(['standard', 'qbo', 'xero']).optional().default('standard'),
});

async function hasLedgerRows(
  tx: DbOrTx,
  organizationId: string,
  invoiceId: string
): Promise<boolean> {
  const [payRow] = await tx
    .select({ total: count() })
    .from(schema.payments)
    .where(
      and(
        eq(schema.payments.organizationId, organizationId),
        eq(schema.payments.invoiceId, invoiceId)
      )
    );
  if (Number(payRow?.total ?? 0) > 0) return true;

  const [cnRow] = await tx
    .select({ total: count() })
    .from(schema.creditNotes)
    .where(
      and(
        eq(schema.creditNotes.organizationId, organizationId),
        eq(schema.creditNotes.invoiceId, invoiceId)
      )
    );
  return Number(cnRow?.total ?? 0) > 0;
}

export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const ctx = await requireOrgContext(req);
    await enforceRateLimit({
      key: `batch-invoices:${ctx.organization.id}`,
      limit: 20,
      windowSeconds: 60,
      req,
    });

    const input = await parseJsonBody(req, BatchActionSchema, 64_000);
    const uniqueIds = [...new Set(input.invoiceIds)];
    const db = await ensureDbReady();

    // =========================================================================
    // 1. BATCH MARK PAID
    // =========================================================================
    if (input.action === 'mark_paid') {
      assertPermission(ctx, 'invoice:privileged_state');

      const succeeded: string[] = [];
      const skipped: Array<{ id: string; reason: string }> = [];

      await db.transaction(async (tx) => {
        const scoped = withOrgScope(ctx.organization.id, tx);
        const rows = await tx
          .select()
          .from(schema.invoices)
          .where(
            scoped.whereOrg(
              schema.invoices,
              inArray(schema.invoices.id, uniqueIds)
            )
          )
          .for('update');

        const byId = new Map(rows.map((r) => [r.id, r]));
        const now = new Date();

        for (const id of uniqueIds) {
          const existing = byId.get(id);
          if (!existing) {
            skipped.push({ id, reason: 'not_found' });
            continue;
          }
          if (existing.voidedAt || existing.status === 'Cancelled') {
            skipped.push({ id, reason: 'voided_or_cancelled' });
            continue;
          }
          if (existing.status === 'Paid' && existing.balanceDueMu <= 0) {
            skipped.push({ id, reason: 'already_paid' });
            continue;
          }

          const docType = existing.issuerSnapshot?.documentType ?? 'invoice';
          if (docType === 'quote' || docType === 'estimate') {
            skipped.push({ id, reason: 'not_billable_document' });
            continue;
          }

          const currencyCode = existing.currencyCode.trim() || 'USD';
          const netPayableMu = computeNetPayableMu(
            existing.grandTotalMu,
            existing.withholdingRateBps
          );
          const ledgerExists = await hasLedgerRows(tx, ctx.organization.id, id);

          let finalStatus: typeof schema.invoices.$inferSelect.status = 'Paid';
          let finalAmountPaidMu = netPayableMu;
          let finalBalanceDueMu = 0;

          if (ledgerExists) {
            const settled = await sumInvoiceSettledAmounts(tx, ctx.organization.id, id);
            if (settled.totalSettledMu < netPayableMu) {
              await tx.insert(schema.payments).values({
                organizationId: ctx.organization.id,
                direction: 'inbound',
                invoiceId: id,
                provider: 'manual',
                providerPaymentId: null,
                idempotencyKey: `batch_mark_paid:${id}:${randomUUID()}`,
                amountMu: netPayableMu - settled.totalSettledMu,
                refundedMu: 0,
                currencyCode,
                method: 'other',
                reference: 'Batch Marked Paid',
                status: 'succeeded',
                evidenceType: 'manual_recorded',
                recordedByUserId: ctx.user.id,
                notes: 'Marked paid via batch action.',
                paidAt: now,
              });
            }
            const recomputed = await recomputeInvoiceSettlement(tx, ctx.organization.id, id);
            if (recomputed) {
              finalStatus = recomputed.invoice.status;
              finalAmountPaidMu = recomputed.invoice.amountPaidMu;
              finalBalanceDueMu = recomputed.invoice.balanceDueMu;
            }
          } else {
            await tx
              .update(schema.invoices)
              .set({
                status: 'Paid',
                amountPaidMu: netPayableMu,
                balanceDueMu: 0,
                updatedAt: now,
              })
              .where(
                scoped.whereOrg(
                  schema.invoices,
                  eq(schema.invoices.id, id),
                  isNull(schema.invoices.voidedAt)
                )
              );
          }

          await writeAuditLog(
            {
              organizationId: ctx.organization.id,
              actorUserId: ctx.user.id,
              actorType: 'user',
              actorRole: ctx.role,
              action: 'invoice.batch_marked_paid',
              entityType: 'invoice',
              entityId: id,
              diff: {
                invoiceNumber: existing.invoiceNumber,
                previousStatus: existing.status,
                nextStatus: finalStatus,
                previousAmountPaidMu: existing.amountPaidMu,
                nextAmountPaidMu: finalAmountPaidMu,
                nextBalanceDueMu: finalBalanceDueMu,
              },
              req,
            },
            tx
          );
          succeeded.push(id);
        }
      });

      return jsonNoStore({
        ok: true,
        action: 'mark_paid',
        succeeded,
        skipped,
      });
    }

    // =========================================================================
    // 2. BATCH SNOOZE REMINDERS (ACH / bank clearing pause)
    // =========================================================================
    if (input.action === 'snooze_reminders') {
      assertPermission(ctx, 'invoice:write_draft');

      const snoozeDate =
        input.snoozeUntil && input.snoozeUntil.trim() ? input.snoozeUntil.trim() : null;
      const succeeded: string[] = [];
      const skipped: Array<{ id: string; reason: string }> = [];

      await db.transaction(async (tx) => {
        const scoped = withOrgScope(ctx.organization.id, tx);
        const rows = await tx
          .select()
          .from(schema.invoices)
          .where(
            scoped.whereOrg(schema.invoices, inArray(schema.invoices.id, uniqueIds))
          )
          .for('update');
        const byId = new Map(rows.map((r) => [r.id, r]));
        const now = new Date();

        for (const id of uniqueIds) {
          const existing = byId.get(id);
          if (!existing) {
            skipped.push({ id, reason: 'not_found' });
            continue;
          }
          if (existing.voidedAt || existing.status === 'Cancelled') {
            skipped.push({ id, reason: 'voided_or_cancelled' });
            continue;
          }

          await tx
            .update(schema.invoices)
            .set({
              reminderSnoozedUntil: snoozeDate,
              updatedAt: now,
            })
            .where(scoped.whereOrg(schema.invoices, eq(schema.invoices.id, id)));

          await writeAuditLog(
            {
              organizationId: ctx.organization.id,
              actorUserId: ctx.user.id,
              actorType: 'user',
              actorRole: ctx.role,
              action: 'invoice.reminder_snoozed',
              entityType: 'invoice',
              entityId: id,
              diff: {
                invoiceNumber: existing.invoiceNumber,
                previousSnoozedUntil: existing.reminderSnoozedUntil ?? null,
                nextSnoozedUntil: snoozeDate,
                batch: true,
              },
              req,
            },
            tx
          );
          succeeded.push(id);
        }
      });

      return jsonNoStore({
        ok: true,
        action: 'snooze_reminders',
        snoozeUntil: snoozeDate,
        succeeded,
        skipped,
      });
    }

    // =========================================================================
    // 3. BATCH EXPORT ZIP (Read-only — permitted for all roles with invoice:read)
    // =========================================================================
    if (input.action === 'export_zip') {
      assertPermission(ctx, 'invoice:read');

      const [invRows, profileRow] = await Promise.all([
        db
          .select()
          .from(schema.invoices)
          .where(
            ctx.scoped.whereOrg(
              schema.invoices,
              inArray(schema.invoices.id, uniqueIds)
            )
          )
          .orderBy(asc(schema.invoices.issueDate), asc(schema.invoices.createdAt)),
        ctx.scoped.getDefaultProfile(),
      ]);

      const foundIds = invRows.map((i) => i.id);
      const [lineRows, attachmentRows] = await Promise.all([
        foundIds.length > 0
          ? db
              .select()
              .from(schema.invoiceLineItems)
              .where(
                ctx.scoped.whereOrg(
                  schema.invoiceLineItems,
                  inArray(schema.invoiceLineItems.invoiceId, foundIds)
                )
              )
              .orderBy(asc(schema.invoiceLineItems.position))
          : Promise.resolve([]),
        foundIds.length > 0
          ? db
              .select()
              .from(schema.invoiceAttachments)
              .where(
                ctx.scoped.whereOrg(
                  schema.invoiceAttachments,
                  inArray(schema.invoiceAttachments.invoiceId, foundIds)
                )
              )
              .orderBy(asc(schema.invoiceAttachments.createdAt))
          : Promise.resolve([]),
      ]);

      const linesByInv = new Map<string, Array<typeof schema.invoiceLineItems.$inferSelect>>();
      for (const li of lineRows) {
        const list = linesByInv.get(li.invoiceId) ?? [];
        list.push(li);
        linesByInv.set(li.invoiceId, list);
      }

      const baseProfile = serializeProfile(profileRow);
      const entitlements = getEntitlements(ctx.effectivePlan);
      const storage = getObjectStorage();

      if (entitlements.logoOnExport && profileRow?.logoStorageKey) {
        try {
          const logoObj = await storage.get(profileRow.logoStorageKey);
          if (logoObj) {
            baseProfile.logoBase64 = `data:image/png;base64,${logoObj.body.toString('base64')}`;
          }
        } catch {
          // non-fatal
        }
      }

      const renderPolicy = policyFor(ctx.effectivePlan);
      const serialized = invRows.map((row) =>
        serializeInvoice(row, linesByInv.get(row.id) ?? [])
      );
      const invNumById = new Map(invRows.map((r) => [r.id, r.invoiceNumber]));
      const zipEntries: ZipEntryInput[] = [];

      for (let i = 0; i < invRows.length; i += 1) {
        const row = invRows[i];
        const inv = serialized[i];
        const effectiveProfile = applyIssuerSnapshot(baseProfile, row.issuerSnapshot);
        const pdfBuf = await renderInvoicePdf(inv, effectiveProfile, renderPolicy);
        zipEntries.push({
          name: `invoices/${safeFileName(inv.invoiceNumber)}`,
          data: pdfBuf,
        });
      }

      let totalAttBytes = 0;
      for (const att of attachmentRows) {
        if (totalAttBytes + att.sizeBytes > MAX_ZIP_ATTACHMENTS_BYTES) continue;
        try {
          const stored = await storage.get(att.storageKey);
          if (!stored) continue;
          if (totalAttBytes + stored.body.byteLength > MAX_ZIP_ATTACHMENTS_BYTES) {
            continue;
          }
          totalAttBytes += stored.body.byteLength;
          const invNum = sanitizeZipEntryName(invNumById.get(att.invoiceId) || att.invoiceId);
          zipEntries.push({
            name: `attachments/${invNum}/${sanitizeZipEntryName(att.fileName)}`,
            data: stored.body,
          });
        } catch {
          // skip unreadable attachment
        }
      }

      const csvFormat: CsvExportFormat = input.csvFormat;
      zipEntries.push({
        name: `ledgers/selected-invoices-${csvFormat}.csv`,
        data: serializeInvoicesCsvByFormat(serialized, csvFormat, baseProfile),
      });

      const zipBuf = createStoreZip(zipEntries);

      await writeAuditLog({
        organizationId: ctx.organization.id,
        actorUserId: ctx.user.id,
        actorType: 'user',
        actorRole: ctx.role,
        action: 'invoice.batch_exported_zip',
        entityType: 'organization',
        entityId: ctx.organization.id,
        diff: {
          requestedCount: uniqueIds.length,
          exportedCount: invRows.length,
          csvFormat,
        },
        req,
      });

      return new Response(new Uint8Array(zipBuf), {
        status: 200,
        headers: {
          'Content-Type': 'application/zip',
          'Content-Disposition': `attachment; filename="freeinvoice-batch-${invRows.length}-invoices.zip"`,
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff',
        },
      });
    }

    // =========================================================================
    // 4. BATCH SEND EMAIL
    // =========================================================================
    assertPermission(ctx, 'invoice:send');

    const entitlements = getEntitlements(ctx.effectivePlan);
    if (!entitlements.email) {
      throw new ApiError(
        403,
        'plan_required',
        'Batch invoice emailing is included in Pro and Business plans.'
      );
    }
    if (ctx.organization.emailSendingPaused) {
      throw new ApiError(
        403,
        'sending_paused',
        ctx.organization.emailPauseReason ||
          'Email sending for this workspace is temporarily paused.'
      );
    }

    const profileRow = await ctx.scoped.getDefaultProfile();
    const businessEmail = (profileRow?.email || ctx.user.email).trim().toLowerCase();
    const replyToVerified =
      (ctx.user.emailVerified && businessEmail === ctx.user.email.trim().toLowerCase()) ||
      Boolean(profileRow?.emailVerified);

    if (!replyToVerified) {
      throw new ApiError(
        403,
        'email_unverified',
        `Please verify your business Reply-To email (${businessEmail}) before sending client invoices.`
      );
    }

    const invRows = await db
      .select()
      .from(schema.invoices)
      .where(
        ctx.scoped.whereOrg(schema.invoices, inArray(schema.invoices.id, uniqueIds))
      );
    const byId = new Map(invRows.map((r) => [r.id, r]));
    const foundIds = invRows.map((r) => r.id);

    const [lineRows, attachmentRows] = await Promise.all([
      foundIds.length > 0
        ? db
            .select()
            .from(schema.invoiceLineItems)
            .where(
              ctx.scoped.whereOrg(
                schema.invoiceLineItems,
                inArray(schema.invoiceLineItems.invoiceId, foundIds)
              )
            )
            .orderBy(asc(schema.invoiceLineItems.position))
        : Promise.resolve([]),
      foundIds.length > 0
        ? db
            .select()
            .from(schema.invoiceAttachments)
            .where(
              ctx.scoped.whereOrg(
                schema.invoiceAttachments,
                inArray(schema.invoiceAttachments.invoiceId, foundIds)
              )
            )
            .orderBy(asc(schema.invoiceAttachments.createdAt))
        : Promise.resolve([]),
    ]);

    const linesByInv = new Map<string, Array<typeof schema.invoiceLineItems.$inferSelect>>();
    for (const li of lineRows) {
      const arr = linesByInv.get(li.invoiceId) ?? [];
      arr.push(li);
      linesByInv.set(li.invoiceId, arr);
    }
    const attByInv = new Map<string, Array<typeof schema.invoiceAttachments.$inferSelect>>();
    for (const att of attachmentRows) {
      const arr = attByInv.get(att.invoiceId) ?? [];
      arr.push(att);
      attByInv.set(att.invoiceId, arr);
    }

    const baseProfile = serializeProfile(profileRow);
    const storage = getObjectStorage();
    if (entitlements.logoOnExport && profileRow?.logoStorageKey) {
      try {
        const logoObj = await storage.get(profileRow.logoStorageKey);
        if (logoObj) {
          baseProfile.logoBase64 = `data:image/png;base64,${logoObj.body.toString('base64')}`;
        }
      } catch {
        // non-fatal
      }
    }

    const now = new Date();
    const dailyLimit = getDailyEmailLimit(ctx.organization.createdAt, now);
    const appOrigin = resolveAppOrigin(req);
    const renderPolicy = policyFor(ctx.effectivePlan);
    const month = utcMonth(now);

    const succeeded: string[] = [];
    const skipped: Array<{ id: string; reason: string }> = [];
    const failed: Array<{ id: string; reason: string }> = [];

    for (const id of uniqueIds) {
      const row = byId.get(id);
      if (!row) {
        skipped.push({ id, reason: 'not_found' });
        continue;
      }
      if (row.voidedAt || row.status === 'Cancelled') {
        skipped.push({ id, reason: 'voided_or_cancelled' });
        continue;
      }
      const recipient = (row.clientSnapshot?.email || '').trim().toLowerCase();
      if (!recipient || !recipient.includes('@')) {
        skipped.push({ id, reason: 'missing_client_email' });
        continue;
      }

      // Reserve daily sending slot atomically before sending
      let deliveryId: string;
      try {
        const reserved = await db.transaction(async (tx) => {
          const lockedOrg = await withOrgScope(ctx.organization.id, tx).lockOrgForUpdate();
          if (!lockedOrg || lockedOrg.emailSendingPaused) {
            throw new ApiError(403, 'sending_paused', 'Email sending is paused.');
          }
          const sentToday = await countEmailsSentToday(ctx.organization.id, now, tx);
          if (sentToday >= dailyLimit) {
            throw new ApiError(429, 'daily_send_limit', 'Daily email sending limit reached.');
          }
          const [inserted] = await tx
            .insert(schema.invoiceDeliveries)
            .values({
              organizationId: ctx.organization.id,
              invoiceId: row.id,
              channel: 'email',
              recipient,
              providerMessageId: null,
              status: 'sent',
              note: 'Batch email send',
              createdByUserId: ctx.user.id,
              createdAt: now,
              updatedAt: now,
            })
            .returning({ id: schema.invoiceDeliveries.id });
          return inserted.id;
        });
        deliveryId = reserved;
      } catch (reserveErr) {
        failed.push({
          id,
          reason: reserveErr instanceof ApiError ? reserveErr.code : 'reservation_failed',
        });
        continue;
      }

      try {
        const inv = serializeInvoice(row, linesByInv.get(row.id) ?? []);
        const effectiveProfile = applyIssuerSnapshot(baseProfile, row.issuerSnapshot);
        const pdfBuffer = await renderInvoicePdf(inv, effectiveProfile, renderPolicy);
        const { code, symbol } = getInvoiceCurrency(inv, effectiveProfile);
        const amountDue = inv.status === 'Paid' ? 0 : Math.max(0, inv.balanceDue);
        const amountFormatted = formatCurrency(amountDue, code, symbol);
        const dueDateFormatted = inv.dueDate ? formatDate(inv.dueDate) : '';
        const hostedUrl = `${appOrigin}/i/${row.publicToken}`;
        const safePaymentLink =
          sanitizeSafeUrl(inv.paymentLink, ['https:', 'http:', 'upi:']) || undefined;

        const invAtts = attByInv.get(row.id) ?? [];
        let extraAttachments: InvoiceEmailAttachment[] = [];
        let attachmentLinks: InvoiceEmailAttachmentLink[] = [];
        if (invAtts.length > 0) {
          const expectedBytes =
            pdfBuffer.byteLength + invAtts.reduce((acc, a) => acc + Math.max(0, a.sizeBytes), 0);
          if (expectedBytes <= MAX_EMAIL_ATTACHMENTS_BYTES) {
            const loaded: InvoiceEmailAttachment[] = [];
            let actualBytes = pdfBuffer.byteLength;
            let ok = true;
            for (const att of invAtts) {
              const stored = await storage.get(att.storageKey).catch(() => null);
              if (!stored || actualBytes + stored.body.byteLength > MAX_EMAIL_ATTACHMENTS_BYTES) {
                ok = false;
                break;
              }
              actualBytes += stored.body.byteLength;
              loaded.push({
                filename: sanitizeAttachmentFileName(att.fileName),
                content: stored.body,
              });
            }
            if (ok) {
              extraAttachments = loaded;
            } else {
              attachmentLinks = invAtts.map((a) => ({
                fileName: sanitizeAttachmentFileName(a.fileName),
                url: `${appOrigin}/api/i/${encodeURIComponent(row.publicToken)}/attachments/${encodeURIComponent(a.id)}`,
                sizeBytes: a.sizeBytes,
              }));
            }
          } else {
            attachmentLinks = invAtts.map((a) => ({
              fileName: sanitizeAttachmentFileName(a.fileName),
              url: `${appOrigin}/api/i/${encodeURIComponent(row.publicToken)}/attachments/${encodeURIComponent(a.id)}`,
              sizeBytes: a.sizeBytes,
            }));
          }
        }

        const sent = await sendInvoiceEmail({
          to: recipient,
          replyTo: businessEmail,
          businessName: effectiveProfile.name || ctx.organization.name || 'FreeInvoice User',
          invoiceNumber: inv.invoiceNumber,
          amountFormatted,
          dueDateFormatted,
          hostedUrl,
          paymentLink: safePaymentLink,
          pdfFilename: safeFileName(inv.invoiceNumber),
          pdfBuffer,
          extraAttachments,
          attachmentLinks,
        });

        await db.transaction(async (tx) => {
          await tx
            .update(schema.invoiceDeliveries)
            .set({ providerMessageId: sent.id, updatedAt: new Date() })
            .where(eq(schema.invoiceDeliveries.id, deliveryId));

          await tx
            .update(schema.invoices)
            .set({
              ...(row.status === 'Draft' ? { status: 'Sent' as const } : {}),
              sentAt: now,
              updatedAt: now,
            })
            .where(
              and(
                eq(schema.invoices.id, row.id),
                eq(schema.invoices.organizationId, ctx.organization.id)
              )
            );

          await tx
            .insert(schema.usageMonthly)
            .values({
              organizationId: ctx.organization.id,
              month,
              pdfExportsCount: 0,
              emailsSentCount: 1,
              updatedAt: now,
            })
            .onConflictDoUpdate({
              target: [schema.usageMonthly.organizationId, schema.usageMonthly.month],
              set: {
                emailsSentCount: sql`${schema.usageMonthly.emailsSentCount} + 1`,
                updatedAt: now,
              },
            });

          await writeAuditLog(
            {
              organizationId: ctx.organization.id,
              actorUserId: ctx.user.id,
              actorType: 'user',
              actorRole: ctx.role,
              action: 'invoice.batch_sent_email',
              entityType: 'invoice',
              entityId: row.id,
              diff: {
                invoiceNumber: row.invoiceNumber,
                previousStatus: row.status,
                nextStatus: row.status === 'Draft' ? 'Sent' : row.status,
              },
              req,
            },
            tx
          );
        });

        succeeded.push(id);
      } catch {
        await db
          .delete(schema.invoiceDeliveries)
          .where(eq(schema.invoiceDeliveries.id, deliveryId))
          .catch(() => {});
        failed.push({ id, reason: 'send_failed' });
      }
    }

    return jsonNoStore({
      ok: true,
      action: 'send',
      succeeded,
      skipped,
      failed,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
