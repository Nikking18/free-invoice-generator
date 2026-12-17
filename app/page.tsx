'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  ArrowUpRight,
  CheckCircle2,
  Cloud,
  FileCheck2,
  Loader2,
  Lock,
  RefreshCw,
  Sparkles,
  X,
} from 'lucide-react';
import type { Client, Invoice, ReusableItem } from '../lib/types';
import { flushDraftInvoice } from '../lib/draft';
import { Header, TabType } from '../components/Header';
import { PrivacyModal } from '../components/PrivacyBanner';
import { MigrationWizard } from '../components/MigrationWizard';
import { InvoiceBuilder } from '../components/InvoiceBuilder';
import { SavedInvoices } from '../components/SavedInvoices';
import { ClientManagement } from '../components/ClientManagement';
import { ItemLibrary } from '../components/ItemLibrary';
import { BusinessSettings } from '../components/BusinessSettings';
import { BackupRestore } from '../components/BackupRestore';
import { FeedbackWidget } from '../components/FeedbackWidget';
import { SiteFooter } from '../components/SiteFooter';
import { useAutoBackupScheduler } from '../hooks/useAutoBackupScheduler';
import { useRepository } from '../hooks/useRepository';

const PRIVACY_ACK_KEY = 'fig_privacy_ack';

export default function Page() {
  const [activeTab, setActiveTab] = useState<TabType>('builder');
  const [showPrivacyModal, setShowPrivacyModal] = useState<boolean>(false);
  const [emailVerifyNotice, setEmailVerifyNotice] = useState<string | null>(null);

  useEffect(() => {
    const status = new URLSearchParams(window.location.search).get('email_verify');
    if (!status) return;
    const msg =
      status === 'verified'
        ? 'Business Reply-To email verified! You can now send invoices directly by email.'
        : status === 'expired' || status === 'invalid'
          ? 'That email verification link has expired. Open the Send modal to request a fresh one.'
          : null;
    if (!msg) return;
    const id = requestAnimationFrame(() => setEmailVerifyNotice(msg));
    return () => cancelAnimationFrame(id);
  }, []);

  const ws = useRepository();

  // Background auto-backup runs on every tab, not just the Backup tab
  useAutoBackupScheduler({
    businessProfile: ws.profile,
    clients: ws.clients,
    items: ws.items,
    invoices: ws.invoices,
  });

  // Auto-show the privacy notice once after 5s ONLY in Guest Mode and never over MigrationWizard
  useEffect(() => {
    if (ws.isSessionPending || ws.mode !== 'guest' || ws.showMigrationWizard) return;
    let acknowledged = false;
    try {
      acknowledged = localStorage.getItem(PRIVACY_ACK_KEY) === 'true';
    } catch {
      /* storage blocked */
    }
    if (acknowledged) return;
    const timer = setTimeout(() => setShowPrivacyModal(true), 5000);
    return () => clearTimeout(timer);
  }, [ws.isSessionPending, ws.mode, ws.showMigrationWizard]);

  const handleClosePrivacyModal = () => {
    setShowPrivacyModal(false);
    try {
      localStorage.setItem(PRIVACY_ACK_KEY, 'true');
    } catch {
      /* storage blocked */
    }
  };

  const handleTabChange = (tab: TabType) => {
    if (activeTab === 'builder') {
      ws.syncDraftToCurrentInvoice();
    }
    setActiveTab(tab);
  };

  const handleNewInvoiceClick = async (): Promise<Invoice> => {
    const newInv = await ws.createNewInvoice();
    setActiveTab('builder');
    return newInv;
  };

  const handleOpenInvoice = (inv: Invoice) => {
    ws.showInBuilder(inv, { resetEditor: true });
    setActiveTab('builder');
  };

  const handleDuplicateInvoice = async (inv: Invoice): Promise<Invoice> => {
    const saved = await ws.duplicateInvoice(inv);
    setActiveTab('builder');
    return saved;
  };

  const handleCreateInvoiceForClient = async (client: Client) => {
    await ws.createInvoiceForClient(client);
    setActiveTab('builder');
  };

  const handleAddItemToInvoice = (item: ReusableItem) => {
    ws.addItemToInvoice(item);
    setActiveTab('builder');
  };

  const handleClearLocalData = async () => {
    await ws.clearLocalData();
    if (ws.mode === 'guest') {
      setActiveTab('builder');
    }
  };

  const cloudUsage =
    ws.mode === 'cloud'
      ? {
          invoices: ws.invoices.length,
          clients: ws.clients.length,
          items: ws.items.length,
        }
      : undefined;

  return (
    <div className="min-h-screen bg-[#F6F7F9] text-slate-900 font-sans flex flex-col">
      {/* Main Header & Tab Navigation */}
      <Header
        activeTab={activeTab}
        setActiveTab={handleTabChange}
        savedCount={ws.invoices.length}
        mode={ws.mode}
        isSessionPending={ws.isSessionPending}
        planInfo={ws.planInfo}
        cloudUsage={cloudUsage}
        hasPendingLocalMigration={ws.hasPendingLocalMigration}
        pendingLocalCount={ws.localDataStatus?.totalRecords}
        onOpenMigrationWizard={() => void ws.openMigrationWizard()}
        onSwitchWorkspace={ws.switchWorkspace}
        onSignOut={ws.signOut}
      />

      {/* Main Container */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-5 sm:py-6 min-h-[820px]">
        {/* Compact High-Trust Guest Value Strip (preserves instant above-the-fold builder access) */}
        {ws.mode === 'guest' && activeTab === 'builder' && !ws.workspaceError && (
          <div className="no-print mb-5 rounded-xl border border-slate-200 bg-white px-4 py-2.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] flex flex-col md:flex-row md:items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs">
              <span className="font-semibold text-slate-900">
                Create &amp; export PDF invoices — no signup required
              </span>
              <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-600">
                <span className="inline-flex items-center gap-1">
                  <Lock className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                  Drafts saved in browser
                </span>
                <span className="inline-flex items-center gap-1">
                  <Sparkles className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                  5 editorial templates
                </span>
                <span className="inline-flex items-center gap-1">
                  <FileCheck2 className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                  Vector PDF export
                </span>
              </div>
            </div>

            <Link
              href="/login?reason=guest_strip"
              onClick={() => flushDraftInvoice()}
              className="inline-flex items-center gap-1.5 self-start md:self-auto px-3 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
            >
              <Cloud className="w-3.5 h-3.5 shrink-0" />
              <span>Free Cloud Sync</span>
              <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
            </Link>
          </div>
        )}

        {/* Read-only Viewer (Accountant) role notice */}
        {ws.mode === 'cloud' && ws.planInfo.role === 'viewer' && (
          <div
            role="status"
            className="no-print mb-4 px-4 py-3 rounded-xl bg-slate-100 border border-slate-200 text-slate-800 text-xs flex items-center justify-between gap-3"
          >
            <span>
              <strong>Read-only Viewer access</strong> in <strong>{ws.planInfo.orgName}</strong> — you can view
              invoices and download PDFs, while creating or editing records requires Member or Admin permission.
            </span>
          </div>
        )}

        {/* Email Reply-To verification notice */}
        {emailVerifyNotice && (
          <div
            role="status"
            className="no-print mb-4 px-4 py-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-950 text-xs flex items-center justify-between gap-3"
          >
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
              <span>{emailVerifyNotice}</span>
            </div>
            <button
              type="button"
              onClick={() => setEmailVerifyNotice(null)}
              aria-label="Dismiss"
              className="text-emerald-700 hover:text-emerald-950 min-w-[24px] min-h-[24px] inline-flex items-center justify-center rounded-lg cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Guest -> Cloud unsaved draft handoff notice */}
        {ws.handoffMessage && (
          <div
            role="status"
            className="no-print mb-4 px-4 py-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-950 text-xs flex items-center justify-between gap-3"
          >
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
              <span>{ws.handoffMessage}</span>
            </div>
            <button
              type="button"
              onClick={ws.dismissHandoffMessage}
              aria-label="Dismiss"
              className="text-emerald-700 hover:text-emerald-950 min-w-[24px] min-h-[24px] inline-flex items-center justify-center rounded-lg cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Cloud load error shell (never silently falls back to local IndexedDB when signed in) */}
        {ws.workspaceError ? (
          <div className="max-w-md mx-auto mt-16 bg-white border border-slate-200 rounded-xl p-6 shadow-sm text-center space-y-4">
            <div className="w-11 h-11 mx-auto rounded-xl bg-rose-50 border border-rose-200 text-rose-600 flex items-center justify-center">
              <AlertCircle className="w-5 h-5" />
            </div>
            <div className="space-y-1">
              <h2 className="text-base font-bold text-slate-900">
                {ws.workspaceError.code === 'UNAUTHORIZED'
                  ? 'Session Expired'
                  : 'Could Not Load Cloud Workspace'}
              </h2>
              <p className="text-xs text-slate-600 leading-relaxed">
                {ws.workspaceError.userMessage}
              </p>
            </div>
            <div className="flex items-center justify-center gap-2 pt-1">
              {ws.workspaceError.code === 'UNAUTHORIZED' ? (
                <Link
                  href="/login?reason=session_expired"
                  className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors"
                >
                  Sign In Again
                </Link>
              ) : (
                <button
                  type="button"
                  onClick={() => void ws.retryLoadWorkspace()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Retry</span>
                </button>
              )}
            </div>
          </div>
        ) : (ws.isSessionPending || ws.isWorkspaceLoading) && !ws.currentInvoice ? (
          <div className="flex items-center justify-center py-24">
            <div className="bg-white border border-slate-200 rounded-xl px-5 py-3.5 shadow-sm flex items-center gap-3 text-xs font-medium text-slate-600">
              <Loader2 className="w-4 h-4 animate-spin text-slate-900" />
              <span>
                {ws.mode === 'cloud'
                  ? 'Loading your cloud workspace...'
                  : 'Preparing invoice workspace...'}
              </span>
            </div>
          </div>
        ) : (
          <>
            {activeTab === 'builder' && ws.currentInvoice && (
              <InvoiceBuilder
                key={ws.builderSessionKey}
                initialInvoice={ws.currentInvoice}
                businessProfile={ws.profile}
                clients={ws.clients}
                items={ws.items}
                mode={ws.mode}
                planInfo={ws.planInfo}
                quotaState={ws.quotaState}
                onQuotaUpdated={ws.updateQuotaFromHeaders}
                onSaveInvoice={ws.saveInvoice}
                onSaveClient={ws.saveClient}
                onNewInvoice={() => void handleNewInvoiceClick()}
                onChangeInvoice={ws.handleBuilderChange}
              />
            )}

            {activeTab === 'saved' && (
              <SavedInvoices
                invoices={ws.invoices}
                businessProfile={ws.profile}
                mode={ws.mode}
                planInfo={ws.planInfo}
                quotaState={ws.quotaState}
                onQuotaUpdated={ws.updateQuotaFromHeaders}
                onOpenInvoice={handleOpenInvoice}
                onDuplicateInvoice={handleDuplicateInvoice}
                onMarkAsPaid={ws.markInvoiceAsPaid}
                onDeleteInvoice={ws.deleteInvoice}
                onRefreshInvoices={ws.refreshInvoices}
                onCreateNewClick={() => void handleNewInvoiceClick()}
              />
            )}

            {activeTab === 'clients' && (
              <ClientManagement
                clients={ws.clients}
                planInfo={ws.planInfo}
                onSaveClient={ws.saveClient}
                onDeleteClient={ws.deleteClient}
                onCreateInvoiceForClient={(c) => void handleCreateInvoiceForClient(c)}
              />
            )}

            {activeTab === 'items' && (
              <ItemLibrary
                items={ws.items}
                currencySymbol={ws.profile.defaultCurrencySymbol || '$'}
                currencyCode={ws.profile.defaultCurrency || 'USD'}
                planInfo={ws.planInfo}
                onSaveItem={ws.saveItem}
                onDeleteItem={ws.deleteItem}
                onRestorePresets={ws.restorePresets}
                onAddItemToInvoice={handleAddItemToInvoice}
              />
            )}

            {activeTab === 'settings' && (
              <BusinessSettings
                profile={ws.profile}
                mode={ws.mode}
                planInfo={ws.planInfo}
                onSaveProfile={ws.saveProfile}
                onClearProfile={ws.resetProfile}
                onUploadLogo={ws.uploadLogo}
                onRemoveLogo={ws.removeLogo}
              />
            )}

            {activeTab === 'backup' && (
              <BackupRestore
                businessProfile={ws.profile}
                clients={ws.clients}
                items={ws.items}
                invoices={ws.invoices}
                mode={ws.mode}
                hasLocalBrowserData={Boolean(ws.localDataStatus?.hasRealData)}
                hasPendingLocalMigration={ws.hasPendingLocalMigration}
                onOpenMigrationWizard={() => void ws.openMigrationWizard()}
                onImportBackup={(data, importMode) =>
                  ws.importBackup(data, importMode, { source: 'json_backup' })
                }
                onClearAllData={handleClearLocalData}
              />
            )}
          </>
        )}
      </main>

      <SiteFooter onShowPrivacy={() => setShowPrivacyModal(true)} />

      {/* Feedback & Suggestion Widget on bottom-right */}
      <FeedbackWidget />

      {/* Returning-User Local -> Cloud Migration Wizard */}
      <MigrationWizard
        isOpen={ws.showMigrationWizard}
        localData={ws.localDataStatus}
        planInfo={ws.planInfo}
        onImport={(data, options) => ws.importBackup(data, 'merge', options)}
        onDismiss={ws.dismissMigrationWizard}
        onComplete={ws.completeMigration}
      />

      {/* Privacy Policy Modal */}
      <PrivacyModal
        isOpen={showPrivacyModal && !ws.showMigrationWizard}
        mode={ws.mode}
        onClose={handleClosePrivacyModal}
      />
    </div>
  );
}
