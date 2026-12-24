import { randomBytes } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import { ensureDbReady, getDb } from '../../../../../lib/server/db';
import * as schema from '../../../../../lib/server/db/schema';
import { hashVerificationToken } from '../../../../../lib/server/delivery';
import { sendReplyToVerificationEmail } from '../../../../../lib/server/email';
import {
  ApiError,
  assertSameOrigin,
  handleApiError,
  jsonNoStore,
  resolveAppOrigin,
} from '../../../../../lib/server/http';
import { clientIp, dailyIpHash } from '../../../../../lib/server/ip';
import { assertPermission } from '../../../../../lib/server/permissions';
import { enforceRateLimit } from '../../../../../lib/server/rateLimit';
import { requireOrgContext } from '../../../../../lib/server/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const ctx = await requireOrgContext(req);
    assertPermission(ctx, 'profile:write');
    await enforceRateLimit({
      key: `verify-email:${ctx.organization.id}`,
      limit: 5,
      windowSeconds: 900,
      req,
    });

    const profile = await ctx.scoped.getDefaultProfile();
    if (!profile) {
      throw new ApiError(
        400,
        'validation_error',
        'Save your business profile before verifying email.'
      );
    }

    const targetEmail = (profile.email || '').trim().toLowerCase();
    if (!targetEmail || !EMAIL_RE.test(targetEmail)) {
      throw new ApiError(
        400,
        'validation_error',
        'Please save a valid business email in Business Settings before verifying it.'
      );
    }

    const db = getDb();
    const now = new Date();

    // Auto-verify immediately if it matches the authenticated user's verified login email
    if (ctx.user.emailVerified && targetEmail === ctx.user.email.trim().toLowerCase()) {
      await db
        .update(schema.businessProfiles)
        .set({
          emailVerified: true,
          emailVerifyTokenHash: null,
          emailVerifyPending: null,
          emailVerifyExpiresAt: null,
          updatedAt: now,
        })
        .where(eq(schema.businessProfiles.id, profile.id));

      return jsonNoStore({ verified: true, email: targetEmail, autoVerified: true });
    }

    const rawToken = randomBytes(24).toString('base64url');
    const tokenHash = hashVerificationToken(rawToken);
    const expiresAt = new Date(now.getTime() + 24 * 60 * 60 * 1000);

    await db
      .update(schema.businessProfiles)
      .set({
        emailVerifyTokenHash: tokenHash,
        emailVerifyPending: targetEmail,
        emailVerifyExpiresAt: expiresAt,
        updatedAt: now,
      })
      .where(eq(schema.businessProfiles.id, profile.id));

    const verifyUrl = `${resolveAppOrigin(req)}/api/v1/profile/verify-email?token=${encodeURIComponent(rawToken)}`;
    await sendReplyToVerificationEmail({
      email: targetEmail,
      businessName: profile.name || ctx.organization.name,
      verifyUrl,
    });

    return jsonNoStore({
      verified: false,
      sent: true,
      email: targetEmail,
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function GET(req: Request) {
  try {
    await enforceRateLimit({
      key: `verify-email-get:${dailyIpHash(clientIp(req.headers))}`,
      limit: 20,
      windowSeconds: 900,
      req,
    });
  } catch (err) {
    return handleApiError(err);
  }

  const origin = resolveAppOrigin(req);
  const { searchParams } = new URL(req.url);
  const token = searchParams.get('token')?.trim() || '';

  if (!token || token.length < 16) {
    return NextResponse.redirect(`${origin}/builder?email_verify=invalid`);
  }

  const db = await ensureDbReady();
  const tokenHash = hashVerificationToken(token);
  const now = new Date();

  const [profile] = await db
    .select()
    .from(schema.businessProfiles)
    .where(eq(schema.businessProfiles.emailVerifyTokenHash, tokenHash))
    .limit(1);

  if (
    !profile ||
    !profile.emailVerifyExpiresAt ||
    profile.emailVerifyExpiresAt.getTime() <= now.getTime()
  ) {
    return NextResponse.redirect(`${origin}/builder?email_verify=expired`);
  }

  await db
    .update(schema.businessProfiles)
    .set({
      emailVerified: true,
      email: profile.emailVerifyPending || profile.email,
      emailVerifyTokenHash: null,
      emailVerifyPending: null,
      emailVerifyExpiresAt: null,
      updatedAt: now,
    })
    .where(eq(schema.businessProfiles.id, profile.id));

  return NextResponse.redirect(`${origin}/builder?email_verify=verified`);
}
