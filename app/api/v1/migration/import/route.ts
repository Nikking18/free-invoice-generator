import { z } from 'zod';
import {
  ApiError,
  assertSameOrigin,
  handleApiError,
  jsonNoStore,
} from '../../../../../lib/server/http';
import { runMigrationImport } from '../../../../../lib/server/migration';
import { assertPermission } from '../../../../../lib/server/permissions';
import { enforceRateLimit } from '../../../../../lib/server/rateLimit';
import {
  MigrationImportSchema,
  type MigrationClientInput,
  type MigrationImportInput,
  type MigrationInvoiceInput,
  type MigrationItemInput,
  type MigrationProfileInput,
} from '../../../../../lib/server/schemas';
import { requireOrgContext } from '../../../../../lib/server/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_MIGRATION_BODY_BYTES = 4_500_000;
const MAX_CLIENTS_PER_CHUNK = 500;
const MAX_ITEMS_PER_CHUNK = 500;
const MAX_INVOICES_PER_CHUNK = 100;
const MAX_MALFORMED_ROW_WARNINGS = 20;

const ProfileOnlySchema = MigrationImportSchema.pick({ businessProfile: true });
const ClientsOnlySchema = MigrationImportSchema.pick({ clients: true });
const ItemsOnlySchema = MigrationImportSchema.pick({ items: true });
const InvoicesOnlySchema = MigrationImportSchema.pick({ invoices: true });

const MigrationEnvelopeSchema = z.object({
  source: z.enum(['browser_migration', 'json_backup']),
  chunkIndex: z.number().int().min(0).max(10_000).optional().default(0),
  claimTrial: z.boolean().optional().default(false),
  skipUnmodifiedStarterPresets: z.boolean().optional().default(true),
  skipProfile: z.boolean().optional().default(false),
  batchOnly: z.boolean().optional().default(false),
  businessProfile: z.unknown().optional(),
  clients: z
    .array(z.unknown())
    .max(
      MAX_CLIENTS_PER_CHUNK,
      `Too many clients in a single chunk (max ${MAX_CLIENTS_PER_CHUNK}). Split into sequential chunks of 200 clients.`
    )
    .optional()
    .default([]),
  items: z
    .array(z.unknown())
    .max(
      MAX_ITEMS_PER_CHUNK,
      `Too many items in a single chunk (max ${MAX_ITEMS_PER_CHUNK}). Split into sequential chunks of 200 items.`
    )
    .optional()
    .default([]),
  invoices: z
    .array(z.unknown())
    .max(
      MAX_INVOICES_PER_CHUNK,
      `Too many invoices in a single chunk (max ${MAX_INVOICES_PER_CHUNK}). Split into sequential chunks of 100 invoices.`
    )
    .optional()
    .default([]),
});

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function firstIssueMessage(
  issues: ReadonlyArray<{ path: ReadonlyArray<PropertyKey>; message: string }>
): string {
  const first = issues[0];
  if (!first) return 'invalid fields';
  const fieldPath = first.path.filter(
    (seg, idx) =>
      !(
        idx === 0 &&
        (seg === 'clients' ||
          seg === 'items' ||
          seg === 'invoices' ||
          seg === 'businessProfile')
      ) && !(idx === 1 && typeof seg === 'number')
  );
  return fieldPath.length > 0
    ? `${fieldPath.map(String).join('.')}: ${first.message}`
    : first.message;
}

export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const ctx = await requireOrgContext(req);
    assertPermission(ctx, 'migration:import');
    await enforceRateLimit({
      key: `migration:${ctx.organization.id}`,
      limit: 60,
      windowSeconds: 300,
      req,
    });

    const contentLength = Number(req.headers.get('content-length') ?? 0);
    if (Number.isFinite(contentLength) && contentLength > MAX_MIGRATION_BODY_BYTES) {
      throw new ApiError(
        413,
        'payload_too_large',
        'Request payload is too large. Split large backups into sequential chunks.'
      );
    }

    const rawBody = await req.text();
    if (Buffer.byteLength(rawBody, 'utf8') > MAX_MIGRATION_BODY_BYTES) {
      throw new ApiError(
        413,
        'payload_too_large',
        'Request payload is too large. Split large backups into sequential chunks.'
      );
    }

    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(rawBody);
    } catch {
      throw new ApiError(400, 'validation_error', 'Request body must be valid JSON.');
    }

    if (!isPlainObject(parsedJson)) {
      throw new ApiError(400, 'validation_error', 'Request body must be a JSON object.');
    }

    const envelope = MigrationEnvelopeSchema.parse(parsedJson);

    const skippedMalformed = {
      profile: false,
      clients: 0,
      items: 0,
      invoices: 0,
    };
    const routeWarnings: string[] = [];
    let suppressedMalformedWarnings = 0;

    const addMalformedWarning = (message: string) => {
      if (routeWarnings.length < MAX_MALFORMED_ROW_WARNINGS) {
        routeWarnings.push(message);
      } else {
        suppressedMalformedWarnings += 1;
      }
    };

    // Follow-up batch flags (`batchOnly` / `skipProfile`) prevent profile overwrites and trial re-triggers
    // even when callers omit `chunkIndex` or reuse `chunkIndex: 0`.
    const shouldSkipProfile =
      envelope.batchOnly || envelope.skipProfile || envelope.chunkIndex > 0;
    const effectiveClaimTrial =
      envelope.batchOnly || envelope.chunkIndex > 0 ? false : envelope.claimTrial;

    let validProfile: MigrationProfileInput | null | undefined;
    if (
      !shouldSkipProfile &&
      envelope.businessProfile !== undefined &&
      envelope.businessProfile !== null
    ) {
      if (!isPlainObject(envelope.businessProfile)) {
        skippedMalformed.profile = true;
        addMalformedWarning('Skipped malformed business profile (expected an object).');
      } else {
        const parsedProfile = ProfileOnlySchema.safeParse({
          businessProfile: envelope.businessProfile,
        });
        if (parsedProfile.success) {
          validProfile = parsedProfile.data.businessProfile;
        } else {
          skippedMalformed.profile = true;
          addMalformedWarning(
            `Skipped malformed business profile (${firstIssueMessage(parsedProfile.error.issues)}).`
          );
        }
      }
    }

    const validClients: MigrationClientInput[] = [];
    for (let i = 0; i < envelope.clients.length; i += 1) {
      const row = envelope.clients[i];
      if (!isPlainObject(row)) {
        skippedMalformed.clients += 1;
        addMalformedWarning(`Skipped malformed client at row ${i + 1} (expected an object).`);
        continue;
      }
      const parsed = ClientsOnlySchema.safeParse({ clients: [row] });
      if (!parsed.success) {
        skippedMalformed.clients += 1;
        addMalformedWarning(
          `Skipped malformed client at row ${i + 1} (${firstIssueMessage(parsed.error.issues)}).`
        );
        continue;
      }
      const client = parsed.data.clients[0];
      if (!client || client.name.trim().length === 0) {
        skippedMalformed.clients += 1;
        addMalformedWarning(`Skipped malformed client at row ${i + 1} (missing client name).`);
        continue;
      }
      validClients.push(client);
    }

    const validItems: MigrationItemInput[] = [];
    for (let i = 0; i < envelope.items.length; i += 1) {
      const row = envelope.items[i];
      if (!isPlainObject(row)) {
        skippedMalformed.items += 1;
        addMalformedWarning(`Skipped malformed item at row ${i + 1} (expected an object).`);
        continue;
      }
      const parsed = ItemsOnlySchema.safeParse({ items: [row] });
      if (!parsed.success) {
        skippedMalformed.items += 1;
        addMalformedWarning(
          `Skipped malformed item at row ${i + 1} (${firstIssueMessage(parsed.error.issues)}).`
        );
        continue;
      }
      const item = parsed.data.items[0];
      if (!item || item.name.trim().length === 0) {
        skippedMalformed.items += 1;
        addMalformedWarning(`Skipped malformed item at row ${i + 1} (missing item name).`);
        continue;
      }
      validItems.push(item);
    }

    const validInvoices: MigrationInvoiceInput[] = [];
    for (let i = 0; i < envelope.invoices.length; i += 1) {
      const row = envelope.invoices[i];
      if (!isPlainObject(row)) {
        skippedMalformed.invoices += 1;
        addMalformedWarning(`Skipped malformed invoice at row ${i + 1} (expected an object).`);
        continue;
      }
      const parsed = InvoicesOnlySchema.safeParse({ invoices: [row] });
      if (!parsed.success) {
        skippedMalformed.invoices += 1;
        addMalformedWarning(
          `Skipped malformed invoice at row ${i + 1} (${firstIssueMessage(parsed.error.issues)}).`
        );
        continue;
      }
      const invoice = parsed.data.invoices[0];
      if (!invoice) {
        skippedMalformed.invoices += 1;
        continue;
      }
      validInvoices.push(invoice);
    }

    if (suppressedMalformedWarnings > 0) {
      routeWarnings.push(
        `Skipped ${suppressedMalformedWarnings} additional malformed row(s) in this batch.`
      );
    }

    const cleanPayload: MigrationImportInput = {
      source: envelope.source,
      chunkIndex: envelope.chunkIndex,
      claimTrial: effectiveClaimTrial,
      skipUnmodifiedStarterPresets: envelope.skipUnmodifiedStarterPresets,
      ...(validProfile !== undefined ? { businessProfile: validProfile } : {}),
      clients: validClients,
      items: validItems,
      invoices: validInvoices,
    };

    const summary = await runMigrationImport(ctx, cleanPayload);
    return jsonNoStore({
      ...summary,
      warnings: [...summary.warnings, ...routeWarnings],
      skippedMalformed,
      chunkIndex: envelope.chunkIndex,
      batchOnly: envelope.batchOnly,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
