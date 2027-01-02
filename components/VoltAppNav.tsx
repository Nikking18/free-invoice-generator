'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  Bot,
  Briefcase,
  Building2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  CreditCard,
  Database,
  Download,
  FileText,
  LayoutDashboard,
  LogOut,
  Menu,
  MoreHorizontal,
  Package,
  Plus,
  Receipt,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { useAuthBridge } from './AuthBridgeProvider';
import { BrandMark } from './BrandMark';
import { clearCloudWorkspaceCache, warmCloudWorkspaceCache } from '../hooks/useRepository';
import { useDialogA11y } from '../hooks/useDialogA11y';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export type VoltAppNavSection =
  | 'dashboard'
  | 'autopilot'
  | 'tax-prep'
  | 'expenses'
  | 'time'
  | 'workspaces'
  | 'builder'
  | 'saved'
  | 'clients'
  | 'items'
  | 'settings'
  | 'backup'
  | 'billing'
  | 'team'
  | 'admin';

export type BuilderNavTab = 'builder' | 'saved' | 'clients' | 'items' | 'settings' | 'backup';

export interface VoltAppNavProps {
  active: VoltAppNavSection;
  newInvoiceHref?: string;
  workspaceCount?: number;
  collapsible?: boolean;
  showBuilderExtras?: boolean;
  hideMobileBar?: boolean;
  initialOrgId?: string | null;
  initialPlan?: 'free' | 'pro' | 'business';
  onSelectBuilderTab?: (tab: BuilderNavTab) => void;
  onNewInvoiceClick?: () => void;
}

export function WorkspaceMiniFooter() {
  return (
    <footer className="no-print border-t border-[#E3ECE6] bg-[#F5F8F5] text-[11.5px] text-[#5A6C61] px-4 sm:px-6 lg:px-8 py-3.5 mt-auto">
      <div className="max-w-7xl mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <p>© {new Date().getUTCFullYear()} EgretBill · 0% platform fee</p>
        <nav aria-label="Workspace links" className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <a href="mailto:support@egretbill.com" className="hover:text-[#0D1912] transition-colors">
            Support
          </a>
          <Link href="/privacy" className="hover:text-[#0D1912] transition-colors">
            Privacy
          </Link>
          <Link href="/terms" className="hover:text-[#0D1912] transition-colors">
            Terms
          </Link>
          <Link href="/security" className="hover:text-[#0D1912] transition-colors">
            Security
          </Link>
        </nav>
      </div>
    </footer>
  );
}

interface SidebarItem {
  key: VoltAppNavSection;
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  builderTab?: BuilderNavTab;
}

const PRIMARY_LINKS: SidebarItem[] = [
  { key: 'dashboard', href: '/dashboard', label: 'Overview', icon: LayoutDashboard },
  {
    key: 'saved',
    href: '/builder?tab=saved',
    label: 'Invoices',
    icon: Receipt,
    builderTab: 'saved',
  },
  {
    key: 'clients',
    href: '/builder?tab=clients',
    label: 'Clients',
    icon: Users,
    builderTab: 'clients',
  },
  { key: 'autopilot', href: '/autopilot', label: 'Autopilot', icon: Bot },
];

const MORE_KEYS = new Set<VoltAppNavSection>([
  'tax-prep',
  'expenses',
  'time',
  'settings',
  'billing',
  'team',
  'items',
  'backup',
  'workspaces',
]);

function buildMoreLinks(workspaceCount: number): SidebarItem[] {
  const items: SidebarItem[] = [
    { key: 'tax-prep', href: '/tax-prep', label: 'Tax Prep', icon: FileText },
    { key: 'expenses', href: '/expenses', label: 'Expenses', icon: Wallet },
    { key: 'time', href: '/time', label: 'Time', icon: Clock },
    {
      key: 'items',
      href: '/builder?tab=items',
      label: 'Saved Items',
      icon: Package,
      builderTab: 'items',
    },
    {
      key: 'settings',
      href: '/builder?tab=settings',
      label: 'Business Settings',
      icon: Building2,
      builderTab: 'settings',
    },
    { key: 'billing', href: '/settings/billing', label: 'Billing & Plan', icon: CreditCard },
    { key: 'team', href: '/settings/team', label: 'Team & Approvals', icon: Users },
    {
      key: 'backup',
      href: '/builder?tab=backup',
      label: 'Backup & Restore',
      icon: Database,
      builderTab: 'backup',
    },
  ];

  if (workspaceCount > 1) {
    items.push({
      key: 'workspaces',
      href: '/workspaces',
      label: 'All Client Workspaces',
      icon: Briefcase,
    });
  }

  return items;
}

export function VoltAppSidebar({
  active,
  newInvoiceHref = '/builder',
  workspaceCount,
  collapsible = false,
  showBuilderExtras = false,
  hideMobileBar = false,
  initialOrgId,
  initialPlan,
  onSelectBuilderTab,
  onNewInvoiceClick,
}: VoltAppNavProps) {
  void showBuilderExtras;
  const { data: authData, isPending: authPending, signOut } = useAuthBridge();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [moreOpen, setMoreOpen] = useState(() => MORE_KEYS.has(active));
  const prevActiveRef = useRef<VoltAppNavSection>(active);
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [installDismissed, setInstallDismissed] = useState(false);
  const [wsMeta, setWsMeta] = useState<{ count: number; plan: string } | null>(null);
  const [signingOut, setSigningOut] = useState(false);
  const drawerCloseBtnRef = useRef<HTMLButtonElement | null>(null);
  const drawerTriggerBtnRef = useRef<HTMLButtonElement | null>(null);
  const mobileDrawerRef = useRef<HTMLDivElement | null>(null);
  const hadDrawerOpenRef = useRef(false);
  const closeDrawer = useCallback(() => setDrawerOpen(false), []);
  useDialogA11y(drawerOpen, closeDrawer, mobileDrawerRef);

  const isMoreExpanded = moreOpen;
  const resolvedWorkspaceCount =
    workspaceCount !== undefined ? workspaceCount : (wsMeta?.count ?? 0);
  const moreLinks = buildMoreLinks(resolvedWorkspaceCount);

  useEffect(() => {
    const raf = window.requestAnimationFrame(() => {
      try {
        if (MORE_KEYS.has(active)) {
          setMoreOpen(true);
          window.sessionStorage.setItem('egretbill_sidebar_more_open', 'true');
        } else {
          const saved = window.sessionStorage.getItem('egretbill_sidebar_more_open');
          if (saved === 'true' || saved === 'false') {
            setMoreOpen(saved === 'true');
          }
        }
      } catch {
        if (MORE_KEYS.has(active)) setMoreOpen(true);
      }
      prevActiveRef.current = active;
    });
    return () => window.cancelAnimationFrame(raf);
  }, [active]);

  useEffect(() => {
    const raf = window.requestAnimationFrame(() => {
      try {
        if (window.localStorage.getItem('egretbill_sidebar_collapsed') === 'true') {
          setCollapsed(true);
        }
      } catch {
        // ignore storage restrictions
      }
    });
    return () => window.cancelAnimationFrame(raf);
  }, []);

  const toggleCollapsed = () => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem('egretbill_sidebar_collapsed', next ? 'true' : 'false');
      } catch {
        // ignore storage restrictions
      }
      return next;
    });
  };

  useEffect(() => {
    if (authPending || !authData?.user) return;
    void warmCloudWorkspaceCache(authData.user.id);
    const cacheKey = `egretbill_ws_meta_${authData.user.id}`;
    const raf = window.requestAnimationFrame(() => {
      try {
        const raw = window.sessionStorage.getItem(cacheKey);
        if (!raw) return;
        const parsed = JSON.parse(raw) as { count?: unknown; plan?: unknown };
        if (typeof parsed.count === 'number' && typeof parsed.plan === 'string') {
          setWsMeta({ count: parsed.count, plan: parsed.plan });
        }
      } catch {
        // ignore storage restrictions / corrupt cache
      }
    });
    let alive = true;
    fetch('/api/v1/workspace', { cache: 'no-store', credentials: 'same-origin' })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { effectivePlan?: string; workspaces?: unknown[] } | null) => {
        if (!alive || !data) return;
        const nextMeta = {
          count: Array.isArray(data.workspaces) ? data.workspaces.length : 0,
          plan: typeof data.effectivePlan === 'string' ? data.effectivePlan : 'free',
        };
        setWsMeta(nextMeta);
        try {
          window.sessionStorage.setItem(cacheKey, JSON.stringify(nextMeta));
        } catch {
          // ignore storage restrictions
        }
      })
      .catch(() => {});
    return () => {
      alive = false;
      window.cancelAnimationFrame(raf);
    };
  }, [authPending, authData?.user, initialOrgId]);

  useEffect(() => {
    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };
    const onAppInstalled = () => {
      setInstallPrompt(null);
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onAppInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onAppInstalled);
    };
  }, []);

  useEffect(() => {
    if (drawerOpen) {
      hadDrawerOpenRef.current = true;
      const prevOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
      const raf = window.requestAnimationFrame(() => drawerCloseBtnRef.current?.focus());
      return () => {
        window.cancelAnimationFrame(raf);
        document.body.style.overflow = prevOverflow;
      };
    }
    if (hadDrawerOpenRef.current) {
      hadDrawerOpenRef.current = false;
      drawerTriggerBtnRef.current?.focus();
    }
    return undefined;
  }, [drawerOpen]);

  const user = authData?.user ?? null;
  const userInitials = user
    ? (user.name || user.email)
        .trim()
        .split(/\s+/)
        .map((part) => part[0] ?? '')
        .join('')
        .slice(0, 2)
        .toUpperCase() || 'EB'
    : 'EB';
  const resolvedPlan = initialPlan ?? wsMeta?.plan ?? null;
  const planBadgeLabel =
    resolvedPlan === 'business'
      ? 'Business'
      : resolvedPlan === 'pro'
        ? 'Pro'
        : resolvedPlan === 'free'
          ? 'Free'
          : null;

  const handleSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    clearCloudWorkspaceCache(user?.id);
    try {
      await signOut();
    } finally {
      setSigningOut(false);
    }
  };

  const handleBuilderPrefetch = () => {
    if (!authPending && user) {
      void warmCloudWorkspaceCache(user.id);
    }
  };

  const handleInstallClick = async () => {
    if (!installPrompt) return;
    await installPrompt.prompt();
    const choice = await installPrompt.userChoice;
    if (choice.outcome === 'accepted') {
      setInstallPrompt(null);
    } else {
      setInstallDismissed(true);
    }
  };

  const renderLinkItem = (item: SidebarItem, railCollapsed: boolean, onAfterSelect?: () => void) => {
    const Icon = item.icon;
    const isActive = item.key === active;
    const cls = `w-full flex items-center ${
      railCollapsed ? 'justify-center px-0' : 'gap-2.5 px-3'
    } h-10 rounded-xl text-[13.5px] transition-colors focus-visible:outline-[#9FE870] ${
      isActive
        ? 'bg-[rgba(159,232,112,0.14)] text-[#9FE870] font-bold'
        : 'text-[#CBE0D2] font-medium hover:text-white hover:bg-white/5'
    }`;

    if (item.builderTab && onSelectBuilderTab) {
      return (
        <button
          key={item.key}
          type="button"
          title={railCollapsed ? item.label : undefined}
          aria-label={railCollapsed ? item.label : undefined}
          aria-current={isActive ? 'page' : undefined}
          onClick={() => {
            onSelectBuilderTab(item.builderTab!);
            onAfterSelect?.();
          }}
          className={`${cls} cursor-pointer`}
        >
          <Icon
            className={`w-4 h-4 shrink-0 ${isActive ? 'text-[#9FE870]' : 'text-[#8EB29C]'}`}
            aria-hidden="true"
          />
          {!railCollapsed && <span className="truncate">{item.label}</span>}
        </button>
      );
    }

    const isBuilderHref = item.href.startsWith('/builder');

    return (
      <Link
        key={item.key}
        href={item.href}
        title={railCollapsed ? item.label : undefined}
        aria-label={railCollapsed ? item.label : undefined}
        aria-current={isActive ? 'page' : undefined}
        onPointerDown={isBuilderHref ? handleBuilderPrefetch : undefined}
        onTouchStart={isBuilderHref ? handleBuilderPrefetch : undefined}
        onMouseEnter={isBuilderHref ? handleBuilderPrefetch : undefined}
        onFocus={isBuilderHref ? handleBuilderPrefetch : undefined}
        onClick={onAfterSelect}
        className={cls}
      >
        <Icon
          className={`w-4 h-4 shrink-0 ${isActive ? 'text-[#9FE870]' : 'text-[#8EB29C]'}`}
          aria-hidden="true"
        />
        {!railCollapsed && <span className="truncate">{item.label}</span>}
      </Link>
    );
  };

  const renderNewInvoiceButton = (railCollapsed: boolean, onAfterSelect?: () => void) => {
    const cls = `w-full inline-flex items-center justify-center gap-1.5 ${
      railCollapsed ? 'h-10 w-10 mx-auto px-0 rounded-xl' : 'h-10 px-4 rounded-full'
    } bg-[#9FE870] hover:bg-[#B1F087] text-[#0B1F16] text-[13px] font-bold tracking-[-0.01em] transition-colors whitespace-nowrap focus-visible:outline-[#9FE870]`;

    if (onNewInvoiceClick) {
      return (
        <button
          type="button"
          title={railCollapsed ? 'New Invoice' : undefined}
          aria-label={railCollapsed ? 'New Invoice' : undefined}
          aria-current={active === 'builder' ? 'page' : undefined}
          onClick={() => {
            onNewInvoiceClick();
            onAfterSelect?.();
          }}
          className={`${cls} cursor-pointer`}
        >
          <Plus className="w-4 h-4 stroke-[2.5] shrink-0" aria-hidden="true" />
          {!railCollapsed && <span>New Invoice</span>}
        </button>
      );
    }

    const isBuilderNewHref = newInvoiceHref.startsWith('/builder');

    return (
      <Link
        href={newInvoiceHref}
        title={railCollapsed ? 'New Invoice' : undefined}
        aria-label={railCollapsed ? 'New Invoice' : undefined}
        aria-current={active === 'builder' ? 'page' : undefined}
        onPointerDown={isBuilderNewHref ? handleBuilderPrefetch : undefined}
        onTouchStart={isBuilderNewHref ? handleBuilderPrefetch : undefined}
        onMouseEnter={isBuilderNewHref ? handleBuilderPrefetch : undefined}
        onFocus={isBuilderNewHref ? handleBuilderPrefetch : undefined}
        onClick={onAfterSelect}
        className={cls}
      >
        <Plus className="w-4 h-4 stroke-[2.5] shrink-0" aria-hidden="true" />
        {!railCollapsed && <span>New Invoice</span>}
      </Link>
    );
  };

  const renderNavSections = (railCollapsed: boolean, onAfterSelect?: () => void) => (
    <div className="space-y-4">
      <div className="px-0.5">{renderNewInvoiceButton(railCollapsed, onAfterSelect)}</div>

      <nav aria-label="Workspace navigation" className="space-y-1">
        {PRIMARY_LINKS.map((item) => renderLinkItem(item, railCollapsed, onAfterSelect))}
      </nav>

      <div className="border-t border-[rgba(203,224,210,0.14)] pt-3 space-y-1">
        <button
          type="button"
          aria-expanded={isMoreExpanded}
          title={railCollapsed ? 'More' : undefined}
          aria-label={railCollapsed ? 'More navigation items' : undefined}
          onClick={() =>
            setMoreOpen((prev) => {
              const next = !prev;
              try {
                window.sessionStorage.setItem('egretbill_sidebar_more_open', next ? 'true' : 'false');
              } catch {
                // ignore storage restrictions
              }
              return next;
            })
          }
          className={`w-full flex items-center ${
            railCollapsed ? 'justify-center px-0' : 'justify-between px-3'
          } h-9 rounded-xl text-[12px] font-semibold uppercase tracking-[0.06em] text-[#8EB29C] hover:text-white hover:bg-white/5 cursor-pointer transition-colors focus-visible:outline-[#9FE870]`}
        >
          {railCollapsed ? (
            <MoreHorizontal className="w-4 h-4 shrink-0" aria-hidden="true" />
          ) : (
            <>
              <span>More</span>
              <ChevronDown
                className={`w-3.5 h-3.5 transition-transform ${isMoreExpanded ? 'rotate-180' : ''}`}
                aria-hidden="true"
              />
            </>
          )}
        </button>

        {isMoreExpanded && (
          <nav aria-label="More workspace pages" className="space-y-1 pt-0.5">
            {moreLinks.map((item) => renderLinkItem(item, railCollapsed, onAfterSelect))}
          </nav>
        )}
      </div>
    </div>
  );

  const isRailCollapsed = collapsible && collapsed;

  return (
    <>
      {/* Desktop Sticky Deep-Forest Left Sidebar */}
      <aside
        className={`no-print hidden lg:flex flex-col justify-between bg-[#112A1F] text-white border-r border-[rgba(203,224,210,0.14)] h-screen sticky top-0 shrink-0 transition-[width] duration-200 ${
          isRailCollapsed ? 'w-[72px] px-2.5 py-4' : 'w-60 px-4 py-5'
        }`}
      >
        <div className="space-y-5 overflow-y-auto overflow-x-hidden">
          <div
            className={`flex items-center ${
              isRailCollapsed ? 'flex-col gap-3' : 'justify-between gap-2'
            }`}
          >
            <Link
              href="/"
              className={`inline-flex items-center gap-2.5 text-white hover:opacity-90 transition-opacity focus-visible:outline-[#9FE870] ${
                isRailCollapsed ? 'justify-center' : 'min-w-0'
              }`}
            >
              <BrandMark variant="dark" size={26} />
              {!isRailCollapsed && (
                <span className="font-display text-[17px] font-bold tracking-[-0.03em] leading-none truncate">
                  EgretBill
                </span>
              )}
            </Link>
            {collapsible && (
              <button
                type="button"
                aria-label={isRailCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
                title={isRailCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
                onClick={toggleCollapsed}
                className="inline-flex items-center justify-center w-7 h-7 rounded-lg text-[#8EB29C] hover:text-white hover:bg-white/10 cursor-pointer transition-colors shrink-0 focus-visible:outline-[#9FE870]"
              >
                {isRailCollapsed ? (
                  <ChevronRight className="w-4 h-4" aria-hidden="true" />
                ) : (
                  <ChevronLeft className="w-4 h-4" aria-hidden="true" />
                )}
              </button>
            )}
          </div>

          {renderNavSections(isRailCollapsed)}
        </div>

        <div className="space-y-3">
          {installPrompt && !installDismissed && (
            <div className="pt-4 border-t border-[rgba(203,224,210,0.14)]">
              {isRailCollapsed ? (
                <button
                  type="button"
                  aria-label="Install App"
                  title="Install App"
                  onClick={() => void handleInstallClick()}
                  className="w-10 h-10 mx-auto rounded-xl border border-white/20 bg-white/10 text-[#CBE0D2] hover:text-white flex items-center justify-center cursor-pointer transition-colors"
                >
                  <Download className="w-4 h-4" aria-hidden="true" />
                </button>
              ) : (
                <div className="flex items-center rounded-xl border border-white/20 bg-white/10 text-[#CBE0D2] text-[12px] font-semibold overflow-hidden">
                  <button
                    type="button"
                    onClick={() => void handleInstallClick()}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 pl-3 pr-2 h-9 hover:text-white cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Install App</span>
                  </button>
                  <button
                    type="button"
                    aria-label="Dismiss install prompt"
                    onClick={() => setInstallDismissed(true)}
                    className="px-2.5 h-9 hover:text-white hover:bg-white/10 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              )}
            </div>
          )}

          {user && (
            <div className="pt-3 border-t border-[rgba(203,224,210,0.14)]">
              {isRailCollapsed ? (
                <div className="space-y-2">
                  <span
                    title={`${user.name || user.email}${planBadgeLabel ? ` · ${planBadgeLabel}` : ''}`}
                    className="w-9 h-9 mx-auto rounded-full bg-[#9FE870] text-[#0B1F16] text-[11px] font-bold flex items-center justify-center"
                  >
                    {userInitials}
                  </span>
                  <button
                    type="button"
                    disabled={signingOut}
                    aria-label="Sign out"
                    title={`Sign out (${user.email})`}
                    onClick={() => void handleSignOut()}
                    className="w-10 h-10 mx-auto rounded-xl text-[#CBE0D2] hover:text-white hover:bg-white/10 flex items-center justify-center cursor-pointer disabled:opacity-50 transition-colors"
                  >
                    <LogOut className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>
              ) : (
                <div className="space-y-2.5">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="w-8 h-8 rounded-full bg-[#9FE870] text-[#0B1F16] text-[11px] font-bold flex items-center justify-center shrink-0">
                      {userInitials}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <p className="text-xs font-bold text-white truncate">
                          {user.name || user.email}
                        </p>
                        {planBadgeLabel && (
                          <span className="shrink-0 px-1.5 py-0.5 rounded-full bg-[rgba(159,232,112,0.18)] text-[#9FE870] font-mono text-[9.5px] font-bold">
                            {planBadgeLabel}
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-[#8EB29C] truncate">{user.email}</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={signingOut}
                    onClick={() => void handleSignOut()}
                    className="w-full inline-flex items-center justify-center gap-1.5 h-8 rounded-lg border border-white/15 bg-white/5 hover:bg-white/10 text-[11.5px] font-semibold text-[#CBE0D2] hover:text-white cursor-pointer disabled:opacity-50 transition-colors"
                  >
                    <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{signingOut ? 'Signing out...' : 'Sign out'}</span>
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </aside>

      {/* Mobile / Tablet Slim Dark Top Bar + Left Slide-Over Drawer */}
      {!hideMobileBar && (
        <>
          <header className="no-print lg:hidden sticky top-0 z-30 h-14 bg-[#112A1F] border-b border-[rgba(203,224,210,0.14)] px-3 sm:px-4 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <button
                ref={drawerTriggerBtnRef}
                type="button"
                onClick={() => setDrawerOpen(true)}
                aria-label="Open workspace menu"
                aria-expanded={drawerOpen}
                className="inline-flex items-center justify-center w-11 h-11 rounded-lg text-[#CBE0D2] hover:text-white hover:bg-white/10 transition-colors cursor-pointer shrink-0 focus-visible:outline-[#9FE870]"
              >
                <Menu className="w-5 h-5" aria-hidden="true" />
              </button>
              <Link
                href="/"
                className="inline-flex items-center gap-2 text-white hover:opacity-90 transition-opacity shrink-0 focus-visible:outline-[#9FE870]"
              >
                <BrandMark variant="dark" size={24} />
                <span className="font-display text-[16px] font-bold tracking-[-0.03em] leading-none">
                  EgretBill
                </span>
              </Link>
            </div>

            {onNewInvoiceClick ? (
              <button
                type="button"
                aria-current={active === 'builder' ? 'page' : undefined}
                onClick={onNewInvoiceClick}
                className="inline-flex items-center justify-center gap-1.5 h-9 px-3.5 rounded-full bg-[#9FE870] hover:bg-[#B1F087] text-[#0B1F16] text-[12.5px] font-bold tracking-[-0.01em] transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-[#9FE870]"
              >
                <Plus className="w-3.5 h-3.5 stroke-[2.5]" aria-hidden="true" />
                <span>New Invoice</span>
              </button>
            ) : (
              <Link
                href={newInvoiceHref}
                aria-current={active === 'builder' ? 'page' : undefined}
                onPointerDown={newInvoiceHref.startsWith('/builder') ? handleBuilderPrefetch : undefined}
                onTouchStart={newInvoiceHref.startsWith('/builder') ? handleBuilderPrefetch : undefined}
                onMouseEnter={newInvoiceHref.startsWith('/builder') ? handleBuilderPrefetch : undefined}
                onFocus={newInvoiceHref.startsWith('/builder') ? handleBuilderPrefetch : undefined}
                className="inline-flex items-center justify-center gap-1.5 h-9 px-3.5 rounded-full bg-[#9FE870] hover:bg-[#B1F087] text-[#0B1F16] text-[12.5px] font-bold tracking-[-0.01em] transition-colors whitespace-nowrap shrink-0 focus-visible:outline-[#9FE870]"
              >
                <Plus className="w-3.5 h-3.5 stroke-[2.5]" aria-hidden="true" />
                <span>New Invoice</span>
              </Link>
            )}
          </header>

          {drawerOpen && (
            <div
              ref={mobileDrawerRef}
              tabIndex={-1}
              className="no-print fixed inset-0 z-50 lg:hidden flex focus:outline-none"
              role="dialog"
              aria-modal="true"
              aria-label="Workspace menu"
            >
              <div
                className="fixed inset-0 bg-[#0D1912]/55"
                onClick={() => setDrawerOpen(false)}
                aria-hidden="true"
              />
              <div className="relative z-10 w-68 max-w-[82vw] h-full bg-[#112A1F] text-white border-r border-[rgba(203,224,210,0.14)] px-4 py-5 flex flex-col justify-between overflow-y-auto">
                <div className="space-y-5">
                  <div className="flex items-center justify-between gap-2">
                    <Link
                      href="/"
                      onClick={() => setDrawerOpen(false)}
                      className="inline-flex items-center gap-2.5 text-white focus-visible:outline-[#9FE870]"
                    >
                      <BrandMark variant="dark" size={26} />
                      <span className="font-display text-[17px] font-bold tracking-[-0.03em] leading-none">
                        EgretBill
                      </span>
                    </Link>
                    <button
                      ref={drawerCloseBtnRef}
                      type="button"
                      onClick={() => setDrawerOpen(false)}
                      aria-label="Close workspace menu"
                      className="inline-flex items-center justify-center w-9 h-9 rounded-lg text-[#CBE0D2] hover:text-white hover:bg-white/10 cursor-pointer focus-visible:outline-[#9FE870]"
                    >
                      <X className="w-5 h-5" aria-hidden="true" />
                    </button>
                  </div>

                  {renderNavSections(false, () => setDrawerOpen(false))}
                </div>

                <div className="space-y-3 pt-4 border-t border-[rgba(203,224,210,0.14)]">
                  {installPrompt && !installDismissed && (
                    <button
                      type="button"
                      onClick={() => {
                        void handleInstallClick();
                        setDrawerOpen(false);
                      }}
                      className="w-full inline-flex items-center justify-center gap-1.5 h-10 rounded-xl border border-white/20 bg-white/10 text-[#CBE0D2] hover:text-white text-xs font-semibold cursor-pointer focus-visible:outline-[#9FE870]"
                    >
                      <Download className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Install App</span>
                    </button>
                  )}
                  {user && (
                    <div className="space-y-2.5">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="w-8 h-8 rounded-full bg-[#9FE870] text-[#0B1F16] text-[11px] font-bold flex items-center justify-center shrink-0">
                          {userInitials}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <p className="text-xs font-bold text-white truncate">
                              {user.name || user.email}
                            </p>
                            {planBadgeLabel && (
                              <span className="shrink-0 px-1.5 py-0.5 rounded-full bg-[rgba(159,232,112,0.18)] text-[#9FE870] font-mono text-[9.5px] font-bold">
                                {planBadgeLabel}
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-[#8EB29C] truncate">{user.email}</p>
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={signingOut}
                        onClick={() => {
                          setDrawerOpen(false);
                          void handleSignOut();
                        }}
                        className="w-full inline-flex items-center justify-center gap-1.5 h-9 rounded-lg border border-white/15 bg-white/5 hover:bg-white/10 text-xs font-semibold text-[#CBE0D2] hover:text-white cursor-pointer disabled:opacity-50 focus-visible:outline-[#9FE870]"
                      >
                        <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>{signingOut ? 'Signing out...' : 'Sign out'}</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </>
  );
}

export function VoltAppShell({
  active,
  newInvoiceHref = '/builder',
  workspaceCount,
  initialPlan,
  children,
  footer,
}: {
  active: VoltAppNavSection;
  newInvoiceHref?: string;
  workspaceCount?: number;
  initialPlan?: 'free' | 'pro' | 'business';
  children?: React.ReactNode;
  footer?: React.ReactNode;
}) {
  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-[#F5F8F5] text-[#0D1912]">
      <VoltAppSidebar
        active={active}
        newInvoiceHref={newInvoiceHref}
        workspaceCount={workspaceCount}
        collapsible={true}
        initialPlan={initialPlan}
      />
      <div className="flex-1 min-w-0 flex flex-col">
        {children}
        {footer === undefined ? <WorkspaceMiniFooter /> : footer}
      </div>
    </div>
  );
}

export function VoltAppNav(props: VoltAppNavProps) {
  return <VoltAppSidebar {...props} />;
}
