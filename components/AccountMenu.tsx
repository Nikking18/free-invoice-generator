'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  Building2,
  Check,
  ChevronDown,
  CreditCard,
  Database,
  LogIn,
  LogOut,
  ShieldCheck,
  Sparkles,
  UploadCloud,
  Users,
} from 'lucide-react';
import { useTranslation } from '../lib/i18n/LanguageContext';
import { flushDraftInvoice } from '../lib/draft';
import type { WorkspaceMode, WorkspacePlanInfo } from '../lib/repo/types';
import { FREE_CLOUD_LIMITS } from '../lib/entitlements';

interface AccountMenuProps {
  mode: WorkspaceMode;
  isSessionPending: boolean;
  planInfo: WorkspacePlanInfo;
  cloudUsage?: { invoices: number; clients: number; items: number };
  hasPendingLocalMigration?: boolean;
  pendingLocalCount?: number;
  onOpenMigrationWizard?: () => void;
  onNavigateTab?: (tab: 'settings' | 'backup') => void;
  onSwitchWorkspace?: (organizationId: string) => Promise<void>;
  onSignOut: () => Promise<void>;
}

function getInitials(name?: string | null, email?: string | null): string {
  const src = (name || email || '?').trim();
  const parts = src.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return src.slice(0, 2).toUpperCase();
}

function formatShortDate(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

export function AccountMenu({
  mode,
  isSessionPending,
  planInfo,
  cloudUsage,
  hasPendingLocalMigration,
  pendingLocalCount,
  onOpenMigrationWizard,
  onNavigateTab,
  onSwitchWorkspace,
  onSignOut,
}: AccountMenuProps) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [isSigningOut, setIsSigningOut] = useState(false);
  const [switchingOrgId, setSwitchingOrgId] = useState<string | null>(null);
  const [avatarFailed, setAvatarFailed] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  // State A: Auth loading skeleton
  if (isSessionPending) {
    return <div className="h-8 w-24 rounded-sm bg-gray-100 animate-pulse shrink-0" aria-hidden="true" />;
  }

  // State B: Guest Mode CTA
  if (mode === 'guest' || !planInfo.user) {
    return (
      <Link
        href="/login"
        onClick={() => flushDraftInvoice()}
        className="bg-gray-900 hover:bg-gray-800 text-white text-xs font-bold px-3 py-1.5 rounded-sm inline-flex items-center gap-1.5 whitespace-nowrap transition-colors shadow-xs shrink-0"
      >
        <LogIn className="w-3.5 h-3.5 shrink-0" />
        <span className="sm:hidden">{t('btnSignIn')}</span>
        <span className="hidden sm:inline">{t('btnSignInFree')}</span>
      </Link>
    );
  }

  // State C: Signed-in Account Menu
  const user = planInfo.user;
  const initials = getInitials(user.name, user.email);

  const planBadge = (() => {
    if (planInfo.isTrial) {
      return {
        shortLabel: `${t('planProTrial')} · ${planInfo.trialDaysLeft}d`,
        fullLabel: `${t('planProTrial')} — ${planInfo.trialDaysLeft} ${t('daysLeft')}`,
        cls: 'bg-emerald-50 text-emerald-800 border-emerald-300',
      };
    }
    if (planInfo.effectivePlan === 'business') {
      return {
        shortLabel: t('planBusiness'),
        fullLabel: t('planBusiness'),
        cls: 'bg-gray-900 text-white border-gray-900',
      };
    }
    if (planInfo.effectivePlan === 'pro') {
      return {
        shortLabel: t('planPro'),
        fullLabel: t('planPro'),
        cls: 'bg-gray-900 text-white border-gray-900',
      };
    }
    return {
      shortLabel: t('planFree'),
      fullLabel: t('planFree'),
      cls: 'bg-gray-100 text-gray-700 border-gray-200',
    };
  })();

  const limits = planInfo.cloudLimits ?? FREE_CLOUD_LIMITS;
  const usageWarn =
    cloudUsage &&
    (cloudUsage.invoices / limits.maxInvoices >= 0.8 ||
      cloudUsage.clients / limits.maxClients >= 0.8 ||
      cloudUsage.items / limits.maxItems >= 0.8);

  const handleSignOutClick = async () => {
    setIsSigningOut(true);
    try {
      await onSignOut();
      setOpen(false);
    } finally {
      setIsSigningOut(false);
    }
  };

  const handleWorkspaceSwitch = async (organizationId: string) => {
    if (!onSwitchWorkspace || organizationId === planInfo.orgId) return;
    setSwitchingOrgId(organizationId);
    try {
      await onSwitchWorkspace(organizationId);
      setOpen(false);
    } finally {
      setSwitchingOrgId(null);
    }
  };

  return (
    <div ref={menuRef} className="relative shrink-0">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="Account menu"
        className="inline-flex items-center gap-2 px-2 py-1 rounded-sm border border-gray-200 bg-white hover:bg-gray-50 transition-colors cursor-pointer"
      >
        {user.image && !avatarFailed ? (
          /* eslint-disable-next-line @next/next/no-img-element */
          <img
            src={user.image}
            alt={user.name || user.email}
            referrerPolicy="no-referrer"
            onError={() => setAvatarFailed(true)}
            className="w-6 h-6 rounded-full object-cover border border-gray-200 shrink-0"
          />
        ) : (
          <span className="w-6 h-6 rounded-full bg-gray-900 text-white text-[10px] font-bold flex items-center justify-center shrink-0">
            {initials}
          </span>
        )}

        <span
          className={`hidden sm:inline-block px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider border rounded-sm whitespace-nowrap ${planBadge.cls}`}
        >
          {planBadge.shortLabel}
        </span>

        <ChevronDown className="w-3.5 h-3.5 text-gray-500 shrink-0" />
      </button>

      {open && (
        <div
          role="menu"
          className="absolute right-0 mt-2 w-72 bg-white border border-gray-200 rounded-sm shadow-lg z-50 divide-y divide-gray-100 text-xs"
        >
          {/* 1. Account Header */}
          <div className="p-3.5 space-y-2">
            <div className="min-w-0">
              {user.name && (
                <p className="font-bold text-gray-900 truncate">{user.name}</p>
              )}
              <p className="text-[11px] text-gray-500 truncate">{user.email}</p>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <span
                className={`inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider border rounded-sm ${planBadge.cls}`}
              >
                {planInfo.isTrial && <Sparkles className="w-3 h-3" />}
                <span>{planBadge.fullLabel}</span>
              </span>
              {planInfo.isTrial && planInfo.trialEndsAt && (
                <span className="text-[10px] text-gray-500">
                  {t('trialEndsOn')} {formatShortDate(planInfo.trialEndsAt)}
                </span>
              )}
            </div>
          </div>

          {/* 2. Workspace Switcher (when member of 2+ workspaces) */}
          {planInfo.workspaces.length > 1 && onSwitchWorkspace && (
            <div className="py-1.5 px-2 bg-gray-50/70 space-y-1">
              <p className="px-1.5 text-[10px] font-bold uppercase tracking-wider text-gray-500">
                Workspaces
              </p>
              {planInfo.workspaces.map((wsItem) => {
                const isActive = wsItem.id === planInfo.orgId;
                return (
                  <button
                    key={wsItem.id}
                    type="button"
                    role="menuitem"
                    disabled={switchingOrgId !== null}
                    onClick={() => void handleWorkspaceSwitch(wsItem.id)}
                    className={`w-full px-2 py-1.5 rounded-sm text-left flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                      isActive
                        ? 'bg-white border border-gray-200 text-gray-900 font-bold'
                        : 'text-gray-700 hover:bg-white'
                    }`}
                  >
                    <span className="truncate">{wsItem.name}</span>
                    <span className="inline-flex items-center gap-1 shrink-0 text-[10px] uppercase text-gray-500">
                      <span>{wsItem.role}</span>
                      {isActive && <Check className="w-3 h-3 text-emerald-700" />}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {/* 3. Free Cloud Storage Meter + Upgrade CTA */}
          {(planInfo.effectivePlan === 'free' || planInfo.isTrial) && (
            <div className="px-3.5 py-2.5 bg-gray-50 space-y-2">
              {planInfo.effectivePlan === 'free' && cloudUsage && (
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wider text-gray-500 mb-0.5">
                    Free Cloud Storage
                  </p>
                  <p
                    className={`font-mono text-[11px] ${
                      usageWarn ? 'text-amber-800 font-bold' : 'text-gray-700'
                    }`}
                  >
                    Inv {cloudUsage.invoices}/{limits.maxInvoices} · Cli {cloudUsage.clients}/
                    {limits.maxClients} · Itm {cloudUsage.items}/{limits.maxItems}
                  </p>
                </div>
              )}
              <Link
                href="/pricing"
                role="menuitem"
                onClick={() => setOpen(false)}
                className="w-full px-3 py-1.5 rounded-sm bg-gray-900 hover:bg-gray-800 text-white font-bold text-[11px] uppercase tracking-wider inline-flex items-center justify-center gap-1.5 transition-colors"
              >
                <Sparkles className="w-3 h-3 text-emerald-400" />
                <span>{planInfo.isTrial ? 'Upgrade & Keep Pro' : 'Upgrade to Pro'}</span>
              </Link>
            </div>
          )}

          {/* 3. Pending Local Data Migration Shortcut */}
          {hasPendingLocalMigration && onOpenMigrationWizard && (
            <div className="p-2.5 bg-emerald-50/70">
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setOpen(false);
                  onOpenMigrationWizard();
                }}
                className="w-full px-3 py-2 rounded-sm bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-xs inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
              >
                <UploadCloud className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {t('importLocalShortcut')}
                  {pendingLocalCount ? ` (${pendingLocalCount})` : ''}
                </span>
              </button>
            </div>
          )}

          {/* 4. Quick Workspace Navigation */}
          <div className="py-1">
            {onNavigateTab && (
              <>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setOpen(false);
                    onNavigateTab('settings');
                  }}
                  className="w-full px-3.5 py-2 text-left text-gray-700 hover:bg-gray-50 hover:text-gray-900 flex items-center gap-2 cursor-pointer"
                >
                  <Building2 className="w-3.5 h-3.5 text-gray-400" />
                  <span>{t('tabSettings')}</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setOpen(false);
                    onNavigateTab('backup');
                  }}
                  className="w-full px-3.5 py-2 text-left text-gray-700 hover:bg-gray-50 hover:text-gray-900 flex items-center gap-2 cursor-pointer"
                >
                  <Database className="w-3.5 h-3.5 text-gray-400" />
                  <span>{t('tabBackup')}</span>
                </button>
              </>
            )}
            {planInfo.isAdmin && (
              <Link
                href="/admin"
                role="menuitem"
                onClick={() => setOpen(false)}
                className="w-full px-3.5 py-2 text-left text-emerald-900 bg-emerald-50/70 hover:bg-emerald-50 font-bold flex items-center gap-2"
              >
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-700" />
                <span>Founder Admin Panel</span>
              </Link>
            )}
            <Link
              href="/settings/billing"
              role="menuitem"
              onClick={() => setOpen(false)}
              className="w-full px-3.5 py-2 text-left text-gray-700 hover:bg-gray-50 hover:text-gray-900 flex items-center gap-2"
            >
              <CreditCard className="w-3.5 h-3.5 text-gray-400" />
              <span>Billing &amp; Plan</span>
            </Link>
            <Link
              href="/settings/team"
              role="menuitem"
              onClick={() => setOpen(false)}
              className="w-full px-3.5 py-2 text-left text-gray-700 hover:bg-gray-50 hover:text-gray-900 flex items-center justify-between gap-2"
            >
              <span className="flex items-center gap-2">
                <Users className="w-3.5 h-3.5 text-gray-400" />
                <span>Team &amp; Seats</span>
              </span>
              {planInfo.effectivePlan === 'business' && (
                <span className="text-[10px] font-mono text-emerald-700 font-bold">
                  {planInfo.seatsPurchased} seats
                </span>
              )}
            </Link>
            <Link
              href="/privacy"
              role="menuitem"
              onClick={() => setOpen(false)}
              className="w-full px-3.5 py-2 text-left text-gray-700 hover:bg-gray-50 hover:text-gray-900 flex items-center gap-2"
            >
              <ShieldCheck className="w-3.5 h-3.5 text-gray-400" />
              <span>{t('footerPrivacyPolicy')}</span>
            </Link>
          </div>

          {/* 5. Sign Out Footer */}
          <div className="p-1.5">
            <button
              type="button"
              role="menuitem"
              disabled={isSigningOut}
              onClick={handleSignOutClick}
              className="w-full px-3 py-2 text-left text-rose-700 hover:bg-rose-50 rounded-sm font-semibold flex items-center gap-2 transition-colors disabled:opacity-50 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>{isSigningOut ? t('btnSigningOut') : t('btnSignOut')}</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
