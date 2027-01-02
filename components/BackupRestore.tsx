'use client';

import React, { useState, useRef, useEffect, useCallback } from 'react';
import {
  BackupData,
  BusinessProfile,
  Client,
  ReusableItem,
  Invoice,
  AutoBackupConfig,
  AutoBackupInterval,
  AutoBackupSnapshot,
} from '../lib/types';
import { ImportSummary, RepoError, type ImportBackupInput, type WorkspaceMode } from '../lib/repo/types';
import {
  formatSafeDateTime,
  sanitizeBackupPayload,
  type BackupSanitizationResult,
} from '../lib/invoiceDefaults';
import { useTranslation } from '../lib/i18n/LanguageContext';
import { downloadInvoicesCsv, type CsvExportFormat } from '../lib/csvExport';
import {
  TAX_YEAR_REGIMES,
  listTaxYears,
  type TaxYearRegime,
} from '../lib/taxYear';
import { useDialogA11y } from '../hooks/useDialogA11y';
import { CloudCapAlert, type CloudCapResource } from './CloudCapBanner';
import { CsvImportPanel } from './CsvImportPanel';
import {
  getStoredAutoBackupConfig,
  saveStoredAutoBackupConfig,
  calculateNextBackupTime,
  executeBackupSave,
  getDirectoryHandle,
  saveDirectoryHandle,
  checkFolderPermission,
  getAutoBackupSnapshots,
  deleteAutoBackupSnapshot,
  markBackupCompleted,
  DEFAULT_AUTO_BACKUP_CONFIG,
  AUTO_BACKUP_EVENT,
  BACKUP_SCHEMA_VERSION,
} from '../lib/autoBackup';
import {
  Download,
  Trash2,
  ShieldCheck,
  HardDrive,
  AlertTriangle,
  CheckCircle2,
  FileJson,
  FileSpreadsheet,
  X,
  Clock,
  Folder,
  FolderOpen,
  Play,
  KeyRound,
  Check,
  History,
  RotateCcw,
  UploadCloud,
  Cloud,
  Archive,
  Loader2,
} from 'lucide-react';

interface BackupRestoreProps {
  businessProfile: BusinessProfile;
  clients: Client[];
  items: ReusableItem[];
  invoices: Invoice[];
  mode?: WorkspaceMode;
  hasLocalBrowserData?: boolean;
  hasPendingLocalMigration?: boolean;
  onOpenMigrationWizard?: () => void;
  onImportBackup: (data: ImportBackupInput, mode: 'merge' | 'replace') => Promise<ImportSummary | void>;
  onClearAllData: () => Promise<void>;
}

async function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read blob'));
    reader.readAsDataURL(blob);
  });
}

export function BackupRestore({
  businessProfile,
  clients,
  items,
  invoices,
  mode = 'guest',
  hasLocalBrowserData = false,
  hasPendingLocalMigration = false,
  onOpenMigrationWizard,
  onImportBackup,
  onClearAllData,
}: BackupRestoreProps) {
  const { t } = useTranslation();
  const [notification, setNotification] = useState<{
    type: 'success' | 'error' | 'warning';
    message: string;
  } | null>(null);
  const [capAlert, setCapAlert] = useState<{
    resource: CloudCapResource;
    current?: number;
    limit?: number;
  } | null>(null);
  const [importedJson, setImportedJson] = useState<BackupData | null>(null);
  const [importAnalysis, setImportAnalysis] = useState<BackupSanitizationResult | null>(null);
  const [importMode, setImportMode] = useState<'merge' | 'replace'>('merge');
  const [showClearConfirm, setShowClearConfirm] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [csvFormat, setCsvFormat] = useState<CsvExportFormat>('standard');
  const [zipRegime, setZipRegime] = useState<TaxYearRegime>('calendar');
  const [zipYear, setZipYear] = useState<string>(String(new Date().getFullYear()));
  const [zipCsvFormat, setZipCsvFormat] = useState<CsvExportFormat>('standard');
  const [downloadingZip, setDownloadingZip] = useState(false);

  const [autoConfig, setAutoConfig] = useState<AutoBackupConfig>(() => getStoredAutoBackupConfig());
  const [dirHandle, setDirHandle] = useState<FileSystemDirectoryHandle | null>(null);
  const [permissionState, setPermissionState] = useState<PermissionState>('prompt');
  const [snapshots, setSnapshots] = useState<AutoBackupSnapshot[]>([]);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const importDialogRef = useRef<HTMLDivElement>(null);
  const clearDialogRef = useRef<HTMLDivElement>(null);

  const closeImportModal = useCallback(() => {
    setImportedJson(null);
    setImportAnalysis(null);
  }, []);
  const closeClearModal = useCallback(() => {
    setShowClearConfirm(false);
  }, []);

  useDialogA11y(Boolean(importedJson), closeImportModal, importDialogRef);
  useDialogA11y(showClearConfirm, closeClearModal, clearDialogRef);

  const refreshSnapshots = useCallback(() => {
    void getAutoBackupSnapshots().then(setSnapshots);
  }, []);

  const refreshPermissionState = useCallback(async (handle: FileSystemDirectoryHandle | null) => {
    if (!handle) {
      setPermissionState('none' as PermissionState);
      return;
    }
    const perm = await checkFolderPermission(handle, false);
    setPermissionState(perm);
  }, []);

  useEffect(() => {
    refreshSnapshots();
    if (typeof window !== 'undefined') {
      getDirectoryHandle()
        .then((handle) => {
          if (handle) {
            setDirHandle(handle);
            void refreshPermissionState(handle);
          }
        })
        .catch((err) => console.warn('Directory handle load error:', err));
    }
  }, [refreshPermissionState, refreshSnapshots]);

  useEffect(() => {
    const onUpdated = () => {
      setAutoConfig(getStoredAutoBackupConfig());
      refreshSnapshots();
    };
    window.addEventListener(AUTO_BACKUP_EVENT, onUpdated);
    return () => window.removeEventListener(AUTO_BACKUP_EVENT, onUpdated);
  }, [refreshSnapshots]);

  const updateAutoConfig = (newConfig: AutoBackupConfig) => {
    setAutoConfig(newConfig);
    saveStoredAutoBackupConfig(newConfig);
  };

  const createBackupDataObject = useCallback((): BackupData => {
    return {
      version: BACKUP_SCHEMA_VERSION,
      exportedAt: new Date().toISOString(),
      businessProfile,
      clients,
      items,
      invoices,
    };
  }, [businessProfile, clients, items, invoices]);

  const runAutoBackup = useCallback(async () => {
    const backupData = createBackupDataObject();
    const result = await executeBackupSave(backupData, dirHandle, true);

    const updated = markBackupCompleted(getStoredAutoBackupConfig());
    setAutoConfig(updated);
    refreshSnapshots();

    if (dirHandle) {
      void refreshPermissionState(dirHandle);
    }

    let modeMessage = '';
    if (result.mode === 'file-system') {
      modeMessage = `Saved silently directly to folder "${dirHandle?.name || autoConfig.folderName}"`;
    } else if (result.mode === 'download') {
      modeMessage = 'Downloaded JSON file';
    } else {
      modeMessage = 'Saved snapshot silently to local history';
    }

    setNotification({
      type: 'success',
      message: `${t('msgAutoBackupSuccess')} (${result.fileName} · ${modeMessage})`,
    });
  }, [autoConfig.folderName, createBackupDataObject, dirHandle, refreshPermissionState, refreshSnapshots, t]);

  const handleToggleAutoBackup = (enabled: boolean) => {
    const nextTime = enabled ? calculateNextBackupTime(autoConfig.interval) : null;
    updateAutoConfig({
      ...autoConfig,
      enabled,
      nextBackupTime: nextTime,
    });
  };

  const handleIntervalChange = (interval: AutoBackupInterval) => {
    const isEnabled = interval !== 'off';
    const nextTime = isEnabled ? calculateNextBackupTime(interval) : null;
    updateAutoConfig({
      ...autoConfig,
      enabled: isEnabled,
      interval,
      nextBackupTime: nextTime,
    });
  };

  const handleSelectFolder = async () => {
    if (typeof window === 'undefined' || !('showDirectoryPicker' in window)) {
      setNotification({
        type: 'warning',
        message:
          'Folder picker API is not supported in this browser. Auto-backups will be stored silently in browser history.',
      });
      return;
    }

    try {
      const handle = await (
        window as unknown as { showDirectoryPicker: () => Promise<FileSystemDirectoryHandle> }
      ).showDirectoryPicker();

      const perm = await checkFolderPermission(handle, true);
      setPermissionState(perm);

      setDirHandle(handle);
      await saveDirectoryHandle(handle);

      const folderName = handle.name;
      updateAutoConfig({
        ...autoConfig,
        folderName,
      });
      setNotification({
        type: 'success',
        message: `Folder connected: "${folderName}". Direct silent file exports enabled!`,
      });
    } catch (err: unknown) {
      if (err instanceof Error && err.name !== 'AbortError') {
        console.error('Directory selection failed:', err);
        setNotification({ type: 'error', message: 'Failed to select folder directory.' });
      }
    }
  };

  const handleGrantFolderPermission = async () => {
    if (!dirHandle) return;
    try {
      const perm = await checkFolderPermission(dirHandle, true);
      setPermissionState(perm);
      if (perm === 'granted') {
        setNotification({
          type: 'success',
          message: `Permission granted for folder "${dirHandle.name}". Silent auto-saves enabled!`,
        });
      } else {
        setNotification({
          type: 'warning',
          message: 'Folder write permission was not granted.',
        });
      }
    } catch (err) {
      console.error('Error requesting permission:', err);
    }
  };

  const handleDownloadSnapshot = (snap: AutoBackupSnapshot) => {
    const blob = new Blob([JSON.stringify(snap.data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = snap.fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleDeleteSnapshot = (id: string) => {
    void deleteAutoBackupSnapshot(id).then(setSnapshots);
  };

  const handleExportBackup = async () => {
    const backup = createBackupDataObject();
    if (mode === 'cloud' && backup.businessProfile.logoUrl && !backup.businessProfile.logoBase64) {
      try {
        const res = await fetch(backup.businessProfile.logoUrl, { credentials: 'same-origin' });
        if (res.ok) {
          const blob = await res.blob();
          const base64 = await blobToDataUrl(blob);
          backup.businessProfile = { ...backup.businessProfile, logoBase64: base64, logoUrl: '' };
        }
      } catch {
        /* non-fatal */
      }
    }

    const today = new Date().toISOString().split('T')[0];
    const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `invoice-generator-backup-${today}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);

    setNotification({ type: 'success', message: 'Backup JSON downloaded successfully!' });
  };

  const handleExportCsv = () => {
    if (invoices.length === 0) return;
    try {
      const { filename, rowCount } = downloadInvoicesCsv(invoices, businessProfile, {
        format: csvFormat,
      });
      const label =
        csvFormat === 'qbo'
          ? 'QuickBooks Online format'
          : csvFormat === 'xero'
            ? 'Xero Sales format'
            : 'Excel & accounting ready';
      setNotification({
        type: 'success',
        message: `Exported ${rowCount} ${rowCount === 1 ? 'invoice' : 'invoices'} to ${filename} (${label}).`,
      });
    } catch (err) {
      console.error('CSV export error:', err);
      setNotification({ type: 'error', message: 'Failed to export CSV ledger.' });
    }
  };

  const handleDownloadZipPack = async () => {
    if (mode !== 'cloud') return;
    setDownloadingZip(true);
    setNotification(null);
    try {
      const params = new URLSearchParams({ csvFormat: zipCsvFormat });
      if (zipYear !== 'all') {
        params.set('taxYear', zipYear);
        params.set('regime', zipRegime);
      }
      const res = await fetch(`/api/v1/exports/pack?${params.toString()}`, {
        credentials: 'same-origin',
      });
      if (!res.ok) {
        const errJson = (await res.json().catch(() => ({}))) as { message?: string };
        throw new Error(errJson.message || 'Could not generate ZIP export pack.');
      }
      const blob = await res.blob();
      const cd = res.headers.get('content-disposition') || '';
      const fnMatch = /filename="([^"]+)"/.exec(cd);
      const filename = fnMatch?.[1] || `egretbill-export-pack-${zipYear}.zip`;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);

      const pdfCount = res.headers.get('x-export-pdf-count') || '0';
      const truncated = res.headers.get('x-export-truncated') === 'true';
      setNotification({
        type: truncated ? 'warning' : 'success',
        message: truncated
          ? `Downloaded ${filename} (${pdfCount} PDFs bundled — narrow the date range if you have more than 100 invoices).`
          : `Downloaded ${filename} (${pdfCount} invoice PDFs, attachments, tax summary & CSV ledgers).`,
      });
    } catch (err) {
      setNotification({
        type: 'error',
        message: err instanceof Error ? err.message : 'Failed to download ZIP export pack.',
      });
    } finally {
      setDownloadingZip(false);
    }
  };

  const openImportPreview = (rawBackup: unknown) => {
    const analysis = sanitizeBackupPayload(rawBackup);
    if (!analysis.hasValidData) {
      const reason =
        analysis.skippedCorrupt.total > 0
          ? `Found ${analysis.skippedCorrupt.total} corrupt rows and no valid records to import.`
          : 'Invalid or empty backup JSON file. Please ensure it was exported from this application.';
      setNotification({ type: 'error', message: reason });
      return;
    }
    setImportedJson(rawBackup as BackupData);
    setImportAnalysis(analysis);
  };

  const MAX_BACKUP_FILE_BYTES = 4.5 * 1024 * 1024;

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (file.size > MAX_BACKUP_FILE_BYTES) {
      setNotification({
        type: 'error',
        message: 'Backup file exceeds the 4.5 MB limit. Split or trim older records before importing.',
      });
      return;
    }

    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const raw = event.target?.result as string;
        const parsed = JSON.parse(raw) as unknown;

        if (
          !parsed ||
          typeof parsed !== 'object' ||
          Array.isArray(parsed) ||
          (!Array.isArray((parsed as BackupData).invoices) &&
            !Array.isArray((parsed as BackupData).clients) &&
            !Array.isArray((parsed as BackupData).items) &&
            !(parsed as BackupData).businessProfile)
        ) {
          throw new Error('Invalid JSON format or missing invoice generator data arrays.');
        }

        openImportPreview(parsed);
      } catch {
        setNotification({
          type: 'error',
          message: 'Invalid or corrupt backup JSON file. Please ensure it was exported from this application.',
        });
      }
    };
    reader.readAsText(file);
  };

  const handleConfirmImport = async () => {
    if (!importedJson) return;
    setIsProcessing(true);
    setCapAlert(null);

    try {
      const effectiveMode = mode === 'cloud' ? 'merge' : importMode;
      const summary = await onImportBackup(importedJson, effectiveMode);
      reportImportSummary(
        summary,
        effectiveMode,
        importAnalysis?.skippedCorrupt.total ?? 0,
        importAnalysis?.warnings ?? []
      );
      setImportedJson(null);
      setImportAnalysis(null);
    } catch (err) {
      if (handleImportError(err, 'Failed to import backup file.')) {
        setImportedJson(null);
        setImportAnalysis(null);
      }
    } finally {
      setIsProcessing(false);
    }
  };

  const handleCsvImport = async (data: ImportBackupInput): Promise<boolean> => {
    setCapAlert(null);
    try {
      const summary = await onImportBackup(data, 'merge');
      reportImportSummary(summary, 'merge', 0, []);
      return true;
    } catch (err) {
      handleImportError(err, 'Failed to import spreadsheet rows.');
      return false;
    }
  };

  /** Shows the post-import summary for both JSON restores and spreadsheet imports. */
  function reportImportSummary(
    summary: ImportSummary | void,
    effectiveMode: 'merge' | 'replace',
    skippedCorruptCount: number,
    fallbackWarnings: string[]
  ) {
    if (mode === 'cloud' && summary) {
      const skippedDupes =
        summary.skippedDuplicates.invoices +
        summary.skippedDuplicates.clients +
        summary.skippedDuplicates.items;
      const skippedLimits =
        summary.skippedDueToLimit.invoices +
        summary.skippedDueToLimit.clients +
        summary.skippedDueToLimit.items;
      const parts = [
        `Imported ${summary.imported.invoices} invoices, ${summary.imported.clients} clients, ${summary.imported.items} items`,
      ];
      if (skippedDupes > 0) parts.push(`Skipped ${skippedDupes} duplicates`);
      if (summary.renamedInvoices.length > 0) {
        parts.push(`Renamed ${summary.renamedInvoices.length} conflicting invoice numbers`);
      }
      if (skippedLimits > 0) {
        parts.push(`${skippedLimits} skipped due to Free cloud storage cap`);
      }
      if (summary.warnings.length > 0) {
        parts.push(...summary.warnings);
      } else if (skippedCorruptCount > 0) {
        parts.push(`Skipped ${skippedCorruptCount} corrupt rows`);
      }
      if (summary.trial.activated) {
        parts.push('7-day free Pro trial activated!');
      }
      setNotification({
        type: skippedLimits > 0 || skippedCorruptCount > 0 || summary.warnings.length > 0 ? 'warning' : 'success',
        message: parts.join(' · '),
      });
      return;
    }
    const warnings = summary?.warnings?.length ? summary.warnings : fallbackWarnings;
    const importedCounts = summary
      ? `Imported ${summary.imported.invoices} invoices, ${summary.imported.clients} clients, ${summary.imported.items} items`
      : 'Successfully imported backup data';
    const parts = [
      `${importedCounts} (${effectiveMode === 'merge' ? 'merged with existing' : 'replaced all data'})`,
      ...warnings,
    ];
    setNotification({
      type: warnings.length > 0 || skippedCorruptCount > 0 ? 'warning' : 'success',
      message: parts.join(' · '),
    });
  }

  /** Returns true when the error was a plan-limit cap (caller should close any open import preview). */
  function handleImportError(err: unknown, fallbackMessage: string): boolean {
    if (err instanceof RepoError && err.code === 'PLAN_LIMIT_REACHED') {
      setCapAlert({
        resource: err.meta?.resource ?? 'invoices',
        current: err.meta?.current,
        limit: err.meta?.limit,
      });
      return true;
    }
    if (err instanceof RepoError) {
      setNotification({ type: 'error', message: err.userMessage });
    } else {
      console.error('Import error:', err);
      setNotification({ type: 'error', message: fallbackMessage });
    }
    return false;
  }

  const handleClearAll = async () => {
    setIsProcessing(true);
    try {
      await onClearAllData();
      setSnapshots([]);
      setDirHandle(null);
      setPermissionState('prompt');
      setAutoConfig(DEFAULT_AUTO_BACKUP_CONFIG);
      setShowClearConfirm(false);
      setNotification({
        type: 'success',
        message:
          mode === 'cloud'
            ? 'Local browser copy cleared. Your cloud workspace remains untouched.'
            : 'All local application data has been wiped.',
      });
    } catch (err) {
      console.error('Clear data error:', err);
      setNotification({ type: 'error', message: 'Failed to clear local data.' });
    } finally {
      setIsProcessing(false);
    }
  };

  return (
    <div className="max-w-4xl mx-auto space-y-5 font-sans">
      {/* Header Info */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 shadow-[0_1px_2px_rgba(15,23,42,0.04)] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div className="w-11 h-11 bg-slate-100 text-slate-900 rounded-xl border border-slate-200 flex items-center justify-center shrink-0">
            <HardDrive className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-base sm:text-lg font-bold text-slate-900 tracking-tight">
              {t('tabBackup')}
            </h1>
            <p className="text-xs text-slate-500 flex items-center gap-1.5 mt-0.5">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
              <span>Full data portability. Import spreadsheets, export CSV ledgers and JSON backups, restore, or schedule local snapshots.</span>
            </p>
          </div>
        </div>
      </div>

      {/* Conditional Local Browser Migration Banner (Cloud Mode) */}
      {mode === 'cloud' && hasPendingLocalMigration && onOpenMigrationWizard && (
        <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 text-xs text-emerald-950">
            <UploadCloud className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
            <div>
              <p className="font-bold">Found unimported data saved in this browser</p>
              <p className="text-emerald-800 mt-0.5">
                Copy your previous browser invoices, clients, and business profile to your cloud workspace without deleting your local copy.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onOpenMigrationWizard}
            className="shrink-0 px-4 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors cursor-pointer"
          >
            Open Migration Wizard
          </button>
        </div>
      )}

      {capAlert && (
        <CloudCapAlert
          resource={capAlert.resource}
          current={capAlert.current}
          limit={capAlert.limit}
          onDismiss={() => setCapAlert(null)}
        />
      )}

      {notification && (
        <div
          role="status"
          className={`px-4 py-3 rounded-xl border text-xs flex items-center justify-between gap-2 ${
            notification.type === 'success'
              ? 'bg-emerald-50 text-emerald-950 border-emerald-200'
              : notification.type === 'warning'
                ? 'bg-amber-50 text-amber-950 border-amber-200'
                : 'bg-rose-50 text-rose-950 border-rose-200'
          }`}
        >
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{notification.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setNotification(null)}
            aria-label="Dismiss"
            className="min-w-[28px] min-h-[28px] inline-flex items-center justify-center text-slate-500 hover:text-slate-800 rounded-lg cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Grid: Manual Export & Import */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        {/* Export Card */}
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] flex flex-col justify-between">
          <div className="space-y-3">
            <div className="flex items-center gap-2.5">
              <span className="w-6 h-6 rounded-lg bg-slate-100 border border-slate-200 text-slate-700 font-mono text-xs font-bold inline-flex items-center justify-center">
                1
              </span>
              <h2 className="text-sm font-bold text-slate-900">Export JSON Backup &amp; CSV Ledger</h2>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              Download your complete workspace as a portable JSON backup, or export a spreadsheet-ready CSV invoice ledger for Excel, QuickBooks, or your accountant.
            </p>

            <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-200 text-xs font-mono tabular-nums space-y-1.5">
              <div className="flex justify-between text-slate-600">
                <span>Invoices</span>
                <span className="font-bold text-slate-900">{invoices.length}</span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>Clients</span>
                <span className="font-bold text-slate-900">{clients.length}</span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>Item Library</span>
                <span className="font-bold text-slate-900">{items.length}</span>
              </div>
            </div>
          </div>

          <div className="space-y-2.5">
            <button
              type="button"
              onClick={() => void handleExportBackup()}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg shadow-xs transition-colors cursor-pointer"
            >
              <Download className="w-4 h-4" />
              <span>{t('btnDownloadBackup')}</span>
            </button>

            <div className="flex flex-col sm:flex-row gap-2">
              <select
                value={csvFormat}
                onChange={(e) => setCsvFormat(e.target.value as CsvExportFormat)}
                aria-label="CSV export format"
                className="sm:w-44 text-xs bg-white border border-slate-200 rounded-lg px-2.5 py-2 text-slate-800 font-medium focus:border-slate-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#112A1F] focus-visible:ring-offset-2"
              >
                <option value="standard">Standard CSV (20-column)</option>
                <option value="qbo">QuickBooks Online CSV</option>
                <option value="xero">Xero Sales CSV</option>
              </select>
              <button
                type="button"
                onClick={handleExportCsv}
                disabled={invoices.length === 0}
                title={
                  invoices.length === 0
                    ? 'Save at least one invoice to export CSV'
                    : `Export ${invoices.length} ${invoices.length === 1 ? 'invoice' : 'invoices'} as CSV`
                }
                className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-emerald-900 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
              >
                <FileSpreadsheet className="w-4 h-4 text-emerald-700 shrink-0" />
                <span>Export CSV Ledger</span>
              </button>
            </div>
          </div>
        </div>

        {/* Import Card */}
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] flex flex-col justify-between">
          <div className="space-y-3">
            <div className="flex items-center gap-2.5">
              <span className="w-6 h-6 rounded-lg bg-slate-100 border border-slate-200 text-slate-700 font-mono text-xs font-bold inline-flex items-center justify-center">
                2
              </span>
              <h2 className="text-sm font-bold text-slate-900">Import &amp; Restore JSON</h2>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              Restore a previously exported backup file to recover invoices, client profiles, and settings on this device.
            </p>

            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json"
              onChange={handleFileSelect}
              className="hidden"
            />
          </div>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 border border-slate-200 rounded-lg transition-colors cursor-pointer"
          >
            <FileJson className="w-4 h-4 text-slate-900" />
            <span>{t('btnSelectBackupFile')}</span>
          </button>
        </div>
      </div>

      {/* Guided Spreadsheet (CSV) Importer — merge-only, parsed in the browser */}
      <CsvImportPanel
        clients={clients}
        items={items}
        invoices={invoices}
        defaultCurrency={businessProfile.defaultCurrency || 'USD'}
        onImport={handleCsvImport}
      />

      {/* 1-Click Tax-Period & Offboarding ZIP Bundle */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-3.5">
          <div className="flex items-center gap-2.5">
            <Archive className="w-4 h-4 text-emerald-700 shrink-0" />
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                1-Click Tax-Period &amp; Offboarding ZIP Bundle
              </h2>
              <p className="text-xs text-slate-600 mt-0.5">
                Download filtered invoice PDFs (up to 100 per archive), supporting attachments, Tax Summary CSV, Payments CSV, Credit Notes CSV, Clients CSV, and QBO/Xero-mapped Invoices CSV in one ZIP.
              </p>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
          <div>
            <label htmlFor="zip-regime" className="block text-[11px] font-semibold text-slate-600 mb-1">
              Tax Year Calendar
            </label>
            <select
              id="zip-regime"
              value={zipRegime}
              onChange={(e) => setZipRegime(e.target.value as TaxYearRegime)}
              disabled={mode !== 'cloud' || zipYear === 'all'}
              className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-2 text-slate-800 font-medium focus:border-slate-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#112A1F] focus-visible:ring-offset-2 disabled:opacity-50"
            >
              {TAX_YEAR_REGIMES.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="zip-year" className="block text-[11px] font-semibold text-slate-600 mb-1">
              Period
            </label>
            <select
              id="zip-year"
              value={zipYear}
              onChange={(e) => setZipYear(e.target.value)}
              disabled={mode !== 'cloud'}
              className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-2 text-slate-800 font-medium focus:border-slate-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#112A1F] focus-visible:ring-offset-2 disabled:opacity-50"
            >
              <option value="all">All Time (Full Offboarding)</option>
              {listTaxYears(new Date().getFullYear(), 5).map((y) => (
                <option key={y} value={String(y)}>
                  {y}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="zip-csv-format" className="block text-[11px] font-semibold text-slate-600 mb-1">
              Invoices CSV Mapping
            </label>
            <select
              id="zip-csv-format"
              value={zipCsvFormat}
              onChange={(e) => setZipCsvFormat(e.target.value as CsvExportFormat)}
              disabled={mode !== 'cloud'}
              className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-2 text-slate-800 font-medium focus:border-slate-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#112A1F] focus-visible:ring-offset-2 disabled:opacity-50"
            >
              <option value="standard">Standard Ledger CSV</option>
              <option value="qbo">QuickBooks Online CSV</option>
              <option value="xero">Xero Sales CSV</option>
            </select>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
          <p className="text-[11px] text-slate-500">
            {mode === 'cloud'
              ? 'Zero lock-in: export every PDF, attachment, and tax ledger for your accountant anytime.'
              : 'Sign in to a free or paid cloud workspace to generate server-rendered bulk PDF ZIP bundles.'}
          </p>
          <button
            type="button"
            onClick={() => void handleDownloadZipPack()}
            disabled={mode !== 'cloud' || downloadingZip}
            className="shrink-0 inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-[#047857] hover:bg-[#065F46] rounded-lg shadow-xs transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
          >
            {downloadingZip ? (
              <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
            ) : (
              <Archive className="w-4 h-4" aria-hidden="true" />
            )}
            <span>{downloadingZip ? 'Building ZIP Pack...' : 'Download ZIP Pack'}</span>
          </button>
        </div>
      </div>

      {/* Auto Download JSON Configuration Card */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <Clock className="w-4 h-4 text-emerald-700 shrink-0" />
              <h2 className="text-sm font-bold text-slate-900">
                {t('secAutoBackup').replace(/^\d+\.\s*/, '')}
              </h2>
              <span
                className={`px-2 py-0.5 text-[10px] font-semibold rounded-full border ${
                  autoConfig.enabled
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                    : 'bg-slate-100 text-slate-600 border-slate-200'
                }`}
              >
                {autoConfig.enabled ? 'Active' : 'Paused'}
              </span>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">{t('secAutoBackupDesc')}</p>
            {mode === 'cloud' && (
              <p className="text-[11px] text-emerald-800 flex items-center gap-1.5 pt-0.5">
                <Cloud className="w-3.5 h-3.5 shrink-0" />
                <span>
                  Your workspace is already synced to the cloud. Local scheduled JSON snapshots are optional extra backups.
                </span>
              </p>
            )}
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <span className="text-xs font-semibold text-slate-700">
              {autoConfig.enabled ? 'Enabled' : 'Disabled'}
            </span>
            <button
              type="button"
              onClick={() => handleToggleAutoBackup(!autoConfig.enabled)}
              className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus-visible:ring-2 focus-visible:ring-[#112A1F] focus-visible:ring-offset-2 ${
                autoConfig.enabled ? 'bg-emerald-600' : 'bg-slate-200'
              }`}
              role="switch"
              aria-checked={autoConfig.enabled}
              aria-label="Toggle automatic backups"
            >
              <span
                className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-md ring-0 transition duration-200 ease-in-out ${
                  autoConfig.enabled ? 'translate-x-5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>
        </div>

        {/* Frequency & Folder Picker */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-1">
          <div className="space-y-2">
            <label htmlFor="auto-backup-interval" className="block text-[11px] font-semibold text-slate-700">
              {t('lblBackupFrequency')}
            </label>
            <select
              id="auto-backup-interval"
              value={autoConfig.interval}
              onChange={(e) => handleIntervalChange(e.target.value as AutoBackupInterval)}
              className="w-full text-xs bg-white border border-slate-200 rounded-lg px-3 py-2 text-slate-900 font-medium focus:border-slate-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#112A1F] focus-visible:ring-offset-2"
            >
              <option value="off">{t('optDisabled')}</option>
              <option value="30m">{t('opt30Mins')}</option>
              <option value="1h">{t('opt1Hour')}</option>
              <option value="12h">{t('opt12Hours')}</option>
              <option value="1d">{t('opt1Day')}</option>
              <option value="7d">{t('opt7Days')}</option>
            </select>
            <p className="text-[11px] text-slate-500">
              Select how frequently automated JSON backup snapshots should be saved.
            </p>
          </div>

          <div className="space-y-2">
            <label className="block text-[11px] font-semibold text-slate-700">
              {t('lblFolderLocation')}
            </label>

            <div className="space-y-2">
              <button
                type="button"
                onClick={handleSelectFolder}
                className="w-full flex items-center justify-between px-3 py-2 text-xs font-semibold text-slate-900 bg-slate-100 hover:bg-slate-200 border border-slate-200 rounded-lg transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <FolderOpen className="w-4 h-4 text-emerald-700 shrink-0" />
                  <span className="truncate">
                    {dirHandle ? `Folder: ${dirHandle.name}` : t('btnSelectFolder')}
                  </span>
                </div>
                <span className="text-[11px] font-semibold text-emerald-700 shrink-0">
                  {dirHandle ? 'Change' : 'Select'}
                </span>
              </button>

              <div className="flex flex-col gap-1.5 text-[11px] text-slate-600 bg-slate-50 p-3 rounded-lg border border-slate-200">
                {dirHandle ? (
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="font-medium text-slate-900 flex items-center gap-1.5">
                      <Folder className="w-3.5 h-3.5 text-emerald-600" />
                      <span>
                        Direct Save Target: <strong>{dirHandle.name}</strong>
                      </span>
                    </span>

                    {permissionState === 'granted' ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200">
                        <Check className="w-3 h-3" /> Silent Save Active
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={handleGrantFolderPermission}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[10px] font-semibold bg-amber-600 hover:bg-amber-700 text-white shadow-xs transition-colors cursor-pointer"
                      >
                        <KeyRound className="w-3 h-3" /> Grant Permission
                      </button>
                    )}
                  </div>
                ) : (
                  <span>
                    Standard Auto-Save Mode: Snapshots saved silently in browser history (zero prompts).
                  </span>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Auto Backup Status & Execution Toolbar */}
        <div className="bg-slate-50 p-4 rounded-xl border border-slate-200">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs">
            <div className="space-y-1 font-mono tabular-nums text-[11px] text-slate-700">
              <div className="flex items-center gap-2">
                <span className="font-semibold text-slate-900">{t('lblLastAutoBackup')}:</span>
                <span>
                  {autoConfig.lastBackupTime
                    ? formatSafeDateTime(autoConfig.lastBackupTime, 'None yet')
                    : 'None yet'}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <span className="font-semibold text-slate-900">{t('lblNextAutoBackup')}:</span>
                <span className={autoConfig.enabled ? 'text-emerald-700 font-semibold' : 'text-slate-500'}>
                  {autoConfig.enabled && autoConfig.nextBackupTime
                    ? formatSafeDateTime(autoConfig.nextBackupTime, 'Disabled')
                    : 'Disabled'}
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={() => void runAutoBackup()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg shadow-xs transition-colors cursor-pointer shrink-0"
            >
              <Play className="w-3.5 h-3.5 fill-white" />
              <span>{t('btnRunAutoBackupNow')}</span>
            </button>
          </div>
        </div>

        {/* Auto-Backup Snapshots History List */}
        {snapshots.length > 0 && (
          <div className="space-y-2.5 pt-2 border-t border-slate-100">
            <div className="flex items-center justify-between text-xs">
              <span className="font-bold text-slate-800 flex items-center gap-1.5">
                <History className="w-4 h-4 text-emerald-700" />
                <span>Snapshot History ({snapshots.length})</span>
              </span>
            </div>

            <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl bg-white overflow-hidden">
              {snapshots.map((snap) => (
                <div
                  key={snap.id}
                  className="p-3.5 text-xs flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2.5 hover:bg-slate-50 transition-colors"
                >
                  <div className="space-y-0.5 font-mono tabular-nums">
                    <p className="font-semibold text-slate-900">
                      {formatSafeDateTime(snap.timestamp, 'Unknown time')}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      Invoices: {snap.invoiceCount} · Clients: {snap.clientCount} · Items: {snap.itemCount}
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => openImportPreview(snap.data)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>Restore</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleDownloadSnapshot(snap)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 border border-slate-200 rounded-lg cursor-pointer"
                    >
                      <Download className="w-3 h-3" />
                      <span>Download JSON</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleDeleteSnapshot(snap.id)}
                      className="min-w-[28px] min-h-[28px] inline-flex items-center justify-center text-slate-500 hover:text-rose-600 hover:bg-rose-50 rounded-lg cursor-pointer"
                      title="Delete Snapshot"
                      aria-label="Delete Snapshot"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Wipe Local Data Section */}
      {mode === 'guest' ? (
        <div className="bg-rose-50/70 border border-rose-200 rounded-xl p-6 space-y-3">
          <div className="flex items-center gap-2 text-rose-900">
            <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0" />
            <h2 className="text-sm font-bold">Danger Zone: Clear Local Data</h2>
          </div>
          <p className="text-xs text-rose-800 leading-relaxed">
            Wipe all invoices, saved clients, reusable items, and business profile settings stored in this browser&apos;s IndexedDB and LocalStorage.
          </p>

          <button
            type="button"
            onClick={() => setShowClearConfirm(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-lg shadow-xs transition-colors cursor-pointer"
          >
            <Trash2 className="w-4 h-4" />
            <span>{t('btnClearAllData')}</span>
          </button>
        </div>
      ) : hasLocalBrowserData ? (
        <div className="bg-amber-50/70 border border-amber-200 rounded-xl p-6 space-y-3">
          <div className="flex items-center gap-2 text-amber-950">
            <HardDrive className="w-5 h-5 text-amber-700 shrink-0" />
            <h2 className="text-sm font-bold">Local Browser Copy</h2>
          </div>
          <p className="text-xs text-amber-900 leading-relaxed">{t('clearLocalCopyDesc')}</p>

          <button
            type="button"
            onClick={() => setShowClearConfirm(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-amber-950 bg-white hover:bg-amber-100 border border-amber-300 rounded-lg shadow-xs transition-colors cursor-pointer"
          >
            <Trash2 className="w-4 h-4 text-amber-800" />
            <span>{t('btnClearLocalCopy')}</span>
          </button>
        </div>
      ) : null}

      {/* Import Modal */}
      {importedJson && (
        <div
          ref={importDialogRef}
          tabIndex={-1}
          role="dialog"
          aria-modal="true"
          aria-labelledby="import-backup-title"
          className="fixed inset-0 bg-slate-900/50 backdrop-blur-[2px] flex items-center justify-center p-4 z-50 focus:outline-none"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setImportedJson(null);
              setImportAnalysis(null);
            }
          }}
        >
          <div className="bg-white rounded-xl border border-slate-200 p-6 max-w-md w-full space-y-4 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 id="import-backup-title" className="text-sm font-bold text-slate-900">
                Confirm Data Import
              </h3>
              <button
                type="button"
                onClick={() => {
                  setImportedJson(null);
                  setImportAnalysis(null);
                }}
                aria-label="Close dialog"
                className="min-w-[28px] min-h-[28px] inline-flex items-center justify-center text-slate-500 hover:text-slate-800 hover:bg-slate-100 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <p className="text-slate-600">Found backup file exported on:</p>
                <p className="font-mono font-semibold text-slate-900 mt-0.5">
                  {formatSafeDateTime(importedJson.exportedAt, 'Unknown export date')}
                </p>
              </div>

              <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-200 space-y-1 font-mono tabular-nums text-[11px]">
                <p>• Invoices: {importAnalysis?.sanitized.invoices.length ?? importedJson.invoices?.length ?? 0}</p>
                <p>• Clients: {importAnalysis?.sanitized.clients.length ?? importedJson.clients?.length ?? 0}</p>
                <p>• Items: {importAnalysis?.sanitized.items.length ?? importedJson.items?.length ?? 0}</p>
                <p>• Profile: {importAnalysis?.sanitized.businessProfile?.name || importedJson.businessProfile?.name || 'Default'}</p>
              </div>

              {importAnalysis && importAnalysis.warnings.length > 0 && (
                <div
                  role="alert"
                  className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-950 text-xs space-y-1 leading-relaxed"
                >
                  <p className="font-bold flex items-center gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                    <span>Validation notes (valid rows will still import):</span>
                  </p>
                  <ul className="list-disc list-inside space-y-0.5 text-[11px] text-amber-900">
                    {importAnalysis.warnings.map((w, idx) => (
                      <li key={idx}>{w}</li>
                    ))}
                  </ul>
                </div>
              )}

              {mode === 'cloud' &&
                importAnalysis &&
                (importAnalysis.sanitized.clients.length > 200 ||
                  importAnalysis.sanitized.items.length > 200 ||
                  importAnalysis.sanitized.invoices.length > 100) && (
                  <p className="text-[11px] text-slate-600 leading-relaxed">
                    Large backup detected — records will be uploaded automatically in sequential batches.
                  </p>
                )}

              {mode === 'cloud' ? (
                <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-950 text-xs leading-relaxed">
                  Import into your cloud workspace (safely merges and skips duplicates — existing cloud invoices are never overwritten).
                </div>
              ) : (
                <div className="space-y-2 pt-1">
                  <label className="block text-[11px] font-semibold text-slate-600">
                    Import Strategy
                  </label>
                  <div className="space-y-1.5">
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="radio"
                        name="importMode"
                        checked={importMode === 'merge'}
                        onChange={() => setImportMode('merge')}
                        className="text-slate-900 focus:ring-slate-900"
                      />
                      <span className="font-medium text-slate-900">Merge with existing data</span>
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="radio"
                        name="importMode"
                        checked={importMode === 'replace'}
                        onChange={() => setImportMode('replace')}
                        className="text-rose-600 focus:ring-rose-600"
                      />
                      <span className="font-medium text-rose-700">Overwrite &amp; replace all data</span>
                    </label>
                  </div>
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => {
                  setImportedJson(null);
                  setImportAnalysis(null);
                }}
                className="px-4 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
              >
                {t('btnCancel')}
              </button>
              <button
                type="button"
                onClick={handleConfirmImport}
                disabled={isProcessing}
                className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg disabled:opacity-50 cursor-pointer"
              >
                {isProcessing ? 'Importing...' : 'Confirm Import'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Wipe Confirmation Modal */}
      {showClearConfirm && (
        <div
          ref={clearDialogRef}
          tabIndex={-1}
          role="dialog"
          aria-modal="true"
          aria-labelledby="clear-data-title"
          className="fixed inset-0 bg-slate-900/50 backdrop-blur-[2px] flex items-center justify-center p-4 z-50 focus:outline-none"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowClearConfirm(false);
          }}
        >
          <div className="bg-white rounded-xl border border-slate-200 p-6 max-w-sm w-full space-y-4 shadow-xl">
            <div className={`flex items-center gap-2 ${mode === 'cloud' ? 'text-amber-800' : 'text-rose-600'}`}>
              <AlertTriangle className="w-5 h-5 shrink-0" />
              <h3 id="clear-data-title" className="text-sm font-bold text-slate-900">
                {mode === 'cloud' ? 'Clear Local Browser Copy?' : 'Wipe All Local Data?'}
              </h3>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              {mode === 'cloud'
                ? 'Only local browser storage on this device will be cleared. Your cloud account data stays safe.'
                : 'Are you sure? This will delete all saved invoices, client profiles, item presets, and settings stored in this browser.'}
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
                onClick={handleClearAll}
                disabled={isProcessing}
                className="px-3.5 py-2 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-lg disabled:opacity-50 cursor-pointer"
              >
                {isProcessing ? 'Wiping...' : 'Wipe Data'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
