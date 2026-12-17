import type { BusinessProfile, Invoice } from './types';

export interface QuotaInfo {
  limit: number;
  remaining: number;
  resetsAt: string;
}

export class PdfDownloadError extends Error {
  constructor(
    public code: 'quota' | 'bot_check' | 'invalid' | 'too_large' | 'render_failed' | 'network' | 'unknown',
    public userMessage: string,
    public quota?: QuotaInfo
  ) {
    super(userMessage);
    this.name = 'PdfDownloadError';
  }
}

interface DownloadArgs {
  invoice: Invoice;
  profile: BusinessProfile;
  turnstileToken?: string;
  /** Send the logo to the server (only useful on plans that export logos). */
  includeLogo?: boolean;
}

function readQuotaHeaders(res: Response): QuotaInfo | undefined {
  const limit = res.headers.get('X-Quota-Limit');
  const remaining = res.headers.get('X-Quota-Remaining');
  const resetsAt = res.headers.get('X-Quota-Reset');
  if (limit === null || remaining === null || !resetsAt) return undefined;
  return { limit: Number(limit), remaining: Number(remaining), resetsAt };
}

function fileNameFrom(res: Response, fallback: string): string {
  const cd = res.headers.get('Content-Disposition') ?? '';
  const m = /filename="([^"]+)"/.exec(cd);
  return m?.[1] ?? fallback;
}

/** Ask the server to render the PDF (it enforces watermark, logo and limits), then save it. */
export async function downloadInvoicePdf({ invoice, profile, turnstileToken, includeLogo = false }: DownloadArgs): Promise<{ quota?: QuotaInfo }> {
  const body = JSON.stringify({
    invoice,
    profile: includeLogo ? profile : { ...profile, logoBase64: '' },
    turnstileToken,
  });

  let res: Response;
  try {
    res = await fetch('/api/pdf', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body });
  } catch {
    throw new PdfDownloadError('network', 'Could not reach the server. Check your internet connection and try again.');
  }

  const quota = readQuotaHeaders(res);

  if (!res.ok) {
    let data: { error?: string; message?: string; quota?: QuotaInfo } = {};
    try {
      data = await res.json();
    } catch {
      /* non-JSON error */
    }
    const code = (data.error as PdfDownloadError['code']) ?? 'unknown';
    const message =
      code === 'quota'
        ? `${data.message ?? 'Daily guest limit reached.'} Free accounts (10 clean PDFs/month, no watermark) are coming soon.`
        : data.message ?? 'Failed to generate the PDF. Please try again.';
    throw new PdfDownloadError(code, message, data.quota ?? quota);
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

  return { quota };
}

export async function fetchGuestQuota(): Promise<QuotaInfo | undefined> {
  try {
    const res = await fetch('/api/pdf/quota', { cache: 'no-store' });
    if (!res.ok) return undefined;
    const data = (await res.json()) as { quota?: QuotaInfo };
    return data.quota;
  } catch {
    return undefined;
  }
}
