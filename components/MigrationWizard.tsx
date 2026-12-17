'use client';

import React, { useState, useEffect } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  Loader2,
  ShieldCheck,
  Sparkles,
  UploadCloud,
  X,
} from 'lucide-react';
import { useTranslation } from '../lib/i18n/LanguageContext';
import { BACKUP_SCHEMA_VERSION } from '../lib/autoBackup';
import { DEFAULT_BUSINESS_PROFILE } from '../lib/storage';
import type { LocalDataDetectionResult } from '../lib/localDataDetect';
import type {
  ImportBackupInput,
  ImportBackupOptions,
  ImportProgress,
  ImportSummary,
  WorkspacePlanInfo,
} from '../lib/repo/types';
import { RepoError } from '../lib/repo/types';

type WizardStep = 'confirm' | 'importing' | 'success' | 'error';

interface MigrationWizardProps {
  isOpen: boolean;
  localData: LocalDataDetectionResult | null;
  planInfo: WorkspacePlanInfo;
  onImport: (data: ImportBackupInput, options?: ImportBackupOptions) => Promise<ImportSummary>;
  onDismiss: () => void;
  onComplete: (summary: ImportSummary) => Promise<void>;
}

function formatDate(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

function computeProgressPercent(progress: ImportProgress | null): number {
  if (!progress) return 10;
  if (progress.phase === 'done') return 100;
  if (progress.phase === 'logo') return 15;
  if (progress.phase === 'profile_and_catalog') {
    return progress.totalBatches <= 1 ? 55 : 30;
  }
  if (progress.totalBatches <= 1) return 80;
  const ratio = Math.min(1, progress.batchIndex / progress.totalBatches);
  return Math.round(30 + ratio * 65);
}

export function MigrationWizard({
  isOpen,
  localData,
  planInfo,
  onImport,
  onDismiss,
  onComplete,
}: MigrationWizardProps) {
  const { t } = useTranslation();

  const [step, setStep] = useState<WizardStep>('confirm');
  const [progress, setProgress] = useState<ImportProgress | null>(null);
  const [summary, setSummary] = useState<ImportSummary | null>(null);
  const [errorMessage, setErrorMessage] = useState<string>('');
  const [showRenamedList, setShowRenamedList] = useState<boolean>(false);
  const [isFinishing, setIsFinishing] = useState<boolean>(false);

  useEffect(() => {
    if (!isOpen || step === 'importing' || step === 'success') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onDismiss();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [isOpen, step, onDismiss]);

  if (!isOpen || !localData || !localData.hasRealData) return null;

  const eligibleForTrial = !planInfo.hasUsedTrial;

  const buildPayload = (): ImportBackupInput => ({
    version: BACKUP_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    businessProfile: localData.hasCustomProfile && localData.profile ? localData.profile : undefined,
    clients: localData.clients,
    items: localData.customItems,
    invoices: localData.invoices,
  });

  const downloadPreMigrationBackup = () => {
    const today = new Date().toISOString().split('T')[0];
    const snapshot = {
      version: BACKUP_SCHEMA_VERSION,
      exportedAt: new Date().toISOString(),
      businessProfile: localData.profile ?? DEFAULT_BUSINESS_PROFILE,
      clients: localData.clients,
      items: localData.customItems,
      invoices: localData.invoices,
    };
    const blob = new Blob([JSON.stringify(snapshot, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `freeinvoice-pre-migration-${today}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  };

  const runImport = async () => {
    setStep('importing');
    setErrorMessage('');
    setProgress({
      phase: localData.hasLocalLogo ? 'logo' : 'profile_and_catalog',
      batchIndex: 1,
      totalBatches: Math.max(1, Math.ceil(localData.invoices.length / 100)),
      processedInvoices: 0,
      totalInvoices: localData.invoices.length,
    });

    try {
      const result = await onImport(buildPayload(), {
        source: 'browser_migration',
        claimTrial: eligibleForTrial,
        onProgress: (p) => setProgress(p),
      });
      setSummary(result);
      setStep('success');
    } catch (err) {
      const msg =
        err instanceof RepoError
          ? err.userMessage
          : 'The import was interrupted. Your data is safe — you can retry without creating duplicates.';
      setErrorMessage(msg);
      setStep('error');
    }
  };

  const handleBackupThenImport = async () => {
    downloadPreMigrationBackup();
    await new Promise((resolve) => setTimeout(resolve, 250));
    await runImport();
  };

  const handleFinish = async () => {
    if (!summary) return;
    setIsFinishing(true);
    try {
      await onComplete(summary);
      setStep('confirm');
      setSummary(null);
      setProgress(null);
    } finally {
      setIsFinishing(false);
    }
  };

  const progressPct = computeProgressPercent(progress);

  const progressText = (() => {
    if (!progress) return 'Preparing your browser data...';
    if (progress.phase === 'logo') return 'Uploading & optimizing your business logo...';
    if (progress.phase === 'profile_and_catalog') {
      return `Importing business profile, ${localData.clients.length} clients & ${localData.customItems.length} custom items...`;
    }
    if (progress.phase === 'invoices') {
      return `Importing invoices — batch ${progress.batchIndex} of ${progress.totalBatches} (${progress.processedInvoices}/${progress.totalInvoices})...`;
    }
    return 'Finishing up...';
  })();

  const totalSkippedDupes = summary
    ? summary.skippedDuplicates.clients +
      summary.skippedDuplicates.items +
      summary.skippedDuplicates.invoices
    : 0;

  const totalSkippedLimits = summary
    ? summary.skippedDueToLimit.clients +
      summary.skippedDueToLimit.items +
      summary.skippedDueToLimit.invoices
    : 0;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="migration-wizard-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-[2px] p-4 overflow-y-auto font-sans"
    >
      <div className="bg-white border border-slate-200 rounded-xl max-w-lg w-full p-6 shadow-2xl relative space-y-5 my-auto">
        {step !== 'importing' && step !== 'success' && (
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Close"
            className="absolute top-4 right-4 text-slate-500 hover:text-slate-900 min-w-[28px] min-h-[28px] inline-flex items-center justify-center rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        )}

        {/* STEP 1: CONFIRM & 3 CHOICES */}
        {step === 'confirm' && (
          <>
            <div className="flex items-start gap-3 border-b border-slate-100 pb-4 pr-6">
              <div className="w-10 h-10 bg-slate-900 text-white rounded-xl flex items-center justify-center shrink-0">
                <UploadCloud className="w-5 h-5" />
              </div>
              <div>
                <h2
                  id="migration-wizard-title"
                  className="text-base font-bold text-slate-900 tracking-tight"
                >
                  {t('migrationTitle')}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  We found existing invoicing data saved in this browser.
                </p>
              </div>
            </div>

            {eligibleForTrial && (
              <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 space-y-1.5">
                <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-900">
                  <Sparkles className="w-4 h-4 text-emerald-700 shrink-0" />
                  <span>{t('migrationTrialHeading')}</span>
                </div>
                <p className="text-xs text-emerald-800 leading-relaxed">
                  {t('migrationTrialDesc')}
                </p>
              </div>
            )}

            {/* Found Items Summary */}
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-2 text-xs font-mono tabular-nums">
              <div className="flex items-center justify-between text-slate-700">
                <span>Invoices</span>
                <strong className="text-slate-900">{localData.invoices.length}</strong>
              </div>
              <div className="flex items-center justify-between text-slate-700">
                <span>Clients</span>
                <strong className="text-slate-900">{localData.clients.length}</strong>
              </div>
              <div className="flex items-center justify-between text-slate-700">
                <span>
                  Custom Items{' '}
                  <span className="font-sans text-[11px] text-slate-500">
                    (starter presets skipped)
                  </span>
                </span>
                <strong className="text-slate-900">{localData.customItems.length}</strong>
              </div>
              <div className="flex items-center justify-between text-slate-700 pt-2 border-t border-slate-200">
                <span>Business Profile</span>
                <div className="flex items-center gap-1.5 text-right">
                  <strong className="text-slate-900 font-sans truncate max-w-[180px]">
                    {localData.hasCustomProfile && localData.profile
                      ? localData.profile.name
                      : 'Default (not modified)'}
                  </strong>
                  {localData.hasLocalLogo && (
                    <span className="px-2 py-0.5 text-[10px] font-sans font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200 rounded-full">
                      Includes logo
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div className="flex items-start gap-2 text-xs text-slate-600">
              <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              <span>{t('migrationSafeNote')}</span>
            </div>

            {/* 3 Clear Action Buttons */}
            <div className="flex flex-col gap-2 pt-1">
              <button
                type="button"
                onClick={() => void runImport()}
                className="w-full min-h-[44px] px-4 py-2.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg shadow-xs inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <UploadCloud className="w-4 h-4" />
                <span>
                  {eligibleForTrial ? t('migrationBtnImportTrial') : t('migrationBtnImport')}
                </span>
              </button>

              <button
                type="button"
                onClick={() => void handleBackupThenImport()}
                className="w-full min-h-[44px] px-4 py-2.5 text-xs font-semibold text-slate-900 bg-white hover:bg-slate-50 border border-slate-300 rounded-lg inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <Download className="w-4 h-4 text-slate-700" />
                <span>{t('migrationBtnBackupImport')}</span>
              </button>

              <button
                type="button"
                onClick={onDismiss}
                className="w-full py-2 text-xs font-semibold text-slate-500 hover:text-slate-900 transition-colors cursor-pointer"
              >
                {t('migrationBtnNotNow')}
              </button>
            </div>
          </>
        )}

        {/* STEP 2: LIVE IMPORT PROGRESS */}
        {step === 'importing' && (
          <div className="py-4 space-y-5" aria-live="polite">
            <div className="flex items-center gap-3">
              <Loader2 className="w-6 h-6 animate-spin text-emerald-600 shrink-0" />
              <div>
                <h2
                  id="migration-wizard-title"
                  className="text-base font-bold text-slate-900 tracking-tight"
                >
                  Syncing to Your Cloud Workspace...
                </h2>
                <p className="text-xs text-slate-600 mt-0.5">{progressText}</p>
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden border border-slate-200">
                <div
                  className="h-full bg-emerald-600 transition-all duration-300 rounded-full"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
              <p className="text-[11px] font-mono tabular-nums text-slate-500 text-right">
                {progressPct}%
              </p>
            </div>

            <p className="text-[11px] text-slate-500 text-center">
              Please keep this tab open until your sync finishes.
            </p>
          </div>
        )}

        {/* STEP 3: SUCCESS SUMMARY */}
        {step === 'success' && summary && (
          <div className="space-y-4" aria-live="polite">
            <div className="flex items-center gap-3 border-b border-slate-100 pb-3">
              <div className="w-10 h-10 bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-xl flex items-center justify-center shrink-0">
                <CheckCircle2 className="w-5 h-5" />
              </div>
              <div>
                <h2
                  id="migration-wizard-title"
                  className="text-base font-bold text-slate-900 tracking-tight"
                >
                  {t('migrationCompleteTitle')}
                </h2>
                <p className="text-xs text-slate-500">
                  Your invoices and settings are safely synced.
                </p>
              </div>
            </div>

            {summary.trial.activated && (
              <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-950 flex items-start gap-2">
                <Sparkles className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                <div>
                  <p className="font-bold">30-Day Pro Trial Active!</p>
                  <p className="text-emerald-800 mt-0.5">
                    Unlimited watermark-free PDFs, your custom logo on exports, and Modern &amp; Bold
                    templates are enabled
                    {summary.trial.endsAt ? ` through ${formatDate(summary.trial.endsAt)}` : ''}.
                  </p>
                </div>
              </div>
            )}

            <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-2 text-xs">
              <p className="font-bold text-slate-900">
                Imported:{' '}
                <span className="font-mono tabular-nums">
                  {summary.imported.invoices} invoices, {summary.imported.clients} clients,{' '}
                  {summary.imported.items} items
                </span>
              </p>
              {summary.imported.profile && (
                <p className="text-emerald-800 font-medium">
                  ✓ Business profile {localData.hasLocalLogo ? '& logo ' : ''}synced
                </p>
              )}

              {totalSkippedDupes > 0 && (
                <p className="text-slate-600">
                  {t('migrationSkippedDupes')}:{' '}
                  <span className="font-mono tabular-nums">
                    {summary.skippedDuplicates.invoices} invoices,{' '}
                    {summary.skippedDuplicates.clients} clients,{' '}
                    {summary.skippedDuplicates.items} items
                  </span>
                </p>
              )}

              {totalSkippedLimits > 0 && (
                <p className="text-amber-800">
                  Skipped due to Free storage limit:{' '}
                  <span className="font-mono tabular-nums">
                    {summary.skippedDueToLimit.invoices} invoices,{' '}
                    {summary.skippedDueToLimit.clients} clients,{' '}
                    {summary.skippedDueToLimit.items} items
                  </span>
                </p>
              )}

              {summary.renamedInvoices.length > 0 && (
                <div className="pt-2 border-t border-slate-200">
                  <button
                    type="button"
                    onClick={() => setShowRenamedList((s) => !s)}
                    className="inline-flex items-center gap-1 font-semibold text-slate-700 hover:text-slate-900 cursor-pointer"
                  >
                    <span>
                      {t('migrationRenamedTitle')} ({summary.renamedInvoices.length})
                    </span>
                    {showRenamedList ? (
                      <ChevronUp className="w-3.5 h-3.5" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5" />
                    )}
                  </button>
                  {showRenamedList && (
                    <ul className="mt-1.5 space-y-0.5 font-mono text-[11px] text-slate-600 max-h-28 overflow-y-auto pl-2">
                      {summary.renamedInvoices.map((r, idx) => (
                        <li key={idx}>
                          {r.original} → {r.renamedTo}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}

              {summary.warnings.length > 0 && (
                <div className="pt-2 border-t border-slate-200 space-y-1 text-amber-800">
                  {summary.warnings.map((w, idx) => (
                    <p key={idx}>• {w}</p>
                  ))}
                </div>
              )}
            </div>

            <p className="text-[11px] text-slate-500 flex items-start gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
              <span>
                Your local browser data was NOT deleted. You can clear the local browser copy
                anytime from the Backup tab.
              </span>
            </p>

            <button
              type="button"
              disabled={isFinishing}
              onClick={() => void handleFinish()}
              className="w-full min-h-[44px] px-4 py-2.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg shadow-xs inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60 cursor-pointer"
            >
              {isFinishing && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>{t('migrationBtnDone')}</span>
            </button>
          </div>
        )}

        {/* STEP 4: SAFE IDEMPOTENT RETRY */}
        {step === 'error' && (
          <div className="space-y-4" role="alert">
            <div className="flex items-start gap-3">
              <AlertCircle className="w-6 h-6 text-rose-600 shrink-0" />
              <div className="space-y-1">
                <h2
                  id="migration-wizard-title"
                  className="text-base font-bold text-slate-900 tracking-tight"
                >
                  Import Interrupted
                </h2>
                <p className="text-xs text-slate-700 leading-relaxed">{errorMessage}</p>
              </div>
            </div>

            {progress && progress.processedInvoices > 0 && (
              <p className="text-xs font-mono tabular-nums text-slate-600 bg-slate-50 border border-slate-200 rounded-xl p-3">
                Imported {progress.processedInvoices} of {progress.totalInvoices} invoices before
                the interruption. Retrying skips anything already synced (zero duplicates).
              </p>
            )}

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={onDismiss}
                className="px-4 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
              >
                {t('btnCancel')}
              </button>
              <button
                type="button"
                onClick={() => void runImport()}
                className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg cursor-pointer"
              >
                Retry Import
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
