import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { getEntitlements } from '../../../../lib/entitlements';
import { getDb } from '../../../../lib/server/db';
import * as schema from '../../../../lib/server/db/schema';
import {
  ApiError,
  assertSameOrigin,
  handleApiError,
  jsonNoStore,
  parseJsonBody,
} from '../../../../lib/server/http';
import {
  decodeLogoDataUrl,
  makeLogoStorageKey,
  MAX_LOGO_BYTES,
  sanitizeLogoBuffer,
} from '../../../../lib/server/logo';
import { assertPermission } from '../../../../lib/server/permissions';
import { enforceRateLimit } from '../../../../lib/server/rateLimit';
import { requireOrgContext } from '../../../../lib/server/session';
import { getObjectStorage } from '../../../../lib/server/storage';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const JsonLogoSchema = z.object({
  dataUrl: z.string().min(1, 'Logo image data is required').max(3_000_000),
});

export async function GET(req: Request) {
  try {
    const ctx = await requireOrgContext(req);
    const profile = await ctx.scoped.getDefaultProfile();

    if (!profile?.logoStorageKey) {
      return jsonNoStore({ error: 'not_found', message: 'No logo uploaded.' }, 404);
    }

    const stored = await getObjectStorage().get(profile.logoStorageKey);
    if (!stored) {
      return jsonNoStore({ error: 'not_found', message: 'Logo not found.' }, 404);
    }

    return new Response(new Uint8Array(stored.body), {
      status: 200,
      headers: {
        'Content-Type': 'image/png',
        'Cache-Control': 'private, max-age=3600',
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "default-src 'none'; sandbox",
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const ctx = await requireOrgContext(req);
    assertPermission(ctx, 'profile:write');
    await enforceRateLimit({
      key: `logo:${ctx.organization.id}`,
      limit: 15,
      windowSeconds: 300,
      req,
    });

    const contentLength = Number(req.headers.get('content-length') ?? 0);
    if (Number.isFinite(contentLength) && contentLength > 3_500_000) {
      throw new ApiError(413, 'payload_too_large', 'Logo file must be under 2 MB.');
    }

    const contentType = (req.headers.get('content-type') || '').toLowerCase();
    let rawBuffer: Buffer;

    if (contentType.includes('multipart/form-data')) {
      const formData = await req.formData();
      const file = formData.get('file');
      if (!file || typeof file === 'string' || typeof file.arrayBuffer !== 'function') {
        throw new ApiError(400, 'validation_error', 'Logo file field is required.');
      }
      if (file.size > MAX_LOGO_BYTES) {
        throw new ApiError(413, 'payload_too_large', 'Logo file must be under 2 MB.');
      }
      rawBuffer = Buffer.from(await file.arrayBuffer());
      if (rawBuffer.byteLength > MAX_LOGO_BYTES) {
        throw new ApiError(413, 'payload_too_large', 'Logo file must be under 2 MB.');
      }
    } else if (contentType.includes('application/json')) {
      const parsed = await parseJsonBody(req, JsonLogoSchema, 3_200_000);
      rawBuffer = decodeLogoDataUrl(parsed.dataUrl);
    } else {
      throw new ApiError(
        400,
        'validation_error',
        'Upload logos as multipart/form-data (file) or JSON (dataUrl).'
      );
    }

    const pngBuffer = await sanitizeLogoBuffer(rawBuffer);
    const storage = getObjectStorage();
    const newKey = makeLogoStorageKey(ctx.organization.id);
    const now = new Date();

    await storage.put(newKey, pngBuffer, 'image/png');

    const db = getDb();
    let previousKey: string | null = null;
    try {
      const existing = await ctx.scoped.getDefaultProfile();
      previousKey = existing?.logoStorageKey ?? null;

      if (existing) {
        await db
          .update(schema.businessProfiles)
          .set({
            logoStorageKey: newKey,
            logoContentType: 'image/png',
            logoUpdatedAt: now,
            updatedAt: now,
          })
          .where(
            ctx.scoped.whereOrg(
              schema.businessProfiles,
              eq(schema.businessProfiles.id, existing.id)
            )
          );
      } else {
        await db.insert(schema.businessProfiles).values({
          organizationId: ctx.organization.id,
          email: ctx.user.email,
          ownerName: ctx.user.name,
          logoStorageKey: newKey,
          logoContentType: 'image/png',
          logoUpdatedAt: now,
          isDefault: true,
        });
      }
    } catch (dbErr) {
      await storage.delete(newKey).catch((delErr) => {
        console.error('[logo] rollback delete failed:', delErr);
      });
      throw dbErr;
    }

    if (previousKey && previousKey !== newKey) {
      await storage.delete(previousKey).catch((delErr) => {
        console.error('[logo] cleanup of previous logo failed:', delErr);
      });
    }

    return jsonNoStore({
      logoUrl: `/api/v1/logo?v=${now.getTime()}`,
      logoOnExport: getEntitlements(ctx.effectivePlan).logoOnExport,
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(req: Request) {
  try {
    assertSameOrigin(req);
    const ctx = await requireOrgContext(req);
    assertPermission(ctx, 'profile:write');
    await enforceRateLimit({
      key: `logo:${ctx.organization.id}`,
      limit: 15,
      windowSeconds: 300,
      req,
    });

    const db = getDb();
    const existing = await ctx.scoped.getDefaultProfile();
    const previousKey = existing?.logoStorageKey ?? null;

    if (existing) {
      await db
        .update(schema.businessProfiles)
        .set({
          logoStorageKey: null,
          logoContentType: null,
          logoUpdatedAt: null,
          updatedAt: new Date(),
        })
        .where(
          ctx.scoped.whereOrg(
            schema.businessProfiles,
            eq(schema.businessProfiles.id, existing.id)
          )
        );
    }

    if (previousKey) {
      await getObjectStorage()
        .delete(previousKey)
        .catch((delErr) => console.error('[logo] delete failed:', delErr));
    }

    return jsonNoStore({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}
