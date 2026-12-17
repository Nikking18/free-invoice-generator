'use client';

import React from 'react';
import Link from 'next/link';
import {
  FileText,
  Receipt,
  Users,
  Package,
  Building2,
  Database,
  Globe,
  BookOpen,
  Cloud,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { useTranslation } from '../lib/i18n/LanguageContext';
import { AppLanguage } from '../lib/i18n/translations';
import { AccountMenu } from './AccountMenu';
import { GUEST_PLAN_INFO, WorkspaceMode, WorkspacePlanInfo } from '../lib/repo/types';

export type TabType = 'builder' | 'saved' | 'clients' | 'items' | 'settings' | 'backup';

export interface HeaderProps {
  activeTab: TabType;
  setActiveTab: (tab: TabType) => void;
  savedCount: number;
  mode?: WorkspaceMode;
  isSessionPending?: boolean;
  planInfo?: WorkspacePlanInfo;
  cloudUsage?: { invoices: number; clients: number; items: number };
  hasPendingLocalMigration?: boolean;
  pendingLocalCount?: number;
  onOpenMigrationWizard?: () => void;
  onSwitchWorkspace?: (organizationId: string) => Promise<void>;
  onSignOut?: () => Promise<void>;
  onNewInvoiceClick?: () => void;
  onShowPrivacyModal?: () => void;
}

export function Header({
  activeTab,
  setActiveTab,
  savedCount,
  mode = 'guest',
  isSessionPending = false,
  planInfo = GUEST_PLAN_INFO,
  cloudUsage,
  hasPendingLocalMigration = false,
  pendingLocalCount,
  onOpenMigrationWizard,
  onSwitchWorkspace,
  onSignOut,
}: HeaderProps) {
  const { appLanguage, setAppLanguage, t } = useTranslation();

  const navItems: {
    id: TabType;
    labelKey: string;
    customLabel?: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: number;
  }[] = [
    { id: 'builder', labelKey: 'tabNewInvoice', icon: FileText },
    { id: 'saved', labelKey: 'tabSavedInvoices', icon: Receipt, badge: savedCount },
    { id: 'clients', labelKey: 'tabClients', icon: Users },
    { id: 'items', labelKey: 'tabItemLibrary', icon: Package },
    { id: 'settings', labelKey: 'tabSettings', icon: Building2 },
    { id: 'backup', labelKey: 'tabBackup', icon: Database },
  ];

  const isCloud = mode === 'cloud';

  return (
    <header className="no-print bg-white/95 backdrop-blur-xs border-b border-slate-200 sticky top-0 z-30">
      <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8">
        {/* Top Utility & Brand Bar */}
        <div className="flex items-center justify-between gap-1.5 sm:gap-2 h-16">
          {/* Brand Mark & Workspace Mode Pill */}
          <Link
            href="/"
            className="flex items-center gap-1.5 sm:gap-3 hover:opacity-90 transition-opacity cursor-pointer shrink-0"
          >
            <div className="w-8 h-8 sm:w-9 sm:h-9 bg-[#0F172A] text-white flex items-center justify-center rounded-lg shadow-xs shrink-0 relative">
              <div className="flex flex-col gap-1 w-3.5 sm:w-4">
                <span className="h-[2px] w-full bg-white rounded-full" />
                <span className="h-[2px] w-2 sm:w-2.5 bg-emerald-400 rounded-full" />
              </div>
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-xs sm:text-base font-bold text-slate-900 leading-none tracking-tight whitespace-nowrap">
                  {t('appName')}
                </span>
                {isCloud ? (
                  <span className="hidden sm:inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium bg-emerald-50 text-emerald-800 border border-emerald-200 rounded-full whitespace-nowrap">
                    <Cloud className="w-3 h-3 shrink-0 text-emerald-700" />
                    <span>{t('cloudSyncedNotice')}</span>
                  </span>
                ) : (
                  <span className="hidden sm:inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium bg-slate-100 text-slate-700 border border-slate-200 rounded-full whitespace-nowrap">
                    <ShieldCheck className="w-3 h-3 shrink-0 text-slate-600" />
                    <span>{t('clientSideNotice')}</span>
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-500 mt-0.5 hidden md:block truncate">
                {isCloud ? t('taglineCloud') : t('tagline')}
              </p>
            </div>
          </Link>

          {/* Right Utility Controls */}
          <div className="flex items-center gap-1 sm:gap-2 shrink-0">
            <Link
              href="/pricing"
              aria-label="Pricing"
              className="inline-flex items-center justify-center gap-1.5 border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 hover:text-slate-900 font-semibold text-xs rounded-lg px-2 sm:px-2.5 py-2 min-w-[32px] min-h-[36px] transition-colors shrink-0"
            >
              <Sparkles className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
              <span className="hidden sm:inline">Pricing</span>
            </Link>

            <Link
              href="/blog"
              aria-label={t('blogTitle')}
              className="inline-flex items-center justify-center gap-1.5 border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 hover:text-slate-900 font-semibold text-xs rounded-lg px-2 sm:px-2.5 py-2 min-w-[32px] min-h-[36px] transition-colors shrink-0"
            >
              <BookOpen className="w-3.5 h-3.5 text-slate-600 shrink-0" />
              <span className="hidden lg:inline">{t('blogTitle')}</span>
            </Link>

            <div className="flex items-center gap-0.5 sm:gap-1 border border-slate-200 bg-slate-50/80 rounded-lg px-1 sm:px-2 py-1.5 min-h-[36px] shrink-0">
              <Globe className="w-3.5 h-3.5 text-slate-500 shrink-0" />
              <select
                value={appLanguage}
                onChange={(e) => setAppLanguage(e.target.value as AppLanguage)}
                className="bg-transparent text-xs font-semibold text-slate-800 focus:outline-none cursor-pointer max-w-[42px] sm:max-w-none"
                aria-label="Interface Language"
              >
                <option value="en">EN</option>
                <option value="es">ES</option>
                <option value="fr">FR</option>
                <option value="de">DE</option>
              </select>
            </div>

            <AccountMenu
              mode={mode}
              isSessionPending={isSessionPending}
              planInfo={planInfo}
              cloudUsage={cloudUsage}
              hasPendingLocalMigration={hasPendingLocalMigration}
              pendingLocalCount={pendingLocalCount}
              onOpenMigrationWizard={onOpenMigrationWizard}
              onNavigateTab={(tab) => setActiveTab(tab)}
              onSwitchWorkspace={onSwitchWorkspace}
              onSignOut={onSignOut ?? (async () => {})}
            />
          </div>
        </div>

        {/* Workspace Tab Navigation */}
        <nav
          aria-label="Workspace sections"
          className="flex items-center gap-1 sm:gap-2 overflow-x-auto h-11 scrollbar-none border-t border-slate-100 text-xs sm:text-[13px]"
        >
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                aria-current={isActive ? 'page' : undefined}
                className={`relative flex items-center gap-1.5 h-full px-3 font-medium whitespace-nowrap transition-colors border-b-2 cursor-pointer shrink-0 ${
                  isActive
                    ? 'border-emerald-700 text-slate-900 font-semibold'
                    : 'border-transparent text-slate-600 hover:text-slate-900 hover:bg-slate-50/70'
                }`}
              >
                <Icon
                  className={`w-3.5 h-3.5 shrink-0 ${
                    isActive ? 'text-emerald-700' : 'text-slate-400'
                  }`}
                />
                <span>{item.customLabel || t(item.labelKey)}</span>
                {item.badge !== undefined && item.badge > 0 && (
                  <span
                    className={`ml-0.5 px-1.5 py-0.5 text-[10px] font-mono tabular-nums font-semibold rounded-full leading-none ${
                      isActive
                        ? 'bg-[#0F172A] text-white'
                        : 'bg-slate-100 text-slate-700 border border-slate-200'
                    }`}
                  >
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </div>
    </header>
  );
}
