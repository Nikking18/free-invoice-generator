'use client';

import React, { useState, useEffect, useRef, useCallback, useSyncExternalStore } from 'react';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import type { Driver } from 'driver.js';
import {
  AlertCircle,
  CheckCircle2,
  RefreshCw,
  X,
} from 'lucide-react';
import type { Client, Invoice, ReusableItem } from '../lib/types';
import { filterCustomItems, isCustomBusinessProfile } from '../lib/localDataDetect';
import { isReadOnlyRole, ROLE_LABELS } from '../lib/roles';
import { Header, TabType } from './Header';
import { PrivacyModal, PrivacyStrip } from './PrivacyBanner';
import { InvoiceBuilder } from './InvoiceBuilder';
import { FeedbackWidget } from './FeedbackWidget';
import { SiteFooter } from './SiteFooter';
import { VoltAppSidebar, WorkspaceMiniFooter } from './VoltAppNav';

const WorkspaceTabFallback = () => (
  <div role="status" aria-live="polite" className="py-12 text-center text-xs text-slate-500">
    Loading…
  </div>
);

// Non-default tabs and the migration wizard load on demand so first paint only ships the builder.
const MigrationWizard = dynamic(() => import('./MigrationWizard').then((m) => m.MigrationWizard), { ssr: false });
const SavedInvoices = dynamic(() => import('./SavedInvoices').then((m) => m.SavedInvoices), { ssr: false, loading: WorkspaceTabFallback });
const ClientManagement = dynamic(() => import('./ClientManagement').then((m) => m.ClientManagement), { ssr: false, loading: WorkspaceTabFallback });
const ItemLibrary = dynamic(() => import('./ItemLibrary').then((m) => m.ItemLibrary), { ssr: false, loading: WorkspaceTabFallback });
const BusinessSettings = dynamic(() => import('./BusinessSettings').then((m) => m.BusinessSettings), { ssr: false, loading: WorkspaceTabFallback });
const BackupRestore = dynamic(() => import('./BackupRestore').then((m) => m.BackupRestore), { ssr: false, loading: WorkspaceTabFallback });
import { useAutoBackupScheduler } from '../hooks/useAutoBackupScheduler';
import {
  hasClientSessionHint as getClientSessionHintSnapshot,
  useRepository,
} from '../hooks/useRepository';
import { useTranslation } from '../lib/i18n/LanguageContext';
import {
  getTourSeenServerSnapshot,
  hasSeenProductTour,
  shouldAutoLaunchMandatoryTour,
  shouldAutoLaunchTour,
  snoozeProductTour,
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

function subscribeClientSessionHint(): () => void {
  return () => {};
}

function getClientSessionHintServerSnapshot(): boolean {
  return false;
}

const VALID_TABS: readonly TabType[] = ['builder', 'saved', 'clients', 'items', 'settings', 'backup'];

export interface HomeWorkspaceClientProps {
  initialTab?: TabType;
  seoOverview?: React.ReactNode;
}

export function HomeWorkspaceClient({ initialTab = 'builder', seoOverview }: HomeWorkspaceClientProps) {
  const { t } = useTranslation();
  const [activeTab, setActiveTab] = useState<TabType>(initialTab);
  const [showPrivacyModal, setShowPrivacyModal] = useState<boolean>(false);
  const [emailVerifyNotice, setEmailVerifyNotice] = useState<{
    kind: 'verified' | 'expired' | 'invalid';
    message: string;
  } | null>(null);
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
  const hasClientSessionHint = useSyncExternalStore(
    subscribeClientSessionHint,
    getClientSessionHintSnapshot,
    getClientSessionHintServerSnapshot
  );

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const tabParam = params.get('tab');
    const status = params.get('email_verify');
    const nextTab =
      tabParam && VALID_TABS.includes(tabParam as TabType) ? (tabParam as TabType) : null;
    const notice =
      status === 'verified'
        ? {
            kind: 'verified' as const,
            message: 'Business Reply-To email verified! You can now send invoices directly by email.',
          }
        : status === 'expired'
          ? {
              kind: 'expired' as const,
              message:
                'That email verification link has expired. Open Business Settings to request a fresh verification link.',
            }
          : status === 'invalid'
            ? {
                kind: 'invalid' as const,
                message:
                  'That email verification link is invalid. Open Business Settings to request a fresh verification link.',
              }
            : null;
    if (!nextTab && !notice) return;
    const id = requestAnimationFrame(() => {
      if (nextTab) setActiveTab(nextTab);
      if (notice) setEmailVerifyNotice(notice);
    });
    return () => cancelAnimationFrame(id);
  }, []);

  useEffect(() => {
    const onPopState = () => {
      const params = new URLSearchParams(window.location.search);
      const tabParam = params.get('tab');
      const nextTab =
        tabParam && VALID_TABS.includes(tabParam as TabType) ? (tabParam as TabType) : 'builder';
      setActiveTab(nextTab);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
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
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  // Support deep-link `/builder?edit=<invoiceId>` from the Money-in-Flight dashboard
  useEffect(() => {
    if (hasHandledEditParamRef.current || ws.isWorkspaceLoading) return;
    const params = new URLSearchParams(window.location.search);
    const editId = params.get('edit')?.trim();
    if (!editId) return;
    const target = ws.invoices.find((inv) => inv.id === editId);
    if (!target && ws.isRevalidating) return;
    if (!target && ws.invoices.length === 0) return;
    hasHandledEditParamRef.current = true;
    params.delete('edit');
    const nextSearch = params.toString();
    const nextUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}${window.location.hash}`;
    window.history.replaceState(null, '', nextUrl);
    if (target) {
      requestAnimationFrame(() => {
        if (!isMountedRef.current) return;
        ws.showInBuilder(target, { resetEditor: true });
        setActiveTab('builder');
      });
    }
  }, [ws]);

  // Auto-launch the guided tour for `/?tour=1` deep-links, or for first-time desktop visitors on the builder tab
  useEffect(() => {
    if (hasAutoLaunchedTourRef.current || !hasCurrentInvoice || ws.workspaceError) return;
    const params = new URLSearchParams(window.location.search);
    const isDeepLinkTour = params.get('tour') === '1';
    if (isDeepLinkTour) {
      params.delete('tour');
      const nextSearch = params.toString();
      const nextUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}${window.location.hash}`;
      window.history.replaceState(null, '', nextUrl);
      hasAutoLaunchedTourRef.current = true;
      autoLaunchTimerRef.current = window.setTimeout(() => {
        autoLaunchTimerRef.current = null;
        handleStartTourRef.current();
      }, 450);
      return;
    }

    const tabParam = params.get('tab')?.trim();
    const isBuilderTab = (!tabParam || tabParam === 'builder') && activeTab === 'builder';
    if (!isBuilderTab) return;
    if (!shouldAutoLaunchTour(window.innerWidth)) return;
    if (!shouldAutoLaunchMandatoryTour()) return;

    hasAutoLaunchedTourRef.current = true;
    autoLaunchTimerRef.current = window.setTimeout(() => {
      autoLaunchTimerRef.current = null;
      const liveTab = new URLSearchParams(window.location.search).get('tab')?.trim();
      if (liveTab && liveTab !== 'builder') return;
      handleStartTourRef.current();
    }, 450);
  }, [activeTab, hasCurrentInvoice, ws.workspaceError]);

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
    if (activeTab === 'builder' && tab !== 'builder') {
      ws.syncDraftToCurrentInvoice();
    }
    const tabChanged = tab !== activeTab;
    setActiveTab(tab);
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      if (tab === 'builder') {
        url.searchParams.delete('tab');
      } else {
        url.searchParams.set('tab', tab);
      }
      const nextUrl = `${url.pathname}${url.search}${url.hash}`;
      if (tabChanged) {
        window.history.pushState({}, '', nextUrl);
      } else {
        window.history.replaceState({}, '', nextUrl);
      }
    }
  };

  const handleNewInvoiceClick = async (): Promise<Invoice> => {
    const newInv = await ws.createNewInvoice();
    handleTabChange('builder');
    return newInv;
  };

  const handleOpenInvoice = (inv: Invoice) => {
    ws.showInBuilder(inv, { resetEditor: true });
    handleTabChange('builder');
  };

  const handleDuplicateInvoice = async (inv: Invoice): Promise<Invoice> => {
    const saved = await ws.duplicateInvoice(inv);
    handleTabChange('builder');
    return saved;
  };

  const handleCreateInvoiceForClient = async (client: Client) => {
    await ws.createInvoiceForClient(client);
    handleTabChange('builder');
  };

  const handleAddItemToInvoice = (item: ReusableItem) => {
    ws.addItemToInvoice(item);
    handleTabChange('builder');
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

  const isCloud = ws.mode === 'cloud' || (ws.isSessionPending && hasClientSessionHint);
  const showWorkspaceSkeleton =
    !ws.workspaceError &&
    ((ws.isWorkspaceLoading || (ws.isSessionPending && hasClientSessionHint)) && !ws.currentInvoice);

  const skeletonHeading =
    activeTab === 'saved'
      ? 'Saved Invoices'
      : activeTab === 'clients'
        ? t('tabClients')
        : activeTab === 'items'
          ? t('tabItemLibrary')
          : activeTab === 'settings'
            ? 'Business Settings'
            : activeTab === 'backup'
              ? t('tabBackup')
              : t('tabNewInvoice');

  const workspaceBody = (
    <div
      className={`min-h-screen text-[#0D1912] font-sans flex flex-col flex-1 min-w-0 ${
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
        hideDesktopTabs={isCloud}
        compactCloudDesktop={isCloud}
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
            role={emailVerifyNotice.kind === 'verified' ? 'status' : 'alert'}
            className={`no-print mb-4 px-4 py-3 rounded-xl border text-xs flex flex-wrap items-center justify-between gap-3 ${
              emailVerifyNotice.kind === 'verified'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
                : emailVerifyNotice.kind === 'expired'
                  ? 'bg-amber-50 border-amber-200 text-amber-950'
                  : 'bg-rose-50 border-rose-200 text-rose-950'
            }`}
          >
            <div className="flex items-center gap-2">
              {emailVerifyNotice.kind === 'verified' ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
              ) : (
                <AlertCircle
                  className={`w-4 h-4 shrink-0 ${
                    emailVerifyNotice.kind === 'expired' ? 'text-amber-700' : 'text-rose-600'
                  }`}
                />
              )}
              <span>{emailVerifyNotice.message}</span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {emailVerifyNotice.kind !== 'verified' && activeTab !== 'settings' && (
                <button
                  type="button"
                  onClick={() => handleTabChange('settings')}
                  className="px-3 py-1.5 rounded-lg bg-white/90 hover:bg-white border border-current/20 text-xs font-semibold transition-colors cursor-pointer"
                >
                  Open Business Settings
                </button>
              )}
              <button
                type="button"
                onClick={() => setEmailVerifyNotice(null)}
                aria-label="Dismiss"
                className={`min-w-[24px] min-h-[24px] inline-flex items-center justify-center rounded-lg cursor-pointer ${
                  emailVerifyNotice.kind === 'verified'
                    ? 'text-emerald-700 hover:text-emerald-950'
                    : emailVerifyNotice.kind === 'expired'
                      ? 'text-amber-700 hover:text-amber-950'
                      : 'text-rose-700 hover:text-rose-950'
                }`}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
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
              <h1 className="text-base font-bold text-slate-900">
                {ws.workspaceError.code === 'UNAUTHORIZED'
                  ? 'Session Expired'
                  : 'Could Not Load Cloud Workspace'}
              </h1>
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
        ) : showWorkspaceSkeleton ? (
          <div aria-busy="true" className="space-y-4">
            <span className="sr-only">Loading workspace</span>
            {activeTab === 'builder' ? (
              <>
                <div className="bg-[#112A1F] text-white border border-[rgba(203,224,210,0.16)] rounded-2xl px-3 py-2.5 sm:px-5 sm:py-3 shadow-[0_10px_28px_rgba(11,31,22,0.18)] flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <h1 className="font-display text-sm sm:text-base font-bold text-white tracking-[-0.02em] shrink-0 whitespace-nowrap">
                      {skeletonHeading}
                    </h1>
                    <div className="h-5 w-20 rounded-md bg-white/15 animate-pulse" />
                  </div>
                  <div className="flex items-center gap-2">
                    <div className="hidden sm:block h-7 w-20 rounded-full bg-white/10 animate-pulse" />
                    <div className="h-8 w-28 rounded-full bg-[#9FE870]/30 animate-pulse" />
                  </div>
                </div>
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-5">
                  <div className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
                    <div className="h-5 w-40 rounded bg-slate-100 animate-pulse" />
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="h-10 rounded-lg bg-slate-100 animate-pulse" />
                      <div className="h-10 rounded-lg bg-slate-100 animate-pulse" />
                    </div>
                    <div className="h-28 rounded-xl bg-slate-100 animate-pulse" />
                    <div className="h-24 rounded-xl bg-slate-100 animate-pulse" />
                  </div>
                  <div className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
                    <div className="h-5 w-32 rounded bg-slate-100 animate-pulse" />
                    <div className="h-72 rounded-xl bg-slate-100 animate-pulse" />
                  </div>
                </div>
              </>
            ) : (
              <>
                <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] flex items-center justify-between gap-4">
                  <div className="space-y-1.5 min-w-0">
                    <h1 className="text-base sm:text-lg font-bold text-slate-900 tracking-tight">
                      {skeletonHeading}
                    </h1>
                    <div className="h-3.5 w-56 max-w-full rounded bg-slate-100 animate-pulse" />
                  </div>
                  <div className="h-9 w-28 rounded-lg bg-slate-100 animate-pulse shrink-0" />
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
                  <div className="h-10 rounded-lg bg-slate-100 animate-pulse" />
                  <div className="h-14 rounded-lg bg-slate-100 animate-pulse" />
                  <div className="h-14 rounded-lg bg-slate-100 animate-pulse" />
                  <div className="h-14 rounded-lg bg-slate-100 animate-pulse" />
                </div>
              </>
            )}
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
                onDismissTourCue={() => snoozeProductTour()}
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
                onPatchProfile={ws.patchProfile}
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

      {!isCloud && seoOverview}

      {isCloud ? (
        <div className={activeTab === 'builder' ? 'pb-24 lg:pb-0' : undefined}>
          <WorkspaceMiniFooter />
        </div>
      ) : (
        <div className={activeTab === 'builder' ? 'pb-24 lg:pb-0 bg-white' : undefined}>
          <SiteFooter onShowPrivacy={() => setShowPrivacyModal(true)} />
        </div>
      )}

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

  if (!isCloud) {
    return workspaceBody;
  }

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-[#F5F8F5] text-[#0D1912]">
      <VoltAppSidebar
        active={activeTab}
        newInvoiceHref="/builder"
        workspaceCount={ws.planInfo.workspaces.length}
        initialOrgId={ws.planInfo.orgId}
        initialPlan={
          ws.planInfo.effectivePlan === 'free' ||
          ws.planInfo.effectivePlan === 'pro' ||
          ws.planInfo.effectivePlan === 'business'
            ? ws.planInfo.effectivePlan
            : undefined
        }
        collapsible={true}
        showBuilderExtras={true}
        hideMobileBar={false}
        onSelectBuilderTab={handleTabChange}
        onNewInvoiceClick={() => void handleNewInvoiceClick()}
      />
      {workspaceBody}
    </div>
  );
}
