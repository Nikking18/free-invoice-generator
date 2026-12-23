import { eq } from 'drizzle-orm';
import { DEFAULT_BUSINESS_PROFILE } from '../../../../lib/storage';
import { writeAuditLog } from '../../../../lib/server/audit';
import { getDb } from '../../../../lib/server/db';
import * as schema from '../../../../lib/server/db/schema';
import {
  ApiError,
  assertSameOrigin,
  handleApiError,
  jsonNoStore,
  parseJsonBody,
} from '../../../../lib/server/http';
import { percentToBps } from '../../../../lib/server/money';
import { ProfileUpdateSchema } from '../../../../lib/server/schemas';
import { resolveCurrencySymbol, serializeProfile } from '../../../../lib/server/serializers';
import { assertPermission } from '../../../../lib/server/permissions';
import { requireOrgContext } from '../../../../lib/server/session';
import { getObjectStorage } from '../../../../lib/server/storage';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    const ctx = await requireOrgContext(req);
    const profileRow = await ctx.scoped.getDefaultProfile();
    return jsonNoStore({ profile: serializeProfile(profileRow) });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PUT(req: Request) {
  try {
    assertSameOrigin(req);
    const ctx = await requireOrgContext(req);
    assertPermission(ctx, 'profile:write');

    const input = await parseJsonBody(req, ProfileUpdateSchema, 256_000);
    const db = getDb();
    const existing = await ctx.scoped.getDefaultProfile();
    const now = new Date();

    const DEFAULT_ACCENT_COLOR = '#111827';
    const DEFAULT_INVOICE_PREFIX = 'INV-';
    const requestedAccent = (input.brandAccentColor || DEFAULT_ACCENT_COLOR).toLowerCase();
    const requestedPrefix = input.invoiceNumberPrefix || DEFAULT_INVOICE_PREFIX;
    const existingAccent = (existing?.brandAccentColor || DEFAULT_ACCENT_COLOR).toLowerCase();
    const existingPrefix = existing?.invoiceNumberPrefix || DEFAULT_INVOICE_PREFIX;

    // Grandfather existing Free custom prefixes/colors; block NEW Free edits only.
    if (ctx.effectivePlan === 'free') {
      const isNewAccentEdit =
        requestedAccent !== DEFAULT_ACCENT_COLOR && requestedAccent !== existingAccent;
      const isNewPrefixEdit =
        requestedPrefix !== DEFAULT_INVOICE_PREFIX && requestedPrefix !== existingPrefix;
      if (isNewAccentEdit || isNewPrefixEdit) {
        throw new ApiError(
          403,
          'plan_required',
          'Custom brand accent colors and invoice number prefixes are included in Pro and Business plans.'
        );
      }
    }

    const currencyCode = input.defaultCurrency;
    const currencySymbol = resolveCurrencySymbol(
      currencyCode,
      input.defaultCurrencySymbol,
      '$'
    );
    const taxRateBps = percentToBps(input.defaultTaxRate);

    let previousLogoToDelete: string | null = null;
    if (input.clearLogo && existing?.logoStorageKey) {
      previousLogoToDelete = existing.logoStorageKey;
    }

    const emailChanged =
      existing &&
      existing.email.trim().toLowerCase() !== input.email.trim().toLowerCase();
    const matchesSignedInEmail =
      input.email.trim().toLowerCase() === ctx.user.email.trim().toLowerCase();

    const savedRow = await db.transaction(async (tx) => {
      let row: typeof schema.businessProfiles.$inferSelect;
      if (existing) {
        const [updated] = await tx
          .update(schema.businessProfiles)
          .set({
            name: input.name,
            ownerName: input.ownerName,
            email: input.email,
            ...(emailChanged
              ? {
                  emailVerified: matchesSignedInEmail,
                  emailVerifyTokenHash: null,
                  emailVerifyPending: null,
                  emailVerifyExpiresAt: null,
                }
              : matchesSignedInEmail && !existing.emailVerified
                ? { emailVerified: true }
                : {}),
            phone: input.phone,
            website: input.website,
            address: input.address,
            taxId: input.taxId,
            ...(input.clearLogo
              ? {
                  logoStorageKey: null,
                  logoContentType: null,
                  logoUpdatedAt: null,
                }
              : {}),
            defaultCurrency: currencyCode,
            defaultCurrencySymbol: currencySymbol,
            defaultTaxRateBps: taxRateBps,
            defaultPaymentTerms: input.defaultPaymentTerms,
            defaultNotes: input.defaultNotes,
            defaultTerms: input.defaultTerms,
            defaultTemplateStyle: input.defaultTemplateStyle,
            defaultInvoiceLanguage: input.defaultInvoiceLanguage,
            defaultPaymentLink: input.defaultPaymentLink,
            brandAccentColor: input.brandAccentColor,
            invoiceNumberPrefix: input.invoiceNumberPrefix || 'INV-',
            updatedAt: now,
          })
          .where(
            ctx.scoped.whereOrg(
              schema.businessProfiles,
              eq(schema.businessProfiles.id, existing.id)
            )
          )
          .returning();
        row = updated;
      } else {
        const [inserted] = await tx
          .insert(schema.businessProfiles)
          .values({
            organizationId: ctx.organization.id,
            name: input.name,
            ownerName: input.ownerName,
            email: input.email,
            phone: input.phone,
            website: input.website,
            address: input.address,
            taxId: input.taxId,
            defaultCurrency: currencyCode,
            defaultCurrencySymbol: currencySymbol,
            defaultTaxRateBps: taxRateBps,
            defaultPaymentTerms: input.defaultPaymentTerms,
            defaultNotes: input.defaultNotes,
            defaultTerms: input.defaultTerms,
            defaultTemplateStyle: input.defaultTemplateStyle,
            defaultInvoiceLanguage: input.defaultInvoiceLanguage,
            defaultPaymentLink: input.defaultPaymentLink,
            brandAccentColor: input.brandAccentColor,
            invoiceNumberPrefix: input.invoiceNumberPrefix || 'INV-',
            emailVerified: matchesSignedInEmail,
            isDefault: true,
          })
          .returning();
        row = inserted;
      }

      await writeAuditLog(
        {
          organizationId: ctx.organization.id,
          actorUserId: ctx.user.id,
          actorType: 'user',
          actorRole: ctx.role,
          action: 'profile.updated',
          entityType: 'business_profile',
          entityId: row.id,
          diff: {
            emailChanged: Boolean(emailChanged),
            brandAccentChanged: requestedAccent !== existingAccent,
            prefixChanged: requestedPrefix !== existingPrefix,
            clearedLogo: Boolean(input.clearLogo),
          },
          req,
        },
        tx
      );

      return row;
    });

    // External object-storage cleanup runs AFTER commit so tx rollback never orphans a logo.
    if (previousLogoToDelete) {
      await getObjectStorage()
        .delete(previousLogoToDelete)
        .catch((err) => console.error('[profile] failed deleting cleared logo:', err));
    }

    return jsonNoStore({ profile: serializeProfile(savedRow) });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(req: Request) {
  try {
    assertSameOrigin(req);
    const ctx = await requireOrgContext(req);
    assertPermission(ctx, 'profile:write');

    const db = getDb();
    const existing = await ctx.scoped.getDefaultProfile();
    const previousLogoKey = existing?.logoStorageKey ?? null;
    const now = new Date();
    const def = DEFAULT_BUSINESS_PROFILE;

    const resetValues = {
      name: def.name,
      ownerName: def.ownerName,
      email: def.email,
      phone: def.phone,
      website: def.website,
      address: def.address,
      taxId: def.taxId ?? '',
      logoStorageKey: null,
      logoContentType: null,
      logoUpdatedAt: null,
      defaultCurrency: def.defaultCurrency,
      defaultCurrencySymbol: def.defaultCurrencySymbol,
      defaultTaxRateBps: percentToBps(def.defaultTaxRate),
      defaultPaymentTerms: def.defaultPaymentTerms,
      defaultNotes: def.defaultNotes,
      defaultTerms: def.defaultTerms,
      defaultTemplateStyle: def.defaultTemplateStyle ?? ('classic' as const),
      defaultInvoiceLanguage: def.defaultInvoiceLanguage ?? ('en' as const),
      defaultPaymentLink: '',
      brandAccentColor: '#111827',
      invoiceNumberPrefix: 'INV-',
      emailVerified: false,
      emailVerifyTokenHash: null,
      emailVerifyPending: null,
      emailVerifyExpiresAt: null,
      updatedAt: now,
    };

    const savedRow = await db.transaction(async (tx) => {
      let row: typeof schema.businessProfiles.$inferSelect;
      if (existing) {
        const [updated] = await tx
          .update(schema.businessProfiles)
          .set(resetValues)
          .where(
            ctx.scoped.whereOrg(
              schema.businessProfiles,
              eq(schema.businessProfiles.id, existing.id)
            )
          )
          .returning();
        row = updated;
      } else {
        const [inserted] = await tx
          .insert(schema.businessProfiles)
          .values({
            organizationId: ctx.organization.id,
            ...resetValues,
            isDefault: true,
          })
          .returning();
        row = inserted;
      }

      await writeAuditLog(
        {
          organizationId: ctx.organization.id,
          actorUserId: ctx.user.id,
          actorType: 'user',
          actorRole: ctx.role,
          action: 'profile.reset',
          entityType: 'business_profile',
          entityId: row.id,
          diff: { clearedLogo: Boolean(previousLogoKey) },
          req,
        },
        tx
      );

      return row;
    });

    // External object-storage cleanup runs AFTER commit so tx rollback never orphans a logo.
    if (previousLogoKey) {
      await getObjectStorage()
        .delete(previousLogoKey)
        .catch((err) => console.error('[profile] failed deleting logo on reset:', err));
    }

    return jsonNoStore({ profile: serializeProfile(savedRow) });
  } catch (err) {
    return handleApiError(err);
  }
}
