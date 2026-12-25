import { NextResponse } from 'next/server';
import { ZodError, type ZodType } from 'zod';
import { UUID_RE } from '../types';

export { UUID_RE };

export type ApiErrorCode =
  | 'unauthorized'
  | 'forbidden'
  | 'plan_limit'
  | 'plan_required'
  | 'seat_limit_reached'
  | 'seats_below_members'
  | 'seats_below_allocated'
  | 'billing_unavailable'
  | 'no_billing_account'
  | 'no_active_subscription'
  | 'save_offer_already_claimed'
  | 'save_offer_exhausted'
  | 'save_offer_trial_only'
  | 'checkout_not_found'
  | 'already_member'
  | 'already_invited'
  | 'invitation_closed'
  | 'invitation_expired'
  | 'email_mismatch'
  | 'invalid_action'
  | 'sending_paused'
  | 'email_unverified'
  | 'daily_send_limit'
  | 'not_found'
  | 'conflict'
  | 'cannot_delete_issued'
  | 'already_voided'
  | 'validation_error'
  | 'payload_too_large'
  | 'quota'
  | 'bot_check'
  | 'server_error';

export class ApiError extends Error {
  readonly status: number;
  readonly code: ApiErrorCode;
  readonly extra?: Record<string, unknown>;

  constructor(
    status: number,
    code: ApiErrorCode,
    message: string,
    extra?: Record<string, unknown>
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}

export function jsonNoStore(
  body: unknown,
  status = 200,
  extraHeaders: Record<string, string> = {}
): NextResponse {
  return NextResponse.json(body, {
    status,
    headers: {
      'Cache-Control': 'no-store',
      ...extraHeaders,
    },
  });
}

function safeOrigin(raw: string | undefined): string | null {
  if (!raw) return null;
  try {
    return new URL(raw).origin;
  } catch {
    return null;
  }
}

function getTrustedOrigins(req: Request): Set<string> {
  const allowed = new Set<string>([
    'https://www.freeinvoice.live',
    'https://freeinvoice.live',
  ]);

  const candidates = [
    safeOrigin(req.url),
    safeOrigin(process.env.NEXT_PUBLIC_APP_URL),
    safeOrigin(process.env.BETTER_AUTH_URL),
    process.env.VERCEL_URL ? safeOrigin(`https://${process.env.VERCEL_URL}`) : null,
    process.env.VERCEL_PROJECT_PRODUCTION_URL
      ? safeOrigin(`https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`)
      : null,
    process.env.VERCEL_BRANCH_URL
      ? safeOrigin(`https://${process.env.VERCEL_BRANCH_URL}`)
      : null,
  ];

  for (const origin of candidates) {
    if (origin) allowed.add(origin);
  }
  return allowed;
}

/**
 * Resolves the canonical application origin without trusting spoofable X-Forwarded-Host headers.
 */
export function resolveAppOrigin(req: Request): string {
  const configured =
    safeOrigin(process.env.NEXT_PUBLIC_APP_URL) ||
    safeOrigin(process.env.BETTER_AUTH_URL) ||
    (process.env.VERCEL_URL ? safeOrigin(`https://${process.env.VERCEL_URL}`) : null);

  if (configured) return configured;
  return new URL(req.url).origin;
}

/**
 * Defense-in-depth CSRF check for browser cookie-session mutations ONLY.
 * Signed webhooks (Dodo, Resend) bypass this and verify HMAC signatures instead.
 * /api/v1/* currently has zero API-key auth (scheduled for R5); do NOT exempt
 * arbitrary Authorization headers until verified API-key auth exists.
 * Requires `Origin` matching trusted origins OR `Sec-Fetch-Site: same-origin`.
 */
export function assertSameOrigin(req: Request): void {
  const originHeader = req.headers.get('origin');
  if (!originHeader) {
    const secFetchSite = (req.headers.get('sec-fetch-site') || '').trim().toLowerCase();
    if (secFetchSite === 'same-origin') {
      return;
    }
    throw new ApiError(403, 'forbidden', 'Cross-origin request blocked.');
  }

  const allowed = getTrustedOrigins(req);
  if (allowed.has(originHeader)) {
    return;
  }

  if (process.env.NODE_ENV !== 'production') {
    try {
      const parsed = new URL(originHeader);
      if (
        parsed.protocol === 'http:' &&
        (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')
      ) {
        return;
      }
    } catch {
      // Fall through to 403
    }
  }

  throw new ApiError(403, 'forbidden', 'Cross-origin request blocked.');
}

export function isUuid(value: string): boolean {
  return UUID_RE.test(value);
}

export function parseUuidParam(id: string): string {
  if (!UUID_RE.test(id)) {
    throw new ApiError(400, 'validation_error', 'Invalid resource identifier.');
  }
  return id;
}

export function parsePositiveInt(
  raw: string | null,
  fallback: number,
  min: number,
  max: number
): number {
  if (raw === null || raw.trim() === '') return fallback;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(parsed)));
}

export async function parseJsonBody<T>(
  req: Request,
  schema: ZodType<T>,
  maxBytes = 1_000_000
): Promise<T> {
  const contentLength = Number(req.headers.get('content-length') ?? 0);
  if (Number.isFinite(contentLength) && contentLength > maxBytes) {
    throw new ApiError(413, 'payload_too_large', 'Request payload is too large.');
  }

  const raw = await req.text();
  if (Buffer.byteLength(raw, 'utf8') > maxBytes) {
    throw new ApiError(413, 'payload_too_large', 'Request payload is too large.');
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(raw);
  } catch {
    throw new ApiError(400, 'validation_error', 'Request body must be valid JSON.');
  }

  return schema.parse(parsedJson);
}

export function extractPgErrorCode(err: unknown): string | null {
  let current: unknown = err;
  for (let depth = 0; depth < 5 && current && typeof current === 'object'; depth++) {
    const code = (current as { code?: unknown }).code;
    if (typeof code === 'string' && code.length > 0) {
      return code;
    }
    current = (current as { cause?: unknown }).cause;
  }
  return null;
}

export function planLimitError(
  resource: 'invoices' | 'clients' | 'items',
  current: number,
  limit: number
): ApiError {
  const labels: Record<typeof resource, string> = {
    invoices: 'invoices',
    clients: 'clients',
    items: 'reusable items',
  };
  return new ApiError(
    403,
    'plan_limit',
    `Free accounts can store up to ${limit} ${labels[resource]} in the cloud. Upgrade to Pro for unlimited cloud storage.`,
    { resource, current, limit }
  );
}

export function handleApiError(err: unknown): NextResponse {
  if (err instanceof ApiError) {
    const extraHeaders: Record<string, string> = {};
    const retryAfter = err.extra?.retryAfter;
    if (typeof retryAfter === 'number' && Number.isFinite(retryAfter)) {
      extraHeaders['Retry-After'] = String(Math.max(1, Math.ceil(retryAfter)));
    }
    return jsonNoStore(
      {
        error: err.code,
        message: err.message,
        ...(err.extra ?? {}),
      },
      err.status,
      extraHeaders
    );
  }

  if (err instanceof ZodError) {
    const details = err.issues
      .slice(0, 8)
      .map((issue) => (issue.path.length ? `${issue.path.join('.')}: ${issue.message}` : issue.message));
    return jsonNoStore(
      {
        error: 'validation_error',
        message: 'Please check the submitted fields.',
        details,
      },
      400
    );
  }

  if (err instanceof Error && err.message === 'INVALID_CLIENT_REFERENCE') {
    return jsonNoStore(
      {
        error: 'validation_error',
        message: 'Selected client does not belong to this workspace.',
      },
      400
    );
  }

  if (err instanceof RangeError) {
    return jsonNoStore(
      {
        error: 'validation_error',
        message: err.message,
      },
      400
    );
  }

  const pgCode = extractPgErrorCode(err);
  if (pgCode === '23505') {
    return jsonNoStore(
      {
        error: 'conflict',
        message: 'A record with these details already exists.',
      },
      409
    );
  }

  if (pgCode === '22P02' || pgCode === '22007') {
    return jsonNoStore(
      {
        error: 'validation_error',
        message: 'Invalid input format.',
      },
      400
    );
  }

  console.error('[api] unexpected error:', err);
  return jsonNoStore(
    {
      error: 'server_error',
      message: 'Something went wrong. Please try again.',
    },
    500
  );
}
