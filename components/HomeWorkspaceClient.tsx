'use client';

import React, { useState, useEffect, useRef, useCallback, useSyncExternalStore } from 'react';
import Link from 'next/link';
import type { Driver } from 'driver.js';
import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  RefreshCw,
  X,
} from 'lucide-react';
import type { Client, Invoice, ReusableItem } from '../lib/types';
import { filterCustomItems, isCustomBusinessProfile } from '../lib/localDataDetect';
import { isReadOnlyRole, ROLE_LABELS } from '../lib/roles';
import { Header, TabType } from './Header';
import { PrivacyModal, PrivacyStrip } from './PrivacyBanner';
import { MigrationWizard } from './MigrationWizard';
import { InvoiceBuilder } from './InvoiceBuilder';
import { SavedInvoices } from './SavedInvoices';
import { ClientManagement } from './ClientManagement';
import { ItemLibrary } from './ItemLibrary';
import { BusinessSettings } from './BusinessSettings';
import { BackupRestore } from './BackupRestore';
import { FeedbackWidget } from './FeedbackWidget';
import { SiteFooter } from './SiteFooter';
import { useAutoBackupScheduler } from '../hooks/useAutoBackupScheduler';
import { useRepository } from '../hooks/useRepository';
import { useTranslation } from '../lib/i18n/LanguageContext';
import {
  getTourSeenServerSnapshot,
  hasSeenProductTour,
  markProductTourSeen,
  shouldAutoLaunchTour,
  startProductTour,
  subscribeTourSeen,
  type TourMobileView,
} from '../lib/productTour';
import { trackSignUpIfPending, trackTourStarted } from '../lib/analytics';

const PRIVACY_ACK_KEY = 'fig_privacy_ack';
const PRIVACY_ACK_EVENT = 'fig-privacy-ack-change';

function subscribePrivacyAck(callback: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const onChange = () => callback();
  window.addEventListener('storage', onChange);
  window.addEventListener(PRIVACY_ACK_EVENT, onChange);
  return () => {
    window.removeEventListener('storage', onChange);
    window.removeEventListener(PRIVACY_ACK_EVENT, onChange);
  };
}

function getPrivacyAckSnapshot(): boolean {
  try {
    return localStorage.getItem(PRIVACY_ACK_KEY) === 'true';
  } catch {
    return false;
  }
}

function getPrivacyAckServerSnapshot(): boolean {
  return true;
}

function persistPrivacyAck(): void {
  try {
    localStorage.setItem(PRIVACY_ACK_KEY, 'true');
  } catch {
    /* storage blocked */
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(PRIVACY_ACK_EVENT));
  }
}

const VALID_TABS: readonly TabType[] = ['builder', 'saved', 'clients', 'items', 'settings', 'backup'];

export interface HomeWorkspaceClientProps {
  seoOverview?: React.ReactNode;
}

export function HomeWorkspaceClient({ seoOverview }: HomeWorkspaceClientProps) {
  const { t } = useTranslation();
  const [activeTab, setActiveTab] = useState<TabType>('builder');
  const [showPrivacyModal, setShowPrivacyModal] = useState<boolean>(false);
  const [emailVerifyNotice, setEmailVerifyNotice] = useState<string | null>(null);
  const activeTourRef = useRef<Driver | null>(null);
  const hasAutoLaunchedTourRef = useRef<boolean>(false);
  const autoLaunchTimerRef = useRef<number | null>(null);
  const isPrivacyAcknowledged = useSyncExternalStore(
    subscribePrivacyAck,
    getPrivacyAckSnapshot,
    getPrivacyAckServerSnapshot
  );
  const hasSeenTour = useSyncExternalStore(
    subscribeTourSeen,
    hasSeenProductTour,
    getTourSeenServerSnapshot
  );

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const tabParam = params.get('tab');
    const status = params.get('email_verify');
    const nextTab =
      tabParam && VALID_TABS.includes(tabParam as TabType) ? (tabParam as TabType) : null;
    const msg =
      status === 'verified'
        ? 'Business Reply-To email verified! You can now send invoices directly by email.'
        : status === 'expired' || status === 'invalid'
          ? 'That email verification link has expired. Open the Send modal to request a fresh one.'
          : null;
    if (!nextTab && !msg) return;
    const id = requestAnimationFrame(() => {
      if (nextTab) setActiveTab(nextTab);
      if (msg) setEmailVerifyNotice(msg);
    });
    return () => cancelAnimationFrame(id);
  }, []);

  const ws = useRepository();

  useEffect(() => {
    if (ws.mode === 'cloud' && ws.planInfo.orgId) {
      trackSignUpIfPending(ws.planInfo.orgId);
    }
  }, [ws.mode, ws.planInfo.orgId]);

  const dispatchTourMobileView = useCallback((view: TourMobileView) => {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent<TourMobileView>('fig-tour-mobile-view', { detail: view }));
    }
  }, []);

  const handleStartTour = useCallback(() => {
    if (activeTourRef.current?.isActive()) {
      activeTourRef.current.destroy();
    }
    const isViewer = ws.mode === 'cloud' && isReadOnlyRole(ws.planInfo.role);
    trackTourStarted(ws.mode, isViewer);
    setActiveTab('builder');
    const launch = () => {
      void startProductTour({
        t,
        mode: ws.mode,
        isReadOnlyViewer: isViewer,
        onMobileViewChange: dispatchTourMobileView,
        onComplete: () => {
          activeTourRef.current = null;
        },
      }).then((instance) => {
        activeTourRef.current = instance;
      });
    };
    requestAnimationFrame(() => {
      requestAnimationFrame(launch);
    });
  }, [dispatchTourMobileView, t, ws.mode, ws.planInfo.role]);

  const handleStartTourRef = useRef(handleStartTour);
  useEffect(() => {
    handleStartTourRef.current = handleStartTour;
  }, [handleStartTour]);

  // Clean up any active Driver.js tour or pending auto-launch timer if workspace unmounts
  useEffect(() => {
    return () => {
      if (autoLaunchTimerRef.current !== null) {
        window.clearTimeout(autoLaunchTimerRef.current);
        autoLaunchTimerRef.current = null;
      }
      if (activeTourRef.current?.isActive()) {
        activeTourRef.current.destroy();
      }
      activeTourRef.current = null;
    };
  }, []);

  const hasCurrentInvoice = Boolean(ws.currentInvoice);
  const hasHandledEditParamRef = useRef(false);

  // Support deep-link `/builder?edit=<invoiceId>` from the Money-in-Flight dashboard
  useEffect(() => {
    if (hasHandledEditParamRef.current || ws.isWorkspaceLoading || ws.invoices.length === 0) return;
    const params = new URLSearchParams(window.location.search);
    const editId = params.get('edit')?.trim();
    if (!editId) return;
    const target = ws.invoices.find((inv) => inv.id === editId);
    hasHandledEditParamRef.current = true;
    params.delete('edit');
    const nextSearch = params.toString();
    const nextUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}${window.location.hash}`;
    window.history.replaceState(null, '', nextUrl);
    if (target) {
      const id = requestAnimationFrame(() => {
        ws.showInBuilder(target, { resetEditor: true });
        setActiveTab('builder');
      });
      return () => cancelAnimationFrame(id);
    }
  }, [ws]);

  // Support deep-link `/?tour=1` for welcome emails, launch demos & onboarding links
  useEffect(() => {
    if (hasAutoLaunchedTourRef.current || !hasCurrentInvoice) return;
    const params = new URLSearchParams(window.location.search);
    if (params.get('tour') !== '1') return;
    hasAutoLaunchedTourRef.current = true;
    params.delete('tour');
    const nextSearch = params.toString();
    const nextUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}${window.location.hash}`;
    window.history.replaceState(null, '', nextUrl);
    if (!shouldAutoLaunchTour(window.innerWidth)) return;
    autoLaunchTimerRef.current = window.setTimeout(() => {
      autoLaunchTimerRef.current = null;
      handleStartTourRef.current();
    }, 350);
  }, [hasCurrentInvoice]);

  // Background auto-backup runs on every tab, not just the Backup tab
  useAutoBackupScheduler({
    businessProfile: ws.profile,
    clients: ws.clients,
    items: ws.items,
    invoices: ws.invoices,
  });

  const handleClosePrivacyModal = () => {
    setShowPrivacyModal(false);
    persistPrivacyAck();
  };

  const hasReturningLocalData =
    ws.mode === 'guest' &&
    (ws.invoices.length > 0 ||
      ws.clients.length > 0 ||
      filterCustomItems(ws.items).length > 0 ||
      isCustomBusinessProfile(ws.profile));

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
    <div
      className={`min-h-screen text-[#0D1912] font-sans flex flex-col ${
        activeTab === 'builder' ? 'bg-studio-mat' : 'bg-[#F5F8F5]'
      }`}
    >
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
        onShowPrivacyModal={() => setShowPrivacyModal(true)}
        onStartTour={handleStartTour}
      />

      {/* Main Container */}
      <main id="main-content" className="flex-1 max-w-[1440px] w-full mx-auto px-3 sm:px-6 lg:px-8 py-3 sm:py-4 min-h-[820px]">
        {/* Fallback privacy strip only when Guest QuotaBanner is unavailable (prevents 5-bar chrome stacking) */}
        {ws.mode === 'guest' &&
          activeTab === 'builder' &&
          !ws.workspaceError &&
          Boolean(ws.currentInvoice) &&
          !ws.quotaState?.quota &&
          !isPrivacyAcknowledged && (
            <PrivacyStrip
              onOpenDetails={() => setShowPrivacyModal(true)}
              onDismiss={persistPrivacyAck}
            />
          )}

        {/* Role guidance notice for Approver vs read-only Viewer */}
        {ws.mode === 'cloud' && ws.planInfo.role === 'approver' ? (
          <div
            role="status"
            className="no-print mb-4 px-4 py-3 rounded-xl bg-emerald-50/80 border border-emerald-200 text-emerald-950 text-xs flex flex-wrap items-center justify-between gap-3"
          >
            <span>
              <strong>Approver access</strong> in <strong>{ws.planInfo.orgName}</strong> — review
              invoices, download PDFs, and approve invoices in{' '}
              <strong>Saved Invoices</strong>. Creating, editing, or sending records requires
              Member, Accountant, or Admin permission.
            </span>
            {activeTab !== 'saved' && (
              <button
                type="button"
                onClick={() => handleTabChange('saved')}
                className="shrink-0 px-3.5 py-1.5 rounded-full bg-[#112A1F] hover:bg-[#1B3E2E] text-[#9FE870] text-xs font-bold transition-colors cursor-pointer"
              >
                Open Saved Invoices
              </button>
            )}
          </div>
        ) : ws.mode === 'cloud' && isReadOnlyRole(ws.planInfo.role) ? (
          <div
            role="status"
            className="no-print mb-4 px-4 py-3 rounded-xl bg-slate-100 border border-slate-200 text-slate-800 text-xs flex items-center justify-between gap-3"
          >
            <span>
              <strong>
                Read-only{' '}
                {ws.planInfo.role !== 'guest' ? ROLE_LABELS[ws.planInfo.role] : 'Viewer'} access
              </strong>{' '}
              in <strong>{ws.planInfo.orgName}</strong> — you can view
              invoices and download PDFs, while creating or editing records requires Member, Accountant, or Admin permission.
            </span>
          </div>
        ) : null}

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
                hasLocalData={hasReturningLocalData}
                onQuotaUpdated={ws.updateQuotaFromHeaders}
                onSaveInvoice={ws.saveInvoice}
                onSaveClient={ws.saveClient}
                onSaveProfile={ws.saveProfile}
                onOpenSettings={() => handleTabChange('settings')}
                onOpenPrivacyModal={() => setShowPrivacyModal(true)}
                onNewInvoice={() => void handleNewInvoiceClick()}
                onChangeInvoice={ws.handleBuilderChange}
                onStartTour={handleStartTour}
                showTourCue={!hasSeenTour}
                onDismissTourCue={markProductTourSeen}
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

      {seoOverview}

      <div className={activeTab === 'builder' ? 'pb-24 lg:pb-0 bg-white' : undefined}>
        <SiteFooter onShowPrivacy={() => setShowPrivacyModal(true)} />
      </div>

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
