import { randomBytes } from 'node:crypto';
import { and, eq, gt, inArray, isNotNull, isNull, lte, sql } from 'drizzle-orm';
import { formatCurrency } from '../calculations';
import { getEffectivePlan, getEntitlements } from '../entitlements';
import { policyFor, renderInvoicePdf } from '../pdf/render';
import { writeAuditLog } from './audit';
import { ensureDbReady } from './db';
import { withOrgScope } from './db/orgScope';
import * as schema from './db/schema';
import { countEmailsSentToday, getDailyEmailLimit } from './delivery';
import { fromMinorUnits } from './money';
import { computeNetPayableMu } from './payments';
import {
  sendRecurringInvoiceNoticeEmail,
  sendReminderEmail,
  type ReminderBucket,
} from './remindersEmail';
import { safeFileName } from './renderRequest';
import {
  applyIssuerSnapshot,
  serializeInvoice,
  serializeProfile,
} from './serializers';
import { getObjectStorage } from './storage';

export const REMINDER_BUCKETS = ['-3d', '+1d', '+7d', '+14d'] as const;
export const DEFAULT_REMINDER_OFFSETS = [-3, 1, 7, 14] as const;

export const RECURRING_FREQUENCIES = [
  'weekly',
  'biweekly',
  'monthly',
  'quarterly',
  'yearly',
] as const;

export type RecurringFrequency = (typeof RECURRING_FREQUENCIES)[number];

export interface ArAutomationResult {
  skipped: boolean;
  reason?: 'kill_switch';
  runAt: string;
  todayIso: string;
  reminders: {
    evaluated: number;
    sent: number;
    skippedDuplicate: number;
    suppressed: number;
    failed: number;
  };
  recurring: {
    evaluated: number;
    generated: number;
    sent: number;
    skippedDuplicate: number;
    failed: number;
  };
}

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function utcIsoDate(now: Date = new Date()): string {
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, '0');
  const d = String(now.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function isValidIsoDate(isoDate: string): boolean {
  const match = ISO_DATE_RE.exec(isoDate);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const dt = new Date(Date.UTC(year, month - 1, day));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  );
}

function parseIsoUtcMs(isoDate: string): number | null {
  if (!isValidIsoDate(isoDate)) return null;
  const [y, m, d] = isoDate.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}

function formatUtcDate(dt: Date): string {
  return utcIsoDate(dt);
}

function addMonthsClamped(isoDate: string, monthsToAdd: number): string {
  const match = ISO_DATE_RE.exec(isoDate);
  if (!match) throw new RangeError(`Invalid ISO date: ${isoDate}`);
  const year = Number(match[1]);
  const monthIndex = Number(match[2]) - 1;
  const day = Number(match[3]);

  const totalMonths = year * 12 + monthIndex + monthsToAdd;
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonthIndex = ((totalMonths % 12) + 12) % 12;
  const lastDayOfTargetMonth = new Date(Date.UTC(targetYear, targetMonthIndex + 1, 0)).getUTCDate();
  const clampedDay = Math.min(day, lastDayOfTargetMonth);

  return formatUtcDate(new Date(Date.UTC(targetYear, targetMonthIndex, clampedDay)));
}

function addDaysIso(isoDate: string, days: number): string {
  const ms = parseIsoUtcMs(isoDate);
  if (ms === null) throw new RangeError(`Invalid ISO date: ${isoDate}`);
  return formatUtcDate(new Date(ms + days * 86_400_000));
}

export function advanceRecurringDate(
  isoDate: string,
  frequency: RecurringFrequency
): string {
  switch (frequency) {
    case 'weekly':
      return addDaysIso(isoDate, 7);
    case 'biweekly':
      return addDaysIso(isoDate, 14);
    case 'monthly':
      return addMonthsClamped(isoDate, 1);
    case 'quarterly':
      return addMonthsClamped(isoDate, 3);
    case 'yearly':
      return addMonthsClamped(isoDate, 12);
  }
}

export function formatReminderBucket(offsetDays: number): ReminderBucket {
  const safe = Math.trunc(offsetDays);
  if (safe < 0) return `${safe}d`;
  if (safe === 0) return '0d';
  return `+${safe}d`;
}

export function isReminderSnoozed(
  snoozedUntilIso: string | null | undefined,
  todayIso: string
): boolean {
  if (!snoozedUntilIso || !isValidIsoDate(snoozedUntilIso) || !isValidIsoDate(todayIso)) {
    return false;
  }
  return snoozedUntilIso > todayIso;
}

export function resolveReminderBucket(
  dueDateIso: string,
  todayIso: string,
  customOffsets?: readonly number[] | null
): ReminderBucket | null {
  const dueMs = parseIsoUtcMs(dueDateIso);
  const todayMs = parseIsoUtcMs(todayIso);
  if (dueMs === null || todayMs === null) return null;

  const diffDays = Math.round((todayMs - dueMs) / 86_400_000);
  const activeOffsets: readonly number[] =
    Array.isArray(customOffsets) && customOffsets.length > 0
      ? customOffsets
      : DEFAULT_REMINDER_OFFSETS;

  if (activeOffsets.includes(diffDays)) {
    return formatReminderBucket(diffDays);
  }
  return null;
}

function resolveAppBaseUrl(): string {
  const raw =
    process.env.NEXT_PUBLIC_APP_URL?.trim() ||
    process.env.BETTER_AUTH_URL?.trim() ||
    'https://www.freeinvoice.live';
  return raw.replace(/\/+$/, '');
}

function buildErrorMessage(err: unknown): string {
  if (err instanceof Error) return err.message.slice(0, 500);
  return String(err).slice(0, 500);
}

export function sanitizeErrorForLog(err: unknown): string {
  const raw = buildErrorMessage(err);
  return raw
    .replace(/([a-zA-Z][a-zA-Z0-9+.-]*:\/\/)[^@\s/]+@/g, '$1[redacted]@')
    .replace(/\bBearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [redacted]')
    .replace(
      /\b(api[_-]?key|token|secret|password)\s*[:=]\s*['"]?[^\s,;'"&]+['"]?/gi,
      '$1=[redacted]'
    )
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[redacted-email]')
    .slice(0, 300);
}

/**
 * Reusable AR Automation Engine (Reminders + Recurring Invoices).
 * Safe to invoke multiple times per day — atomic dedupe keys prevent duplicate emails & invoices.
 */
export async function runArAutomation(now: Date = new Date()): Promise<ArAutomationResult> {
  const todayIso = utcIsoDate(now);
  const emptyResult: ArAutomationResult = {
    skipped: false,
    runAt: now.toISOString(),
    todayIso,
    reminders: {
      evaluated: 0,
      sent: 0,
      skippedDuplicate: 0,
      suppressed: 0,
      failed: 0,
    },
    recurring: {
      evaluated: 0,
      generated: 0,
      sent: 0,
      skippedDuplicate: 0,
      failed: 0,
    },
  };

  if (process.env.DISABLE_AR_CRON === 'true') {
    return {
      ...emptyResult,
      skipped: true,
      reason: 'kill_switch',
    };
  }

  const db = await ensureDbReady();
  const baseUrl = resolveAppBaseUrl();
  const sentTodayCache = new Map<string, number>();

  const getSentToday = async (orgId: string): Promise<number> => {
    const cached = sentTodayCache.get(orgId);
    if (cached !== undefined) return cached;
    const initial = await countEmailsSentToday(orgId, now, db);
    sentTodayCache.set(orgId, initial);
    return initial;
  };

  // =========================================================================
  // PART A — Automated Invoice Reminders (-3d, +1d, +7d, +14d)
  // =========================================================================
  const reminderCandidates = await db
    .select({
      invoice: schema.invoices,
      org: schema.organization,
    })
    .from(schema.invoices)
    .innerJoin(
      schema.organization,
      eq(schema.invoices.organizationId, schema.organization.id)
    )
    .where(
      and(
        inArray(schema.invoices.status, ['Sent', 'Viewed', 'Overdue']),
        isNull(schema.invoices.voidedAt),
        gt(schema.invoices.balanceDueMu, 0),
        eq(schema.invoices.reminderEnabled, true),
        isNotNull(schema.invoices.dueDate),
        eq(schema.organization.emailSendingPaused, false),
        sql`coalesce(trim(${schema.invoices.clientSnapshot}->>'email'), '') <> ''`,
        sql`coalesce(${schema.invoices.issuerSnapshot}->>'documentType', 'invoice') NOT IN ('quote', 'estimate')`
      )
    );

  const profileNameCache = new Map<string, { name: string; replyTo?: string }>();
  const getBusinessMeta = async (orgId: string, fallbackName: string) => {
    const cached = profileNameCache.get(orgId);
    if (cached) return cached;
    const [profile] = await db
      .select({
        name: schema.businessProfiles.name,
        email: schema.businessProfiles.email,
        emailVerified: schema.businessProfiles.emailVerified,
      })
      .from(schema.businessProfiles)
      .where(
        and(
          eq(schema.businessProfiles.organizationId, orgId),
          eq(schema.businessProfiles.isDefault, true)
        )
      )
      .limit(1);
    const meta = {
      name: profile?.name?.trim() || fallbackName || 'FreeInvoice',
      replyTo: profile?.emailVerified && profile.email ? profile.email.trim() : undefined,
    };
    profileNameCache.set(orgId, meta);
    return meta;
  };

  for (const row of reminderCandidates) {
    const inv = row.invoice;
    const org = row.org;
    if (!inv.dueDate) continue;

    if (!getEntitlements(getEffectivePlan(org, now)).email) continue;

    // Skip invoices snoozed while bank transfer / ACH is clearing
    if (isReminderSnoozed(inv.reminderSnoozedUntil, todayIso)) continue;

    const orgConfig = org.reminderConfigJson;
    const customOffsets =
      orgConfig && Array.isArray(orgConfig.offsets) && orgConfig.offsets.length > 0
        ? orgConfig.offsets
        : null;

    const bucket = resolveReminderBucket(inv.dueDate, todayIso, customOffsets);
    if (!bucket) continue;

    const recipient = (inv.clientSnapshot?.email || '').trim().toLowerCase();
    if (!recipient || !recipient.includes('@')) continue;

    emptyResult.reminders.evaluated += 1;

    const dedupeKey = `rem:${inv.id}:${bucket}:${inv.dueDate}`;
    const [notif] = await db
      .insert(schema.notifications)
      .values({
        organizationId: org.id,
        invoiceId: inv.id,
        channel: 'email',
        eventType: `invoice.reminder_${bucket}`,
        recipient,
        status: 'queued',
        dedupeKey,
        attempts: 0,
        scheduledFor: now,
      })
      .onConflictDoNothing({ target: schema.notifications.dedupeKey })
      .returning();

    if (!notif) {
      emptyResult.reminders.skippedDuplicate += 1;
      continue;
    }

    const dailyLimit = getDailyEmailLimit(org.createdAt, now);
    const sentToday = await getSentToday(org.id);
    if (sentToday >= dailyLimit) {
      await db
        .update(schema.notifications)
        .set({
          status: 'suppressed',
          lastError: 'daily_email_limit_reached',
        })
        .where(eq(schema.notifications.id, notif.id));
      emptyResult.reminders.suppressed += 1;
      continue;
    }

    try {
      const bizMeta = await getBusinessMeta(org.id, org.name);
      const currencyCode = inv.currencyCode.trim() || 'USD';
      const amountFormatted = formatCurrency(
        fromMinorUnits(inv.balanceDueMu, currencyCode),
        currencyCode,
        inv.currencySymbol || '$'
      );
      const hostedUrl = `${baseUrl}/i/${inv.publicToken}`;

      const sent = await sendReminderEmail({
        to: recipient,
        replyTo: bizMeta.replyTo,
        businessName: inv.issuerSnapshot?.name?.trim() || bizMeta.name,
        clientName: inv.clientSnapshot?.name || '',
        invoiceNumber: inv.invoiceNumber,
        amountFormatted,
        dueDate: inv.dueDate,
        bucket,
        hostedUrl,
        paymentLink: inv.paymentLink || undefined,
        subjectTemplate: orgConfig?.subjectTemplate,
        bodyTemplate: orgConfig?.bodyTemplate,
      });

      await db.transaction(async (tx) => {
        await tx
          .update(schema.notifications)
          .set({
            status: 'sent',
            sentAt: now,
            attempts: 1,
            lastError: null,
          })
          .where(eq(schema.notifications.id, notif.id));

        await tx.insert(schema.invoiceDeliveries).values({
          organizationId: org.id,
          invoiceId: inv.id,
          channel: 'email',
          recipient,
          providerMessageId: sent.id,
          status: 'sent',
          note: `Automated AR reminder (${bucket})`,
          createdByUserId: null,
          createdAt: now,
          updatedAt: now,
        });
      });

      sentTodayCache.set(org.id, sentToday + 1);
      emptyResult.reminders.sent += 1;
    } catch (err) {
      await db
        .update(schema.notifications)
        .set({
          status: 'failed',
          attempts: 1,
          lastError: buildErrorMessage(err),
        })
        .where(eq(schema.notifications.id, notif.id));
      emptyResult.reminders.failed += 1;
    }
  }

  // =========================================================================
  // PART B — Recurring Invoices
  // =========================================================================
  const dueSchedules = await db
    .select({
      id: schema.recurringSchedules.id,
      organizationId: schema.recurringSchedules.organizationId,
    })
    .from(schema.recurringSchedules)
    .where(
      and(
        eq(schema.recurringSchedules.active, true),
        lte(schema.recurringSchedules.nextRunDate, todayIso)
      )
    );

  for (const candidate of dueSchedules) {
    emptyResult.recurring.evaluated += 1;

    try {
      type TxOutcome =
        | { kind: 'skipped' }
        | { kind: 'skipped_duplicate' }
        | { kind: 'failed' }
        | {
            kind: 'generated';
            shouldAutoSend: boolean;
            notifId: string;
            clonedInvoice: typeof schema.invoices.$inferSelect;
            clonedLines: Array<typeof schema.invoiceLineItems.$inferSelect>;
            org: typeof schema.organization.$inferSelect;
            recipient: string;
          };

      const outcome: TxOutcome = await db.transaction(async (tx) => {
        const scoped = withOrgScope(candidate.organizationId, tx);
        // Lock org first to guarantee consistent lock order across concurrent runs in the same org.
        const org = await scoped.lockOrgForUpdate();
        if (!org) return { kind: 'skipped' };

        const [sched] = await tx
          .select()
          .from(schema.recurringSchedules)
          .where(
            and(
              eq(schema.recurringSchedules.id, candidate.id),
              eq(schema.recurringSchedules.organizationId, candidate.organizationId)
            )
          )
          .for('update')
          .limit(1);

        if (!sched || !sched.active || sched.nextRunDate > todayIso) {
          return { kind: 'skipped' };
        }

        // Enforce endDate / maxRuns lifecycle caps before generating a new invoice
        const hitEndDate = Boolean(sched.endDate && sched.nextRunDate > sched.endDate);
        const hitMaxRuns =
          sched.maxRuns !== null &&
          sched.maxRuns !== undefined &&
          sched.runCount >= sched.maxRuns;
        if (hitEndDate || hitMaxRuns) {
          await tx
            .update(schema.recurringSchedules)
            .set({ active: false, updatedAt: now })
            .where(eq(schema.recurringSchedules.id, sched.id));

          await writeAuditLog(
            {
              organizationId: org.id,
              actorUserId: null,
              actorType: 'system',
              actorRole: 'system',
              action: 'recurring.schedule_completed',
              entityType: 'recurring_schedule',
              entityId: sched.id,
              diff: {
                reason: hitMaxRuns ? 'max_runs_reached' : 'end_date_passed',
                runCount: sched.runCount,
                maxRuns: sched.maxRuns ?? null,
                endDate: sched.endDate ?? null,
              },
            },
            tx
          );
          return { kind: 'skipped' };
        }

        const dueRunDate = sched.nextRunDate;
        const dedupeKey = `rec:${sched.id}:${dueRunDate}`;

        const [notif] = await tx
          .insert(schema.notifications)
          .values({
            organizationId: org.id,
            invoiceId: null,
            channel: sched.autoSend ? 'email' : 'in_app',
            eventType: 'recurring.invoice_generated',
            recipient: '',
            status: 'queued',
            dedupeKey,
            attempts: 0,
            scheduledFor: now,
          })
          .onConflictDoNothing({ target: schema.notifications.dedupeKey })
          .returning();

        if (!notif) {
          return { kind: 'skipped_duplicate' };
        }

        const source = await scoped.getInvoiceWithItems(sched.sourceInvoiceId);
        if (!source) {
          await tx
            .update(schema.recurringSchedules)
            .set({ active: false, updatedAt: now })
            .where(eq(schema.recurringSchedules.id, sched.id));
          await tx
            .update(schema.notifications)
            .set({
              status: 'failed',
              attempts: 1,
              lastError: 'source_invoice_not_found',
            })
            .where(eq(schema.notifications.id, notif.id));
          return { kind: 'failed' };
        }

        const sourceDocType = source.invoice.issuerSnapshot?.documentType ?? 'invoice';
        if (
          source.invoice.voidedAt ||
          source.invoice.status === 'Cancelled' ||
          sourceDocType === 'quote' ||
          sourceDocType === 'estimate'
        ) {
          await tx
            .update(schema.recurringSchedules)
            .set({ active: false, updatedAt: now })
            .where(eq(schema.recurringSchedules.id, sched.id));
          await tx
            .update(schema.notifications)
            .set({
              status: 'suppressed',
              attempts: 1,
              lastError: 'invalid_source_invoice',
            })
            .where(eq(schema.notifications.id, notif.id));
          return { kind: 'skipped' };
        }

        const effectivePlan = getEffectivePlan(org, now);
        if (effectivePlan !== 'pro' && effectivePlan !== 'business') {
          await tx
            .update(schema.notifications)
            .set({
              status: 'suppressed',
              attempts: 1,
              lastError: 'plan_required',
            })
            .where(eq(schema.notifications.id, notif.id));
          return { kind: 'skipped' };
        }

        const nextInvoiceNumber = await scoped.computeNextInvoiceNumber();
        const freshPublicToken = randomBytes(20).toString('base64url');

        let clonedDueDate: string | null = null;
        if (source.invoice.dueDate) {
          const srcIssueMs = parseIsoUtcMs(source.invoice.issueDate);
          const srcDueMs = parseIsoUtcMs(source.invoice.dueDate);
          const offsetDays =
            srcIssueMs !== null && srcDueMs !== null
              ? Math.max(0, Math.round((srcDueMs - srcIssueMs) / 86_400_000))
              : 15;
          clonedDueDate = addDaysIso(dueRunDate, offsetDays);
        }

        const [clonedInvoice] = await tx
          .insert(schema.invoices)
          .values({
            organizationId: org.id,
            createdByUserId: sched.createdByUserId ?? source.invoice.createdByUserId,
            businessProfileId: source.invoice.businessProfileId,
            clientId: source.invoice.clientId,
            externalLocalId: null,
            invoiceNumber: nextInvoiceNumber,
            publicToken: freshPublicToken,
            // Always persist as Draft inside tx; transition to Sent only after email delivery succeeds.
            status: 'Draft',
            issueDate: dueRunDate,
            dueDate: clonedDueDate,
            paymentTerms: source.invoice.paymentTerms,
            currencyCode: source.invoice.currencyCode,
            currencySymbol: source.invoice.currencySymbol,
            templateStyle: source.invoice.templateStyle,
            invoiceLanguage: source.invoice.invoiceLanguage,
            clientSnapshot: source.invoice.clientSnapshot,
            issuerSnapshot: source.invoice.issuerSnapshot,
            projectTitle: source.invoice.projectTitle,
            poNumber: source.invoice.poNumber,
            discountType: source.invoice.discountType,
            discountValue: source.invoice.discountValue,
            taxRateBps: source.invoice.taxRateBps,
            taxRatePpm: source.invoice.taxRatePpm,
            shippingFeeMu: source.invoice.shippingFeeMu,
            subtotalMu: source.invoice.subtotalMu,
            discountTotalMu: source.invoice.discountTotalMu,
            taxableSubtotalMu: source.invoice.taxableSubtotalMu,
            taxTotalMu: source.invoice.taxTotalMu,
            grandTotalMu: source.invoice.grandTotalMu,
            amountPaidMu: 0,
            balanceDueMu: computeNetPayableMu(
              source.invoice.grandTotalMu,
              source.invoice.withholdingRateBps
            ),
            notes: source.invoice.notes,
            paymentInstructions: source.invoice.paymentInstructions,
            terms: source.invoice.terms,
            paymentLink: source.invoice.paymentLink,
            depositRequiredMu: source.invoice.depositRequiredMu,
            estimateApprovedAt: null,
            estimateApprovedBy: null,
            convertedFromId: null,
            reminderEnabled: source.invoice.reminderEnabled,
            taxMode: source.invoice.taxMode,
            withholdingRateBps: source.invoice.withholdingRateBps,
            sentAt: null,
            cachedPdfStorageKey: null,
            pdfContentHash: null,
            lastViewedAt: null,
            voidedAt: null,
            voidReason: null,
            createdAt: now,
            updatedAt: now,
          })
          .returning();

        let clonedLines: Array<typeof schema.invoiceLineItems.$inferSelect> = [];
        if (source.lineItems.length > 0) {
          clonedLines = await tx
            .insert(schema.invoiceLineItems)
            .values(
              source.lineItems.map((line) => ({
                invoiceId: clonedInvoice.id,
                organizationId: org.id,
                position: line.position,
                description: line.description,
                quantityMilli: line.quantityMilli,
                unitType: line.unitType,
                unitPriceMu: line.unitPriceMu,
                discountMu: line.discountMu,
                taxable: line.taxable,
              }))
            )
            .returning();
        }

        const nextRunDate = advanceRecurringDate(dueRunDate, sched.frequency);
        const nextRunCount = sched.runCount + 1;
        const reachedMaxRuns =
          sched.maxRuns !== null &&
          sched.maxRuns !== undefined &&
          nextRunCount >= sched.maxRuns;
        const passedEndDate = Boolean(sched.endDate && nextRunDate > sched.endDate);
        const keepActive = !(reachedMaxRuns || passedEndDate);

        await tx
          .update(schema.recurringSchedules)
          .set({
            nextRunDate,
            runCount: nextRunCount,
            active: keepActive,
            lastRunAt: now,
            updatedAt: now,
          })
          .where(eq(schema.recurringSchedules.id, sched.id));

        const recipient = (source.invoice.clientSnapshot?.email || '').trim().toLowerCase();
        const shouldAutoSend = Boolean(
          sched.autoSend &&
            getEntitlements(effectivePlan).email &&
            recipient &&
            recipient.includes('@') &&
            !org.emailSendingPaused
        );

        await tx
          .update(schema.notifications)
          .set({
            invoiceId: clonedInvoice.id,
            recipient,
            channel: shouldAutoSend ? 'email' : 'in_app',
            status: shouldAutoSend ? 'queued' : 'sent',
            sentAt: shouldAutoSend ? null : now,
          })
          .where(eq(schema.notifications.id, notif.id));

        await writeAuditLog(
          {
            organizationId: org.id,
            actorUserId: null,
            actorType: 'system',
            actorRole: 'system',
            action: 'recurring.invoice_generated',
            entityType: 'invoice',
            entityId: clonedInvoice.id,
            diff: {
              scheduleId: sched.id,
              sourceInvoiceId: sched.sourceInvoiceId,
              invoiceNumber: clonedInvoice.invoiceNumber,
              dueRunDate,
              nextRunDate,
              frequency: sched.frequency,
              autoSend: shouldAutoSend,
            },
          },
          tx
        );

        return {
          kind: 'generated',
          shouldAutoSend,
          notifId: notif.id,
          clonedInvoice,
          clonedLines,
          org,
          recipient,
        };
      });

      if (outcome.kind === 'skipped_duplicate') {
        emptyResult.recurring.skippedDuplicate += 1;
        continue;
      }
      if (outcome.kind === 'failed') {
        emptyResult.recurring.failed += 1;
        continue;
      }
      if (outcome.kind !== 'generated') {
        continue;
      }

      emptyResult.recurring.generated += 1;

      if (outcome.shouldAutoSend) {
        const dailyLimit = getDailyEmailLimit(outcome.org.createdAt, now);
        const sentToday = await getSentToday(outcome.org.id);

        if (sentToday >= dailyLimit) {
          await db
            .update(schema.notifications)
            .set({
              status: 'suppressed',
              lastError: 'daily_email_limit_reached',
            })
            .where(eq(schema.notifications.id, outcome.notifId));
          continue;
        }

        try {
          const bizMeta = await getBusinessMeta(outcome.org.id, outcome.org.name);
          const currencyCode = outcome.clonedInvoice.currencyCode.trim() || 'USD';
          const amountFormatted = formatCurrency(
            fromMinorUnits(outcome.clonedInvoice.balanceDueMu, currencyCode),
            currencyCode,
            outcome.clonedInvoice.currencySymbol || '$'
          );
          const hostedUrl = `${baseUrl}/i/${outcome.clonedInvoice.publicToken}`;

          // Render invoice PDF so automated recurring emails include the PDF attachment
          let pdfBuffer: Buffer | undefined;
          let pdfFilename: string | undefined;
          try {
            const [profileRow] = await db
              .select()
              .from(schema.businessProfiles)
              .where(
                and(
                  eq(schema.businessProfiles.organizationId, outcome.org.id),
                  eq(schema.businessProfiles.isDefault, true)
                )
              )
              .limit(1);

            const effectivePlan = getEffectivePlan(outcome.org, now);
            const entitlements = getEntitlements(effectivePlan);
            const profile = applyIssuerSnapshot(
              serializeProfile(profileRow ?? null),
              outcome.clonedInvoice.issuerSnapshot
            );
            if (entitlements.logoOnExport && profileRow?.logoStorageKey) {
              const storedLogo = await getObjectStorage()
                .get(profileRow.logoStorageKey)
                .catch(() => null);
              if (storedLogo) {
                profile.logoBase64 = `data:image/png;base64,${storedLogo.body.toString('base64')}`;
              }
            }
            const serializedInv = serializeInvoice(
              outcome.clonedInvoice,
              outcome.clonedLines
            );
            pdfBuffer = await renderInvoicePdf(
              serializedInv,
              profile,
              policyFor(effectivePlan)
            );
            pdfFilename = safeFileName(outcome.clonedInvoice.invoiceNumber);
          } catch (pdfErr) {
            console.error(
              '[ar-automation] recurring PDF render failed (falling back to hosted link):',
              sanitizeErrorForLog(pdfErr)
            );
          }

          const sent = await sendRecurringInvoiceNoticeEmail({
            to: outcome.recipient,
            replyTo: bizMeta.replyTo,
            businessName: outcome.clonedInvoice.issuerSnapshot?.name?.trim() || bizMeta.name,
            clientName: outcome.clonedInvoice.clientSnapshot?.name || '',
            invoiceNumber: outcome.clonedInvoice.invoiceNumber,
            amountFormatted,
            dueDate: outcome.clonedInvoice.dueDate,
            hostedUrl,
            paymentLink: outcome.clonedInvoice.paymentLink || undefined,
            pdfFilename,
            pdfBuffer,
          });

          await db.transaction(async (tx) => {
            await tx
              .update(schema.invoices)
              .set({
                status: 'Sent',
                sentAt: now,
                updatedAt: now,
              })
              .where(eq(schema.invoices.id, outcome.clonedInvoice.id));

            await tx
              .update(schema.notifications)
              .set({
                status: 'sent',
                sentAt: now,
                attempts: 1,
                lastError: null,
              })
              .where(eq(schema.notifications.id, outcome.notifId));

            await tx.insert(schema.invoiceDeliveries).values({
              organizationId: outcome.org.id,
              invoiceId: outcome.clonedInvoice.id,
              channel: 'email',
              recipient: outcome.recipient,
              providerMessageId: sent.id,
              status: 'sent',
              note: 'Automated recurring invoice email',
              createdByUserId: null,
              createdAt: now,
              updatedAt: now,
            });
          });

          sentTodayCache.set(outcome.org.id, sentToday + 1);
          emptyResult.recurring.sent += 1;
        } catch (err) {
          await db
            .update(schema.notifications)
            .set({
              status: 'failed',
              attempts: 1,
              lastError: buildErrorMessage(err),
            })
            .where(eq(schema.notifications.id, outcome.notifId));
          emptyResult.recurring.failed += 1;
        }
      }
    } catch (err) {
      console.error(
        '[ar-automation] recurring schedule processing failed:',
        candidate.id,
        sanitizeErrorForLog(err)
      );
      emptyResult.recurring.failed += 1;
    }
  }

  return emptyResult;
}
