'use client';

import React, { useState, useRef, useEffect, useCallback } from 'react';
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
  ChevronRight,
  Compass,
} from 'lucide-react';
import { useTranslation } from '../lib/i18n/LanguageContext';
import { AppLanguage } from '../lib/i18n/translations';
import { AccountMenu } from './AccountMenu';
import { GUEST_PLAN_INFO, WorkspaceMode, WorkspacePlanInfo } from '../lib/repo/types';

export type TabType = 'builder' | 'saved' | 'clients' | 'items' | 'settings' | 'backup';

const GUIDE_BUTTON_A11Y: Record<AppLanguage, { ariaLabel: string; title: string }> = {
  en: {
    ariaLabel: 'Start interactive product guide',
    title: 'Start interactive 30-second product guide',
  },
  es: {
    ariaLabel: 'Iniciar guía interactiva del producto',
    title: 'Iniciar guía interactiva de 30 segundos',
  },
  fr: {
    ariaLabel: 'Démarrer le guide interactif du produit',
    title: 'Démarrer la visite interactive de 30 secondes',
  },
  de: {
    ariaLabel: 'Interaktive Produktanleitung starten',
    title: 'Interaktive 30-Sekunden-Tour starten',
  },
};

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
  onStartTour?: () => void;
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
  onShowPrivacyModal,
  onStartTour,
}: HeaderProps) {
  const { appLanguage, setAppLanguage, t } = useTranslation();
  const guideA11y = GUIDE_BUTTON_A11Y[appLanguage] ?? GUIDE_BUTTON_A11Y.en;
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);
  const tabsNavRef = useRef<HTMLElement | null>(null);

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

  const updateTabsScrollState = useCallback(() => {
    const el = tabsNavRef.current;
    if (!el) return;
    setCanScrollLeft(el.scrollLeft > 8);
    setCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 8);
  }, []);

  useEffect(() => {
    updateTabsScrollState();
    window.addEventListener('resize', updateTabsScrollState);
    const el = tabsNavRef.current;
    const ro =
      el && typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(updateTabsScrollState)
        : null;
    if (el && ro) {
      ro.observe(el);
    }
    return () => {
      window.removeEventListener('resize', updateTabsScrollState);
      ro?.disconnect();
    };
  }, [appLanguage, savedCount, updateTabsScrollState]);

  const handleTabsScroll = () => {
    updateTabsScrollState();
  };

  return (
    <header className="no-print bg-white/95 backdrop-blur-xs border-b border-slate-200 sticky top-0 z-30">
      <div className="max-w-7xl mx-auto px-2.5 sm:px-6 lg:px-8">
        {/* Top Utility & Brand Bar */}
        <div className="flex items-center justify-between gap-1 sm:gap-2 h-13 sm:h-15">
          {/* Brand Mark & Clickable Privacy / Mode Pill */}
          <div className="flex items-center gap-1.5 sm:gap-2.5 min-w-0">
            <Link
              href="/"
              className="flex items-center gap-1.5 sm:gap-2.5 hover:opacity-90 transition-opacity cursor-pointer min-w-0"
            >
              <div className="w-7 h-7 sm:w-9 sm:h-9 bg-[#0F172A] text-white flex items-center justify-center rounded-lg shadow-xs shrink-0 relative">
                <div className="flex flex-col gap-1 w-3 sm:w-4">
                  <span className="h-[2px] w-full bg-white rounded-full" />
                  <span className="h-[2px] w-2 sm:w-2.5 bg-emerald-400 rounded-full" />
                </div>
              </div>
              <div className="min-w-0">
                <span className="block text-xs sm:text-base font-bold text-slate-900 leading-none tracking-tight truncate">
                  {t('appName')}
                </span>
                <p className="text-[11px] text-slate-500 mt-0.5 hidden md:block truncate">
                  {isCloud ? t('taglineCloud') : t('tagline')}
                </p>
              </div>
            </Link>

            {onShowPrivacyModal ? (
              <button
                type="button"
                onClick={onShowPrivacyModal}
                title={t('privacyModalTitle')}
                className={`hidden sm:inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium border rounded-full whitespace-nowrap transition-colors cursor-pointer shrink-0 ${
                  isCloud
                    ? 'bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border-emerald-200'
                    : 'bg-slate-100 hover:bg-slate-200/80 text-slate-700 border-slate-200'
                }`}
              >
                {isCloud ? (
                  <Cloud className="w-3 h-3 shrink-0 text-emerald-700" />
                ) : (
                  <ShieldCheck className="w-3 h-3 shrink-0 text-emerald-700" />
                )}
                <span>{isCloud ? t('cloudSyncedNotice') : t('privacyStripDetails')}</span>
              </button>
            ) : isCloud ? (
              <span className="hidden sm:inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium bg-emerald-50 text-emerald-800 border border-emerald-200 rounded-full whitespace-nowrap shrink-0">
                <Cloud className="w-3 h-3 shrink-0 text-emerald-700" />
                <span>{t('cloudSyncedNotice')}</span>
              </span>
            ) : (
              <span className="hidden sm:inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium bg-slate-100 text-slate-700 border border-slate-200 rounded-full whitespace-nowrap shrink-0">
                <ShieldCheck className="w-3 h-3 shrink-0 text-slate-600" />
                <span>{t('clientSideNotice')}</span>
              </span>
            )}
          </div>

          {/* Right Utility Controls — Clear Text Labels on Both Mobile & Desktop */}
          <div className="flex items-center gap-1 sm:gap-2 shrink-0">
            {onStartTour && (
              <button
                type="button"
                onClick={onStartTour}
                aria-label={guideA11y.ariaLabel}
                title={guideA11y.title}
                className="inline-flex items-center justify-center gap-1.5 border border-slate-200 bg-white hover:bg-emerald-50 hover:border-emerald-200 hover:text-emerald-900 text-slate-700 font-semibold text-[11px] sm:text-xs rounded-lg px-1.5 sm:px-2.5 py-1.5 sm:py-2 min-h-[34px] sm:min-h-[36px] transition-colors shrink-0 whitespace-nowrap cursor-pointer"
              >
                <Compass className="w-3.5 h-3.5 text-emerald-700 shrink-0" aria-hidden="true" />
                <span className="hidden md:inline">{t('btnGuide')}</span>
              </button>
            )}

            <Link
              href="/pricing"
              className="inline-flex items-center justify-center gap-1.5 sm:border sm:border-slate-200 sm:bg-white hover:bg-slate-100 sm:hover:bg-slate-50 text-slate-700 hover:text-slate-900 font-semibold text-[11px] sm:text-xs rounded-lg px-1 sm:px-2.5 py-1.5 sm:py-2 min-h-[34px] sm:min-h-[36px] transition-colors shrink-0 whitespace-nowrap"
            >
              <Sparkles className="hidden sm:inline w-3.5 h-3.5 text-emerald-700 shrink-0" aria-hidden="true" />
              <span>{t('btnPricing')}</span>
            </Link>

            <Link
              href="/blog"
              className="inline-flex items-center justify-center gap-1.5 sm:border sm:border-slate-200 sm:bg-white hover:bg-slate-100 sm:hover:bg-slate-50 text-slate-700 hover:text-slate-900 font-semibold text-[11px] sm:text-xs rounded-lg px-1 sm:px-2.5 py-1.5 sm:py-2 min-h-[34px] sm:min-h-[36px] transition-colors shrink-0 whitespace-nowrap"
            >
              <BookOpen className="hidden sm:inline w-3.5 h-3.5 text-slate-600 shrink-0" aria-hidden="true" />
              <span>{t('btnBlogShort')}</span>
            </Link>

            <div className="flex items-center gap-0.5 sm:gap-1 border border-slate-200 bg-slate-50/80 rounded-lg px-1 sm:px-2 py-1 sm:py-1.5 min-h-[34px] sm:min-h-[36px] shrink-0">
              <Globe className="hidden sm:inline w-3.5 h-3.5 text-slate-500 shrink-0" aria-hidden="true" />
              <label htmlFor="header-interface-language" className="sr-only">
                Interface Language
              </label>
              <select
                id="header-interface-language"
                name="language"
                value={appLanguage}
                onChange={(e) => setAppLanguage(e.target.value as AppLanguage)}
                className="bg-transparent text-[11px] sm:text-xs font-semibold text-slate-800 focus:outline-none cursor-pointer"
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

        {/* Workspace Tab Navigation with Mobile Horizontal Scroll Cue */}
        <div className="relative border-t border-slate-100">
          <nav
            ref={tabsNavRef}
            aria-label="Workspace sections"
            data-tour="workspace-tabs"
            data-fade-left={canScrollLeft ? 'true' : undefined}
            data-fade-right={canScrollRight ? 'true' : undefined}
            onScroll={handleTabsScroll}
            className="flex items-center gap-0 sm:gap-2 overflow-x-auto h-10 sm:h-11 scrollbar-none text-[11.5px] sm:text-[13px] pr-8 sm:pr-0"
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
                  className={`relative flex items-center gap-1 sm:gap-1.5 h-full px-2 sm:px-3 font-medium whitespace-nowrap transition-colors border-b-2 cursor-pointer shrink-0 ${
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
          {canScrollRight && (
            <div
              aria-hidden="true"
              className="pointer-events-none sm:hidden absolute right-0 top-0 bottom-0 w-6 flex items-center justify-end pr-0.5 z-10"
            >
              <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
