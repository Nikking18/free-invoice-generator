import type { BusinessProfile, Invoice } from './types';
import type { Plan, TrialInfo } from './entitlements';

export interface QuotaInfo {
  limit: number;
  used: number;
  remaining: number;
  period: 'day' | 'month';
  resetsAt: string;
}

export interface PdfQuotaState {
  authenticated: boolean;
  plan: Plan;
  trial: TrialInfo | null;
  /** null when unlimited (Pro Trial, Pro, Business) */
  quota: QuotaInfo | null;
}

export type PdfDownloadErrorCode =
  | 'quota'
  | 'bot_check'
  | 'forbidden'
  | 'validation_error'
  | 'payload_too_large'
  | 'server_error'
  | 'network'
  | 'unknown';

const KNOWN_API_PDF_ERROR_CODES = new Set<PdfDownloadErrorCode>([
  'quota',
  'bot_check',
  'forbidden',
  'validation_error',
  'payload_too_large',
  'server_error',
]);

function resolvePdfErrorCode(status: number, rawError?: string): PdfDownloadErrorCode {
  if (rawError) {
    const normalized = rawError.toLowerCase() as PdfDownloadErrorCode;
    if (KNOWN_API_PDF_ERROR_CODES.has(normalized)) {
      return normalized;
    }
  }
  if (status === 400) return 'validation_error';
  if (status === 403) return 'bot_check';
  if (status === 413) return 'payload_too_large';
  if (status === 429) return 'quota';
  if (status >= 500) return 'server_error';
  return 'unknown';
}

export class PdfDownloadError extends Error {
  constructor(
    public code: PdfDownloadErrorCode,
    public userMessage: string,
    public quota?: QuotaInfo,
    public plan?: Plan
  ) {
    super(userMessage);
    this.name = 'PdfDownloadError';
  }
}

interface DownloadArgs {
  invoice: Invoice;
  profile: BusinessProfile;
  turnstileToken?: string;
  mode?: 'guest' | 'cloud';
}

function normalizeQuota(raw: Partial<QuotaInfo> & { per?: 'day' | 'month' } | undefined): QuotaInfo | undefined {
  if (!raw || typeof raw.limit !== 'number' || typeof raw.remaining !== 'number' || !raw.resetsAt) {
    return undefined;
  }
  const period = raw.period === 'month' || raw.per === 'month' ? 'month' : 'day';
  const used = typeof raw.used === 'number' ? raw.used : Math.max(0, raw.limit - raw.remaining);
  return {
    limit: raw.limit,
    used,
    remaining: raw.remaining,
    period,
    resetsAt: raw.resetsAt,
  };
}

function readQuotaHeaders(res: Response): QuotaInfo | undefined {
  const limit = res.headers.get('X-Quota-Limit');
  const remaining = res.headers.get('X-Quota-Remaining');
  const resetsAt = res.headers.get('X-Quota-Reset');
  if (limit === null || remaining === null || !resetsAt) return undefined;
  const periodHeader = res.headers.get('X-Quota-Period');
  const period: 'day' | 'month' = periodHeader === 'month' ? 'month' : 'day';
  const limitNum = Number(limit);
  const remainingNum = Number(remaining);
  return {
    limit: limitNum,
    used: Math.max(0, limitNum - remainingNum),
    remaining: remainingNum,
    period,
    resetsAt,
  };
}

function fileNameFrom(res: Response, fallback: string): string {
  const cd = res.headers.get('Content-Disposition') ?? '';
  const m = /filename="([^"]+)"/.exec(cd);
  return m?.[1] ?? fallback;
}

/**
 * Ask the server to render the PDF (enforcing watermark, logo, template and limits), then download it.
 * Strips logoBase64 in both modes: in Guest/Free logos aren't exported, and in Cloud Pro/Trial the server
 * reads the workspace's sanitized logo directly from private storage.
 */
export async function downloadInvoicePdf({
  invoice,
  profile,
  turnstileToken,
  mode = 'guest',
}: DownloadArgs): Promise<{ quota?: QuotaInfo }> {
  const sanitizedProfile: BusinessProfile = { ...profile, logoBase64: '' };
  const payload: Record<string, unknown> = {
    invoice,
    profile: sanitizedProfile,
  };
  if (mode === 'guest' && turnstileToken) {
    payload.turnstileToken = turnstileToken;
  }

  let res: Response;
  try {
    res = await fetch('/api/pdf', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify(payload),
    });
  } catch {
    throw new PdfDownloadError(
      'network',
      'Could not reach the server. Check your internet connection and try again.'
    );
  }

  const headerQuota = readQuotaHeaders(res);

  if (!res.ok) {
    let data: {
      error?: string;
      plan?: Plan;
      message?: string;
      quota?: Partial<QuotaInfo> & { per?: 'day' | 'month' };
    } = {};
    try {
      data = await res.json();
    } catch {
      /* non-JSON error */
    }
    const code = resolvePdfErrorCode(res.status, data.error);
    const quota = normalizeQuota(data.quota) ?? headerQuota;
    const defaultQuotaMessage =
      data.plan === 'free'
        ? 'You have reached your monthly Free PDF download limit.'
        : 'You have used today’s free guest PDF downloads. Sign up for a free account to get 10 clean PDFs every month.';
    const message =
      code === 'quota'
        ? data.message || defaultQuotaMessage
        : data.message || 'Failed to generate the PDF. Please try again.';
    throw new PdfDownloadError(code, message, quota, data.plan);
  }

  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileNameFrom(res, `Invoice_${invoice.invoiceNumber || 'Draft'}.pdf`);
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);

  return { quota: headerQuota };
}

/**
 * Download an authoritative PDF rendered strictly from a persisted cloud invoice record.
 * Used by read-only VIEWER roles (who are blocked from posting arbitrary payloads to POST /api/pdf).
 */
export async function downloadSavedInvoicePdf(
  invoiceId: string,
  fallbackInvoiceNumber?: string
): Promise<{ quota?: QuotaInfo }> {
  let res: Response;
  try {
    res = await fetch(`/api/v1/invoices/${encodeURIComponent(invoiceId)}/pdf`, {
      method: 'GET',
      cache: 'no-store',
      credentials: 'same-origin',
    });
  } catch {
    throw new PdfDownloadError(
      'network',
      'Could not reach the server. Check your internet connection and try again.'
    );
  }

  const headerQuota = readQuotaHeaders(res);

  if (!res.ok) {
    let data: {
      error?: string;
      plan?: Plan;
      message?: string;
      quota?: Partial<QuotaInfo> & { per?: 'day' | 'month' };
    } = {};
    try {
      data = await res.json();
    } catch {
      /* non-JSON error */
    }
    const code = resolvePdfErrorCode(res.status, data.error);
    const quota = normalizeQuota(data.quota) ?? headerQuota;
    throw new PdfDownloadError(
      code,
      data.message || 'Failed to download the saved invoice PDF. Please try again.',
      quota,
      data.plan
    );
  }

  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileNameFrom(res, `Invoice_${fallbackInvoiceNumber || 'Saved'}.pdf`);
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);

  return { quota: headerQuota };
}

export async function fetchPdfQuota(): Promise<PdfQuotaState | undefined> {
  try {
    const res = await fetch('/api/pdf/quota', {
      cache: 'no-store',
      credentials: 'same-origin',
    });
    if (!res.ok) return undefined;
    const data = (await res.json()) as {
      authenticated?: boolean;
      plan?: Plan;
      trial?: TrialInfo | null;
      quota?: (Partial<QuotaInfo> & { per?: 'day' | 'month' }) | null;
    };
    const plan: Plan = data.plan ?? (data.authenticated ? 'free' : 'guest');
    return {
      authenticated: Boolean(data.authenticated),
      plan,
      trial: data.trial ?? null,
      quota: data.quota ? (normalizeQuota(data.quota) ?? null) : null,
    };
  } catch {
    return undefined;
  }
}

/** Backward-compatible helper returning only the quota counters. */
export async function fetchGuestQuota(): Promise<QuotaInfo | undefined> {
  const state = await fetchPdfQuota();
  return state?.quota ?? undefined;
}
