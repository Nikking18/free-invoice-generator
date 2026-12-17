'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { AlertCircle, CheckCircle2, Loader2, RefreshCw, X } from 'lucide-react';
import type { Client, Invoice, ReusableItem } from '../lib/types';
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
  const [emailVerifyNotice, setEmailVerifyNotice] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    const status = new URLSearchParams(window.location.search).get('email_verify');
    if (status === 'verified') {
      return 'Business Reply-To email verified! You can now send invoices directly by email.';
    }
    if (status === 'expired' || status === 'invalid') {
      return 'That email verification link has expired. Open the Send modal to request a fresh one.';
    }
    return null;
  });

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
    <div className="min-h-screen bg-[#F8F9FA] text-gray-900 font-sans flex flex-col">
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
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 min-h-[850px]">
        {/* Read-only Viewer (Accountant) role notice */}
        {ws.mode === 'cloud' && ws.planInfo.role === 'viewer' && (
          <div
            role="status"
            className="no-print mb-4 px-3.5 py-2.5 rounded-sm bg-gray-100 border border-gray-300 text-gray-800 text-xs flex items-center justify-between gap-3"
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
            className="no-print mb-4 p-3 rounded-sm bg-emerald-50 border border-emerald-300 text-emerald-950 text-xs flex items-center justify-between gap-3"
          >
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
              <span>{emailVerifyNotice}</span>
            </div>
            <button
              type="button"
              onClick={() => setEmailVerifyNotice(null)}
              aria-label="Dismiss"
              className="text-emerald-700 hover:text-emerald-950 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Guest -> Cloud unsaved draft handoff notice */}
        {ws.handoffMessage && (
          <div
            role="status"
            className="no-print mb-4 p-3 rounded-sm bg-emerald-50 border border-emerald-300 text-emerald-950 text-xs flex items-center justify-between gap-3"
          >
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
              <span>{ws.handoffMessage}</span>
            </div>
            <button
              type="button"
              onClick={ws.dismissHandoffMessage}
              aria-label="Dismiss"
              className="text-emerald-700 hover:text-emerald-950 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Cloud load error shell (never silently falls back to local IndexedDB when signed in) */}
        {ws.workspaceError ? (
          <div className="max-w-md mx-auto mt-16 bg-white border border-gray-200 rounded-sm p-6 shadow-xs text-center space-y-4">
            <div className="w-10 h-10 mx-auto rounded-sm bg-rose-50 border border-rose-200 text-rose-600 flex items-center justify-center">
              <AlertCircle className="w-5 h-5" />
            </div>
            <div className="space-y-1">
              <h2 className="text-sm font-bold uppercase tracking-tight text-gray-900">
                {ws.workspaceError.code === 'UNAUTHORIZED'
                  ? 'Session Expired'
                  : 'Could Not Load Cloud Workspace'}
              </h2>
              <p className="text-xs text-gray-600 leading-relaxed">
                {ws.workspaceError.userMessage}
              </p>
            </div>
            <div className="flex items-center justify-center gap-2 pt-1">
              {ws.workspaceError.code === 'UNAUTHORIZED' ? (
                <Link
                  href="/login?reason=session_expired"
                  className="px-4 py-2 text-xs font-bold uppercase tracking-wider text-white bg-gray-900 hover:bg-gray-800 rounded-sm"
                >
                  Sign In Again
                </Link>
              ) : (
                <button
                  type="button"
                  onClick={() => void ws.retryLoadWorkspace()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold uppercase tracking-wider text-white bg-gray-900 hover:bg-gray-800 rounded-sm cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Retry</span>
                </button>
              )}
            </div>
          </div>
        ) : (ws.isSessionPending || ws.isWorkspaceLoading) && !ws.currentInvoice ? (
          <div className="flex items-center justify-center py-24">
            <div className="bg-white border border-gray-200 rounded-sm px-5 py-4 shadow-xs flex items-center gap-3 text-xs font-medium text-gray-600">
              <Loader2 className="w-4 h-4 animate-spin text-gray-900" />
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
