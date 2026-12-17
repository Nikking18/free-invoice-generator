'use client';

import React, { useState, useMemo, useEffect } from 'react';
import Link from 'next/link';
import {
  Invoice,
  Client,
  ReusableItem,
  BusinessProfile,
  LineItem,
  InvoiceStatus,
  PdfTemplateStyle,
  InvoiceLanguage,
  UNIT_TYPES,
  PAYMENT_TERMS_OPTIONS,
  CURRENCIES,
  ALL_TEMPLATE_STYLES,
  getProfileLogoSrc,
} from '../lib/types';
import { InvoicePreview } from './InvoicePreview';
import {
  calculateInvoiceTotals,
  calculateLineItemTotal,
  formatCurrency,
  getInvoiceCurrency,
} from '../lib/calculations';
import { computeDueDate } from '../lib/invoiceDefaults';
import { getEntitlements, isProTemplate, isTemplateAllowed } from '../lib/entitlements';
import {
  downloadInvoicePdf,
  PdfDownloadError,
  type PdfQuotaState,
  type QuotaInfo,
} from '../lib/pdfClient';
import { flushDraftInvoice } from '../lib/draft';
import { GUEST_PLAN_INFO, RepoError, type WorkspaceMode, type WorkspacePlanInfo } from '../lib/repo/types';
import { getSanitizedClientName } from '../lib/utils';
import { useTranslation } from '../lib/i18n/LanguageContext';
import { QuotaBanner } from './QuotaBanner';
import { CloudCapAlert, type CloudCapResource } from './CloudCapBanner';
import { SendInvoiceModal } from './SendInvoiceModal';
import { useTurnstile } from './TurnstileWidget';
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
  Globe,
  Send,
  Eye,
  PenLine,
  Lock,
  X,
} from 'lucide-react';

interface InvoiceBuilderProps {
  initialInvoice: Invoice;
  businessProfile: BusinessProfile;
  clients: Client[];
  items: ReusableItem[];
  mode?: WorkspaceMode;
  planInfo?: WorkspacePlanInfo;
  quotaState?: PdfQuotaState;
  onQuotaUpdated?: (quota?: QuotaInfo) => void;
  onSaveInvoice: (invoice: Invoice) => Promise<Invoice>;
  onSaveClient: (client: Client) => Promise<Client>;
  onNewInvoice: () => void;
  onChangeInvoice?: (invoice: Invoice) => void;
}

const TEMPLATE_SWATCH_META: Record<
  PdfTemplateStyle,
  { label: string; desc: string }
> = {
  classic: { label: 'Classic', desc: 'Serif letterhead' },
  minimal: { label: 'Minimal', desc: 'Swiss airy' },
  compact: { label: 'Compact', desc: '3-col B2B' },
  modern: { label: 'Modern', desc: 'Accent bar' },
  bold: { label: 'Bold', desc: 'Dark banner' },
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
    <div className="w-8 h-9 rounded border border-slate-200 bg-white overflow-hidden flex flex-col shrink-0">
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

const INPUT_CLS =
  'w-full rounded-lg border border-slate-200 bg-white text-slate-900 px-3 py-2 text-xs transition-colors focus:outline-none focus:border-slate-900 focus:ring-2 focus:ring-slate-900/10';
const LABEL_CLS = 'block text-[11px] font-semibold text-slate-600 mb-1.5';

export function InvoiceBuilder({
  initialInvoice,
  businessProfile,
  clients,
  items,
  mode = 'guest',
  planInfo = GUEST_PLAN_INFO,
  quotaState,
  onQuotaUpdated,
  onSaveInvoice,
  onSaveClient,
  onNewInvoice,
  onChangeInvoice,
}: InvoiceBuilderProps) {
  const { t } = useTranslation();

  const [invoice, setInvoice] = useState<Invoice>(() => {
    const cur = getInvoiceCurrency(initialInvoice, businessProfile);
    return {
      ...initialInvoice,
      templateStyle: initialInvoice.templateStyle || businessProfile.defaultTemplateStyle || 'classic',
      invoiceLanguage: initialInvoice.invoiceLanguage || businessProfile.defaultInvoiceLanguage || 'en',
      currencyCode: cur.code,
      currencySymbol: cur.symbol,
    };
  });
  const [prevInitialInvoice, setPrevInitialInvoice] = useState<Invoice>(initialInvoice);
  const [saveManualClient, setSaveManualClient] = useState<boolean>(false);
  const [selectedClientId, setSelectedClientId] = useState<string>(initialInvoice.clientId || '');
  const [selectedPresetId, setSelectedPresetId] = useState<string>('');
  const [mobileView, setMobileView] = useState<'edit' | 'preview'>('edit');

  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [isDownloadingPdf, setIsDownloadingPdf] = useState<boolean>(false);
  const [showSendModal, setShowSendModal] = useState<boolean>(false);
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

  const { code: currencyCode, symbol: currencySymbol } = getInvoiceCurrency(invoice, businessProfile);
  const entitlements = getEntitlements(planInfo.effectivePlan);
  const turnstile = useTurnstile();

  const brandAccent =
    businessProfile.brandAccentColor && /^#[0-9a-fA-F]{6}$/.test(businessProfile.brandAccentColor)
      ? businessProfile.brandAccentColor
      : '#047857';

  // Report every edit upward so switching tabs or refreshing never loses unsaved work
  useEffect(() => {
    onChangeInvoice?.(invoice);
  }, [invoice, onChangeInvoice]);

  // Adjust state when initialInvoice prop changes
  if (prevInitialInvoice !== initialInvoice) {
    const cur = getInvoiceCurrency(initialInvoice, businessProfile);
    setPrevInitialInvoice(initialInvoice);
    setInvoice({
      ...initialInvoice,
      templateStyle: initialInvoice.templateStyle || businessProfile.defaultTemplateStyle || 'classic',
      invoiceLanguage: initialInvoice.invoiceLanguage || businessProfile.defaultInvoiceLanguage || 'en',
      currencyCode: cur.code,
      currencySymbol: cur.symbol,
    });
    setSelectedClientId(initialInvoice.clientId || '');
  }

  // Memoize invoice totals
  const computedTotals = useMemo(() => {
    return calculateInvoiceTotals(
      invoice.lineItems,
      invoice.invoiceDiscountType,
      invoice.invoiceDiscountValue,
      invoice.taxRate,
      invoice.shippingFee,
      invoice.amountPaid,
      invoice.status
    );
  }, [
    invoice.lineItems,
    invoice.invoiceDiscountType,
    invoice.invoiceDiscountValue,
    invoice.taxRate,
    invoice.shippingFee,
    invoice.amountPaid,
    invoice.status,
  ]);

  const handleStyleChange = (style: PdfTemplateStyle) => {
    setInvoice((prev) => ({ ...prev, templateStyle: style }));
  };

  const handleInvoiceLanguageChange = (lang: InvoiceLanguage) => {
    setInvoice((prev) => ({ ...prev, invoiceLanguage: lang }));
  };

  const handleCurrencyChange = (code: string) => {
    const curr = CURRENCIES.find((c) => c.code === code);
    setInvoice((prev) => ({
      ...prev,
      currencyCode: code,
      currencySymbol: curr?.symbol || prev.currencySymbol,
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
    }
    const sanitizedClient = getSanitizedClientName(invoice.clientName);
    if (!sanitizedClient) {
      errors.push('Client name is required.');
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

    if (invoice.taxRate < 0) errors.push('Tax rate must be ≥ 0.');
    if (invoice.shippingFee < 0) errors.push('Shipping fee must be ≥ 0.');
    if (invoice.amountPaid < 0) errors.push('Amount paid must be ≥ 0.');

    setValidationErrors(errors);
    return errors.length === 0;
  };

  const handleSave = async () => {
    if (!validateInvoice()) {
      setNotification({ type: 'error', message: 'Please fix validation errors before saving.' });
      return;
    }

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

      const updatedInvoice: Invoice = {
        ...invoice,
        clientId: linkedClientId,
        currencyCode,
        currencySymbol,
        subtotal: computedTotals.subtotal,
        discountTotal: computedTotals.discountTotal,
        taxableSubtotal: computedTotals.taxableSubtotal,
        taxTotal: computedTotals.taxTotal,
        grandTotal: computedTotals.grandTotal,
        balanceDue: computedTotals.balanceDue,
        updatedAt: new Date().toISOString(),
      };

      const saved = await onSaveInvoice(updatedInvoice);
      setInvoice(saved);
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
          setNotification({ type: 'error', message: err.userMessage });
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
    const totals = calculateInvoiceTotals(
      invoice.lineItems,
      invoice.invoiceDiscountType,
      invoice.invoiceDiscountValue,
      invoice.taxRate,
      invoice.shippingFee,
      0,
      'Paid'
    );

    const updated: Invoice = {
      ...invoice,
      status: 'Paid' as InvoiceStatus,
      subtotal: totals.subtotal,
      discountTotal: totals.discountTotal,
      taxableSubtotal: totals.taxableSubtotal,
      taxTotal: totals.taxTotal,
      grandTotal: totals.grandTotal,
      amountPaid: totals.grandTotal,
      balanceDue: 0,
      updatedAt: new Date().toISOString(),
    };
    setCapAlert(null);
    try {
      const saved = await onSaveInvoice(updated);
      setInvoice(saved);
      setNotification({ type: 'success', message: 'Invoice marked as Paid!' });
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
        setNotification({ type: 'error', message: 'Failed to update invoice status.' });
      }
    }
  };

  const handleDuplicateInvoice = async () => {
    const totals = calculateInvoiceTotals(
      invoice.lineItems,
      invoice.invoiceDiscountType,
      invoice.invoiceDiscountValue,
      invoice.taxRate,
      invoice.shippingFee,
      0,
      'Draft'
    );

    const dupNum = invoice.invoiceNumber.endsWith('-COPY')
      ? `${invoice.invoiceNumber.replace('-COPY', '')}-COPY-${Math.floor(Math.random() * 100)}`
      : `${invoice.invoiceNumber}-COPY`;

    const dup: Invoice = {
      ...invoice,
      id: `inv-${Date.now()}`,
      invoiceNumber: dupNum,
      status: 'Draft',
      amountPaid: 0,
      subtotal: totals.subtotal,
      discountTotal: totals.discountTotal,
      taxableSubtotal: totals.taxableSubtotal,
      taxTotal: totals.taxTotal,
      grandTotal: totals.grandTotal,
      balanceDue: totals.grandTotal,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    setCapAlert(null);
    try {
      const saved = await onSaveInvoice(dup);
      setInvoice(saved);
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
    }
  };

  const handleDirectPdfExport = async () => {
    if (!validateInvoice()) {
      setNotification({ type: 'error', message: 'Please fix validation errors before downloading PDF.' });
      return;
    }

    setIsDownloadingPdf(true);
    setNotification(null);

    try {
      const token = mode === 'guest' ? await turnstile.getToken() : undefined;
      const result = await downloadInvoicePdf({
        invoice: { ...invoice, ...computedTotals, currencyCode, currencySymbol },
        profile: businessProfile,
        turnstileToken: token,
        mode,
      });
      onQuotaUpdated?.(result.quota);
      setNotification({ type: 'success', message: t('msgPdfSuccess') });
    } catch (err) {
      if (err instanceof PdfDownloadError) {
        if (err.quota) onQuotaUpdated?.(err.quota);
        setNotification({
          type: 'error',
          message: err.userMessage,
          ctaHref: err.code === 'quota' && mode === 'guest' ? '/login?reason=guest_limit' : undefined,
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
      const updatedInvoice: Invoice = {
        ...invoice,
        currencyCode,
        currencySymbol,
        subtotal: computedTotals.subtotal,
        discountTotal: computedTotals.discountTotal,
        taxableSubtotal: computedTotals.taxableSubtotal,
        taxTotal: computedTotals.taxTotal,
        grandTotal: computedTotals.grandTotal,
        balanceDue: computedTotals.balanceDue,
        updatedAt: new Date().toISOString(),
      };
      const saved = await onSaveInvoice(updatedInvoice);
      setInvoice(saved);
      return saved;
    } catch {
      return null;
    }
  };

  const statusTone =
    invoice.status === 'Paid'
      ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
      : invoice.status === 'Overdue'
        ? 'bg-rose-50 text-rose-800 border-rose-200'
        : invoice.status === 'Viewed'
          ? 'bg-sky-50 text-sky-800 border-sky-200'
          : invoice.status === 'Sent'
            ? 'bg-slate-100 text-slate-700 border-slate-200'
            : 'bg-amber-50 text-amber-800 border-amber-200';

  return (
    <div className="space-y-5 font-sans">
      {/* Top Action Toolbar */}
      <div className="no-print bg-white border border-slate-200 rounded-xl px-4 py-3.5 sm:px-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <h2 className="text-sm sm:text-base font-bold text-slate-900 tracking-tight">
            {t('tabNewInvoice')}
          </h2>
          <span className="text-xs font-mono font-semibold text-slate-600 bg-slate-100 border border-slate-200 px-2 py-0.5 rounded-md tabular-nums">
            #{invoice.invoiceNumber || 'INV-0001'}
          </span>
          <span
            className={`px-2 py-0.5 text-[11px] font-semibold border rounded-full ${statusTone}`}
          >
            {invoice.status}
          </span>
          <span className="hidden sm:inline-flex items-center text-xs text-slate-400">·</span>
          <span className="hidden sm:inline-flex items-center text-xs font-mono font-bold text-slate-900 tabular-nums">
            {formatCurrency(computedTotals.grandTotal, currencyCode, currencySymbol)}
          </span>
        </div>

        {/* 3-Tier Action Hierarchy: Ghost Utilities -> Outlined Secondary -> Primary CTA */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onNewInvoice}
            className="inline-flex items-center gap-1.5 px-2.5 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
            title="Start new invoice"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>{t('btnReset')}</span>
          </button>

          <button
            type="button"
            onClick={handleDuplicateInvoice}
            className="inline-flex items-center gap-1.5 px-2.5 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
            title="Duplicate invoice"
          >
            <Copy className="w-3.5 h-3.5" />
            <span>{t('btnDuplicate')}</span>
          </button>

          <div className="hidden sm:block h-5 w-px bg-slate-200 mx-0.5" aria-hidden="true" />

          {invoice.status !== 'Paid' && (
            <button
              type="button"
              onClick={handleMarkAsPaid}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg transition-colors cursor-pointer"
            >
              <CheckCircle className="w-3.5 h-3.5 text-emerald-700" />
              <span>{t('btnMarkPaid')}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setShowSendModal(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-300 rounded-lg transition-colors cursor-pointer"
            title="Send via Email, WhatsApp or Hosted Link"
          >
            <Send className="w-3.5 h-3.5 text-emerald-700" />
            <span>Send</span>
          </button>

          <button
            type="button"
            onClick={handleDirectPdfExport}
            disabled={isDownloadingPdf}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-800 bg-white hover:bg-slate-50 border border-slate-300 rounded-lg transition-colors disabled:opacity-50 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-slate-700" />
            <span>{isDownloadingPdf ? t('btnGeneratingPdf') : t('btnDownloadPdf')}</span>
          </button>

          <button
            type="button"
            onClick={handleSave}
            disabled={isSaving}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg shadow-xs transition-colors disabled:opacity-50 cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{isSaving ? t('btnSaving') : t('btnSaveInvoice')}</span>
          </button>
        </div>
      </div>

      {/* Plan-aware PDF allowance & trial banner */}
      <QuotaBanner quotaState={quotaState} mode={mode} />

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
          <div className="flex items-center gap-2 font-semibold">
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>Please fix the following before continuing:</span>
          </div>
          <ul className="list-disc list-inside space-y-0.5 pl-1 text-rose-800">
            {validationErrors.map((err, i) => (
              <li key={i}>{err}</li>
            ))}
          </ul>
        </div>
      )}

      {/* Sticky Mobile / Tablet Segmented Switcher (< lg) */}
      <div className="lg:hidden no-print sticky top-2 z-20 bg-white/95 backdrop-blur-sm border border-slate-200 rounded-xl p-1.5 shadow-sm flex items-center justify-between gap-2">
        <div className="grid grid-cols-2 gap-1 flex-1">
          <button
            type="button"
            onClick={() => setMobileView('edit')}
            className={`inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
              mobileView === 'edit'
                ? 'bg-slate-900 text-white shadow-xs'
                : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
            }`}
          >
            <PenLine className="w-3.5 h-3.5" />
            <span>Edit Invoice</span>
          </button>
          <button
            type="button"
            onClick={() => setMobileView('preview')}
            className={`inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
              mobileView === 'preview'
                ? 'bg-slate-900 text-white shadow-xs'
                : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
            }`}
          >
            <Eye className="w-3.5 h-3.5" />
            <span>Live Preview</span>
          </button>
        </div>

        <div className="px-2.5 text-right shrink-0 border-l border-slate-200">
          <span className="block text-[9px] uppercase tracking-wider text-slate-500 font-semibold">
            Total
          </span>
          <span className="text-xs font-mono font-bold text-slate-900 tabular-nums">
            {formatCurrency(computedTotals.grandTotal, currencyCode, currencySymbol)}
          </span>
        </div>
      </div>

      {/* Main Split-Pane Grid: Form Editor (Left) & Drafting-Desk Live Preview (Right) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 xl:gap-8 items-start">
        {/* Editor Form Panel */}
        <div
          className={`no-print lg:col-span-6 space-y-5 ${
            mobileView === 'edit' ? 'block' : 'hidden lg:block'
          }`}
        >
          {/* Section 1: Client & Billing */}
          <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2.5">
                <span className="w-6 h-6 rounded-lg bg-slate-100 border border-slate-200 text-slate-700 font-mono text-xs font-bold inline-flex items-center justify-center">
                  1
                </span>
                <h3 className="text-sm font-bold text-slate-900">{t('secClientInfo').replace(/^\d+\.\s*/, '')}</h3>
              </div>
              {clients.length > 0 && (
                <span className="text-[11px] text-slate-500 font-mono tabular-nums">
                  {clients.length} saved
                </span>
              )}
            </div>

            <div>
              <label className={LABEL_CLS}>
                {t('lblSelectClient')}
              </label>
              <select
                value={selectedClientId}
                onChange={(e) => handleClientSelect(e.target.value)}
                aria-label={t('lblSelectClient')}
                className="w-full text-xs rounded-lg border border-slate-200 bg-slate-50 text-slate-900 px-3 py-2.5 focus:outline-none focus:border-slate-900 focus:bg-white transition-colors"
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
                <label className={LABEL_CLS}>
                  {t('lblClientName')} <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  value={invoice.clientName}
                  onChange={(e) => setInvoice({ ...invoice, clientName: e.target.value })}
                  placeholder="e.g. Sarah Jenkins"
                  aria-label={t('lblClientName')}
                  className={INPUT_CLS}
                />
              </div>

              <div>
                <label className={LABEL_CLS}>{t('lblCompany')}</label>
                <input
                  type="text"
                  value={invoice.clientCompany || ''}
                  onChange={(e) => setInvoice({ ...invoice, clientCompany: e.target.value })}
                  placeholder="e.g. Jenkins Studio LLC"
                  aria-label={t('lblCompany')}
                  className={INPUT_CLS}
                />
              </div>

              <div>
                <label className={LABEL_CLS}>{t('lblEmail')}</label>
                <input
                  type="email"
                  value={invoice.clientEmail || ''}
                  onChange={(e) => setInvoice({ ...invoice, clientEmail: e.target.value })}
                  placeholder="sarah@jenkins.com"
                  aria-label={t('lblEmail')}
                  className={INPUT_CLS}
                />
              </div>

              <div>
                <label className={LABEL_CLS}>{t('lblPhone')}</label>
                <input
                  type="text"
                  value={invoice.clientPhone || ''}
                  onChange={(e) => setInvoice({ ...invoice, clientPhone: e.target.value })}
                  placeholder="(555) 000-0000"
                  aria-label={t('lblPhone')}
                  className={INPUT_CLS}
                />
              </div>

              <div>
                <label className={LABEL_CLS}>{t('lblClientTaxId')}</label>
                <input
                  type="text"
                  value={invoice.clientTaxId || ''}
                  onChange={(e) => setInvoice({ ...invoice, clientTaxId: e.target.value })}
                  placeholder="e.g. GSTIN12345678 or XX-XXXXXXX"
                  aria-label={t('lblClientTaxId')}
                  className={`${INPUT_CLS} font-mono`}
                />
              </div>

              <div className="sm:col-span-2">
                <label className={LABEL_CLS}>{t('lblAddress')}</label>
                <textarea
                  rows={2}
                  value={invoice.clientAddress || ''}
                  onChange={(e) => setInvoice({ ...invoice, clientAddress: e.target.value })}
                  placeholder="450 Pine Ave&#10;Seattle, WA 98101"
                  aria-label={t('lblAddress')}
                  className={INPUT_CLS}
                />
              </div>
            </div>

            {!selectedClientId && invoice.clientName.trim() && (
              <label className="flex items-center gap-2 text-xs text-slate-700 pt-1 cursor-pointer">
                <input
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
              <h3 className="text-sm font-bold text-slate-900">
                {t('secInvoiceDetails').replace(/^\d+\.\s*/, '')}
              </h3>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-xs">
              <div>
                <label className={LABEL_CLS}>
                  {t('lblInvoiceNumber')} <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  value={invoice.invoiceNumber}
                  onChange={(e) => {
                    setInvoice({ ...invoice, invoiceNumber: e.target.value });
                    if (invoiceNumberError) setInvoiceNumberError(null);
                  }}
                  placeholder="INV-0001"
                  aria-label={t('lblInvoiceNumber')}
                  aria-invalid={Boolean(invoiceNumberError)}
                  className={`w-full font-mono tabular-nums rounded-lg border bg-white text-slate-900 px-3 py-2 text-xs focus:outline-none focus:ring-2 ${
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
                <label className={LABEL_CLS}>{t('lblStatus')}</label>
                <select
                  value={invoice.status}
                  onChange={(e) => setInvoice({ ...invoice, status: e.target.value as InvoiceStatus })}
                  aria-label={t('lblStatus')}
                  className={INPUT_CLS}
                >
                  <option value="Draft">Draft</option>
                  <option value="Sent">Sent</option>
                  <option value="Paid">Paid</option>
                  <option value="Overdue">Overdue</option>
                  <option value="Cancelled">Cancelled</option>
                </select>
              </div>

              <div>
                <label className={LABEL_CLS}>
                  {t('lblInvoiceDate')} <span className="text-rose-500">*</span>
                </label>
                <input
                  type="date"
                  value={invoice.date}
                  onChange={(e) => {
                    const date = e.target.value;
                    setInvoice((prev) => {
                      const term = PAYMENT_TERMS_OPTIONS.find((t) => t.label === prev.paymentTerms);
                      return {
                        ...prev,
                        date,
                        dueDate:
                          term && term.days >= 0 && date ? computeDueDate(date, prev.paymentTerms) : prev.dueDate,
                      };
                    });
                  }}
                  aria-label={t('lblInvoiceDate')}
                  className={`${INPUT_CLS} tabular-nums`}
                />
              </div>

              <div>
                <label className={LABEL_CLS}>{t('lblPaymentTerms')}</label>
                <select
                  value={invoice.paymentTerms}
                  onChange={(e) => handlePaymentTermsChange(e.target.value)}
                  aria-label={t('lblPaymentTerms')}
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
                <label className={LABEL_CLS}>{t('lblDueDate')}</label>
                <input
                  type="date"
                  value={invoice.dueDate}
                  onChange={(e) => setInvoice({ ...invoice, dueDate: e.target.value })}
                  aria-label={t('lblDueDate')}
                  className={`${INPUT_CLS} tabular-nums`}
                />
              </div>

              <div>
                <label className={LABEL_CLS}>Currency</label>
                <select
                  value={currencyCode}
                  onChange={(e) => handleCurrencyChange(e.target.value)}
                  aria-label="Invoice currency"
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
                <label className={`${LABEL_CLS} flex items-center gap-1.5`}>
                  <Globe className="w-3.5 h-3.5 text-slate-400" />
                  <span>{t('lblInvoiceLanguage')}</span>
                </label>
                <select
                  value={invoice.invoiceLanguage || 'en'}
                  onChange={(e) => handleInvoiceLanguageChange(e.target.value as InvoiceLanguage)}
                  aria-label={t('lblInvoiceLanguage')}
                  className={`${INPUT_CLS} font-medium`}
                >
                  <option value="en">English (EN)</option>
                  <option value="es">Español (ES)</option>
                  <option value="fr">Français (FR)</option>
                  <option value="de">Deutsch (DE)</option>
                </select>
              </div>

              <div>
                <label className={LABEL_CLS}>{t('lblPoNumber')}</label>
                <input
                  type="text"
                  value={invoice.poNumber || ''}
                  onChange={(e) => setInvoice({ ...invoice, poNumber: e.target.value })}
                  placeholder="PO-99182"
                  aria-label={t('lblPoNumber')}
                  className={`${INPUT_CLS} font-mono`}
                />
              </div>

              <div className="sm:col-span-2">
                <label className={LABEL_CLS}>{t('lblProjectTitle')}</label>
                <input
                  type="text"
                  value={invoice.projectTitle || ''}
                  onChange={(e) => setInvoice({ ...invoice, projectTitle: e.target.value })}
                  placeholder="e.g. Website Redesign Q3"
                  aria-label={t('lblProjectTitle')}
                  className={INPUT_CLS}
                />
              </div>
            </div>
          </section>

          {/* Section 3: Line Items */}
          <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2.5">
                <span className="w-6 h-6 rounded-lg bg-slate-100 border border-slate-200 text-slate-700 font-mono text-xs font-bold inline-flex items-center justify-center">
                  3
                </span>
                <h3 className="text-sm font-bold text-slate-900">
                  {t('secLineItems').replace(/^\d+\.\s*/, '')}
                </h3>
              </div>

              {items.length > 0 && (
                <div className="flex items-center gap-2 text-xs">
                  <select
                    value={selectedPresetId}
                    onChange={(e) => handleAddPresetItem(e.target.value)}
                    aria-label="Preset Item"
                    className="rounded-lg border border-slate-200 bg-slate-50 text-slate-900 px-2.5 py-1.5 text-xs focus:outline-none focus:border-slate-900"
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
                const lineTotal = calculateLineItemTotal(item);

                return (
                  <div
                    key={item.id || idx}
                    className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/70 space-y-3 transition-colors hover:border-slate-300"
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-mono text-[11px] font-semibold text-slate-500">
                        Line #{idx + 1}
                      </span>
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
                    </div>

                    <div>
                      <input
                        type="text"
                        value={item.description}
                        onChange={(e) => handleLineItemChange(idx, 'description', e.target.value)}
                        placeholder="Description of work, service, or product"
                        aria-label={`Item ${idx + 1} Description`}
                        className={`${INPUT_CLS} font-medium`}
                      />
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-12 gap-2.5 text-xs items-end">
                      <div className="sm:col-span-2">
                        <label className="block text-[11px] font-medium text-slate-600 mb-1">
                          {t('lblQuantity')}
                        </label>
                        <input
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
                          className="w-full rounded-lg border border-slate-200 bg-white text-slate-900 px-2.5 py-2 text-right font-mono tabular-nums focus:outline-none focus:border-slate-900"
                        />
                      </div>

                      <div className="sm:col-span-3">
                        <label className="block text-[11px] font-medium text-slate-600 mb-1">
                          {t('lblUnitType')}
                        </label>
                        <select
                          value={item.unitType}
                          onChange={(e) => handleLineItemChange(idx, 'unitType', e.target.value)}
                          aria-label={`Item ${idx + 1} Unit Type`}
                          className="w-full rounded-lg border border-slate-200 bg-white text-slate-900 px-2.5 py-2 focus:outline-none focus:border-slate-900"
                        >
                          {UNIT_TYPES.map((u) => (
                            <option key={u.value} value={u.value}>
                              {u.label}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="sm:col-span-3">
                        <label className="block text-[11px] font-medium text-slate-600 mb-1">
                          {t('lblUnitPrice')} ({currencySymbol})
                        </label>
                        <input
                          type="number"
                          step="any"
                          min="0"
                          value={item.unitPrice === 0 ? '' : item.unitPrice}
                          onChange={(e) =>
                            handleLineItemChange(
                              idx,
                              'unitPrice',
                              e.target.value === '' ? 0 : parseFloat(e.target.value) || 0
                            )
                          }
                          onFocus={(e) => e.target.select()}
                          placeholder="0.00"
                          aria-label={`Item ${idx + 1} Unit Price`}
                          className="w-full rounded-lg border border-slate-200 bg-white text-slate-900 px-2.5 py-2 text-right font-mono tabular-nums focus:outline-none focus:border-slate-900"
                        />
                      </div>

                      <div className="sm:col-span-2">
                        <label className="block text-[11px] font-medium text-slate-600 mb-1">
                          {t('lblDiscount')}
                        </label>
                        <input
                          type="number"
                          step="any"
                          min="0"
                          value={item.discount === 0 ? '' : item.discount}
                          onChange={(e) =>
                            handleLineItemChange(
                              idx,
                              'discount',
                              e.target.value === '' ? 0 : parseFloat(e.target.value) || 0
                            )
                          }
                          onFocus={(e) => e.target.select()}
                          placeholder="0.00"
                          aria-label={`Item ${idx + 1} Discount`}
                          className="w-full rounded-lg border border-slate-200 bg-white text-slate-900 px-2.5 py-2 text-right font-mono tabular-nums focus:outline-none focus:border-slate-900"
                        />
                      </div>

                      <div className="col-span-2 sm:col-span-2 flex sm:flex-col items-center sm:items-end justify-between gap-1.5 pt-1 sm:pt-0">
                        <button
                          type="button"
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

            <button
              type="button"
              onClick={handleAddLineItem}
              className="w-full py-2.5 border border-dashed border-slate-300 hover:border-slate-900 hover:bg-slate-50 rounded-xl text-xs font-semibold text-slate-700 hover:text-slate-900 flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>{t('btnAddCustomItem')}</span>
            </button>
          </section>

          {/* Section 4: Tax, Discount & Totals */}
          <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
            <div className="flex items-center gap-2.5 border-b border-slate-100 pb-3">
              <span className="w-6 h-6 rounded-lg bg-slate-100 border border-slate-200 text-slate-700 font-mono text-xs font-bold inline-flex items-center justify-center">
                4
              </span>
              <h3 className="text-sm font-bold text-slate-900">
                {t('secAdjustments').replace(/^\d+\.\s*/, '')}
              </h3>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-xs">
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-[11px] font-semibold text-slate-600">
                    {t('lblInvoiceDiscount')}
                  </label>
                  <div className="inline-flex rounded-lg border border-slate-200 overflow-hidden">
                    <button
                      type="button"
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
                  type="number"
                  step="any"
                  min="0"
                  value={invoice.invoiceDiscountValue === 0 ? '' : invoice.invoiceDiscountValue}
                  onChange={(e) =>
                    setInvoice({
                      ...invoice,
                      invoiceDiscountValue: e.target.value === '' ? 0 : parseFloat(e.target.value) || 0,
                    })
                  }
                  onFocus={(e) => e.target.select()}
                  placeholder={invoice.invoiceDiscountType === 'flat' ? '0.00' : '0 %'}
                  aria-label={t('lblInvoiceDiscount')}
                  className={`${INPUT_CLS} text-right font-mono tabular-nums`}
                />
              </div>

              <div>
                <label className={LABEL_CLS}>{t('lblTaxRate')}</label>
                <input
                  type="number"
                  step="any"
                  min="0"
                  value={invoice.taxRate === 0 ? '' : invoice.taxRate}
                  onChange={(e) =>
                    setInvoice({
                      ...invoice,
                      taxRate: e.target.value === '' ? 0 : parseFloat(e.target.value) || 0,
                    })
                  }
                  onFocus={(e) => e.target.select()}
                  placeholder="0.00"
                  aria-label={t('lblTaxRate')}
                  className={`${INPUT_CLS} text-right font-mono tabular-nums`}
                />
              </div>

              <div>
                <label className={LABEL_CLS}>
                  {t('lblShippingFee')} ({currencySymbol})
                </label>
                <input
                  type="number"
                  step="any"
                  min="0"
                  value={invoice.shippingFee === 0 ? '' : invoice.shippingFee}
                  onChange={(e) =>
                    setInvoice({
                      ...invoice,
                      shippingFee: e.target.value === '' ? 0 : parseFloat(e.target.value) || 0,
                    })
                  }
                  onFocus={(e) => e.target.select()}
                  placeholder="0.00"
                  aria-label={t('lblShippingFee')}
                  className={`${INPUT_CLS} text-right font-mono tabular-nums`}
                />
              </div>

              <div>
                <label className={LABEL_CLS}>
                  {t('lblAmountPaid')} ({currencySymbol})
                </label>
                <input
                  type="number"
                  step="any"
                  min="0"
                  value={invoice.amountPaid === 0 ? '' : invoice.amountPaid}
                  onChange={(e) =>
                    setInvoice({
                      ...invoice,
                      amountPaid: e.target.value === '' ? 0 : parseFloat(e.target.value) || 0,
                    })
                  }
                  onFocus={(e) => e.target.select()}
                  placeholder="0.00"
                  aria-label={t('lblAmountPaid')}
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
              {invoice.taxRate > 0 && (
                <div className="flex justify-between text-slate-600">
                  <span>Tax ({invoice.taxRate}%)</span>
                  <span className="font-mono tabular-nums font-medium text-slate-900">
                    {formatCurrency(computedTotals.taxTotal, currencyCode, currencySymbol)}
                  </span>
                </div>
              )}
              <div className="pt-2 border-t border-slate-200 flex justify-between items-baseline font-bold text-slate-900">
                <span>Total</span>
                <span className="font-mono tabular-nums text-sm">
                  {formatCurrency(computedTotals.grandTotal, currencyCode, currencySymbol)}
                </span>
              </div>
              {computedTotals.balanceDue !== computedTotals.grandTotal && (
                <div className="flex justify-between items-baseline font-semibold text-emerald-800">
                  <span>Balance Due</span>
                  <span className="font-mono tabular-nums">
                    {formatCurrency(computedTotals.balanceDue, currencyCode, currencySymbol)}
                  </span>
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
              <h3 className="text-sm font-bold text-slate-900">
                {t('secNotesTerms').replace(/^\d+\.\s*/, '')}
              </h3>
            </div>

            <div className="space-y-3.5 text-xs">
              <div>
                <label className={LABEL_CLS}>{t('lblNotes')}</label>
                <textarea
                  rows={2}
                  value={invoice.notes}
                  onChange={(e) => setInvoice({ ...invoice, notes: e.target.value })}
                  placeholder="Thank you for your business!"
                  aria-label={t('lblNotes')}
                  className={INPUT_CLS}
                />
              </div>

              <div>
                <label className={LABEL_CLS}>{t('lblPaymentInstructions')}</label>
                <textarea
                  rows={2}
                  value={invoice.paymentInstructions}
                  onChange={(e) => setInvoice({ ...invoice, paymentInstructions: e.target.value })}
                  placeholder="Pay via ACH, Wire, or Zelle..."
                  aria-label={t('lblPaymentInstructions')}
                  className={INPUT_CLS}
                />
              </div>

              <div>
                <label className={LABEL_CLS}>
                  Pay Now Link (Optional — Stripe Link, PayPal.me, UPI)
                </label>
                <input
                  type="url"
                  value={invoice.paymentLink || ''}
                  onChange={(e) => setInvoice({ ...invoice, paymentLink: e.target.value })}
                  placeholder="https://buy.stripe.com/... or https://paypal.me/..."
                  aria-label="Pay Now Link"
                  className={INPUT_CLS}
                />
              </div>

              <div>
                <label className={LABEL_CLS}>{t('lblTerms')}</label>
                <textarea
                  rows={2}
                  value={invoice.terms}
                  onChange={(e) => setInvoice({ ...invoice, terms: e.target.value })}
                  placeholder="Payment due within agreed terms."
                  aria-label={t('lblTerms')}
                  className={INPUT_CLS}
                />
              </div>
            </div>
          </section>
        </div>

        {/* Live Preview & Visual Template Selector Panel */}
        <div
          className={`lg:col-span-6 space-y-4 ${
            mobileView === 'preview' ? 'block' : 'hidden lg:block print:block'
          }`}
        >
          {/* Template Selector Swatch Card */}
          <div className="no-print bg-white border border-slate-200 rounded-xl p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-emerald-500" aria-hidden="true" />
                <span className="text-xs font-bold text-slate-900">{t('secLivePreview')}</span>
              </div>
              <span className="text-[11px] font-mono text-slate-500">
                {t('lblTemplateStyle')}:{' '}
                <strong className="text-slate-900 capitalize">{invoice.templateStyle || 'classic'}</strong>
              </span>
            </div>

            {/* 5 Visual Template Swatches */}
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
              {ALL_TEMPLATE_STYLES.map((style) => {
                const isActive = (invoice.templateStyle || 'classic') === style;
                const pro = isProTemplate(style);
                const locked = !isTemplateAllowed(planInfo.effectivePlan, style);
                const meta = TEMPLATE_SWATCH_META[style];
                return (
                  <button
                    key={style}
                    type="button"
                    onClick={() => handleStyleChange(style)}
                    className={`flex items-center gap-2 p-2 rounded-lg border text-left transition-all cursor-pointer ${
                      isActive
                        ? 'border-slate-900 bg-slate-50 ring-1 ring-slate-900'
                        : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/50'
                    }`}
                  >
                    <TemplateMiniSwatch style={style} active={isActive} accent={brandAccent} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1">
                        <span className="text-[11px] font-semibold text-slate-900 truncate">
                          {meta.label}
                        </span>
                        {locked && (
                          <Lock className="w-2.5 h-2.5 text-amber-600 shrink-0" aria-label="Pro template" />
                        )}
                      </div>
                      <span className="block text-[9px] text-slate-500 truncate">
                        {locked
                          ? 'Pro'
                          : pro && planInfo.isTrial
                            ? 'Trial'
                            : meta.desc}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>

            {(() => {
              const activeStyle = invoice.templateStyle || 'classic';
              const activeLocked = !isTemplateAllowed(planInfo.effectivePlan, activeStyle);
              const hasLogo = Boolean(getProfileLogoSrc(businessProfile));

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

          {/* Matte #EAEFF5 Drafting-Desk Backdrop */}
          <div className="lg:sticky lg:top-20 bg-[#EAEFF5] border border-slate-200/80 rounded-xl p-3 sm:p-5 print:bg-transparent print:border-0 print:p-0">
            <InvoicePreview
              invoice={invoice}
              businessProfile={businessProfile}
              watermark={entitlements.watermark}
              logoOnExport={entitlements.logoOnExport}
            />
          </div>
        </div>
      </div>

      <SendInvoiceModal
        open={showSendModal}
        invoice={invoice}
        businessProfile={businessProfile}
        mode={mode}
        planInfo={planInfo}
        onClose={() => setShowSendModal(false)}
        onEnsureSaved={ensureSavedForSend}
        onStatusUpdated={(_id, nextStatus) => {
          setInvoice((prev) => ({ ...prev, status: nextStatus }));
        }}
      />

      {mode === 'guest' && turnstile.widget}
    </div>
  );
}
