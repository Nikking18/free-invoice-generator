/* eslint-disable @next/next/no-img-element */
'use client';

import { useState, useRef, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { useDialogA11y } from '../hooks/useDialogA11y';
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
import { sanitizeSafeUrl } from '../lib/safeUrl';
import { NewWorkspaceModal } from './NewWorkspaceModal';
import { StatementPaymentSettingsCard } from './StatementPaymentSettingsCard';
import { TaxRatesManager } from './TaxRatesManager';
import {
  Building2,
  Briefcase,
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
  Plus,
  Sparkles,
  Check,
  X,
  Lock,
} from 'lucide-react';

const ALLOWED_LOGO_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);
const MAX_LOGO_BYTES = 2 * 1024 * 1024;
const SAFE_RASTER_DATA_URI_RE =
  /^data:image\/(?:png|jpe?g|webp);base64,[A-Za-z0-9+/]+={0,2}$/i;

function hasValidRasterLogoMagic(bytes: Uint8Array): boolean {
  if (bytes.length < 12) return false;
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  const isPng =
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a;
  if (isPng) return true;
  // JPEG: FF D8 FF
  const isJpeg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  if (isJpeg) return true;
  // WebP: RIFF....WEBP
  const isWebp =
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50;
  return isWebp;
}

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
  onPatchProfile?: (patch: Partial<BusinessProfile>) => void;
  onClearProfile: () => Promise<unknown>;
  onUploadLogo?: (file: File) => Promise<{ logoBase64?: string; logoUrl?: string }>;
  onRemoveLogo?: () => Promise<void>;
}

const INPUT_CLS =
  'w-full rounded-lg border border-slate-200 bg-white text-slate-900 px-3 py-2 text-xs focus:outline-none focus:border-slate-900 focus:ring-2 focus:ring-slate-900/10';
const LABEL_CLS = 'block text-[11px] font-semibold text-slate-600 mb-1.5';
const SINGLE_EMAIL_RE = /^[^\s@,;<>"'\\()]+@(?:[^\s@,;<>"'\\().]+\.)+[^\s@,;<>"'\\().]+$/;
const EMAIL_CONTROL_CHARS_RE = /[\r\n\t\u0000-\u001F\u007F]/;

export function BusinessSettings({
  profile,
  mode = 'guest',
  planInfo = GUEST_PLAN_INFO,
  onSaveProfile,
  onPatchProfile,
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
  const [showNewWorkspaceModal, setShowNewWorkspaceModal] = useState(false);
  const [reviewLinkUrl, setReviewLinkUrl] = useState<string>('');
  const [reviewLinkDirty, setReviewLinkDirty] = useState<boolean>(false);
  const [verifyingEmail, setVerifyingEmail] = useState<boolean>(false);
  const [verifyFeedback, setVerifyFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [verifiedEmailOverride, setVerifiedEmailOverride] = useState<string | null>(null);
  const [prevOrgId, setPrevOrgId] = useState<string | null>(planInfo.orgId);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const clearDialogRef = useRef<HTMLDivElement>(null);
  const closeClearConfirm = useCallback(() => setShowClearConfirm(false), []);
  useDialogA11y(showClearConfirm, closeClearConfirm, clearDialogRef);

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

  if (prevOrgId !== planInfo.orgId) {
    setPrevOrgId(planInfo.orgId);
    setVerifiedEmailOverride(null);
    setVerifyFeedback(null);
    setNotification(null);
    setLogoError(null);
  }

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
      prevProfile.defaultInvoiceLanguage === profile.defaultInvoiceLanguage &&
      (prevProfile.brandAccentColor || '') === (profile.brandAccentColor || '') &&
      (prevProfile.invoiceNumberPrefix || '') === (profile.invoiceNumberPrefix || '') &&
      (prevProfile.defaultPaymentLink || '') === (profile.defaultPaymentLink || '') &&
      (prevProfile.defaultPaymentInstructions || '') ===
        (profile.defaultPaymentInstructions || '');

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

    try {
      const headerBytes = new Uint8Array(await file.slice(0, 12).arrayBuffer());
      if (!hasValidRasterLogoMagic(headerBytes)) {
        setLogoError('Please upload a valid PNG, JPG, or WebP logo image.');
        return;
      }
    } catch {
      setLogoError('Could not inspect the selected image file.');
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
      const rawResult = event.target?.result;
      const base64 = typeof rawResult === 'string' ? rawResult.trim().replace(/\s+/g, '') : '';
      if (!SAFE_RASTER_DATA_URI_RE.test(base64) || base64.length > 2_900_000) {
        setLogoError('Please upload a valid PNG, JPG, or WebP logo image.');
        return;
      }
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
    setVerifyFeedback(null);

    const trimmedEmail = (formData.email || '').trim();
    if (trimmedEmail) {
      if (
        trimmedEmail.length > 254 ||
        EMAIL_CONTROL_CHARS_RE.test(formData.email) ||
        !SINGLE_EMAIL_RE.test(trimmedEmail)
      ) {
        setNotification({
          type: 'error',
          message: 'Please enter a valid single email address (e.g. hello@company.com).',
        });
        return;
      }
    }

    const trimmedReviewUrl = reviewLinkUrl.trim();
    if (mode === 'cloud' && canEditOrgSettings && trimmedReviewUrl) {
      const safeReviewUrl = sanitizeSafeUrl(trimmedReviewUrl, ['https:'], {
        rejectPrivateHosts: true,
      });
      if (!safeReviewUrl) {
        setNotification({
          type: 'error',
          message: 'Client Review Link must be a valid public https:// URL.',
        });
        return;
      }
    }

    const emailChanged =
      trimmedEmail.toLowerCase() !== (profile.email || '').trim().toLowerCase();

    setIsSaving(true);
    try {
      await onSaveProfile(formData);
      if (emailChanged) {
        setVerifiedEmailOverride(null);
        setVerifyFeedback(null);
        setLogoError(null);
      }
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

  const handleVerifyReplyToEmail = async () => {
    const rawEmail = formData.email || '';
    const trimmedEmail = rawEmail.trim();
    setVerifyFeedback(null);
    if (
      !trimmedEmail ||
      trimmedEmail.length > 254 ||
      EMAIL_CONTROL_CHARS_RE.test(rawEmail) ||
      !SINGLE_EMAIL_RE.test(trimmedEmail)
    ) {
      setVerifyFeedback({
        kind: 'err',
        text: 'Please enter a valid single email address before verifying.',
      });
      return;
    }

    setVerifyingEmail(true);
    try {
      if (trimmedEmail.toLowerCase() !== (profile.email || '').trim().toLowerCase()) {
        if (!formData.name.trim()) {
          setVerifyFeedback({
            kind: 'err',
            text: 'Please enter a Business Name and save settings before verifying your email.',
          });
          return;
        }
        await onSaveProfile(formData);
      }

      const res = await fetch('/api/v1/profile/verify-email', {
        method: 'POST',
        credentials: 'same-origin',
      });
      const data = (await res.json().catch(() => ({}))) as {
        verified?: boolean;
        autoVerified?: boolean;
        email?: string;
        message?: string;
      };
      if (!res.ok) {
        setVerifyFeedback({
          kind: 'err',
          text: data.message || 'Could not send verification email.',
        });
        return;
      }

      if (data.verified) {
        const verifiedAddr = (data.email || trimmedEmail).toLowerCase();
        setVerifiedEmailOverride(verifiedAddr);
        setFormData((prev) => ({ ...prev, emailVerified: true }));
        onPatchProfile?.({ emailVerified: true });
        setVerifyFeedback({
          kind: 'ok',
          text: 'Business Reply-To email verified!',
        });
      } else {
        setVerifyFeedback({
          kind: 'ok',
          text: `Verification link sent to ${data.email || trimmedEmail}. Click the link in your inbox to verify.`,
        });
      }
    } catch (err) {
      setVerifyFeedback({
        kind: 'err',
        text:
          err instanceof RepoError
            ? err.userMessage
            : 'Network error while requesting Reply-To verification. Please try again.',
      });
    } finally {
      setVerifyingEmail(false);
    }
  };

  const handleClear = async () => {
    setIsResetting(true);
    setVerifiedEmailOverride(null);
    setVerifyFeedback(null);
    setNotification(null);
    setLogoError(null);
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
            <h1 className="text-base sm:text-lg font-bold text-slate-900 tracking-tight">
              Business Settings
            </h1>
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
        {mode === 'cloud' && (
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {planInfo.workspaces.length > 1 && (
              <Link
                href="/workspaces"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg transition-colors"
              >
                <Briefcase className="w-3.5 h-3.5" aria-hidden="true" />
                <span>View All Workspaces</span>
              </Link>
            )}
            <button
              type="button"
              onClick={() => setShowNewWorkspaceModal(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-[#9FE870] bg-[#112A1F] hover:bg-[#193B2C] rounded-lg transition-colors cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>New Workspace</span>
            </button>
          </div>
        )}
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
            <h2 className="text-sm font-bold text-slate-900">
              Business Information &amp; Branding
            </h2>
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
                  {mode === 'cloud' && formData.email.trim() && (() => {
                    const isVerified = Boolean(
                      (profile.emailVerified &&
                        formData.email.trim().toLowerCase() ===
                          (profile.email || '').trim().toLowerCase()) ||
                        (verifiedEmailOverride &&
                          verifiedEmailOverride === formData.email.trim().toLowerCase())
                    );
                    return (
                      <div className="flex items-center gap-1.5 flex-wrap justify-end">
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                            isVerified
                              ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                              : 'bg-slate-100 text-slate-600 border-slate-200'
                          }`}
                        >
                          {isVerified ? (
                            <>
                              <Check className="w-2.5 h-2.5" />
                              <span>Verified Reply-To</span>
                            </>
                          ) : (
                            <span>Unverified</span>
                          )}
                        </span>
                        {canEditOrgSettings && !isVerified && (
                          <button
                            type="button"
                            disabled={verifyingEmail || isSaving}
                            onClick={() => void handleVerifyReplyToEmail()}
                            className="px-2 py-0.5 min-h-[44px] lg:min-h-0 rounded-md bg-amber-900 hover:bg-amber-800 text-white text-[10px] font-semibold transition-colors disabled:opacity-60 cursor-pointer"
                          >
                            {verifyingEmail ? 'Sending...' : 'Verify Reply-To Email'}
                          </button>
                        )}
                      </div>
                    );
                  })()}
                </div>
                <input
                  id="settings-business-email"
                  name="businessEmail"
                  type="email"
                  autoComplete="email"
                  value={formData.email}
                  onChange={(e) => {
                    setFormData({ ...formData, email: e.target.value });
                    setVerifyFeedback(null);
                  }}
                  placeholder="hello@acme.example"
                  className={INPUT_CLS}
                />
                {verifyFeedback && (
                  <p
                    role={verifyFeedback.kind === 'err' ? 'alert' : 'status'}
                    className={`mt-1.5 text-[11px] rounded-lg px-2.5 py-1.5 border ${
                      verifyFeedback.kind === 'err'
                        ? 'bg-rose-50 border-rose-200 text-rose-800'
                        : 'bg-emerald-50 border-emerald-200 text-emerald-900'
                    }`}
                  >
                    {verifyFeedback.text}
                  </p>
                )}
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
            <h2 className="text-sm font-bold text-slate-900">
              Default Invoice Settings &amp; Preferences
            </h2>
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
              <div className="flex items-center gap-1.5 mt-2 flex-wrap sm:flex-nowrap">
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
                Paste your PayPal, Wise, Square, or bank checkout link — EgretBill charges 0%
                fees. Pre-filled on new invoices and shown as a clickable Pay Now button on client
                invoice links and PDFs.
              </p>
            </div>

            <StatementPaymentSettingsCard
              value={formData.defaultPaymentInstructions || ''}
              onChange={(next) =>
                setFormData({ ...formData, defaultPaymentInstructions: next })
              }
              disabled={!canEditOrgSettings}
            />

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
          <TaxRatesManager mode="cloud" role={planInfo.role} orgId={planInfo.orgId} />
        </div>
      )}

      {/* Clear Confirmation Modal */}
      {showClearConfirm && (
        <div
          ref={clearDialogRef}
          tabIndex={-1}
          role="dialog"
          aria-modal="true"
          aria-labelledby="reset-settings-title"
          className="fixed inset-0 bg-slate-900/50 backdrop-blur-[2px] flex items-center justify-center p-4 z-50 focus:outline-none"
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
      {mode === 'cloud' && (
        <NewWorkspaceModal
          open={showNewWorkspaceModal}
          onClose={() => setShowNewWorkspaceModal(false)}
          defaultCurrencyCode={formData.defaultCurrency || 'USD'}
        />
      )}
    </div>
  );
}
