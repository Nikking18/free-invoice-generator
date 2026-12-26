'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  Building2,
  Check,
  ChevronDown,
  CreditCard,
  Database,
  LayoutDashboard,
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

  if (isSessionPending) {
    return (
      <div
        className="h-9 w-20 sm:w-24 rounded-full bg-white/10 animate-pulse shrink-0"
        aria-hidden="true"
      />
    );
  }

  if (mode === 'guest' || !planInfo.user) {
    return (
      <Link
        href="/login"
        onClick={() => flushDraftInvoice()}
        className="bg-[#9FE870] hover:bg-[#B1F087] text-[#0B1F16] text-[11px] sm:text-xs font-bold px-3 sm:px-4 py-1.5 sm:py-2 min-h-[34px] sm:min-h-[34px] rounded-full inline-flex items-center gap-1 sm:gap-1.5 whitespace-nowrap transition-colors shrink-0 focus-visible:outline-[#9FE870]"
      >
        <LogIn className="hidden sm:inline w-3.5 h-3.5 shrink-0" />
        <span className="sm:hidden">{t('btnSignIn')}</span>
        <span className="hidden sm:inline">{t('btnSignInFree')}</span>
      </Link>
    );
  }

  const user = planInfo.user;
  const initials = getInitials(user.name, user.email);

  const planBadge = (() => {
    if (planInfo.isTrial) {
      return {
        shortLabel: `${t('planProTrial')} · ${planInfo.trialDaysLeft}d`,
        fullLabel: `${t('planProTrial')} — ${planInfo.trialDaysLeft} ${t('daysLeft')}`,
        cls: 'bg-emerald-50 text-emerald-800 border-emerald-200',
      };
    }
    if (planInfo.effectivePlan === 'business') {
      return {
        shortLabel: t('planBusiness'),
        fullLabel: t('planBusiness'),
        cls: 'bg-[#0F172A] text-white border-[#0F172A]',
      };
    }
    if (planInfo.effectivePlan === 'pro') {
      return {
        shortLabel: t('planPro'),
        fullLabel: t('planPro'),
        cls: 'bg-emerald-700 text-white border-emerald-700',
      };
    }
    return {
      shortLabel: t('planFree'),
      fullLabel: t('planFree'),
      cls: 'bg-slate-100 text-slate-700 border-slate-200',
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
        className="inline-flex items-center gap-2 px-2 py-1 min-h-[36px] rounded-full border border-[rgba(203,224,210,0.28)] bg-white/10 hover:bg-white/15 transition-colors cursor-pointer focus-visible:outline-[#9FE870]"
      >
        {user.image && !avatarFailed ? (
          /* eslint-disable-next-line @next/next/no-img-element */
          <img
            src={user.image}
            alt={user.name || user.email}
            referrerPolicy="no-referrer"
            onError={() => setAvatarFailed(true)}
            className="w-6 h-6 rounded-full object-cover border border-white/30 shrink-0"
          />
        ) : (
          <span className="w-6 h-6 rounded-full bg-[#9FE870] text-[#0B1F16] text-[10px] font-bold flex items-center justify-center shrink-0">
            {initials}
          </span>
        )}

        <span
          className={`hidden sm:inline-block px-2 py-0.5 text-[10px] font-semibold border rounded-full whitespace-nowrap ${planBadge.cls}`}
        >
          {planBadge.shortLabel}
        </span>

        <ChevronDown className="w-3.5 h-3.5 text-[#CBE0D2] shrink-0" />
      </button>

      {open && (
        <div
          role="menu"
          className="absolute right-0 mt-2 w-72 bg-white border border-slate-200 rounded-xl shadow-xl z-50 divide-y divide-slate-100 text-xs overflow-hidden"
        >
          {/* 1. Account Header */}
          <div className="p-3.5 space-y-2 bg-slate-50/40">
            <div className="min-w-0">
              {user.name && <p className="font-bold text-slate-900 truncate">{user.name}</p>}
              <p className="text-[11px] text-slate-600 truncate">{user.email}</p>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <span
                className={`inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-semibold border rounded-full ${planBadge.cls}`}
              >
                {planInfo.isTrial && <Sparkles className="w-3 h-3" />}
                <span>{planBadge.fullLabel}</span>
              </span>
              {planInfo.isTrial && planInfo.trialEndsAt && (
                <span className="text-[11px] text-slate-500">
                  {t('trialEndsOn')} {formatShortDate(planInfo.trialEndsAt)}
                </span>
              )}
            </div>
          </div>

          {/* 2. Workspace Switcher */}
          {planInfo.workspaces.length > 1 && onSwitchWorkspace && (
            <div className="py-2 px-2 bg-slate-50/60 space-y-1">
              <p className="px-2 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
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
                    className={`w-full px-2.5 py-1.5 rounded-lg text-left flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                      isActive
                        ? 'bg-white border border-slate-200 text-slate-900 font-semibold shadow-2xs'
                        : 'text-slate-700 hover:bg-white'
                    }`}
                  >
                    <span className="truncate">{wsItem.name}</span>
                    <span className="inline-flex items-center gap-1 shrink-0 text-[10px] capitalize text-slate-500">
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
            <div className="px-3.5 py-3 bg-slate-50/70 space-y-2.5">
              {planInfo.effectivePlan === 'free' && cloudUsage && (
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 mb-0.5">
                    Free Cloud Storage
                  </p>
                  <p
                    className={`font-mono tabular-nums text-[11px] ${
                      usageWarn ? 'text-amber-800 font-semibold' : 'text-slate-700'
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
                className="w-full px-3 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-semibold text-xs inline-flex items-center justify-center gap-1.5 transition-colors"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>{planInfo.isTrial ? 'Upgrade & Keep Pro' : 'Upgrade to Pro'}</span>
              </Link>
            </div>
          )}

          {/* 4. Pending Local Data Migration Shortcut */}
          {hasPendingLocalMigration && onOpenMigrationWizard && (
            <div className="p-2.5 bg-emerald-50/70">
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setOpen(false);
                  onOpenMigrationWizard();
                }}
                className="w-full px-3 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-semibold text-xs inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
              >
                <UploadCloud className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {t('importLocalShortcut')}
                  {pendingLocalCount ? ` (${pendingLocalCount})` : ''}
                </span>
              </button>
            </div>
          )}

          {/* 5. Quick Workspace Navigation */}
          <div className="py-1.5 px-1.5">
            <Link
              href="/dashboard"
              role="menuitem"
              onClick={() => setOpen(false)}
              className="w-full px-2.5 py-2 rounded-lg text-left text-slate-700 hover:bg-slate-50 hover:text-slate-900 flex items-center gap-2.5"
            >
              <LayoutDashboard className="w-3.5 h-3.5 text-emerald-700" />
              <span>Dashboard</span>
            </Link>
            {onNavigateTab && (
              <>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setOpen(false);
                    onNavigateTab('settings');
                  }}
                  className="w-full px-2.5 py-2 rounded-lg text-left text-slate-700 hover:bg-slate-50 hover:text-slate-900 flex items-center gap-2.5 cursor-pointer"
                >
                  <Building2 className="w-3.5 h-3.5 text-slate-400" />
                  <span>{t('tabSettings')}</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setOpen(false);
                    onNavigateTab('backup');
                  }}
                  className="w-full px-2.5 py-2 rounded-lg text-left text-slate-700 hover:bg-slate-50 hover:text-slate-900 flex items-center gap-2.5 cursor-pointer"
                >
                  <Database className="w-3.5 h-3.5 text-slate-400" />
                  <span>{t('tabBackup')}</span>
                </button>
              </>
            )}
            {planInfo.isAdmin && (
              <Link
                href="/admin"
                role="menuitem"
                onClick={() => setOpen(false)}
                className="w-full px-2.5 py-2 rounded-lg text-left text-emerald-900 bg-emerald-50/70 hover:bg-emerald-50 font-semibold flex items-center gap-2.5"
              >
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-700" />
                <span>Founder Admin Panel</span>
              </Link>
            )}
            <Link
              href="/settings/billing"
              role="menuitem"
              onClick={() => setOpen(false)}
              className="w-full px-2.5 py-2 rounded-lg text-left text-slate-700 hover:bg-slate-50 hover:text-slate-900 flex items-center gap-2.5"
            >
              <CreditCard className="w-3.5 h-3.5 text-slate-400" />
              <span>Billing &amp; Plan</span>
            </Link>
            <Link
              href="/settings/team"
              role="menuitem"
              onClick={() => setOpen(false)}
              className="w-full px-2.5 py-2 rounded-lg text-left text-slate-700 hover:bg-slate-50 hover:text-slate-900 flex items-center justify-between gap-2"
            >
              <span className="flex items-center gap-2.5">
                <Users className="w-3.5 h-3.5 text-slate-400" />
                <span>Team &amp; Seats</span>
              </span>
              {planInfo.effectivePlan === 'business' && (
                <span className="text-[11px] font-mono tabular-nums text-emerald-700 font-semibold">
                  {planInfo.seatsPurchased} seats
                </span>
              )}
            </Link>
            <Link
              href="/privacy"
              role="menuitem"
              onClick={() => setOpen(false)}
              className="w-full px-2.5 py-2 rounded-lg text-left text-slate-700 hover:bg-slate-50 hover:text-slate-900 flex items-center gap-2.5"
            >
              <ShieldCheck className="w-3.5 h-3.5 text-slate-400" />
              <span>{t('footerPrivacyPolicy')}</span>
            </Link>
          </div>

          {/* 6. Sign Out Footer */}
          <div className="p-1.5">
            <button
              type="button"
              role="menuitem"
              disabled={isSigningOut}
              onClick={handleSignOutClick}
              className="w-full px-2.5 py-2 text-left text-rose-700 hover:bg-rose-50 rounded-lg font-semibold flex items-center gap-2.5 transition-colors disabled:opacity-50 cursor-pointer"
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
