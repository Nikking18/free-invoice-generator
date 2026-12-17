import { NextResponse } from 'next/server';
import { ZodError, type ZodType } from 'zod';

export type ApiErrorCode =
  | 'unauthorized'
  | 'forbidden'
  | 'plan_limit'
  | 'plan_required'
  | 'seat_limit_reached'
  | 'seats_below_members'
  | 'billing_unavailable'
  | 'no_billing_account'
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

/**
 * Defense-in-depth CSRF check for cookie-authenticated mutations.
 * Verifies the `Origin` header (when sent by a browser) matches the app origin.
 */
export function assertSameOrigin(req: Request): void {
  const originHeader = req.headers.get('origin');
  if (!originHeader) return;

  const allowed = new Set<string>();
  const reqOrigin = safeOrigin(req.url);
  if (reqOrigin) allowed.add(reqOrigin);

  const authOrigin = safeOrigin(process.env.BETTER_AUTH_URL);
  if (authOrigin) allowed.add(authOrigin);

  const appOrigin = safeOrigin(process.env.NEXT_PUBLIC_APP_URL);
  if (appOrigin) allowed.add(appOrigin);

  if (process.env.VERCEL_URL) {
    const vercelOrigin = safeOrigin(`https://${process.env.VERCEL_URL}`);
    if (vercelOrigin) allowed.add(vercelOrigin);
  }

  const host = req.headers.get('x-forwarded-host') || req.headers.get('host');
  if (host) {
    const proto =
      req.headers.get('x-forwarded-proto') ||
      (req.url.startsWith('https://') ? 'https' : 'http');
    const hostOrigin = safeOrigin(`${proto}://${host}`);
    if (hostOrigin) allowed.add(hostOrigin);
  }

  if (!allowed.has(originHeader)) {
    throw new ApiError(403, 'forbidden', 'Cross-origin request blocked.');
  }
}

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: string): boolean {
  return UUID_REGEX.test(value);
}

export function parseUuidParam(id: string): string {
  if (!UUID_REGEX.test(id)) {
    throw new ApiError(400, 'validation_error', 'Invalid resource identifier.');
  }
  return id;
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
    return jsonNoStore(
      {
        error: err.code,
        message: err.message,
        ...(err.extra ?? {}),
      },
      err.status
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
