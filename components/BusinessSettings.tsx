/* eslint-disable @next/next/no-img-element */
'use client';

import { useState, useRef, useEffect } from 'react';
import Link from 'next/link';
import {
  BusinessProfile,
  CURRENCIES,
  PAYMENT_TERMS_OPTIONS,
  PdfTemplateStyle,
  ALL_TEMPLATE_STYLES,
  getProfileLogoSrc,
} from '../lib/types';
import { isTemplateAllowed } from '../lib/entitlements';
import { GUEST_PLAN_INFO, RepoError, type WorkspaceMode, type WorkspacePlanInfo } from '../lib/repo/types';
import { useTranslation } from '../lib/i18n/LanguageContext';
import { TaxRatesManager } from './TaxRatesManager';
import {
  Building2,
  Upload,
  Trash2,
  Save,
  RotateCcw,
  CheckCircle,
  ShieldCheck,
  AlertCircle,
  Layout,
  Cloud,
  Loader2,
  Sparkles,
  Check,
  X,
  CreditCard,
  ExternalLink,
  RefreshCw,
  Unlink,
  Lock,
} from 'lucide-react';

const ALLOWED_LOGO_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);
const MAX_LOGO_BYTES = 2 * 1024 * 1024;

const ACCENT_SWATCHES = [
  { hex: '#111827', label: 'Slate' },
  { hex: '#047857', label: 'Emerald' },
  { hex: '#1D4ED8', label: 'Royal Blue' },
  { hex: '#0369A1', label: 'Ocean' },
  { hex: '#7C3AED', label: 'Violet' },
  { hex: '#B45309', label: 'Amber' },
  { hex: '#BE123C', label: 'Crimson' },
];

interface BusinessSettingsProps {
  profile: BusinessProfile;
  mode?: WorkspaceMode;
  planInfo?: WorkspacePlanInfo;
  onSaveProfile: (profile: BusinessProfile) => Promise<unknown>;
  onClearProfile: () => Promise<unknown>;
  onUploadLogo?: (file: File) => Promise<{ logoBase64?: string; logoUrl?: string }>;
  onRemoveLogo?: () => Promise<void>;
}

const INPUT_CLS =
  'w-full rounded-lg border border-slate-200 bg-white text-slate-900 px-3 py-2 text-xs focus:outline-none focus:border-slate-900 focus:ring-2 focus:ring-slate-900/10';
const LABEL_CLS = 'block text-[11px] font-semibold text-slate-600 mb-1.5';

export function BusinessSettings({
  profile,
  mode = 'guest',
  planInfo = GUEST_PLAN_INFO,
  onSaveProfile,
  onClearProfile,
  onUploadLogo,
  onRemoveLogo,
}: BusinessSettingsProps) {
  const { t } = useTranslation();
  const [formData, setFormData] = useState<BusinessProfile>(profile);
  const [prevProfile, setPrevProfile] = useState<BusinessProfile>(profile);
  const [notification, setNotification] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [logoError, setLogoError] = useState<string | null>(null);
  const [isDraggingLogo, setIsDraggingLogo] = useState<boolean>(false);
  const [isUploadingLogo, setIsUploadingLogo] = useState<boolean>(false);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [isResetting, setIsResetting] = useState<boolean>(false);
  const [showClearConfirm, setShowClearConfirm] = useState(false);
  const [reviewLinkUrl, setReviewLinkUrl] = useState<string>('');
  const [reviewLinkDirty, setReviewLinkDirty] = useState<boolean>(false);
  const [connectStatus, setConnectStatus] = useState<{
    loaded: boolean;
    configured: boolean;
    eligiblePlan: boolean;
    connected: boolean;
    accountId: string | null;
    chargesEnabled: boolean;
    payoutsEnabled: boolean;
    detailsSubmitted: boolean;
  }>({
    loaded: false,
    configured: false,
    eligiblePlan: planInfo.effectivePlan === 'pro' || planInfo.effectivePlan === 'business',
    connected: false,
    accountId: null,
    chargesEnabled: false,
    payoutsEnabled: false,
    detailsSubmitted: false,
  });
  const [connectBusy, setConnectBusy] = useState<'onboard' | 'sync' | 'disconnect' | null>(null);
  const [connectError, setConnectError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (mode !== 'cloud') return;
    let alive = true;
    fetch('/api/v1/dashboard/ftu', {
      cache: 'no-store',
      credentials: 'same-origin',
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { reviewLinkUrl?: string | null } | null) => {
        if (!alive || !data) return;
        setReviewLinkUrl(data.reviewLinkUrl ?? '');
        setReviewLinkDirty(false);
      })
      .catch(() => {
        /* non-fatal */
      });
    return () => {
      alive = false;
    };
  }, [mode, planInfo.orgId]);

  useEffect(() => {
    if (mode !== 'cloud' || (planInfo.role !== 'owner' && planInfo.role !== 'admin')) return;
    let alive = true;
    fetch('/api/v1/payments/connect', {
      cache: 'no-store',
      credentials: 'same-origin',
    })
      .then((res) => (res.ok ? res.json() : null))
      .then(
        async (
          data: {
            configured?: boolean;
            eligiblePlan?: boolean;
            connected?: boolean;
            accountId?: string | null;
            chargesEnabled?: boolean;
            payoutsEnabled?: boolean;
            detailsSubmitted?: boolean;
          } | null
        ) => {
          if (!alive || !data) return;
          const nextState = {
            loaded: true,
            configured: Boolean(data.configured),
            eligiblePlan: Boolean(data.eligiblePlan),
            connected: Boolean(data.connected),
            accountId: data.accountId ?? null,
            chargesEnabled: Boolean(data.chargesEnabled),
            payoutsEnabled: Boolean(data.payoutsEnabled),
            detailsSubmitted: Boolean(data.detailsSubmitted),
          };
          setConnectStatus(nextState);

          if (
            typeof window !== 'undefined' &&
            planInfo.role === 'owner' &&
            nextState.connected &&
            nextState.configured &&
            nextState.eligiblePlan
          ) {
            const connectParam = new URLSearchParams(window.location.search).get('connect');
            if (connectParam === 'return' || connectParam === 'refresh') {
              try {
                const syncRes = await fetch('/api/v1/payments/connect', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  credentials: 'same-origin',
                  body: JSON.stringify({ action: 'sync' }),
                });
                if (syncRes.ok && alive) {
                  const synced = (await syncRes.json()) as typeof data;
                  setConnectStatus({
                    loaded: true,
                    configured: Boolean(synced.configured),
                    eligiblePlan: Boolean(synced.eligiblePlan),
                    connected: Boolean(synced.connected),
                    accountId: synced.accountId ?? null,
                    chargesEnabled: Boolean(synced.chargesEnabled),
                    payoutsEnabled: Boolean(synced.payoutsEnabled),
                    detailsSubmitted: Boolean(synced.detailsSubmitted),
                  });
                }
              } catch {
                /* non-fatal */
              }
            }
          }
        }
      )
      .catch(() => {
        if (alive) {
          setConnectStatus((prev) => ({ ...prev, loaded: true }));
        }
      });
    return () => {
      alive = false;
    };
  }, [mode, planInfo.orgId, planInfo.role]);

  useEffect(() => {
    if (!showClearConfirm) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowClearConfirm(false);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [showClearConfirm]);

  if (prevProfile !== profile) {
    const onlyLogoChanged =
      prevProfile.name === profile.name &&
      prevProfile.ownerName === profile.ownerName &&
      prevProfile.email === profile.email &&
      prevProfile.phone === profile.phone &&
      prevProfile.website === profile.website &&
      prevProfile.address === profile.address &&
      prevProfile.taxId === profile.taxId &&
      prevProfile.defaultCurrency === profile.defaultCurrency &&
      prevProfile.defaultTaxRate === profile.defaultTaxRate &&
      prevProfile.defaultPaymentTerms === profile.defaultPaymentTerms &&
      prevProfile.defaultNotes === profile.defaultNotes &&
      prevProfile.defaultTerms === profile.defaultTerms &&
      prevProfile.defaultTemplateStyle === profile.defaultTemplateStyle &&
      prevProfile.defaultInvoiceLanguage === profile.defaultInvoiceLanguage;

    setPrevProfile(profile);
    if (onlyLogoChanged) {
      setFormData((prev) => ({
        ...prev,
        logoUrl: profile.logoUrl,
        logoBase64: profile.logoBase64,
      }));
    } else {
      setFormData(profile);
    }
  }

  const canEditOrgSettings =
    mode === 'guest' || planInfo.role === 'owner' || planInfo.role === 'admin';
  const isProBrandingAllowed =
    planInfo.effectivePlan === 'pro' || planInfo.effectivePlan === 'business';
  const logoSrc = getProfileLogoSrc(formData);
  const activeAccent =
    isProBrandingAllowed &&
    formData.brandAccentColor &&
    /^#[0-9a-fA-F]{6}$/.test(formData.brandAccentColor)
      ? formData.brandAccentColor
      : '#111827';

  const processLogoFile = async (file: File) => {
    if (!canEditOrgSettings) return;
    setLogoError(null);

    if (!ALLOWED_LOGO_TYPES.has(file.type)) {
      setLogoError('Please upload a PNG, JPG, or WebP logo image.');
      return;
    }

    if (file.size > MAX_LOGO_BYTES) {
      setLogoError('Logo file size must be under 2 MB.');
      return;
    }

    if (mode === 'cloud' && onUploadLogo) {
      setIsUploadingLogo(true);
      try {
        const res = await onUploadLogo(file);
        setFormData((prev) => ({
          ...prev,
          logoUrl: res.logoUrl ?? prev.logoUrl,
          logoBase64: '',
        }));
        setNotification({
          type: 'success',
          message: 'Logo uploaded and synced to your workspace.',
        });
      } catch (err) {
        setLogoError(
          err instanceof RepoError
            ? err.userMessage
            : 'Could not upload logo. Please try again.'
        );
      } finally {
        setIsUploadingLogo(false);
      }
      return;
    }

    const reader = new FileReader();
    reader.onload = (event) => {
      const base64 = event.target?.result as string;
      setFormData((prev) => ({ ...prev, logoBase64: base64, logoUrl: null }));
    };
    reader.onerror = () => {
      setLogoError('Could not read the selected image file.');
    };
    reader.readAsDataURL(file);
  };

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await processLogoFile(file);
  };

  const handleLogoDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDraggingLogo(false);
    const file = e.dataTransfer.files?.[0];
    if (!file) return;
    await processLogoFile(file);
  };

  const handleRemoveLogoClick = async () => {
    setLogoError(null);
    if (mode === 'cloud' && onRemoveLogo) {
      setIsUploadingLogo(true);
      try {
        await onRemoveLogo();
        setFormData((prev) => ({ ...prev, logoUrl: null, logoBase64: '' }));
        setNotification({ type: 'success', message: 'Logo removed.' });
      } catch (err) {
        setLogoError(
          err instanceof RepoError ? err.userMessage : 'Could not remove logo. Please try again.'
        );
      } finally {
        setIsUploadingLogo(false);
      }
      return;
    }
    setFormData((prev) => ({ ...prev, logoBase64: '', logoUrl: null }));
  };

  const handleCurrencyChange = (code: string) => {
    const curr = CURRENCIES.find((c) => c.code === code);
    setFormData((prev) => ({
      ...prev,
      defaultCurrency: code,
      defaultCurrencySymbol: curr ? curr.symbol : '$',
    }));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotification(null);

    if (formData.email?.trim()) {
      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      if (!emailRegex.test(formData.email.trim())) {
        setNotification({
          type: 'error',
          message: 'Please enter a valid email address (e.g. hello@company.com).',
        });
        return;
      }
    }

    const trimmedReviewUrl = reviewLinkUrl.trim();
    if (mode === 'cloud' && canEditOrgSettings && trimmedReviewUrl) {
      let isValidHttps = false;
      try {
        isValidHttps = new URL(trimmedReviewUrl).protocol === 'https:';
      } catch {
        isValidHttps = false;
      }
      if (!isValidHttps) {
        setNotification({
          type: 'error',
          message: 'Client Review Link must be a valid https:// URL.',
        });
        return;
      }
    }

    setIsSaving(true);
    try {
      await onSaveProfile(formData);
      if (mode === 'cloud' && canEditOrgSettings && reviewLinkDirty) {
        const ftuRes = await fetch('/api/v1/dashboard/ftu', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({ reviewLinkUrl: trimmedReviewUrl || null }),
        });
        if (!ftuRes.ok) {
          const ftuData = (await ftuRes.json().catch(() => ({}))) as { message?: string };
          throw new Error(ftuData.message || 'Could not save Client Review Link.');
        }
        setReviewLinkDirty(false);
      }
      setNotification({
        type: 'success',
        message: mode === 'cloud' ? t('msgSaveSuccessCloud') : t('msgSaveSuccess'),
      });
    } catch (err) {
      setNotification({
        type: 'error',
        message:
          err instanceof RepoError
            ? err.userMessage
            : err instanceof Error
              ? err.message
              : 'Could not save business settings. Please try again.',
      });
    } finally {
      setIsSaving(false);
    }
  };

  const handleClear = async () => {
    setIsResetting(true);
    try {
      await onClearProfile();
      setShowClearConfirm(false);
      setNotification({ type: 'success', message: 'Business settings reset to defaults.' });
    } catch (err) {
      setShowClearConfirm(false);
      setNotification({
        type: 'error',
        message:
          err instanceof RepoError ? err.userMessage : 'Could not reset settings. Please try again.',
      });
    } finally {
      setIsResetting(false);
    }
  };

  const handleConnectAction = async (action: 'onboard' | 'sync' | 'disconnect') => {
    setConnectBusy(action);
    setConnectError(null);
    try {
      const res = await fetch('/api/v1/payments/connect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ action }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        onboardingUrl?: string;
        configured?: boolean;
        eligiblePlan?: boolean;
        connected?: boolean;
        accountId?: string | null;
        chargesEnabled?: boolean;
        payoutsEnabled?: boolean;
        detailsSubmitted?: boolean;
        message?: string;
      };
      if (!res.ok) {
        throw new Error(data.message || 'Stripe Connect request failed.');
      }

      if (action === 'onboard' && data.onboardingUrl) {
        window.location.assign(data.onboardingUrl);
        return;
      }

      setConnectStatus((prev) => ({
        ...prev,
        loaded: true,
        configured: data.configured ?? prev.configured,
        eligiblePlan: data.eligiblePlan ?? prev.eligiblePlan,
        connected: Boolean(data.connected),
        accountId: data.accountId ?? null,
        chargesEnabled: Boolean(data.chargesEnabled),
        payoutsEnabled: Boolean(data.payoutsEnabled),
        detailsSubmitted: Boolean(data.detailsSubmitted),
      }));

      if (action === 'disconnect') {
        setNotification({ type: 'success', message: 'Stripe Connect account disconnected.' });
      } else if (action === 'sync') {
        setNotification({ type: 'success', message: 'Stripe Connect status refreshed.' });
      }
    } catch (err) {
      setConnectError(err instanceof Error ? err.message : 'Stripe Connect request failed.');
    } finally {
      setConnectBusy(null);
    }
  };

  const renderLogoStatusBadge = () => {
    if (planInfo.isTrial) {
      return (
        <div className="space-y-1 text-center">
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 text-[10px] font-semibold">
            <Sparkles className="w-3 h-3" />
            <span>{t('logoBadgeTrial')}</span>
          </span>
          <p className="text-[11px] text-emerald-800">
            Included on exported PDFs ({planInfo.trialDaysLeft} {t('daysLeft')} in trial).
          </p>
        </div>
      );
    }

    if (planInfo.effectivePlan === 'pro' || planInfo.effectivePlan === 'business') {
      return (
        <div className="space-y-1 text-center">
          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 text-[10px] font-semibold">
            {t('logoBadgePro')}
          </span>
          <p className="text-[11px] text-emerald-800">Included on every exported PDF.</p>
        </div>
      );
    }

    if (planInfo.effectivePlan === 'free') {
      return (
        <div className="space-y-1 text-center">
          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-amber-800 text-[10px] font-semibold">
            {t('logoBadgeFree')}
          </span>
          <p className="text-[11px] text-amber-900">{t('logoDescFree')}</p>
        </div>
      );
    }

    return (
      <p className="text-[11px] text-amber-800 text-center">
        Shows in live preview. Exported PDFs include your logo on Pro.
      </p>
    );
  };

  return (
    <div className="max-w-4xl mx-auto space-y-5 font-sans">
      {/* Header Info */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 shadow-[0_1px_2px_rgba(15,23,42,0.04)] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div className="w-11 h-11 bg-slate-100 text-slate-900 rounded-xl border border-slate-200 flex items-center justify-center shrink-0">
            <Building2 className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base sm:text-lg font-bold text-slate-900 tracking-tight">
              {t('tabSettings')}
            </h2>
            <p className="text-xs text-slate-500 flex items-center gap-1.5 mt-0.5">
              {mode === 'cloud' ? (
                <>
                  <Cloud className="w-3.5 h-3.5 text-emerald-600" />
                  <span>Synced to your cloud workspace.</span>
                </>
              ) : (
                <>
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                  <span>Saved privately in browser storage.</span>
                </>
              )}
            </p>
          </div>
        </div>
      </div>

      {notification && (
        <div
          role="status"
          className={`px-4 py-3 rounded-xl border text-xs flex items-center justify-between gap-2 ${
            notification.type === 'error'
              ? 'bg-rose-50 text-rose-950 border-rose-200'
              : 'bg-emerald-50 text-emerald-950 border-emerald-200'
          }`}
        >
          <div className="flex items-center gap-2">
            {notification.type === 'error' ? (
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            ) : (
              <CheckCircle className="w-4 h-4 text-emerald-600 shrink-0" />
            )}
            <span>{notification.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setNotification(null)}
            className="text-slate-500 hover:text-slate-800 min-w-[24px] min-h-[24px] inline-flex items-center justify-center rounded-lg cursor-pointer"
            aria-label="Dismiss"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {!canEditOrgSettings && (
        <div
          role="status"
          className="px-4 py-3 rounded-xl border border-slate-200 bg-slate-50 text-slate-800 text-xs flex items-center gap-2"
        >
          <ShieldCheck className="w-4 h-4 text-slate-600 shrink-0" />
          <span>
            <strong>View-only business settings:</strong> Only Workspace Owners and Admins can update
            business details, company logos, and default branding.
          </span>
        </div>
      )}

      <form onSubmit={handleSave} className="space-y-5">
        <fieldset disabled={!canEditOrgSettings} className="space-y-5 disabled:opacity-90">
        {/* Section 1: Business Identity & Branding */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <div className="flex items-center gap-2.5 border-b border-slate-100 pb-3">
            <span className="w-6 h-6 rounded-lg bg-slate-100 border border-slate-200 text-slate-700 font-mono text-xs font-bold inline-flex items-center justify-center">
              1
            </span>
            <h3 className="text-sm font-bold text-slate-900">
              Business Information &amp; Branding
            </h3>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {/* Interactive Logo Dropzone + Live Mini Header Preview */}
            <div className="space-y-3">
              <label htmlFor="settings-business-logo" className={LABEL_CLS}>
                Business Logo
              </label>

              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDraggingLogo(true);
                }}
                onDragLeave={() => setIsDraggingLogo(false)}
                onDrop={(e) => void handleLogoDrop(e)}
                className={`border-2 border-dashed rounded-xl p-4 text-center flex flex-col items-center justify-center min-h-[156px] space-y-3 transition-colors ${
                  isDraggingLogo
                    ? 'border-emerald-500 bg-emerald-50/50'
                    : 'border-slate-300 bg-slate-50/80 hover:border-slate-400'
                }`}
              >
                {isUploadingLogo ? (
                  <div className="flex flex-col items-center gap-2 text-xs text-slate-600">
                    <Loader2 className="w-6 h-6 animate-spin text-slate-900" />
                    <span>Updating logo...</span>
                  </div>
                ) : logoSrc ? (
                  <div className="space-y-3 w-full">
                    <img
                      src={logoSrc}
                      alt="Logo preview"
                      className="max-h-20 object-contain mx-auto"
                    />
                    {canEditOrgSettings && (
                      <div className="flex flex-wrap items-center justify-center gap-2">
                        <button
                          type="button"
                          onClick={() => fileInputRef.current?.click()}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer"
                        >
                          <Upload className="w-3 h-3" />
                          <span>Replace</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleRemoveLogoClick()}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-rose-700 bg-rose-50 border border-rose-200 rounded-lg hover:bg-rose-100 transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                          <span>Remove</span>
                        </button>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="space-y-2">
                    <Upload className="w-7 h-7 text-slate-400 mx-auto" />
                    <p className="text-[11px] text-slate-500 font-medium">
                      {canEditOrgSettings
                        ? 'Drop PNG, JPG, or WebP here (max 2 MB)'
                        : 'No logo uploaded yet.'}
                    </p>
                    {canEditOrgSettings && (
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="px-3 py-1.5 text-xs font-semibold text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer"
                      >
                        Upload Logo Image
                      </button>
                    )}
                  </div>
                )}

                <input
                  id="settings-business-logo"
                  name="businessLogo"
                  ref={fileInputRef}
                  type="file"
                  accept="image/png, image/jpeg, image/webp"
                  onChange={(e) => void handleLogoUpload(e)}
                  className="hidden"
                />
              </div>

              {/* Live Mini Invoice Header Preview */}
              <div className="rounded-xl border border-slate-200 bg-white overflow-hidden shadow-xs">
                <div className="h-1.5 w-full" style={{ backgroundColor: activeAccent }} />
                <div className="p-3 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    {logoSrc ? (
                      <img src={logoSrc} alt="" className="h-6 w-auto max-w-[60px] object-contain" />
                    ) : (
                      <div
                        className="w-6 h-6 rounded flex items-center justify-center text-white text-[10px] font-bold shrink-0"
                        style={{ backgroundColor: activeAccent }}
                      >
                        {(formData.name || 'B')[0]?.toUpperCase()}
                      </div>
                    )}
                    <div className="min-w-0">
                      <p className="text-[11px] font-bold text-slate-900 truncate">
                        {formData.name || 'Your Business'}
                      </p>
                      <p className="text-[9px] text-slate-500 truncate">
                        {formData.email || 'hello@company.com'}
                      </p>
                    </div>
                  </div>
                  <span
                    className="text-[9px] font-bold uppercase tracking-wider shrink-0"
                    style={{ color: activeAccent }}
                  >
                    Invoice
                  </span>
                </div>
              </div>

              {logoError && (
                <div
                  role="alert"
                  className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-[11px] text-rose-900 flex items-start gap-1.5"
                >
                  <AlertCircle className="w-3.5 h-3.5 text-rose-600 shrink-0 mt-0.5" />
                  <span>{logoError}</span>
                </div>
              )}

              <div className="pt-0.5">{renderLogoStatusBadge()}</div>
            </div>

            {/* Business Details Inputs */}
            <div className="md:col-span-2 grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div>
                <label htmlFor="settings-business-name" className={LABEL_CLS}>
                  Business / Company Name <span className="text-rose-500">*</span>
                </label>
                <input
                  id="settings-business-name"
                  name="businessName"
                  type="text"
                  required
                  autoComplete="organization"
                  value={formData.name}
                  onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                  placeholder="e.g. Acme Creative Studio LLC"
                  className={INPUT_CLS}
                />
              </div>

              <div>
                <label htmlFor="settings-owner-name" className={LABEL_CLS}>
                  Owner / Contact Name
                </label>
                <input
                  id="settings-owner-name"
                  name="ownerName"
                  type="text"
                  autoComplete="name"
                  value={formData.ownerName}
                  onChange={(e) => setFormData({ ...formData, ownerName: e.target.value })}
                  placeholder="e.g. John Doe"
                  className={INPUT_CLS}
                />
              </div>

              <div>
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <label htmlFor="settings-business-email" className="text-[11px] font-semibold text-slate-600">
                    Email Address
                  </label>
                  {mode === 'cloud' && formData.email && (
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                        profile.emailVerified
                          ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                          : 'bg-slate-100 text-slate-600 border-slate-200'
                      }`}
                    >
                      {profile.emailVerified ? (
                        <>
                          <Check className="w-2.5 h-2.5" />
                          <span>Verified Reply-To</span>
                        </>
                      ) : (
                        <span>Unverified</span>
                      )}
                    </span>
                  )}
                </div>
                <input
                  id="settings-business-email"
                  name="businessEmail"
                  type="email"
                  autoComplete="email"
                  value={formData.email}
                  onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                  placeholder="hello@acme.example"
                  className={INPUT_CLS}
                />
              </div>

              <div>
                <label htmlFor="settings-business-phone" className={LABEL_CLS}>
                  Phone Number
                </label>
                <input
                  id="settings-business-phone"
                  name="businessPhone"
                  type="tel"
                  autoComplete="tel"
                  value={formData.phone}
                  onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                  placeholder="(555) 123-4567"
                  className={INPUT_CLS}
                />
              </div>

              <div>
                <label htmlFor="settings-business-website" className={LABEL_CLS}>
                  Website URL
                </label>
                <input
                  id="settings-business-website"
                  name="businessWebsite"
                  type="text"
                  autoComplete="url"
                  value={formData.website}
                  onChange={(e) => setFormData({ ...formData, website: e.target.value })}
                  placeholder="www.acme.example"
                  className={INPUT_CLS}
                />
              </div>

              <div>
                <label htmlFor="settings-business-tax-id" className={LABEL_CLS}>
                  Tax ID / VAT / GST/HST
                </label>
                <input
                  id="settings-business-tax-id"
                  name="businessTaxId"
                  type="text"
                  autoComplete="off"
                  value={formData.taxId || ''}
                  onChange={(e) => setFormData({ ...formData, taxId: e.target.value })}
                  placeholder="XX-XXXXXXX"
                  className={`${INPUT_CLS} font-mono`}
                />
              </div>

              <div className="sm:col-span-2">
                <label htmlFor="settings-business-address" className={LABEL_CLS}>
                  Business Address
                </label>
                <textarea
                  id="settings-business-address"
                  name="businessAddress"
                  autoComplete="street-address"
                  rows={4}
                  value={formData.address}
                  onChange={(e) => setFormData({ ...formData, address: e.target.value })}
                  placeholder="100 Market St, Suite 400&#10;San Francisco, CA 94105"
                  className={`${INPUT_CLS} leading-relaxed py-2.5 min-h-[96px] resize-y`}
                />
              </div>
            </div>
          </div>
        </div>

        {/* Section 2: Default Invoice Settings & Brand Accent */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <div className="flex items-center gap-2.5 border-b border-slate-100 pb-3">
            <span className="w-6 h-6 rounded-lg bg-slate-100 border border-slate-200 text-slate-700 font-mono text-xs font-bold inline-flex items-center justify-center">
              2
            </span>
            <h3 className="text-sm font-bold text-slate-900">
              Default Invoice Settings &amp; Preferences
            </h3>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4 text-xs">
            <div>
              <label htmlFor="settings-default-currency" className={LABEL_CLS}>
                Default Currency
              </label>
              <select
                id="settings-default-currency"
                name="defaultCurrency"
                value={formData.defaultCurrency}
                onChange={(e) => handleCurrencyChange(e.target.value)}
                className={INPUT_CLS}
              >
                {CURRENCIES.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="settings-default-template" className={`${LABEL_CLS} flex items-center gap-1.5`}>
                <Layout className="w-3.5 h-3.5 text-slate-400" />
                <span>{t('lblTemplateStyle')}</span>
              </label>
              <select
                id="settings-default-template"
                name="defaultTemplateStyle"
                value={formData.defaultTemplateStyle || 'classic'}
                onChange={(e) =>
                  setFormData({ ...formData, defaultTemplateStyle: e.target.value as PdfTemplateStyle })
                }
                className={`${INPUT_CLS} font-medium`}
              >
                {ALL_TEMPLATE_STYLES.map((style) => {
                  const locked = !isTemplateAllowed(planInfo.effectivePlan, style);
                  return (
                    <option key={style} value={style}>
                      {style.charAt(0).toUpperCase() + style.slice(1)}
                      {locked ? ' (Pro)' : ''}
                    </option>
                  );
                })}
              </select>
            </div>

            <div>
              <label htmlFor="settings-default-tax-rate" className={LABEL_CLS}>
                Default Tax Rate (%)
              </label>
              <input
                id="settings-default-tax-rate"
                name="defaultTaxRate"
                type="number"
                step="any"
                min="0"
                value={formData.defaultTaxRate === 0 ? '' : formData.defaultTaxRate}
                onChange={(e) =>
                  setFormData({
                    ...formData,
                    defaultTaxRate: e.target.value === '' ? 0 : parseFloat(e.target.value) || 0,
                  })
                }
                onFocus={(e) => e.target.select()}
                placeholder="0.00"
                className={`${INPUT_CLS} font-mono tabular-nums text-right`}
              />
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="settings-default-payment-terms" className={LABEL_CLS}>
                Default Payment Terms
              </label>
              <select
                id="settings-default-payment-terms"
                name="defaultPaymentTerms"
                value={formData.defaultPaymentTerms}
                onChange={(e) => setFormData({ ...formData, defaultPaymentTerms: e.target.value })}
                className={INPUT_CLS}
              >
                {PAYMENT_TERMS_OPTIONS.map((term) => (
                  <option key={term.label} value={term.label}>
                    {term.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <div className="flex items-center justify-between gap-1.5 mb-1.5">
                <label
                  htmlFor="settings-invoice-prefix"
                  className="text-[11px] font-semibold text-slate-600"
                >
                  Invoice Prefix
                </label>
                {!isProBrandingAllowed && (
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-[10px] text-amber-800 font-semibold">
                    <Lock className="w-2.5 h-2.5" aria-hidden="true" />
                    <span>Pro</span>
                  </span>
                )}
              </div>
              <input
                id="settings-invoice-prefix"
                name="invoiceNumberPrefix"
                type="text"
                autoComplete="off"
                maxLength={16}
                disabled={!isProBrandingAllowed}
                value={isProBrandingAllowed ? formData.invoiceNumberPrefix || 'INV-' : 'INV-'}
                onChange={(e) => setFormData({ ...formData, invoiceNumberPrefix: e.target.value })}
                placeholder="INV-"
                className={`${INPUT_CLS} font-mono disabled:bg-slate-50 disabled:text-slate-500 disabled:cursor-not-allowed`}
              />
              {!isProBrandingAllowed && (
                <p className="text-[10px] text-slate-500 mt-1">
                  Custom invoice prefixes unlock on{' '}
                  <Link href="/pricing?plan=pro" className="text-emerald-700 font-semibold hover:underline">
                    Pro &amp; Business
                  </Link>
                  .
                </p>
              )}
            </div>

            <div>
              <div className="flex items-center justify-between gap-1.5 mb-1.5">
                <label
                  htmlFor="settings-brand-accent-hex"
                  className="text-[11px] font-semibold text-slate-600"
                >
                  Brand Accent Color
                </label>
                {!isProBrandingAllowed && (
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-[10px] text-amber-800 font-semibold">
                    <Lock className="w-2.5 h-2.5" aria-hidden="true" />
                    <span>Pro</span>
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2">
                <input
                  id="settings-brand-accent-picker"
                  name="brandAccentColorPicker"
                  type="color"
                  disabled={!isProBrandingAllowed}
                  value={activeAccent}
                  onChange={(e) => setFormData({ ...formData, brandAccentColor: e.target.value })}
                  aria-label="Brand accent color picker"
                  className="h-9 w-11 rounded-lg border border-slate-200 bg-white p-0.5 cursor-pointer shrink-0 disabled:opacity-50 disabled:cursor-not-allowed"
                />
                <input
                  id="settings-brand-accent-hex"
                  name="brandAccentColor"
                  type="text"
                  autoComplete="off"
                  maxLength={7}
                  disabled={!isProBrandingAllowed}
                  value={isProBrandingAllowed ? formData.brandAccentColor || '#111827' : '#111827'}
                  onChange={(e) => setFormData({ ...formData, brandAccentColor: e.target.value })}
                  placeholder="#111827"
                  className={`${INPUT_CLS} font-mono disabled:bg-slate-50 disabled:text-slate-500 disabled:cursor-not-allowed`}
                />
              </div>
              <div className="flex items-center gap-1.5 mt-2 flex-wrap">
                {ACCENT_SWATCHES.map((swatch) => {
                  const selected = activeAccent.toLowerCase() === swatch.hex.toLowerCase();
                  return (
                    <button
                      key={swatch.hex}
                      type="button"
                      disabled={!isProBrandingAllowed}
                      onClick={() => setFormData({ ...formData, brandAccentColor: swatch.hex })}
                      title={
                        isProBrandingAllowed
                          ? swatch.label
                          : `${swatch.label} (Pro & Business only)`
                      }
                      aria-label={`Select ${swatch.label} accent color`}
                      className={`w-6 h-6 rounded-full border transition-transform ${
                        !isProBrandingAllowed
                          ? 'opacity-45 cursor-not-allowed border-slate-200'
                          : selected
                            ? 'ring-2 ring-offset-1 ring-slate-900 scale-110 border-white cursor-pointer'
                            : 'border-slate-200 hover:scale-105 cursor-pointer'
                      }`}
                      style={{ backgroundColor: swatch.hex }}
                    />
                  );
                })}
              </div>
              {!isProBrandingAllowed && (
                <p className="text-[10px] text-slate-500 mt-1.5">
                  Custom PDF brand colors require{' '}
                  <Link href="/pricing?plan=pro" className="text-emerald-700 font-semibold hover:underline">
                    Pro or Business
                  </Link>
                  .
                </p>
              )}
            </div>

            <div className="sm:col-span-2 md:col-span-4">
              <label htmlFor="settings-default-payment-link" className={LABEL_CLS}>
                Default Payment Link (Optional)
              </label>
              <input
                id="settings-default-payment-link"
                name="defaultPaymentLink"
                type="url"
                autoComplete="url"
                value={formData.defaultPaymentLink || ''}
                onChange={(e) => setFormData({ ...formData, defaultPaymentLink: e.target.value })}
                placeholder="https://paypal.me/yourname or https://wise.com/pay/..."
                className={INPUT_CLS}
              />
              <p className="text-[11px] text-slate-500 mt-1.5">
                Paste your PayPal, Wise, Square, or bank checkout link — FreeInvoice charges 0%
                fees. Pre-filled on new invoices and shown as a clickable Pay Now button on client
                invoice links and PDFs.
              </p>
            </div>

            {mode === 'cloud' && (
              <div className="sm:col-span-2 md:col-span-4">
                <label htmlFor="settings-review-link-url" className={LABEL_CLS}>
                  Client Review Link (Optional HTTPS)
                </label>
                <input
                  id="settings-review-link-url"
                  name="reviewLinkUrl"
                  type="url"
                  autoComplete="url"
                  value={reviewLinkUrl}
                  onChange={(e) => {
                    setReviewLinkUrl(e.target.value);
                    setReviewLinkDirty(true);
                  }}
                  placeholder="https://g.page/r/your-business/review"
                  className={INPUT_CLS}
                />
                <p className="text-[11px] text-slate-500 mt-1.5">
                  Shown as a &ldquo;Leave a Review&rdquo; button on hosted invoice pages after an invoice is marked Paid.
                </p>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs pt-2">
            <div>
              <label htmlFor="settings-default-notes" className={LABEL_CLS}>
                Default Notes &amp; Remarks
              </label>
              <textarea
                id="settings-default-notes"
                name="defaultNotes"
                rows={3}
                value={formData.defaultNotes}
                onChange={(e) => setFormData({ ...formData, defaultNotes: e.target.value })}
                placeholder="Thank you for your business!"
                className={INPUT_CLS}
              />
            </div>

            <div>
              <label htmlFor="settings-default-terms" className={LABEL_CLS}>
                Default Terms &amp; Conditions
              </label>
              <textarea
                id="settings-default-terms"
                name="defaultTerms"
                rows={3}
                value={formData.defaultTerms}
                onChange={(e) => setFormData({ ...formData, defaultTerms: e.target.value })}
                placeholder="Payment due within agreed terms."
                className={INPUT_CLS}
              />
            </div>
          </div>
        </div>

        </fieldset>

        {/* Action Buttons */}
        {canEditOrgSettings && (
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <button
              type="button"
              onClick={() => setShowClearConfirm(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-lg transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset Settings</span>
            </button>

            <button
              type="submit"
              disabled={isSaving}
              className="inline-flex items-center gap-2 px-6 py-2.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg shadow-xs transition-colors disabled:opacity-60 cursor-pointer"
            >
              {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
              <span>{isSaving ? t('btnSaving') : t('btnSaveSettings')}</span>
            </button>
          </div>
        )}
      </form>

      {mode === 'cloud' && (
        <div className="pt-2 space-y-5">
          {/* Direct Client Payments (Stripe Connect) — hidden while unconfigured in production */}
          {(connectStatus.configured || connectStatus.connected) && (
            <section
              aria-labelledby="stripe-connect-heading"
              className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
            >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 flex items-center justify-center shrink-0">
                  <CreditCard className="w-4 h-4" aria-hidden="true" />
                </div>
                <div>
                  <h3 id="stripe-connect-heading" className="text-sm font-bold text-slate-900">
                    Direct Client Payments (Stripe Connect)
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    Accept Card &amp; ACH bank payments directly to your Stripe account — 0% FreeInvoice platform fee.
                  </p>
                </div>
              </div>

              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold border self-start sm:self-auto ${
                  !connectStatus.connected
                    ? 'bg-slate-100 text-slate-700 border-slate-200'
                    : connectStatus.chargesEnabled
                      ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                      : 'bg-amber-50 text-amber-800 border-amber-200'
                }`}
              >
                {!connectStatus.connected
                  ? 'Not Connected'
                  : connectStatus.chargesEnabled
                    ? 'Connected — 0% FreeInvoice Fee'
                    : 'Onboarding Incomplete'}
              </span>
            </div>

            {connectError && (
              <div
                role="alert"
                className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-900 flex items-center gap-2"
              >
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                <span>{connectError}</span>
              </div>
            )}

            {planInfo.role !== 'owner' ? (
              <p className="text-xs text-slate-600">
                Only the Workspace Owner can connect or manage the Stripe Connect payout account.
              </p>
            ) : !connectStatus.eligiblePlan ? (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl bg-slate-50 border border-slate-200 p-4 text-xs">
                <div className="space-y-0.5">
                  <p className="font-semibold text-slate-900">
                    Pro or Business Plan Required
                  </p>
                  <p className="text-slate-600">
                    Upgrade to Pro or Business to accept direct Card &amp; ACH payments on hosted invoices.
                    The Payment Link field remains free on all plans (0% FreeInvoice fee).
                  </p>
                </div>
                <Link
                  href="/pricing"
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-lg transition-colors shrink-0"
                >
                  <span>View Plans</span>
                </Link>
              </div>
            ) : connectStatus.loaded && !connectStatus.configured ? (
              <p className="text-xs text-slate-600">
                Stripe Connect is not configured in this environment. You can still use your Default Payment Link above.
              </p>
            ) : (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="text-xs text-slate-600 space-y-1">
                  {connectStatus.connected ? (
                    <>
                      <p>
                        Account ID:{' '}
                        <span className="font-mono font-semibold text-slate-900">
                          {connectStatus.accountId}
                        </span>
                      </p>
                      <p className="text-[11px] text-slate-500">
                        Charges: {connectStatus.chargesEnabled ? 'Enabled' : 'Pending'} · Payouts:{' '}
                        {connectStatus.payoutsEnabled ? 'Enabled' : 'Pending'}
                      </p>
                    </>
                  ) : (
                    <p>
                      Connect your Express Stripe account in 2 minutes. Client payments settle directly to your
                      Stripe balance with zero FreeInvoice platform fees.
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {(!connectStatus.connected || !connectStatus.chargesEnabled) && (
                    <button
                      type="button"
                      disabled={connectBusy !== null}
                      onClick={() => void handleConnectAction('onboard')}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#047857] hover:bg-[#065F46] rounded-lg shadow-xs transition-colors disabled:opacity-60 cursor-pointer"
                    >
                      {connectBusy === 'onboard' ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <ExternalLink className="w-3.5 h-3.5" />
                      )}
                      <span>
                        {connectStatus.connected
                          ? 'Complete Onboarding'
                          : 'Connect Stripe Account'}
                      </span>
                    </button>
                  )}

                  {connectStatus.connected && (
                    <>
                      <button
                        type="button"
                        disabled={connectBusy !== null}
                        onClick={() => void handleConnectAction('sync')}
                        className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded-lg transition-colors disabled:opacity-60 cursor-pointer"
                      >
                        <RefreshCw
                          className={`w-3.5 h-3.5 ${connectBusy === 'sync' ? 'animate-spin' : ''}`}
                        />
                        <span>Refresh Status</span>
                      </button>

                      <button
                        type="button"
                        disabled={connectBusy !== null}
                        onClick={() => void handleConnectAction('disconnect')}
                        className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-lg transition-colors disabled:opacity-60 cursor-pointer"
                      >
                        <Unlink className="w-3.5 h-3.5" />
                        <span>Disconnect</span>
                      </button>
                    </>
                  )}
                </div>
              </div>
            )}
            </section>
          )}

          <TaxRatesManager mode="cloud" role={planInfo.role} />
        </div>
      )}

      {/* Clear Confirmation Modal */}
      {showClearConfirm && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="reset-settings-title"
          className="fixed inset-0 bg-slate-900/50 backdrop-blur-[2px] flex items-center justify-center p-4 z-50"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowClearConfirm(false);
          }}
        >
          <div className="bg-white rounded-xl border border-slate-200 p-6 max-w-sm w-full space-y-4 shadow-xl">
            <div className="flex items-center gap-2.5 text-rose-600">
              <AlertCircle className="w-5 h-5 shrink-0" />
              <h3 id="reset-settings-title" className="text-sm font-bold text-slate-900">
                Reset Business Settings?
              </h3>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              This will restore all default business profile settings to original values
              {mode === 'cloud' ? ' and remove your synced logo' : ''}.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowClearConfirm(false)}
                className="px-3.5 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
              >
                {t('btnCancel')}
              </button>
              <button
                type="button"
                disabled={isResetting}
                onClick={() => void handleClear()}
                className="px-3.5 py-2 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-lg disabled:opacity-60 cursor-pointer"
              >
                {isResetting ? 'Resetting...' : t('btnConfirm')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
