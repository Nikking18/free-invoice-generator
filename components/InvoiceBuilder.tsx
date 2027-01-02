'use client';

import { useState, useMemo, useEffect, useRef, useCallback, useSyncExternalStore } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import {
  Invoice,
  InvoiceAttachment,
  Client,
  ReusableItem,
  BusinessProfile,
  LineItem,
  InvoiceStatus,
  PdfTemplateStyle,
  DocumentType,
  UNIT_TYPES,
  PAYMENT_TERMS_OPTIONS,
  CURRENCIES,
  ALL_TEMPLATE_STYLES,
  UUID_RE,
  getProfileLogoSrc,
} from '../lib/types';
import { DEFAULT_BUSINESS_PROFILE, saveStoredBusinessProfile } from '../lib/storage';
import { hasPermission, isReadOnlyRole } from '../lib/roles';
import { getAllInvoices } from '../lib/db';
import { isCustomBusinessProfile } from '../lib/localDataDetect';
import { InvoicePreview } from './InvoicePreview';
import {
  calculateInvoiceTotals,
  calculateLineItemTotal,
  formatCurrency,
  getInvoiceCurrency,
  getSecondaryTaxLabel,
  localToday,
  roundToCurrency,
} from '../lib/calculations';
import { currencyMinorDigits } from '../lib/server/money';
import {
  computeDueDate,
  generateSequentialCopyNumber,
  isValidISODate,
  sanitizeISODate,
} from '../lib/invoiceDefaults';
import { computePlanCostCents, formatUsdCents } from '../lib/billing/plans';
import {
  applyPromoDiscountCents,
  getActivePromoCodeSnapshot,
  getActivePromoServerSnapshot,
  normalizePromoCode,
  subscribePromoChange,
} from '../lib/billing/promo';
import { trackEvent, trackPdfGenerated } from '../lib/analytics';
import {
  parseBuilderPrefillParams,
  type SmartPasteResult,
} from '../lib/smartPasteParser';
import { getEntitlements, isProTemplate, isTemplateAllowed } from '../lib/entitlements';
import {
  downloadInvoicePdf,
  downloadSavedInvoicePdf,
  PdfDownloadError,
  type PdfQuotaState,
  type QuotaInfo,
} from '../lib/pdfClient';
import { flushDraftInvoice } from '../lib/draft';
import { canExportXRechnung } from '../lib/xrechnung';
import { clearCloudWorkspaceCache } from '../hooks/useRepository';
import { GUEST_PLAN_INFO, RepoError, type WorkspaceMode, type WorkspacePlanInfo } from '../lib/repo/types';
import { getSanitizedClientName } from '../lib/utils';
import { useTranslation } from '../lib/i18n/LanguageContext';
import { QuotaBanner } from './QuotaBanner';
import { CloudCapAlert, type CloudCapResource } from './CloudCapBanner';
import { useTurnstile } from './TurnstileWidget';
import { EstimateAgreementPanel } from './EstimateAgreementPanel';
import { ChangeOrderModal } from './ChangeOrderModal';
const XRechnungChecklistModal = dynamic(
  () => import('./XRechnungChecklistModal').then((m) => m.XRechnungChecklistModal),
  { ssr: false }
);

const PaymentsAndCreditsDrawer = dynamic(
  () => import('./PaymentsAndCreditsDrawer').then((m) => m.PaymentsAndCreditsDrawer),
  { ssr: false }
);
const RecurringScheduleModal = dynamic(
  () => import('./RecurringScheduleModal').then((m) => m.RecurringScheduleModal),
  { ssr: false }
);
const SendInvoiceModal = dynamic(
  () => import('./SendInvoiceModal').then((m) => m.SendInvoiceModal),
  { ssr: false }
);
const SmartPasteModal = dynamic(
  () => import('./SmartPasteModal').then((m) => m.SmartPasteModal),
  { ssr: false }
);
import {
  Plus,
  Trash2,
  Copy,
  Download,
  CheckCircle,
  Save,
  RotateCcw,
  UserPlus,
  AlertCircle,
  Send,
  Eye,
  PenLine,
  Lock,
  X,
  Building2,
  ChevronDown,
  ChevronUp,
  ArrowRight,
  Sparkles,
  ImagePlus,
  Compass,
  Printer,
  FileCode2,
  Banknote,
  ArrowRightLeft,
  CalendarClock,
  Shield,
  Paperclip,
  Upload,
  FileText,
  Loader2,
  ClipboardPaste,
  FilePlus2,
} from 'lucide-react';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024;
const MAX_ATTACHMENTS_PER_INVOICE = 5;

function formatAttachmentSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

interface InvoiceBuilderProps {
  initialInvoice: Invoice;
  businessProfile: BusinessProfile;
  clients: Client[];
  items: ReusableItem[];
  mode?: WorkspaceMode;
  planInfo?: WorkspacePlanInfo;
  quotaState?: PdfQuotaState;
  hasLocalData?: boolean;
  onQuotaUpdated?: (quota?: QuotaInfo) => void;
  onSaveInvoice: (invoice: Invoice) => Promise<Invoice>;
  onSaveClient: (client: Client) => Promise<Client>;
  onSaveProfile?: (profile: BusinessProfile) => Promise<unknown>;
  onOpenSettings?: () => void;
  onOpenPrivacyModal?: () => void;
  onNewInvoice: () => void;
  onChangeInvoice?: (invoice: Invoice) => void;
  onStartTour?: () => void;
  showTourCue?: boolean;
  onDismissTourCue?: () => void;
}

const TEMPLATE_SWATCH_META: Record<
  PdfTemplateStyle,
  { label: string; desc: string }
> = {
  classic: { label: 'Classic', desc: 'Serif' },
  minimal: { label: 'Minimal', desc: 'Swiss' },
  compact: { label: 'Compact', desc: '3-col' },
  modern: { label: 'Modern', desc: 'Accent' },
  bold: { label: 'Bold', desc: 'Dark' },
};

function TemplateMiniSwatch({
  style,
  active,
  accent,
}: {
  style: PdfTemplateStyle;
  active: boolean;
  accent: string;
}) {
  const lineBg = active ? 'bg-slate-400' : 'bg-slate-300';
  return (
    <div className="w-7 h-7 sm:w-9 sm:h-9 rounded border border-slate-200 bg-white overflow-hidden flex flex-col shrink-0">
      {style === 'bold' && <div className="h-2.5 w-full bg-slate-900" />}
      {style === 'modern' && <div className="h-1 w-full" style={{ backgroundColor: accent }} />}
      <div className="p-1 space-y-1 flex-1">
        {style === 'classic' && (
          <>
            <div className="h-1 w-4 bg-slate-900 rounded-full" />
            <div className="h-[1px] w-full bg-slate-900" />
            <div className="grid grid-cols-2 gap-0.5 pt-0.5">
              <div className="h-2 bg-slate-100 border border-slate-200 rounded-[1px]" />
              <div className="h-2 bg-slate-100 border border-slate-200 rounded-[1px]" />
            </div>
          </>
        )}
        {style === 'minimal' && (
          <>
            <div className="h-0.5 w-3 bg-slate-400 rounded-full mt-0.5" />
            <div className="h-[1px] w-full bg-slate-200" />
            <div className="h-0.5 w-full bg-slate-200 mt-1" />
            <div className="h-0.5 w-4 bg-slate-200" />
          </>
        )}
        {style === 'compact' && (
          <>
            <div className="grid grid-cols-3 gap-0.5">
              <div className="h-2 bg-slate-100 border border-slate-200" />
              <div className="h-2 bg-slate-100 border border-slate-200" />
              <div className="h-2 bg-slate-100 border border-slate-200" />
            </div>
            <div className={`h-0.5 w-full ${lineBg}`} />
            <div className="h-0.5 w-full bg-slate-200" />
          </>
        )}
        {(style === 'modern' || style === 'bold') && (
          <>
            <div className="h-1 w-4 bg-slate-700 rounded-full" />
            <div className="h-0.5 w-full bg-slate-200" />
            <div className="h-0.5 w-5 bg-slate-200" />
          </>
        )}
      </div>
    </div>
  );
}

function makeLocalId(prefix: string, suffix = ''): string {
  return `${prefix}-${Date.now()}${suffix}`;
}

const DOC_TYPE_PREFIX: Record<DocumentType, string> = {
  invoice: 'INV',
  quote: 'QTE',
  estimate: 'EST',
  receipt: 'REC',
};

function swapDocumentTypePrefix(invoiceNumber: string, nextType: DocumentType): string {
  const m = /^(INV|QTE|EST|REC)-(\d.*)$/.exec(invoiceNumber);
  return m ? `${DOC_TYPE_PREFIX[nextType]}-${m[2]}` : invoiceNumber;
}

function normalizeSmartPastePaymentTerms(rawTerm: string): string {
  const trimmed = rawTerm.trim();
  if (/^due\s+(?:on|upon)\s+receipt$/i.test(trimmed)) return 'Due on Receipt';
  const netMatch = /^net\s+(\d+)(?:\s+days?)?$/i.exec(trimmed);
  if (netMatch) {
    const days = Number(netMatch[1]);
    const matchedOption = PAYMENT_TERMS_OPTIONS.find((opt) => opt.days === days);
    return matchedOption ? matchedOption.label : 'Custom Date';
  }
  return PAYMENT_TERMS_OPTIONS.some((opt) => opt.label === trimmed) ? trimmed : 'Custom Date';
}

function useScrollFade(el: HTMLDivElement | null, dep?: unknown) {
  const [fade, setFade] = useState<{ left: boolean; right: boolean }>({
    left: false,
    right: false,
  });

  const update = useCallback(() => {
    if (!el) return;
    const left = el.scrollLeft > 8;
    const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 8;
    setFade((prev) => (prev.left === left && prev.right === right ? prev : { left, right }));
  }, [el]);

  useEffect(() => {
    const rafId = window.requestAnimationFrame(update);
    window.addEventListener('resize', update);
    const ro =
      el && typeof ResizeObserver !== 'undefined' ? new ResizeObserver(update) : null;
    if (el && ro) ro.observe(el);
    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', update);
      ro?.disconnect();
    };
  }, [update, el, dep]);

  const maskStyle = useMemo<React.CSSProperties | undefined>(() => {
    if (fade.left && fade.right) {
      const mask =
        'linear-gradient(to right, transparent 0, black 20px, black calc(100% - 36px), transparent 100%)';
      return { WebkitMaskImage: mask, maskImage: mask };
    }
    if (fade.right) {
      const mask =
        'linear-gradient(to right, black 0, black calc(100% - 36px), transparent 100%)';
      return { WebkitMaskImage: mask, maskImage: mask };
    }
    if (fade.left) {
      const mask = 'linear-gradient(to right, transparent 0, black 20px, black 100%)';
      return { WebkitMaskImage: mask, maskImage: mask };
    }
    return undefined;
  }, [fade.left, fade.right]);

  return { fadeLeft: fade.left, fadeRight: fade.right, onScroll: update, maskStyle };
}

const INPUT_CLS =
  'w-full rounded-lg border border-[#D4DFD7] bg-white text-[#0D1912] placeholder:text-[#5A6C61] px-3 py-2 text-xs transition-colors hover:border-[#8EA396] focus:outline-none focus:bg-[#F4FBEF] focus:border-[#112A1F] focus:ring-2 focus:ring-[#9FE870]/45';
const LABEL_CLS = 'block font-mono text-[10px] font-semibold uppercase tracking-[0.06em] text-[#4A5D52] mb-1.5';

export function InvoiceBuilder({
  initialInvoice,
  businessProfile,
  clients,
  items,
  mode = 'guest',
  planInfo = GUEST_PLAN_INFO,
  quotaState,
  hasLocalData = false,
  onQuotaUpdated,
  onSaveInvoice,
  onSaveClient,
  onSaveProfile,
  onOpenSettings,
  onOpenPrivacyModal,
  onNewInvoice,
  onChangeInvoice,
  onStartTour,
  showTourCue = false,
  onDismissTourCue,
}: InvoiceBuilderProps) {
  const { t } = useTranslation();

  const [localProfile, setLocalProfile] = useState<BusinessProfile>(businessProfile);
  const [prevBusinessProfile, setPrevBusinessProfile] = useState<BusinessProfile>(businessProfile);
  const [isProfileDirty, setIsProfileDirty] = useState<boolean>(false);
  const [profileSaveStatus, setProfileSaveStatus] = useState<
    'idle' | 'saving' | 'saved' | 'invalid_email'
  >('idle');
  const canEditProfile =
    mode === 'guest' || planInfo.role === 'owner' || planInfo.role === 'admin';
  const [isFromExpanded, setIsFromExpanded] = useState<boolean>(
    () => canEditProfile && (!isCustomBusinessProfile(businessProfile) || !businessProfile.name.trim())
  );

  const profileSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingProfileRef = useRef<BusinessProfile | null>(null);
  const profileEditSeqRef = useRef<number>(0);
  const onSaveProfileRef = useRef(onSaveProfile);
  const hasToggledMobileViewRef = useRef<boolean>(false);
  const knownInvoiceNumbersRef = useRef<Set<string>>(new Set());

  const [invoice, setInvoice] = useState<Invoice>(() => {
    const cur = getInvoiceCurrency(initialInvoice, businessProfile);
    return {
      ...initialInvoice,
      documentType: initialInvoice.documentType || 'invoice',
      date: sanitizeISODate(initialInvoice.date, ''),
      dueDate: sanitizeISODate(initialInvoice.dueDate, ''),
      serviceDate: initialInvoice.serviceDate ? sanitizeISODate(initialInvoice.serviceDate, '') : '',
      templateStyle: initialInvoice.templateStyle || businessProfile.defaultTemplateStyle || 'classic',
      invoiceLanguage: initialInvoice.invoiceLanguage || businessProfile.defaultInvoiceLanguage || 'en',
      currencyCode: cur.code,
      currencySymbol: cur.symbol,
    };
  });
  const [prevInitialInvoice, setPrevInitialInvoice] = useState<Invoice>(initialInvoice);
  const [showSecondaryTax, setShowSecondaryTax] = useState<boolean>(() =>
    Boolean(initialInvoice.secondaryTaxLabel?.trim() || (initialInvoice.secondaryTaxRate ?? 0) > 0)
  );
  const [showAdvancedCompliance, setShowAdvancedCompliance] = useState<boolean>(() =>
    Boolean(initialInvoice.reverseCharge || initialInvoice.smallBusinessExempt)
  );
  const [saveManualClient, setSaveManualClient] = useState<boolean>(false);
  const [selectedClientId, setSelectedClientId] = useState<string>(initialInvoice.clientId || '');
  const [selectedPresetId, setSelectedPresetId] = useState<string>('');
  const [mobileView, setMobileView] = useState<'edit' | 'preview'>('edit');

  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [isDownloadingPdf, setIsDownloadingPdf] = useState<boolean>(false);
  const [showPostPdfCard, setShowPostPdfCard] = useState<boolean>(false);
  const [showSendModal, setShowSendModal] = useState<boolean>(false);
  const [showPaymentsDrawer, setShowPaymentsDrawer] = useState<boolean>(false);
  const [showRecurringModal, setShowRecurringModal] = useState<boolean>(false);
  const [showSmartPasteModal, setShowSmartPasteModal] = useState<boolean>(false);
  const [showChangeOrderModal, setShowChangeOrderModal] = useState<boolean>(false);
  const [showXRechnungModal, setShowXRechnungModal] = useState<boolean>(false);
  const hasAppliedUrlPrefillRef = useRef<boolean>(false);
  const [isConvertingEstimate, setIsConvertingEstimate] = useState<boolean>(false);
  const [attachments, setAttachments] = useState<InvoiceAttachment[]>(
    () => initialInvoice.attachments ?? []
  );
  const [attachmentsLoadedId, setAttachmentsLoadedId] = useState<string | null>(null);
  const [attachmentUploading, setAttachmentUploading] = useState<boolean>(false);
  const [attachmentDeletingId, setAttachmentDeletingId] = useState<string | null>(null);
  const [attachmentError, setAttachmentError] = useState<string | null>(null);
  const [notification, setNotification] = useState<{
    type: 'success' | 'error';
    message: string;
    ctaHref?: string;
    ctaLabel?: string;
  } | null>(null);
  const [capAlert, setCapAlert] = useState<{
    resource: CloudCapResource;
    current?: number;
    limit?: number;
    extraHint?: string;
  } | null>(null);
  const [invoiceNumberError, setInvoiceNumberError] = useState<string | null>(null);
  const [validationErrors, setValidationErrors] = useState<string[]>([]);

  const turnstile = useTurnstile();
  const activePromoCode = useSyncExternalStore(
    subscribePromoChange,
    getActivePromoCodeSnapshot,
    getActivePromoServerSnapshot
  );
  const activePromo = normalizePromoCode(activePromoCode);
  const proMonthlyLabel = formatUsdCents(
    applyPromoDiscountCents(computePlanCostCents('pro', 'month', 1).totalCents, activePromo)
  );
  const proYearlyMonthlyLabel = formatUsdCents(
    Math.round(applyPromoDiscountCents(computePlanCostCents('pro', 'year', 1).totalCents, activePromo) / 12)
  );

  useEffect(() => {
    onSaveProfileRef.current = onSaveProfile;
  }, [onSaveProfile]);

  useEffect(() => {
    return () => {
      if (profileSaveTimerRef.current) {
        clearTimeout(profileSaveTimerRef.current);
        profileSaveTimerRef.current = null;
      }
      const pending = pendingProfileRef.current;
      if (pending && onSaveProfileRef.current) {
        const trimmedEmail = pending.email.trim();
        if (!trimmedEmail || EMAIL_RE.test(trimmedEmail)) {
          pendingProfileRef.current = null;
          void onSaveProfileRef.current(pending).catch(() => {});
        }
      }
    };
  }, []);

  // Report every edit upward so switching tabs or refreshing never loses unsaved work
  useEffect(() => {
    onChangeInvoice?.(invoice);
  }, [invoice, onChangeInvoice]);

  // After switching between mobile Edit <-> Live Preview, scroll to top post-layout so height changes don't cancel scroll
  useEffect(() => {
    if (!hasToggledMobileViewRef.current) return;
    const id = requestAnimationFrame(() => {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
    return () => cancelAnimationFrame(id);
  }, [mobileView]);

  // Allow Driver.js interactive guide to switch Mobile Edit <-> Preview cleanly
  useEffect(() => {
    const handleTourView = (event: Event) => {
      const custom = event as CustomEvent<'edit' | 'preview'>;
      if (custom.detail === 'edit' || custom.detail === 'preview') {
        hasToggledMobileViewRef.current = false;
        setMobileView(custom.detail);
      }
    };
    window.addEventListener('fig-tour-mobile-view', handleTourView);
    return () => window.removeEventListener('fig-tour-mobile-view', handleTourView);
  }, []);

  const flushProfileSave = useCallback(async () => {
    if (profileSaveTimerRef.current) {
      clearTimeout(profileSaveTimerRef.current);
      profileSaveTimerRef.current = null;
    }
    const toSave = pendingProfileRef.current;
    if (!toSave || !onSaveProfileRef.current) return;

    const trimmedEmail = toSave.email.trim();
    if (mode === 'cloud' && trimmedEmail && !EMAIL_RE.test(trimmedEmail)) {
      setProfileSaveStatus('invalid_email');
      return;
    }

    const seq = profileEditSeqRef.current;
    pendingProfileRef.current = null;
    setProfileSaveStatus('saving');
    try {
      await onSaveProfileRef.current(toSave);
      if (profileEditSeqRef.current === seq) {
        setIsProfileDirty(false);
        setProfileSaveStatus('saved');
      }
    } catch {
      if (profileEditSeqRef.current === seq) {
        setProfileSaveStatus('idle');
      }
    }
  }, [mode]);

  // Memoize invoice totals
  const activeCurrencyCode = invoice.currencyCode || localProfile.defaultCurrency || 'USD';
  const activeLateFeeLineItemId = useMemo(() => {
    if (!invoice.lateFeeAppliedAt || invoice.lateFeeWaivedAt || !(invoice.lateFeeAmount && invoice.lateFeeAmount > 0)) {
      return null;
    }
    const labelLower = (invoice.lateFeeRule?.label || 'late fee').trim().toLowerCase();
    const matched = invoice.lineItems.find(
      (li) =>
        !li.taxable &&
        li.description.toLowerCase().includes(labelLower) &&
        Math.abs(calculateLineItemTotal(li, activeCurrencyCode) - invoice.lateFeeAmount!) < 0.01
    );
    return matched?.id ?? null;
  }, [
    invoice.lateFeeAppliedAt,
    invoice.lateFeeWaivedAt,
    invoice.lateFeeAmount,
    invoice.lateFeeRule?.label,
    invoice.lineItems,
    activeCurrencyCode,
  ]);
  const computedTotals = useMemo(() => {
    return calculateInvoiceTotals(
      invoice.lineItems,
      invoice.invoiceDiscountType,
      invoice.invoiceDiscountValue,
      invoice.taxRate,
      invoice.shippingFee,
      invoice.amountPaid,
      invoice.status,
      activeCurrencyCode,
      {
        reverseCharge: Boolean(invoice.reverseCharge),
        smallBusinessExempt: Boolean(invoice.smallBusinessExempt),
        secondaryTaxRate: invoice.secondaryTaxRate ?? 0,
        taxInclusive: invoice.taxMode === 'inclusive',
        withholdingTaxRate: (invoice.withholdingRateBps ?? 0) / 100,
        ratePpm: invoice.taxRatePpm,
        lateFeeLineItemId: activeLateFeeLineItemId,
      }
    );
  }, [
    invoice.lineItems,
    invoice.invoiceDiscountType,
    invoice.invoiceDiscountValue,
    invoice.taxRate,
    invoice.taxRatePpm,
    invoice.shippingFee,
    invoice.amountPaid,
    invoice.status,
    invoice.reverseCharge,
    invoice.smallBusinessExempt,
    invoice.secondaryTaxRate,
    invoice.taxMode,
    invoice.withholdingRateBps,
    activeCurrencyCode,
    activeLateFeeLineItemId,
  ]);

  // Adjust state when external businessProfile prop changes (e.g. from Settings tab or workspace load)
  if (prevBusinessProfile !== businessProfile) {
    setPrevBusinessProfile(businessProfile);
    if (!isProfileDirty) {
      setLocalProfile(businessProfile);
    }
  }

  // Adjust state when initialInvoice prop changes
  if (prevInitialInvoice !== initialInvoice) {
    const cur = getInvoiceCurrency(initialInvoice, businessProfile);
    setPrevInitialInvoice(initialInvoice);
    setInvoice({
      ...initialInvoice,
      documentType: initialInvoice.documentType || 'invoice',
      date: sanitizeISODate(initialInvoice.date, ''),
      dueDate: sanitizeISODate(initialInvoice.dueDate, ''),
      serviceDate: initialInvoice.serviceDate ? sanitizeISODate(initialInvoice.serviceDate, '') : '',
      templateStyle: initialInvoice.templateStyle || businessProfile.defaultTemplateStyle || 'classic',
      invoiceLanguage: initialInvoice.invoiceLanguage || businessProfile.defaultInvoiceLanguage || 'en',
      currencyCode: cur.code,
      currencySymbol: cur.symbol,
    });
    setShowSecondaryTax(
      Boolean(initialInvoice.secondaryTaxLabel?.trim() || (initialInvoice.secondaryTaxRate ?? 0) > 0)
    );
    setShowAdvancedCompliance(
      Boolean(initialInvoice.reverseCharge || initialInvoice.smallBusinessExempt)
    );
    setSelectedClientId(initialInvoice.clientId || '');
    setShowPostPdfCard(false);
    setAttachments(initialInvoice.attachments ?? []);
    setAttachmentError(null);
  }

  const { code: currencyCode, symbol: currencySymbol } = getInvoiceCurrency(invoice, localProfile);
  const isZeroDecimalCurrency = currencyMinorDigits(currencyCode) === 0;
  const entitlements = getEntitlements(planInfo.effectivePlan);
  const isReadOnlyViewer = mode === 'cloud' && isReadOnlyRole(planInfo.role);
  const [toolbarEl, setToolbarEl] = useState<HTMLDivElement | null>(null);
  const [templatesEl, setTemplatesEl] = useState<HTMLDivElement | null>(null);
  const toolbarFade = useScrollFade(toolbarEl, `${invoice.status}:${showTourCue}:${isReadOnlyViewer}`);
  const templatesFade = useScrollFade(templatesEl, invoice.templateStyle);

  const handleInlineProfileChange = (
    field: 'name' | 'ownerName' | 'email' | 'address',
    value: string
  ) => {
    if (!canEditProfile) return;

    const prev = localProfile;
    const next: BusinessProfile = { ...prev, [field]: value };

    // When a first-time visitor replaces the sample Acme name/email, clear hidden Acme placeholder fields
    if (
      (field === 'name' &&
        prev.name === DEFAULT_BUSINESS_PROFILE.name &&
        value.trim() !== DEFAULT_BUSINESS_PROFILE.name) ||
      (field === 'email' &&
        prev.email === DEFAULT_BUSINESS_PROFILE.email &&
        value.trim() !== DEFAULT_BUSINESS_PROFILE.email)
    ) {
      if (next.phone === DEFAULT_BUSINESS_PROFILE.phone) next.phone = '';
      if (next.website === DEFAULT_BUSINESS_PROFILE.website) next.website = '';
      if (next.taxId === DEFAULT_BUSINESS_PROFILE.taxId) next.taxId = '';
    }

    profileEditSeqRef.current += 1;
    pendingProfileRef.current = next;
    setLocalProfile(next);
    setIsProfileDirty(true);
    setProfileSaveStatus('idle');

    if (mode === 'guest') {
      saveStoredBusinessProfile(next);
    }

    if (profileSaveTimerRef.current) {
      clearTimeout(profileSaveTimerRef.current);
    }
    const delayMs = mode === 'cloud' ? 700 : 300;
    profileSaveTimerRef.current = setTimeout(() => {
      void flushProfileSave();
    }, delayMs);
  };

  const applySmartPaste = (result: SmartPasteResult, via: 'modal' | 'url' = 'modal') => {
    if (isReadOnlyViewer || result.matchedFieldCount === 0) return;

    setInvoice((prev) => {
      const matchedCurrency = result.currencyCode
        ? CURRENCIES.find((c) => c.code === result.currencyCode)
        : undefined;

      const firstItem = prev.lineItems[0];
      const isBlankPlaceholder =
        prev.lineItems.length === 1 &&
        !firstItem.description.trim() &&
        (firstItem.unitPrice === 0 || !Number.isFinite(firstItem.unitPrice));
      const isDefaultStarterRow =
        prev.lineItems.length === 1 &&
        firstItem.description.trim() === 'Professional Services' &&
        firstItem.quantity === 1 &&
        firstItem.unitPrice === 100 &&
        firstItem.discount === 0 &&
        !prev.clientName.trim();
      const isPlaceholderOnly = isBlankPlaceholder || isDefaultStarterRow;

      const nextLineItems =
        result.lineItems.length > 0
          ? [
              ...(isPlaceholderOnly ? [] : prev.lineItems),
              ...result.lineItems.map((item, idx) => ({
                id: makeLocalId('sp', `-${idx}`),
                description: item.description,
                quantity: item.quantity,
                unitType: item.unitType,
                unitPrice: item.unitPrice,
                discount: 0,
                taxable: true,
              })),
            ]
          : prev.lineItems;

      const nextTaxRate = result.taxRate !== undefined ? result.taxRate : prev.taxRate;
      const nextTaxRatePpm =
        result.taxRate !== undefined ? Math.round(result.taxRate * 10000) : prev.taxRatePpm;

      const hasParsedClientFields = Boolean(
        result.clientName || result.clientEmail || result.clientPhone || result.clientAddress
      );
      const updated: Invoice = {
        ...prev,
        ...(hasParsedClientFields ? { clientId: undefined } : {}),
        ...(result.clientName ? { clientName: result.clientName } : {}),
        ...(result.clientEmail ? { clientEmail: result.clientEmail } : {}),
        ...(result.clientPhone ? { clientPhone: result.clientPhone } : {}),
        ...(result.clientAddress ? { clientAddress: result.clientAddress } : {}),
        ...(result.poNumber ? { poNumber: result.poNumber } : {}),
        ...(result.templateStyle ? { templateStyle: result.templateStyle } : {}),
        ...(matchedCurrency
          ? { currencyCode: matchedCurrency.code, currencySymbol: matchedCurrency.symbol }
          : {}),
        ...(result.taxRate !== undefined
          ? { taxRate: nextTaxRate, taxRatePpm: nextTaxRatePpm }
          : {}),
        ...(result.secondaryTaxRate !== undefined
          ? { secondaryTaxRate: result.secondaryTaxRate }
          : {}),
        ...(result.secondaryTaxLabel ? { secondaryTaxLabel: result.secondaryTaxLabel } : {}),
        ...(result.paymentTerms
          ? {
              paymentTerms: normalizeSmartPastePaymentTerms(result.paymentTerms),
              dueDate: computeDueDate(prev.date || localToday(), result.paymentTerms),
            }
          : {}),
        ...(result.notes ? { notes: result.notes } : {}),
        lineItems: nextLineItems,
      };
      onChangeInvoice?.(updated);
      return updated;
    });

    if (
      (result.secondaryTaxRate !== undefined && result.secondaryTaxRate > 0) ||
      result.secondaryTaxLabel
    ) {
      setShowSecondaryTax(true);
    }

    if (result.fromName && canEditProfile) {
      handleInlineProfileChange('name', result.fromName);
    }

    if (result.clientName || result.clientEmail) {
      setSelectedClientId('');
    }

    trackEvent('smart_paste_applied', {
      via,
      field_count: result.matchedFieldCount,
      item_count: result.lineItems.length,
    });

    setNotification({
      type: 'success',
      message:
        via === 'url'
          ? 'Pre-filled invoice fields applied. Review details and download PDF.'
          : `Smart Paste applied ${result.matchedFieldCount} detected field${result.matchedFieldCount === 1 ? '' : 's'}.`,
    });
  };

  const applySmartPasteRef = useRef(applySmartPaste);
  useEffect(() => {
    applySmartPasteRef.current = applySmartPaste;
  });

  useEffect(() => {
    if (hasAppliedUrlPrefillRef.current || isReadOnlyViewer) return;
    if (typeof window === 'undefined' || !window.location.search) return;
    const params = new URLSearchParams(window.location.search);
    const parsed = parseBuilderPrefillParams(params);
    if (!parsed) return;
    hasAppliedUrlPrefillRef.current = true;
    for (const key of Array.from(params.keys())) {
      if (key.startsWith('sp_')) {
        params.delete(key);
      }
    }
    const qs = params.toString();
    const nextUrl = `${window.location.pathname}${qs ? `?${qs}` : ''}${window.location.hash}`;
    window.history.replaceState(null, '', nextUrl);
    requestAnimationFrame(() => {
      applySmartPasteRef.current(parsed, 'url');
    });
  }, [isReadOnlyViewer]);
  const isSavedCloudInvoice = mode === 'cloud' && UUID_RE.test(invoice.id);
  const attachmentsLoading = isSavedCloudInvoice && attachmentsLoadedId !== invoice.id;
  const isVoidedOrCancelled = Boolean(invoice.voidedAt) || invoice.status === 'Cancelled';

  useEffect(() => {
    if (mode !== 'cloud' || !UUID_RE.test(invoice.id)) {
      return;
    }
    const controller = new AbortController();
    let active = true;
    fetch(`/api/v1/invoices/${encodeURIComponent(invoice.id)}/attachments`, {
      cache: 'no-store',
      credentials: 'same-origin',
      signal: controller.signal,
    })
      .then(async (res) => {
        if (!res.ok) return null;
        return (await res.json()) as { attachments?: InvoiceAttachment[] };
      })
      .then((data) => {
        if (!active || !data?.attachments) return;
        setAttachments(data.attachments);
      })
      .catch(() => {
        /* ignore abort or non-fatal attachment list fetch failure */
      })
      .finally(() => {
        if (active) setAttachmentsLoadedId(invoice.id);
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [mode, invoice.id]);
  const canManagePayments =
    mode === 'cloud' && hasPermission(planInfo.role, 'invoice:privileged_state');
  const canMarkPaid = mode === 'guest' || canManagePayments;
  const canSaveCurrentInvoice =
    mode === 'guest' ||
    (!isReadOnlyViewer && (invoice.status === 'Draft' || canManagePayments));
  const canConvertEstimate =
    mode === 'cloud' && hasPermission(planInfo.role, 'invoice:write_draft');
  const canScheduleRecurring =
    mode === 'cloud' && hasPermission(planInfo.role, 'invoice:privileged_state');
  const isSendLocked = mode !== 'cloud' || !entitlements.email || isReadOnlyViewer;
  const isGuestMode = mode === 'guest' || planInfo.effectivePlan === 'guest';
  const isGuestOrFree = isGuestMode || (planInfo.effectivePlan === 'free' && !planInfo.isTrial);
  const profileLogoSrc = getProfileLogoSrc(localProfile);

  const brandAccent =
    entitlements.logoOnExport &&
    localProfile.brandAccentColor &&
    /^#[0-9a-fA-F]{6}$/.test(localProfile.brandAccentColor)
      ? localProfile.brandAccentColor
      : '#047857';

  const handleStyleChange = (style: PdfTemplateStyle) => {
    setInvoice((prev) => ({ ...prev, templateStyle: style }));
  };

  const handleCurrencyChange = (code: string) => {
    const curr = CURRENCIES.find((c) => c.code === code);
    setInvoice((prev) => ({
      ...prev,
      currencyCode: code,
      currencySymbol: curr?.symbol || prev.currencySymbol,
      lineItems: prev.lineItems.map((li) => ({
        ...li,
        unitPrice: roundToCurrency(li.unitPrice, code),
        discount: roundToCurrency(li.discount, code),
      })),
      invoiceDiscountValue:
        prev.invoiceDiscountType === 'flat'
          ? roundToCurrency(prev.invoiceDiscountValue, code)
          : prev.invoiceDiscountValue,
      shippingFee: roundToCurrency(prev.shippingFee, code),
      amountPaid: roundToCurrency(prev.amountPaid, code),
      depositRequired:
        prev.depositRequired != null
          ? roundToCurrency(prev.depositRequired, code)
          : prev.depositRequired,
    }));
  };

  const handlePaymentTermsChange = (terms: string) => {
    const termObj = PAYMENT_TERMS_OPTIONS.find((t) => t.label === terms);
    setInvoice((prev) => ({
      ...prev,
      paymentTerms: terms,
      dueDate: termObj && termObj.days >= 0 ? computeDueDate(prev.date, terms) : prev.dueDate,
    }));
  };

  const handleClientSelect = (clientId: string) => {
    setSelectedClientId(clientId);
    if (!clientId) {
      setInvoice((prev) => ({
        ...prev,
        clientId: '',
        clientName: '',
        clientCompany: '',
        clientEmail: '',
        clientPhone: '',
        clientTaxId: '',
        clientAddress: '',
      }));
      return;
    }

    const client = clients.find((c) => c.id === clientId);
    if (client) {
      setInvoice((prev) => ({
        ...prev,
        clientId: client.id,
        clientName: client.name,
        clientCompany: client.company || '',
        clientEmail: client.email || '',
        clientPhone: client.phone || '',
        clientTaxId: client.taxId || '',
        clientAddress: client.address || '',
      }));
    }
  };

  const handleLineItemChange = (index: number, field: keyof LineItem, value: unknown) => {
    setInvoice((prev) => {
      const updatedItems = [...prev.lineItems];
      updatedItems[index] = {
        ...updatedItems[index],
        [field]: value,
      };
      return { ...prev, lineItems: updatedItems };
    });
  };

  const handleAddLineItem = () => {
    const newItem: LineItem = {
      id: `item-${Date.now()}-${Math.random().toString(36).substring(2, 5)}`,
      description: '',
      quantity: 1,
      unitType: 'hour',
      unitPrice: 0,
      discount: 0,
      taxable: true,
    };
    setInvoice((prev) => ({
      ...prev,
      lineItems: [...prev.lineItems, newItem],
    }));
  };

  const handleAddPresetItem = (presetId: string) => {
    if (!presetId) return;
    const item = items.find((i) => i.id === presetId);
    if (!item) return;

    const newItem: LineItem = {
      id: `item-${Date.now()}-${Math.random().toString(36).substring(2, 5)}`,
      description: `${item.name}${item.description ? ` - ${item.description}` : ''}`,
      quantity: 1,
      unitType: item.unitType || 'item',
      unitPrice: item.defaultUnitPrice || 0,
      discount: 0,
      taxable: item.taxable ?? true,
    };

    setInvoice((prev) => ({
      ...prev,
      lineItems: [...prev.lineItems, newItem],
    }));

    setSelectedPresetId('');
  };

  const handleDuplicateLineItem = (index: number) => {
    const itemToDup = invoice.lineItems[index];
    if (!itemToDup) return;

    const uniqueTag = `${new Date().getTime()}-${index}`;
    const dupItem: LineItem = {
      ...itemToDup,
      id: `item-dup-${uniqueTag}`,
      description: `${itemToDup.description} (Copy)`,
    };

    setInvoice((prev) => {
      const updated = [...prev.lineItems];
      updated.splice(index + 1, 0, dupItem);
      return { ...prev, lineItems: updated };
    });
  };

  const handleRemoveLineItem = (index: number) => {
    setInvoice((prev) => ({
      ...prev,
      lineItems: prev.lineItems.filter((_, i) => i !== index),
    }));
  };

  const validateInvoice = (): boolean => {
    const errors: string[] = [];

    if (!invoice.invoiceNumber.trim()) {
      errors.push('Invoice number is required.');
    }
    if (!invoice.date) {
      errors.push('Invoice date is required.');
    } else if (!isValidISODate(invoice.date)) {
      errors.push('Invoice date must be a valid YYYY-MM-DD date.');
    }
    if (invoice.dueDate && !isValidISODate(invoice.dueDate)) {
      errors.push('Due date must be a valid YYYY-MM-DD date.');
    }
    if (invoice.serviceDate && !isValidISODate(invoice.serviceDate)) {
      errors.push('Supply / delivery date must be a valid YYYY-MM-DD date.');
    }
    const sanitizedClient = getSanitizedClientName(invoice.clientName);
    if (!sanitizedClient) {
      errors.push('Client name is required.');
    }
    if (
      invoice.clientEmail &&
      (/[\r\n\t\u0000-\u001F\u007F]/.test(invoice.clientEmail) ||
        (invoice.clientEmail.trim() &&
          !/^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/.test(invoice.clientEmail.trim())))
    ) {
      errors.push('Client email must be a single valid email address.');
    }
    if (invoice.lineItems.length === 0) {
      errors.push('At least one line item is required.');
    }

    invoice.lineItems.forEach((item, idx) => {
      if (!item.description.trim()) {
        errors.push(`Line item #${idx + 1} needs a description.`);
      }
      if (item.quantity < 0 || isNaN(item.quantity)) {
        errors.push(`Line item #${idx + 1} quantity must be ≥ 0.`);
      }
      if (item.unitPrice < 0 || isNaN(item.unitPrice)) {
        errors.push(`Line item #${idx + 1} unit price must be ≥ 0.`);
      }
    });

    if (invoice.invoiceDiscountValue < 0 || Number.isNaN(invoice.invoiceDiscountValue)) {
      errors.push('Invoice discount must be ≥ 0.');
    } else if (invoice.invoiceDiscountType === 'percent' && invoice.invoiceDiscountValue > 100) {
      errors.push('Percentage discount cannot exceed 100%.');
    }
    if (invoice.taxRate < 0 || invoice.taxRate > 100) {
      errors.push('Tax rate must be between 0 and 100.');
    }
    const secTaxRate = invoice.secondaryTaxRate ?? 0;
    if (secTaxRate < 0 || secTaxRate > 100) {
      errors.push('Secondary tax rate must be between 0 and 100.');
    }
    if (invoice.shippingFee < 0) errors.push('Shipping fee must be ≥ 0.');
    if (invoice.amountPaid < 0) errors.push('Amount paid must be ≥ 0.');
    if ((invoice.withholdingRateBps ?? 0) < 0 || (invoice.withholdingRateBps ?? 0) > 10_000) {
      errors.push('Withholding tax rate must be between 0% and 100%.');
    }
    if (invoice.depositRequired != null && invoice.depositRequired < 0) {
      errors.push('Deposit required must be ≥ 0.');
    }

    setValidationErrors(errors);
    return errors.length === 0;
  };

  const handleSave = async () => {
    if (!validateInvoice()) {
      setMobileView('edit');
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    await flushProfileSave();

    setIsSaving(true);
    setNotification(null);
    setCapAlert(null);
    setInvoiceNumberError(null);

    try {
      let linkedClientId = invoice.clientId;
      if (saveManualClient && !selectedClientId && invoice.clientName.trim()) {
        const nowIso = new Date().toISOString();
        const newClient: Client = {
          id: makeLocalId('client'),
          name: invoice.clientName,
          company: invoice.clientCompany,
          email: invoice.clientEmail || '',
          phone: invoice.clientPhone,
          taxId: invoice.clientTaxId,
          address: invoice.clientAddress,
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        try {
          const savedClient = await onSaveClient(newClient);
          setSaveManualClient(false);
          setSelectedClientId(savedClient.id);
          linkedClientId = savedClient.id;
        } catch (clientErr) {
          if (clientErr instanceof RepoError && clientErr.code === 'PLAN_LIMIT_REACHED') {
            setCapAlert({
              resource: 'clients',
              current: clientErr.meta?.current,
              limit: clientErr.meta?.limit,
              extraHint:
                'Uncheck "Save this client to client library" below to still save this invoice.',
            });
            return;
          }
          throw clientErr;
        }
      }

      const resolvedNetPayable = roundToCurrency(
        computedTotals.netPayable ?? computedTotals.grandTotal,
        currencyCode
      );
      const updatedInvoice: Invoice = {
        ...invoice,
        clientId: linkedClientId,
        currencyCode,
        currencySymbol,
        lineItems: invoice.lineItems.map((li) => ({
          ...li,
          unitPrice: roundToCurrency(li.unitPrice, currencyCode),
          discount: roundToCurrency(li.discount, currencyCode),
        })),
        invoiceDiscountValue:
          invoice.invoiceDiscountType === 'flat'
            ? roundToCurrency(invoice.invoiceDiscountValue, currencyCode)
            : invoice.invoiceDiscountValue,
        shippingFee: roundToCurrency(invoice.shippingFee, currencyCode),
        subtotal: computedTotals.subtotal,
        discountTotal: computedTotals.discountTotal,
        taxableSubtotal: computedTotals.taxableSubtotal,
        taxTotal: computedTotals.taxTotal,
        secondaryTaxTotal: computedTotals.secondaryTaxTotal ?? 0,
        withholdingTaxTotal: computedTotals.withholdingTaxTotal ?? 0,
        netPayable: resolvedNetPayable,
        grandTotal: computedTotals.grandTotal,
        amountPaid: invoice.status === 'Paid' ? resolvedNetPayable : invoice.amountPaid,
        balanceDue: computedTotals.balanceDue,
        updatedAt: new Date().toISOString(),
      };

      const saved = await onSaveInvoice(updatedInvoice);
      const nextAttachments = saved.attachments ?? attachments;
      setAttachments(nextAttachments);
      setInvoice({ ...saved, attachments: nextAttachments });
      setNotification({
        type: 'success',
        message: mode === 'cloud' ? t('msgSaveSuccessCloud') : t('msgSaveSuccess'),
      });
    } catch (err) {
      if (err instanceof RepoError) {
        if (err.code === 'PLAN_LIMIT_REACHED') {
          setCapAlert({
            resource: err.meta?.resource ?? 'invoices',
            current: err.meta?.current,
            limit: err.meta?.limit,
          });
        } else if (err.code === 'CONFLICT') {
          const msg = `Invoice #${invoice.invoiceNumber} already exists. Please use a different invoice number.`;
          setInvoiceNumberError(msg);
          setNotification({ type: 'error', message: msg });
        } else if (err.code === 'UNAUTHORIZED') {
          setNotification({
            type: 'error',
            message: err.userMessage,
            ctaHref: '/login?reason=session_expired',
            ctaLabel: t('btnSignIn'),
          });
        } else {
          const detailText =
            err.meta?.details && err.meta.details.length > 0
              ? `${err.userMessage} (${err.meta.details.join(' ')})`
              : err.userMessage;
          setNotification({ type: 'error', message: detailText });
        }
      } else {
        console.error('Save invoice error:', err);
        setNotification({ type: 'error', message: 'Failed to save invoice.' });
      }
    } finally {
      setIsSaving(false);
    }
  };

  const handleMarkAsPaid = async () => {
    if (!validateInvoice()) {
      setMobileView('edit');
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    await flushProfileSave();

    setIsSaving(true);
    setNotification(null);
    setCapAlert(null);
    setInvoiceNumberError(null);

    try {
      let linkedClientId = invoice.clientId;
      if (saveManualClient && !selectedClientId && invoice.clientName.trim()) {
        const nowIso = new Date().toISOString();
        const newClient: Client = {
          id: makeLocalId('client'),
          name: invoice.clientName,
          company: invoice.clientCompany,
          email: invoice.clientEmail || '',
          phone: invoice.clientPhone,
          taxId: invoice.clientTaxId,
          address: invoice.clientAddress,
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        try {
          const savedClient = await onSaveClient(newClient);
          setSaveManualClient(false);
          setSelectedClientId(savedClient.id);
          linkedClientId = savedClient.id;
        } catch (clientErr) {
          if (clientErr instanceof RepoError && clientErr.code === 'PLAN_LIMIT_REACHED') {
            setCapAlert({
              resource: 'clients',
              current: clientErr.meta?.current,
              limit: clientErr.meta?.limit,
              extraHint:
                'Uncheck "Save this client to client library" below to still mark this invoice as paid.',
            });
            return;
          }
          throw clientErr;
        }
      }

      const totals = calculateInvoiceTotals(
        invoice.lineItems,
        invoice.invoiceDiscountType,
        invoice.invoiceDiscountValue,
        invoice.taxRate,
        invoice.shippingFee,
        0,
        'Paid',
        currencyCode,
        {
          reverseCharge: Boolean(invoice.reverseCharge),
          smallBusinessExempt: Boolean(invoice.smallBusinessExempt),
          secondaryTaxRate: invoice.secondaryTaxRate ?? 0,
          taxInclusive: invoice.taxMode === 'inclusive',
          withholdingTaxRate: (invoice.withholdingRateBps ?? 0) / 100,
          ratePpm: invoice.taxRatePpm,
          lateFeeLineItemId: activeLateFeeLineItemId,
        }
      );

      const netPayable = roundToCurrency(totals.netPayable ?? totals.grandTotal, currencyCode);
      const updated: Invoice = {
        ...invoice,
        clientId: linkedClientId,
        currencyCode,
        currencySymbol,
        lineItems: invoice.lineItems.map((li) => ({
          ...li,
          unitPrice: roundToCurrency(li.unitPrice, currencyCode),
          discount: roundToCurrency(li.discount, currencyCode),
        })),
        invoiceDiscountValue:
          invoice.invoiceDiscountType === 'flat'
            ? roundToCurrency(invoice.invoiceDiscountValue, currencyCode)
            : invoice.invoiceDiscountValue,
        shippingFee: roundToCurrency(invoice.shippingFee, currencyCode),
        status: 'Paid' as InvoiceStatus,
        subtotal: totals.subtotal,
        discountTotal: totals.discountTotal,
        taxableSubtotal: totals.taxableSubtotal,
        taxTotal: totals.taxTotal,
        secondaryTaxTotal: totals.secondaryTaxTotal ?? 0,
        withholdingTaxTotal: totals.withholdingTaxTotal ?? 0,
        netPayable,
        grandTotal: totals.grandTotal,
        amountPaid: netPayable,
        balanceDue: 0,
        updatedAt: new Date().toISOString(),
      };

      // Sync latest pending edits upward before saving status transition
      onChangeInvoice?.(updated);
      const saved = await onSaveInvoice(updated);
      knownInvoiceNumbersRef.current.add(saved.invoiceNumber);
      const nextAttachments = saved.attachments ?? attachments;
      setAttachments(nextAttachments);
      setInvoice({ ...saved, attachments: nextAttachments });
      setNotification({ type: 'success', message: 'Invoice marked as Paid!' });
    } catch (err) {
      if (err instanceof RepoError) {
        if (err.code === 'PLAN_LIMIT_REACHED') {
          setCapAlert({
            resource: err.meta?.resource ?? 'invoices',
            current: err.meta?.current,
            limit: err.meta?.limit,
          });
        } else if (err.code === 'CONFLICT') {
          const msg = `Invoice #${invoice.invoiceNumber} already exists. Please use a different invoice number.`;
          setInvoiceNumberError(msg);
          setNotification({ type: 'error', message: msg });
        } else if (err.code === 'UNAUTHORIZED') {
          setNotification({
            type: 'error',
            message: err.userMessage,
            ctaHref: '/login?reason=session_expired',
            ctaLabel: t('btnSignIn'),
          });
        } else {
          const detailText =
            err.meta?.details && err.meta.details.length > 0
              ? `${err.userMessage} (${err.meta.details.join(' ')})`
              : err.userMessage;
          setNotification({ type: 'error', message: detailText });
        }
      } else {
        setNotification({ type: 'error', message: 'Failed to update invoice status.' });
      }
    } finally {
      setIsSaving(false);
    }
  };

  const handleDuplicateInvoice = async () => {
    await flushProfileSave();

    const totals = calculateInvoiceTotals(
      invoice.lineItems,
      invoice.invoiceDiscountType,
      invoice.invoiceDiscountValue,
      invoice.taxRate,
      invoice.shippingFee,
      0,
      'Draft',
      currencyCode,
      {
        reverseCharge: Boolean(invoice.reverseCharge),
        smallBusinessExempt: Boolean(invoice.smallBusinessExempt),
        secondaryTaxRate: invoice.secondaryTaxRate ?? 0,
        taxInclusive: invoice.taxMode === 'inclusive',
        withholdingTaxRate: (invoice.withholdingRateBps ?? 0) / 100,
        ratePpm: invoice.taxRatePpm,
      }
    );

    const existingNumbers = new Set<string>(knownInvoiceNumbersRef.current);
    if (invoice.invoiceNumber.trim()) {
      existingNumbers.add(invoice.invoiceNumber.trim());
    }

    if (mode === 'guest') {
      try {
        const localInvoices = await getAllInvoices();
        for (const inv of localInvoices) {
          if (inv.invoiceNumber) existingNumbers.add(inv.invoiceNumber);
        }
      } catch {
        /* ignore IndexedDB lookup failure */
      }
    }

    const dupNetPayable = totals.netPayable ?? totals.grandTotal;
    const buildDuplicate = (dupNum: string): Invoice => ({
      ...invoice,
      id: `inv-${Date.now()}`,
      publicToken: undefined,
      sentAt: null,
      lastViewedAt: null,
      estimateApprovedAt: null,
      estimateApprovedBy: null,
      estimateSignatureType: null,
      estimateSignatureData: null,
      estimateSignerTitle: null,
      estimateSignerEmail: null,
      attachments: [],
      convertedFromId: null,
      invoiceNumber: dupNum,
      date: sanitizeISODate(invoice.date, localToday()) || localToday(),
      dueDate: sanitizeISODate(invoice.dueDate, ''),
      serviceDate: invoice.serviceDate ? sanitizeISODate(invoice.serviceDate, '') : '',
      currencyCode,
      currencySymbol,
      status: 'Draft',
      amountPaid: 0,
      subtotal: totals.subtotal,
      discountTotal: totals.discountTotal,
      taxableSubtotal: totals.taxableSubtotal,
      taxTotal: totals.taxTotal,
      secondaryTaxTotal: totals.secondaryTaxTotal ?? 0,
      withholdingTaxTotal: totals.withholdingTaxTotal ?? 0,
      netPayable: dupNetPayable,
      grandTotal: totals.grandTotal,
      balanceDue: dupNetPayable,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });

    setIsSaving(true);
    setCapAlert(null);
    setInvoiceNumberError(null);
    try {
      let dupNum = generateSequentialCopyNumber(invoice.invoiceNumber, existingNumbers);
      let saved: Invoice;
      try {
        saved = await onSaveInvoice(buildDuplicate(dupNum));
      } catch (firstErr) {
        if (firstErr instanceof RepoError && firstErr.code === 'CONFLICT' && mode === 'cloud') {
          existingNumbers.add(dupNum);
          try {
            const res = await fetch('/api/v1/invoices', {
              cache: 'no-store',
              credentials: 'same-origin',
            });
            if (res.ok) {
              const payload = (await res.json()) as { invoices?: Array<{ invoiceNumber?: string }> };
              for (const row of payload.invoices ?? []) {
                if (row.invoiceNumber) {
                  existingNumbers.add(row.invoiceNumber);
                  knownInvoiceNumbersRef.current.add(row.invoiceNumber);
                }
              }
            }
          } catch {
            /* fall back to next sequential index */
          }
          dupNum = generateSequentialCopyNumber(invoice.invoiceNumber, existingNumbers);
          saved = await onSaveInvoice(buildDuplicate(dupNum));
        } else {
          throw firstErr;
        }
      }
      knownInvoiceNumbersRef.current.add(saved.invoiceNumber);
      setAttachments([]);
      setAttachmentError(null);
      setInvoice({ ...saved, attachments: [] });
      setNotification({ type: 'success', message: `Duplicated invoice draft #${saved.invoiceNumber}!` });
    } catch (err) {
      if (err instanceof RepoError && err.code === 'PLAN_LIMIT_REACHED') {
        setCapAlert({
          resource: 'invoices',
          current: err.meta?.current,
          limit: err.meta?.limit,
        });
      } else if (err instanceof RepoError) {
        setNotification({ type: 'error', message: err.userMessage });
      } else {
        console.error('Duplicate invoice error:', err);
        setNotification({ type: 'error', message: 'Failed to save duplicated invoice.' });
      }
    } finally {
      setIsSaving(false);
    }
  };

  const handleDirectPdfExport = async () => {
    if (isReadOnlyViewer) {
      setIsDownloadingPdf(true);
      setNotification(null);
      try {
        const result = await downloadSavedInvoicePdf(invoice.id, invoice.invoiceNumber);
        onQuotaUpdated?.(result.quota);
        setNotification({ type: 'success', message: t('msgPdfSuccess') });
      } catch (err) {
        if (err instanceof PdfDownloadError) {
          if (err.quota) onQuotaUpdated?.(err.quota);
          setNotification({ type: 'error', message: err.userMessage });
        } else {
          console.error('Saved PDF export failed:', err);
          setNotification({
            type: 'error',
            message: 'Failed to export saved PDF. Please check your connection and try again.',
          });
        }
      } finally {
        setIsDownloadingPdf(false);
      }
      return;
    }

    if (!validateInvoice()) {
      setMobileView('edit');
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    await flushProfileSave();
    setIsDownloadingPdf(true);
    setNotification(null);

    try {
      const token = mode === 'guest' ? await turnstile.getToken() : undefined;
      const resolvedNetPayable = roundToCurrency(
        computedTotals.netPayable ?? computedTotals.grandTotal,
        currencyCode
      );
      const result = await downloadInvoicePdf({
        invoice: {
          ...invoice,
          ...computedTotals,
          amountPaid: invoice.status === 'Paid' ? resolvedNetPayable : invoice.amountPaid,
          currencyCode,
          currencySymbol,
        },
        profile: localProfile,
        turnstileToken: token,
        mode,
      });
      trackPdfGenerated({
        plan: planInfo.effectivePlan,
        mode,
        currency: currencyCode,
      });
      onQuotaUpdated?.(result.quota);
      if (isGuestOrFree) {
        setShowPostPdfCard(true);
        setNotification(null);
      } else {
        setNotification({ type: 'success', message: t('msgPdfSuccess') });
      }
    } catch (err) {
      if (err instanceof PdfDownloadError) {
        if (err.quota) onQuotaUpdated?.(err.quota);
        setNotification({
          type: 'error',
          message: err.userMessage,
          ctaHref: err.code === 'quota' && mode === 'guest' ? '/sign-up?reason=guest_limit' : undefined,
          ctaLabel: err.code === 'quota' && mode === 'guest' ? t('quotaGuestCta') : undefined,
        });
      } else {
        console.error('PDF export failed:', err);
        setNotification({
          type: 'error',
          message: 'Failed to export PDF. Please check your connection and try again.',
        });
      }
    } finally {
      if (mode === 'guest') turnstile.reset();
      setIsDownloadingPdf(false);
    }
  };

  const ensureSavedForSend = async (): Promise<Invoice | null> => {
    try {
      const resolvedNetPayable = roundToCurrency(
        computedTotals.netPayable ?? computedTotals.grandTotal,
        currencyCode
      );
      const updatedInvoice: Invoice = {
        ...invoice,
        currencyCode,
        currencySymbol,
        subtotal: computedTotals.subtotal,
        discountTotal: computedTotals.discountTotal,
        taxableSubtotal: computedTotals.taxableSubtotal,
        taxTotal: computedTotals.taxTotal,
        secondaryTaxTotal: computedTotals.secondaryTaxTotal ?? 0,
        withholdingTaxTotal: computedTotals.withholdingTaxTotal ?? 0,
        netPayable: resolvedNetPayable,
        grandTotal: computedTotals.grandTotal,
        amountPaid: invoice.status === 'Paid' ? resolvedNetPayable : invoice.amountPaid,
        balanceDue: computedTotals.balanceDue,
        updatedAt: new Date().toISOString(),
      };
      const saved = await onSaveInvoice(updatedInvoice);
      setInvoice(saved);
      return saved;
    } catch (err) {
      if (err instanceof RepoError) {
        if (err.code === 'PLAN_LIMIT_REACHED') {
          setCapAlert({
            resource: err.meta?.resource ?? 'invoices',
            current: err.meta?.current,
            limit: err.meta?.limit,
          });
          setNotification({ type: 'error', message: err.userMessage });
        } else if (err.code === 'CONFLICT') {
          const msg = `Invoice #${invoice.invoiceNumber} already exists. Please use a different invoice number.`;
          setInvoiceNumberError(msg);
          setNotification({ type: 'error', message: msg });
        } else if (err.code === 'UNAUTHORIZED') {
          setNotification({
            type: 'error',
            message: err.userMessage,
            ctaHref: '/login?reason=session_expired',
            ctaLabel: t('btnSignIn'),
          });
        } else {
          const detailText =
            err.meta?.details && err.meta.details.length > 0
              ? `${err.userMessage} (${err.meta.details.join(' ')})`
              : err.userMessage;
          setNotification({ type: 'error', message: detailText });
        }
      } else {
        const msg =
          err instanceof Error && err.message
            ? err.message
            : 'Failed to save invoice before sending.';
        setNotification({ type: 'error', message: msg });
      }
      setShowSendModal(false);
      return null;
    }
  };

  const refreshSavedCloudInvoice = async (invoiceId: string) => {
    try {
      const res = await fetch(`/api/v1/invoices/${encodeURIComponent(invoiceId)}`, {
        cache: 'no-store',
        credentials: 'same-origin',
      });
      if (res.ok) {
        const data = (await res.json()) as { invoice?: Invoice };
        if (data.invoice) {
          setInvoice(data.invoice);
        }
      }
    } catch {
      /* non-fatal refresh error */
    }
  };

  const handleConvertEstimate = async () => {
    if (!isSavedCloudInvoice || isConvertingEstimate) return;
    setIsConvertingEstimate(true);
    setNotification(null);
    setCapAlert(null);
    try {
      const res = await fetch(`/api/v1/invoices/${encodeURIComponent(invoice.id)}/convert`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({}),
      });
      const data = (await res.json().catch(() => ({}))) as {
        invoice?: Invoice;
        message?: string;
        meta?: { current?: number; limit?: number };
      };
      if (!res.ok) {
        if (res.status === 403 && data.meta?.limit !== undefined) {
          setCapAlert({
            resource: 'invoices',
            current: data.meta.current,
            limit: data.meta.limit,
          });
          return;
        }
        throw new Error(data.message || 'Could not convert to invoice.');
      }
      if (data.invoice) {
        setAttachments(data.invoice.attachments ?? []);
        setAttachmentError(null);
        setInvoice(data.invoice);
        setNotification({
          type: 'success',
          message: `Converted to invoice #${data.invoice.invoiceNumber}!`,
        });
      }
    } catch (err) {
      setNotification({
        type: 'error',
        message: err instanceof Error ? err.message : 'Failed to convert to invoice.',
      });
    } finally {
      setIsConvertingEstimate(false);
    }
  };

  const handleUploadAttachment = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !isSavedCloudInvoice || isReadOnlyViewer || isVoidedOrCancelled) return;

    setAttachmentError(null);
    if (attachments.length >= MAX_ATTACHMENTS_PER_INVOICE) {
      setAttachmentError(`Maximum of ${MAX_ATTACHMENTS_PER_INVOICE} attachments per invoice reached.`);
      return;
    }
    if (file.size > MAX_ATTACHMENT_BYTES) {
      setAttachmentError('Attachment file must be 5 MB or smaller.');
      return;
    }

    setAttachmentUploading(true);
    try {
      const formData = new FormData();
      formData.append('file', file);
      const res = await fetch(
        `/api/v1/invoices/${encodeURIComponent(invoice.id)}/attachments`,
        {
          method: 'POST',
          credentials: 'same-origin',
          body: formData,
        }
      );
      const data = (await res.json().catch(() => ({}))) as {
        attachment?: InvoiceAttachment;
        message?: string;
      };
      if (!res.ok || !data.attachment) {
        throw new Error(data.message || 'Failed to upload attachment.');
      }
      const next = [...attachments.filter((a) => a.id !== data.attachment!.id), data.attachment];
      setAttachments(next);
      setInvoice((prev) => ({ ...prev, attachments: next }));
    } catch (err) {
      setAttachmentError(
        err instanceof Error ? err.message : 'Failed to upload attachment.'
      );
    } finally {
      setAttachmentUploading(false);
    }
  };

  const handleDeleteAttachment = async (attachmentId: string) => {
    if (!isSavedCloudInvoice || isReadOnlyViewer || isVoidedOrCancelled) return;
    setAttachmentError(null);
    setAttachmentDeletingId(attachmentId);
    try {
      const res = await fetch(
        `/api/v1/invoices/${encodeURIComponent(invoice.id)}/attachments/${encodeURIComponent(attachmentId)}`,
        {
          method: 'DELETE',
          credentials: 'same-origin',
        }
      );
      const data = (await res.json().catch(() => ({}))) as { message?: string };
      if (!res.ok) {
        throw new Error(data.message || 'Failed to delete attachment.');
      }
      const next = attachments.filter((a) => a.id !== attachmentId);
      setAttachments(next);
      setInvoice((prev) => ({ ...prev, attachments: next }));
    } catch (err) {
      setAttachmentError(
        err instanceof Error ? err.message : 'Failed to delete attachment.'
      );
    } finally {
      setAttachmentDeletingId(null);
    }
  };

  const isUsingSampleBusiness = localProfile.name.trim() === DEFAULT_BUSINESS_PROFILE.name;
  const activeDocType: DocumentType = invoice.documentType || 'invoice';
  const isSecondaryTaxOpen =
    showSecondaryTax ||
    Boolean(invoice.secondaryTaxLabel?.trim()) ||
    (invoice.secondaryTaxRate ?? 0) > 0;
  const isTaxExempt = Boolean(invoice.reverseCharge || invoice.smallBusinessExempt);
  const secondaryTaxActive = !isTaxExempt && (invoice.secondaryTaxRate ?? 0) > 0;
  const xRechnungAllowed = canExportXRechnung(invoice);

  return (
    <div className="space-y-2.5 sm:space-y-3.5 pb-6 lg:pb-0 font-sans">
      {/* Volt Ledger Studio Action Toolbar */}
      <div className="no-print bg-[#112A1F] text-white border border-[rgba(203,224,210,0.16)] rounded-2xl px-3 py-2 sm:px-5 sm:py-2.5 shadow-[0_10px_28px_rgba(11,31,22,0.18)]">
        <div
          ref={setToolbarEl}
          onScroll={toolbarFade.onScroll}
          data-fade-left={toolbarFade.fadeLeft ? 'true' : 'false'}
          data-fade-right={toolbarFade.fadeRight ? 'true' : 'false'}
          style={toolbarFade.maskStyle}
          className="flex flex-col xl:flex-row xl:items-center justify-between gap-2 xl:gap-3"
        >
          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2.5 min-w-0">
            <h1 className="font-display text-sm sm:text-base font-bold text-white tracking-[-0.02em] shrink-0 whitespace-nowrap">
              {t('tabNewInvoice')}
            </h1>
            <span className="shrink-0 sm:min-w-0 truncate text-xs font-mono font-semibold text-[#9FE870] bg-[rgba(159,232,112,0.12)] border border-[rgba(159,232,112,0.3)] px-2.5 py-0.5 rounded-md tabular-nums whitespace-nowrap">
              #{invoice.invoiceNumber || 'INV-0001'}
            </span>
            <span className="inline-flex items-center gap-1.5 shrink-0 whitespace-nowrap">
              <span
                className="shrink-0 px-2 py-0.5 text-[10.5px] font-mono font-semibold bg-white/10 text-[#CBE0D2] border border-[rgba(203,224,210,0.2)] rounded-full whitespace-nowrap"
              >
                {invoice.status}
              </span>
              <span className="hidden lg:inline-flex items-center text-xs text-[#8EB29C] shrink-0">·</span>
              <span className="hidden lg:inline-flex items-center text-xs font-mono font-bold text-white tabular-nums shrink-0 whitespace-nowrap">
                {formatCurrency(computedTotals.grandTotal, currencyCode, currencySymbol)}
              </span>
            </span>
          </div>

          {/* Action Hierarchy: Ghost Utilities -> Secondary Actions -> Volt-Lime Primary PDF CTA */}
          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 xl:flex-nowrap xl:justify-end">
          {showTourCue && onStartTour && (
            <div className="shrink-0 inline-flex items-center rounded-full border border-[rgba(159,232,112,0.45)] bg-[#1B3E2E] text-white overflow-hidden">
              <button
                type="button"
                onClick={onStartTour}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 sm:py-1.5 text-xs font-semibold hover:bg-[#224C39] transition-colors cursor-pointer whitespace-nowrap"
                title="Take a quick 30-second interactive walkthrough"
              >
                <Compass className="w-3.5 h-3.5 text-[#9FE870] shrink-0" aria-hidden="true" />
                <span>{t('btnTakeTour')}</span>
              </button>
              {onDismissTourCue && (
                <button
                  type="button"
                  onClick={onDismissTourCue}
                  aria-label="Dismiss tour suggestion"
                  className="px-1.5 py-1.5 text-[#CBE0D2] hover:bg-[#224C39] hover:text-white border-l border-[rgba(203,224,210,0.2)] transition-colors cursor-pointer"
                >
                  <X className="w-3 h-3" aria-hidden="true" />
                </button>
              )}
            </div>
          )}

          {!isReadOnlyViewer && (
            <>
              <button
                type="button"
                onClick={onNewInvoice}
                className="shrink-0 inline-flex items-center gap-1 px-2 sm:px-2.5 py-1.5 text-xs font-medium text-[#CBE0D2] hover:text-white hover:bg-white/10 rounded-full transition-colors cursor-pointer whitespace-nowrap"
                title="Start new invoice"
              >
                <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                <span>{t('btnReset')}</span>
              </button>

              <button
                type="button"
                onClick={() => void handleDuplicateInvoice()}
                disabled={isSaving}
                className="shrink-0 inline-flex items-center gap-1 px-2 sm:px-2.5 py-1.5 text-xs font-medium text-[#CBE0D2] hover:text-white hover:bg-white/10 rounded-full transition-colors disabled:opacity-50 cursor-pointer whitespace-nowrap"
                title="Duplicate invoice"
              >
                <Copy className="w-3.5 h-3.5 shrink-0" />
                <span>{t('btnDuplicate')}</span>
              </button>

              <div className="hidden sm:block h-5 w-px bg-white/15 mx-0.5 shrink-0" aria-hidden="true" />

              {canMarkPaid && invoice.status !== 'Paid' && (
                <button
                  type="button"
                  onClick={() => void handleMarkAsPaid()}
                  disabled={isSaving}
                  className="shrink-0 inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 text-xs font-semibold text-[#9FE870] bg-[rgba(159,232,112,0.12)] hover:bg-[rgba(159,232,112,0.2)] border border-[rgba(159,232,112,0.3)] rounded-full transition-colors disabled:opacity-50 cursor-pointer whitespace-nowrap"
                >
                  <CheckCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>{t('btnMarkPaid')}</span>
                </button>
              )}

              <button
                type="button"
                data-tour="send-invoice"
                onClick={() => {
                  void flushProfileSave();
                  setShowSendModal(true);
                }}
                className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-full border border-[rgba(203,224,210,0.3)] bg-transparent hover:bg-white/10 text-white transition-colors cursor-pointer whitespace-nowrap"
                title={
                  isSendLocked
                    ? 'Send via Email, WhatsApp or Hosted Link (Pro feature)'
                    : 'Send via Email, WhatsApp or Hosted Link'
                }
              >
                <Send className="w-3.5 h-3.5 shrink-0 text-[#9FE870]" />
                <span>{t('btnSend')}</span>
                {isSendLocked && (
                  <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-[#9FE870]/20 text-[#9FE870] border border-[#9FE870]/40 text-[9px] font-mono font-bold uppercase tracking-wide leading-none">
                    <Lock className="w-2.5 h-2.5" aria-hidden="true" />
                    <span>Pro</span>
                  </span>
                )}
              </button>

              {canSaveCurrentInvoice && (
                <button
                  type="button"
                  onClick={handleSave}
                  disabled={isSaving}
                  className="shrink-0 inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-white/10 hover:bg-white/15 border border-[rgba(203,224,210,0.28)] rounded-full transition-colors disabled:opacity-50 cursor-pointer whitespace-nowrap"
                >
                  <Save className="w-3.5 h-3.5 shrink-0" />
                  <span>{isSaving ? t('btnSaving') : t('btnSaveInvoice')}</span>
                </button>
              )}
            </>
          )}

            <button
              type="button"
              data-tour="download-pdf-desktop"
              onClick={handleDirectPdfExport}
              disabled={isDownloadingPdf}
              className="hidden lg:inline-flex shrink-0 items-center gap-1.5 px-4 py-2 text-xs font-bold text-[#0B1F16] bg-[#9FE870] hover:bg-[#B1F087] rounded-full transition-colors disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5 shrink-0 stroke-[2.25]" />
              <span>{isDownloadingPdf ? t('btnGeneratingPdf') : t('btnDownloadPdf')}</span>
            </button>
          </div>
        </div>
        {isGuestMode && (
          <p className="hidden lg:block text-right font-mono text-[10px] leading-none text-[#8EB29C] mt-1.5">
            <span className="sm:hidden">Guest PDF has watermark · Free account is clean</span>
            <span className="hidden sm:inline">Guest PDF includes small watermark · Free account removes it</span>
          </p>
        )}
      </div>

      {/* Cloud AR Actions Bar (Payments & Credits, Convert Estimate, Make Recurring) */}
      {isSavedCloudInvoice && (
        <div className="no-print bg-white border border-slate-200 rounded-xl px-4 py-2.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
            <span className="font-semibold text-slate-800">Receivables &amp; Actions</span>
            {invoice.estimateApprovedAt && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-semibold">
                <CheckCircle className="w-3 h-3" aria-hidden="true" />
                <span>
                  Approved{invoice.estimateApprovedBy ? ` by ${invoice.estimateApprovedBy}` : ''}
                </span>
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowPaymentsDrawer(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-800 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
            >
              <Banknote className="w-3.5 h-3.5 text-emerald-700 shrink-0" aria-hidden="true" />
              <span>Payments &amp; Credits</span>
            </button>

            {canConvertEstimate &&
              activeDocType !== 'receipt' &&
              invoice.status !== 'Cancelled' &&
              !invoice.voidedAt && (
              <button
                type="button"
                onClick={() => setShowChangeOrderModal(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#112A1F] bg-[#EFF5F0] hover:bg-[#DCE9DF] border border-[#D4DFD7] rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                title="Add Change Order without altering original quote or prior draws"
              >
                <FilePlus2 className="w-3.5 h-3.5 text-[#1A6E35] shrink-0" aria-hidden="true" />
                <span>Add Change Order</span>
              </button>
            )}

            {canConvertEstimate &&
              (activeDocType === 'quote' || activeDocType === 'estimate') &&
              invoice.status !== 'Cancelled' &&
              !invoice.voidedAt && (
                <button
                  type="button"
                  disabled={isConvertingEstimate}
                  onClick={() => void handleConvertEstimate()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-sky-900 bg-sky-50 hover:bg-sky-100 border border-sky-200 rounded-lg transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
                >
                  <ArrowRightLeft className="w-3.5 h-3.5 text-sky-700 shrink-0" aria-hidden="true" />
                  <span>{isConvertingEstimate ? 'Converting...' : 'Convert to Invoice'}</span>
                </button>
              )}

            {canScheduleRecurring &&
              activeDocType !== 'quote' &&
              activeDocType !== 'estimate' &&
              invoice.status !== 'Cancelled' &&
              !invoice.voidedAt && (
                <button
                  type="button"
                  onClick={() => setShowRecurringModal(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-emerald-900 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                >
                  <CalendarClock className="w-3.5 h-3.5 text-emerald-700 shrink-0" aria-hidden="true" />
                  <span>Make Recurring</span>
                </button>
              )}
          </div>
        </div>
      )}

      {/* Plan-aware PDF allowance & trial banner — always visible so remaining daily/monthly PDFs are never hidden */}
      <QuotaBanner
        quotaState={quotaState}
        mode={mode}
        orgId={planInfo.orgId}
        hasLocalData={hasLocalData}
        onOpenPrivacyModal={onOpenPrivacyModal}
      />

      {/* Desktop Post-PDF Download Celebration & Next-Step Card (Guest & Free only); mobile renders in-view toast above sticky action bar */}
      {showPostPdfCard && isGuestOrFree && (
        <div
          role="status"
          className="no-print hidden lg:flex relative rounded-xl border border-emerald-300 bg-gradient-to-r from-emerald-50/90 via-white to-emerald-50/50 px-4 py-3.5 shadow-[0_2px_8px_rgba(4,120,87,0.08)] items-center justify-between gap-3"
        >
          <div className="flex items-start gap-3 min-w-0">
            <span className="w-8 h-8 rounded-lg bg-emerald-100 border border-emerald-200 text-emerald-700 inline-flex items-center justify-center shrink-0 mt-0.5">
              <CheckCircle className="w-4 h-4" aria-hidden="true" />
            </span>
            <div className="min-w-0 space-y-1">
              {isGuestMode ? (
                <>
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-[13px] text-slate-800 leading-snug">
                      <strong className="font-bold text-emerald-950">Invoice downloaded!</strong> Ready to remove
                      the watermark, add your logo &amp; send straight via Email or WhatsApp?
                    </p>
                    {quotaState?.quota && (
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold tabular-nums border whitespace-nowrap ${
                          quotaState.quota.remaining <= 0
                            ? 'bg-amber-100 text-amber-950 border-amber-300'
                            : 'bg-emerald-100 text-emerald-900 border-emerald-200'
                        }`}
                      >
                        {quotaState.quota.remaining} of {quotaState.quota.limit} PDFs left today
                      </span>
                    )}
                  </div>
                  {hasLocalData && (
                    <p className="text-[11px] font-medium text-emerald-800 inline-flex items-center gap-1">
                      <Sparkles className="w-3 h-3 shrink-0 text-emerald-700" aria-hidden="true" />
                      <span>7-day free Pro trial available anytime on Pricing — import your drafts free.</span>
                    </p>
                  )}
                </>
              ) : (
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-[13px] text-slate-800 leading-snug">
                    <strong className="font-bold text-emerald-950">Clean PDF downloaded!</strong> Add your custom
                    logo on exports, send via Email &amp; WhatsApp, and track when clients view your invoice.
                  </p>
                  {quotaState?.quota && (
                    <span
                      className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold tabular-nums border whitespace-nowrap ${
                        quotaState.quota.remaining <= 2
                          ? 'bg-amber-100 text-amber-950 border-amber-300'
                          : 'bg-emerald-100 text-emerald-900 border-emerald-200'
                      }`}
                    >
                      {quotaState.quota.remaining} of {quotaState.quota.limit} PDFs left this month
                    </span>
                  )}
                </div>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {isGuestMode ? (
              <>
                <Link
                  href="/sign-up?reason=post_pdf"
                  onClick={() => flushDraftInvoice()}
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg shadow-xs transition-colors whitespace-nowrap"
                >
                  <span>Create Free Account (10 clean PDFs/mo)</span>
                </Link>
                <Link
                  href="/pricing"
                  onClick={() => flushDraftInvoice()}
                  className="inline-flex items-center justify-center gap-1 px-3 py-2 text-xs font-semibold text-slate-800 bg-white hover:bg-slate-50 border border-slate-300 rounded-lg transition-colors whitespace-nowrap"
                >
                  <span>
                    {activePromo
                      ? `See Pro (${proMonthlyLabel}/mo · ${proYearlyMonthlyLabel}/mo yearly · ${activePromo.code})`
                      : 'See Pro ($15/mo · $12/mo yearly)'}
                  </span>
                  <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                </Link>
              </>
            ) : (
              <Link
                href="/pricing"
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg shadow-xs transition-colors whitespace-nowrap"
              >
                <span>
                  {activePromo
                    ? `Upgrade to Pro (${proMonthlyLabel}/mo · ${proYearlyMonthlyLabel}/mo yearly · ${activePromo.code})`
                    : 'Upgrade to Pro ($15/mo · $12/mo yearly)'}
                </span>
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </Link>
            )}
            <button
              type="button"
              onClick={() => setShowPostPdfCard(false)}
              aria-label="Dismiss post-download notice"
              className="text-slate-500 hover:text-slate-900 hover:bg-emerald-100/70 min-w-[28px] min-h-[28px] inline-flex items-center justify-center rounded-lg transition-colors cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Free cloud cap alert */}
      {capAlert && (
        <CloudCapAlert
          resource={capAlert.resource}
          current={capAlert.current}
          limit={capAlert.limit}
          extraHint={capAlert.extraHint}
          onDismiss={() => setCapAlert(null)}
        />
      )}

      {/* Notifications & Validation Alerts */}
      {notification && (
        <div
          role="status"
          className={`no-print px-4 py-3 rounded-xl border text-xs flex flex-wrap items-center justify-between gap-2 ${
            notification.type === 'success'
              ? 'bg-emerald-50 text-emerald-950 border-emerald-200'
              : 'bg-rose-50 text-rose-950 border-rose-200'
          }`}
        >
          <div className="flex items-center gap-2">
            {notification.type === 'success' ? (
              <CheckCircle className="w-4 h-4 text-emerald-700 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            )}
            <span>{notification.message}</span>
            {notification.ctaHref && notification.ctaLabel && (
              <Link
                href={notification.ctaHref}
                onClick={() => flushDraftInvoice()}
                className="ml-1 inline-flex items-center px-3 py-1 text-[11px] font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors"
              >
                {notification.ctaLabel}
              </Link>
            )}
          </div>
          <button
            type="button"
            onClick={() => setNotification(null)}
            aria-label="Dismiss notification"
            className="text-slate-500 hover:text-slate-800 min-w-[28px] min-h-[28px] inline-flex items-center justify-center rounded-lg cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {validationErrors.length > 0 && (
        <div
          role="alert"
          className="no-print p-4 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-950 space-y-1.5"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-semibold">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
              <span>Please fix the following before continuing:</span>
            </div>
            <button
              type="button"
              onClick={() => setValidationErrors([])}
              aria-label="Dismiss validation errors"
              className="text-rose-700 hover:text-rose-950 hover:bg-rose-100 min-w-[28px] min-h-[28px] inline-flex items-center justify-center rounded-lg cursor-pointer"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
          <ul className="list-disc list-inside space-y-0.5 pl-1 text-rose-800">
            {validationErrors.map((err, i) => (
              <li key={i}>{err}</li>
            ))}
          </ul>
        </div>
      )}

      {/* Main Split-Pane Grid: Form Editor (Left) & Drafting-Desk Live Preview (Right) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 sm:gap-6 xl:gap-8 items-start">
        {/* Editor Form Panel */}
        <div
          className={`no-print lg:col-span-6 space-y-4 sm:space-y-5 ${
            mobileView === 'edit' ? 'block' : 'hidden lg:block'
          }`}
        >
          <fieldset
            disabled={isReadOnlyViewer}
            className="space-y-4 sm:space-y-5 min-w-0 border-0 p-0 m-0 disabled:opacity-95"
          >
          {/* From — Your Business (Inline Letterhead Editor) */}
          <section
            data-tour="business-profile"
            className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className="w-6 h-6 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 inline-flex items-center justify-center shrink-0">
                  <Building2 className="w-3.5 h-3.5" />
                </span>
                <h2 className="text-sm font-bold text-slate-900 truncate">
                  {t('secYourBusiness')}
                </h2>
                {isUsingSampleBusiness && canEditProfile && (
                  <span className="px-1.5 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-amber-800 text-[10px] font-semibold whitespace-nowrap">
                    Sample
                  </span>
                )}
                {profileSaveStatus === 'saving' && (
                  <span className="text-[11px] text-slate-400 font-medium">Saving...</span>
                )}
                {profileSaveStatus === 'saved' && (
                  <span className="text-[11px] text-emerald-700 font-medium">Saved</span>
                )}
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {onOpenSettings && canEditProfile ? (
                  <button
                    type="button"
                    onClick={() => {
                      void flushProfileSave();
                      onOpenSettings();
                    }}
                    title={profileLogoSrc ? 'Manage business logo & brand color in Settings' : 'Add business logo & brand color in Settings'}
                    className={`inline-flex items-center gap-1.5 px-2 py-1 text-[11px] font-semibold text-emerald-700 hover:text-emerald-900 rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                      profileLogoSrc
                        ? 'bg-emerald-50/70 hover:bg-emerald-50 border border-emerald-200/80'
                        : 'bg-emerald-50/60 hover:bg-emerald-50 border border-dashed border-emerald-300'
                    }`}
                  >
                    {profileLogoSrc ? (
                      <>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={profileLogoSrc}
                          alt={`${localProfile.name || 'Business'} logo`}
                          className="h-4 w-auto max-w-[32px] object-contain rounded-[2px] shrink-0"
                        />
                        <span>Logo &amp; Color</span>
                      </>
                    ) : (
                      <>
                        <ImagePlus className="w-3 h-3 shrink-0" aria-hidden="true" />
                        <span>+ Add Logo &amp; Color</span>
                      </>
                    )}
                    <ArrowRight className="w-3 h-3 shrink-0" aria-hidden="true" />
                  </button>
                ) : profileLogoSrc ? (
                  <span className="inline-flex items-center justify-center h-6 px-1.5 rounded-md border border-slate-200 bg-slate-50 shrink-0">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={profileLogoSrc}
                      alt={`${localProfile.name || 'Business'} logo`}
                      className="h-4 w-auto max-w-[32px] object-contain"
                    />
                  </span>
                ) : null}

                {canEditProfile && (
                  <button
                    type="button"
                    onClick={() => setIsFromExpanded((prev) => !prev)}
                    aria-expanded={isFromExpanded}
                    className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-md transition-colors cursor-pointer"
                  >
                    <span>{isFromExpanded ? 'Hide' : t('btnEdit')}</span>
                    {isFromExpanded ? (
                      <ChevronUp className="w-3.5 h-3.5" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5" />
                    )}
                  </button>
                )}
              </div>
            </div>

            {!isFromExpanded ? (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 text-xs text-slate-600">
                <div className="min-w-0 truncate">
                  <span className="font-semibold text-slate-900">
                    {localProfile.name || 'Your Business'}
                  </span>
                  {localProfile.ownerName ? (
                    <span className="text-slate-500"> · {localProfile.ownerName}</span>
                  ) : null}
                  {localProfile.email ? (
                    <span className="text-slate-500"> · {localProfile.email}</span>
                  ) : null}
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs pt-3 border-t border-slate-100">
                <div>
                  <label htmlFor="builder-business-name" className={LABEL_CLS}>
                    {t('lblBusinessName')}
                  </label>
                  <input
                    id="builder-business-name"
                    name="businessName"
                    type="text"
                    autoComplete="organization"
                    value={localProfile.name}
                    onChange={(e) => handleInlineProfileChange('name', e.target.value)}
                    onFocus={(e) => {
                      if (e.target.value === DEFAULT_BUSINESS_PROFILE.name) e.target.select();
                    }}
                    onBlur={() => void flushProfileSave()}
                    placeholder="e.g. Studio Lin Design LLC"
                    className={INPUT_CLS}
                  />
                </div>

                <div>
                  <label htmlFor="builder-business-owner" className={LABEL_CLS}>
                    {t('lblOwnerName')}
                  </label>
                  <input
                    id="builder-business-owner"
                    name="businessOwnerName"
                    type="text"
                    autoComplete="name"
                    value={localProfile.ownerName}
                    onChange={(e) => handleInlineProfileChange('ownerName', e.target.value)}
                    onFocus={(e) => {
                      if (e.target.value === DEFAULT_BUSINESS_PROFILE.ownerName) e.target.select();
                    }}
                    onBlur={() => void flushProfileSave()}
                    placeholder="e.g. Maya Lin"
                    className={INPUT_CLS}
                  />
                </div>

                <div className="sm:col-span-2">
                  <label htmlFor="builder-business-email" className={LABEL_CLS}>
                    {t('lblEmail')}
                  </label>
                  <input
                    id="builder-business-email"
                    name="businessEmail"
                    type="email"
                    autoComplete="email"
                    value={localProfile.email}
                    onChange={(e) => handleInlineProfileChange('email', e.target.value)}
                    onFocus={(e) => {
                      if (e.target.value === DEFAULT_BUSINESS_PROFILE.email) e.target.select();
                    }}
                    onBlur={() => void flushProfileSave()}
                    placeholder="hello@yourbusiness.com"
                    className={`${INPUT_CLS} ${
                      profileSaveStatus === 'invalid_email'
                        ? 'border-amber-400 focus:border-amber-600 focus:ring-amber-500/15'
                        : ''
                    }`}
                  />
                  {profileSaveStatus === 'invalid_email' && (
                    <p className="text-[11px] text-amber-800 mt-1">
                      Enter a valid email address (e.g. hello@company.com) to sync to cloud.
                    </p>
                  )}
                </div>

                <div className="sm:col-span-2">
                  <label htmlFor="builder-business-address" className={LABEL_CLS}>
                    {t('lblBusinessAddress')}
                  </label>
                  <textarea
                    id="builder-business-address"
                    name="businessAddress"
                    autoComplete="street-address"
                    rows={3}
                    value={localProfile.address}
                    onChange={(e) => handleInlineProfileChange('address', e.target.value)}
                    onFocus={(e) => {
                      if (e.target.value === DEFAULT_BUSINESS_PROFILE.address) e.target.select();
                    }}
                    onBlur={() => void flushProfileSave()}
                    placeholder="100 Market St, Suite 400&#10;San Francisco, CA 94105"
                    className={`${INPUT_CLS} leading-snug resize-y`}
                  />
                </div>
              </div>
            )}
          </section>

          {/* Section 1: Client & Billing */}
          <section
            data-tour="client-section"
            className="bg-white border border-slate-200 rounded-xl p-5 space-y-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2.5">
                <span className="w-6 h-6 rounded-lg bg-slate-100 border border-slate-200 text-slate-700 font-mono text-xs font-bold inline-flex items-center justify-center">
                  1
                </span>
                <h2 className="text-sm font-bold text-slate-900">{t('secClientInfo').replace(/^\d+\.\s*/, '')}</h2>
              </div>
              <div className="flex items-center gap-2">
                {clients.length > 0 && (
                  <span className="text-[11px] text-slate-500 font-mono tabular-nums">
                    {clients.length} saved
                  </span>
                )}
                {!isReadOnlyViewer && (
                  <button
                    type="button"
                    onClick={() => setShowSmartPasteModal(true)}
                    title="Optional AI — only runs when you click"
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 min-h-[44px] lg:min-h-0 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-900 text-[11px] font-semibold transition-colors cursor-pointer"
                  >
                    <ClipboardPaste className="w-3.5 h-3.5 text-emerald-700" aria-hidden="true" />
                    <span>Smart Paste</span>
                    <span className="hidden sm:inline font-normal text-emerald-800">· Optional AI, only runs on click</span>
                  </button>
                )}
              </div>
            </div>

            <div>
              <label htmlFor="builder-client-select" className={LABEL_CLS}>
                {t('lblSelectClient')}
              </label>
              <select
                id="builder-client-select"
                name="selectedClientId"
                value={selectedClientId}
                onChange={(e) => handleClientSelect(e.target.value)}
                className="w-full text-xs rounded-lg border border-slate-200 bg-slate-50 text-slate-900 px-3 py-2.5 focus:outline-none focus:border-slate-900 focus:ring-2 focus:ring-slate-900/10 focus:bg-white transition-colors"
              >
                <option value="">Enter client details manually</option>
                {clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} {c.company ? `(${c.company})` : ''}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-xs">
              <div>
                <label htmlFor="builder-client-name" className={LABEL_CLS}>
                  {t('lblClientName')} <span className="text-rose-700">*</span>
                </label>
                <input
                  id="builder-client-name"
                  name="clientName"
                  type="text"
                  autoComplete="name"
                  value={invoice.clientName}
                  onChange={(e) => setInvoice({ ...invoice, clientName: e.target.value })}
                  placeholder="e.g. Sarah Jenkins"
                  className={INPUT_CLS}
                />
              </div>

              <div>
                <label htmlFor="builder-client-company" className={LABEL_CLS}>
                  {t('lblCompany')}
                </label>
                <input
                  id="builder-client-company"
                  name="clientCompany"
                  type="text"
                  autoComplete="organization"
                  value={invoice.clientCompany || ''}
                  onChange={(e) => setInvoice({ ...invoice, clientCompany: e.target.value })}
                  placeholder="e.g. Jenkins Studio LLC"
                  className={INPUT_CLS}
                />
              </div>

              <div>
                <label htmlFor="builder-client-email" className={LABEL_CLS}>
                  {t('lblEmail')}
                </label>
                <input
                  id="builder-client-email"
                  name="clientEmail"
                  type="email"
                  autoComplete="email"
                  value={invoice.clientEmail || ''}
                  onChange={(e) => setInvoice({ ...invoice, clientEmail: e.target.value })}
                  placeholder="sarah@jenkins.com"
                  className={INPUT_CLS}
                />
              </div>

              <div>
                <label htmlFor="builder-client-phone" className={LABEL_CLS}>
                  {t('lblPhone')}
                </label>
                <input
                  id="builder-client-phone"
                  name="clientPhone"
                  type="tel"
                  autoComplete="tel"
                  value={invoice.clientPhone || ''}
                  onChange={(e) => setInvoice({ ...invoice, clientPhone: e.target.value })}
                  placeholder="(555) 000-0000"
                  className={INPUT_CLS}
                />
              </div>

              <div>
                <label htmlFor="builder-client-tax-id" className={LABEL_CLS}>
                  {t('lblClientTaxId')}
                </label>
                <input
                  id="builder-client-tax-id"
                  name="clientTaxId"
                  type="text"
                  autoComplete="off"
                  value={invoice.clientTaxId || ''}
                  onChange={(e) => setInvoice({ ...invoice, clientTaxId: e.target.value })}
                  placeholder="e.g. GSTIN12345678 or XX-XXXXXXX"
                  className={`${INPUT_CLS} font-mono`}
                />
              </div>

              <div className="sm:col-span-2">
                <label htmlFor="builder-client-address" className={LABEL_CLS}>
                  {t('lblAddress')}
                </label>
                <textarea
                  id="builder-client-address"
                  name="clientAddress"
                  autoComplete="street-address"
                  rows={2}
                  value={invoice.clientAddress || ''}
                  onChange={(e) => setInvoice({ ...invoice, clientAddress: e.target.value })}
                  placeholder="450 Pine Ave&#10;Seattle, WA 98101"
                  className={INPUT_CLS}
                />
              </div>
            </div>

            {!selectedClientId && invoice.clientName.trim() && (
              <label
                htmlFor="builder-save-manual-client"
                className="flex items-center gap-2 text-xs text-slate-700 pt-1 cursor-pointer"
              >
                <input
                  id="builder-save-manual-client"
                  name="saveManualClient"
                  type="checkbox"
                  checked={saveManualClient}
                  onChange={(e) => setSaveManualClient(e.target.checked)}
                  className="rounded border-slate-300 text-slate-900 focus:ring-slate-900"
                />
                <span className="inline-flex items-center gap-1.5 font-medium">
                  <UserPlus className="w-3.5 h-3.5 text-emerald-700" />
                  Save this client to client library
                </span>
              </label>
            )}
          </section>

          {/* Section 2: Invoice Details & Currency */}
          <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
            <div className="flex items-center gap-2.5 border-b border-slate-100 pb-3">
              <span className="w-6 h-6 rounded-lg bg-slate-100 border border-slate-200 text-slate-700 font-mono text-xs font-bold inline-flex items-center justify-center">
                2
              </span>
              <h2 className="text-sm font-bold text-slate-900">
                {t('secInvoiceDetails').replace(/^\d+\.\s*/, '')}
              </h2>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-xs">
              <div>
                <label htmlFor="builder-document-type" className={LABEL_CLS}>
                  {t('lblDocumentType')}
                </label>
                <select
                  id="builder-document-type"
                  name="documentType"
                  value={activeDocType}
                  onChange={(e) => {
                    const nextType = e.target.value as DocumentType;
                    setInvoice((prev) => ({
                      ...prev,
                      documentType: nextType,
                      invoiceNumber: swapDocumentTypePrefix(prev.invoiceNumber, nextType),
                    }));
                  }}
                  className={`${INPUT_CLS} font-medium`}
                >
                  <option value="invoice">{t('docTypeInvoice')}</option>
                  <option value="quote">{t('docTypeQuote')}</option>
                  <option value="estimate">{t('docTypeEstimate')}</option>
                  <option value="receipt">{t('docTypeReceipt')}</option>
                </select>
              </div>

              <div>
                <label htmlFor="builder-invoice-number" className={LABEL_CLS}>
                  {t('lblInvoiceNumber')} <span className="text-rose-700">*</span>
                </label>
                <input
                  id="builder-invoice-number"
                  name="invoiceNumber"
                  type="text"
                  autoComplete="off"
                  value={invoice.invoiceNumber}
                  onChange={(e) => {
                    setInvoice({ ...invoice, invoiceNumber: e.target.value });
                    if (invoiceNumberError) setInvoiceNumberError(null);
                  }}
                  placeholder="INV-0001"
                  aria-invalid={Boolean(invoiceNumberError)}
                  className={`w-full font-mono tabular-nums rounded-lg border bg-white text-slate-900 placeholder:text-[#5A6C61] px-3 py-2 text-xs focus:outline-none focus:ring-2 ${
                    invoiceNumberError
                      ? 'border-rose-500 focus:border-rose-600 focus:ring-rose-500/15'
                      : 'border-slate-200 focus:border-slate-900 focus:ring-slate-900/10'
                  }`}
                />
                {invoiceNumberError && (
                  <p className="text-[11px] text-rose-700 mt-1">{invoiceNumberError}</p>
                )}
              </div>

              <div>
                <label htmlFor="builder-invoice-status" className={LABEL_CLS}>
                  {t('lblStatus')}
                </label>
                <select
                  id="builder-invoice-status"
                  name="status"
                  value={invoice.status}
                  onChange={(e) => setInvoice({ ...invoice, status: e.target.value as InvoiceStatus })}
                  className={INPUT_CLS}
                >
                  <option value="Draft">Draft</option>
                  <option value="Sent">Sent</option>
                  <option value="Viewed">Viewed</option>
                  <option value="Paid">Paid</option>
                  <option value="Overdue">Overdue</option>
                  <option value="Cancelled">Cancelled</option>
                </select>
              </div>

              <div>
                <label htmlFor="builder-invoice-date" className={LABEL_CLS}>
                  {t('lblInvoiceDate')} <span className="text-rose-700">*</span>
                </label>
                <input
                  id="builder-invoice-date"
                  name="date"
                  type="date"
                  value={isValidISODate(invoice.date) ? invoice.date : ''}
                  onChange={(e) => {
                    const date = e.target.value;
                    setInvoice((prev) => {
                      const term = PAYMENT_TERMS_OPTIONS.find((t) => t.label === prev.paymentTerms);
                      return {
                        ...prev,
                        date,
                        dueDate:
                          term && term.days >= 0 && isValidISODate(date)
                            ? computeDueDate(date, prev.paymentTerms)
                            : prev.dueDate,
                      };
                    });
                  }}
                  className={`${INPUT_CLS} tabular-nums focus-within:ring-2 focus-within:ring-[#9FE870]/45`}
                />
              </div>

              <div>
                <label htmlFor="builder-payment-terms" className={LABEL_CLS}>
                  {t('lblPaymentTerms')}
                </label>
                <select
                  id="builder-payment-terms"
                  name="paymentTerms"
                  value={invoice.paymentTerms}
                  onChange={(e) => handlePaymentTermsChange(e.target.value)}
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
                <label htmlFor="builder-due-date" className={LABEL_CLS}>
                  {activeDocType === 'quote' || activeDocType === 'estimate'
                    ? t('lblValidUntil')
                    : t('lblDueDate')}
                </label>
                <input
                  id="builder-due-date"
                  name="dueDate"
                  type="date"
                  value={isValidISODate(invoice.dueDate) ? invoice.dueDate : ''}
                  onChange={(e) => setInvoice({ ...invoice, dueDate: e.target.value })}
                  className={`${INPUT_CLS} tabular-nums focus-within:ring-2 focus-within:ring-[#9FE870]/45`}
                />
              </div>

              <div>
                <label htmlFor="builder-service-date" className={LABEL_CLS}>
                  {t('lblServiceDate')}
                </label>
                <input
                  id="builder-service-date"
                  name="serviceDate"
                  type="date"
                  value={invoice.serviceDate && isValidISODate(invoice.serviceDate) ? invoice.serviceDate : ''}
                  onChange={(e) => setInvoice({ ...invoice, serviceDate: e.target.value })}
                  className={`${INPUT_CLS} tabular-nums focus-within:ring-2 focus-within:ring-[#9FE870]/45`}
                />
              </div>

              <div>
                <label htmlFor="builder-currency" className={LABEL_CLS}>
                  Currency
                </label>
                <select
                  id="builder-currency"
                  name="currencyCode"
                  value={currencyCode}
                  onChange={(e) => handleCurrencyChange(e.target.value)}
                  className={`${INPUT_CLS} font-medium`}
                >
                  {CURRENCIES.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="builder-po-number" className={LABEL_CLS}>
                  {t('lblPoNumber')}
                </label>
                <input
                  id="builder-po-number"
                  name="poNumber"
                  type="text"
                  autoComplete="off"
                  value={invoice.poNumber || ''}
                  onChange={(e) => setInvoice({ ...invoice, poNumber: e.target.value })}
                  placeholder="PO-99182"
                  className={`${INPUT_CLS} font-mono`}
                />
              </div>

              <div className="sm:col-span-2">
                <label htmlFor="builder-project-title" className={LABEL_CLS}>
                  {t('lblProjectTitle')}
                </label>
                <input
                  id="builder-project-title"
                  name="projectTitle"
                  type="text"
                  autoComplete="off"
                  value={invoice.projectTitle || ''}
                  onChange={(e) => setInvoice({ ...invoice, projectTitle: e.target.value })}
                  placeholder="e.g. Website Redesign Q3"
                  className={INPUT_CLS}
                />
              </div>
            </div>
          </section>

          {/* Section 3: Line Items */}
          <section
            data-tour="line-items"
            className="bg-white border border-slate-200 rounded-xl p-5 space-y-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2.5">
                <span className="w-6 h-6 rounded-lg bg-slate-100 border border-slate-200 text-slate-700 font-mono text-xs font-bold inline-flex items-center justify-center">
                  3
                </span>
                <h2 className="text-sm font-bold text-slate-900">
                  {t('secLineItems').replace(/^\d+\.\s*/, '')}
                </h2>
              </div>

              {items.length > 0 && (
                <div className="flex items-center gap-2 text-xs">
                  <label htmlFor="builder-preset-item" className="sr-only">
                    Preset Item
                  </label>
                  <select
                    id="builder-preset-item"
                    name="presetItemId"
                    value={selectedPresetId}
                    onChange={(e) => handleAddPresetItem(e.target.value)}
                    aria-label="Preset Item"
                    className="rounded-lg border border-slate-200 bg-slate-50 text-slate-900 px-2.5 py-1.5 text-xs focus:outline-none focus:border-slate-900 focus:ring-2 focus:ring-[#9FE870]/45"
                  >
                    <option value="">{t('btnAddItem')}</option>
                    {items.map((it) => (
                      <option key={it.id} value={it.id}>
                        {it.name} ({formatCurrency(it.defaultUnitPrice, currencyCode, currencySymbol)})
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            <div className="space-y-3">
              {invoice.lineItems.length === 0 && (
                <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 text-xs flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
                  <span>At least one line item is required. Add an item below or pick from your library.</span>
                </div>
              )}
              {invoice.lineItems.map((item, idx) => {
                const lineTotal = calculateLineItemTotal(item, currencyCode);
                const itemKey = item.id || String(idx);

                return (
                  <div
                    key={itemKey}
                    className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/70 space-y-3 transition-colors hover:border-slate-300"
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-mono text-[11px] font-semibold text-slate-500">
                        Line #{idx + 1}
                      </span>
                      {!isReadOnlyViewer && (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleDuplicateLineItem(idx)}
                            className="min-w-[28px] min-h-[28px] inline-flex items-center justify-center text-slate-500 hover:text-slate-900 hover:bg-white rounded-lg transition-colors cursor-pointer"
                            title="Duplicate line item"
                            aria-label={`Duplicate item ${idx + 1}`}
                          >
                            <Copy className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRemoveLineItem(idx)}
                            className="min-w-[28px] min-h-[28px] inline-flex items-center justify-center text-slate-500 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                            title="Remove line item"
                            aria-label={`Remove item ${idx + 1}`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </div>

                    <div>
                      <label htmlFor={`item-desc-${itemKey}`} className="sr-only">
                        {`Item ${idx + 1} Description`}
                      </label>
                      <input
                        id={`item-desc-${itemKey}`}
                        name={`item-desc-${itemKey}`}
                        type="text"
                        autoComplete="off"
                        value={item.description}
                        onChange={(e) => handleLineItemChange(idx, 'description', e.target.value)}
                        placeholder="Description of work, service, or product"
                        aria-label={`Item ${idx + 1} Description`}
                        className={`${INPUT_CLS} font-medium`}
                      />
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-12 gap-2.5 text-xs items-end">
                      <div className="sm:col-span-2">
                        <label
                          htmlFor={`item-qty-${itemKey}`}
                          className="block text-[11px] font-medium text-slate-600 mb-1"
                        >
                          {t('lblQuantity')}
                        </label>
                        <input
                          id={`item-qty-${itemKey}`}
                          name={`item-qty-${itemKey}`}
                          type="number"
                          step="any"
                          min="0"
                          value={item.quantity === 0 ? '' : item.quantity}
                          onChange={(e) =>
                            handleLineItemChange(
                              idx,
                              'quantity',
                              e.target.value === '' ? 0 : parseFloat(e.target.value) || 0
                            )
                          }
                          onFocus={(e) => e.target.select()}
                          placeholder="1"
                          aria-label={`Item ${idx + 1} Quantity`}
                          className="w-full rounded-lg border border-slate-200 bg-white text-slate-900 placeholder:text-[#5A6C61] px-2.5 py-2 text-right font-mono tabular-nums focus:outline-none focus:border-slate-900 focus:ring-2 focus:ring-[#9FE870]/45"
                        />
                      </div>

                      <div className="sm:col-span-3">
                        <label
                          htmlFor={`item-unit-${itemKey}`}
                          className="block text-[11px] font-medium text-slate-600 mb-1"
                        >
                          {t('lblUnitType')}
                        </label>
                        <select
                          id={`item-unit-${itemKey}`}
                          name={`item-unit-${itemKey}`}
                          value={item.unitType}
                          onChange={(e) => handleLineItemChange(idx, 'unitType', e.target.value)}
                          aria-label={`Item ${idx + 1} Unit Type`}
                          className="w-full rounded-lg border border-slate-200 bg-white text-slate-900 px-2.5 py-2 focus:outline-none focus:border-slate-900 focus:ring-2 focus:ring-[#9FE870]/45"
                        >
                          {UNIT_TYPES.map((u) => (
                            <option key={u.value} value={u.value}>
                              {u.label}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="sm:col-span-3">
                        <label
                          htmlFor={`item-price-${itemKey}`}
                          className="block text-[11px] font-medium text-slate-600 mb-1"
                        >
                          {t('lblUnitPrice')} ({currencySymbol})
                        </label>
                        <input
                          id={`item-price-${itemKey}`}
                          name={`item-price-${itemKey}`}
                          type="number"
                          step={isZeroDecimalCurrency ? '1' : 'any'}
                          min="0"
                          value={item.unitPrice === 0 ? '' : item.unitPrice}
                          onChange={(e) =>
                            handleLineItemChange(
                              idx,
                              'unitPrice',
                              e.target.value === '' ? 0 : parseFloat(e.target.value) || 0
                            )
                          }
                          onBlur={() =>
                            handleLineItemChange(
                              idx,
                              'unitPrice',
                              roundToCurrency(item.unitPrice, currencyCode)
                            )
                          }
                          onFocus={(e) => e.target.select()}
                          placeholder={isZeroDecimalCurrency ? '0' : '0.00'}
                          aria-label={`Item ${idx + 1} Unit Price`}
                          className="w-full rounded-lg border border-slate-200 bg-white text-slate-900 placeholder:text-[#5A6C61] px-2.5 py-2 text-right font-mono tabular-nums focus:outline-none focus:border-slate-900 focus:ring-2 focus:ring-[#9FE870]/45"
                        />
                      </div>

                      <div className="sm:col-span-2">
                        <label
                          htmlFor={`item-discount-${itemKey}`}
                          className="block text-[11px] font-medium text-slate-600 mb-1"
                        >
                          {t('lblDiscount')}
                        </label>
                        <input
                          id={`item-discount-${itemKey}`}
                          name={`item-discount-${itemKey}`}
                          type="number"
                          step={isZeroDecimalCurrency ? '1' : 'any'}
                          min="0"
                          value={item.discount === 0 ? '' : item.discount}
                          onChange={(e) =>
                            handleLineItemChange(
                              idx,
                              'discount',
                              e.target.value === '' ? 0 : parseFloat(e.target.value) || 0
                            )
                          }
                          onBlur={() =>
                            handleLineItemChange(
                              idx,
                              'discount',
                              roundToCurrency(item.discount, currencyCode)
                            )
                          }
                          onFocus={(e) => e.target.select()}
                          placeholder={isZeroDecimalCurrency ? '0' : '0.00'}
                          aria-label={`Item ${idx + 1} Discount`}
                          className="w-full rounded-lg border border-slate-200 bg-white text-slate-900 placeholder:text-[#5A6C61] px-2.5 py-2 text-right font-mono tabular-nums focus:outline-none focus:border-slate-900 focus:ring-2 focus:ring-[#9FE870]/45"
                        />
                      </div>

                      <div className="col-span-2 sm:col-span-2 flex sm:flex-col items-center sm:items-end justify-between gap-1.5 pt-1 sm:pt-0">
                        <button
                          type="button"
                          aria-pressed={Boolean(item.taxable)}
                          onClick={() => handleLineItemChange(idx, 'taxable', !item.taxable)}
                          className={`min-h-[28px] px-2.5 py-1 rounded-full text-[10px] font-semibold border transition-colors cursor-pointer inline-flex items-center justify-center ${
                            item.taxable
                              ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                              : 'bg-slate-100 text-slate-600 border-slate-200'
                          }`}
                          title={
                            item.taxable
                              ? 'Item is taxable (click to change)'
                              : 'Item is non-taxable (click to change)'
                          }
                        >
                          {item.taxable ? 'Taxable' : 'Non-Tax'}
                        </button>
                        <span className="font-bold font-mono tabular-nums text-slate-900 text-xs">
                          {formatCurrency(lineTotal, currencyCode, currencySymbol)}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {!isReadOnlyViewer && (
              <button
                type="button"
                onClick={handleAddLineItem}
                className="w-full py-2.5 border border-dashed border-slate-300 hover:border-slate-900 hover:bg-slate-50 rounded-xl text-xs font-semibold text-slate-700 hover:text-slate-900 flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>{t('btnAddCustomItem')}</span>
              </button>
            )}
          </section>

          {/* Section 4: Tax, Discount & Totals */}
          <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
            <div className="flex items-center gap-2.5 border-b border-slate-100 pb-3">
              <span className="w-6 h-6 rounded-lg bg-slate-100 border border-slate-200 text-slate-700 font-mono text-xs font-bold inline-flex items-center justify-center">
                4
              </span>
              <h2 className="text-sm font-bold text-slate-900">
                {t('secAdjustments').replace(/^\d+\.\s*/, '')}
              </h2>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-xs items-end">
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label htmlFor="builder-invoice-discount" className="text-[11px] font-semibold text-slate-600">
                    {t('lblInvoiceDiscount')}
                  </label>
                  <div className="inline-flex rounded-lg border border-slate-200 overflow-hidden">
                    <button
                      type="button"
                      aria-pressed={invoice.invoiceDiscountType === 'flat'}
                      onClick={() => setInvoice({ ...invoice, invoiceDiscountType: 'flat' })}
                      className={`min-h-[28px] px-2.5 py-1 text-[10px] font-semibold transition-colors cursor-pointer inline-flex items-center justify-center ${
                        invoice.invoiceDiscountType === 'flat'
                          ? 'bg-slate-900 text-white'
                          : 'bg-slate-50 text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {currencySymbol} Flat
                    </button>
                    <button
                      type="button"
                      aria-pressed={invoice.invoiceDiscountType === 'percent'}
                      onClick={() => setInvoice({ ...invoice, invoiceDiscountType: 'percent' })}
                      className={`min-h-[28px] px-2.5 py-1 text-[10px] font-semibold transition-colors cursor-pointer inline-flex items-center justify-center ${
                        invoice.invoiceDiscountType === 'percent'
                          ? 'bg-slate-900 text-white'
                          : 'bg-slate-50 text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      % Percent
                    </button>
                  </div>
                </div>
                <input
                  id="builder-invoice-discount"
                  name="invoiceDiscountValue"
                  type="number"
                  step={invoice.invoiceDiscountType === 'flat' && isZeroDecimalCurrency ? '1' : 'any'}
                  min="0"
                  max={invoice.invoiceDiscountType === 'percent' ? 100 : undefined}
                  value={invoice.invoiceDiscountValue === 0 ? '' : invoice.invoiceDiscountValue}
                  onChange={(e) =>
                    setInvoice({
                      ...invoice,
                      invoiceDiscountValue: e.target.value === '' ? 0 : parseFloat(e.target.value) || 0,
                    })
                  }
                  onBlur={() => {
                    if (invoice.invoiceDiscountType === 'flat') {
                      setInvoice((prev) => ({
                        ...prev,
                        invoiceDiscountValue: roundToCurrency(prev.invoiceDiscountValue, currencyCode),
                      }));
                    }
                  }}
                  onFocus={(e) => e.target.select()}
                  placeholder={
                    invoice.invoiceDiscountType === 'flat'
                      ? isZeroDecimalCurrency
                        ? '0'
                        : '0.00'
                      : '0 %'
                  }
                  className={`${INPUT_CLS} text-right font-mono tabular-nums`}
                />
              </div>

              <div className={isTaxExempt ? 'opacity-60' : ''}>
                <label htmlFor="builder-tax-rate" className={LABEL_CLS}>
                  {t('lblTaxRate')}
                </label>
                <input
                  id="builder-tax-rate"
                  name="taxRate"
                  type="number"
                  step="any"
                  min="0"
                  max="100"
                  disabled={isTaxExempt}
                  value={invoice.taxRate === 0 ? '' : invoice.taxRate}
                  onChange={(e) => {
                    const nextRate = e.target.value === '' ? 0 : parseFloat(e.target.value) || 0;
                    setInvoice({
                      ...invoice,
                      taxRate: nextRate,
                      taxRatePpm:
                        nextRate > 0 && nextRate <= 100
                          ? Math.round(nextRate * 10_000)
                          : null,
                    });
                  }}
                  onFocus={(e) => e.target.select()}
                  placeholder="0.00"
                  className={`${INPUT_CLS} text-right font-mono tabular-nums disabled:bg-slate-100 disabled:text-slate-400 disabled:cursor-not-allowed`}
                />
              </div>
            </div>

            {/* Optional Collapsible 2nd Tax (PST/QST) — front-and-center */}
            <div className="space-y-2.5">
              {!isSecondaryTaxOpen && !isTaxExempt && (
                <div className="flex items-center justify-end text-xs">
                  <button
                    type="button"
                    onClick={() => setShowSecondaryTax(true)}
                    className="inline-flex items-center text-[11px] font-semibold text-emerald-700 hover:text-emerald-900 hover:underline min-h-[32px] whitespace-nowrap cursor-pointer"
                  >
                    {t('btnAddSecondaryTax')}
                  </button>
                </div>
              )}

              {isSecondaryTaxOpen && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-xs items-end pt-0.5">
                  <div className={isTaxExempt ? 'opacity-60' : ''}>
                    <label htmlFor="builder-secondary-tax-label" className={LABEL_CLS}>
                      {t('lblSecondaryTaxLabel')}
                    </label>
                    <input
                      id="builder-secondary-tax-label"
                      name="secondaryTaxLabel"
                      type="text"
                      autoComplete="off"
                      disabled={isTaxExempt}
                      value={invoice.secondaryTaxLabel || ''}
                      onChange={(e) =>
                        setInvoice({ ...invoice, secondaryTaxLabel: e.target.value })
                      }
                      placeholder="e.g. PST, QST"
                      className={`${INPUT_CLS} disabled:bg-slate-100 disabled:text-slate-400 disabled:cursor-not-allowed`}
                    />
                  </div>

                  <div className={isTaxExempt ? 'opacity-60' : ''}>
                    <div className="flex items-center justify-between mb-1.5">
                      <label
                        htmlFor="builder-secondary-tax-rate"
                        className="text-[11px] font-semibold text-slate-600"
                      >
                        {t('lblSecondaryTaxRate')}
                      </label>
                      <button
                        type="button"
                        onClick={() => {
                          setShowSecondaryTax(false);
                          setInvoice((prev) => ({
                            ...prev,
                            secondaryTaxLabel: '',
                            secondaryTaxRate: 0,
                          }));
                        }}
                        className="text-[11px] font-medium text-slate-500 hover:text-rose-600 cursor-pointer whitespace-nowrap"
                      >
                        {t('btnRemoveSecondaryTax')}
                      </button>
                    </div>
                    <input
                      id="builder-secondary-tax-rate"
                      name="secondaryTaxRate"
                      type="number"
                      step="any"
                      min="0"
                      max="100"
                      disabled={isTaxExempt}
                      value={(invoice.secondaryTaxRate ?? 0) === 0 ? '' : invoice.secondaryTaxRate}
                      onChange={(e) =>
                        setInvoice({
                          ...invoice,
                          secondaryTaxRate:
                            e.target.value === '' ? 0 : parseFloat(e.target.value) || 0,
                        })
                      }
                      onFocus={(e) => e.target.select()}
                      placeholder="0.00"
                      className={`${INPUT_CLS} text-right font-mono tabular-nums disabled:bg-slate-100 disabled:text-slate-400 disabled:cursor-not-allowed`}
                    />
                  </div>
                </div>
              )}
            </div>

            {/* Tax Mode, Withholding Tax, Deposit Required & Automated Reminders */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-xs items-end">
              <div>
                <label htmlFor="builder-tax-mode" className={LABEL_CLS}>
                  Tax Mode
                </label>
                <select
                  id="builder-tax-mode"
                  name="taxMode"
                  value={invoice.taxMode || 'exclusive'}
                  onChange={(e) =>
                    setInvoice({
                      ...invoice,
                      taxMode: e.target.value === 'inclusive' ? 'inclusive' : 'exclusive',
                    })
                  }
                  className={INPUT_CLS}
                >
                  <option value="exclusive">Tax Exclusive (added on top)</option>
                  <option value="inclusive">Tax Inclusive (included in prices)</option>
                </select>
              </div>

              <div>
                <label htmlFor="builder-withholding-rate" className={LABEL_CLS}>
                  Withholding Tax (%)
                </label>
                <input
                  id="builder-withholding-rate"
                  name="withholdingRate"
                  type="number"
                  step="any"
                  min="0"
                  max="100"
                  value={(invoice.withholdingRateBps ?? 0) === 0 ? '' : (invoice.withholdingRateBps ?? 0) / 100}
                  onChange={(e) => {
                    const raw = e.target.value === '' ? 0 : parseFloat(e.target.value) || 0;
                    const bps = Math.min(10_000, Math.max(0, Math.round(raw * 100)));
                    setInvoice({ ...invoice, withholdingRateBps: bps });
                  }}
                  onFocus={(e) => e.target.select()}
                  placeholder="0.00"
                  className={`${INPUT_CLS} text-right font-mono tabular-nums`}
                />
              </div>

              <div>
                <label htmlFor="builder-deposit-required" className={LABEL_CLS}>
                  Deposit Required ({currencySymbol})
                </label>
                <input
                  id="builder-deposit-required"
                  name="depositRequired"
                  type="number"
                  step={isZeroDecimalCurrency ? '1' : 'any'}
                  min="0"
                  value={invoice.depositRequired && invoice.depositRequired > 0 ? invoice.depositRequired : ''}
                  onChange={(e) => {
                    const raw = e.target.value.trim();
                    const parsed = raw === '' ? null : Math.max(0, parseFloat(raw) || 0);
                    setInvoice({
                      ...invoice,
                      depositRequired: parsed && parsed > 0 ? parsed : null,
                    });
                  }}
                  onBlur={() => {
                    if (invoice.depositRequired != null) {
                      const snapped = roundToCurrency(invoice.depositRequired, currencyCode);
                      setInvoice((prev) => ({
                        ...prev,
                        depositRequired: snapped > 0 ? snapped : null,
                      }));
                    }
                  }}
                  onFocus={(e) => e.target.select()}
                  placeholder={isZeroDecimalCurrency ? '0 (optional)' : '0.00 (optional)'}
                  className={`${INPUT_CLS} text-right font-mono tabular-nums`}
                />
              </div>

              <div className="flex items-center min-h-[36px]">
                <label
                  htmlFor="builder-reminder-enabled"
                  className="inline-flex items-center gap-2 text-slate-700 font-medium cursor-pointer"
                >
                  <input
                    id="builder-reminder-enabled"
                    name="reminderEnabled"
                    type="checkbox"
                    checked={invoice.reminderEnabled !== false}
                    onChange={(e) =>
                      setInvoice({ ...invoice, reminderEnabled: e.target.checked })
                    }
                    className="rounded border-slate-300 text-emerald-700 focus:ring-emerald-600"
                  />
                  <span>Automated Reminders</span>
                </label>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-xs items-end">
              <div>
                <label htmlFor="builder-shipping-fee" className={LABEL_CLS}>
                  {t('lblShippingFee')} ({currencySymbol})
                </label>
                <input
                  id="builder-shipping-fee"
                  name="shippingFee"
                  type="number"
                  step={isZeroDecimalCurrency ? '1' : 'any'}
                  min="0"
                  value={invoice.shippingFee === 0 ? '' : invoice.shippingFee}
                  onChange={(e) =>
                    setInvoice({
                      ...invoice,
                      shippingFee: e.target.value === '' ? 0 : parseFloat(e.target.value) || 0,
                    })
                  }
                  onBlur={() =>
                    setInvoice((prev) => ({
                      ...prev,
                      shippingFee: roundToCurrency(prev.shippingFee, currencyCode),
                    }))
                  }
                  onFocus={(e) => e.target.select()}
                  placeholder={isZeroDecimalCurrency ? '0' : '0.00'}
                  className={`${INPUT_CLS} text-right font-mono tabular-nums`}
                />
              </div>

              <div>
                <label htmlFor="builder-amount-paid" className={LABEL_CLS}>
                  {t('lblAmountPaid')} ({currencySymbol})
                </label>
                <input
                  id="builder-amount-paid"
                  name="amountPaid"
                  type="number"
                  step={isZeroDecimalCurrency ? '1' : 'any'}
                  min="0"
                  value={invoice.amountPaid === 0 ? '' : invoice.amountPaid}
                  onChange={(e) =>
                    setInvoice({
                      ...invoice,
                      amountPaid: e.target.value === '' ? 0 : parseFloat(e.target.value) || 0,
                    })
                  }
                  onBlur={() =>
                    setInvoice((prev) => ({
                      ...prev,
                      amountPaid: roundToCurrency(prev.amountPaid, currencyCode),
                    }))
                  }
                  onFocus={(e) => e.target.select()}
                  placeholder={isZeroDecimalCurrency ? '0' : '0.00'}
                  className={`${INPUT_CLS} text-right font-mono tabular-nums`}
                />
              </div>
            </div>

            {/* Live Totals Confirmation Strip */}
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 space-y-1.5 text-xs">
              <div className="flex justify-between text-slate-600">
                <span>Subtotal</span>
                <span className="font-mono tabular-nums font-medium text-slate-900">
                  {formatCurrency(computedTotals.subtotal, currencyCode, currencySymbol)}
                </span>
              </div>
              {computedTotals.discountTotal > 0 && (
                <div className="flex justify-between text-emerald-700">
                  <span>Discount</span>
                  <span className="font-mono tabular-nums font-medium">
                    -{formatCurrency(computedTotals.discountTotal, currencyCode, currencySymbol)}
                  </span>
                </div>
              )}
              {invoice.reverseCharge ? (
                <div className="flex justify-between text-amber-800">
                  <span>Tax (Reverse Charge)</span>
                  <span className="font-mono tabular-nums font-medium">
                    {formatCurrency(0, currencyCode, currencySymbol)}
                  </span>
                </div>
              ) : invoice.smallBusinessExempt ? (
                <div className="flex justify-between text-amber-800">
                  <span>Tax (§19 UStG)</span>
                  <span className="font-mono tabular-nums font-medium">
                    {formatCurrency(0, currencyCode, currencySymbol)}
                  </span>
                </div>
              ) : (
                <>
                  {invoice.taxRate > 0 && (
                    <div className="flex justify-between text-slate-600">
                      <span>
                        Tax ({invoice.taxRate}%)
                        {invoice.taxMode === 'inclusive' ? ' (Tax Included)' : ''}
                      </span>
                      <span className="font-mono tabular-nums font-medium text-slate-900">
                        {formatCurrency(computedTotals.taxTotal, currencyCode, currencySymbol)}
                      </span>
                    </div>
                  )}
                  {secondaryTaxActive && (
                    <div className="flex justify-between text-slate-600">
                      <span>
                        {getSecondaryTaxLabel(invoice.secondaryTaxLabel)} ({invoice.secondaryTaxRate}%)
                        {invoice.taxMode === 'inclusive' ? ' (Tax Included)' : ''}
                      </span>
                      <span className="font-mono tabular-nums font-medium text-slate-900">
                        {formatCurrency(
                          computedTotals.secondaryTaxTotal ?? 0,
                          currencyCode,
                          currencySymbol
                        )}
                      </span>
                    </div>
                  )}
                </>
              )}
              {invoice.shippingFee > 0 && (
                <div className="flex justify-between text-slate-600">
                  <span>Shipping</span>
                  <span className="font-mono tabular-nums font-medium text-slate-900">
                    {formatCurrency(invoice.shippingFee, currencyCode, currencySymbol)}
                  </span>
                </div>
              )}
              <div className="pt-2 border-t border-slate-200 flex justify-between items-baseline font-bold text-slate-900">
                <span>Total</span>
                <span className="font-mono tabular-nums text-sm">
                  {formatCurrency(computedTotals.grandTotal, currencyCode, currencySymbol)}
                </span>
              </div>
              {(computedTotals.withholdingTaxTotal ?? 0) > 0 && (
                <>
                  <div className="flex justify-between text-slate-600">
                    <span>
                      Withholding Tax ({((invoice.withholdingRateBps ?? 0) / 100).toFixed(2).replace(/\.00$/, '')}%)
                    </span>
                    <span className="font-mono tabular-nums font-medium text-slate-900">
                      -{formatCurrency(computedTotals.withholdingTaxTotal ?? 0, currencyCode, currencySymbol)}
                    </span>
                  </div>
                  <div className="flex justify-between items-baseline font-bold text-slate-900">
                    <span>Net Payable</span>
                    <span className="font-mono tabular-nums text-sm">
                      {formatCurrency(computedTotals.netPayable ?? computedTotals.grandTotal, currencyCode, currencySymbol)}
                    </span>
                  </div>
                </>
              )}
              {computedTotals.balanceDue !== (computedTotals.netPayable ?? computedTotals.grandTotal) && (
                <div className="flex justify-between items-baseline font-semibold text-emerald-800">
                  <span>Balance Due</span>
                  <span className="font-mono tabular-nums">
                    {formatCurrency(computedTotals.balanceDue, currencyCode, currencySymbol)}
                  </span>
                </div>
              )}
            </div>

            {/* Browser-Local Print Export + Collapsed Advanced / EU Compliance Disclosure */}
            <div className="pt-2 border-t border-slate-100 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  title={t('titlePrintLocalPdf')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] text-xs font-semibold text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded-lg transition-colors cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5 text-slate-600 shrink-0" aria-hidden="true" />
                  <span>{t('btnPrintLocalPdf')}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setShowAdvancedCompliance((prev) => !prev)}
                  aria-expanded={showAdvancedCompliance}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] text-xs font-semibold text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg transition-colors cursor-pointer"
                >
                  <Shield className="w-3.5 h-3.5 text-slate-500 shrink-0" aria-hidden="true" />
                  <span>Advanced / EU Compliance</span>
                  {showAdvancedCompliance ? (
                    <ChevronUp className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                  )}
                </button>
              </div>

              {showAdvancedCompliance && (
                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-3">
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
                    <label
                      htmlFor="builder-reverse-charge"
                      className="inline-flex items-center gap-2 text-slate-700 font-medium cursor-pointer min-h-[32px]"
                    >
                      <input
                        id="builder-reverse-charge"
                        name="reverseCharge"
                        type="checkbox"
                        checked={Boolean(invoice.reverseCharge)}
                        onChange={(e) =>
                          setInvoice({
                            ...invoice,
                            reverseCharge: e.target.checked,
                            ...(e.target.checked ? { smallBusinessExempt: false } : {}),
                          })
                        }
                        className="rounded border-slate-300 text-slate-900 focus:ring-slate-900"
                      />
                      <span>{t('lblReverseCharge')}</span>
                    </label>

                    <label
                      htmlFor="builder-small-business-exempt"
                      className="inline-flex items-center gap-2 text-slate-700 font-medium cursor-pointer min-h-[32px]"
                    >
                      <input
                        id="builder-small-business-exempt"
                        name="smallBusinessExempt"
                        type="checkbox"
                        checked={Boolean(invoice.smallBusinessExempt)}
                        onChange={(e) =>
                          setInvoice({
                            ...invoice,
                            smallBusinessExempt: e.target.checked,
                            ...(e.target.checked ? { reverseCharge: false } : {}),
                          })
                        }
                        className="rounded border-slate-300 text-slate-900 focus:ring-slate-900"
                      />
                      <span>{t('lblSmallBusinessExempt')}</span>
                    </label>
                  </div>

                  {invoice.reverseCharge && (
                    <p className="text-[11px] text-amber-800 bg-amber-50/80 border border-amber-200 rounded-lg px-2.5 py-1.5 leading-snug">
                      {t('lblReverseChargeHint')}
                    </p>
                  )}

                  {!invoice.reverseCharge && invoice.smallBusinessExempt && (
                    <p className="text-[11px] text-amber-800 bg-amber-50/80 border border-amber-200 rounded-lg px-2.5 py-1.5 leading-snug">
                      {t('lblSmallBusinessExemptHint')}
                    </p>
                  )}

                  <div className="space-y-1.5 pt-1 border-t border-slate-200/80">
                    <button
                      type="button"
                      disabled={!xRechnungAllowed}
                      onClick={() => {
                        if (!xRechnungAllowed) return;
                        setShowXRechnungModal(true);
                      }}
                      title={xRechnungAllowed ? t('titleXRechnungXml') : t('titleXRechnungInvoiceOnly')}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] text-xs font-semibold text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded-lg transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                    >
                      <FileCode2 className="w-3.5 h-3.5 text-emerald-700 shrink-0" aria-hidden="true" />
                      <span>{t('btnXRechnungXml')}</span>
                    </button>
                    <p className="text-[11px] text-slate-500 leading-snug">
                      {t('hintXRechnungDraft')}
                    </p>
                  </div>
                </div>
              )}
            </div>
          </section>

          {/* Section 5: Notes, Terms & Payment Link */}
          <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
            <div className="flex items-center gap-2.5 border-b border-slate-100 pb-3">
              <span className="w-6 h-6 rounded-lg bg-slate-100 border border-slate-200 text-slate-700 font-mono text-xs font-bold inline-flex items-center justify-center">
                5
              </span>
              <h2 className="text-sm font-bold text-slate-900">
                {t('secNotesTerms').replace(/^\d+\.\s*/, '')}
              </h2>
            </div>

            <div className="space-y-3.5 text-xs">
              <div>
                <label htmlFor="builder-notes" className={LABEL_CLS}>
                  {t('lblNotes')}
                </label>
                <textarea
                  id="builder-notes"
                  name="notes"
                  rows={2}
                  value={invoice.notes}
                  onChange={(e) => setInvoice({ ...invoice, notes: e.target.value })}
                  placeholder="Thank you for your business!"
                  className={INPUT_CLS}
                />
              </div>

              <div>
                <label htmlFor="builder-payment-instructions" className={LABEL_CLS}>
                  {t('lblPaymentInstructions')}
                </label>
                <textarea
                  id="builder-payment-instructions"
                  name="paymentInstructions"
                  rows={2}
                  value={invoice.paymentInstructions}
                  onChange={(e) => setInvoice({ ...invoice, paymentInstructions: e.target.value })}
                  placeholder={t('phPaymentInstructions')}
                  className={INPUT_CLS}
                />
              </div>

              <div>
                <label htmlFor="builder-payment-link" className={LABEL_CLS}>
                  Payment Link (Optional)
                </label>
                <input
                  id="builder-payment-link"
                  name="paymentLink"
                  type="url"
                  autoComplete="url"
                  value={invoice.paymentLink || ''}
                  onChange={(e) => setInvoice({ ...invoice, paymentLink: e.target.value })}
                  placeholder="https://paypal.me/yourname or https://wise.com/pay/..."
                  className={INPUT_CLS}
                />
                <p className="text-[11px] text-slate-500 mt-1">
                  Paste your PayPal, Wise, Square, or bank checkout link — EgretBill charges 0%
                  fees and never holds your funds. Taking Interac e-Transfer or Zelle? Add your details under
                  Payment Instructions instead.
                </p>
              </div>

              <div>
                <label htmlFor="builder-terms" className={LABEL_CLS}>
                  {t('lblTerms')}
                </label>
                <textarea
                  id="builder-terms"
                  name="terms"
                  rows={2}
                  value={invoice.terms}
                  onChange={(e) => setInvoice({ ...invoice, terms: e.target.value })}
                  placeholder="Payment due within agreed terms."
                  className={INPUT_CLS}
                />
              </div>

              {mode === 'cloud' && entitlements.autoLateFees && activeDocType === 'invoice' && (
                <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer pt-1">
                  <input
                    type="checkbox"
                    checked={Boolean(invoice.lateFeeOptOut)}
                    onChange={(e) => setInvoice({ ...invoice, lateFeeOptOut: e.target.checked })}
                    className="rounded border-slate-300 text-slate-900 focus:ring-slate-900"
                  />
                  <span>Exempt this invoice from automatic late fee</span>
                </label>
              )}
            </div>
          </section>

          {mode === 'cloud' &&
            entitlements.estimateAgreements &&
            (activeDocType === 'quote' || activeDocType === 'estimate') && (
              <EstimateAgreementPanel
                agreementTitle={invoice.agreementTitle ?? ''}
                agreementBody={invoice.agreementBody ?? ''}
                onChange={({ agreementTitle, agreementBody }) =>
                  setInvoice({ ...invoice, agreementTitle, agreementBody })
                }
              />
            )}

          {mode === 'cloud' && (
            <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                <div className="flex items-center gap-2">
                  <span className="w-6 h-6 rounded-lg bg-slate-100 border border-slate-200 text-slate-700 inline-flex items-center justify-center shrink-0">
                    <Paperclip className="w-3.5 h-3.5" aria-hidden="true" />
                  </span>
                  <h2 className="text-sm font-bold text-slate-900">
                    Attachments (PDF, PNG, JPG, WebP · max 5 MB)
                  </h2>
                </div>
                {isSavedCloudInvoice && (
                  <span className="text-[11px] font-mono tabular-nums text-slate-500">
                    {attachments.length}/{MAX_ATTACHMENTS_PER_INVOICE}
                  </span>
                )}
              </div>

              {!isSavedCloudInvoice ? (
                <p className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg px-3.5 py-2.5 leading-relaxed">
                  Save this invoice to your cloud workspace first before attaching supporting files.
                </p>
              ) : (
                <div className="space-y-3">
                  {attachmentError && (
                    <div
                      role="alert"
                      className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-start gap-2"
                    >
                      <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" aria-hidden="true" />
                      <span>{attachmentError}</span>
                    </div>
                  )}

                  {isVoidedOrCancelled ? (
                    <p className="text-xs text-slate-500">
                      Attachments are locked on voided or cancelled invoices.
                    </p>
                  ) : !isReadOnlyViewer ? (
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label
                        htmlFor="builder-attachment-upload"
                        className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border transition-colors ${
                          attachmentUploading || attachments.length >= MAX_ATTACHMENTS_PER_INVOICE
                            ? 'bg-slate-100 text-slate-400 border-slate-200 cursor-not-allowed'
                            : 'bg-white hover:bg-slate-50 text-slate-800 border-slate-300 cursor-pointer'
                        }`}
                      >
                        {attachmentUploading ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                        ) : (
                          <Upload className="w-3.5 h-3.5 text-emerald-700" aria-hidden="true" />
                        )}
                        <span>
                          {attachmentUploading
                            ? 'Uploading...'
                            : attachments.length >= MAX_ATTACHMENTS_PER_INVOICE
                              ? `Max ${MAX_ATTACHMENTS_PER_INVOICE} files attached`
                              : 'Attach File'}
                        </span>
                        <input
                          id="builder-attachment-upload"
                          type="file"
                          accept="application/pdf,image/png,image/jpeg,image/webp,.pdf,.png,.jpg,.jpeg,.webp"
                          disabled={
                            attachmentUploading ||
                            attachments.length >= MAX_ATTACHMENTS_PER_INVOICE
                          }
                          onChange={(e) => void handleUploadAttachment(e)}
                          className="sr-only"
                        />
                      </label>
                      <span className="text-[11px] text-slate-500">
                        Recipients can download attachments on the hosted invoice link.
                      </span>
                    </div>
                  ) : null}

                  {attachmentsLoading && attachments.length === 0 ? (
                    <p className="text-xs text-slate-500">Loading attachments...</p>
                  ) : attachments.length > 0 ? (
                    <ul className="divide-y divide-slate-100 border border-slate-200 rounded-lg overflow-hidden">
                      {attachments.map((att) => (
                        <li
                          key={att.id}
                          className="flex items-center justify-between gap-2.5 px-3 py-2 bg-slate-50/70 text-xs"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <FileText className="w-3.5 h-3.5 text-slate-500 shrink-0" aria-hidden="true" />
                            <div className="min-w-0">
                              <p className="font-semibold text-slate-900 truncate">{att.fileName}</p>
                              <p className="text-[10px] font-mono tabular-nums text-slate-500">
                                {formatAttachmentSize(att.sizeBytes)}
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            <a
                              href={`/api/v1/invoices/${encodeURIComponent(invoice.id)}/attachments/${encodeURIComponent(att.id)}`}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-slate-700 bg-white hover:bg-slate-100 border border-slate-200 rounded-md transition-colors"
                            >
                              <Download className="w-3 h-3" aria-hidden="true" />
                              <span>Download</span>
                            </a>
                            {!isReadOnlyViewer && !isVoidedOrCancelled && (
                              <button
                                type="button"
                                disabled={attachmentDeletingId === att.id}
                                onClick={() => void handleDeleteAttachment(att.id)}
                                aria-label={`Delete ${att.fileName}`}
                                className="min-w-[28px] min-h-[28px] inline-flex items-center justify-center text-slate-500 hover:text-rose-600 hover:bg-rose-50 rounded-md transition-colors disabled:opacity-50 cursor-pointer"
                              >
                                {attachmentDeletingId === att.id ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                                ) : (
                                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                                )}
                              </button>
                            )}
                          </div>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </div>
              )}
            </section>
          )}
          </fieldset>
        </div>

        {/* Live Preview & Visual Template Selector Panel */}
        <div
          className={`lg:col-span-6 lg:sticky lg:top-28 self-start space-y-2.5 sm:space-y-4 ${
            mobileView === 'preview' ? 'block' : 'hidden lg:block print:block'
          }`}
        >
          {/* Template Selector Swatch Card — Volt Ledger Studio Inspector */}
          <div
            data-tour="templates-preview"
            className="no-print bg-white border border-[#CFDBD1] rounded-2xl p-3 sm:p-4 shadow-[0_8px_22px_rgba(11,31,22,0.06)] space-y-2.5 sm:space-y-3"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-[#1A6E35]" aria-hidden="true" />
                <span className="font-display text-xs font-bold text-[#0D1912]">{t('secLivePreview')}</span>
              </div>
              <span className="text-[10.5px] font-mono text-[#4A5D52]">
                {t('lblTemplateStyle')}:{' '}
                <strong className="text-[#0D1912] capitalize">{invoice.templateStyle || 'classic'}</strong>
              </span>
            </div>

            {/* 5 Visual Template Swatches (single scrollable row on mobile) */}
            <div
              ref={setTemplatesEl}
              onScroll={templatesFade.onScroll}
              data-fade-left={templatesFade.fadeLeft ? 'true' : 'false'}
              data-fade-right={templatesFade.fadeRight ? 'true' : 'false'}
              style={templatesFade.maskStyle}
              className="flex flex-nowrap overflow-x-auto scrollbar-none gap-1.5 pb-0.5 sm:pb-0 sm:grid sm:grid-cols-5 sm:gap-2 sm:overflow-visible"
            >
              {ALL_TEMPLATE_STYLES.map((style) => {
                const isActive = (invoice.templateStyle || 'classic') === style;
                const pro = isProTemplate(style);
                const locked = !isTemplateAllowed(planInfo.effectivePlan, style);
                const meta = TEMPLATE_SWATCH_META[style];
                return (
                  <button
                    key={style}
                    type="button"
                    aria-pressed={isActive}
                    onClick={() => handleStyleChange(style)}
                    className={`shrink-0 min-w-[64px] sm:min-w-0 min-h-[44px] flex flex-col items-center justify-center text-center gap-1 sm:gap-1.5 px-1.5 py-1.5 sm:py-2.5 rounded-xl border transition-all cursor-pointer ${
                      isActive
                        ? 'border-[#112A1F] bg-[#EBF9E1]/50 ring-1 ring-[#112A1F]'
                        : 'border-[#D4DFD7] bg-white hover:border-[#112A1F]/50 hover:bg-[#EFF5F0]/60'
                    }`}
                  >
                    <TemplateMiniSwatch style={style} active={isActive} accent={brandAccent} />
                    <div className="flex flex-col items-center gap-0.5">
                      <span className="text-[10.5px] sm:text-[11px] font-semibold text-[#0D1912] whitespace-nowrap leading-tight">
                        {meta.label}
                      </span>
                      {locked ? (
                        <span
                          aria-label="Pro template"
                          className="inline-flex items-center gap-0.5 text-[9.5px] font-mono font-bold uppercase text-[#112A1F] bg-[#EBF9E1] px-1.5 py-0.5 rounded leading-none whitespace-nowrap"
                        >
                          <Lock className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                          <span>Pro</span>
                        </span>
                      ) : pro && planInfo.isTrial ? (
                        <span className="text-[10px] font-semibold text-[#1A6E35] leading-none whitespace-nowrap">
                          Trial
                        </span>
                      ) : (
                        <span className="text-[10px] text-[#4A5D52] leading-none whitespace-nowrap">
                          {meta.desc}
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>

            {(() => {
              const activeStyle = invoice.templateStyle || 'classic';
              const activeLocked = !isTemplateAllowed(planInfo.effectivePlan, activeStyle);
              const hasLogo = Boolean(getProfileLogoSrc(localProfile));

              if (activeLocked) {
                return (
                  <div className="text-[11px] text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 flex items-center justify-between gap-2">
                    <span>
                      Modern &amp; Bold are Pro templates. Preview them here; PDF downloads use Classic.
                    </span>
                    <Link
                      href="/pricing"
                      className="shrink-0 font-semibold text-slate-900 hover:underline whitespace-nowrap"
                    >
                      Upgrade
                    </Link>
                  </div>
                );
              }

              if (!entitlements.logoOnExport && hasLogo) {
                return (
                  <div className="text-[11px] text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 flex items-center justify-between gap-2">
                    <span>
                      Your logo shows in live preview. Upgrade to Pro to include your logo on exported PDFs.
                    </span>
                    <Link
                      href="/pricing"
                      className="shrink-0 font-semibold text-slate-900 hover:underline whitespace-nowrap"
                    >
                      Upgrade
                    </Link>
                  </div>
                );
              }

              if (planInfo.isTrial && (isProTemplate(activeStyle) || hasLogo)) {
                return (
                  <p className="text-[11px] text-emerald-900 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2">
                    Active with your Pro Trial — your downloaded PDF will use this template
                    {hasLogo ? ' and include your business logo' : ''}.
                  </p>
                );
              }

              return null;
            })()}
          </div>

          {/* Crisp floating sheet frame on warm-sage studio mat */}
          <div className="bg-white/60 border border-[#CFDBD1] rounded-2xl p-2 sm:p-5 shadow-[0_18px_42px_rgba(11,31,22,0.1)] print:bg-transparent print:border-0 print:p-0 print:shadow-none">
            <InvoicePreview
              invoice={invoice}
              businessProfile={localProfile}
              watermark={entitlements.watermark}
              logoOnExport={entitlements.logoOnExport}
            />
          </div>
        </div>
      </div>

      {/* Mobile In-View Post-PDF Conversion Toast (docked cleanly above sticky action bar) */}
      {showPostPdfCard && isGuestOrFree && (
        <div
          role="status"
          className="lg:hidden no-print fixed bottom-[68px] inset-x-3 z-40 max-w-lg mx-auto rounded-xl border-2 border-emerald-400 bg-white p-3.5 shadow-[0_14px_32px_-8px_rgba(4,120,87,0.32)] space-y-2.5"
        >
          <div className="flex items-start justify-between gap-2.5">
            <div className="flex items-start gap-2.5 min-w-0">
              <span className="w-7 h-7 rounded-lg bg-emerald-100 border border-emerald-200 text-emerald-700 inline-flex items-center justify-center shrink-0 mt-0.5">
                <CheckCircle className="w-4 h-4" aria-hidden="true" />
              </span>
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <p className="text-xs font-bold text-emerald-950 leading-tight">
                    {isGuestMode ? 'Invoice downloaded!' : 'Clean PDF downloaded!'}
                  </p>
                  {quotaState?.quota && (
                    <span
                      className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold tabular-nums border whitespace-nowrap ${
                        quotaState.quota.remaining <= (isGuestMode ? 0 : 2)
                          ? 'bg-amber-100 text-amber-950 border-amber-300'
                          : 'bg-emerald-50 text-emerald-900 border-emerald-200'
                      }`}
                    >
                      {quotaState.quota.remaining} of {quotaState.quota.limit}{' '}
                      {isGuestMode ? 'PDFs left today' : 'PDFs left this month'}
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-slate-600 leading-snug">
                  {isGuestMode
                    ? hasLocalData
                      ? 'Remove the watermark, get 10 clean PDFs/mo & try our 7-day free Pro trial.'
                      : 'Remove the watermark, get 10 clean PDFs/mo & send via Email or WhatsApp.'
                    : 'Add your logo on PDFs, send via Email & WhatsApp, and track client views.'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setShowPostPdfCard(false)}
              aria-label="Dismiss post-download notice"
              className="text-slate-500 hover:text-slate-900 hover:bg-slate-100 min-w-[30px] min-h-[30px] inline-flex items-center justify-center rounded-lg shrink-0 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isGuestMode ? (
              <>
                <Link
                  href="/sign-up?reason=post_pdf"
                  onClick={() => flushDraftInvoice()}
                  className="flex-1 min-w-[180px] inline-flex items-center justify-center gap-1.5 px-3 py-2 min-h-[38px] text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg shadow-xs transition-colors text-center"
                >
                  <span>Create Free Account</span>
                  <ArrowRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                </Link>
                <Link
                  href="/pricing"
                  onClick={() => flushDraftInvoice()}
                  className="inline-flex items-center justify-center gap-1 px-3 py-2 min-h-[38px] text-[11px] font-semibold text-slate-800 bg-slate-50 hover:bg-slate-100 border border-slate-300 rounded-lg transition-colors whitespace-nowrap"
                >
                  <span>
                    {activePromo
                      ? `Pro (${proMonthlyLabel}/mo · ${proYearlyMonthlyLabel}/mo yr · ${activePromo.code})`
                      : 'Pro ($15/mo · $12/mo yearly)'}
                  </span>
                </Link>
              </>
            ) : (
              <Link
                href="/pricing"
                className="w-full inline-flex items-center justify-center gap-1.5 px-3.5 py-2 min-h-[38px] text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg shadow-xs transition-colors"
              >
                <span>
                  {activePromo
                    ? `Upgrade to Pro (${proMonthlyLabel}/mo · ${proYearlyMonthlyLabel}/mo yearly · ${activePromo.code})`
                    : 'Upgrade to Pro ($15/mo · $12/mo yearly)'}
                </span>
                <ArrowRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              </Link>
            )}
          </div>
        </div>
      )}

      {/* Sticky Mobile Bottom Action Bar (< lg) */}
      <div className="lg:hidden no-print fixed bottom-0 inset-x-0 z-30 mb-0! bg-[#112A1F] border-t border-[rgba(203,224,210,0.16)] px-3 py-2 shadow-lg">
        {isGuestMode && (
          <p className="max-w-7xl mx-auto text-center font-mono text-[10px] leading-tight text-[#8EB29C] mb-1.5 truncate">
            <span className="sm:hidden">Guest PDF has watermark · Free account is clean</span>
            <span className="hidden sm:inline">Guest PDF includes small watermark · Free account removes it</span>
          </p>
        )}
        <div className="max-w-7xl mx-auto flex items-center justify-between gap-2">
          <div className="min-w-0">
            <span className="block font-mono text-[9px] uppercase tracking-wider font-semibold text-[#8EB29C] leading-none">
              Total
            </span>
            <span className="block text-sm font-mono font-bold text-white tabular-nums truncate mt-0.5">
              {formatCurrency(computedTotals.grandTotal, currencyCode, currencySymbol)}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                hasToggledMobileViewRef.current = true;
                setMobileView((prev) => (prev === 'edit' ? 'preview' : 'edit'));
              }}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 min-h-[44px] rounded-full border border-[rgba(203,224,210,0.3)] bg-transparent hover:bg-white/10 text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
            >
              {mobileView === 'edit' ? (
                <>
                  <Eye className="w-3.5 h-3.5 text-[#9FE870] shrink-0" />
                  <span>{t('btnPreview')}</span>
                </>
              ) : (
                <>
                  <PenLine className="w-3.5 h-3.5 text-[#9FE870] shrink-0" />
                  <span>{t('btnEdit')}</span>
                </>
              )}
            </button>

            <button
              type="button"
              data-tour="download-pdf-mobile"
              onClick={handleDirectPdfExport}
              disabled={isDownloadingPdf}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 min-h-[44px] rounded-full bg-[#9FE870] hover:bg-[#B1F087] active:bg-[#8ED660] text-[#0B1F16] text-xs font-bold transition-colors disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5 shrink-0 stroke-[2.25]" />
              <span>{isDownloadingPdf ? t('btnGeneratingPdf') : t('btnDownloadPdf')}</span>
            </button>
          </div>
        </div>
      </div>

      {showSendModal && (
        <SendInvoiceModal
          open={showSendModal}
          invoice={invoice}
          businessProfile={localProfile}
          mode={mode}
          planInfo={planInfo}
          onClose={() => setShowSendModal(false)}
          onEnsureSaved={ensureSavedForSend}
          onStatusUpdated={(_id, nextStatus) => {
            setInvoice((prev) => ({ ...prev, status: nextStatus }));
          }}
        />
      )}

      {isSavedCloudInvoice && (
        <>
          {showPaymentsDrawer && (
            <PaymentsAndCreditsDrawer
              open={showPaymentsDrawer}
              onClose={() => setShowPaymentsDrawer(false)}
              canManagePayments={canManagePayments}
              canConvert={canConvertEstimate}
              invoice={{
                id: invoice.id,
                invoiceNumber: invoice.invoiceNumber,
                status: invoice.status,
                currencyCode,
                currencySymbol,
                grandTotal: computedTotals.grandTotal,
                amountPaid: invoice.amountPaid,
                balanceDue: computedTotals.balanceDue,
                clientEmail: invoice.clientEmail,
                documentType: invoice.documentType,
                voidedAt: invoice.voidedAt,
                depositRequired: invoice.depositRequired,
                estimateApprovedAt: invoice.estimateApprovedAt,
                estimateApprovedBy: invoice.estimateApprovedBy,
              }}
              onUpdated={() => {
                void refreshSavedCloudInvoice(invoice.id);
              }}
            />
          )}

          {showRecurringModal && (
            <RecurringScheduleModal
              open={showRecurringModal}
              onClose={() => setShowRecurringModal(false)}
              invoice={invoice}
              planInfo={planInfo}
              onCreated={() => {
                setNotification({
                  type: 'success',
                  message: `Recurring schedule created for #${invoice.invoiceNumber}. Manage schedules anytime in Dashboard.`,
                });
              }}
            />
          )}

          {showChangeOrderModal && (
            <ChangeOrderModal
              open={showChangeOrderModal}
              onClose={() => setShowChangeOrderModal(false)}
              sourceDoc={invoice}
              onApproved={(createdInvoice) => {
                setShowChangeOrderModal(false);
                clearCloudWorkspaceCache();
                window.location.assign(
                  '/builder?edit=' + encodeURIComponent(createdInvoice.id)
                );
              }}
            />
          )}
        </>
      )}

      {showXRechnungModal && (
        <XRechnungChecklistModal
          open={showXRechnungModal}
          onClose={() => setShowXRechnungModal(false)}
          invoice={{ ...invoice, ...computedTotals, currencyCode, currencySymbol }}
          profile={localProfile}
          onDownloaded={({ filename }) => {
            setShowXRechnungModal(false);
            setNotification({
              type: 'success',
              message: `Downloaded ${filename} (local EN 16931 / XRechnung 3.0 XML).`,
            });
          }}
          onError={(message) => {
            setNotification({ type: 'error', message });
          }}
        />
      )}

      {showSmartPasteModal && (
        <SmartPasteModal
          open={showSmartPasteModal}
          onClose={() => setShowSmartPasteModal(false)}
          onApply={(result) => applySmartPaste(result, 'modal')}
        />
      )}

      {mode === 'guest' && turnstile.widget}
    </div>
  );
}
