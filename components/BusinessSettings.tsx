/* eslint-disable @next/next/no-img-element */
'use client';

import React, { useState, useRef } from 'react';
import {
  BusinessProfile,
  CURRENCIES,
  PAYMENT_TERMS_OPTIONS,
  PdfTemplateStyle,
  InvoiceLanguage,
  ALL_TEMPLATE_STYLES,
  getProfileLogoSrc,
} from '../lib/types';
import { isTemplateAllowed } from '../lib/entitlements';
import { GUEST_PLAN_INFO, RepoError, type WorkspaceMode, type WorkspacePlanInfo } from '../lib/repo/types';
import { useTranslation } from '../lib/i18n/LanguageContext';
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
  Globe,
  Cloud,
  Loader2,
  Sparkles,
} from 'lucide-react';

const ALLOWED_LOGO_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);
const MAX_LOGO_BYTES = 2 * 1024 * 1024;

interface BusinessSettingsProps {
  profile: BusinessProfile;
  mode?: WorkspaceMode;
  planInfo?: WorkspacePlanInfo;
  onSaveProfile: (profile: BusinessProfile) => Promise<unknown>;
  onClearProfile: () => Promise<unknown>;
  onUploadLogo?: (file: File) => Promise<{ logoBase64?: string; logoUrl?: string }>;
  onRemoveLogo?: () => Promise<void>;
}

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
  const [isUploadingLogo, setIsUploadingLogo] = useState<boolean>(false);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [isResetting, setIsResetting] = useState<boolean>(false);
  const [showClearConfirm, setShowClearConfirm] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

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

  const logoSrc = getProfileLogoSrc(formData);

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    // Clear input value so re-selecting the same file still fires onChange
    e.target.value = '';
    if (!file) return;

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

    // Guest Mode local preview/storage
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

    setIsSaving(true);
    try {
      await onSaveProfile(formData);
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

  const renderLogoStatusBadge = () => {
    if (planInfo.isTrial) {
      return (
        <div className="space-y-1 text-center">
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-sm bg-emerald-50 border border-emerald-300 text-emerald-800 text-[10px] font-bold uppercase tracking-wider">
            <Sparkles className="w-3 h-3" />
            <span>{t('logoBadgeTrial')}</span>
          </span>
          <p className="text-[10px] text-emerald-800">
            Included on exported PDFs ({planInfo.trialDaysLeft} {t('daysLeft')} in trial).
          </p>
        </div>
      );
    }

    if (planInfo.effectivePlan === 'pro' || planInfo.effectivePlan === 'business') {
      return (
        <div className="space-y-1 text-center">
          <span className="inline-flex items-center px-2 py-0.5 rounded-sm bg-emerald-50 border border-emerald-300 text-emerald-800 text-[10px] font-bold uppercase tracking-wider">
            {t('logoBadgePro')}
          </span>
          <p className="text-[10px] text-emerald-800">Included on every exported PDF.</p>
        </div>
      );
    }

    if (planInfo.effectivePlan === 'free') {
      return (
        <div className="space-y-1 text-center">
          <span className="inline-flex items-center px-2 py-0.5 rounded-sm bg-amber-50 border border-amber-300 text-amber-800 text-[10px] font-bold uppercase tracking-wider">
            {t('logoBadgeFree')}
          </span>
          <p className="text-[10px] text-amber-900">{t('logoDescFree')}</p>
        </div>
      );
    }

    return (
      <p className="text-[10px] text-amber-800 text-center">
        Shows in live preview. Exported PDFs include your logo on Pro.
      </p>
    );
  };

  return (
    <div className="max-w-4xl mx-auto space-y-6 font-sans">
      {/* Header Info */}
      <div className="bg-white border border-gray-200 rounded-sm p-6 shadow-xs flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div className="flex items-center space-x-3">
          <div className="p-3 bg-gray-100 text-gray-900 rounded-sm border border-gray-200">
            <Building2 className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-gray-900 uppercase tracking-tight">
              {t('tabSettings')}
            </h2>
            <p className="text-xs text-gray-500 flex items-center gap-1 mt-0.5">
              {mode === 'cloud' ? (
                <>
                  <Cloud className="w-3.5 h-3.5 text-emerald-600" />
                  <span>Synced to your cloud workspace.</span>
                </>
              ) : (
                <>
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                  <span>Saved locally in browser storage.</span>
                </>
              )}
            </p>
          </div>
        </div>
      </div>

      {notification && (
        <div
          role="status"
          className={`p-3 rounded-sm border text-xs flex items-center justify-between ${
            notification.type === 'error'
              ? 'bg-rose-50 text-rose-900 border-rose-300'
              : 'bg-emerald-50 text-emerald-900 border-emerald-300'
          }`}
        >
          <div className="flex items-center space-x-2">
            {notification.type === 'error' ? (
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            ) : (
              <CheckCircle className="w-4 h-4 text-emerald-600 shrink-0" />
            )}
            <span>{notification.message}</span>
          </div>
          <button
            onClick={() => setNotification(null)}
            className="text-gray-400 hover:text-gray-600 cursor-pointer"
            aria-label="Dismiss"
          >
            ✕
          </button>
        </div>
      )}

      <form onSubmit={handleSave} className="space-y-6">
        {/* Section 1: Business Identity & Logo */}
        <div className="bg-white border border-gray-200 rounded-sm p-6 space-y-5 shadow-xs">
          <h3 className="text-xs font-bold uppercase tracking-widest text-gray-900 border-b border-gray-100 pb-3">
            1. Business Information &amp; Branding
          </h3>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {/* Logo Uploader */}
            <div className="space-y-2.5">
              <label className="block text-[11px] font-bold uppercase tracking-wider text-gray-600">
                Business Logo
              </label>

              <div className="border border-dashed border-gray-300 rounded-sm p-4 text-center bg-gray-50 flex flex-col items-center justify-center min-h-[150px] space-y-3">
                {isUploadingLogo ? (
                  <div className="flex flex-col items-center gap-2 text-xs text-gray-600">
                    <Loader2 className="w-6 h-6 animate-spin text-gray-900" />
                    <span>Updating logo...</span>
                  </div>
                ) : logoSrc ? (
                  <div className="space-y-3 w-full">
                    <img
                      src={logoSrc}
                      alt="Logo preview"
                      className="max-h-20 object-contain mx-auto"
                    />
                    <div className="flex flex-wrap items-center justify-center gap-2">
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="inline-flex items-center space-x-1 px-2.5 py-1 text-[11px] font-semibold text-gray-800 bg-white border border-gray-300 rounded-sm hover:bg-gray-50 transition-colors cursor-pointer"
                      >
                        <Upload className="w-3 h-3" />
                        <span>Replace</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleRemoveLogoClick()}
                        className="inline-flex items-center space-x-1 px-2.5 py-1 text-[11px] font-medium text-rose-700 bg-rose-50 border border-rose-200 rounded-sm hover:bg-rose-100 transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                        <span>Remove Logo</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-2">
                    <Upload className="w-8 h-8 text-gray-400 mx-auto" />
                    <p className="text-[11px] text-gray-500 font-medium">PNG, JPG, or WebP up to 2 MB</p>
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="px-3 py-1.5 text-xs font-semibold text-gray-800 bg-white border border-gray-300 rounded-sm hover:bg-gray-50 transition-colors cursor-pointer"
                    >
                      Upload Logo Image
                    </button>
                  </div>
                )}

                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/png, image/jpeg, image/webp"
                  onChange={(e) => void handleLogoUpload(e)}
                  className="hidden"
                />
              </div>

              {logoError && (
                <div
                  role="alert"
                  className="p-2 rounded-sm bg-rose-50 border border-rose-300 text-[11px] text-rose-900 flex items-start gap-1.5"
                >
                  <AlertCircle className="w-3.5 h-3.5 text-rose-600 shrink-0 mt-0.5" />
                  <span>{logoError}</span>
                </div>
              )}

              <div className="pt-0.5">{renderLogoStatusBadge()}</div>
            </div>

            {/* Inputs */}
            <div className="md:col-span-2 grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-gray-600 mb-1">
                  Business / Company Name <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={formData.name}
                  onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                  placeholder="e.g. Acme Creative Studio LLC"
                  className="w-full rounded-sm border border-gray-200 bg-white text-gray-900 p-2.5 focus:outline-none focus:border-gray-900"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-gray-600 mb-1">
                  Owner / Contact Name
                </label>
                <input
                  type="text"
                  value={formData.ownerName}
                  onChange={(e) => setFormData({ ...formData, ownerName: e.target.value })}
                  placeholder="e.g. John Doe"
                  className="w-full rounded-sm border border-gray-200 bg-white text-gray-900 p-2.5 focus:outline-none focus:border-gray-900"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-gray-600 mb-1">
                  Email Address
                </label>
                <input
                  type="email"
                  value={formData.email}
                  onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                  placeholder="hello@acme.example"
                  className="w-full rounded-sm border border-gray-200 bg-white text-gray-900 p-2.5 focus:outline-none focus:border-gray-900"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-gray-600 mb-1">
                  Phone Number
                </label>
                <input
                  type="text"
                  value={formData.phone}
                  onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                  placeholder="(555) 123-4567"
                  className="w-full rounded-sm border border-gray-200 bg-white text-gray-900 p-2.5 focus:outline-none focus:border-gray-900"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-gray-600 mb-1">
                  Website URL
                </label>
                <input
                  type="text"
                  value={formData.website}
                  onChange={(e) => setFormData({ ...formData, website: e.target.value })}
                  placeholder="www.acme.example"
                  className="w-full rounded-sm border border-gray-200 bg-white text-gray-900 p-2.5 focus:outline-none focus:border-gray-900"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-gray-600 mb-1">
                  Tax ID / GST Number
                </label>
                <input
                  type="text"
                  value={formData.taxId || ''}
                  onChange={(e) => setFormData({ ...formData, taxId: e.target.value })}
                  placeholder="XX-XXXXXXX"
                  className="w-full font-mono rounded-sm border border-gray-200 bg-white text-gray-900 p-2.5 focus:outline-none focus:border-gray-900"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-[10px] font-bold uppercase tracking-wider text-gray-600 mb-1">
                  Business Address
                </label>
                <textarea
                  rows={2}
                  value={formData.address}
                  onChange={(e) => setFormData({ ...formData, address: e.target.value })}
                  placeholder="100 Market St, Suite 400&#10;San Francisco, CA 94105"
                  className="w-full rounded-sm border border-gray-200 bg-white text-gray-900 p-2.5 focus:outline-none focus:border-gray-900"
                />
              </div>
            </div>
          </div>
        </div>

        {/* Section 2: Default Invoice Settings */}
        <div className="bg-white border border-gray-200 rounded-sm p-6 space-y-5 shadow-xs">
          <h3 className="text-xs font-bold uppercase tracking-widest text-gray-900 border-b border-gray-100 pb-3">
            2. Default Invoice Defaults &amp; Preferences
          </h3>

          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4 text-xs">
            <div>
              <label className="block text-[10px] font-bold uppercase tracking-wider text-gray-600 mb-1">
                Default Currency (new invoices)
              </label>
              <select
                value={formData.defaultCurrency}
                onChange={(e) => handleCurrencyChange(e.target.value)}
                className="w-full rounded-sm border border-gray-200 bg-white text-gray-900 p-2.5 focus:outline-none focus:border-gray-900"
              >
                {CURRENCIES.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[10px] font-bold uppercase tracking-wider text-gray-600 mb-1 flex items-center gap-1">
                <Layout className="w-3 h-3 text-gray-500" />
                <span>{t('lblTemplateStyle')}</span>
              </label>
              <select
                value={formData.defaultTemplateStyle || 'classic'}
                onChange={(e) =>
                  setFormData({ ...formData, defaultTemplateStyle: e.target.value as PdfTemplateStyle })
                }
                className="w-full rounded-sm border border-gray-200 bg-white text-gray-900 p-2.5 focus:outline-none focus:border-gray-900 font-medium"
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
              <label className="block text-[10px] font-bold uppercase tracking-wider text-gray-600 mb-1 flex items-center gap-1">
                <Globe className="w-3 h-3 text-gray-500" />
                <span>Default PDF Language</span>
              </label>
              <select
                value={formData.defaultInvoiceLanguage || 'en'}
                onChange={(e) =>
                  setFormData({ ...formData, defaultInvoiceLanguage: e.target.value as InvoiceLanguage })
                }
                className="w-full rounded-sm border border-gray-200 bg-white text-gray-900 p-2.5 focus:outline-none focus:border-gray-900 font-medium"
              >
                <option value="en">English (EN)</option>
                <option value="es">Español (ES)</option>
                <option value="fr">Français (FR)</option>
                <option value="de">Deutsch (DE)</option>
              </select>
            </div>

            <div>
              <label className="block text-[10px] font-bold uppercase tracking-wider text-gray-600 mb-1">
                Default Tax Rate (%)
              </label>
              <input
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
                className="w-full font-mono rounded-sm border border-gray-200 bg-white text-gray-900 p-2.5 focus:outline-none focus:border-gray-900"
              />
            </div>

            <div className="sm:col-span-2 md:col-span-2">
              <label className="block text-[10px] font-bold uppercase tracking-wider text-gray-600 mb-1">
                Default Payment Terms
              </label>
              <select
                value={formData.defaultPaymentTerms}
                onChange={(e) => setFormData({ ...formData, defaultPaymentTerms: e.target.value })}
                className="w-full rounded-sm border border-gray-200 bg-white text-gray-900 p-2.5 focus:outline-none focus:border-gray-900"
              >
                {PAYMENT_TERMS_OPTIONS.map((term) => (
                  <option key={term.label} value={term.label}>
                    {term.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[10px] font-bold uppercase tracking-wider text-gray-600 mb-1">
                Invoice Prefix{' '}
                {planInfo.effectivePlan === 'guest' || planInfo.effectivePlan === 'free' ? (
                  <span className="text-[9px] text-amber-700">(Pro)</span>
                ) : null}
              </label>
              <input
                type="text"
                maxLength={16}
                value={formData.invoiceNumberPrefix || 'INV-'}
                onChange={(e) => setFormData({ ...formData, invoiceNumberPrefix: e.target.value })}
                placeholder="INV-"
                className="w-full font-mono rounded-sm border border-gray-200 bg-white text-gray-900 p-2.5 focus:outline-none focus:border-gray-900"
              />
            </div>

            <div>
              <label className="block text-[10px] font-bold uppercase tracking-wider text-gray-600 mb-1">
                Brand Accent Color{' '}
                {planInfo.effectivePlan === 'guest' || planInfo.effectivePlan === 'free' ? (
                  <span className="text-[9px] text-amber-700">(Pro)</span>
                ) : null}
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={
                    formData.brandAccentColor && /^#[0-9a-fA-F]{6}$/.test(formData.brandAccentColor)
                      ? formData.brandAccentColor
                      : '#111827'
                  }
                  onChange={(e) => setFormData({ ...formData, brandAccentColor: e.target.value })}
                  aria-label="Brand accent color"
                  className="h-9 w-12 rounded-sm border border-gray-200 bg-white p-0.5 cursor-pointer"
                />
                <input
                  type="text"
                  maxLength={7}
                  value={formData.brandAccentColor || '#111827'}
                  onChange={(e) => setFormData({ ...formData, brandAccentColor: e.target.value })}
                  placeholder="#111827"
                  className="flex-1 font-mono rounded-sm border border-gray-200 bg-white text-gray-900 p-2 focus:outline-none focus:border-gray-900"
                />
              </div>
            </div>

            <div className="sm:col-span-2 md:col-span-4">
              <label className="block text-[10px] font-bold uppercase tracking-wider text-gray-600 mb-1">
                Default Pay Now Link (Stripe Payment Link, PayPal.me, UPI, etc.)
              </label>
              <input
                type="url"
                value={formData.defaultPaymentLink || ''}
                onChange={(e) => setFormData({ ...formData, defaultPaymentLink: e.target.value })}
                placeholder="https://buy.stripe.com/... or https://paypal.me/yourname"
                className="w-full rounded-sm border border-gray-200 bg-white text-gray-900 p-2.5 focus:outline-none focus:border-gray-900"
              />
              <p className="text-[11px] text-gray-500 mt-1">
                Pre-filled on new invoices and shown as a clickable Pay Now button on hosted invoice pages &amp; PDFs.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs pt-2">
            <div>
              <label className="block text-[10px] font-bold uppercase tracking-wider text-gray-600 mb-1">
                Default Notes &amp; Remarks
              </label>
              <textarea
                rows={3}
                value={formData.defaultNotes}
                onChange={(e) => setFormData({ ...formData, defaultNotes: e.target.value })}
                placeholder="Thank you for your business!"
                className="w-full rounded-sm border border-gray-200 bg-white text-gray-900 p-2.5 focus:outline-none focus:border-gray-900"
              />
            </div>

            <div>
              <label className="block text-[10px] font-bold uppercase tracking-wider text-gray-600 mb-1">
                Default Terms &amp; Conditions
              </label>
              <textarea
                rows={3}
                value={formData.defaultTerms}
                onChange={(e) => setFormData({ ...formData, defaultTerms: e.target.value })}
                placeholder="Payment due within agreed terms."
                className="w-full rounded-sm border border-gray-200 bg-white text-gray-900 p-2.5 focus:outline-none focus:border-gray-900"
              />
            </div>
          </div>
        </div>

        {/* Action Buttons */}
        <div className="flex items-center justify-between pt-2">
          <button
            type="button"
            onClick={() => setShowClearConfirm(true)}
            className="flex items-center space-x-1.5 px-4 py-2 text-xs font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-sm transition-colors cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset Settings</span>
          </button>

          <button
            type="submit"
            disabled={isSaving}
            className="flex items-center space-x-2 px-6 py-2.5 text-xs font-bold uppercase tracking-wider text-white bg-gray-900 hover:bg-gray-800 rounded-sm shadow-xs transition-colors disabled:opacity-60 cursor-pointer"
          >
            {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            <span>{isSaving ? t('btnSaving') : t('btnSaveSettings')}</span>
          </button>
        </div>
      </form>

      {/* Clear Confirmation Modal */}
      {showClearConfirm && (
        <div className="fixed inset-0 bg-gray-900/60 flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-sm border border-gray-200 p-6 max-w-sm w-full space-y-4 shadow-lg">
            <div className="flex items-center space-x-2 text-rose-600">
              <AlertCircle className="w-5 h-5 shrink-0" />
              <h3 className="text-sm font-bold uppercase tracking-tight">Reset Business Settings?</h3>
            </div>
            <p className="text-xs text-gray-600 leading-relaxed">
              This will restore all default business profile settings to original values
              {mode === 'cloud' ? ' and remove your synced logo' : ''}.
            </p>
            <div className="flex justify-end space-x-2 pt-2">
              <button
                type="button"
                onClick={() => setShowClearConfirm(false)}
                className="px-3 py-1.5 text-xs font-semibold text-gray-700 bg-gray-100 hover:bg-gray-200 rounded-sm cursor-pointer"
              >
                {t('btnCancel')}
              </button>
              <button
                type="button"
                disabled={isResetting}
                onClick={() => void handleClear()}
                className="px-3 py-1.5 text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 rounded-sm disabled:opacity-60 cursor-pointer"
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
