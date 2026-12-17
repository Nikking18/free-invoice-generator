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
import { calculateInvoiceTotals, calculateLineItemTotal, formatCurrency, getInvoiceCurrency } from '../lib/calculations';
import { computeDueDate } from '../lib/invoiceDefaults';
import { getEntitlements, isProTemplate, isTemplateAllowed } from '../lib/entitlements';
import { downloadInvoicePdf, PdfDownloadError, type PdfQuotaState, type QuotaInfo } from '../lib/pdfClient';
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
  Sparkles,
  RotateCcw,
  UserPlus,
  AlertCircle,
  Layout,
  Globe,
  Send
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

  // Handle style change
  const handleStyleChange = (style: PdfTemplateStyle) => {
    setInvoice((prev) => ({ ...prev, templateStyle: style }));
  };

  // Handle invoice output language change
  const handleInvoiceLanguageChange = (lang: InvoiceLanguage) => {
    setInvoice((prev) => ({ ...prev, invoiceLanguage: lang }));
  };

  // Per-invoice currency (snapshotted on the invoice so changing Settings never alters past invoices)
  const handleCurrencyChange = (code: string) => {
    const curr = CURRENCIES.find((c) => c.code === code);
    setInvoice((prev) => ({ ...prev, currencyCode: code, currencySymbol: curr?.symbol || prev.currencySymbol }));
  };

  // Recalculate due date if payment terms change
  const handlePaymentTermsChange = (terms: string) => {
    const termObj = PAYMENT_TERMS_OPTIONS.find(t => t.label === terms);
    setInvoice(prev => ({
      ...prev,
      paymentTerms: terms,
      dueDate: termObj && termObj.days >= 0 ? computeDueDate(prev.date, terms) : prev.dueDate,
    }));
  };

  // Client dropdown selection
  const handleClientSelect = (clientId: string) => {
    setSelectedClientId(clientId);
    if (!clientId) {
      setInvoice(prev => ({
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

    const client = clients.find(c => c.id === clientId);
    if (client) {
      setInvoice(prev => ({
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

  // Line item handlers
  const handleLineItemChange = (index: number, field: keyof LineItem, value: unknown) => {
    setInvoice(prev => {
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
    setInvoice(prev => ({
      ...prev,
      lineItems: [...prev.lineItems, newItem],
    }));
  };

  const handleAddPresetItem = (presetId: string) => {
    if (!presetId) return;
    const item = items.find(i => i.id === presetId);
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

    setInvoice(prev => ({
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

    setInvoice(prev => {
      const updated = [...prev.lineItems];
      updated.splice(index + 1, 0, dupItem);
      return { ...prev, lineItems: updated };
    });
  };

  const handleRemoveLineItem = (index: number) => {
    setInvoice(prev => ({
      ...prev,
      lineItems: prev.lineItems.filter((_, i) => i !== index),
    }));
  };

  // Validation before saving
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

  // Save handler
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
        const newClient: Client = {
          id: `client-${Date.now()}`,
          name: invoice.clientName,
          company: invoice.clientCompany,
          email: invoice.clientEmail || '',
          phone: invoice.clientPhone,
          taxId: invoice.clientTaxId,
          address: invoice.clientAddress,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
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

  // Mark as Paid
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

  // Duplicate Invoice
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

  // Server-side PDF download (watermark, logo and plan limits are enforced on the server)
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
        setNotification({ type: 'error', message: 'Failed to export PDF. Please check your connection and try again.' });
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

  return (
    <div className="space-y-6 font-sans">
      {/* Top Action Bar - Responsive Toolbar */}
      <div className="no-print bg-white border border-gray-200 rounded-sm p-4 shadow-xs flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center space-x-2">
          <h2 className="text-sm font-bold text-gray-900 uppercase tracking-tight flex items-center gap-2">
            <span>{t('tabNewInvoice')}</span>
            <span className="text-xs font-mono font-normal text-gray-500">
              #{invoice.invoiceNumber || 'INV-0001'}
            </span>
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={onNewInvoice}
            className="flex items-center space-x-1 px-3 py-1.5 text-xs font-medium text-gray-700 bg-white hover:bg-gray-50 border border-gray-200 rounded-sm transition-colors"
            title="Start new invoice"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>{t('btnReset')}</span>
          </button>

          <button
            onClick={handleDuplicateInvoice}
            className="flex items-center space-x-1 px-3 py-1.5 text-xs font-medium text-gray-700 bg-white hover:bg-gray-50 border border-gray-200 rounded-sm transition-colors"
            title="Duplicate invoice"
          >
            <Copy className="w-3.5 h-3.5" />
            <span>{t('btnDuplicate')}</span>
          </button>

          {invoice.status !== 'Paid' && (
            <button
              onClick={handleMarkAsPaid}
              className="flex items-center space-x-1 px-3 py-1.5 text-xs font-bold uppercase tracking-wider text-emerald-800 bg-emerald-50 hover:bg-emerald-100 rounded-sm transition-colors border border-emerald-300"
            >
              <CheckCircle className="w-3.5 h-3.5 text-emerald-600" />
              <span>{t('btnMarkPaid')}</span>
            </button>
          )}

          <button
            onClick={() => setShowSendModal(true)}
            className="flex items-center space-x-1 px-3.5 py-1.5 text-xs font-bold text-emerald-900 bg-emerald-50 hover:bg-emerald-100 border border-emerald-300 rounded-sm transition-colors cursor-pointer"
            title="Send via Email, WhatsApp or Hosted Link"
          >
            <Send className="w-3.5 h-3.5 text-emerald-700" />
            <span>Send</span>
          </button>

          <button
            onClick={handleDirectPdfExport}
            disabled={isDownloadingPdf}
            className="flex items-center space-x-1 px-3.5 py-1.5 text-xs font-semibold text-gray-800 bg-gray-100 hover:bg-gray-200 border border-gray-300 rounded-sm transition-colors disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5 text-gray-900" />
            <span>{isDownloadingPdf ? t('btnGeneratingPdf') : t('btnDownloadPdf')}</span>
          </button>

          <button
            onClick={handleSave}
            disabled={isSaving}
            className="flex items-center space-x-1.5 px-4 py-1.5 text-xs font-bold uppercase tracking-wider text-white bg-gray-900 hover:bg-gray-800 rounded-sm shadow-xs transition-colors disabled:opacity-50"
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
          className={`no-print p-3 rounded-sm border text-xs flex flex-wrap items-center justify-between gap-2 ${
            notification.type === 'success'
              ? 'bg-emerald-50 text-emerald-900 border-emerald-300'
              : 'bg-rose-50 text-rose-900 border-rose-300'
          }`}
        >
          <div className="flex items-center space-x-2">
            {notification.type === 'success' ? (
              <CheckCircle className="w-4 h-4 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" />
            )}
            <span>{notification.message}</span>
            {notification.ctaHref && notification.ctaLabel && (
              <Link
                href={notification.ctaHref}
                onClick={() => flushDraftInvoice()}
                className="ml-1 inline-flex items-center px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider text-white bg-gray-900 hover:bg-gray-800 rounded-sm transition-colors"
              >
                {notification.ctaLabel} →
              </Link>
            )}
          </div>
          <button onClick={() => setNotification(null)} className="text-gray-400 hover:text-gray-600 cursor-pointer">
            ✕
          </button>
        </div>
      )}

      {validationErrors.length > 0 && (
        <div className="no-print p-3.5 rounded-sm bg-rose-50 border border-rose-300 text-xs text-rose-900 space-y-1">
          <div className="flex items-center space-x-1.5 font-bold uppercase tracking-wider text-[11px]">
            <AlertCircle className="w-4 h-4 text-rose-600" />
            <span>Please fix the following validation items:</span>
          </div>
          <ul className="list-disc list-inside space-y-0.5 pl-1">
            {validationErrors.map((err, i) => (
              <li key={i}>{err}</li>
            ))}
          </ul>
        </div>
      )}

      {/* Main Grid: Form Editor (Left) & Live Preview + Style Selector (Right) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        {/* Editor Form Panel (Col 6) */}
        <div className="no-print lg:col-span-6 space-y-6">
          {/* Section 1: Client Selector */}
          <div className="bg-white border border-gray-200 rounded-sm p-5 space-y-4 shadow-xs">
            <div className="flex items-center justify-between border-b border-gray-100 pb-3">
              <h3 className="text-xs font-bold uppercase tracking-widest text-gray-900 flex items-center gap-2">
                <span>{t('secClientInfo')}</span>
              </h3>
              {clients.length > 0 && (
                <span className="text-[11px] text-gray-500 font-mono">{clients.length} saved</span>
              )}
            </div>

            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-gray-600 mb-1">
                {t('lblSelectClient')} <span className="text-rose-500">*</span>
              </label>
              <select
                value={selectedClientId}
                onChange={(e) => handleClientSelect(e.target.value)}
                aria-label={t('lblSelectClient')}
                className="w-full text-xs rounded-sm border border-gray-200 bg-gray-50 text-gray-900 p-2.5 focus:outline-none focus:border-gray-900"
              >
                <option value="">-- Enter Client Details Manually --</option>
                {clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} {c.company ? `(${c.company})` : ''}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-gray-600 mb-1">
                  {t('lblClientName')} <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  value={invoice.clientName}
                  onChange={(e) => setInvoice({ ...invoice, clientName: e.target.value })}
                  placeholder="e.g. Sarah Jenkins"
                  aria-label={t('lblClientName')}
                  className="w-full rounded-sm border border-gray-200 bg-white text-gray-900 p-2 focus:outline-none focus:border-gray-900"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-gray-600 mb-1">
                  {t('lblCompany')}
                </label>
                <input
                  type="text"
                  value={invoice.clientCompany || ''}
                  onChange={(e) => setInvoice({ ...invoice, clientCompany: e.target.value })}
                  placeholder="e.g. Freelance Marketing"
                  aria-label={t('lblCompany')}
                  className="w-full rounded-sm border border-gray-200 bg-white text-gray-900 p-2 focus:outline-none focus:border-gray-900"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-gray-600 mb-1">
                  {t('lblEmail')}
                </label>
                <input
                  type="email"
                  value={invoice.clientEmail || ''}
                  onChange={(e) => setInvoice({ ...invoice, clientEmail: e.target.value })}
                  placeholder="sarah@jenkins.com"
                  aria-label={t('lblEmail')}
                  className="w-full rounded-sm border border-gray-200 bg-white text-gray-900 p-2 focus:outline-none focus:border-gray-900"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-gray-600 mb-1">
                  {t('lblPhone')}
                </label>
                <input
                  type="text"
                  value={invoice.clientPhone || ''}
                  onChange={(e) => setInvoice({ ...invoice, clientPhone: e.target.value })}
                  placeholder="(555) 000-0000"
                  aria-label={t('lblPhone')}
                  className="w-full rounded-sm border border-gray-200 bg-white text-gray-900 p-2 focus:outline-none focus:border-gray-900"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-gray-600 mb-1">
                  {t('lblClientTaxId')}
                </label>
                <input
                  type="text"
                  value={invoice.clientTaxId || ''}
                  onChange={(e) => setInvoice({ ...invoice, clientTaxId: e.target.value })}
                  placeholder="e.g. GSTIN12345678 or XX-XXXXXXX"
                  aria-label={t('lblClientTaxId')}
                  className="w-full rounded-sm border border-gray-200 bg-white text-gray-900 p-2 focus:outline-none focus:border-gray-900"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-[10px] font-bold uppercase tracking-wider text-gray-600 mb-1">
                  {t('lblAddress')}
                </label>
                <textarea
                  rows={2}
                  value={invoice.clientAddress || ''}
                  onChange={(e) => setInvoice({ ...invoice, clientAddress: e.target.value })}
                  placeholder="450 Pine Ave&#10;Seattle, WA 98101"
                  aria-label={t('lblAddress')}
                  className="w-full rounded-sm border border-gray-200 bg-white text-gray-900 p-2 focus:outline-none focus:border-gray-900"
                />
              </div>
            </div>

            {!selectedClientId && invoice.clientName.trim() && (
              <label className="flex items-center space-x-2 text-xs text-gray-700 pt-1">
                <input
                  type="checkbox"
                  checked={saveManualClient}
                  onChange={(e) => setSaveManualClient(e.target.checked)}
                  className="rounded-sm border-gray-300 text-gray-900 focus:ring-gray-900"
                />
                <span className="flex items-center gap-1 font-medium">
                  <UserPlus className="w-3.5 h-3.5 text-gray-900" />
                  Save this client to client library
                </span>
              </label>
            )}
          </div>

          {/* Section 2: Invoice Metadata & Output Language */}
          <div className="bg-white border border-gray-200 rounded-sm p-5 space-y-4 shadow-xs">
            <h3 className="text-xs font-bold uppercase tracking-widest text-gray-900 border-b border-gray-100 pb-3">
              {t('secInvoiceDetails')}
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-gray-600 mb-1">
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
                  className={`w-full font-mono rounded-sm border bg-white text-gray-900 p-2 focus:outline-none ${
                    invoiceNumberError
                      ? 'border-rose-500 focus:border-rose-600'
                      : 'border-gray-200 focus:border-gray-900'
                  }`}
                />
                {invoiceNumberError && (
                  <p className="text-[11px] text-rose-700 mt-1">{invoiceNumberError}</p>
                )}
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-gray-600 mb-1">
                  {t('lblStatus')}
                </label>
                <select
                  value={invoice.status}
                  onChange={(e) => setInvoice({ ...invoice, status: e.target.value as InvoiceStatus })}
                  aria-label={t('lblStatus')}
                  className="w-full rounded-sm border border-gray-200 bg-white text-gray-900 p-2 focus:outline-none focus:border-gray-900"
                >
                  <option value="Draft">Draft</option>
                  <option value="Sent">Sent</option>
                  <option value="Paid">Paid</option>
                  <option value="Overdue">Overdue</option>
                  <option value="Cancelled">Cancelled</option>
                </select>
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-gray-600 mb-1">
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
                        dueDate: term && term.days >= 0 && date ? computeDueDate(date, prev.paymentTerms) : prev.dueDate,
                      };
                    });
                  }}
                  aria-label={t('lblInvoiceDate')}
                  className="w-full rounded-sm border border-gray-200 bg-white text-gray-900 p-2 focus:outline-none focus:border-gray-900"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-gray-600 mb-1">
                  {t('lblPaymentTerms')}
                </label>
                <select
                  value={invoice.paymentTerms}
                  onChange={(e) => handlePaymentTermsChange(e.target.value)}
                  aria-label={t('lblPaymentTerms')}
                  className="w-full rounded-sm border border-gray-200 bg-white text-gray-900 p-2 focus:outline-none focus:border-gray-900"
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
                  {t('lblDueDate')}
                </label>
                <input
                  type="date"
                  value={invoice.dueDate}
                  onChange={(e) => setInvoice({ ...invoice, dueDate: e.target.value })}
                  aria-label={t('lblDueDate')}
                  className="w-full rounded-sm border border-gray-200 bg-white text-gray-900 p-2 focus:outline-none focus:border-gray-900"
                />
              </div>

              {/* Per-invoice currency */}
              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-gray-600 mb-1">
                  Currency
                </label>
                <select
                  value={currencyCode}
                  onChange={(e) => handleCurrencyChange(e.target.value)}
                  aria-label="Invoice currency"
                  className="w-full rounded-sm border border-gray-200 bg-white text-gray-900 p-2 font-medium focus:outline-none focus:border-gray-900"
                >
                  {CURRENCIES.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>

              {/* Invoice Output Language Selector */}
              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-gray-600 mb-1 flex items-center gap-1">
                  <Globe className="w-3 h-3 text-gray-500" />
                  <span>{t('lblInvoiceLanguage')}</span>
                </label>
                <select
                  value={invoice.invoiceLanguage || 'en'}
                  onChange={(e) => handleInvoiceLanguageChange(e.target.value as InvoiceLanguage)}
                  aria-label={t('lblInvoiceLanguage')}
                  className="w-full rounded-sm border border-gray-200 bg-white text-gray-900 p-2 font-medium focus:outline-none focus:border-gray-900"
                >
                  <option value="en">English (EN)</option>
                  <option value="es">Español (ES)</option>
                  <option value="fr">Français (FR)</option>
                  <option value="de">Deutsch (DE)</option>
                </select>
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-gray-600 mb-1">
                  {t('lblPoNumber')}
                </label>
                <input
                  type="text"
                  value={invoice.poNumber || ''}
                  onChange={(e) => setInvoice({ ...invoice, poNumber: e.target.value })}
                  placeholder="PO-99182"
                  aria-label={t('lblPoNumber')}
                  className="w-full rounded-sm border border-gray-200 bg-white text-gray-900 p-2 focus:outline-none focus:border-gray-900 font-mono"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-gray-600 mb-1">
                  {t('lblProjectTitle')}
                </label>
                <input
                  type="text"
                  value={invoice.projectTitle || ''}
                  onChange={(e) => setInvoice({ ...invoice, projectTitle: e.target.value })}
                  placeholder="e.g. Website Redesign Q3"
                  aria-label={t('lblProjectTitle')}
                  className="w-full rounded-sm border border-gray-200 bg-white text-gray-900 p-2 focus:outline-none focus:border-gray-900"
                />
              </div>
            </div>
          </div>

          {/* Section 3: Line Items */}
          <div className="bg-white border border-gray-200 rounded-sm p-5 space-y-4 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-100 pb-3">
              <h3 className="text-xs font-bold uppercase tracking-widest text-gray-900 flex items-center gap-2">
                <span>{t('secLineItems')}</span>
              </h3>

              {items.length > 0 && (
                <div className="flex items-center space-x-2 text-xs">
                  <span className="text-gray-500 text-[11px] hidden sm:inline uppercase font-bold tracking-wider">Preset:</span>
                  <select
                    value={selectedPresetId}
                    onChange={(e) => handleAddPresetItem(e.target.value)}
                    aria-label="Preset Item"
                    className="rounded-sm border border-gray-200 bg-gray-50 text-gray-900 p-1.5 text-xs"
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

            {/* Item Rows - Responsive Overflow */}
            <div className="space-y-4 overflow-x-auto">
              {invoice.lineItems.length === 0 && (
                <div className="p-4 rounded-sm bg-rose-50 border border-rose-200 text-rose-900 text-xs flex items-center space-x-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>At least one line item is required. Click &quot;+ Add Custom Item&quot; or choose from library.</span>
                </div>
              )}
              {invoice.lineItems.map((item, idx) => {
                const lineTotal = calculateLineItemTotal(item);

                return (
                  <div
                    key={item.id || idx}
                    className="p-3.5 rounded-sm border border-gray-200 bg-gray-50 space-y-3 relative group"
                  >
                    <div className="flex items-center justify-between text-xs font-bold uppercase tracking-wider text-gray-600">
                      <span>Item #{idx + 1}</span>
                      <div className="flex items-center space-x-2">
                        <button
                          type="button"
                          onClick={() => handleDuplicateLineItem(idx)}
                          className="p-1 text-gray-500 hover:text-gray-900 transition-colors"
                          title="Duplicate line item"
                        >
                          <Copy className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRemoveLineItem(idx)}
                          className="p-1 text-gray-500 hover:text-rose-600 transition-colors"
                          title="Remove line item"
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
                        className="w-full text-xs font-medium rounded-sm border border-gray-200 bg-white text-gray-900 p-2 focus:outline-none focus:border-gray-900"
                      />
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs min-w-[280px]">
                      <div>
                        <label className="block text-[10px] font-bold uppercase tracking-wider text-gray-600 mb-0.5">{t('lblQuantity')}</label>
                        <input
                          type="number"
                          step="any"
                          min="0"
                          value={item.quantity === 0 ? '' : item.quantity}
                          onChange={(e) => handleLineItemChange(idx, 'quantity', e.target.value === '' ? 0 : parseFloat(e.target.value) || 0)}
                          onFocus={(e) => e.target.select()}
                          placeholder="1"
                          aria-label={`Item ${idx + 1} Quantity`}
                          className="w-full rounded-sm border border-gray-200 bg-white text-gray-900 p-1.5 text-center font-mono"
                        />
                      </div>

                      <div>
                        <label className="block text-[10px] font-bold uppercase tracking-wider text-gray-600 mb-0.5">{t('lblUnitType')}</label>
                        <select
                          value={item.unitType}
                          onChange={(e) => handleLineItemChange(idx, 'unitType', e.target.value)}
                          aria-label={`Item ${idx + 1} Unit Type`}
                          className="w-full rounded-sm border border-gray-200 bg-white text-gray-900 p-1.5"
                        >
                          {UNIT_TYPES.map((u) => (
                            <option key={u.value} value={u.value}>
                              {u.label}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="block text-[10px] font-bold uppercase tracking-wider text-gray-600 mb-0.5">{t('lblUnitPrice')} ({currencySymbol})</label>
                        <input
                          type="number"
                          step="any"
                          min="0"
                          value={item.unitPrice === 0 ? '' : item.unitPrice}
                          onChange={(e) => handleLineItemChange(idx, 'unitPrice', e.target.value === '' ? 0 : parseFloat(e.target.value) || 0)}
                          onFocus={(e) => e.target.select()}
                          placeholder="0.00"
                          aria-label={`Item ${idx + 1} Unit Price`}
                          className="w-full rounded-sm border border-gray-200 bg-white text-gray-900 p-1.5 text-right font-mono"
                        />
                      </div>

                      <div>
                        <label className="block text-[10px] font-bold uppercase tracking-wider text-gray-600 mb-0.5">{t('lblDiscount')} ({currencySymbol})</label>
                        <input
                          type="number"
                          step="any"
                          min="0"
                          value={item.discount === 0 ? '' : item.discount}
                          onChange={(e) => handleLineItemChange(idx, 'discount', e.target.value === '' ? 0 : parseFloat(e.target.value) || 0)}
                          onFocus={(e) => e.target.select()}
                          placeholder="0.00"
                          aria-label={`Item ${idx + 1} Discount`}
                          className="w-full rounded-sm border border-gray-200 bg-white text-gray-900 p-1.5 text-right font-mono"
                        />
                      </div>

                      <div className="col-span-2 sm:col-span-1 flex flex-col justify-end">
                        <div className="flex items-center justify-between sm:justify-end gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() => handleLineItemChange(idx, 'taxable', !item.taxable)}
                            className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider transition-colors cursor-pointer ${
                              item.taxable
                                ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                                : 'bg-gray-100 text-gray-600 border border-gray-300'
                            }`}
                            title={item.taxable ? 'Item is taxable (click to change)' : 'Item is non-taxable (click to change)'}
                          >
                            {item.taxable ? '✓ Taxable' : 'Non-Taxable'}
                          </button>
                          <span className="font-bold font-mono text-gray-900">
                            {formatCurrency(lineTotal, currencyCode, currencySymbol)}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            <button
              type="button"
              onClick={handleAddLineItem}
              className="w-full py-2.5 border-2 border-dashed border-gray-300 hover:border-gray-900 rounded-sm text-xs font-bold uppercase tracking-widest text-gray-700 hover:text-gray-900 flex items-center justify-center space-x-1.5 transition-colors"
            >
              <Plus className="w-4 h-4" />
              <span>{t('btnAddCustomItem')}</span>
            </button>
          </div>

          {/* Section 4: Adjustments & Payment Totals */}
          <div className="bg-white border border-gray-200 rounded-sm p-5 space-y-4 shadow-xs">
            <h3 className="text-xs font-bold uppercase tracking-widest text-gray-900 border-b border-gray-100 pb-3">
              {t('secAdjustments')}
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-[10px] font-bold uppercase tracking-wider text-gray-600">
                    {t('lblInvoiceDiscount')}
                  </label>
                  <div className="inline-flex rounded-sm">
                    <button
                      type="button"
                      onClick={() => setInvoice({ ...invoice, invoiceDiscountType: 'flat' })}
                      className={`px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider border ${
                        invoice.invoiceDiscountType === 'flat'
                          ? 'bg-gray-900 text-white border-gray-900'
                          : 'bg-gray-100 text-gray-600 border-gray-200'
                      }`}
                    >
                      {currencySymbol} Flat
                    </button>
                    <button
                      type="button"
                      onClick={() => setInvoice({ ...invoice, invoiceDiscountType: 'percent' })}
                      className={`px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider border ${
                        invoice.invoiceDiscountType === 'percent'
                          ? 'bg-gray-900 text-white border-gray-900'
                          : 'bg-gray-100 text-gray-600 border-gray-200'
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
                  onChange={(e) => setInvoice({ ...invoice, invoiceDiscountValue: e.target.value === '' ? 0 : parseFloat(e.target.value) || 0 })}
                  onFocus={(e) => e.target.select()}
                  placeholder={invoice.invoiceDiscountType === 'flat' ? '0.00' : '0 %'}
                  aria-label={t('lblInvoiceDiscount')}
                  className="w-full rounded-sm border border-gray-200 bg-white text-gray-900 p-2 font-mono focus:outline-none focus:border-gray-900"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-gray-600 mb-1">
                  {t('lblTaxRate')}
                </label>
                <input
                  type="number"
                  step="any"
                  min="0"
                  value={invoice.taxRate === 0 ? '' : invoice.taxRate}
                  onChange={(e) => setInvoice({ ...invoice, taxRate: e.target.value === '' ? 0 : parseFloat(e.target.value) || 0 })}
                  onFocus={(e) => e.target.select()}
                  placeholder="0.00"
                  aria-label={t('lblTaxRate')}
                  className="w-full rounded-sm border border-gray-200 bg-white text-gray-900 p-2 font-mono focus:outline-none focus:border-gray-900"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-gray-600 mb-1">
                  {t('lblShippingFee')} ({currencySymbol})
                </label>
                <input
                  type="number"
                  step="any"
                  min="0"
                  value={invoice.shippingFee === 0 ? '' : invoice.shippingFee}
                  onChange={(e) => setInvoice({ ...invoice, shippingFee: e.target.value === '' ? 0 : parseFloat(e.target.value) || 0 })}
                  onFocus={(e) => e.target.select()}
                  placeholder="0.00"
                  aria-label={t('lblShippingFee')}
                  className="w-full rounded-sm border border-gray-200 bg-white text-gray-900 p-2 font-mono focus:outline-none focus:border-gray-900"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-gray-600 mb-1">
                  {t('lblAmountPaid')} ({currencySymbol})
                </label>
                <input
                  type="number"
                  step="any"
                  min="0"
                  value={invoice.amountPaid === 0 ? '' : invoice.amountPaid}
                  onChange={(e) => setInvoice({ ...invoice, amountPaid: e.target.value === '' ? 0 : parseFloat(e.target.value) || 0 })}
                  onFocus={(e) => e.target.select()}
                  placeholder="0.00"
                  aria-label={t('lblAmountPaid')}
                  className="w-full rounded-sm border border-gray-200 bg-white text-gray-900 p-2 font-mono focus:outline-none focus:border-gray-900"
                />
              </div>
            </div>
          </div>

          {/* Section 5: Notes & Terms */}
          <div className="bg-white border border-gray-200 rounded-sm p-5 space-y-4 shadow-xs">
            <h3 className="text-xs font-bold uppercase tracking-widest text-gray-900 border-b border-gray-100 pb-3">
              {t('secNotesTerms')}
            </h3>

            <div className="space-y-3 text-xs">
              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-gray-600 mb-1">
                  {t('lblNotes')}
                </label>
                <textarea
                  rows={2}
                  value={invoice.notes}
                  onChange={(e) => setInvoice({ ...invoice, notes: e.target.value })}
                  placeholder="Thank you for your business!"
                  aria-label={t('lblNotes')}
                  className="w-full rounded-sm border border-gray-200 bg-white text-gray-900 p-2 focus:outline-none focus:border-gray-900"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-gray-600 mb-1">
                  {t('lblPaymentInstructions')}
                </label>
                <textarea
                  rows={2}
                  value={invoice.paymentInstructions}
                  onChange={(e) => setInvoice({ ...invoice, paymentInstructions: e.target.value })}
                  placeholder="Pay via Zelle or Bank Wire..."
                  aria-label={t('lblPaymentInstructions')}
                  className="w-full rounded-sm border border-gray-200 bg-white text-gray-900 p-2 focus:outline-none focus:border-gray-900"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-gray-600 mb-1">
                  Pay Now Link (Optional — Stripe Link, PayPal.me, UPI)
                </label>
                <input
                  type="url"
                  value={invoice.paymentLink || ''}
                  onChange={(e) => setInvoice({ ...invoice, paymentLink: e.target.value })}
                  placeholder="https://buy.stripe.com/... or https://paypal.me/..."
                  aria-label="Pay Now Link"
                  className="w-full rounded-sm border border-gray-200 bg-white text-gray-900 p-2 focus:outline-none focus:border-gray-900"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-gray-600 mb-1">
                  {t('lblTerms')}
                </label>
                <textarea
                  rows={2}
                  value={invoice.terms}
                  onChange={(e) => setInvoice({ ...invoice, terms: e.target.value })}
                  placeholder="Payment due within agreed terms."
                  aria-label={t('lblTerms')}
                  className="w-full rounded-sm border border-gray-200 bg-white text-gray-900 p-2 focus:outline-none focus:border-gray-900"
                />
              </div>
            </div>
          </div>
        </div>

        {/* Live Preview & IN-BUILDER STYLE SELECTOR Panel (Col 6) */}
        <div className="lg:col-span-6 space-y-4">
          {/* Top Preview Controls & Style Switcher */}
          <div className="no-print bg-white border border-gray-200 rounded-sm p-4 shadow-xs space-y-3">
            <div className="flex items-center justify-between text-xs font-bold text-gray-900 uppercase tracking-widest">
              <span className="flex items-center gap-1.5">
                <Sparkles className="w-4 h-4 text-gray-900" />
                <span>{t('secLivePreview')}</span>
              </span>
              <span className="text-[10px] font-mono font-normal text-gray-500">Real-Time</span>
            </div>

            {/* In-Builder Template Style Selector */}
            <div className="pt-2 border-t border-gray-100 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
              <div className="flex items-center space-x-1.5 text-xs">
                <Layout className="w-3.5 h-3.5 text-gray-600" />
                <span className="font-bold uppercase text-[11px] text-gray-700">{t('lblTemplateStyle')}:</span>
              </div>

              {/* All 5 templates (Modern & Bold unlocked on Pro Trial / Pro / Business) */}
              <div className="inline-flex rounded-sm border border-gray-200 p-0.5 bg-gray-50 w-full sm:w-auto overflow-x-auto">
                {ALL_TEMPLATE_STYLES.map((style) => {
                  const isActive = (invoice.templateStyle || 'classic') === style;
                  const pro = isProTemplate(style);
                  const locked = !isTemplateAllowed(planInfo.effectivePlan, style);
                  return (
                    <button
                      key={style}
                      type="button"
                      onClick={() => handleStyleChange(style)}
                      className={`flex-1 sm:flex-none inline-flex items-center gap-1 px-2 sm:px-3 py-1.5 text-[10px] sm:text-xs font-bold uppercase tracking-wider rounded-xs transition-all whitespace-nowrap cursor-pointer ${
                        isActive
                          ? 'bg-gray-900 text-white shadow-xs'
                          : 'text-gray-600 hover:text-gray-900'
                      }`}
                    >
                      <span className="capitalize">{style}</span>
                      {locked && (
                        <span
                          className={`px-1 rounded-xs text-[8px] leading-tight border ${
                            isActive ? 'border-white/60 text-white' : 'border-amber-300 bg-amber-50 text-amber-800'
                          }`}
                        >
                          PRO
                        </span>
                      )}
                      {pro && !locked && planInfo.isTrial && (
                        <span
                          className={`px-1 rounded-xs text-[8px] leading-tight border ${
                            isActive ? 'border-emerald-300/70 text-emerald-200' : 'border-emerald-300 bg-emerald-50 text-emerald-800'
                          }`}
                        >
                          TRIAL
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            {(() => {
              const activeStyle = invoice.templateStyle || 'classic';
              const activeLocked = !isTemplateAllowed(planInfo.effectivePlan, activeStyle);
              const hasLogo = Boolean(getProfileLogoSrc(businessProfile));

              if (activeLocked) {
                return (
                  <div className="text-[11px] text-amber-900 bg-amber-50 border border-amber-200 rounded-sm px-2.5 py-1.5 flex items-center justify-between gap-2">
                    <span>
                      Modern &amp; Bold are Pro templates. Preview them here; PDF downloads use Classic.
                    </span>
                    <Link
                      href="/pricing"
                      className="shrink-0 font-bold text-gray-900 hover:underline whitespace-nowrap"
                    >
                      Upgrade →
                    </Link>
                  </div>
                );
              }

              if (!entitlements.logoOnExport && hasLogo) {
                return (
                  <div className="text-[11px] text-amber-900 bg-amber-50 border border-amber-200 rounded-sm px-2.5 py-1.5 flex items-center justify-between gap-2">
                    <span>
                      Your logo shows in live preview. Upgrade to Pro to include your logo on exported PDFs.
                    </span>
                    <Link
                      href="/pricing"
                      className="shrink-0 font-bold text-gray-900 hover:underline whitespace-nowrap"
                    >
                      Upgrade →
                    </Link>
                  </div>
                );
              }

              if (planInfo.isTrial && (isProTemplate(activeStyle) || hasLogo)) {
                return (
                  <p className="text-[11px] text-emerald-900 bg-emerald-50 border border-emerald-200 rounded-sm px-2.5 py-1.5">
                    Active with your Pro Trial — your downloaded PDF will use this template
                    {hasLogo ? ' and include your business logo' : ''}.
                  </p>
                );
              }

              return null;
            })()}
          </div>

          {/* Sticky Live Preview Container */}
          <div className="sticky top-20">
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
