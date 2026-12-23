'use client';

import React, { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  ArrowRight,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  Eye,
  Link2,
  Loader2,
  Mail,
  MessageCircle,
  RefreshCw,
  Send,
  Share2,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import { computePlanCostCents, formatUsdCents } from '../lib/billing/plans';
import { isReadOnlyRole, ROLE_LABELS } from '../lib/roles';
import {
  applyPromoDiscountCents,
  getActivePromoCodeSnapshot,
  getActivePromoServerSnapshot,
  normalizePromoCode,
  subscribePromoChange,
} from '../lib/billing/promo';
import { flushDraftInvoice } from '../lib/draft';
import { getEntitlements } from '../lib/entitlements';
import { formatSafeDateTime } from '../lib/invoiceDefaults';
import type { BusinessProfile, Invoice } from '../lib/types';
import type { WorkspaceMode, WorkspacePlanInfo } from '../lib/repo/types';
import {
  buildWhatsAppInvoiceMessage,
  buildWhatsAppUrl,
  canSharePdfFiles,
} from '../lib/whatsapp';

interface DeliveryEntry {
  id: string;
  channel: 'email' | 'whatsapp' | 'link';
  recipient: string;
  status: 'sent' | 'delivered' | 'opened' | 'bounced' | 'complained' | 'failed';
  note: string;
  errorMessage?: string | null;
  createdAt: string;
}

interface DeliveriesResponse {
  publicToken: string | null;
  publicUrl: string | null;
  status: string;
  sentAt: string | null;
  lastViewedAt: string | null;
  canSend: boolean;
  emailSendingPaused: boolean;
  replyToEmail: string;
  replyToVerified: boolean;
  dailyEmailLimit: number;
  emailsSentToday: number;
  dailyEmailRemaining: number;
  deliveries: DeliveryEntry[];
}

interface SendInvoiceModalProps {
  open: boolean;
  invoice: Invoice;
  businessProfile: BusinessProfile;
  mode: WorkspaceMode;
  planInfo: WorkspacePlanInfo;
  onClose: () => void;
  /** Saves an unsaved draft to Cloud before sending so it receives a real DB UUID + publicToken. */
  onEnsureSaved?: () => Promise<Invoice | null>;
  /** Called if sending transitions Draft -> Sent. */
  onStatusUpdated?: (invoiceId: string, nextStatus: 'Sent') => void;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const INPUT_CLS =
  'w-full px-3 py-2 text-xs border border-slate-200 bg-white rounded-lg text-slate-900 focus:outline-none focus:border-slate-900 focus:ring-2 focus:ring-slate-900/10';

function mapSendEmailErrorMessage(
  status: number,
  data: { error?: string; code?: string; message?: string }
): string {
  const code = (data.error || data.code || '').toLowerCase();
  const detail = data.message?.trim();

  if (code === 'email_unverified') {
    return (
      detail ||
      'Verify your business Reply-To email above before sending client invoices.'
    );
  }
  if (code === 'sending_paused') {
    return (
      detail ||
      'Email sending is paused for this workspace due to recent bounces or spam complaints.'
    );
  }
  if (code === 'daily_send_limit') {
    return (
      detail ||
      "You have reached today's workspace email sending limit. Try again tomorrow or share the hosted link."
    );
  }
  if (code === 'quota' || status === 429) {
    return (
      detail ||
      'Too many send requests right now (rate limit reached). Please wait a moment and try again.'
    );
  }
  if (code === 'email_delivery_failed' || status === 502) {
    return (
      detail ||
      'Email provider could not deliver this invoice right now. Verify the recipient address and your Reply-To email, then try again.'
    );
  }
  if (code === 'already_voided' || status === 409) {
    return detail || 'Voided or cancelled invoices cannot be emailed to clients.';
  }
  if (code === 'validation_error' || status === 400) {
    return detail || 'Please enter a valid recipient email address and note.';
  }
  if (code === 'plan_required' || status === 403) {
    return detail || 'Direct invoice emailing requires an active Pro or Business plan.';
  }
  return detail || `Could not deliver invoice email (HTTP ${status}). Please verify the recipient email and retry.`;
}

export function SendInvoiceModal({
  open,
  invoice,
  businessProfile,
  mode,
  planInfo,
  onClose,
  onEnsureSaved,
  onStatusUpdated,
}: SendInvoiceModalProps) {
  const entitlements = getEntitlements(planInfo.effectivePlan);
  const isReadOnlyViewer = mode === 'cloud' && isReadOnlyRole(planInfo.role);
  const canManageReplyTo = mode === 'guest' || planInfo.role === 'owner' || planInfo.role === 'admin';
  const canSend = mode === 'cloud' && entitlements.email && !isReadOnlyViewer;

  const [activeTab, setActiveTab] = useState<'email' | 'whatsapp' | 'link'>('email');
  const [resolvedInvoice, setResolvedInvoice] = useState<Invoice>(invoice);
  const [meta, setMeta] = useState<DeliveriesResponse | null>(null);
  const [loadingMeta, setLoadingMeta] = useState<boolean>(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [recipientEmail, setRecipientEmail] = useState<string>(invoice.clientEmail || '');
  const [personalNote, setPersonalNote] = useState<string>('');
  const [sendingEmail, setSendingEmail] = useState<boolean>(false);
  const [verifyingReplyTo, setVerifyingReplyTo] = useState<boolean>(false);
  const [verifySentMsg, setVerifySentMsg] = useState<string | null>(null);

  const [whatsappPhone, setWhatsappPhone] = useState<string>(invoice.clientPhone || '');
  const [whatsappNote, setWhatsappNote] = useState<string>('');
  const [sharingMobilePdf, setSharingMobilePdf] = useState<boolean>(false);
  const [mobileShareSupported] = useState<boolean>(() => canSharePdfFiles());

  const [copiedLink, setCopiedLink] = useState<boolean>(false);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [prevKey, setPrevKey] = useState<string>(`${open}:${invoice.id}`);
  const activePromoCode = useSyncExternalStore(
    subscribePromoChange,
    getActivePromoCodeSnapshot,
    getActivePromoServerSnapshot
  );
  const activePromo = normalizePromoCode(activePromoCode);

  const currentKey = `${open}:${invoice.id}`;
  if (currentKey !== prevKey) {
    setPrevKey(currentKey);
    setMeta(null);
    setLoadError(null);
    if (open) {
      setResolvedInvoice(invoice);
      setRecipientEmail(invoice.clientEmail || '');
      setWhatsappPhone(invoice.clientPhone || '');
      setFeedback(null);
      setVerifySentMsg(null);
    }
  }

  const fetchDeliveries = useCallback(async (invoiceId: string): Promise<boolean> => {
    setLoadingMeta(true);
    setLoadError(null);
    try {
      const res = await fetch(`/api/v1/invoices/${encodeURIComponent(invoiceId)}/deliveries`, {
        cache: 'no-store',
        credentials: 'same-origin',
      });
      if (res.ok) {
        const data: DeliveriesResponse = await res.json();
        setMeta(data);
        return true;
      }
      const errData = (await res.json().catch(() => ({}))) as { message?: string };
      setLoadError(
        errData.message || `Could not load delivery details (HTTP ${res.status}). Please retry.`
      );
      return false;
    } catch {
      setLoadError('Network error while loading delivery details. Please check your connection and retry.');
      return false;
    } finally {
      setLoadingMeta(false);
    }
  }, []);

  useEffect(() => {
    if (!open || !canSend) return;
    let alive = true;

    const init = async () => {
      let target: Invoice = invoice;
      if (!UUID_RE.test(target.id) && onEnsureSaved) {
        setLoadingMeta(true);
        const saved = await onEnsureSaved();
        if (!alive) return;
        if (!saved) {
          setLoadingMeta(false);
          setFeedback({
            kind: 'err',
            text: 'Save this invoice first before sending it to your client.',
          });
          return;
        }
        target = saved;
        setResolvedInvoice(saved);
      }
      if (UUID_RE.test(target.id) && alive) {
        await fetchDeliveries(target.id);
      }
    };

    void init();
    return () => {
      alive = false;
    };
  }, [open, canSend, invoice, onEnsureSaved, fetchDeliveries]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const proYearlyCost = computePlanCostCents('pro', 'year', 1);
  const proMonthlyCost = computePlanCostCents('pro', 'month', 1);
  const proYearlyMoLabel = formatUsdCents(
    applyPromoDiscountCents(proYearlyCost.effectiveMonthlyCents, activePromo)
  );
  const proYearlyTotalLabel = formatUsdCents(
    applyPromoDiscountCents(proYearlyCost.totalCents, activePromo)
  );
  const proMonthlyLabel = formatUsdCents(
    applyPromoDiscountCents(proMonthlyCost.totalCents, activePromo)
  );

  const hostedUrl =
    meta?.publicUrl ||
    (resolvedInvoice.publicToken && typeof window !== 'undefined'
      ? `${window.location.origin}/i/${resolvedInvoice.publicToken}`
      : '');

  const whatsappPreview = hostedUrl
    ? buildWhatsAppInvoiceMessage({
        invoice: resolvedInvoice,
        profile: businessProfile,
        hostedUrl,
        customNote: whatsappNote,
      })
    : '';

  const handleVerifyReplyTo = async () => {
    setVerifyingReplyTo(true);
    setFeedback(null);
    setVerifySentMsg(null);
    try {
      const res = await fetch('/api/v1/profile/verify-email', {
        method: 'POST',
        credentials: 'same-origin',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFeedback({ kind: 'err', text: data.message || 'Could not send verification email.' });
      } else if (data.verified) {
        setVerifySentMsg('Business Reply-To email verified!');
        if (UUID_RE.test(resolvedInvoice.id)) await fetchDeliveries(resolvedInvoice.id);
      } else {
        setVerifySentMsg(
          `Verification link sent to ${data.email}. Click it in your inbox, then come back to send.`
        );
      }
    } catch {
      setFeedback({
        kind: 'err',
        text: 'Network error while requesting Reply-To verification. Please try again.',
      });
    } finally {
      setVerifyingReplyTo(false);
    }
  };

  const handleSendEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!UUID_RE.test(resolvedInvoice.id)) return;
    setSendingEmail(true);
    setFeedback(null);
    try {
      const res = await fetch(
        `/api/v1/invoices/${encodeURIComponent(resolvedInvoice.id)}/send-email`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({
            to: recipientEmail.trim(),
            note: personalNote,
          }),
        }
      );
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        code?: string;
        message?: string;
        newStatus?: string;
        delivery?: { createdAt?: string };
      };
      if (!res.ok) {
        setFeedback({
          kind: 'err',
          text: mapSendEmailErrorMessage(res.status, data),
        });
      } else {
        setPersonalNote('');
        const sentTime = formatSafeDateTime(
          data.delivery?.createdAt || new Date().toISOString(),
          'just now'
        );
        setFeedback({
          kind: 'ok',
          text: `Invoice ${resolvedInvoice.invoiceNumber} emailed to ${recipientEmail.trim()} with PDF attached (${sentTime}).`,
        });
        if (data.newStatus === 'Sent' && resolvedInvoice.status === 'Draft') {
          onStatusUpdated?.(resolvedInvoice.id, 'Sent');
        }
        await fetchDeliveries(resolvedInvoice.id);
      }
    } catch {
      setFeedback({ kind: 'err', text: 'Network error while sending email. Please try again.' });
    } finally {
      setSendingEmail(false);
    }
  };

  const logShareEvent = async (
    channel: 'whatsapp' | 'link',
    recipient: string,
    note = ''
  ): Promise<{ ok: true } | { ok: false; error: string }> => {
    if (!UUID_RE.test(resolvedInvoice.id)) {
      return {
        ok: false,
        error: 'Save this invoice to your cloud workspace first to record delivery history.',
      };
    }
    try {
      const res = await fetch(
        `/api/v1/invoices/${encodeURIComponent(resolvedInvoice.id)}/share-event`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({ channel, recipient, note }),
        }
      );
      const data = (await res.json().catch(() => ({}))) as {
        newStatus?: string;
        message?: string;
      };
      if (!res.ok) {
        return {
          ok: false,
          error: data.message || `Server returned HTTP ${res.status} while recording share activity.`,
        };
      }
      if (data.newStatus === 'Sent' && resolvedInvoice.status === 'Draft') {
        setResolvedInvoice((prev) => ({ ...prev, status: 'Sent' }));
        onStatusUpdated?.(resolvedInvoice.id, 'Sent');
      }
      await fetchDeliveries(resolvedInvoice.id);
      return { ok: true };
    } catch {
      return {
        ok: false,
        error: 'Network error while recording share activity.',
      };
    }
  };

  const handleOpenWhatsApp = async () => {
    if (!hostedUrl) return;
    const url = buildWhatsAppUrl(whatsappPhone, whatsappPreview);
    window.open(url, '_blank', 'noopener,noreferrer');
    setFeedback({ kind: 'ok', text: 'Opened WhatsApp with your invoice summary and hosted link.' });
    const logged = await logShareEvent('whatsapp', whatsappPhone || 'WhatsApp', whatsappNote);
    if (!logged.ok) {
      setFeedback({
        kind: 'err',
        text: `Opened WhatsApp, but failed to record the share event: ${logged.error}`,
      });
    }
  };

  const handleMobileSharePdf = async () => {
    if (!meta?.publicToken) return;
    setSharingMobilePdf(true);
    setFeedback(null);
    try {
      const res = await fetch(`/i/${encodeURIComponent(meta.publicToken)}/pdf`);
      if (!res.ok) throw new Error('Could not generate PDF');
      const blob = await res.blob();
      const file = new File([blob], `Invoice_${resolvedInvoice.invoiceNumber}.pdf`, {
        type: 'application/pdf',
      });
      await navigator.share({
        title: `Invoice ${resolvedInvoice.invoiceNumber}`,
        text: whatsappPreview,
        files: [file],
      });
      setFeedback({ kind: 'ok', text: 'Shared PDF invoice via your device share sheet.' });
      const logged = await logShareEvent(
        'whatsapp',
        whatsappPhone || 'Mobile PDF Share',
        whatsappNote
      );
      if (!logged.ok) {
        setFeedback({
          kind: 'err',
          text: `Shared PDF, but failed to record the share event: ${logged.error}`,
        });
      }
    } catch (err) {
      if ((err as Error)?.name !== 'AbortError') {
        setFeedback({
          kind: 'err',
          text: 'Your browser could not attach the PDF directly. Use "Open in WhatsApp" instead.',
        });
      }
    } finally {
      setSharingMobilePdf(false);
    }
  };

  const handleCopyHostedLink = async () => {
    if (!hostedUrl) return;
    setFeedback(null);
    try {
      await navigator.clipboard.writeText(hostedUrl);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      setFeedback({
        kind: 'err',
        text: 'Could not access clipboard automatically. Please select and copy the hosted link manually.',
      });
      return;
    }
    const logged = await logShareEvent('link', 'Copied hosted link');
    if (!logged.ok) {
      setFeedback({
        kind: 'err',
        text: `Hosted link copied, but failed to record the share event: ${logged.error}`,
      });
    } else {
      setFeedback({
        kind: 'ok',
        text: 'Hosted link copied and recorded in the delivery timeline.',
      });
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-[2px] p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="send-invoice-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-white border border-slate-200 rounded-xl shadow-2xl max-w-xl w-full max-h-[90vh] overflow-y-auto">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between gap-4">
          <div>
            <h2 id="send-invoice-title" className="text-base font-bold text-slate-900">
              Send Invoice <span className="font-mono">#{resolvedInvoice.invoiceNumber}</span>
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Email with PDF attachment, WhatsApp share, and hosted client link
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close send modal"
            className="min-w-[28px] min-h-[28px] inline-flex items-center justify-center text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Read-only Viewer Notice OR Non-Pro Upgrade Gate */}
        {isReadOnlyViewer ? (
          <div className="p-6 space-y-4">
            <div className="p-5 bg-slate-50 border border-slate-200 rounded-xl space-y-2.5">
              <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 text-[11px] font-semibold bg-slate-200/80 text-slate-800 rounded-full">
                <Eye className="w-3 h-3" />
                <span>
                  Read-Only {planInfo.role !== 'guest' ? ROLE_LABELS[planInfo.role] : 'Viewer'} Access
                </span>
              </div>
              <h3 className="text-base font-bold text-slate-900">
                Sending invoices requires Member, Accountant, or Admin permission
              </h3>
              <p className="text-xs text-slate-600 leading-relaxed">
                You currently have read-only{' '}
                {planInfo.role !== 'guest' ? ROLE_LABELS[planInfo.role] : 'Viewer'} access in{' '}
                <strong className="text-slate-900">{planInfo.orgName || 'this workspace'}</strong>.
                You can browse invoices, inspect totals, and download PDFs, while emailing or
                sharing client links requires an Owner, Admin, Accountant, or Member role.
              </p>
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-lg cursor-pointer transition-colors"
              >
                Got it
              </button>
            </div>
          </div>
        ) : !canSend ? (
          <div className="p-6 space-y-5">
            <div className="p-5 bg-slate-50 border border-slate-200 rounded-xl space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 text-[11px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200 rounded-full">
                  <Sparkles className="w-3 h-3" />
                  <span>Pro &amp; Business Feature</span>
                </div>
                {activePromo ? (
                  <span className="px-2.5 py-0.5 text-[11px] font-bold bg-[#047857] text-white rounded-full tabular-nums">
                    {proYearlyMoLabel}/mo billed yearly · {activePromo.percentOff}% Off (
                    {activePromo.code})
                  </span>
                ) : (
                  <span className="px-2.5 py-0.5 text-[11px] font-bold bg-emerald-100 text-emerald-900 rounded-full tabular-nums">
                    $8/mo billed yearly · Save 20%
                  </span>
                )}
              </div>
              <div className="space-y-1">
                <h3 className="text-base font-bold text-slate-900">
                  Send invoices directly via Email, WhatsApp &amp; Hosted Link
                </h3>
                <p className="text-xs text-slate-600 leading-relaxed">
                  {activePromo ? (
                    <>
                      Deliver polished invoices in 1 click and see when your client views them —
                      just{' '}
                      <strong className="text-slate-900 tabular-nums">
                        {proYearlyMoLabel}/mo billed yearly ({proYearlyTotalLabel}/yr ·{' '}
                        {activePromo.percentOff}% off with {activePromo.code})
                      </strong>{' '}
                      or {proMonthlyLabel}/mo monthly.
                    </>
                  ) : (
                    <>
                      Deliver polished invoices in 1 click and see when your client views them —
                      just{' '}
                      <strong className="text-slate-900">
                        $8/mo billed yearly ($96/yr · Save 20%)
                      </strong>{' '}
                      or $10/mo monthly.
                    </>
                  )}
                </p>
              </div>
              <ul className="space-y-2 text-xs text-slate-700">
                {[
                  'Email clients straight from FreeInvoice with your PDF attached & verified Reply-To',
                  'Instant 1-click WhatsApp invoice messages + mobile native PDF share ($0 extra fees)',
                  'Hosted freeinvoice.live/i/... client links with Pay Now button & automatic Viewed tracking',
                  'Unlimited watermark-free PDFs, custom logo on exports & all 5 templates (+ Modern & Bold)',
                ].map((item) => (
                  <li key={item} className="flex items-start gap-2">
                    <Check className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
              <span className="inline-flex items-center gap-1.5 text-[11px] text-slate-600">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                <span>7-day free trial · Cancel anytime before Day 7</span>
              </span>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 text-xs font-semibold text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg cursor-pointer"
                >
                  Maybe later
                </button>
                <Link
                  href={
                    mode === 'guest'
                      ? `/sign-up?next=${encodeURIComponent('/pricing?plan=pro&interval=year')}`
                      : '/pricing?plan=pro&interval=year'
                  }
                  onClick={() => {
                    if (mode === 'guest') flushDraftInvoice();
                    onClose();
                  }}
                  className="px-4 py-2 bg-[#047857] hover:bg-[#065F46] text-white text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 transition-colors shadow-xs"
                >
                  <span>
                    {activePromo
                      ? `Upgrade to Pro — ${proYearlyMoLabel}/mo billed yearly (${activePromo.code})`
                      : 'Upgrade to Pro — $8/mo billed yearly'}
                  </span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              </div>
            </div>
          </div>
        ) : (
          <>
            {/* Tabs */}
            <div className="px-6 pt-3 border-b border-slate-200 flex items-center gap-1 text-xs font-semibold">
              {[
                { id: 'email' as const, label: 'Email + PDF', icon: Mail },
                { id: 'whatsapp' as const, label: 'WhatsApp', icon: MessageCircle },
                { id: 'link' as const, label: 'Link & Timeline', icon: Link2 },
              ].map((tab) => {
                const Icon = tab.icon;
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    className={`px-3.5 py-2.5 border-b-2 inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                      active
                        ? 'border-slate-900 text-slate-900'
                        : 'border-transparent text-slate-500 hover:text-slate-900'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>

            <div className="p-6 space-y-4">
              {loadingMeta && !meta && (
                <div className="flex items-center justify-center py-6 text-xs text-slate-500 gap-2">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Preparing hosted invoice link...</span>
                </div>
              )}

              {!loadingMeta && !meta && loadError && (
                <div
                  role="alert"
                  className="p-4 rounded-xl border border-rose-200 bg-rose-50 text-rose-900 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                    <span>{loadError}</span>
                  </div>
                  {UUID_RE.test(resolvedInvoice.id) && (
                    <button
                      type="button"
                      onClick={() => void fetchDeliveries(resolvedInvoice.id)}
                      className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-lg cursor-pointer transition-colors"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>Retry</span>
                    </button>
                  )}
                </div>
              )}

              {feedback && (
                <div
                  role={feedback.kind === 'err' ? 'alert' : 'status'}
                  className={`p-3 rounded-xl border text-xs flex items-start gap-2 ${
                    feedback.kind === 'ok'
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
                      : 'bg-rose-50 border-rose-200 text-rose-800'
                  }`}
                >
                  {feedback.kind === 'ok' ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                  ) : (
                    <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  )}
                  <span>{feedback.text}</span>
                </div>
              )}

              {/* TAB 1: EMAIL */}
              {activeTab === 'email' && meta && (
                <form onSubmit={(e) => void handleSendEmail(e)} className="space-y-4">
                  <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <ShieldCheck
                        className={`w-4 h-4 shrink-0 ${
                          meta.replyToVerified ? 'text-emerald-700' : 'text-amber-600'
                        }`}
                      />
                      <span className="truncate text-slate-600">
                        Replies go to: <strong className="text-slate-900">{meta.replyToEmail}</strong>
                      </span>
                    </div>
                    {meta.replyToVerified ? (
                      <span className="px-2 py-0.5 text-[10px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200 rounded-full shrink-0">
                        Verified
                      </span>
                    ) : canManageReplyTo ? (
                      <button
                        type="button"
                        disabled={verifyingReplyTo}
                        onClick={() => void handleVerifyReplyTo()}
                        className="shrink-0 px-3 py-1 bg-amber-900 hover:bg-amber-800 text-white text-[11px] font-semibold rounded-lg cursor-pointer disabled:opacity-60"
                      >
                        {verifyingReplyTo ? 'Sending...' : 'Verify Reply-To Email'}
                      </button>
                    ) : (
                      <span className="px-2 py-0.5 text-[10px] font-semibold bg-amber-50 text-amber-900 border border-amber-200 rounded-full shrink-0">
                        Owner/Admin must verify
                      </span>
                    )}
                  </div>

                  {verifySentMsg && (
                    <p className="text-xs text-emerald-950 bg-emerald-50 border border-emerald-200 rounded-xl px-3.5 py-2.5">
                      {verifySentMsg}
                    </p>
                  )}

                  {meta.emailSendingPaused && (
                    <p className="text-xs text-rose-800 bg-rose-50 border border-rose-200 rounded-xl px-3.5 py-2.5">
                      Email sending is paused for this workspace due to recent bounces or complaints.
                    </p>
                  )}

                  <div className="space-y-1.5">
                    <label
                      htmlFor="send-recipient-email"
                      className="block text-[11px] font-semibold text-slate-600"
                    >
                      Client Email Address <span className="text-rose-500">*</span>
                    </label>
                    <input
                      id="send-recipient-email"
                      name="recipientEmail"
                      type="email"
                      autoComplete="email"
                      required
                      value={recipientEmail}
                      onChange={(e) => setRecipientEmail(e.target.value)}
                      placeholder="client@company.com"
                      className={INPUT_CLS}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="send-personal-note"
                      className="block text-[11px] font-semibold text-slate-600"
                    >
                      Personal Note (Plain Text, Optional)
                    </label>
                    <textarea
                      id="send-personal-note"
                      name="personalNote"
                      rows={3}
                      maxLength={1000}
                      value={personalNote}
                      onChange={(e) => setPersonalNote(e.target.value)}
                      placeholder="Hi! Please find your invoice attached. Let me know if you have any questions."
                      className={INPUT_CLS}
                    />
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                    <span className="text-[11px] text-slate-500 tabular-nums">
                      PDF attached + hosted link · {meta.dailyEmailRemaining}/{meta.dailyEmailLimit} left today
                    </span>
                    <button
                      type="submit"
                      disabled={sendingEmail || !meta.replyToVerified || meta.emailSendingPaused}
                      className="px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                    >
                      {sendingEmail ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          <span>Sending...</span>
                        </>
                      ) : (
                        <>
                          <Send className="w-3.5 h-3.5" />
                          <span>Send Invoice</span>
                        </>
                      )}
                    </button>
                  </div>
                </form>
              )}

              {/* TAB 2: WHATSAPP */}
              {activeTab === 'whatsapp' && meta && (
                <div className="space-y-4">
                  <div className="space-y-1.5">
                    <label
                      htmlFor="send-whatsapp-phone"
                      className="block text-[11px] font-semibold text-slate-600"
                    >
                      Client WhatsApp Number (with country code, optional)
                    </label>
                    <input
                      id="send-whatsapp-phone"
                      name="whatsappPhone"
                      type="tel"
                      autoComplete="tel"
                      value={whatsappPhone}
                      onChange={(e) => setWhatsappPhone(e.target.value)}
                      placeholder="+1 416 555 0199"
                      className={INPUT_CLS}
                    />
                    <p className="text-[11px] text-slate-500">
                      Leave blank to pick any contact directly inside WhatsApp. Sent from your own WhatsApp number at $0 cost.
                    </p>
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="send-whatsapp-note"
                      className="block text-[11px] font-semibold text-slate-600"
                    >
                      Optional Note
                    </label>
                    <input
                      id="send-whatsapp-note"
                      name="whatsappNote"
                      type="text"
                      maxLength={300}
                      value={whatsappNote}
                      onChange={(e) => setWhatsappNote(e.target.value)}
                      placeholder="Thanks for working with us!"
                      className={INPUT_CLS}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <p className="text-[11px] font-semibold text-slate-500">Message Preview</p>
                    <pre className="p-3.5 bg-emerald-50/60 border border-emerald-200 rounded-xl text-xs text-slate-800 whitespace-pre-wrap font-sans leading-relaxed">
                      {whatsappPreview}
                    </pre>
                  </div>

                  <div className="flex flex-wrap items-center justify-end gap-2">
                    {mobileShareSupported && (
                      <button
                        type="button"
                        disabled={sharingMobilePdf}
                        onClick={() => void handleMobileSharePdf()}
                        className="px-3.5 py-2 border border-slate-300 bg-white hover:bg-slate-50 text-slate-900 text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                      >
                        {sharingMobilePdf ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Share2 className="w-3.5 h-3.5" />
                        )}
                        <span>Share PDF File</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void handleOpenWhatsApp()}
                      className="px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      <span>Open in WhatsApp</span>
                    </button>
                  </div>
                </div>
              )}

              {/* TAB 3: HOSTED LINK & TIMELINE */}
              {activeTab === 'link' && meta && (
                <div className="space-y-5">
                  <div className="space-y-1.5">
                    <label
                      htmlFor="send-hosted-url"
                      className="block text-[11px] font-semibold text-slate-600"
                    >
                      Hosted Client Invoice Link (No Login Required)
                    </label>
                    <div className="flex gap-2">
                      <input
                        id="send-hosted-url"
                        name="hostedUrl"
                        type="text"
                        readOnly
                        value={hostedUrl}
                        className="flex-1 px-3 py-2 text-xs font-mono bg-slate-50 border border-slate-200 rounded-lg text-slate-800"
                      />
                      <button
                        type="button"
                        onClick={() => void handleCopyHostedLink()}
                        className="px-3.5 py-2 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                      >
                        {copiedLink ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                        <span>{copiedLink ? 'Copied' : 'Copy'}</span>
                      </button>
                      <a
                        href={hostedUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-3 py-2 border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold rounded-lg inline-flex items-center gap-1 shrink-0"
                        title="Open hosted invoice page"
                        aria-label="Open hosted invoice page"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    </div>
                    <p className="text-[11px] text-slate-500">
                      Private unindexed URL (noindex). Opening this link automatically marks a Sent invoice as <strong>Viewed</strong>.
                    </p>
                  </div>

                  {meta.lastViewedAt && (
                    <div className="p-3.5 bg-sky-50 border border-sky-200 rounded-xl text-xs text-sky-950 flex items-center gap-2">
                      <Eye className="w-4 h-4 text-sky-700 shrink-0" />
                      <span>
                        Last viewed by client on{' '}
                        <strong>{formatSafeDateTime(meta.lastViewedAt, 'recently')}</strong>
                      </span>
                    </div>
                  )}

                  <div className="space-y-2">
                    <h3 className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                      Delivery Timeline
                    </h3>
                    {meta.deliveries.length === 0 ? (
                      <p className="text-xs text-slate-500 py-3">
                        Not sent yet. Send by email, WhatsApp, or share the hosted link above.
                      </p>
                    ) : (
                      <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                        {meta.deliveries.map((d) => (
                          <div
                            key={d.id}
                            className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs"
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                              <div className="min-w-0">
                                <p className="font-semibold text-slate-900 truncate">
                                  {d.channel === 'email'
                                    ? `Email to ${d.recipient}`
                                    : d.channel === 'whatsapp'
                                      ? `WhatsApp (${d.recipient})`
                                      : 'Hosted link shared'}
                                </p>
                                <p className="text-[11px] text-slate-500">
                                  {formatSafeDateTime(d.createdAt, '—')}
                                </p>
                              </div>
                            </div>
                            <span
                              className={`px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider rounded-full border shrink-0 ${
                                d.status === 'delivered' || d.status === 'opened'
                                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                  : d.status === 'bounced' || d.status === 'complained' || d.status === 'failed'
                                    ? 'bg-rose-50 text-rose-800 border-rose-200'
                                    : 'bg-slate-100 text-slate-700 border-slate-200'
                              }`}
                            >
                              {d.status}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
