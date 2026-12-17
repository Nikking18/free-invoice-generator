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
  Sparkles,
} from 'lucide-react';
import { useTranslation } from '../lib/i18n/LanguageContext';
import { AppLanguage } from '../lib/i18n/translations';
import { AccountMenu } from './AccountMenu';
import { GUEST_PLAN_INFO, WorkspaceMode, WorkspacePlanInfo } from '../lib/repo/types';

export type TabType = 'builder' | 'saved' | 'clients' | 'items' | 'settings' | 'backup';

interface HeaderProps {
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
    <header className="no-print bg-white border-b border-gray-200 sticky top-0 z-30 transition-colors">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        {/* Top Brand Bar */}
        <div className="flex items-center justify-between gap-2 h-16">
          {/* Logo & Title */}
          <Link
            href="/"
            className="flex items-center space-x-2.5 sm:space-x-3 hover:opacity-85 transition-opacity cursor-pointer min-w-0"
          >
            <div className="w-8 h-8 bg-gray-900 text-white flex items-center justify-center rounded-sm font-bold shadow-xs shrink-0">
              <div className="w-4 h-[2px] bg-white"></div>
            </div>
            <div className="min-w-0">
              <div className="flex items-center space-x-2">
                <h1 className="text-sm sm:text-lg font-bold text-gray-900 leading-none tracking-tight uppercase truncate">
                  {t('appName')}
                </h1>
                {isCloud ? (
                  <span className="hidden sm:inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-mono font-medium bg-emerald-50 text-emerald-800 border border-emerald-200 rounded-sm uppercase tracking-wider whitespace-nowrap">
                    <Cloud className="w-3 h-3 shrink-0" />
                    <span>{t('cloudSyncedNotice')}</span>
                  </span>
                ) : (
                  <span className="hidden sm:inline-block px-2 py-0.5 text-[10px] font-mono font-medium bg-gray-100 text-gray-600 border border-gray-200 rounded-sm uppercase tracking-wider whitespace-nowrap">
                    {t('clientSideNotice')}
                  </span>
                )}
              </div>
              <p className="text-[11px] text-gray-500 mt-0.5 hidden sm:block truncate">
                {isCloud ? t('taglineCloud') : t('tagline')}
              </p>
            </div>
          </Link>

          {/* Header Action Controls */}
          <div className="flex items-center space-x-1.5 sm:space-x-2.5 shrink-0">
            {/* Product Hunt Badge (shown at xl+ so 1024-1279px laptops have generous room) */}
            <a
              href="https://www.producthunt.com/products/free-invoice-generator-23?embed=true&utm_source=badge-featured&utm_medium=badge&utm_campaign=badge-free-invoice-generator-5b070a33-64e9-4f15-b14b-a0653c2d0ffd"
              target="_blank"
              rel="noopener noreferrer"
              className="hidden xl:inline-flex items-center transition-transform hover:scale-105 shrink-0"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="https://api.producthunt.com/widgets/embed-image/v1/featured.svg?post_id=1218077&theme=neutral&t=1787308287940"
                alt="Free Invoice Generator on Product Hunt"
                width={190}
                height={41}
                className="w-[190px] h-[41px]"
              />
            </a>

            {/* Pricing Page Link */}
            <Link
              href="/pricing"
              className="inline-flex items-center gap-1.5 border border-gray-200 bg-gray-50 hover:bg-gray-100 text-gray-800 font-semibold text-xs rounded-sm px-2 sm:px-2.5 py-1.5 transition-colors shrink-0"
            >
              <Sparkles className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
              <span className="hidden sm:inline">Pricing</span>
            </Link>

            {/* Blog & News Page Link */}
            <Link
              href="/blog"
              aria-label={t('blogTitle')}
              className="inline-flex items-center gap-1.5 border border-gray-200 bg-gray-50 hover:bg-gray-100 text-gray-800 font-semibold text-xs rounded-sm px-2 sm:px-2.5 py-1.5 transition-colors shrink-0"
            >
              <BookOpen className="w-3.5 h-3.5 text-gray-900 shrink-0" />
              <span className="hidden md:inline">{t('blogTitle')}</span>
            </Link>

            {/* App Interface Language Switcher */}
            <div className="flex items-center space-x-1 border border-gray-200 bg-gray-50 rounded-sm px-1.5 sm:px-2 py-1 shrink-0">
              <Globe className="w-3.5 h-3.5 text-gray-500 shrink-0" />
              <select
                value={appLanguage}
                onChange={(e) => setAppLanguage(e.target.value as AppLanguage)}
                className="bg-transparent text-xs font-semibold text-gray-800 focus:outline-none cursor-pointer max-w-[76px] sm:max-w-none"
                aria-label="Interface Language"
              >
                <option value="en">English (EN)</option>
                <option value="es">Español (ES)</option>
                <option value="fr">Français (FR)</option>
                <option value="de">Deutsch (DE)</option>
              </select>
            </div>

            {/* Account Menu / Sign In CTA */}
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

        {/* Navigation Tabs */}
        <nav className="flex space-x-1 sm:space-x-4 overflow-x-auto h-11 items-center scrollbar-none border-t border-gray-100 text-xs sm:text-sm">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setActiveTab(item.id)}
                className={`flex items-center space-x-2 h-full px-2.5 sm:px-3.5 font-medium whitespace-nowrap transition-colors border-b-2 ${
                  isActive
                    ? 'border-gray-900 text-gray-900 font-bold'
                    : 'border-transparent text-gray-500 hover:text-gray-900'
                }`}
              >
                <Icon className={`w-3.5 h-3.5 ${isActive ? 'text-gray-900' : 'text-gray-400'}`} />
                <span>{item.customLabel || t(item.labelKey)}</span>
                {item.badge !== undefined && item.badge > 0 && (
                  <span
                    className={`ml-1 px-1.5 py-0.2 text-[10px] font-mono font-bold rounded-sm ${
                      isActive
                        ? 'bg-gray-900 text-white'
                        : 'bg-gray-100 text-gray-700 border border-gray-200'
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
