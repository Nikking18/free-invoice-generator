import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { getEffectivePlan } from '../../../../../../lib/entitlements';
import { writeAuditLog } from '../../../../../../lib/server/audit';
import { getDb } from '../../../../../../lib/server/db';
import { withOrgScope } from '../../../../../../lib/server/db/orgScope';
import * as schema from '../../../../../../lib/server/db/schema';
import {
  ApiError,
  assertSameOrigin,
  handleApiError,
  jsonNoStore,
  parseUuidParam,
  resolveAppOrigin,
} from '../../../../../../lib/server/http';
import { assertPermission } from '../../../../../../lib/server/permissions';
import { enforceRateLimit } from '../../../../../../lib/server/rateLimit';
import { generatePublicToken } from '../../../../../../lib/server/serializers';
import { requireOrgContext } from '../../../../../../lib/server/session';
import { buildClientStatementData } from '../../../../../../lib/server/statements';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ id: string }> };

const StatementShareSchema = z.object({
  rotate: z.boolean().optional().default(false),
});

export async function GET(req: Request, context: RouteContext) {
  try {
    const ctx = await requireOrgContext(req);
    assertPermission(ctx, 'client:read');
    assertPermission(ctx, 'invoice:read');
    if (ctx.effectivePlan !== 'pro' && ctx.effectivePlan !== 'business') {
      throw new ApiError(
        403,
        'plan_required',
        'Client Statements are included in Pro and Business plans. Upgrade to view and share payable client statements.'
      );
    }

    const { id } = await context.params;
    const validClientId = parseUuidParam(id);

    const { searchParams } = new URL(req.url);
    const db = getDb();
    const data = await buildClientStatementData(db, ctx.organization.id, validClientId, {
      taxYear: searchParams.get('taxYear'),
      regime: searchParams.get('regime'),
    });

    if (!data) {
      throw new ApiError(404, 'not_found', 'Client not found.');
    }

    const statementToken = data.clientRow.statementToken ?? null;
    const publicUrl = statementToken
      ? `${resolveAppOrigin(req)}/s/${encodeURIComponent(statementToken)}`
      : null;

    return jsonNoStore({
      client: data.client,
      filter: data.filter,
      invoices: data.invoices,
      openInvoices: data.openInvoices,
      openBalanceByCurrency: data.openBalanceByCurrency,
      payments: data.payments,
      credits: data.credits,
      totalsByCurrency: data.totalsByCurrency,
      statementToken,
      publicUrl,
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request, context: RouteContext) {
  try {
    assertSameOrigin(req);
    const ctx = await requireOrgContext(req);
    assertPermission(ctx, 'client:write');
    if (ctx.effectivePlan !== 'pro' && ctx.effectivePlan !== 'business') {
      throw new ApiError(
        403,
        'plan_required',
        'Client Statements are included in Pro and Business plans. Upgrade to generate and share payable client statements.'
      );
    }
    await enforceRateLimit({
      key: `stmt-share:${ctx.organization.id}`,
      limit: 60,
      windowSeconds: 300,
      req,
    });

    const { id } = await context.params;
    const validClientId = parseUuidParam(id);

    const rawBody = await req.text();
    if (Buffer.byteLength(rawBody, 'utf8') > 8_000) {
      throw new ApiError(413, 'payload_too_large', 'Request payload is too large.');
    }
    let rotate = false;
    if (rawBody.trim()) {
      let parsedJson: unknown;
      try {
        parsedJson = JSON.parse(rawBody);
      } catch {
        throw new ApiError(400, 'validation_error', 'Request body must be valid JSON.');
      }
      rotate = StatementShareSchema.parse(parsedJson).rotate;
    }

    const db = getDb();
    const token = await db.transaction(async (tx) => {
      const scoped = withOrgScope(ctx.organization.id, tx);
      const lockedOrg = await scoped.lockOrgForUpdate();
      const effectivePlan = getEffectivePlan(lockedOrg ?? ctx.organization);
      if (effectivePlan !== 'pro' && effectivePlan !== 'business') {
        throw new ApiError(
          403,
          'plan_required',
          'Client Statements are included in Pro and Business plans. Upgrade to generate and share payable client statements.'
        );
      }
      const client = await scoped.getClient(validClientId);
      if (!client) {
        throw new ApiError(404, 'not_found', 'Client not found.');
      }

      const nextToken =
        client.statementToken && !rotate
          ? client.statementToken
          : generatePublicToken();

      if (nextToken !== client.statementToken) {
        await tx
          .update(schema.clients)
          .set({
            statementToken: nextToken,
            updatedAt: new Date(),
          })
          .where(
            scoped.whereOrg(schema.clients, eq(schema.clients.id, validClientId))
          );
      }

      await writeAuditLog(
        {
          organizationId: ctx.organization.id,
          actorUserId: ctx.user.id,
          actorType: 'user',
          actorRole: ctx.role,
          action: 'client.statement_shared',
          entityType: 'client',
          entityId: validClientId,
          diff: {
            clientName: client.name,
            rotated: Boolean(client.statementToken && rotate),
            created: !client.statementToken,
          },
          req,
        },
        tx
      );

      return nextToken;
    });

    const publicUrl = `${resolveAppOrigin(req)}/s/${encodeURIComponent(token)}`;
    return jsonNoStore({
      statementToken: token,
      publicUrl,
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(req: Request, context: RouteContext) {
  try {
    assertSameOrigin(req);
    const ctx = await requireOrgContext(req);
    assertPermission(ctx, 'client:write');
    await enforceRateLimit({
      key: `stmt-revoke:${ctx.organization.id}`,
      limit: 60,
      windowSeconds: 300,
      req,
    });

    const { id } = await context.params;
    const validClientId = parseUuidParam(id);
    const db = getDb();

    await db.transaction(async (tx) => {
      const scoped = withOrgScope(ctx.organization.id, tx);
      const client = await scoped.getClient(validClientId);
      if (!client) {
        throw new ApiError(404, 'not_found', 'Client not found.');
      }

      await tx
        .update(schema.clients)
        .set({
          statementToken: null,
          updatedAt: new Date(),
        })
        .where(
          scoped.whereOrg(schema.clients, eq(schema.clients.id, validClientId))
        );

      await writeAuditLog(
        {
          organizationId: ctx.organization.id,
          actorUserId: ctx.user.id,
          actorType: 'user',
          actorRole: ctx.role,
          action: 'client.statement_revoked',
          entityType: 'client',
          entityId: validClientId,
          diff: {
            clientName: client.name,
            hadToken: Boolean(client.statementToken),
          },
          req,
        },
        tx
      );
    });

    return jsonNoStore({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}
