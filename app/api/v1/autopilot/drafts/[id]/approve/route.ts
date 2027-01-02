import { and, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { calculateInvoiceTotals } from '../../../../../../../lib/calculations';
import { getEffectivePlan, getEntitlements } from '../../../../../../../lib/entitlements';
import { lintPaymentDiversion } from '../../../../../../../lib/paymentDiversionLint';
import { writeAuditLog } from '../../../../../../../lib/server/audit';
import { publishQueuedAutopilotJobToQStash } from '../../../../../../../lib/server/autopilotJobs';
import { getDb } from '../../../../../../../lib/server/db';
import { withOrgScope } from '../../../../../../../lib/server/db/orgScope';
import * as schema from '../../../../../../../lib/server/db/schema';
import {
  countEmailsSentToday,
  getDailyEmailLimit,
} from '../../../../../../../lib/server/delivery';
import {
  checkDualApprovalForSend,
  parseDualApprovalPolicy,
  resolveSourceQuoteGrandTotalMu,
} from '../../../../../../../lib/server/dualApproval';
import {
  ApiError,
  type ApiErrorCode,
  assertSameOrigin,
  handleApiError,
  jsonNoStore,
  parseUuidParam,
  readRequestTextWithLimit,
  resolveAppOrigin,
} from '../../../../../../../lib/server/http';
import {
  bpsToPercent,
  fromMinorUnits,
  milliToQuantity,
  quantityToMilli,
  toMinorUnits,
} from '../../../../../../../lib/server/money';
import { computeNetPayableMu } from '../../../../../../../lib/server/payments';
import { assertPermission } from '../../../../../../../lib/server/permissions';
import { enforceRateLimit } from '../../../../../../../lib/server/rateLimit';
import { CONTROL_CHARS_RE, SINGLE_EMAIL_RE } from '../../../../../../../lib/server/schemas';
import { generatePublicToken, serializeInvoice } from '../../../../../../../lib/server/serializers';
import { requireOrgContext } from '../../../../../../../lib/server/session';
import {
  CANCEL_BEFORE_SEND_DELAY_SECONDS,
} from '../../../../../../../lib/server/trustDial';
import { CURRENCIES, type LineItem } from '../../../../../../../lib/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function isValidIsoCalendarDate(raw: string): boolean {
  if (!ISO_DATE_RE.test(raw)) return false;
  const [y, m, d] = raw.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function normalizeSingleRecipientEmail(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed || CONTROL_CHARS_RE.test(trimmed) || !SINGLE_EMAIL_RE.test(trimmed)) {
    return null;
  }
  return trimmed;
}

const ApproveDraftSchema = z
  .object({
    queueSendWithCancelWindow: z.boolean().optional().default(false),
    recipientEmail: z
      .string()
      .trim()
      .email()
      .refine((v) => !CONTROL_CHARS_RE.test(v) && SINGLE_EMAIL_RE.test(v), 'Invalid recipient email')
      .optional(),
  })
  .optional();

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    assertSameOrigin(req);
    const ctx = await requireOrgContext(req);
    assertPermission(ctx, 'invoice:write_draft');
    if (ctx.effectivePlan !== 'pro' && ctx.effectivePlan !== 'business') {
      throw new ApiError(
        403,
        'plan_required',
        'Autopilot features require a Pro or Business plan.'
      );
    }
    await enforceRateLimit({
      key: `autopilot-draft-approve:${ctx.organization.id}`,
      limit: 30,
      windowSeconds: 60,
      req,
    });
    const { id } = await context.params;
    const draftId = parseUuidParam(id);
    const rawBody = await readRequestTextWithLimit(
      req,
      4_000,
      'Request payload is too large.'
    );
    let input: { queueSendWithCancelWindow: boolean; recipientEmail?: string } = {
      queueSendWithCancelWindow: false,
      recipientEmail: undefined,
    };
    if (rawBody.trim().length > 0) {
      let parsedJson: unknown;
      try {
        parsedJson = JSON.parse(rawBody);
      } catch {
        throw new ApiError(400, 'validation_error', 'Request body must be valid JSON.');
      }
      const parsed = ApproveDraftSchema.parse(parsedJson);
      if (parsed) input = parsed;
    }

    if (input.queueSendWithCancelWindow) {
      assertPermission(ctx, 'invoice:send');
      const entitlements = getEntitlements(ctx.effectivePlan);
      if (!entitlements.email) {
        throw new ApiError(
          403,
          'plan_required',
          'Direct invoice emailing is included in Pro and Business plans. Upgrade to send invoices with PDF attachments.'
        );
      }
      if (ctx.organization.emailSendingPaused) {
        throw new ApiError(
          403,
          'sending_paused',
          ctx.organization.emailPauseReason ||
            'Email sending is currently paused for this workspace.'
        );
      }
    }

    const db = getDb();
    const now = new Date();
    const todayIso = now.toISOString().slice(0, 10);

    if (input.queueSendWithCancelWindow) {
      const profileForGate = await ctx.scoped.getDefaultProfile();
      const businessEmail = (profileForGate?.email || ctx.user.email).trim().toLowerCase();
      let userEmailVerified = ctx.user.emailVerified;
      if (userEmailVerified === undefined) {
        const [uRow] = await db
          .select({ emailVerified: schema.user.emailVerified })
          .from(schema.user)
          .where(eq(schema.user.id, ctx.user.id))
          .limit(1);
        userEmailVerified = Boolean(uRow?.emailVerified);
      }
      const replyToVerified =
        (Boolean(userEmailVerified) &&
          businessEmail === ctx.user.email.trim().toLowerCase()) ||
        Boolean(profileForGate?.emailVerified);
      if (!replyToVerified) {
        throw new ApiError(
          403,
          'email_unverified',
          `Please verify your business Reply-To email (${businessEmail}) before sending client invoices.`,
          { email: businessEmail }
        );
      }

      const dailyLimit = getDailyEmailLimit(ctx.organization.createdAt, now);
      const sentToday = await countEmailsSentToday(ctx.organization.id, now);
      if (sentToday >= dailyLimit) {
        const nextUtcMidnightMs = Date.UTC(
          now.getUTCFullYear(),
          now.getUTCMonth(),
          now.getUTCDate() + 1,
          0,
          0,
          0,
          0
        );
        const retryAfter = Math.max(
          1,
          Math.ceil((nextUtcMidnightMs - now.getTime()) / 1000)
        );
        throw new ApiError(
          429,
          'daily_send_limit',
          `You have reached today's email sending limit (${dailyLimit}/day). Limits expand automatically as your account ages.`,
          { dailyLimit, sentToday, retryAfter }
        );
      }
    }

    const origin = resolveAppOrigin(req);
    const outcome = await db.transaction(async (tx) => {
      const scoped = withOrgScope(ctx.organization.id, tx);
      // Acquire org lock BEFORE entity lock to match org -> entity lock ordering and serialize invoice numbering + Free cap
      const lockedOrg = await scoped.lockOrgForUpdate();
      const effectivePlan = getEffectivePlan(lockedOrg ?? ctx.organization, now);
      if (effectivePlan !== 'pro' && effectivePlan !== 'business') {
        throw new ApiError(
          403,
          'plan_required',
          'Autopilot features require a Pro or Business plan.'
        );
      }

      const [draft] = await tx
        .select()
        .from(schema.inboundDrafts)
        .where(
          and(
            eq(schema.inboundDrafts.organizationId, ctx.organization.id),
            eq(schema.inboundDrafts.id, draftId)
          )
        )
        .for('update')
        .limit(1);

      if (!draft) {
        throw new ApiError(404, 'not_found', 'Draft not found.');
      }
      if (draft.reviewStatus !== 'pending') {
        throw new ApiError(409, 'conflict', `Draft is already ${draft.reviewStatus}.`);
      }

      const preview = (draft.computedPreviewJson ?? {}) as {
        currencyCode?: string;
        taxRatePercent?: number;
        lineItems?: LineItem[];
        subtotalMu?: number;
        taxableSubtotalMu?: number;
        taxTotalMu?: number;
        grandTotalMu?: number;
      };
      const extracted = (draft.extractedJson ?? {}) as {
        clientName?: string | null;
        clientEmail?: string | null;
        clientCompany?: string | null;
        poNumber?: string | null;
        paymentTerms?: string | null;
        dueDate?: string | null;
        notes?: string | null;
        isChangeOrder?: boolean;
        authorUserId?: string | null;
      };
      const isChangeOrder =
        draft.sourceChannel === 'change_order' || extracted?.isChangeOrder === true;

      let originalAuthorUserId =
        typeof extracted.authorUserId === 'string' && extracted.authorUserId.trim()
          ? extracted.authorUserId.trim()
          : null;
      if (!originalAuthorUserId) {
        const [draftAudit] = await tx
          .select({ actorUserId: schema.auditLogs.actorUserId })
          .from(schema.auditLogs)
          .where(
            and(
              eq(schema.auditLogs.organizationId, ctx.organization.id),
              eq(schema.auditLogs.entityType, 'inbound_draft'),
              eq(schema.auditLogs.entityId, draft.id),
              eq(schema.auditLogs.actorType, 'user')
            )
          )
          .limit(1);
        if (draftAudit?.actorUserId) {
          originalAuthorUserId = draftAudit.actorUserId;
        }
      }

      const rawRecipient = input.recipientEmail || extracted.clientEmail || '';
      const validRecipient = normalizeSingleRecipientEmail(rawRecipient);
      if (input.queueSendWithCancelWindow && !validRecipient) {
        throw new ApiError(
          400,
          'validation_error',
          'A valid single client email address is required to queue a delayed send.'
        );
      }

      const currencyCode = (preview.currencyCode || 'USD').trim().toUpperCase();
      const taxRatePercent = Number(preview.taxRatePercent ?? 0);
      const taxRateBps = Math.round(taxRatePercent * 100);
      const taxRatePpm = Math.round(taxRatePercent * 10_000);
      const lineItemsInput = Array.isArray(preview.lineItems) ? preview.lineItems : [];
      const normalizedLines: LineItem[] = lineItemsInput.map((li, idx) => {
        const rawQty =
          typeof li.quantity === 'number' && Number.isFinite(li.quantity)
            ? Math.max(0, li.quantity)
            : 1;
        const rawPrice =
          typeof li.unitPrice === 'number' && Number.isFinite(li.unitPrice)
            ? Math.max(0, li.unitPrice)
            : 0;
        const rawDisc =
          typeof li.discount === 'number' && Number.isFinite(li.discount)
            ? Math.max(0, li.discount)
            : 0;
        return {
          id: li.id || `line-${idx}`,
          description: li.description || 'Service',
          quantity: milliToQuantity(quantityToMilli(rawQty)),
          unitType: li.unitType || 'item',
          unitPrice: fromMinorUnits(toMinorUnits(rawPrice, currencyCode), currencyCode),
          discount: fromMinorUnits(toMinorUnits(rawDisc, currencyCode), currencyCode),
          taxable: li.taxable !== false,
        };
      });

      if (input.queueSendWithCancelWindow) {
        const reviewText = [
          extracted.clientName,
          extracted.clientCompany,
          extracted.poNumber,
          extracted.paymentTerms,
          extracted.notes,
          ...normalizedLines.map((l) => l.description),
        ]
          .filter(Boolean)
          .join('\n');
        if (lintPaymentDiversion(reviewText).length > 0) {
          throw new ApiError(
            409,
            'payment_diversion_review_required',
            'This draft contains a web link or payment instruction from the source text. Approve it as a draft first so you can review it in the Invoice Builder before sending.'
          );
        }
      }

      let sourceInvoice: typeof schema.invoices.$inferSelect | null = null;
      if (draft.sourceInvoiceId) {
        const [src] = await tx
          .select()
          .from(schema.invoices)
          .where(
            and(
              eq(schema.invoices.organizationId, ctx.organization.id),
              eq(schema.invoices.id, draft.sourceInvoiceId)
            )
          )
          .limit(1);
        sourceInvoice = src ?? null;
      }

      if (
        draft.sourceChannel === 'change_order' &&
        draft.sourceInvoiceId &&
        (!sourceInvoice || sourceInvoice.voidedAt || sourceInvoice.status === 'Cancelled')
      ) {
        throw new ApiError(
          409,
          'conflict',
          'Cannot approve a change order whose source quote or invoice was voided or cancelled.'
        );
      }

      let resolvedClientId: string | null = sourceInvoice?.clientId ?? null;
      let matchedClient: typeof schema.clients.$inferSelect | null = null;
      if (resolvedClientId) {
        const [cRow] = await tx
          .select()
          .from(schema.clients)
          .where(
            and(
              eq(schema.clients.organizationId, ctx.organization.id),
              eq(schema.clients.id, resolvedClientId)
            )
          )
          .limit(1);
        if (cRow) {
          matchedClient = cRow;
        } else {
          resolvedClientId = null;
        }
      }
      if (!resolvedClientId && validRecipient) {
        const [cByEmail] = await tx
          .select()
          .from(schema.clients)
          .where(
            and(
              eq(schema.clients.organizationId, ctx.organization.id),
              sql`lower(${schema.clients.email}) = ${validRecipient}`
            )
          )
          .limit(1);
        if (cByEmail) {
          resolvedClientId = cByEmail.id;
          matchedClient = cByEmail;
        }
      }

      const sourceClientSnap = sourceInvoice?.clientSnapshot;
      const effectiveClientEmail =
        validRecipient ??
        normalizeSingleRecipientEmail(sourceClientSnap?.email) ??
        normalizeSingleRecipientEmail(matchedClient?.email) ??
        undefined;
      const clientSnapshot: schema.ClientSnapshot = {
        name:
          sourceClientSnap?.name ||
          extracted.clientName ||
          matchedClient?.name ||
          'Client',
        ...(sourceClientSnap?.company || extracted.clientCompany || matchedClient?.company
          ? {
              company:
                sourceClientSnap?.company ||
                extracted.clientCompany ||
                matchedClient?.company ||
                undefined,
            }
          : {}),
        ...(effectiveClientEmail ? { email: effectiveClientEmail } : {}),
        ...(sourceClientSnap?.phone || matchedClient?.phone
          ? { phone: sourceClientSnap?.phone || matchedClient?.phone || undefined }
          : {}),
        ...(sourceClientSnap?.taxId || matchedClient?.taxId
          ? { taxId: sourceClientSnap?.taxId || matchedClient?.taxId || undefined }
          : {}),
        address: sourceClientSnap?.address ?? matchedClient?.address ?? '',
      };

      const profile = await scoped.getDefaultProfile();
      const nextNum = await scoped.computeNextInvoiceNumber();
      const profileDefaultCurrency = (profile?.defaultCurrency || 'USD').trim().toUpperCase();
      const currencySymbol =
        currencyCode === profileDefaultCurrency && profile?.defaultCurrencySymbol
          ? profile.defaultCurrencySymbol
          : CURRENCIES.find((c) => c.code === currencyCode)?.symbol || currencyCode;

      const safeDueDate =
        extracted.dueDate && isValidIsoCalendarDate(extracted.dueDate)
          ? extracted.dueDate
          : sourceInvoice?.dueDate && isValidIsoCalendarDate(sourceInvoice.dueDate)
            ? sourceInvoice.dueDate
            : null;
      const sourceIssuer = sourceInvoice?.issuerSnapshot;
      const inheritedTaxMode: 'exclusive' | 'inclusive' =
        sourceInvoice?.taxMode === 'inclusive' ? 'inclusive' : 'exclusive';
      const inheritedWithholdingBps = sourceInvoice?.withholdingRateBps ?? 0;
      const inheritedReverseCharge = Boolean(sourceIssuer?.reverseCharge);
      const inheritedSmallBusinessExempt = Boolean(sourceIssuer?.smallBusinessExempt);
      const inheritedSecondaryTaxRate =
        typeof sourceIssuer?.secondaryTaxRate === 'number' &&
        Number.isFinite(sourceIssuer.secondaryTaxRate)
          ? sourceIssuer.secondaryTaxRate
          : 0;

      const recalculated = calculateInvoiceTotals(
        normalizedLines,
        'flat',
        0,
        taxRatePercent,
        0,
        0,
        'Draft',
        currencyCode,
        {
          reverseCharge: inheritedReverseCharge,
          smallBusinessExempt: inheritedSmallBusinessExempt,
          secondaryTaxRate: inheritedSecondaryTaxRate,
          taxInclusive: inheritedTaxMode === 'inclusive',
          withholdingTaxRate: bpsToPercent(inheritedWithholdingBps),
          ratePpm: taxRatePpm,
        }
      );
      const subtotalMu = toMinorUnits(recalculated.subtotal, currencyCode);
      const taxableSubtotalMu = toMinorUnits(recalculated.taxableSubtotal, currencyCode);
      const taxTotalMu = toMinorUnits(recalculated.taxTotal, currencyCode);
      const grandTotalMu = toMinorUnits(recalculated.grandTotal, currencyCode);

      const balanceDueMu = computeNetPayableMu(grandTotalMu, inheritedWithholdingBps);

      const [newInvoice] = await tx
        .insert(schema.invoices)
        .values({
          organizationId: ctx.organization.id,
          createdByUserId: ctx.user.id,
          businessProfileId: sourceInvoice?.businessProfileId ?? profile?.id ?? null,
          clientId: resolvedClientId,
          invoiceNumber: nextNum,
          publicToken: generatePublicToken(),
          status: 'Draft',
          issueDate: todayIso,
          dueDate: safeDueDate,
          paymentTerms:
            extracted.paymentTerms ||
            sourceInvoice?.paymentTerms ||
            profile?.defaultPaymentTerms ||
            'Net 15 Days',
          currencyCode,
          currencySymbol,
          templateStyle:
            sourceInvoice?.templateStyle ??
            ((profile?.defaultTemplateStyle || 'classic') as typeof schema.invoices.$inferInsert.templateStyle),
          invoiceLanguage:
            sourceInvoice?.invoiceLanguage ||
            profile?.defaultInvoiceLanguage?.trim() ||
            'en',
          clientSnapshot,
          issuerSnapshot: {
            name: profile?.name || ctx.organization.name || '',
            ownerName: profile?.ownerName || '',
            email: profile?.email || ctx.user.email,
            phone: profile?.phone || '',
            website: profile?.website || '',
            address: profile?.address || '',
            taxId: profile?.taxId || '',
            documentType: 'invoice',
            ...(sourceIssuer?.serviceDate ? { serviceDate: sourceIssuer.serviceDate } : {}),
            ...(sourceIssuer?.reverseCharge ? { reverseCharge: true } : {}),
            ...(sourceIssuer?.smallBusinessExempt ? { smallBusinessExempt: true } : {}),
            ...(sourceIssuer?.secondaryTaxLabel
              ? { secondaryTaxLabel: sourceIssuer.secondaryTaxLabel }
              : {}),
            ...(typeof sourceIssuer?.secondaryTaxRate === 'number'
              ? { secondaryTaxRate: sourceIssuer.secondaryTaxRate }
              : {}),
            ...(sourceIssuer?.lateFeeOptOut ? { lateFeeOptOut: true } : {}),
            ...(isChangeOrder ? { isChangeOrder: true } : {}),
          } as schema.IssuerSnapshot,
          projectTitle: sourceInvoice?.projectTitle ?? '',
          poNumber: extracted.poNumber || sourceInvoice?.poNumber || '',
          paymentLink: sourceInvoice?.paymentLink || profile?.defaultPaymentLink || '',
          paymentInstructions: sourceInvoice?.paymentInstructions || '',
          terms: sourceInvoice?.terms || profile?.defaultTerms || '',
          taxMode: inheritedTaxMode,
          withholdingRateBps: inheritedWithholdingBps,
          taxRateBps,
          taxRatePpm,
          subtotalMu,
          taxableSubtotalMu,
          taxTotalMu,
          grandTotalMu,
          amountPaidMu: 0,
          balanceDueMu,
          notes: extracted.notes || '',
          convertedFromId: draft.sourceInvoiceId ?? null,
        })
        .returning();

      const insertedLines =
        normalizedLines.length > 0
          ? await tx
              .insert(schema.invoiceLineItems)
              .values(
                normalizedLines.map((li, idx) => ({
                  invoiceId: newInvoice.id,
                  organizationId: ctx.organization.id,
                  position: idx,
                  description: li.description,
                  quantityMilli: quantityToMilli(li.quantity),
                  unitType: li.unitType,
                  unitPriceMu: toMinorUnits(li.unitPrice, currencyCode),
                  discountMu: toMinorUnits(li.discount, currencyCode),
                  taxable: li.taxable,
                }))
              )
              .returning()
          : [];

      const auditRow = await writeAuditLog(
        {
          organizationId: ctx.organization.id,
          actorUserId: ctx.user.id,
          actorType: 'user',
          actorRole: ctx.role,
          action: 'autopilot.draft_approved',
          entityType: 'invoice',
          entityId: newInvoice.id,
          diff: {
            draftId: draft.id,
            invoiceNumber: newInvoice.invoiceNumber,
            grandTotalMu,
            ...(originalAuthorUserId ? { originalAuthorUserId } : {}),
          },
          req,
        },
        tx
      );

      if (originalAuthorUserId && originalAuthorUserId !== ctx.user.id) {
        await writeAuditLog(
          {
            organizationId: ctx.organization.id,
            actorUserId: originalAuthorUserId,
            actorType: 'user',
            actorRole: 'draft_author',
            action: 'invoice.created',
            entityType: 'invoice',
            entityId: newInvoice.id,
            diff: {
              draftId: draft.id,
              approvedByUserId: ctx.user.id,
              originalAuthorUserId,
              invoiceNumber: newInvoice.invoiceNumber,
              grandTotalMu,
            },
            req,
          },
          tx
        );
      }

      let scheduledJob: typeof schema.autopilotJobs.$inferSelect | null = null;
      if (input.queueSendWithCancelWindow && validRecipient) {
        if (effectivePlan === 'business') {
          const dualPolicy = parseDualApprovalPolicy((lockedOrg ?? ctx.organization).metadata);
          if (dualPolicy.enabled) {
            const sourceQuoteGrandTotalMu = await resolveSourceQuoteGrandTotalMu(
              tx,
              ctx.organization.id,
              newInvoice
            );
            const dualCheck = checkDualApprovalForSend({
              policy: dualPolicy,
              invoice: newInvoice,
              defaultCurrencyCode: profileDefaultCurrency,
              lineItems: insertedLines,
              latestApproval: null,
              lastEditorUserId: ctx.user.id,
              sourceQuoteGrandTotalMu,
            });
            if (!dualCheck.ok) {
              throw new ApiError(
                403,
                'dual_approval_required' as ApiErrorCode,
                dualCheck.reason
              );
            }
          }
        }

        const scheduledFor = new Date(
          now.getTime() + CANCEL_BEFORE_SEND_DELAY_SECONDS * 1000
        );
        const [insertedJob] = await tx
          .insert(schema.autopilotJobs)
          .values({
            organizationId: ctx.organization.id,
            jobType: 'delayed_invoice_send',
            status: 'queued',
            idempotencyKey: `delayed_send:${newInvoice.id}`,
            payloadJson: {
              invoiceId: newInvoice.id,
              draftId: draft.id,
              to: validRecipient,
              appOrigin: origin,
            },
            scheduledFor,
            attempts: 0,
            maxAttempts: 5,
            createdAt: now,
            updatedAt: now,
          })
          .returning();
        scheduledJob = insertedJob;

        await tx.insert(schema.agentActions).values({
          organizationId: ctx.organization.id,
          actionType: 'invoice.delayed_send_queued',
          entityType: 'autopilot_job',
          entityId: insertedJob.id,
          trustMode: 'copilot',
          confidenceBps: draft.confidenceBps,
          reasoning:
            'Human-approved invoice send queued with 10-minute Cancel-Before-Send safety window.',
          evidenceRefsJson: { draftId: draft.id, invoiceId: newInvoice.id },
          undoPayloadJson: { jobId: insertedJob.id, cancelWindow: true },
          auditLogId: auditRow.id,
          status: 'queued',
          createdAt: now,
        });
      }

      await tx
        .update(schema.inboundDrafts)
        .set({
          reviewStatus: input.queueSendWithCancelWindow ? 'auto_queued' : 'approved',
          createdInvoiceId: newInvoice.id,
          ...(scheduledJob ? { scheduledSendJobId: scheduledJob.id } : {}),
          updatedAt: now,
        })
        .where(
          and(
            eq(schema.inboundDrafts.organizationId, ctx.organization.id),
            eq(schema.inboundDrafts.id, draft.id)
          )
        );

      return { draft, newInvoice, insertedLines, scheduledJob };
    });

    let scheduledJob = outcome.scheduledJob;
    if (scheduledJob) {
      scheduledJob = await publishQueuedAutopilotJobToQStash(db, {
        job: scheduledJob,
        workerUrl: `${origin}/api/webhooks/qstash/autopilot-worker`,
        delaySeconds: CANCEL_BEFORE_SEND_DELAY_SECONDS,
        now,
      });
    }

    return jsonNoStore(
      {
        invoice: serializeInvoice(outcome.newInvoice, outcome.insertedLines),
        scheduledSendJob: scheduledJob,
      },
      201
    );
  } catch (err) {
    return handleApiError(err);
  }
}
