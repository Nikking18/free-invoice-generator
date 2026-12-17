'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  Building2,
  CheckCircle2,
  CreditCard,
  Database,
  DollarSign,
  ExternalLink,
  FileText,
  Loader2,
  Lock,
  Mail,
  MessageCircle,
  PauseCircle,
  PlayCircle,
  RefreshCw,
  RotateCcw,
  Search,
  Server,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import { useSession } from '../../lib/auth-client';
import { formatUsdCents } from '../../lib/billing/plans';
import { formatCurrency } from '../../lib/calculations';

interface OverviewResponse {
  adminEmail: string;
  generatedAt: string;
  month: string;
  kpis: {
    estimatedMrrCents: number;
    totalUsers: number;
    newUsers7d: number;
    newUsers30d: number;
    totalWorkspaces: number;
    planBreakdown: {
      free: number;
      trialing: number;
      pro: number;
      business: number;
      pastDue: number;
      emailPaused: number;
    };
    totalPaidSeats: number;
    totalInvoices: number;
    invoices30d: number;
    totalClients: number;
    totalItems: number;
    pdfsThisMonth: number;
    emailsSentThisMonth: number;
    deliveriesTotal: number;
    emailsDelivered: number;
    emailsBouncedOrComplained: number;
    whatsappShares: number;
    linkShares: number;
  };
  systemHealth: {
    clerk: { configured: boolean; mode: 'live' | 'test' | 'disabled' };
    stripe: {
      configured: boolean;
      mode: 'live' | 'test' | 'disabled';
      catalogConfigured: boolean;
      webhookConfigured: boolean;
    };
    database: { connected: boolean };
    redis: { configured: boolean };
    resend: { configured: boolean; webhookConfigured: boolean; domain: string };
    storage: { configured: boolean; provider: string };
  };
}

interface AdminWorkspaceRow {
  id: string;
  name: string;
  type: string;
  ownerEmail: string;
  ownerName: string;
  plan: 'free' | 'pro' | 'business';
  effectivePlan: 'guest' | 'free' | 'pro' | 'business';
  subscriptionStatus: string;
  isTrial: boolean;
  trialDaysLeft: number;
  billingInterval: 'month' | 'year' | null;
  billingCustomerId: string | null;
  hasActiveSubscription: boolean;
  estimatedMrrCents: number;
  seatsPurchased: number;
  activeMembers: number;
  emailSendingPaused: boolean;
  emailPauseReason: string | null;
  counts: {
    invoices: number;
    clients: number;
    items: number;
    pdfsThisMonth: number;
    emailsThisMonth: number;
  };
  createdAt: string;
  currentPeriodEnd: string | null;
}

interface ActivityResponse {
  billingEvents: Array<{
    id: string;
    provider: string;
    type: string;
    organizationName: string;
    processedAt: string;
    summary: Record<string, unknown> | null;
  }>;
  deliveries: Array<{
    id: string;
    channel: 'email' | 'whatsapp' | 'link';
    recipient: string;
    status: string;
    errorMessage: string | null;
    organizationName: string;
    invoiceNumber: string;
    createdAt: string;
  }>;
  recentUsers: Array<{
    id: string;
    name: string;
    email: string;
    clerkLinked: boolean;
    trialClaimed: boolean;
    createdAt: string;
  }>;
  recentInvoices: Array<{
    id: string;
    invoiceNumber: string;
    status: string;
    currencyCode: string;
    currencySymbol: string;
    grandTotal: number;
    organizationName: string;
    createdAt: string;
    lastViewedAt: string | null;
  }>;
}

type AdminTab = 'overview' | 'workspaces' | 'billing' | 'deliveries' | 'users';

function formatShortDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function StatusPill({
  ok,
  warn,
  label,
}: {
  ok?: boolean;
  warn?: boolean;
  label: string;
}) {
  const cls = ok
    ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
    : warn
      ? 'bg-amber-50 text-amber-900 border-amber-300'
      : 'bg-rose-50 text-rose-800 border-rose-200';
  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider border rounded-sm whitespace-nowrap ${cls}`}
    >
      {label}
    </span>
  );
}

export default function AdminPanelPage() {
  const { data: session, isPending: isSessionPending } = useSession();

  const [tab, setTab] = useState<AdminTab>('overview');
  const [authStatus, setAuthStatus] = useState<'loading' | 'ok' | 'unauth' | 'forbidden'>(
    'loading'
  );
  const [overview, setOverview] = useState<OverviewResponse | null>(null);
  const [workspaces, setWorkspaces] = useState<AdminWorkspaceRow[]>([]);
  const [activity, setActivity] = useState<ActivityResponse | null>(null);
  const [refreshing, setRefreshing] = useState<boolean>(false);

  const [searchQuery, setSearchQuery] = useState<string>('');
  const [planFilter, setPlanFilter] = useState<string>('all');

  const [managingOrg, setManagingOrg] = useState<AdminWorkspaceRow | null>(null);
  const [editPlan, setEditPlan] = useState<'free' | 'pro' | 'business'>('pro');
  const [editSeats, setEditSeats] = useState<number>(3);
  const [editTrialDays, setEditTrialDays] = useState<number>(0);
  const [savingAction, setSavingAction] = useState<boolean>(false);
  const [actionToast, setActionToast] = useState<{ kind: 'ok' | 'err'; text: string } | null>(
    null
  );

  const fetchAll = useCallback(async (q = '', filter = 'all') => {
    setRefreshing(true);
    try {
      const ovRes = await fetch('/api/admin/overview', {
        cache: 'no-store',
        credentials: 'same-origin',
      });
      if (ovRes.status === 401) {
        setAuthStatus('unauth');
        return;
      }
      if (ovRes.status === 403) {
        setAuthStatus('forbidden');
        return;
      }
      if (!ovRes.ok) {
        return;
      }

      const [ovData, wsRes, actRes] = await Promise.all([
        ovRes.json() as Promise<OverviewResponse>,
        fetch(
          `/api/admin/workspaces?q=${encodeURIComponent(q)}&filter=${encodeURIComponent(filter)}`,
          { cache: 'no-store', credentials: 'same-origin' }
        ),
        fetch('/api/admin/activity', { cache: 'no-store', credentials: 'same-origin' }),
      ]);

      setOverview(ovData);
      if (wsRes.ok) {
        const wsJson = (await wsRes.json()) as { workspaces: AdminWorkspaceRow[] };
        setWorkspaces(wsJson.workspaces);
      }
      if (actRes.ok) {
        setActivity((await actRes.json()) as ActivityResponse);
      }
      setAuthStatus('ok');
    } finally {
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    if (isSessionPending || !session?.user) return;
    let alive = true;
    const loadInitial = async () => {
      const ovRes = await fetch('/api/admin/overview', {
        cache: 'no-store',
        credentials: 'same-origin',
      });
      if (!alive) return;
      if (ovRes.status === 401) {
        setAuthStatus('unauth');
        return;
      }
      if (ovRes.status === 403) {
        setAuthStatus('forbidden');
        return;
      }
      if (!ovRes.ok) return;

      const [ovData, wsRes, actRes] = await Promise.all([
        ovRes.json() as Promise<OverviewResponse>,
        fetch('/api/admin/workspaces?q=&filter=all', {
          cache: 'no-store',
          credentials: 'same-origin',
        }),
        fetch('/api/admin/activity', { cache: 'no-store', credentials: 'same-origin' }),
      ]);
      if (!alive) return;

      setOverview(ovData);
      if (wsRes.ok) {
        const wsJson = (await wsRes.json()) as { workspaces: AdminWorkspaceRow[] };
        setWorkspaces(wsJson.workspaces);
      }
      if (actRes.ok) {
        setActivity((await actRes.json()) as ActivityResponse);
      }
      setAuthStatus('ok');
    };
    void loadInitial();
    return () => {
      alive = false;
    };
  }, [isSessionPending, session?.user]);

  const reloadWorkspaces = async (q: string, filter: string) => {
    setRefreshing(true);
    try {
      const res = await fetch(
        `/api/admin/workspaces?q=${encodeURIComponent(q)}&filter=${encodeURIComponent(filter)}`,
        { cache: 'no-store', credentials: 'same-origin' }
      );
      if (res.ok) {
        const data = (await res.json()) as { workspaces: AdminWorkspaceRow[] };
        setWorkspaces(data.workspaces);
      }
    } finally {
      setRefreshing(false);
    }
  };

  const openManageModal = (org: AdminWorkspaceRow) => {
    setManagingOrg(org);
    setEditPlan(org.plan);
    setEditSeats(Math.max(3, org.seatsPurchased || 3));
    setEditTrialDays(0);
    setActionToast(null);
  };

  const runWorkspaceAction = async (
    orgId: string,
    payload: Record<string, unknown>,
    successMsg: string
  ) => {
    setSavingAction(true);
    setActionToast(null);
    try {
      const res = await fetch(`/api/admin/workspaces/${encodeURIComponent(orgId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setActionToast({ kind: 'err', text: data.message || 'Action failed.' });
      } else {
        setActionToast({ kind: 'ok', text: successMsg });
        setManagingOrg(null);
        await fetchAll(searchQuery, planFilter);
      }
    } finally {
      setSavingAction(false);
    }
  };

  // Loading state
  if (isSessionPending || (session?.user && authStatus === 'loading')) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center text-xs text-gray-500 gap-2">
        <Loader2 className="w-4 h-4 animate-spin" />
        <span>Verifying founder credentials...</span>
      </div>
    );
  }

  // Signed-out state
  if (!session?.user || authStatus === 'unauth') {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center p-6">
        <div className="max-w-sm w-full bg-white border border-gray-200 rounded-sm p-7 text-center space-y-4 shadow-xs">
          <Lock className="w-8 h-8 text-gray-800 mx-auto" />
          <h1 className="text-lg font-extrabold text-gray-900">Founder Admin Console</h1>
          <p className="text-xs text-gray-600 leading-relaxed">
            Sign in with an authorized founder email to monitor revenue, users, workspaces, and email health.
          </p>
          <Link
            href="/login?next=/admin"
            className="w-full py-2.5 px-4 bg-gray-900 hover:bg-gray-800 text-white text-xs font-bold uppercase tracking-wider rounded-sm inline-block"
          >
            Sign In
          </Link>
        </div>
      </div>
    );
  }

  // Signed in, but not in ADMIN_EMAILS
  if (authStatus === 'forbidden' || !overview) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-gray-200 rounded-sm p-7 text-center space-y-4 shadow-xs">
          <ShieldAlert className="w-8 h-8 text-rose-600 mx-auto" />
          <h1 className="text-lg font-extrabold text-gray-900">Access Restricted</h1>
          <p className="text-xs text-gray-600 leading-relaxed">
            Signed in as <strong>{session.user.email}</strong>, which is not listed in{' '}
            <code className="font-mono bg-gray-100 px-1 py-0.5 rounded-xs">ADMIN_EMAILS</code>.
          </p>
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-gray-900 text-white text-xs font-bold uppercase tracking-wider rounded-sm"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Invoice Generator</span>
          </Link>
        </div>
      </div>
    );
  }

  const { kpis, systemHealth } = overview;

  return (
    <div className="min-h-screen bg-[#F5F6F8] text-gray-900 flex flex-col">
      {/* Top Bar */}
      <header className="bg-white border-b border-gray-200 sticky top-0 z-20">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 text-xs font-bold text-gray-600 hover:text-gray-900 shrink-0"
            >
              <ArrowLeft className="w-4 h-4" />
              <span className="hidden sm:inline">App</span>
            </Link>
            <span className="text-gray-300">/</span>
            <div className="flex items-center gap-2 min-w-0">
              <div className="w-7 h-7 rounded-sm bg-gray-900 text-white flex items-center justify-center shrink-0">
                <ShieldCheck className="w-4 h-4 text-emerald-400" />
              </div>
              <div className="min-w-0">
                <h1 className="text-sm font-extrabold uppercase tracking-tight text-gray-900 truncate">
                  Founder Admin Console
                </h1>
                <p className="text-[11px] text-gray-500 truncate">{overview.adminEmail}</p>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={refreshing}
              onClick={() => void fetchAll(searchQuery, planFilter)}
              className="px-3 py-1.5 border border-gray-200 bg-gray-50 hover:bg-gray-100 text-gray-800 text-xs font-semibold rounded-sm inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
          </div>
        </div>

        {/* Section Tabs */}
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 border-t border-gray-100 flex items-center gap-1 overflow-x-auto text-xs font-bold">
          {(
            [
              { id: 'overview', label: 'Overview & Health', icon: Activity },
              { id: 'workspaces', label: `Workspaces (${kpis.totalWorkspaces})`, icon: Building2 },
              { id: 'billing', label: 'Billing Events', icon: CreditCard },
              { id: 'deliveries', label: 'Email & WhatsApp', icon: Mail },
              { id: 'users', label: `Users & Invoices`, icon: Users },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`px-3.5 py-3 border-b-2 inline-flex items-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer ${
                  active
                    ? 'border-gray-900 text-gray-900'
                    : 'border-transparent text-gray-500 hover:text-gray-900'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
        {actionToast && (
          <div
            role="status"
            className={`p-3.5 rounded-sm border text-xs flex items-center justify-between gap-3 ${
              actionToast.kind === 'ok'
                ? 'bg-emerald-50 border-emerald-300 text-emerald-950'
                : 'bg-rose-50 border-rose-300 text-rose-900'
            }`}
          >
            <div className="flex items-center gap-2">
              {actionToast.kind === 'ok' ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
              )}
              <span className="font-semibold">{actionToast.text}</span>
            </div>
            <button
              type="button"
              onClick={() => setActionToast(null)}
              className="text-gray-500 hover:text-gray-900 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* TAB 1: OVERVIEW & SYSTEM HEALTH */}
        {tab === 'overview' && (
          <div className="space-y-6">
            {/* Hero KPI Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-white border border-gray-200 rounded-sm p-5 space-y-1.5 shadow-xs">
                <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-gray-500">
                  <span>Estimated MRR</span>
                  <DollarSign className="w-4 h-4 text-emerald-700" />
                </div>
                <p className="text-2xl font-extrabold font-mono text-gray-900">
                  {formatUsdCents(kpis.estimatedMrrCents)}
                  <span className="text-xs font-sans font-normal text-gray-500">/mo</span>
                </p>
                <p className="text-[11px] text-gray-500">
                  {kpis.planBreakdown.pro} Pro · {kpis.planBreakdown.business} Business ({kpis.totalPaidSeats} seats)
                </p>
              </div>

              <div className="bg-white border border-gray-200 rounded-sm p-5 space-y-1.5 shadow-xs">
                <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-gray-500">
                  <span>Registered Users</span>
                  <Users className="w-4 h-4 text-gray-600" />
                </div>
                <p className="text-2xl font-extrabold font-mono text-gray-900">
                  {kpis.totalUsers}
                </p>
                <p className="text-[11px] text-emerald-700 font-semibold">
                  +{kpis.newUsers7d} last 7d · +{kpis.newUsers30d} last 30d
                </p>
              </div>

              <div className="bg-white border border-gray-200 rounded-sm p-5 space-y-1.5 shadow-xs">
                <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-gray-500">
                  <span>Cloud Invoices</span>
                  <FileText className="w-4 h-4 text-gray-600" />
                </div>
                <p className="text-2xl font-extrabold font-mono text-gray-900">
                  {kpis.totalInvoices}
                </p>
                <p className="text-[11px] text-gray-500">
                  +{kpis.invoices30d} last 30d · {kpis.totalClients} clients · {kpis.totalItems} items
                </p>
              </div>

              <div className="bg-white border border-gray-200 rounded-sm p-5 space-y-1.5 shadow-xs">
                <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-gray-500">
                  <span>Usage ({overview.month})</span>
                  <Sparkles className="w-4 h-4 text-emerald-700" />
                </div>
                <p className="text-2xl font-extrabold font-mono text-gray-900">
                  {kpis.pdfsThisMonth}{' '}
                  <span className="text-xs font-sans font-normal text-gray-500">PDFs</span>
                </p>
                <p className="text-[11px] text-gray-500">
                  {kpis.emailsSentThisMonth} emails · {kpis.whatsappShares} WhatsApp · {kpis.linkShares} links
                </p>
              </div>
            </div>

            {/* Plan Breakdown Strip */}
            <section className="bg-white border border-gray-200 rounded-sm p-5 space-y-3 shadow-xs">
              <h2 className="text-xs font-bold uppercase tracking-wider text-gray-700">
                Workspace Plan Distribution
              </h2>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 text-xs">
                {[
                  { label: 'Free Accounts', value: kpis.planBreakdown.free, tone: 'text-gray-900' },
                  { label: '30-Day Pro Trial', value: kpis.planBreakdown.trialing, tone: 'text-emerald-800' },
                  { label: 'Paid Pro', value: kpis.planBreakdown.pro, tone: 'text-gray-900' },
                  { label: 'Paid Business', value: kpis.planBreakdown.business, tone: 'text-gray-900' },
                  { label: 'Past Due (Grace)', value: kpis.planBreakdown.pastDue, tone: kpis.planBreakdown.pastDue > 0 ? 'text-amber-800' : 'text-gray-500' },
                  { label: 'Email Paused', value: kpis.planBreakdown.emailPaused, tone: kpis.planBreakdown.emailPaused > 0 ? 'text-rose-700' : 'text-gray-500' },
                ].map((c) => (
                  <div
                    key={c.label}
                    className="p-3 bg-gray-50 border border-gray-200 rounded-sm"
                  >
                    <p className="text-[10px] font-bold uppercase tracking-wider text-gray-500">
                      {c.label}
                    </p>
                    <p className={`text-xl font-extrabold font-mono mt-1 ${c.tone}`}>{c.value}</p>
                  </div>
                ))}
              </div>
            </section>

            {/* Live Infrastructure & Go-Live Readiness */}
            <section className="bg-white border border-gray-200 rounded-sm p-5 space-y-4 shadow-xs">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Server className="w-4 h-4 text-gray-700" />
                  <h2 className="text-xs font-bold uppercase tracking-wider text-gray-800">
                    Live Cloud Services &amp; Go-Live Status
                  </h2>
                </div>
                <span className="text-[11px] text-gray-500">
                  Checked {formatShortDateTime(overview.generatedAt)}
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
                <div className="p-3.5 border border-gray-200 rounded-sm flex items-start justify-between gap-3">
                  <div className="space-y-1">
                    <p className="font-bold text-gray-900">Stripe Payments</p>
                    <p className="text-[11px] text-gray-600">
                      Catalog: {systemHealth.stripe.catalogConfigured ? '6 Prices Ready' : 'Missing'} · Webhook:{' '}
                      {systemHealth.stripe.webhookConfigured ? 'Active' : 'Missing'}
                    </p>
                    <a
                      href="https://dashboard.stripe.com/apikeys"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-gray-900 hover:underline pt-0.5"
                    >
                      <span>Open Stripe API Keys</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                  <StatusPill
                    ok={systemHealth.stripe.mode === 'live'}
                    warn={systemHealth.stripe.mode === 'test'}
                    label={
                      systemHealth.stripe.mode === 'live'
                        ? 'Live Money'
                        : systemHealth.stripe.mode === 'test'
                          ? 'Test Keys'
                          : 'Disabled'
                    }
                  />
                </div>

                <div className="p-3.5 border border-gray-200 rounded-sm flex items-start justify-between gap-3">
                  <div className="space-y-1">
                    <p className="font-bold text-gray-900">Clerk Authentication</p>
                    <p className="text-[11px] text-gray-600">
                      {systemHealth.clerk.mode === 'live'
                        ? 'Production Clerk instance active on www.freeinvoice.live.'
                        : 'Running Clerk Development/Test instance. Switch to Production when ready.'}
                    </p>
                    <a
                      href="https://vercel.com/workwebdesign/~/stores/integration/ir_lHNURR90JFJ3LNd2"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-gray-900 hover:underline pt-0.5"
                    >
                      <span>Configure Clerk</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                  <StatusPill
                    ok={systemHealth.clerk.mode === 'live'}
                    warn={systemHealth.clerk.mode === 'test'}
                    label={
                      systemHealth.clerk.mode === 'live'
                        ? 'Production'
                        : systemHealth.clerk.mode === 'test'
                          ? 'Dev Mode'
                          : 'Off'
                    }
                  />
                </div>

                <div className="p-3.5 border border-gray-200 rounded-sm flex items-start justify-between gap-3">
                  <div className="space-y-1">
                    <p className="font-bold text-gray-900">Resend Email &amp; Webhook</p>
                    <p className="text-[11px] text-gray-600">
                      Domain: {systemHealth.resend.domain} · Webhook:{' '}
                      {systemHealth.resend.webhookConfigured ? 'Verified' : 'Unset'}
                    </p>
                    <p className="text-[11px] text-gray-500">
                      Delivered: {kpis.emailsDelivered} · Bounced/Spam: {kpis.emailsBouncedOrComplained}
                    </p>
                  </div>
                  <StatusPill
                    ok={systemHealth.resend.configured && systemHealth.resend.webhookConfigured}
                    warn={systemHealth.resend.configured && !systemHealth.resend.webhookConfigured}
                    label={systemHealth.resend.configured ? 'Ready' : 'Off'}
                  />
                </div>

                <div className="p-3.5 border border-gray-200 rounded-sm flex items-start justify-between gap-3">
                  <div className="space-y-1">
                    <p className="font-bold text-gray-900">Neon Postgres Database</p>
                    <p className="text-[11px] text-gray-600">
                      {kpis.totalWorkspaces} workspaces · {kpis.totalInvoices} invoices stored
                    </p>
                  </div>
                  <StatusPill ok={systemHealth.database.connected} label="Connected" />
                </div>

                <div className="p-3.5 border border-gray-200 rounded-sm flex items-start justify-between gap-3">
                  <div className="space-y-1">
                    <p className="font-bold text-gray-900">Upstash Redis Quota</p>
                    <p className="text-[11px] text-gray-600">
                      Cross-browser 2/day guest IP limit store
                    </p>
                  </div>
                  <StatusPill
                    ok={systemHealth.redis.configured}
                    warn={!systemHealth.redis.configured}
                    label={systemHealth.redis.configured ? 'Connected' : 'In-Memory'}
                  />
                </div>

                <div className="p-3.5 border border-gray-200 rounded-sm flex items-start justify-between gap-3">
                  <div className="space-y-1">
                    <p className="font-bold text-gray-900">Private Logo Storage</p>
                    <p className="text-[11px] text-gray-600">{systemHealth.storage.provider}</p>
                    <a
                      href="https://vercel.com/workwebdesign/free-invoice-generator/settings/environment-variables"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-gray-900 hover:underline pt-0.5"
                    >
                      <span>Vercel Env Settings</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                  <StatusPill ok={systemHealth.storage.configured} label="Connected" />
                </div>
              </div>
            </section>
          </div>
        )}

        {/* TAB 2: WORKSPACES & CUSTOMERS */}
        {tab === 'workspaces' && (
          <div className="space-y-4">
            <div className="bg-white border border-gray-200 rounded-sm p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void reloadWorkspaces(searchQuery, planFilter);
                }}
                className="relative flex-1 max-w-md"
              >
                <Search className="w-3.5 h-3.5 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search email, name, workspace, or cus_..."
                  className="w-full pl-9 pr-3 py-2 text-xs border border-gray-300 rounded-sm focus:outline-none focus:border-gray-900"
                />
              </form>

              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                {[
                  { id: 'all', label: 'All' },
                  { id: 'free', label: 'Free' },
                  { id: 'trialing', label: 'Pro Trial' },
                  { id: 'pro', label: 'Pro' },
                  { id: 'business', label: 'Business' },
                  { id: 'past_due', label: 'Past Due' },
                  { id: 'paused', label: 'Email Paused' },
                ].map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => {
                      setPlanFilter(f.id);
                      void reloadWorkspaces(searchQuery, f.id);
                    }}
                    className={`px-2.5 py-1 rounded-sm font-semibold border cursor-pointer transition-colors ${
                      planFilter === f.id
                        ? 'bg-gray-900 text-white border-gray-900'
                        : 'bg-gray-50 text-gray-700 border-gray-200 hover:bg-gray-100'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="bg-white border border-gray-200 rounded-sm overflow-x-auto shadow-xs">
              <table className="w-full text-left border-collapse min-w-[820px] text-xs">
                <thead>
                  <tr className="bg-gray-50 border-b border-gray-200 text-[10px] font-bold uppercase tracking-wider text-gray-500">
                    <th className="py-3 px-4">Workspace &amp; Owner</th>
                    <th className="py-3 px-4">Plan &amp; Status</th>
                    <th className="py-3 px-4">Seats</th>
                    <th className="py-3 px-4">Usage (Inv / Cli / Itm)</th>
                    <th className="py-3 px-4">This Month</th>
                    <th className="py-3 px-4 text-right">MRR</th>
                    <th className="py-3 px-4 text-right">Support Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {workspaces.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-10 text-center text-gray-500">
                        No workspaces match the current filter.
                      </td>
                    </tr>
                  ) : (
                    workspaces.map((ws) => (
                      <tr key={ws.id} className="hover:bg-gray-50/70">
                        <td className="py-3 px-4">
                          <p className="font-bold text-gray-900">{ws.name}</p>
                          <p className="text-[11px] text-gray-500">{ws.ownerEmail}</p>
                          <p className="text-[10px] text-gray-400">
                            Joined {new Date(ws.createdAt).toLocaleDateString()}
                          </p>
                        </td>
                        <td className="py-3 px-4 space-y-1">
                          <div className="flex flex-wrap items-center gap-1">
                            <span className="px-2 py-0.5 text-[10px] font-bold uppercase rounded-sm bg-gray-100 text-gray-800 border border-gray-200">
                              {ws.isTrial ? `Pro Trial (${ws.trialDaysLeft}d)` : ws.effectivePlan}
                            </span>
                            {ws.subscriptionStatus === 'past_due' && (
                              <StatusPill warn label="Past Due" />
                            )}
                            {ws.emailSendingPaused && <StatusPill label="Email Paused" />}
                          </div>
                          {ws.billingCustomerId && (
                            <p className="text-[10px] font-mono text-gray-400">
                              {ws.billingCustomerId}
                            </p>
                          )}
                        </td>
                        <td className="py-3 px-4 font-mono">
                          {ws.activeMembers} / {ws.seatsPurchased}
                        </td>
                        <td className="py-3 px-4 font-mono text-gray-700">
                          {ws.counts.invoices} / {ws.counts.clients} / {ws.counts.items}
                        </td>
                        <td className="py-3 px-4 font-mono text-gray-700">
                          {ws.counts.pdfsThisMonth} PDF · {ws.counts.emailsThisMonth} Email
                        </td>
                        <td className="py-3 px-4 text-right font-mono font-bold text-gray-900">
                          {ws.estimatedMrrCents > 0 ? formatUsdCents(ws.estimatedMrrCents) : '—'}
                        </td>
                        <td className="py-3 px-4 text-right">
                          <button
                            type="button"
                            onClick={() => openManageModal(ws)}
                            className="px-2.5 py-1.5 border border-gray-300 bg-white hover:bg-gray-50 text-gray-900 font-semibold rounded-sm inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Sliders className="w-3 h-3" />
                            <span>Manage</span>
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB 3: BILLING EVENTS */}
        {tab === 'billing' && activity && (
          <div className="bg-white border border-gray-200 rounded-sm overflow-x-auto shadow-xs">
            <div className="px-5 py-3.5 border-b border-gray-100 flex items-center justify-between">
              <h2 className="text-xs font-bold uppercase tracking-wider text-gray-700">
                Recent Stripe Webhook Events ({activity.billingEvents.length})
              </h2>
            </div>
            <table className="w-full text-left border-collapse min-w-[680px] text-xs">
              <thead>
                <tr className="bg-gray-50 border-b border-gray-200 text-[10px] font-bold uppercase tracking-wider text-gray-500">
                  <th className="py-3 px-4">Event Type</th>
                  <th className="py-3 px-4">Workspace</th>
                  <th className="py-3 px-4">Event ID</th>
                  <th className="py-3 px-4 text-right">Processed At</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {activity.billingEvents.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-10 text-center text-gray-500">
                      No billing webhook events recorded yet. Complete a Stripe test checkout on /pricing to see events appear here live.
                    </td>
                  </tr>
                ) : (
                  activity.billingEvents.map((ev) => (
                    <tr key={ev.id} className="hover:bg-gray-50/70">
                      <td className="py-3 px-4 font-mono font-semibold text-gray-900">
                        {ev.type}
                      </td>
                      <td className="py-3 px-4 text-gray-700">{ev.organizationName}</td>
                      <td className="py-3 px-4 font-mono text-[11px] text-gray-500">{ev.id}</td>
                      <td className="py-3 px-4 text-right text-gray-500">
                        {formatShortDateTime(ev.processedAt)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}

        {/* TAB 4: EMAIL & WHATSAPP DELIVERIES */}
        {tab === 'deliveries' && activity && (
          <div className="bg-white border border-gray-200 rounded-sm overflow-x-auto shadow-xs">
            <div className="px-5 py-3.5 border-b border-gray-100 flex items-center justify-between">
              <h2 className="text-xs font-bold uppercase tracking-wider text-gray-700">
                Recent Invoice Deliveries &amp; Abuse Monitor ({activity.deliveries.length})
              </h2>
            </div>
            <table className="w-full text-left border-collapse min-w-[740px] text-xs">
              <thead>
                <tr className="bg-gray-50 border-b border-gray-200 text-[10px] font-bold uppercase tracking-wider text-gray-500">
                  <th className="py-3 px-4">Channel</th>
                  <th className="py-3 px-4">Workspace &amp; Invoice</th>
                  <th className="py-3 px-4">Recipient</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Sent At</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {activity.deliveries.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-10 text-center text-gray-500">
                      No invoice emails or WhatsApp shares recorded yet.
                    </td>
                  </tr>
                ) : (
                  activity.deliveries.map((d) => (
                    <tr key={d.id} className="hover:bg-gray-50/70">
                      <td className="py-3 px-4">
                        <span className="inline-flex items-center gap-1 font-semibold capitalize text-gray-800">
                          {d.channel === 'email' ? (
                            <Mail className="w-3.5 h-3.5 text-gray-500" />
                          ) : d.channel === 'whatsapp' ? (
                            <MessageCircle className="w-3.5 h-3.5 text-emerald-600" />
                          ) : (
                            <Database className="w-3.5 h-3.5 text-gray-500" />
                          )}
                          <span>{d.channel}</span>
                        </span>
                      </td>
                      <td className="py-3 px-4">
                        <span className="font-bold text-gray-900">{d.organizationName}</span>
                        <span className="block text-[11px] font-mono text-gray-500">
                          #{d.invoiceNumber}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-gray-700">
                        <span>{d.recipient}</span>
                        {d.errorMessage && (
                          <span className="block text-[11px] text-rose-700">{d.errorMessage}</span>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        <StatusPill
                          ok={d.status === 'delivered' || d.status === 'opened' || d.status === 'sent'}
                          warn={d.status === 'failed'}
                          label={d.status}
                        />
                      </td>
                      <td className="py-3 px-4 text-right text-gray-500">
                        {formatShortDateTime(d.createdAt)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}

        {/* TAB 5: RECENT USERS & INVOICES */}
        {tab === 'users' && activity && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-white border border-gray-200 rounded-sm overflow-hidden shadow-xs">
              <div className="px-5 py-3.5 border-b border-gray-100">
                <h2 className="text-xs font-bold uppercase tracking-wider text-gray-700">
                  Recent Registered Accounts ({activity.recentUsers.length})
                </h2>
              </div>
              <div className="divide-y divide-gray-100 text-xs">
                {activity.recentUsers.length === 0 ? (
                  <p className="p-6 text-center text-gray-500">No users registered yet.</p>
                ) : (
                  activity.recentUsers.map((u) => (
                    <div key={u.id} className="px-5 py-3 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-bold text-gray-900 truncate">{u.name || u.email}</p>
                        <p className="text-[11px] text-gray-500 truncate">{u.email}</p>
                      </div>
                      <div className="text-right shrink-0 space-y-0.5">
                        <div className="flex items-center justify-end gap-1">
                          {u.clerkLinked && <StatusPill ok label="Clerk" />}
                          {u.trialClaimed && <StatusPill warn label="Trial Used" />}
                        </div>
                        <p className="text-[10px] text-gray-400">
                          {formatShortDateTime(u.createdAt)}
                        </p>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="bg-white border border-gray-200 rounded-sm overflow-hidden shadow-xs">
              <div className="px-5 py-3.5 border-b border-gray-100">
                <h2 className="text-xs font-bold uppercase tracking-wider text-gray-700">
                  Recent Cloud Invoices ({activity.recentInvoices.length})
                </h2>
              </div>
              <div className="divide-y divide-gray-100 text-xs">
                {activity.recentInvoices.length === 0 ? (
                  <p className="p-6 text-center text-gray-500">No cloud invoices created yet.</p>
                ) : (
                  activity.recentInvoices.map((inv) => (
                    <div key={inv.id} className="px-5 py-3 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-bold text-gray-900 truncate">
                          #{inv.invoiceNumber}{' '}
                          <span className="font-normal text-gray-500">· {inv.organizationName}</span>
                        </p>
                        <p className="text-[11px] text-gray-500">
                          {formatShortDateTime(inv.createdAt)}
                          {inv.lastViewedAt ? ' · Viewed by client' : ''}
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="font-mono font-bold text-gray-900">
                          {formatCurrency(inv.grandTotal, inv.currencyCode, inv.currencySymbol)}
                        </p>
                        <span className="text-[10px] uppercase font-bold text-gray-500">
                          {inv.status}
                        </span>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        )}
      </main>

      {/* Founder Support Action Modal */}
      {managingOrg && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setManagingOrg(null);
          }}
        >
          <div className="bg-white border border-gray-200 rounded-sm shadow-2xl max-w-md w-full overflow-hidden">
            <div className="px-5 py-4 border-b border-gray-100 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-extrabold text-gray-900">{managingOrg.name}</h3>
                <p className="text-[11px] text-gray-500">{managingOrg.ownerEmail}</p>
              </div>
              <button
                type="button"
                onClick={() => setManagingOrg(null)}
                className="p-1 text-gray-400 hover:text-gray-900 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-5 text-xs">
              {/* Comp / Override Plan */}
              <div className="space-y-3">
                <p className="text-[11px] font-bold uppercase tracking-wider text-gray-600">
                  1. Comp / Change Plan
                </p>
                <div className="grid grid-cols-3 gap-2">
                  {(['free', 'pro', 'business'] as const).map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => setEditPlan(p)}
                      className={`py-2 px-3 rounded-sm font-bold uppercase border cursor-pointer ${
                        editPlan === p
                          ? 'bg-gray-900 text-white border-gray-900'
                          : 'bg-white text-gray-700 border-gray-300 hover:bg-gray-50'
                      }`}
                    >
                      {p}
                    </button>
                  ))}
                </div>

                {editPlan === 'business' && (
                  <div className="flex items-center justify-between gap-3">
                    <label className="text-gray-700 font-semibold">Team Seats</label>
                    <input
                      type="number"
                      min={3}
                      max={100}
                      value={editSeats}
                      onChange={(e) => setEditSeats(Math.max(3, Number(e.target.value) || 3))}
                      className="w-24 px-2.5 py-1.5 border border-gray-300 rounded-sm font-mono text-right"
                    />
                  </div>
                )}

                {editPlan !== 'free' && (
                  <div className="flex items-center justify-between gap-3">
                    <label className="text-gray-700 font-semibold">
                      Trial Days (0 = Permanent Comp)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={365}
                      value={editTrialDays}
                      onChange={(e) => setEditTrialDays(Math.max(0, Number(e.target.value) || 0))}
                      className="w-24 px-2.5 py-1.5 border border-gray-300 rounded-sm font-mono text-right"
                    />
                  </div>
                )}

                <button
                  type="button"
                  disabled={savingAction}
                  onClick={() =>
                    void runWorkspaceAction(
                      managingOrg.id,
                      {
                        action: 'set_plan',
                        plan: editPlan,
                        ...(editPlan === 'business' ? { seatsPurchased: editSeats } : {}),
                        ...(editTrialDays > 0 ? { trialDays: editTrialDays } : {}),
                      },
                      `Updated ${managingOrg.name} to ${editPlan.toUpperCase()}${
                        editTrialDays > 0 ? ` (${editTrialDays}-day trial)` : ''
                      }.`
                    )
                  }
                  className="w-full py-2 px-4 bg-gray-900 hover:bg-gray-800 text-white font-bold uppercase tracking-wider rounded-sm cursor-pointer disabled:opacity-50"
                >
                  Apply Plan Change
                </button>
              </div>

              {/* Support Quick Actions */}
              <div className="pt-4 border-t border-gray-100 space-y-2">
                <p className="text-[11px] font-bold uppercase tracking-wider text-gray-600">
                  2. Support &amp; Safety Controls
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={savingAction}
                    onClick={() =>
                      void runWorkspaceAction(
                        managingOrg.id,
                        {
                          action: 'set_email_pause',
                          paused: !managingOrg.emailSendingPaused,
                        },
                        managingOrg.emailSendingPaused
                          ? `Resumed email sending for ${managingOrg.name}.`
                          : `Paused email sending for ${managingOrg.name}.`
                      )
                    }
                    className={`py-2 px-3 rounded-sm font-bold border inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 ${
                      managingOrg.emailSendingPaused
                        ? 'bg-emerald-50 border-emerald-300 text-emerald-900 hover:bg-emerald-100'
                        : 'bg-rose-50 border-rose-200 text-rose-800 hover:bg-rose-100'
                    }`}
                  >
                    {managingOrg.emailSendingPaused ? (
                      <>
                        <PlayCircle className="w-3.5 h-3.5" />
                        <span>Resume Emailing</span>
                      </>
                    ) : (
                      <>
                        <PauseCircle className="w-3.5 h-3.5" />
                        <span>Pause Emailing</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    disabled={savingAction}
                    onClick={() =>
                      void runWorkspaceAction(
                        managingOrg.id,
                        { action: 'reset_monthly_quota' },
                        `Reset monthly PDF counter for ${managingOrg.name} to 0.`
                      )
                    }
                    className="py-2 px-3 rounded-sm font-bold border border-gray-300 bg-white hover:bg-gray-50 text-gray-800 inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Reset PDF Quota</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
