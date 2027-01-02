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
  | 'payment_method_retired'
  | 'no_billing_account'
  | 'no_active_subscription'
  | 'already_subscribed'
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
  | 'payment_diversion_review_required'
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
  | 'service_unavailable'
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
    'https://www.egretbill.com',
    'https://egretbill.com',
  ]);

  const isStrictProd =
    process.env.NODE_ENV === 'production' && process.env.VITEST !== 'true';
  const isVercelProd = process.env.VERCEL_ENV?.trim().toLowerCase() === 'production';

  const candidates = [
    isStrictProd ? null : safeOrigin(req.url),
    safeOrigin(process.env.NEXT_PUBLIC_APP_URL),
    safeOrigin(process.env.BETTER_AUTH_URL),
    !isVercelProd && process.env.VERCEL_URL
      ? safeOrigin(`https://${process.env.VERCEL_URL}`)
      : null,
    process.env.VERCEL_PROJECT_PRODUCTION_URL
      ? safeOrigin(`https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`)
      : null,
    !isVercelProd && process.env.VERCEL_BRANCH_URL
      ? safeOrigin(`https://${process.env.VERCEL_BRANCH_URL}`)
      : null,
  ];

  for (const origin of candidates) {
    if (origin) allowed.add(origin);
  }
  return allowed;
}

/**
 * Resolves the canonical application origin without trusting spoofable Host / X-Forwarded-Host headers.
 */
export function resolveAppOrigin(req: Request): string {
  const isProdVercel = process.env.VERCEL_ENV?.trim().toLowerCase() === 'production';
  const prodUrlOrigin = process.env.VERCEL_PROJECT_PRODUCTION_URL
    ? safeOrigin(`https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`)
    : null;
  const vercelUrlOrigin = process.env.VERCEL_URL
    ? safeOrigin(`https://${process.env.VERCEL_URL}`)
    : null;

  const configured =
    safeOrigin(process.env.NEXT_PUBLIC_APP_URL) ||
    safeOrigin(process.env.BETTER_AUTH_URL) ||
    (isProdVercel ? prodUrlOrigin || vercelUrlOrigin : vercelUrlOrigin || prodUrlOrigin);

  if (configured) return configured;

  const reqOrigin = safeOrigin(req.url);
  if (process.env.NODE_ENV === 'production' && process.env.VITEST !== 'true') {
    if (reqOrigin && getTrustedOrigins(req).has(reqOrigin)) {
      return reqOrigin;
    }
    return 'https://www.egretbill.com';
  }

  return reqOrigin || 'http://localhost:3000';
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

/**
 * Streams a Request body up to `maxBytes` so chunked/unbounded uploads cannot bypass Content-Length.
 */
export async function readRequestBufferWithLimit(
  req: Request,
  maxBytes: number,
  tooLargeMessage = 'Request payload is too large.'
): Promise<Buffer> {
  const contentLengthHeader = req.headers.get('content-length');
  if (contentLengthHeader !== null) {
    const contentLength = Number(contentLengthHeader);
    if (Number.isFinite(contentLength) && contentLength > maxBytes) {
      throw new ApiError(413, 'payload_too_large', tooLargeMessage);
    }
  }

  if (!req.body) {
    const ab = await req.arrayBuffer();
    if (ab.byteLength > maxBytes) {
      throw new ApiError(413, 'payload_too_large', tooLargeMessage);
    }
    return Buffer.from(ab);
  }

  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel().catch(() => {});
        throw new ApiError(413, 'payload_too_large', tooLargeMessage);
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  return Buffer.concat(chunks, totalBytes);
}

export async function readRequestTextWithLimit(
  req: Request,
  maxBytes: number,
  tooLargeMessage = 'Request payload is too large.'
): Promise<string> {
  const buf = await readRequestBufferWithLimit(req, maxBytes, tooLargeMessage);
  return buf.toString('utf8');
}

export async function readFormDataWithLimit(
  req: Request,
  maxBytes: number,
  tooLargeMessage = 'Request payload is too large.'
): Promise<FormData> {
  const contentType = req.headers.get('content-type') || '';
  if (!contentType.toLowerCase().includes('multipart/form-data')) {
    throw new ApiError(400, 'validation_error', 'Expected multipart/form-data upload.');
  }
  const buf = await readRequestBufferWithLimit(req, maxBytes, tooLargeMessage);
  try {
    const boundedReq = new Request('http://localhost/upload', {
      method: 'POST',
      headers: { 'content-type': contentType },
      body: new Uint8Array(buf),
    });
    return await boundedReq.formData();
  } catch {
    throw new ApiError(400, 'validation_error', 'Expected multipart/form-data upload.');
  }
}

export async function parseJsonBody<T>(
  req: Request,
  schema: ZodType<T>,
  maxBytes = 1_000_000
): Promise<T> {
  const raw = await readRequestTextWithLimit(
    req,
    maxBytes,
    'Request payload is too large.'
  );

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

export function sanitizeErrorForLog(err: unknown): string {
  const raw = err instanceof Error ? err.message.slice(0, 500) : String(err).slice(0, 500);
  const firstBlock = raw.split(/\r?\n\s+at\s+/)[0] ?? raw;
  return firstBlock
    .replace(/Failed query:[\s\S]*/i, 'Database query error')
    .replace(/\b(?:params|parameters)\s*:\s*\[[\s\S]*/i, '')
    .replace(/([a-zA-Z][a-zA-Z0-9+.-]*:\/\/)[^@\s/]+@/g, '$1[redacted]@')
    .replace(/\bBearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [redacted]')
    .replace(
      /([?&](?:token|sig|signature|code|api[_-]?key|apikey|access_token|refresh_token|id_token|client_secret|secret|password|X-Amz-Signature|X-Amz-Credential|X-Amz-Security-Token)=)[^&\s#]+/gi,
      '$1[redacted]'
    )
    .replace(
      /\b([a-z0-9_-]*(?:api[_-]?key|token|secret|password|signature|sig))\s*[:=]\s*['"]?[^\s,;'"&]+['"]?/gi,
      '$1=[redacted]'
    )
    .replace(
      /(?:[A-Za-z]:\\|\/(?:var|app|home|Users|usr|tmp|etc|opt|srv)\/)[^\s:'"]+/g,
      '[redacted-path]'
    )
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[redacted-email]')
    .trim()
    .slice(0, 300);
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
    if (
      /^(?:Requested draw \(|Invalid (?:monetary amount|minor unit integer|quantity|basis points integer|parts-per-million integer|milli-quantity integer|ISO date)|Monetary amount |Percentage out of range|Quantity out of safe bounds)/i.test(
        err.message
      )
    ) {
      return jsonNoStore(
        {
          error: 'validation_error',
          message: err.message.startsWith('Requested draw (')
            ? err.message
            : 'Numeric or date value is out of allowed bounds.',
        },
        400
      );
    }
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

  if (
    pgCode === '22P02' ||
    pgCode === '22P05' ||
    pgCode === '22007' ||
    pgCode === '22008' ||
    pgCode === '22021' ||
    pgCode === '22003'
  ) {
    return jsonNoStore(
      {
        error: 'validation_error',
        message: 'Invalid input format.',
      },
      400
    );
  }

  console.error('[api] unexpected error:', sanitizeErrorForLog(err));
  return jsonNoStore(
    {
      error: 'server_error',
      message: 'Something went wrong. Please try again.',
    },
    500
  );
}
