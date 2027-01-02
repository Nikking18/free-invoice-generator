import { createHash } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { calculateInvoiceTotals } from '../calculations';
import { STARTER_PRESETS } from '../db';
import { FREE_CLOUD_LIMITS, getEffectivePlan, getTrialInfo } from '../entitlements';
import { sanitizeISODate } from '../invoiceDefaults';
import { DEFAULT_BUSINESS_PROFILE } from '../storage';
import type { InvoiceLanguage, LineItem, PdfTemplateStyle } from '../types';
import { writeAuditLog } from './audit';
import { getDb } from './db';
import { withOrgScope } from './db/orgScope';
import * as schema from './db/schema';
import { parseDualApprovalPolicy, requiresDualApproval } from './dualApproval';
import { ApiError, sanitizeErrorForLog } from './http';
import {
  decodeLogoDataUrl,
  makeLogoStorageKey,
  sanitizeLogoBuffer,
} from './logo';
import {
  bpsToPercent,
  fromMinorUnits,
  milliToQuantity,
  percentToBps,
  percentToPpm,
  quantityToMilli,
  toMinorUnits,
} from './money';
import { computeNetPayableMu } from './payments';
import {
  isValidIsoCalendarDate,
  sanitizeSafeUrl,
  type MigrationClientInput,
  type MigrationImportInput,
  type MigrationInvoiceInput,
  type MigrationItemInput,
  type MigrationProfileInput,
} from './schemas';
import {
  buildIssuerSnapshot,
  generatePublicToken,
  normalizePhoneE164,
  resolveCurrencySymbol,
} from './serializers';
import type { OrgContext } from './session';
import { validateAndSanitizeEstimateSignature, type ValidatedEstimateSignature } from './signatures';
import { getObjectStorage } from './storage';

const CURRENCY_RE = /^[A-Z]{3}$/;
const ACCENT_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const PREFIX_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,14}-?$/;

function readOptionalProfileString(
  profile: MigrationProfileInput,
  key:
    | 'defaultPaymentLink'
    | 'defaultPaymentInstructions'
    | 'brandAccentColor'
    | 'invoiceNumberPrefix'
): string | undefined {
  const val = (profile as Record<string, unknown>)[key];
  return typeof val === 'string' ? val : undefined;
}

function sanitizeMigrationPaymentInstructions(raw: string | undefined): string | undefined {
  if (raw === undefined) return undefined;
  return raw
    .replace(/\r\n/g, '\n')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/g, '')
    .trim()
    .slice(0, 3000);
}

function sanitizeProfileAccentColor(raw: string | undefined): string | undefined {
  if (raw === undefined) return undefined;
  const trimmed = raw.trim();
  return ACCENT_COLOR_RE.test(trimmed) ? trimmed : undefined;
}

function sanitizeProfileInvoicePrefix(raw: string | undefined): string | undefined {
  if (raw === undefined) return undefined;
  const trimmed = raw.trim();
  if (trimmed === '') return '';
  if (trimmed.length <= 16 && PREFIX_RE.test(trimmed)) return trimmed;
  return undefined;
}

function sanitizeMigrationPaymentLink(raw: string | undefined): {
  value: string | undefined;
  invalid: boolean;
} {
  if (raw === undefined) return { value: undefined, invalid: false };
  const trimmed = raw.trim();
  if (!trimmed) return { value: '', invalid: false };
  if (trimmed.length > 500) return { value: undefined, invalid: true };
  const safe = sanitizeSafeUrl(trimmed, ['https:', 'http:', 'upi:'], {
    rejectPrivateHosts: true,
  });
  if (safe === null) return { value: undefined, invalid: true };
  return { value: safe, invalid: false };
}

export interface MigrationImportResult {
  imported: {
    profile: boolean;
    clients: number;
    items: number;
    invoices: number;
  };
  skippedDuplicates: {
    clients: number;
    items: number;
    invoices: number;
  };
  skippedStarterPresets: number;
  skippedDueToLimit: {
    clients: number;
    items: number;
    invoices: number;
  };
  renamedInvoices: Array<{ original: string; renamedTo: string }>;
  warnings: string[];
  trial: {
    activated: boolean;
    active: boolean;
    endsAt: string | null;
    daysRemaining: number;
  };
  effectivePlan: 'free' | 'pro' | 'business';
}

export function isStarterPresetItem(item: Partial<MigrationItemInput>): boolean {
  const name = (item.name ?? '').trim();
  const description = (item.description ?? '').trim();
  const unitType = (item.unitType ?? '').trim();
  const price = Number(item.defaultUnitPrice ?? 0);
  const taxable = Boolean(item.taxable);

  return STARTER_PRESETS.some(
    (preset) =>
      preset.name === name &&
      preset.description === description &&
      preset.unitType === unitType &&
      Math.abs(preset.defaultUnitPrice - price) < 0.0001 &&
      preset.taxable === taxable
  );
}

function isUntouchedString(
  value: string | undefined,
  acmeDefault: string,
  blankDefault = ''
): boolean {
  if (value === undefined) return true;
  const trimmed = value.trim();
  return trimmed === acmeDefault.trim() || trimmed === blankDefault.trim();
}

function normalizeWebsiteForDefaultCompare(value: string | undefined): string | undefined {
  if (value === undefined) return undefined;
  return value.trim().replace(/\/+$/, '');
}

export function isProfileCustomized(
  profile: MigrationProfileInput | null | undefined
): boolean {
  if (!profile) return false;

  if (profile.logoBase64 && profile.logoBase64.trim().length > 0) {
    return true;
  }

  const def = DEFAULT_BUSINESS_PROFILE;
  if (!isUntouchedString(profile.name, def.name)) return true;
  if (!isUntouchedString(profile.ownerName, def.ownerName)) return true;
  if (!isUntouchedString(profile.email, def.email)) return true;
  if (!isUntouchedString(profile.phone, def.phone)) return true;
  if (
    !isUntouchedString(
      normalizeWebsiteForDefaultCompare(profile.website),
      normalizeWebsiteForDefaultCompare(def.website) ?? ''
    )
  ) {
    return true;
  }
  if (!isUntouchedString(profile.address, def.address)) return true;
  if (!isUntouchedString(profile.taxId, def.taxId ?? '')) return true;
  if (!isUntouchedString(profile.defaultNotes, def.defaultNotes)) return true;
  if (!isUntouchedString(profile.defaultTerms, def.defaultTerms)) return true;
  if (!isUntouchedString(profile.defaultPaymentTerms, def.defaultPaymentTerms, 'Net 15 Days')) {
    return true;
  }
  if (!isUntouchedString(profile.defaultCurrency, def.defaultCurrency, 'USD')) {
    return true;
  }
  if (
    profile.defaultTaxRate !== undefined &&
    Math.abs(profile.defaultTaxRate - def.defaultTaxRate) > 0.0001 &&
    Math.abs(profile.defaultTaxRate - 0) > 0.0001
  ) {
    return true;
  }
  if (
    profile.defaultTemplateStyle &&
    profile.defaultTemplateStyle !== 'classic'
  ) {
    return true;
  }
  if (
    profile.defaultInvoiceLanguage &&
    profile.defaultInvoiceLanguage !== 'en'
  ) {
    return true;
  }

  const paymentLinkCheck = sanitizeMigrationPaymentLink(
    readOptionalProfileString(profile, 'defaultPaymentLink')
  );
  if (paymentLinkCheck.value && paymentLinkCheck.value.length > 0) {
    return true;
  }
  const paymentInstructions = sanitizeMigrationPaymentInstructions(
    readOptionalProfileString(profile, 'defaultPaymentInstructions')
  );
  if (paymentInstructions && paymentInstructions.length > 0) {
    return true;
  }
  const accentColor = sanitizeProfileAccentColor(
    readOptionalProfileString(profile, 'brandAccentColor')
  );
  if (accentColor && accentColor.toLowerCase() !== '#111827') {
    return true;
  }
  const prefix = sanitizeProfileInvoicePrefix(
    readOptionalProfileString(profile, 'invoiceNumberPrefix')
  );
  if (prefix !== undefined && prefix !== '' && prefix !== 'INV-') {
    return true;
  }

  return false;
}

/**
 * Server-side substantive local data guard (checks whether a local workspace holds real user data).
 */
export function hasSubstantiveLocalData(
  payload: Pick<
    MigrationImportInput,
    'businessProfile' | 'clients' | 'items' | 'invoices'
  >
): boolean {
  if ((payload.invoices?.length ?? 0) >= 1) return true;
  if ((payload.clients?.length ?? 0) >= 1) return true;
  if ((payload.items ?? []).some((item) => !isStarterPresetItem(item))) return true;
  if (isProfileCustomized(payload.businessProfile)) return true;
  return false;
}

function deterministicLocalId(prefix: string, fields: unknown[]): string {
  const hash = createHash('sha256')
    .update(JSON.stringify(fields))
    .digest('hex')
    .slice(0, 24);
  return `${prefix}_${hash}`;
}

function safeTimestamp(raw: string | undefined, fallback: Date): Date {
  if (!raw) return fallback;
  const parsed = new Date(raw);
  return Number.isNaN(parsed.getTime()) ? fallback : parsed;
}

function validCurrencyCode(raw: string | undefined): string | null {
  if (!raw) return null;
  const upper = raw.trim().toUpperCase();
  return CURRENCY_RE.test(upper) ? upper : null;
}

function resolveIssueDate(inv: MigrationInvoiceInput, now: Date): string {
  const trimmedDate = (inv.date ?? '').trim();
  if (trimmedDate && isValidIsoCalendarDate(trimmedDate)) {
    return trimmedDate;
  }
  if (inv.createdAt) {
    const candidate = inv.createdAt.trim().slice(0, 10);
    if (isValidIsoCalendarDate(candidate)) return candidate;
  }
  return now.toISOString().slice(0, 10);
}

function resolveDueDate(inv: MigrationInvoiceInput): string | null {
  const trimmed = (inv.dueDate ?? '').trim();
  return isValidIsoCalendarDate(trimmed) ? trimmed : null;
}

export async function runMigrationImport(
  ctx: OrgContext,
  payload: MigrationImportInput,
  opts: { now?: Date } = {}
): Promise<MigrationImportResult> {
  const now = opts.now ?? new Date();
  const db = getDb();
  const storage = getObjectStorage();
  const warnings: string[] = [];

  const imported = { profile: false, clients: 0, items: 0, invoices: 0 };
  const skippedDuplicates = { clients: 0, items: 0, invoices: 0 };
  const skippedDueToLimit = { clients: 0, items: 0, invoices: 0 };
  const renamedInvoices: Array<{ original: string; renamedTo: string }> = [];
  let skippedStarterPresets = 0;

  // Pre-transaction logo sanitization & upload (chunk 0 only)
  let uploadedLogoKey: string | null = null;
  let previousLogoKeyToDelete: string | null = null;

  if (
    payload.chunkIndex === 0 &&
    payload.businessProfile?.logoBase64 &&
    payload.businessProfile.logoBase64.trim().length > 0
  ) {
    try {
      const rawBuf = decodeLogoDataUrl(payload.businessProfile.logoBase64);
      const sanitizedPng = await sanitizeLogoBuffer(rawBuf);
      const key = makeLogoStorageKey(ctx.organization.id);
      await storage.put(key, sanitizedPng, 'image/png');
      uploadedLogoKey = key;
    } catch (err) {
      if (err instanceof ApiError) {
        warnings.push(`Could not import business logo: ${err.message}`);
      } else {
        console.error('[migration] logo import error:', sanitizeErrorForLog(err));
        warnings.push('Could not import business logo; all other data was imported.');
      }
    }
  }

  // Pre-transaction signature sanitization (avoids holding lockOrgForUpdate during sharp decode)
  const preValidatedSignatures = new Map<
    number,
    { approvedAt: Date; sig: ValidatedEstimateSignature }
  >();
  for (let idx = 0; idx < payload.invoices.length; idx += 1) {
    const inv = payload.invoices[idx];
    if (!inv.estimateApprovedAt) continue;
    const parsedApproved = new Date(inv.estimateApprovedAt);
    if (Number.isNaN(parsedApproved.getTime())) continue;
    const approverCandidate =
      inv.estimateApprovedBy?.trim() ||
      (inv.estimateSignatureType !== 'drawn'
        ? inv.estimateSignatureData?.trim()
        : '') ||
      '';
    if (!approverCandidate) continue;
    try {
      const validatedSig = await validateAndSanitizeEstimateSignature({
        approverName: approverCandidate,
        signatureType: inv.estimateSignatureType ?? undefined,
        signatureData: inv.estimateSignatureData ?? undefined,
        signerTitle: inv.estimateSignerTitle ?? undefined,
      });
      preValidatedSignatures.set(idx, { approvedAt: parsedApproved, sig: validatedSig });
    } catch (sigErr) {
      if (sigErr instanceof ApiError) {
        warnings.push(
          `Skipped invalid signature data on imported ${inv.invoiceNumber ?? 'document'}: ${sigErr.message}`
        );
      } else {
        console.error('[migration] signature validation error:', sanitizeErrorForLog(sigErr));
        warnings.push(
          `Skipped invalid signature data on imported ${inv.invoiceNumber ?? 'document'}: invalid signature`
        );
      }
    }
  }

  let finalOrgState: typeof schema.organization.$inferSelect = ctx.organization;

  try {
    await db.transaction(async (tx) => {
      const scoped = withOrgScope(ctx.organization.id, tx);
      const lockedOrg = await scoped.lockOrgForUpdate();
      if (!lockedOrg) {
        throw new Error('Workspace not found');
      }
      finalOrgState = lockedOrg;

      const effectivePlan = getEffectivePlan(lockedOrg, now);

      // Legacy cardless migration trial retired; Pro trials require Dodo's IP-gated 7-day checkout.
      if (
        payload.chunkIndex === 0 &&
        payload.claimTrial &&
        effectivePlan === 'free' &&
        !getTrialInfo(lockedOrg, now).active
      ) {
        warnings.push(
          'Your data was imported cleanly. The legacy migration trial has been retired — start a 7-day free Pro trial anytime from /pricing.'
        );
      }

      // Step B: Business Profile (chunk 0 only)
      let defaultProfile = await scoped.getDefaultProfile();
      if (
        payload.chunkIndex === 0 &&
        payload.businessProfile &&
        isProfileCustomized(payload.businessProfile)
      ) {
        const p = payload.businessProfile;
        const currCode =
          validCurrencyCode(p.defaultCurrency) ||
          defaultProfile?.defaultCurrency.trim() ||
          'USD';
        const currSymbol = resolveCurrencySymbol(
          currCode,
          p.defaultCurrencySymbol,
          defaultProfile?.defaultCurrencySymbol || '$'
        );
        const taxRateBps =
          p.defaultTaxRate !== undefined
            ? percentToBps(p.defaultTaxRate)
            : (defaultProfile?.defaultTaxRateBps ?? 0);

        const paymentLinkCheck = sanitizeMigrationPaymentLink(
          readOptionalProfileString(p, 'defaultPaymentLink')
        );
        if (paymentLinkCheck.invalid) {
          warnings.push(
            'Skipped invalid defaultPaymentLink in business profile; only https://, http://, or upi:// URLs are allowed.'
          );
        }
        const nextDefaultPaymentLink =
          paymentLinkCheck.value ?? defaultProfile?.defaultPaymentLink ?? '';
        const nextDefaultPaymentInstructions =
          sanitizeMigrationPaymentInstructions(
            readOptionalProfileString(p, 'defaultPaymentInstructions')
          ) ??
          defaultProfile?.defaultPaymentInstructions ??
          '';
        const currentAccent = (defaultProfile?.brandAccentColor ?? '#111827').toLowerCase();
        const currentPrefix = defaultProfile?.invoiceNumberPrefix ?? 'INV-';
        const candidateAccent =
          sanitizeProfileAccentColor(readOptionalProfileString(p, 'brandAccentColor')) ??
          currentAccent;
        const candidatePrefix =
          sanitizeProfileInvoicePrefix(readOptionalProfileString(p, 'invoiceNumberPrefix')) ??
          currentPrefix;

        let nextBrandAccentColor = candidateAccent;
        let nextInvoiceNumberPrefix = candidatePrefix;
        // Enforce same Free-tier grandfather gate as PUT /api/v1/profile so backup import cannot bypass it.
        if (effectivePlan === 'free') {
          const isNewAccent =
            candidateAccent.toLowerCase() !== '#111827' &&
            candidateAccent.toLowerCase() !== currentAccent;
          if (isNewAccent) {
            nextBrandAccentColor = currentAccent;
            warnings.push(
              'Skipped custom brandAccentColor on Free plan; upgrade to Pro or Business to change brand colors.'
            );
          }
          const isNewPrefix =
            candidatePrefix !== 'INV-' && candidatePrefix !== currentPrefix;
          if (isNewPrefix) {
            nextInvoiceNumberPrefix = currentPrefix;
            warnings.push(
              'Skipped custom invoiceNumberPrefix on Free plan; upgrade to Pro or Business to change invoice prefixes.'
            );
          }
        }

        const nextLogoKey = uploadedLogoKey ?? defaultProfile?.logoStorageKey ?? null;
        const nextLogoContentType = uploadedLogoKey
          ? 'image/png'
          : (defaultProfile?.logoContentType ?? null);
        const nextLogoUpdatedAt = uploadedLogoKey
          ? now
          : (defaultProfile?.logoUpdatedAt ?? null);

        if (
          uploadedLogoKey &&
          defaultProfile?.logoStorageKey &&
          defaultProfile.logoStorageKey !== uploadedLogoKey
        ) {
          previousLogoKeyToDelete = defaultProfile.logoStorageKey;
        }

        const nextEmail = (p.email ?? defaultProfile?.email ?? ctx.user.email).trim();
        const normalizedNextEmail = nextEmail.toLowerCase();
        const normalizedPrevEmail = (defaultProfile?.email ?? '').trim().toLowerCase();
        const normalizedSignedInEmail = ctx.user.email.trim().toLowerCase();
        const emailChanged = !defaultProfile || normalizedNextEmail !== normalizedPrevEmail;
        const matchesSignedInEmail =
          normalizedNextEmail.length > 0 && normalizedNextEmail === normalizedSignedInEmail;

        if (defaultProfile) {
          const [updatedProfile] = await tx
            .update(schema.businessProfiles)
            .set({
              name: p.name ?? defaultProfile.name,
              ownerName: p.ownerName ?? defaultProfile.ownerName,
              email: nextEmail,
              phone: p.phone ?? defaultProfile.phone,
              website: p.website ?? defaultProfile.website,
              address: p.address ?? defaultProfile.address,
              taxId: p.taxId ?? defaultProfile.taxId,
              logoStorageKey: nextLogoKey,
              logoContentType: nextLogoContentType,
              logoUpdatedAt: nextLogoUpdatedAt,
              defaultCurrency: currCode,
              defaultCurrencySymbol: currSymbol,
              defaultTaxRateBps: taxRateBps,
              defaultPaymentTerms:
                p.defaultPaymentTerms ?? defaultProfile.defaultPaymentTerms,
              defaultNotes: p.defaultNotes ?? defaultProfile.defaultNotes,
              defaultTerms: p.defaultTerms ?? defaultProfile.defaultTerms,
              defaultTemplateStyle:
                (p.defaultTemplateStyle as PdfTemplateStyle | undefined) ??
                defaultProfile.defaultTemplateStyle,
              defaultInvoiceLanguage:
                (p.defaultInvoiceLanguage as InvoiceLanguage | undefined) ??
                defaultProfile.defaultInvoiceLanguage,
              defaultPaymentLink: nextDefaultPaymentLink,
              defaultPaymentInstructions: nextDefaultPaymentInstructions,
              brandAccentColor: nextBrandAccentColor,
              invoiceNumberPrefix: nextInvoiceNumberPrefix,
              ...(emailChanged
                ? {
                    emailVerified: matchesSignedInEmail,
                    emailVerifyTokenHash: null,
                    emailVerifyPending: null,
                    emailVerifyExpiresAt: null,
                  }
                : {}),
              updatedAt: now,
            })
            .where(
              scoped.whereOrg(
                schema.businessProfiles,
                eq(schema.businessProfiles.id, defaultProfile.id)
              )
            )
            .returning();
          defaultProfile = updatedProfile ?? defaultProfile;
        } else {
          const [insertedProfile] = await tx
            .insert(schema.businessProfiles)
            .values({
              organizationId: ctx.organization.id,
              name: p.name ?? '',
              ownerName: p.ownerName ?? '',
              email: nextEmail,
              phone: p.phone ?? '',
              website: p.website ?? '',
              address: p.address ?? '',
              taxId: p.taxId ?? '',
              logoStorageKey: nextLogoKey,
              logoContentType: nextLogoContentType,
              logoUpdatedAt: nextLogoUpdatedAt,
              defaultCurrency: currCode,
              defaultCurrencySymbol: currSymbol,
              defaultTaxRateBps: taxRateBps,
              defaultPaymentTerms: p.defaultPaymentTerms ?? 'Net 15 Days',
              defaultNotes: p.defaultNotes ?? '',
              defaultTerms: p.defaultTerms ?? '',
              defaultTemplateStyle: p.defaultTemplateStyle ?? 'classic',
              defaultInvoiceLanguage: p.defaultInvoiceLanguage ?? 'en',
              defaultPaymentLink: nextDefaultPaymentLink,
              defaultPaymentInstructions: nextDefaultPaymentInstructions,
              brandAccentColor: nextBrandAccentColor,
              invoiceNumberPrefix: nextInvoiceNumberPrefix,
              emailVerified: matchesSignedInEmail,
              isDefault: true,
            })
            .returning();
          defaultProfile = insertedProfile ?? null;
        }
        imported.profile = true;
        await writeAuditLog(
          {
            organizationId: ctx.organization.id,
            actorUserId: ctx.user.id,
            actorType: 'user',
            actorRole: ctx.role,
            action: 'profile.updated',
            entityType: 'business_profile',
            entityId: defaultProfile?.id ?? ctx.organization.id,
            diff: {
              source: payload.source,
              imported: true,
              emailChanged,
            },
          },
          tx
        );
      } else if (uploadedLogoKey) {
        // Profile was not imported (e.g., invalid/untouched edge case) -> clean up unused upload
        previousLogoKeyToDelete = uploadedLogoKey;
        uploadedLogoKey = null;
      }

      // Step C: Clients (idempotent via (organization_id, external_local_id))
      const existingClients = await tx
        .select({
          id: schema.clients.id,
          externalLocalId: schema.clients.externalLocalId,
        })
        .from(schema.clients)
        .where(scoped.eqOrg(schema.clients));

      const existingClientExtIds = new Set<string>();
      const localClientToCloudId = new Map<string, string>();
      const cloudClientIds = new Set<string>();
      for (const c of existingClients) {
        cloudClientIds.add(c.id);
        if (c.externalLocalId) {
          existingClientExtIds.add(c.externalLocalId);
          localClientToCloudId.set(c.externalLocalId, c.id);
        }
      }

      let currentClientCount = existingClients.length;
      for (const c of payload.clients as MigrationClientInput[]) {
        const trimmedName = (c.name ?? '').trim();
        if (!trimmedName) continue;

        const extId =
          c.id?.trim() ||
          deterministicLocalId('cli', [trimmedName, c.email ?? '', c.company ?? '']);

        if (existingClientExtIds.has(extId)) {
          skippedDuplicates.clients++;
          continue;
        }

        if (
          effectivePlan === 'free' &&
          currentClientCount >= FREE_CLOUD_LIMITS.maxClients
        ) {
          skippedDueToLimit.clients++;
          continue;
        }

        const inserted = await tx
          .insert(schema.clients)
          .values({
            organizationId: ctx.organization.id,
            externalLocalId: extId,
            name: trimmedName,
            company: c.company ?? '',
            email: (c.email ?? '').trim(),
            phone: c.phone ?? '',
            phoneE164: normalizePhoneE164(c.phone),
            taxId: c.taxId ?? '',
            address: c.address ?? '',
            notes: c.notes ?? '',
            createdAt: safeTimestamp(c.createdAt, now),
            updatedAt: safeTimestamp(c.updatedAt, now),
          })
          .onConflictDoNothing({
            target: [schema.clients.organizationId, schema.clients.externalLocalId],
          })
          .returning({ id: schema.clients.id });

        if (inserted[0]) {
          imported.clients++;
          currentClientCount++;
          existingClientExtIds.add(extId);
          localClientToCloudId.set(extId, inserted[0].id);
          cloudClientIds.add(inserted[0].id);
        } else {
          skippedDuplicates.clients++;
        }
      }

      // Step D: Reusable Items (skip unmodified starter presets by default)
      const existingItems = await tx
        .select({ externalLocalId: schema.reusableItems.externalLocalId })
        .from(schema.reusableItems)
        .where(scoped.eqOrg(schema.reusableItems));

      const existingItemExtIds = new Set<string>();
      for (const it of existingItems) {
        if (it.externalLocalId) existingItemExtIds.add(it.externalLocalId);
      }

      let currentItemCount = existingItems.length;
      const itemCurrency =
        validCurrencyCode(payload.businessProfile?.defaultCurrency) ||
        defaultProfile?.defaultCurrency.trim() ||
        'USD';

      for (const item of payload.items as MigrationItemInput[]) {
        const trimmedName = (item.name ?? '').trim();
        if (!trimmedName) continue;

        if (payload.skipUnmodifiedStarterPresets && isStarterPresetItem(item)) {
          skippedStarterPresets++;
          continue;
        }

        const extId =
          item.id?.trim() ||
          deterministicLocalId('itm', [
            trimmedName,
            item.description ?? '',
            item.unitType ?? 'hour',
            item.defaultUnitPrice ?? 0,
          ]);

        if (existingItemExtIds.has(extId)) {
          skippedDuplicates.items++;
          continue;
        }

        if (
          effectivePlan === 'free' &&
          currentItemCount >= FREE_CLOUD_LIMITS.maxItems
        ) {
          skippedDueToLimit.items++;
          continue;
        }

        const inserted = await tx
          .insert(schema.reusableItems)
          .values({
            organizationId: ctx.organization.id,
            externalLocalId: extId,
            name: trimmedName,
            description: item.description ?? '',
            unitType: (item.unitType ?? 'hour').trim() || 'hour',
            currencyCode: itemCurrency,
            defaultUnitPriceMu: toMinorUnits(item.defaultUnitPrice ?? 0, itemCurrency),
            taxable: Boolean(item.taxable),
            createdAt: safeTimestamp(item.createdAt, now),
            updatedAt: safeTimestamp(item.updatedAt, now),
          })
          .onConflictDoNothing({
            target: [
              schema.reusableItems.organizationId,
              schema.reusableItems.externalLocalId,
            ],
          })
          .returning({ id: schema.reusableItems.id });

        if (inserted[0]) {
          imported.items++;
          currentItemCount++;
          existingItemExtIds.add(extId);
        } else {
          skippedDuplicates.items++;
        }
      }

      // Step E: Invoices + Line Items
      const existingInvoices = await tx
        .select({
          externalLocalId: schema.invoices.externalLocalId,
          invoiceNumber: schema.invoices.invoiceNumber,
        })
        .from(schema.invoices)
        .where(scoped.eqOrg(schema.invoices));

      const existingInvoiceExtIds = new Set<string>();
      const existingInvoiceNumbers = new Set<string>();
      for (const inv of existingInvoices) {
        if (inv.externalLocalId) existingInvoiceExtIds.add(inv.externalLocalId);
        existingInvoiceNumbers.add(inv.invoiceNumber);
      }

      let currentInvoiceCount = existingInvoices.length;
      const dualPolicy =
        effectivePlan === 'business'
          ? parseDualApprovalPolicy(lockedOrg.metadata)
          : null;
      const defaultCurrencyCode = (defaultProfile?.defaultCurrency || 'USD')
        .trim()
        .toUpperCase();
      const fallbackCurrency =
        validCurrencyCode(payload.businessProfile?.defaultCurrency) ||
        defaultProfile?.defaultCurrency.trim() ||
        'USD';
      const fallbackCurrencySymbol = resolveCurrencySymbol(
        fallbackCurrency,
        payload.businessProfile?.defaultCurrencySymbol,
        defaultProfile?.defaultCurrencySymbol || '$'
      );

      for (let invIdx = 0; invIdx < payload.invoices.length; invIdx += 1) {
        const inv = payload.invoices[invIdx] as MigrationInvoiceInput;
        const rawNumber = (inv.invoiceNumber ?? '').trim() || 'INV-0001';
        const extId =
          inv.id?.trim() ||
          deterministicLocalId('inv', [
            rawNumber,
            inv.date ?? '',
            inv.clientName ?? '',
            inv.createdAt ?? '',
          ]);

        if (existingInvoiceExtIds.has(extId)) {
          skippedDuplicates.invoices++;
          continue;
        }

        if (
          effectivePlan === 'free' &&
          currentInvoiceCount >= FREE_CLOUD_LIMITS.maxInvoices
        ) {
          skippedDueToLimit.invoices++;
          continue;
        }

        // Resolve invoice number collision cleanly without overwriting existing cloud invoices
        let finalNumber = rawNumber;
        if (existingInvoiceNumbers.has(finalNumber)) {
          let suffix = 2;
          while (existingInvoiceNumbers.has(`${rawNumber}-IMP${suffix}`)) {
            suffix++;
          }
          finalNumber = `${rawNumber}-IMP${suffix}`;
          renamedInvoices.push({ original: rawNumber, renamedTo: finalNumber });
          warnings.push(
            `Invoice ${rawNumber} was renamed to ${finalNumber} because ${rawNumber} already exists in your cloud workspace.`
          );
        }

        // Remap local clientId -> cloud UUID (or keep valid cloud UUID; else null)
        let resolvedClientId: string | null = null;
        if (inv.clientId) {
          const trimmedCid = inv.clientId.trim();
          if (localClientToCloudId.has(trimmedCid)) {
            resolvedClientId = localClientToCloudId.get(trimmedCid)!;
          } else if (cloudClientIds.has(trimmedCid)) {
            resolvedClientId = trimmedCid;
          }
        }

        const currencyCode =
          validCurrencyCode(inv.currencyCode) || fallbackCurrency;
        const currencySymbol = resolveCurrencySymbol(
          currencyCode,
          inv.currencySymbol,
          fallbackCurrencySymbol
        );

        const issueDate = resolveIssueDate(inv, now);
        const dueDate = resolveDueDate(inv);
        const serviceDate = sanitizeISODate(inv.serviceDate, '') || undefined;
        const baseSnapshot = buildIssuerSnapshot(defaultProfile, {
          documentType: inv.documentType,
          serviceDate,
          reverseCharge: inv.reverseCharge,
          smallBusinessExempt: inv.smallBusinessExempt,
          secondaryTaxLabel: inv.secondaryTaxLabel,
          secondaryTaxRate: inv.secondaryTaxRate,
          lateFeeOptOut: inv.lateFeeOptOut,
          agreementTitle: inv.agreementTitle,
          agreementBody: inv.agreementBody,
        });

        let validAgreementAcceptedAt: string | undefined;
        if (baseSnapshot?.agreementBody && inv.agreementAcceptedAt) {
          const parsedAccepted = new Date(inv.agreementAcceptedAt);
          if (!Number.isNaN(parsedAccepted.getTime())) {
            validAgreementAcceptedAt = parsedAccepted.toISOString();
          }
        }
        const issuerSnapshot =
          validAgreementAcceptedAt && baseSnapshot
            ? { ...baseSnapshot, agreementAcceptedAt: validAgreementAcceptedAt }
            : baseSnapshot;

        const preSig = preValidatedSignatures.get(invIdx);
        const estimateApprovedAt: Date | null = preSig ? preSig.approvedAt : null;
        const estimateApprovedBy: string | null = preSig ? preSig.sig.approverName : null;
        const estimateSignatureType: 'typed' | 'drawn' | null = preSig
          ? preSig.sig.signatureType
          : null;
        const estimateSignatureData: string | null = preSig
          ? preSig.sig.signatureData
          : null;
        const estimateSignerTitle: string | null = preSig ? preSig.sig.signerTitle : null;

        const normalizedLines: LineItem[] = (inv.lineItems ?? []).map((li, idx) => {
          const rawQty = li.quantity ?? 1;
          const safeQty = Number.isFinite(rawQty) ? Math.max(0, rawQty) : 1;
          const rawPrice = li.unitPrice ?? 0;
          const safePrice = Number.isFinite(rawPrice) ? Math.max(0, rawPrice) : 0;
          const rawDisc = li.discount ?? 0;
          const safeDisc = Number.isFinite(rawDisc) ? Math.max(0, rawDisc) : 0;
          return {
            id: li.id || `line-${idx}`,
            description: li.description ?? '',
            quantity: milliToQuantity(quantityToMilli(safeQty)),
            unitType: li.unitType ?? 'hour',
            unitPrice: fromMinorUnits(toMinorUnits(safePrice, currencyCode), currencyCode),
            discount: fromMinorUnits(toMinorUnits(safeDisc, currencyCode), currencyCode),
            taxable: Boolean(li.taxable),
          };
        });

        const discountType = inv.invoiceDiscountType ?? 'flat';
        const rawDiscountVal =
          discountType === 'percent'
            ? Math.min(100, inv.invoiceDiscountValue ?? 0)
            : (inv.invoiceDiscountValue ?? 0);

        const taxMode: 'exclusive' | 'inclusive' =
          inv.taxMode === 'inclusive' ? 'inclusive' : 'exclusive';
        const withholdingRateBps = inv.withholdingRateBps ?? 0;

        const totals = calculateInvoiceTotals(
          normalizedLines,
          discountType,
          rawDiscountVal,
          inv.taxRate ?? 0,
          inv.shippingFee ?? 0,
          inv.amountPaid ?? 0,
          inv.status ?? 'Draft',
          currencyCode,
          {
            reverseCharge: inv.reverseCharge,
            smallBusinessExempt: inv.smallBusinessExempt,
            secondaryTaxRate: inv.secondaryTaxRate,
            taxInclusive: taxMode === 'inclusive',
            withholdingTaxRate: bpsToPercent(withholdingRateBps),
            ratePpm: inv.taxRatePpm,
          }
        );

        const grandTotalMu = toMinorUnits(totals.grandTotal, currencyCode);
        const netPayableMu = computeNetPayableMu(grandTotalMu, withholdingRateBps);
        const rawStatus = inv.status ?? 'Draft';
        const rawAmountPaidMu =
          rawStatus === 'Paid'
            ? netPayableMu
            : Math.max(0, toMinorUnits(inv.amountPaid ?? 0, currencyCode));
        const amountPaidMu = Math.min(netPayableMu, rawAmountPaidMu);
        const normalizedStatus: typeof schema.invoices.$inferSelect.status =
          rawStatus === 'Cancelled'
            ? 'Cancelled'
            : netPayableMu > 0 && amountPaidMu >= netPayableMu
              ? 'Paid'
              : rawStatus === 'Paid' && netPayableMu > 0 && amountPaidMu < netPayableMu
                ? 'Sent'
                : rawStatus;
        const isCancelled = normalizedStatus === 'Cancelled';
        const balanceDueMu =
          isCancelled || normalizedStatus === 'Paid'
            ? 0
            : Math.max(0, netPayableMu - amountPaidMu);

        let finalStatus = normalizedStatus;
        const finalAmountPaidMu = amountPaidMu;
        const finalBalanceDueMu = balanceDueMu;
        let downgradedFromStatus: string | null = null;
        const isLiveStatus =
          normalizedStatus === 'Sent' ||
          normalizedStatus === 'Viewed' ||
          normalizedStatus === 'Overdue' ||
          normalizedStatus === 'Paid';
        if (
          isLiveStatus &&
          dualPolicy?.enabled &&
          requiresDualApproval(
            dualPolicy,
            grandTotalMu,
            issuerSnapshot?.documentType,
            currencyCode,
            defaultCurrencyCode
          )
        ) {
          downgradedFromStatus = normalizedStatus;
          finalStatus = 'Draft';
          warnings.push(
            amountPaidMu > 0
              ? `Invoice ${finalNumber} was imported as Draft with its historical settlement preserved because it meets your Dual Approval threshold (${ctx.role} import) and requires teammate approval before issuing.`
              : `Invoice ${finalNumber} was imported as Draft because it meets your Dual Approval threshold (${ctx.role} import) and requires teammate approval before issuing.`
          );
        }

        const issueDateFallback = new Date(`${issueDate}T00:00:00.000Z`);
        const importTsFallback = Number.isNaN(issueDateFallback.getTime())
          ? now
          : issueDateFallback;

        const [insertedInv] = await tx
          .insert(schema.invoices)
          .values({
            organizationId: ctx.organization.id,
            createdByUserId: ctx.user.id,
            businessProfileId: defaultProfile?.id ?? null,
            clientId: resolvedClientId,
            externalLocalId: extId,
            invoiceNumber: finalNumber,
            publicToken: generatePublicToken(),
            status: finalStatus,
            ...(isCancelled
              ? {
                  voidedAt: safeTimestamp(inv.updatedAt, importTsFallback),
                  voidReason: 'Imported as Cancelled',
                }
              : {}),
            issueDate,
            dueDate,
            paymentTerms: inv.paymentTerms ?? 'Net 15 Days',
            currencyCode,
            currencySymbol,
            templateStyle:
              inv.templateStyle ||
              (defaultProfile?.defaultTemplateStyle as PdfTemplateStyle) ||
              'classic',
            invoiceLanguage:
              inv.invoiceLanguage ||
              (defaultProfile?.defaultInvoiceLanguage.trim() as InvoiceLanguage) ||
              'en',
            clientSnapshot: {
              name: inv.clientName ?? '',
              company: inv.clientCompany || undefined,
              email: inv.clientEmail || undefined,
              phone: inv.clientPhone || undefined,
              taxId: inv.clientTaxId || undefined,
              address: inv.clientAddress ?? '',
            },
            issuerSnapshot,
            projectTitle: inv.projectTitle ?? '',
            poNumber: inv.poNumber ?? '',
            discountType,
            discountValue:
              discountType === 'percent'
                ? percentToBps(rawDiscountVal)
                : toMinorUnits(rawDiscountVal, currencyCode),
            taxRateBps: percentToBps(inv.taxRate ?? 0),
            taxRatePpm:
              typeof inv.taxRatePpm === 'number'
                ? inv.taxRatePpm
                : percentToPpm(inv.taxRate ?? 0),
            shippingFeeMu: toMinorUnits(inv.shippingFee ?? 0, currencyCode),
            subtotalMu: toMinorUnits(totals.subtotal, currencyCode),
            discountTotalMu: toMinorUnits(totals.discountTotal, currencyCode),
            taxableSubtotalMu: toMinorUnits(totals.taxableSubtotal, currencyCode),
            taxTotalMu: toMinorUnits(totals.taxTotal, currencyCode),
            grandTotalMu,
            amountPaidMu: finalAmountPaidMu,
            balanceDueMu: finalBalanceDueMu,
            notes: inv.notes ?? '',
            paymentInstructions: inv.paymentInstructions ?? '',
            paymentLink: sanitizeMigrationPaymentLink(inv.paymentLink).value ?? '',
            terms: inv.terms ?? '',
            taxMode,
            withholdingRateBps,
            depositRequiredMu:
              inv.depositRequired && inv.depositRequired > 0
                ? toMinorUnits(inv.depositRequired, currencyCode)
                : null,
            reminderEnabled: inv.reminderEnabled ?? true,
            estimateApprovedAt,
            estimateApprovedBy,
            estimateSignatureType,
            estimateSignatureData,
            estimateSignerTitle,
            createdAt: safeTimestamp(inv.createdAt, importTsFallback),
            updatedAt: safeTimestamp(inv.updatedAt, importTsFallback),
          })
          .returning({ id: schema.invoices.id });

        if (insertedInv && normalizedLines.length > 0) {
          await tx.insert(schema.invoiceLineItems).values(
            normalizedLines.map((li, position) => ({
              invoiceId: insertedInv.id,
              organizationId: ctx.organization.id,
              position,
              description: li.description,
              quantityMilli: quantityToMilli(li.quantity),
              unitType: li.unitType,
              unitPriceMu: toMinorUnits(li.unitPrice, currencyCode),
              discountMu: toMinorUnits(li.discount, currencyCode),
              taxable: li.taxable,
            }))
          );
        }

        if (insertedInv) {
          await writeAuditLog(
            {
              organizationId: ctx.organization.id,
              actorUserId: ctx.user.id,
              actorType: 'user',
              actorRole: ctx.role,
              action: 'invoice.created',
              entityType: 'invoice',
              entityId: insertedInv.id,
              diff: {
                source: payload.source,
                imported: true,
                invoiceNumber: finalNumber,
                status: finalStatus,
                grandTotalMu,
                ...(downgradedFromStatus ? { downgradedFromStatus } : {}),
              },
            },
            tx
          );
        }

        existingInvoiceExtIds.add(extId);
        existingInvoiceNumbers.add(finalNumber);
        imported.invoices++;
        currentInvoiceCount++;
      }
    });
  } catch (err) {
    // Rollback any newly uploaded logo blob so failed transactions never leave orphaned objects
    if (uploadedLogoKey) {
      await storage.delete(uploadedLogoKey).catch((delErr) => {
        console.error('[migration] failed rolling back uploaded logo:', sanitizeErrorForLog(delErr));
      });
    }
    throw err;
  }

  // Post-commit best-effort cleanup of replaced logo
  if (previousLogoKeyToDelete) {
    await storage.delete(previousLogoKeyToDelete).catch((delErr) => {
      console.error('[migration] failed cleaning up previous logo:', sanitizeErrorForLog(delErr));
    });
  }

  if (
    skippedDueToLimit.clients > 0 ||
    skippedDueToLimit.items > 0 ||
    skippedDueToLimit.invoices > 0
  ) {
    warnings.push(
      'Some items were not imported because your Free workspace reached its cloud storage limit. Upgrade to Pro to import everything.'
    );
  }

  const finalEffectivePlan = getEffectivePlan(finalOrgState, now);
  const trialInfo = getTrialInfo(finalOrgState, now);

  return {
    imported,
    skippedDuplicates,
    skippedStarterPresets,
    skippedDueToLimit,
    renamedInvoices,
    warnings,
    trial: {
      activated: false,
      active: trialInfo.active,
      endsAt: trialInfo.endsAt,
      daysRemaining: trialInfo.daysRemaining,
    },
    effectivePlan: finalEffectivePlan === 'guest' ? 'free' : finalEffectivePlan,
  };
}
