'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  Building2,
  CheckCircle2,
  ClipboardList,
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
  Terminal,
  Users,
  X,
} from 'lucide-react';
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
    billing: {
      provider: string;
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

interface UnifiedActivityEvent {
  id: string;
  kind: 'signup' | 'upgrade' | 'delivery' | 'pause';
  title: string;
  detail: string;
  organizationName: string;
  status: 'ok' | 'warn' | 'error';
  timestamp: string;
}

interface SessionAuditEntry {
  id: string;
  action: string;
  adminEmail: string;
  orgId: string;
  orgName: string;
  summary: string;
  outcome: 'ok' | 'error';
  timestamp: string;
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
  pausedWorkspaces?: Array<{
    id: string;
    name: string;
    plan: string;
    reason: string | null;
    updatedAt: string;
  }>;
  recentUpgrades?: Array<{
    id: string;
    name: string;
    plan: string;
    subscriptionStatus: string;
    seatsPurchased: number;
    trialEndsAt: string | null;
    updatedAt: string;
  }>;
  recentActivity?: UnifiedActivityEvent[];
  auditLogInfo?: {
    storage: string;
    logPrefix: string;
    description: string;
  };
}

type AdminTab = 'overview' | 'workspaces' | 'activity' | 'billing' | 'deliveries' | 'users';
type ActivityKindFilter = 'all' | 'signup' | 'upgrade' | 'delivery' | 'pause';

const SESSION_AUDIT_STORAGE_KEY = 'fi_admin_session_audit_v1';

interface TelemetryFetchResult {
  authRedirect?: 'unauth' | 'forbidden';
  overview?: OverviewResponse;
  overviewError?: string;
  workspaces?: AdminWorkspaceRow[];
  workspacesError?: string | null;
  activity?: ActivityResponse;
  activityError?: string | null;
}

async function fetchTelemetrySnapshot(q = '', filter = 'all'): Promise<TelemetryFetchResult> {
  let ovRes: Response;
  try {
    ovRes = await fetch('/api/admin/overview', {
      cache: 'no-store',
      credentials: 'same-origin',
    });
  } catch {
    return {
      overviewError:
        'Network error while loading admin overview. Check your connection and try again.',
    };
  }

  if (ovRes.status === 401) return { authRedirect: 'unauth' };
  if (ovRes.status === 403) return { authRedirect: 'forbidden' };
  if (!ovRes.ok) {
    const errData = await ovRes.json().catch(() => ({}));
    return {
      overviewError:
        (errData as { message?: string }).message ||
        `Failed to load admin overview (HTTP ${ovRes.status}).`,
    };
  }

  const overview = (await ovRes.json()) as OverviewResponse;
  const result: TelemetryFetchResult = {
    overview,
    workspacesError: null,
    activityError: null,
  };

  const [wsSettled, actSettled] = await Promise.allSettled([
    fetch(
      `/api/admin/workspaces?q=${encodeURIComponent(q)}&filter=${encodeURIComponent(filter)}`,
      { cache: 'no-store', credentials: 'same-origin' }
    ),
    fetch('/api/admin/activity', { cache: 'no-store', credentials: 'same-origin' }),
  ]);

  if (wsSettled.status === 'fulfilled') {
    const wsRes = wsSettled.value;
    if (wsRes.status === 401) return { authRedirect: 'unauth' };
    if (wsRes.status === 403) return { authRedirect: 'forbidden' };
    if (wsRes.ok) {
      const wsJson = (await wsRes.json()) as { workspaces: AdminWorkspaceRow[] };
      result.workspaces = wsJson.workspaces;
      result.workspacesError = null;
    } else {
      const errData = await wsRes.json().catch(() => ({}));
      result.workspacesError =
        (errData as { message?: string }).message ||
        `Failed to load workspaces (HTTP ${wsRes.status}).`;
    }
  } else {
    result.workspacesError =
      'Network error while loading workspaces. Check your connection and retry.';
  }

  if (actSettled.status === 'fulfilled') {
    const actRes = actSettled.value;
    if (actRes.status === 401) return { authRedirect: 'unauth' };
    if (actRes.status === 403) return { authRedirect: 'forbidden' };
    if (actRes.ok) {
      result.activity = (await actRes.json()) as ActivityResponse;
      result.activityError = null;
    } else {
      const errData = await actRes.json().catch(() => ({}));
      result.activityError =
        (errData as { message?: string }).message ||
        `Failed to load activity stream (HTTP ${actRes.status}).`;
    }
  } else {
    result.activityError =
      'Network error while loading activity stream. Check your connection and retry.';
  }

  return result;
}

function InlineErrorBanner({
  title,
  message,
  onRetry,
  retrying = false,
}: {
  title: string;
  message: string;
  onRetry: () => void;
  retrying?: boolean;
}) {
  return (
    <div
      role="alert"
      className="p-4 rounded-2xl border border-rose-200 bg-rose-50/90 text-rose-950 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
    >
      <div className="flex items-start gap-2.5 min-w-0">
        <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
        <div className="min-w-0 space-y-0.5">
          <p className="text-xs font-bold text-rose-950">{title}</p>
          <p className="text-[11px] text-rose-800 leading-relaxed">{message}</p>
        </div>
      </div>
      <button
        type="button"
        disabled={retrying}
        onClick={onRetry}
        className="px-3.5 py-2 bg-white hover:bg-rose-100/70 border border-rose-300 text-rose-900 text-xs font-semibold rounded-xl inline-flex items-center justify-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-50 transition-colors"
      >
        <RefreshCw className={`w-3.5 h-3.5 ${retrying ? 'animate-spin' : ''}`} />
        <span>Retry</span>
      </button>
    </div>
  );
}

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
      className={`inline-flex items-center px-2.5 py-0.5 text-[11px] font-semibold border rounded-full whitespace-nowrap ${cls}`}
    >
      {label}
    </span>
  );
}

export function AdminConsoleClient({ adminEmail }: { adminEmail: string }) {
  const [tab, setTab] = useState<AdminTab>('overview');
  const [authStatus, setAuthStatus] = useState<'loading' | 'ok' | 'unauth' | 'forbidden' | 'error'>(
    'loading'
  );
  const [loadError, setLoadError] = useState<string | null>(null);
  const [overviewError, setOverviewError] = useState<string | null>(null);
  const [workspacesError, setWorkspacesError] = useState<string | null>(null);
  const [activityError, setActivityError] = useState<string | null>(null);
  const [retryingActivity, setRetryingActivity] = useState<boolean>(false);
  const [overview, setOverview] = useState<OverviewResponse | null>(null);
  const overviewLoadedRef = useRef<boolean>(false);
  const [workspaces, setWorkspaces] = useState<AdminWorkspaceRow[]>([]);
  const [activity, setActivity] = useState<ActivityResponse | null>(null);
  const [activityFilter, setActivityFilter] = useState<ActivityKindFilter>('all');
  const [sessionAuditLog, setSessionAuditLog] = useState<SessionAuditEntry[]>(() => {
    if (typeof window === 'undefined') return [];
    try {
      const raw = window.sessionStorage.getItem(SESSION_AUDIT_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as unknown;
        if (Array.isArray(parsed)) {
          return parsed.slice(0, 50) as SessionAuditEntry[];
        }
      }
    } catch {
      // Ignore storage errors in restricted browser modes
    }
    return [];
  });
  const [refreshing, setRefreshing] = useState<boolean>(false);

  const [searchQuery, setSearchQuery] = useState<string>('');
  const [planFilter, setPlanFilter] = useState<string>('all');

  const [managingOrg, setManagingOrg] = useState<AdminWorkspaceRow | null>(null);
  const [editPlan, setEditPlan] = useState<'free' | 'pro' | 'business'>('pro');
  const [editSeats, setEditSeats] = useState<number>(3);
  const [editTrialDays, setEditTrialDays] = useState<number>(0);
  const [clearBillingSub, setClearBillingSub] = useState<boolean>(false);
  const [pauseReason, setPauseReason] = useState<string>('');
  const [pendingConfirm, setPendingConfirm] = useState<{
    title: string;
    description: string;
    warning?: string;
    confirmLabel: string;
    tone: 'emerald' | 'rose' | 'slate';
    payload: Record<string, unknown>;
    successMsg: string;
  } | null>(null);
  const [savingAction, setSavingAction] = useState<boolean>(false);
  const [actionToast, setActionToast] = useState<{ kind: 'ok' | 'err'; text: string } | null>(
    null
  );

  useEffect(() => {
    if (!managingOrg) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (pendingConfirm) {
          setPendingConfirm(null);
        } else {
          setManagingOrg(null);
        }
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [managingOrg, pendingConfirm]);

  const appendSessionAudit = useCallback((entry: SessionAuditEntry) => {
    setSessionAuditLog((prev) => {
      const next = [entry, ...prev].slice(0, 50);
      try {
        window.sessionStorage.setItem(SESSION_AUDIT_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  }, []);

  const clearSessionAudit = useCallback(() => {
    setSessionAuditLog([]);
    try {
      window.sessionStorage.removeItem(SESSION_AUDIT_STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
  }, []);

  const applyTelemetrySnapshot = useCallback((snapshot: TelemetryFetchResult) => {
    if (snapshot.authRedirect) {
      setAuthStatus(snapshot.authRedirect);
      return;
    }
    if (snapshot.overviewError) {
      if (overviewLoadedRef.current) {
        setOverviewError(snapshot.overviewError);
      } else {
        setLoadError(snapshot.overviewError);
        setAuthStatus('error');
      }
      return;
    }
    if (snapshot.overview) {
      setOverview(snapshot.overview);
      overviewLoadedRef.current = true;
      setLoadError(null);
      setOverviewError(null);
      setAuthStatus('ok');
    }
    if (snapshot.workspaces !== undefined) {
      setWorkspaces(snapshot.workspaces);
    }
    if (snapshot.workspacesError !== undefined) {
      setWorkspacesError(snapshot.workspacesError);
    }
    if (snapshot.activity !== undefined) {
      setActivity(snapshot.activity);
    }
    if (snapshot.activityError !== undefined) {
      setActivityError(snapshot.activityError);
    }
  }, []);

  const fetchAll = useCallback(
    async (q = '', filter = 'all') => {
      setRefreshing(true);
      try {
        const snapshot = await fetchTelemetrySnapshot(q, filter);
        applyTelemetrySnapshot(snapshot);
      } catch {
        const msg = 'Unexpected error while refreshing admin telemetry. Please retry.';
        if (overviewLoadedRef.current) {
          setOverviewError(msg);
        } else {
          setLoadError(msg);
          setAuthStatus('error');
        }
      } finally {
        setRefreshing(false);
      }
    },
    [applyTelemetrySnapshot]
  );

  useEffect(() => {
    let alive = true;
    const loadInitial = async () => {
      try {
        const snapshot = await fetchTelemetrySnapshot('', 'all');
        if (!alive) return;
        applyTelemetrySnapshot(snapshot);
      } catch {
        if (!alive) return;
        const msg = 'Network error while loading admin telemetry. Please try again.';
        if (overviewLoadedRef.current) {
          setOverviewError(msg);
        } else {
          setLoadError(msg);
          setAuthStatus('error');
        }
      }
    };
    void loadInitial();
    return () => {
      alive = false;
    };
  }, [applyTelemetrySnapshot]);

  const reloadWorkspaces = async (q: string, filter: string) => {
    setRefreshing(true);
    try {
      const res = await fetch(
        `/api/admin/workspaces?q=${encodeURIComponent(q)}&filter=${encodeURIComponent(filter)}`,
        { cache: 'no-store', credentials: 'same-origin' }
      );
      if (res.status === 401) {
        setAuthStatus('unauth');
        return;
      }
      if (res.status === 403) {
        setAuthStatus('forbidden');
        return;
      }
      if (res.ok) {
        const data = (await res.json()) as { workspaces: AdminWorkspaceRow[] };
        setWorkspaces(data.workspaces);
        setWorkspacesError(null);
      } else {
        const errData = await res.json().catch(() => ({}));
        const errMsg =
          (errData as { message?: string }).message ||
          `Could not refresh workspaces (HTTP ${res.status}).`;
        setWorkspacesError(errMsg);
        setActionToast({ kind: 'err', text: errMsg });
      }
    } catch {
      const errMsg =
        'Network error while refreshing workspaces. Check your connection and try again.';
      setWorkspacesError(errMsg);
      setActionToast({ kind: 'err', text: errMsg });
    } finally {
      setRefreshing(false);
    }
  };

  const reloadActivity = async () => {
    setRetryingActivity(true);
    try {
      const res = await fetch('/api/admin/activity', {
        cache: 'no-store',
        credentials: 'same-origin',
      });
      if (res.status === 401) {
        setAuthStatus('unauth');
        return;
      }
      if (res.status === 403) {
        setAuthStatus('forbidden');
        return;
      }
      if (res.ok) {
        setActivity((await res.json()) as ActivityResponse);
        setActivityError(null);
      } else {
        const errData = await res.json().catch(() => ({}));
        setActivityError(
          (errData as { message?: string }).message ||
            `Failed to load activity stream (HTTP ${res.status}).`
        );
      }
    } catch {
      setActivityError(
        'Network error while loading activity stream. Check your connection and retry.'
      );
    } finally {
      setRetryingActivity(false);
    }
  };

  const openManageModal = (org: AdminWorkspaceRow) => {
    setManagingOrg(org);
    setEditPlan(org.plan);
    setEditSeats(Math.max(3, org.activeMembers || 3, org.seatsPurchased || 3));
    setEditTrialDays(0);
    setClearBillingSub(false);
    setPauseReason(
      org.emailPauseReason ||
        'Email sending has been temporarily paused by Free Invoice Support. Please contact support@freeinvoice.live.'
    );
    setPendingConfirm(null);
    setActionToast(null);
  };

  const runWorkspaceAction = async (
    orgId: string,
    payload: Record<string, unknown>,
    successMsg: string
  ) => {
    const targetOrgName = managingOrg?.name || orgId;
    const actionName = String(payload.action || 'admin_action');
    const actorEmail = overview?.adminEmail || adminEmail;
    setSavingAction(true);
    setActionToast(null);
    try {
      const res = await fetch(`/api/admin/workspaces/${encodeURIComponent(orgId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify(payload),
      });
      const data = (await res.json().catch(() => ({}))) as {
        message?: string;
        auditEvent?: {
          id: string;
          action: string;
          adminEmail: string;
          orgId: string;
          orgName: string;
          summary: string;
          timestamp: string;
        };
      };
      if (!res.ok) {
        const errText = data.message || `Action failed (HTTP ${res.status}).`;
        setActionToast({ kind: 'err', text: errText });
        appendSessionAudit({
          id: `audit_err_${Date.now()}`,
          action: actionName,
          adminEmail: actorEmail,
          orgId,
          orgName: targetOrgName,
          summary: `Failed: ${errText}`,
          outcome: 'error',
          timestamp: new Date().toISOString(),
        });
      } else {
        setActionToast({ kind: 'ok', text: successMsg });
        appendSessionAudit({
          id: data.auditEvent?.id || `audit_ok_${Date.now()}`,
          action: data.auditEvent?.action || actionName,
          adminEmail: data.auditEvent?.adminEmail || actorEmail,
          orgId: data.auditEvent?.orgId || orgId,
          orgName: data.auditEvent?.orgName || targetOrgName,
          summary: data.auditEvent?.summary || successMsg,
          outcome: 'ok',
          timestamp: data.auditEvent?.timestamp || new Date().toISOString(),
        });
        setPendingConfirm(null);
        setManagingOrg(null);
        await fetchAll(searchQuery, planFilter);
      }
    } catch {
      const netErr =
        'Network error while applying admin action. Please check your connection and try again.';
      setActionToast({ kind: 'err', text: netErr });
      appendSessionAudit({
        id: `audit_net_${Date.now()}`,
        action: actionName,
        adminEmail: actorEmail,
        orgId,
        orgName: targetOrgName,
        summary: `Failed: ${netErr}`,
        outcome: 'error',
        timestamp: new Date().toISOString(),
      });
    } finally {
      setSavingAction(false);
    }
  };

  if (authStatus === 'loading') {
    return (
      <div className="min-h-screen bg-[var(--bg-canvas)] flex items-center justify-center text-xs text-slate-500 gap-2">
        <Loader2 className="w-4 h-4 animate-spin text-emerald-700" />
        <span>Loading Founder Operations Console...</span>
      </div>
    );
  }

  if (authStatus === 'unauth') {
    return (
      <div className="min-h-screen bg-[var(--bg-canvas)] flex items-center justify-center p-6">
        <div className="max-w-sm w-full bg-white border border-slate-200 rounded-2xl p-7 text-center space-y-4 shadow-sm">
          <Lock className="w-8 h-8 text-slate-800 mx-auto" />
          <h1 className="text-lg font-bold text-slate-900">Session Expired</h1>
          <p className="text-xs text-slate-600 leading-relaxed">
            Sign in with your verified Super Admin account to continue.
          </p>
          <Link
            href="/login?next=/admin"
            className="w-full py-2.5 px-4 bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-semibold rounded-xl inline-block"
          >
            Sign In
          </Link>
        </div>
      </div>
    );
  }

  if (authStatus === 'error') {
    return (
      <div className="min-h-screen bg-[var(--bg-canvas)] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-2xl p-7 text-center space-y-4 shadow-sm">
          <AlertTriangle className="w-8 h-8 text-amber-600 mx-auto" />
          <h1 className="text-lg font-bold text-slate-900">Unable to Load Console</h1>
          <p className="text-xs text-slate-600 leading-relaxed">
            {loadError || 'An unexpected error occurred while loading admin telemetry.'}
          </p>
          <div className="flex items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={() => {
                setAuthStatus('loading');
                setLoadError(null);
                void fetchAll(searchQuery, planFilter);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-[#047857] hover:bg-[#065F46] text-white text-xs font-semibold rounded-xl cursor-pointer transition-colors"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Retry</span>
            </button>
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 px-4 py-2.5 border border-slate-300 bg-white hover:bg-slate-50 text-slate-900 text-xs font-semibold rounded-xl transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back to App</span>
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (authStatus === 'forbidden' || !overview) {
    return (
      <div className="min-h-screen bg-[var(--bg-canvas)] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-2xl p-7 text-center space-y-4 shadow-sm">
          <ShieldAlert className="w-8 h-8 text-rose-600 mx-auto" />
          <h1 className="text-lg font-bold text-slate-900">Access Restricted</h1>
          <p className="text-xs text-slate-600 leading-relaxed">
            Unable to load admin telemetry for <strong>{adminEmail}</strong>.
          </p>
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-[#0F172A] text-white text-xs font-semibold rounded-xl"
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
    <div className="min-h-screen bg-[var(--bg-canvas)] text-slate-900 flex flex-col">
      {/* Executive Dark Slate Header */}
      <header className="bg-[#0F172A] text-white border-b border-slate-800 sticky top-0 z-20">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-300 hover:text-white shrink-0 transition-colors"
            >
              <ArrowLeft className="w-4 h-4" />
              <span className="hidden sm:inline">Workspace</span>
            </Link>
            <span className="text-slate-700">/</span>
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-emerald-500/15 border border-emerald-400/30 flex items-center justify-center shrink-0">
                <ShieldCheck className="w-4 h-4 text-emerald-400" />
              </div>
              <div className="min-w-0">
                <h1 className="text-sm font-bold tracking-tight text-white truncate">
                  Founder Ops Console
                </h1>
                <p className="text-[11px] text-slate-400 truncate font-mono">
                  {overview.adminEmail || adminEmail}
                </p>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={refreshing}
              onClick={() => void fetchAll(searchQuery, planFilter)}
              className="px-3.5 py-2 border border-slate-700 bg-slate-800/80 hover:bg-slate-800 text-white text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 transition-colors"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-emerald-400 ${refreshing ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
          </div>
        </div>

        {/* Section Tabs */}
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 border-t border-slate-800/80 flex items-center gap-1 overflow-x-auto scrollbar-none text-xs font-semibold">
          {(
            [
              { id: 'overview', label: 'Overview & Health', icon: Activity },
              { id: 'workspaces', label: `Workspaces (${kpis.totalWorkspaces})`, icon: Building2 },
              {
                id: 'activity',
                label:
                  sessionAuditLog.length > 0
                    ? `Activity & Audit (${sessionAuditLog.length})`
                    : 'Activity & Audit',
                icon: ClipboardList,
              },
              { id: 'billing', label: 'Billing Events', icon: CreditCard },
              { id: 'deliveries', label: 'Email & WhatsApp', icon: Mail },
              { id: 'users', label: 'Users & Invoices', icon: Users },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`px-3.5 py-3 border-b-2 inline-flex items-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer shrink-0 ${
                  active
                    ? 'border-emerald-400 text-white'
                    : 'border-transparent text-slate-400 hover:text-slate-200'
                }`}
              >
                <Icon className={`w-3.5 h-3.5 ${active ? 'text-emerald-400' : ''}`} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6">
        {actionToast && (
          <div
            role="status"
            className={`p-3.5 rounded-xl border text-xs flex items-center justify-between gap-3 ${
              actionToast.kind === 'ok'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
                : 'bg-rose-50 border-rose-200 text-rose-900'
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
              aria-label="Dismiss notification"
              className="text-slate-500 hover:text-slate-900 cursor-pointer p-1"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* TAB 1: OVERVIEW & SYSTEM HEALTH */}
        {tab === 'overview' && (
          <div className="space-y-6">
            {overviewError && (
              <InlineErrorBanner
                title="Unable to refresh admin overview"
                message={overviewError}
                onRetry={() => void fetchAll(searchQuery, planFilter)}
                retrying={refreshing}
              />
            )}

            {!overviewError && (workspacesError || activityError) && (
              <InlineErrorBanner
                title="Some telemetry panels failed to load"
                message={[workspacesError, activityError].filter(Boolean).join(' · ')}
                onRetry={() => void fetchAll(searchQuery, planFilter)}
                retrying={refreshing}
              />
            )}

            {/* Hero KPI Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-white border border-slate-200 border-l-4 border-l-emerald-600 rounded-2xl p-5 space-y-1.5 shadow-2xs">
                <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
                  <span>Estimated MRR</span>
                  <DollarSign className="w-4 h-4 text-emerald-700" />
                </div>
                <p className="text-2xl font-bold font-mono tabular-nums text-slate-900">
                  {formatUsdCents(kpis.estimatedMrrCents)}
                  <span className="text-xs font-sans font-normal text-slate-500">/mo</span>
                </p>
                <p className="text-[11px] text-slate-500 tabular-nums">
                  {kpis.planBreakdown.pro} Pro · {kpis.planBreakdown.business} Business ({kpis.totalPaidSeats} seats)
                </p>
              </div>

              <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-1.5 shadow-2xs">
                <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
                  <span>Registered Users</span>
                  <Users className="w-4 h-4 text-slate-500" />
                </div>
                <p className="text-2xl font-bold font-mono tabular-nums text-slate-900">
                  {kpis.totalUsers}
                </p>
                <p className="text-[11px] text-emerald-700 font-semibold tabular-nums">
                  +{kpis.newUsers7d} last 7d · +{kpis.newUsers30d} last 30d
                </p>
              </div>

              <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-1.5 shadow-2xs">
                <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
                  <span>Cloud Invoices</span>
                  <FileText className="w-4 h-4 text-slate-500" />
                </div>
                <p className="text-2xl font-bold font-mono tabular-nums text-slate-900">
                  {kpis.totalInvoices}
                </p>
                <p className="text-[11px] text-slate-500 tabular-nums">
                  +{kpis.invoices30d} last 30d · {kpis.totalClients} clients · {kpis.totalItems} items
                </p>
              </div>

              <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-1.5 shadow-2xs">
                <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
                  <span>Usage ({overview.month})</span>
                  <Sparkles className="w-4 h-4 text-emerald-700" />
                </div>
                <p className="text-2xl font-bold font-mono tabular-nums text-slate-900">
                  {kpis.pdfsThisMonth}{' '}
                  <span className="text-xs font-sans font-normal text-slate-500">PDFs</span>
                </p>
                <p className="text-[11px] text-slate-500 tabular-nums">
                  {kpis.emailsSentThisMonth} emails · {kpis.whatsappShares} WhatsApp · {kpis.linkShares} links
                </p>
              </div>
            </div>

            {/* Plan Breakdown Strip */}
            <section className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3.5 shadow-2xs">
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Workspace Plan Distribution
              </h2>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 text-xs">
                {[
                  { label: 'Free Accounts', value: kpis.planBreakdown.free, tone: 'text-slate-900' },
                  { label: '30-Day Pro Trial', value: kpis.planBreakdown.trialing, tone: 'text-emerald-700' },
                  { label: 'Paid Pro', value: kpis.planBreakdown.pro, tone: 'text-slate-900' },
                  { label: 'Paid Business', value: kpis.planBreakdown.business, tone: 'text-slate-900' },
                  {
                    label: 'Past Due (Grace)',
                    value: kpis.planBreakdown.pastDue,
                    tone: kpis.planBreakdown.pastDue > 0 ? 'text-amber-700' : 'text-slate-400',
                  },
                  {
                    label: 'Email Paused',
                    value: kpis.planBreakdown.emailPaused,
                    tone: kpis.planBreakdown.emailPaused > 0 ? 'text-rose-700' : 'text-slate-400',
                  },
                ].map((c) => (
                  <div
                    key={c.label}
                    className="p-3.5 bg-slate-50/80 border border-slate-200 rounded-xl"
                  >
                    <p className="text-[11px] font-semibold text-slate-500">{c.label}</p>
                    <p className={`text-xl font-bold font-mono tabular-nums mt-1 ${c.tone}`}>
                      {c.value}
                    </p>
                  </div>
                ))}
              </div>
            </section>

            {/* Live Infrastructure & Go-Live Readiness */}
            <section className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4 shadow-2xs">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Server className="w-4 h-4 text-emerald-700" />
                  <h2 className="text-xs font-bold uppercase tracking-wider text-slate-600">
                    Live Cloud Services &amp; Infrastructure Health
                  </h2>
                </div>
                <span className="text-[11px] text-slate-500">
                  Checked {formatShortDateTime(overview.generatedAt)}
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
                <div className="p-4 border border-slate-200 rounded-xl flex items-start justify-between gap-3 bg-slate-50/40">
                  <div className="space-y-1">
                    <p className="font-bold text-slate-900">Dodo Payments</p>
                    <p className="text-[11px] text-slate-600">
                      Catalog: {systemHealth.billing.catalogConfigured ? '6 Products Ready' : 'Missing'} · Webhook:{' '}
                      {systemHealth.billing.webhookConfigured ? 'Active' : 'Missing'}
                    </p>
                    <a
                      href="https://app.dodopayments.com"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 hover:underline pt-0.5"
                    >
                      <span>Open Dodo Dashboard</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                  <StatusPill
                    ok={systemHealth.billing.mode === 'live'}
                    warn={systemHealth.billing.mode === 'test'}
                    label={
                      systemHealth.billing.mode === 'live'
                        ? 'Live Mode'
                        : systemHealth.billing.mode === 'test'
                          ? 'Test Mode'
                          : 'Disabled'
                    }
                  />
                </div>

                <div className="p-4 border border-slate-200 rounded-xl flex items-start justify-between gap-3 bg-slate-50/40">
                  <div className="space-y-1">
                    <p className="font-bold text-slate-900">Clerk Authentication</p>
                    <p className="text-[11px] text-slate-600">
                      {systemHealth.clerk.mode === 'live'
                        ? 'Production Clerk instance active.'
                        : 'Clerk Development/Test instance active.'}
                    </p>
                    <a
                      href="https://vercel.com/workwebdesign/~/stores/integration/ir_lHNURR90JFJ3LNd2"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 hover:underline pt-0.5"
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

                <div className="p-4 border border-slate-200 rounded-xl flex items-start justify-between gap-3 bg-slate-50/40">
                  <div className="space-y-1">
                    <p className="font-bold text-slate-900">Resend Email &amp; Webhook</p>
                    <p className="text-[11px] text-slate-600">
                      Domain: {systemHealth.resend.domain} · Webhook:{' '}
                      {systemHealth.resend.webhookConfigured ? 'Verified' : 'Unset'}
                    </p>
                    <p className="text-[11px] text-slate-500 tabular-nums">
                      Delivered: {kpis.emailsDelivered} · Bounced/Spam: {kpis.emailsBouncedOrComplained}
                    </p>
                  </div>
                  <StatusPill
                    ok={systemHealth.resend.configured && systemHealth.resend.webhookConfigured}
                    warn={systemHealth.resend.configured && !systemHealth.resend.webhookConfigured}
                    label={systemHealth.resend.configured ? 'Ready' : 'Off'}
                  />
                </div>

                <div className="p-4 border border-slate-200 rounded-xl flex items-start justify-between gap-3 bg-slate-50/40">
                  <div className="space-y-1">
                    <p className="font-bold text-slate-900">Neon Postgres Database</p>
                    <p className="text-[11px] text-slate-600 tabular-nums">
                      {kpis.totalWorkspaces} workspaces · {kpis.totalInvoices} invoices stored
                    </p>
                  </div>
                  <StatusPill ok={systemHealth.database.connected} label="Connected" />
                </div>

                <div className="p-4 border border-slate-200 rounded-xl flex items-start justify-between gap-3 bg-slate-50/40">
                  <div className="space-y-1">
                    <p className="font-bold text-slate-900">Upstash Redis Quota</p>
                    <p className="text-[11px] text-slate-600">
                      Cross-browser guest rate &amp; quota store
                    </p>
                  </div>
                  <StatusPill
                    ok={systemHealth.redis.configured}
                    warn={!systemHealth.redis.configured}
                    label={systemHealth.redis.configured ? 'Connected' : 'In-Memory'}
                  />
                </div>

                <div className="p-4 border border-slate-200 rounded-xl flex items-start justify-between gap-3 bg-slate-50/40">
                  <div className="space-y-1">
                    <p className="font-bold text-slate-900">Private Logo Storage</p>
                    <p className="text-[11px] text-slate-600">{systemHealth.storage.provider}</p>
                    <a
                      href="https://vercel.com/workwebdesign/free-invoice-generator/settings/environment-variables"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 hover:underline pt-0.5"
                    >
                      <span>Vercel Env Settings</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                  <StatusPill ok={systemHealth.storage.configured} label="Connected" />
                </div>
              </div>
            </section>

            {sessionAuditLog.length > 0 && (
              <section className="bg-white border border-slate-200 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-2xs text-xs">
                <div className="flex items-start gap-2.5 min-w-0">
                  <Terminal className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <p className="font-bold text-slate-900">
                      {sessionAuditLog.length} admin action{sessionAuditLog.length === 1 ? '' : 's'} recorded this session
                    </p>
                    <p className="text-[11px] text-slate-500 truncate">
                      Latest: {sessionAuditLog[0].orgName} — {sessionAuditLog[0].summary}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setTab('activity')}
                  className="px-3 py-1.5 border border-slate-300 bg-white hover:bg-slate-50 text-slate-900 font-semibold rounded-xl shrink-0 cursor-pointer"
                >
                  Open Audit Log
                </button>
              </section>
            )}
          </div>
        )}

        {/* TAB 2: WORKSPACES & CUSTOMERS */}
        {tab === 'workspaces' && (
          <div className="space-y-4">
            {workspacesError && (
              <InlineErrorBanner
                title="Unable to load workspaces"
                message={workspacesError}
                onRetry={() => void reloadWorkspaces(searchQuery, planFilter)}
                retrying={refreshing}
              />
            )}

            <div className="bg-white border border-slate-200 rounded-2xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-3 shadow-2xs">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void reloadWorkspaces(searchQuery, planFilter);
                }}
                className="relative flex-1 max-w-md"
              >
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search email, name, workspace, or cus_..."
                  className="w-full pl-9 pr-3 py-2 text-xs border border-slate-300 rounded-xl focus:outline-none focus:border-emerald-700"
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
                    className={`px-3 py-1.5 rounded-lg font-semibold border cursor-pointer transition-colors ${
                      planFilter === f.id
                        ? 'bg-[#0F172A] text-white border-[#0F172A]'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Mobile Cards (< md) */}
            <div className="md:hidden space-y-3">
              {workspaces.length === 0 ? (
                <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center text-xs text-slate-500">
                  {workspacesError
                    ? 'Workspaces could not be loaded. Use Retry above to fetch the latest list.'
                    : 'No workspaces match the current filter.'}
                </div>
              ) : (
                workspaces.map((ws) => (
                  <div
                    key={ws.id}
                    className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3 text-xs shadow-2xs"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-bold text-slate-900 truncate">{ws.name}</p>
                        <p className="text-[11px] text-slate-500 truncate">{ws.ownerEmail}</p>
                      </div>
                      <span className="px-2.5 py-0.5 text-[11px] font-semibold capitalize rounded-full bg-slate-100 text-slate-800 border border-slate-200 shrink-0">
                        {ws.isTrial ? `Pro Trial (${ws.trialDaysLeft}d)` : ws.effectivePlan}
                      </span>
                    </div>
                    <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-100 text-[11px] text-slate-600 tabular-nums">
                      <div>
                        <span className="block text-slate-400">Seats</span>
                        <span className="font-mono font-semibold text-slate-900">
                          {ws.activeMembers}/{ws.seatsPurchased}
                        </span>
                      </div>
                      <div>
                        <span className="block text-slate-400">Records</span>
                        <span className="font-mono font-semibold text-slate-900">
                          {ws.counts.invoices}/{ws.counts.clients}/{ws.counts.items}
                        </span>
                      </div>
                      <div className="text-right">
                        <span className="block text-slate-400">MRR</span>
                        <span className="font-mono font-bold text-slate-900">
                          {ws.estimatedMrrCents > 0 ? formatUsdCents(ws.estimatedMrrCents) : '—'}
                        </span>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => openManageModal(ws)}
                      className="w-full py-2 border border-slate-300 bg-white hover:bg-slate-50 text-slate-900 font-semibold rounded-xl inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Sliders className="w-3.5 h-3.5" />
                      <span>Manage Workspace</span>
                    </button>
                  </div>
                ))
              )}
            </div>

            {/* Desktop Ledger Table (md+) */}
            <div className="hidden md:block bg-white border border-slate-200 rounded-2xl overflow-x-auto shadow-2xs">
              <table className="w-full text-left border-collapse min-w-[820px] text-xs">
                <thead>
                  <tr className="bg-slate-50/80 border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    <th className="py-3.5 px-4">Workspace &amp; Owner</th>
                    <th className="py-3.5 px-4">Plan &amp; Status</th>
                    <th className="py-3.5 px-4">Seats</th>
                    <th className="py-3.5 px-4">Usage (Inv / Cli / Itm)</th>
                    <th className="py-3.5 px-4">This Month</th>
                    <th className="py-3.5 px-4 text-right">MRR</th>
                    <th className="py-3.5 px-4 text-right">Support Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {workspaces.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-10 text-center text-slate-500">
                        {workspacesError
                          ? 'Workspaces could not be loaded. Use Retry above to fetch the latest list.'
                          : 'No workspaces match the current filter.'}
                      </td>
                    </tr>
                  ) : (
                    workspaces.map((ws) => (
                      <tr key={ws.id} className="hover:bg-slate-50/70 transition-colors">
                        <td className="py-3.5 px-4">
                          <p className="font-bold text-slate-900">{ws.name}</p>
                          <p className="text-[11px] text-slate-500">{ws.ownerEmail}</p>
                          <p className="text-[10px] text-slate-400">
                            Joined {new Date(ws.createdAt).toLocaleDateString()}
                          </p>
                        </td>
                        <td className="py-3.5 px-4 space-y-1">
                          <div className="flex flex-wrap items-center gap-1">
                            <span className="px-2.5 py-0.5 text-[11px] font-semibold capitalize rounded-full bg-slate-100 text-slate-800 border border-slate-200">
                              {ws.isTrial ? `Pro Trial (${ws.trialDaysLeft}d)` : ws.effectivePlan}
                            </span>
                            {ws.subscriptionStatus === 'past_due' && (
                              <StatusPill warn label="Past Due" />
                            )}
                            {ws.emailSendingPaused && <StatusPill label="Email Paused" />}
                          </div>
                          {ws.billingCustomerId && (
                            <p className="text-[10px] font-mono text-slate-400">
                              {ws.billingCustomerId}
                            </p>
                          )}
                        </td>
                        <td className="py-3.5 px-4 font-mono tabular-nums">
                          {ws.activeMembers} / {ws.seatsPurchased}
                        </td>
                        <td className="py-3.5 px-4 font-mono tabular-nums text-slate-700">
                          {ws.counts.invoices} / {ws.counts.clients} / {ws.counts.items}
                        </td>
                        <td className="py-3.5 px-4 font-mono tabular-nums text-slate-700">
                          {ws.counts.pdfsThisMonth} PDF · {ws.counts.emailsThisMonth} Email
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono tabular-nums font-bold text-slate-900">
                          {ws.estimatedMrrCents > 0 ? formatUsdCents(ws.estimatedMrrCents) : '—'}
                        </td>
                        <td className="py-3.5 px-4 text-right">
                          <button
                            type="button"
                            onClick={() => openManageModal(ws)}
                            className="px-3 py-1.5 border border-slate-300 bg-white hover:bg-slate-50 text-slate-900 font-semibold rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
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

        {/* TAB 3: ACTIVITY FEED & SESSION AUDIT LOG */}
        {tab === 'activity' && (
          <div className="space-y-6">
            {activityError && (
              <InlineErrorBanner
                title="Unable to load recent platform activity"
                message={activityError}
                onRetry={() => void reloadActivity()}
                retrying={retryingActivity || refreshing}
              />
            )}

            {/* Session Admin Audit Log Panel */}
            <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-2xs">
              <div className="px-5 py-4 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Terminal className="w-4 h-4 text-emerald-700 shrink-0" />
                  <h2 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                    Session Admin Audit Log ({sessionAuditLog.length})
                  </h2>
                </div>
                {sessionAuditLog.length > 0 && (
                  <button
                    type="button"
                    onClick={clearSessionAudit}
                    className="text-[11px] font-semibold text-slate-500 hover:text-slate-900 cursor-pointer self-start sm:self-auto"
                  >
                    Clear session view
                  </button>
                )}
              </div>

              <div className="px-5 py-3 bg-slate-50/80 border-b border-slate-100 text-[11px] text-slate-600 leading-relaxed flex items-start gap-2">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-700 shrink-0 mt-0.5" />
                <p>
                  <strong>Durable audit persistence:</strong>{' '}
                  {activity?.auditLogInfo?.description ||
                    'All founder console mutations (plan changes, email pauses, and quota resets) are persisted to Vercel server logs as structured [admin-audit] JSON entries.'}{' '}
                  This panel mirrors actions executed during your active browser session.
                </p>
              </div>

              {sessionAuditLog.length === 0 ? (
                <div className="px-5 py-8 text-center text-xs text-slate-500">
                  No admin actions have been run in this browser session yet. Support actions taken
                  from <strong>Workspaces → Manage</strong> appear here immediately and are written
                  to Vercel server logs.
                </div>
              ) : (
                <div className="divide-y divide-slate-100 text-xs">
                  {sessionAuditLog.map((entry) => (
                    <div
                      key={entry.id}
                      className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-[11px] font-bold text-slate-900 bg-slate-100 border border-slate-200 px-2 py-0.5 rounded-md">
                            {entry.action}
                          </span>
                          <span className="font-bold text-slate-900 truncate">{entry.orgName}</span>
                          <StatusPill
                            ok={entry.outcome === 'ok'}
                            label={entry.outcome === 'ok' ? 'Logged' : 'Failed'}
                          />
                        </div>
                        <p className="text-[11px] text-slate-600">{entry.summary}</p>
                        <p className="text-[10px] font-mono text-slate-400">
                          Actor: {entry.adminEmail} · Org: {entry.orgId}
                        </p>
                      </div>
                      <span className="text-[11px] text-slate-500 tabular-nums shrink-0">
                        {formatShortDateTime(entry.timestamp)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Unified Recent Platform Activity */}
            <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-2xs">
              <div className="px-5 py-4 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <Activity className="w-4 h-4 text-emerald-700 shrink-0" />
                  <h2 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                    Recent Platform Activity
                  </h2>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                  {(
                    [
                      { id: 'all', label: 'All' },
                      { id: 'signup', label: 'Signups' },
                      { id: 'upgrade', label: 'Upgrades' },
                      { id: 'delivery', label: 'Deliveries' },
                      { id: 'pause', label: 'Pauses' },
                    ] as const
                  ).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setActivityFilter(f.id)}
                      className={`px-2.5 py-1 rounded-lg font-semibold border cursor-pointer transition-colors ${
                        activityFilter === f.id
                          ? 'bg-[#0F172A] text-white border-[#0F172A]'
                          : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>

              {!activity ? (
                <div className="px-5 py-10 text-center text-xs text-slate-500">
                  {activityError ? (
                    'Activity data is temporarily unavailable. Click Retry above.'
                  ) : (
                    <span className="inline-flex items-center gap-2">
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-700" />
                      <span>Loading recent activity...</span>
                    </span>
                  )}
                </div>
              ) : (
                (() => {
                  const feed = (activity.recentActivity ?? []).filter(
                    (ev) => activityFilter === 'all' || ev.kind === activityFilter
                  );
                  if (feed.length === 0) {
                    return (
                      <div className="px-5 py-10 text-center text-xs text-slate-500">
                        No recent events recorded for this filter yet.
                      </div>
                    );
                  }
                  return (
                    <div className="divide-y divide-slate-100 text-xs">
                      {feed.map((ev) => (
                        <div
                          key={ev.id}
                          className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 hover:bg-slate-50/70 transition-colors"
                        >
                          <div className="min-w-0 space-y-0.5">
                            <div className="flex flex-wrap items-center gap-2">
                              <StatusPill
                                ok={ev.status === 'ok'}
                                warn={ev.status === 'warn'}
                                label={ev.kind}
                              />
                              <span className="font-bold text-slate-900">{ev.title}</span>
                              <span className="text-[11px] text-slate-500 truncate">
                                · {ev.organizationName}
                              </span>
                            </div>
                            <p className="text-[11px] text-slate-600 truncate">{ev.detail}</p>
                          </div>
                          <span className="text-[11px] text-slate-500 tabular-nums shrink-0">
                            {formatShortDateTime(ev.timestamp)}
                          </span>
                        </div>
                      ))}
                    </div>
                  );
                })()
              )}
            </section>
          </div>
        )}

        {/* TAB 4: BILLING EVENTS */}
        {tab === 'billing' && (
          <div className="space-y-4">
            {activityError && (
              <InlineErrorBanner
                title="Unable to load billing events"
                message={activityError}
                onRetry={() => void reloadActivity()}
                retrying={retryingActivity || refreshing}
              />
            )}
            {!activity ? (
              <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center text-xs text-slate-500">
                {activityError ? (
                  'Billing events could not be loaded. Click Retry above.'
                ) : (
                  <span className="inline-flex items-center gap-2">
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-700" />
                    <span>Loading billing events...</span>
                  </span>
                )}
              </div>
            ) : (
          <div className="bg-white border border-slate-200 rounded-2xl overflow-x-auto shadow-2xs">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-600">
                Recent Dodo Payments Webhook Events ({activity.billingEvents.length})
              </h2>
            </div>
            <table className="w-full text-left border-collapse min-w-[680px] text-xs">
              <thead>
                <tr className="bg-slate-50/80 border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  <th className="py-3.5 px-4">Event Type</th>
                  <th className="py-3.5 px-4">Workspace</th>
                  <th className="py-3.5 px-4">Event ID</th>
                  <th className="py-3.5 px-4 text-right">Processed At</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {activity.billingEvents.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-10 text-center text-slate-500">
                      No billing webhook events recorded yet. Complete a Dodo Payments test checkout on /pricing to see events appear here live.
                    </td>
                  </tr>
                ) : (
                  activity.billingEvents.map((ev) => (
                    <tr key={ev.id} className="hover:bg-slate-50/70">
                      <td className="py-3.5 px-4 font-mono font-semibold text-slate-900">
                        {ev.type}
                      </td>
                      <td className="py-3.5 px-4 text-slate-700">{ev.organizationName}</td>
                      <td className="py-3.5 px-4 font-mono text-[11px] text-slate-500">{ev.id}</td>
                      <td className="py-3.5 px-4 text-right text-slate-500 tabular-nums">
                        {formatShortDateTime(ev.processedAt)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
            )}
          </div>
        )}

        {/* TAB 5: EMAIL & WHATSAPP DELIVERIES */}
        {tab === 'deliveries' && (
          <div className="space-y-4">
            {activityError && (
              <InlineErrorBanner
                title="Unable to load delivery logs"
                message={activityError}
                onRetry={() => void reloadActivity()}
                retrying={retryingActivity || refreshing}
              />
            )}
            {!activity ? (
              <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center text-xs text-slate-500">
                {activityError ? (
                  'Delivery logs could not be loaded. Click Retry above.'
                ) : (
                  <span className="inline-flex items-center gap-2">
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-700" />
                    <span>Loading delivery logs...</span>
                  </span>
                )}
              </div>
            ) : (
          <div className="bg-white border border-slate-200 rounded-2xl overflow-x-auto shadow-2xs">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-600">
                Recent Invoice Deliveries &amp; Abuse Monitor ({activity.deliveries.length})
              </h2>
            </div>
            <table className="w-full text-left border-collapse min-w-[740px] text-xs">
              <thead>
                <tr className="bg-slate-50/80 border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  <th className="py-3.5 px-4">Channel</th>
                  <th className="py-3.5 px-4">Workspace &amp; Invoice</th>
                  <th className="py-3.5 px-4">Recipient</th>
                  <th className="py-3.5 px-4">Status</th>
                  <th className="py-3.5 px-4 text-right">Sent At</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {activity.deliveries.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-10 text-center text-slate-500">
                      No invoice emails or WhatsApp shares recorded yet.
                    </td>
                  </tr>
                ) : (
                  activity.deliveries.map((d) => (
                    <tr key={d.id} className="hover:bg-slate-50/70">
                      <td className="py-3.5 px-4">
                        <span className="inline-flex items-center gap-1.5 font-semibold capitalize text-slate-800">
                          {d.channel === 'email' ? (
                            <Mail className="w-3.5 h-3.5 text-slate-500" />
                          ) : d.channel === 'whatsapp' ? (
                            <MessageCircle className="w-3.5 h-3.5 text-emerald-600" />
                          ) : (
                            <Database className="w-3.5 h-3.5 text-slate-500" />
                          )}
                          <span>{d.channel}</span>
                        </span>
                      </td>
                      <td className="py-3.5 px-4">
                        <span className="font-bold text-slate-900">{d.organizationName}</span>
                        <span className="block text-[11px] font-mono text-slate-500">
                          #{d.invoiceNumber}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-slate-700">
                        <span>{d.recipient}</span>
                        {d.errorMessage && (
                          <span className="block text-[11px] text-rose-700">{d.errorMessage}</span>
                        )}
                      </td>
                      <td className="py-3.5 px-4">
                        <StatusPill
                          ok={d.status === 'delivered' || d.status === 'opened' || d.status === 'sent'}
                          warn={d.status === 'failed'}
                          label={d.status}
                        />
                      </td>
                      <td className="py-3.5 px-4 text-right text-slate-500 tabular-nums">
                        {formatShortDateTime(d.createdAt)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
            )}
          </div>
        )}

        {/* TAB 6: RECENT USERS & INVOICES */}
        {tab === 'users' && (
          <div className="space-y-4">
            {activityError && (
              <InlineErrorBanner
                title="Unable to load recent users & invoices"
                message={activityError}
                onRetry={() => void reloadActivity()}
                retrying={retryingActivity || refreshing}
              />
            )}
            {!activity ? (
              <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center text-xs text-slate-500">
                {activityError ? (
                  'User & invoice telemetry could not be loaded. Click Retry above.'
                ) : (
                  <span className="inline-flex items-center gap-2">
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-700" />
                    <span>Loading users &amp; invoices...</span>
                  </span>
                )}
              </div>
            ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-2xs">
              <div className="px-5 py-4 border-b border-slate-100">
                <h2 className="text-xs font-bold uppercase tracking-wider text-slate-600">
                  Recent Registered Accounts ({activity.recentUsers.length})
                </h2>
              </div>
              <div className="divide-y divide-slate-100 text-xs">
                {activity.recentUsers.length === 0 ? (
                  <p className="p-6 text-center text-slate-500">No users registered yet.</p>
                ) : (
                  activity.recentUsers.map((u) => (
                    <div key={u.id} className="px-5 py-3.5 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-bold text-slate-900 truncate">{u.name || u.email}</p>
                        <p className="text-[11px] text-slate-500 truncate">{u.email}</p>
                      </div>
                      <div className="text-right shrink-0 space-y-1">
                        <div className="flex items-center justify-end gap-1">
                          {u.clerkLinked && <StatusPill ok label="Clerk" />}
                          {u.trialClaimed && <StatusPill warn label="Trial Used" />}
                        </div>
                        <p className="text-[10px] text-slate-400 tabular-nums">
                          {formatShortDateTime(u.createdAt)}
                        </p>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-2xs">
              <div className="px-5 py-4 border-b border-slate-100">
                <h2 className="text-xs font-bold uppercase tracking-wider text-slate-600">
                  Recent Cloud Invoices ({activity.recentInvoices.length})
                </h2>
              </div>
              <div className="divide-y divide-slate-100 text-xs">
                {activity.recentInvoices.length === 0 ? (
                  <p className="p-6 text-center text-slate-500">No cloud invoices created yet.</p>
                ) : (
                  activity.recentInvoices.map((inv) => (
                    <div key={inv.id} className="px-5 py-3.5 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-bold text-slate-900 truncate">
                          <span className="font-mono">#{inv.invoiceNumber}</span>{' '}
                          <span className="font-normal text-slate-500">· {inv.organizationName}</span>
                        </p>
                        <p className="text-[11px] text-slate-500 tabular-nums">
                          {formatShortDateTime(inv.createdAt)}
                          {inv.lastViewedAt ? ' · Viewed by client' : ''}
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="font-mono tabular-nums font-bold text-slate-900">
                          {formatCurrency(inv.grandTotal, inv.currencyCode, inv.currencySymbol)}
                        </p>
                        <span className="text-[10px] uppercase font-semibold text-slate-500">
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
          </div>
        )}
      </main>

      {/* Founder Support Action Modal */}
      {managingOrg && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setManagingOrg(null);
          }}
        >
          <div className="bg-white border border-slate-200 rounded-2xl shadow-2xl max-w-md w-full overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50/60">
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-slate-900 truncate">{managingOrg.name}</h3>
                <p className="text-[11px] text-slate-500 truncate">{managingOrg.ownerEmail}</p>
              </div>
              <button
                type="button"
                onClick={() => setManagingOrg(null)}
                aria-label="Close modal"
                className="p-1.5 text-slate-400 hover:text-slate-900 rounded-lg hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-5 text-xs">
              {/* Comp / Override Plan */}
              <div className="space-y-3">
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  1. Comp / Change Plan
                </p>
                <div className="grid grid-cols-3 gap-2">
                  {(['free', 'pro', 'business'] as const).map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => setEditPlan(p)}
                      className={`py-2 px-3 rounded-xl font-semibold capitalize border cursor-pointer transition-colors ${
                        editPlan === p
                          ? 'bg-[#0F172A] text-white border-[#0F172A]'
                          : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      {p}
                    </button>
                  ))}
                </div>

                {editPlan === 'business' && (
                  <div className="flex items-center justify-between gap-3">
                    <label htmlFor="admin-edit-seats" className="text-slate-700 font-semibold">
                      Team Seats (min {Math.max(3, managingOrg.activeMembers)})
                    </label>
                    <input
                      id="admin-edit-seats"
                      type="number"
                      min={Math.max(3, managingOrg.activeMembers)}
                      max={100}
                      value={editSeats}
                      onChange={(e) =>
                        setEditSeats(
                          Math.max(3, managingOrg.activeMembers, Number(e.target.value) || 3)
                        )
                      }
                      className="w-24 px-2.5 py-1.5 border border-slate-300 rounded-lg font-mono tabular-nums text-right"
                    />
                  </div>
                )}

                {editPlan !== 'free' && (
                  <div className="flex items-center justify-between gap-3">
                    <label htmlFor="admin-edit-trial" className="text-slate-700 font-semibold">
                      Trial Days (0 = Permanent Comp)
                    </label>
                    <input
                      id="admin-edit-trial"
                      type="number"
                      min={0}
                      max={365}
                      value={editTrialDays}
                      onChange={(e) => setEditTrialDays(Math.max(0, Number(e.target.value) || 0))}
                      className="w-24 px-2.5 py-1.5 border border-slate-300 rounded-lg font-mono tabular-nums text-right"
                    />
                  </div>
                )}

                {managingOrg.hasActiveSubscription && (
                  <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-950 space-y-2">
                    <p className="text-[11px] leading-relaxed">
                      <strong>Active Subscription Detected:</strong> Changing the plan here
                      does not automatically cancel billing in Dodo Payments. Cancel or update their
                      subscription in Dodo Payments Dashboard too so future renewal webhooks do not
                      overwrite this change.
                    </p>
                    {editPlan === 'free' && (
                      <label className="flex items-center gap-2 text-[11px] font-semibold cursor-pointer">
                        <input
                          type="checkbox"
                          checked={clearBillingSub}
                          onChange={(e) => setClearBillingSub(e.target.checked)}
                          className="rounded border-amber-400 text-amber-800"
                        />
                        <span>Detach stored Dodo Payments subscription link from this workspace</span>
                      </label>
                    )}
                  </div>
                )}

                <button
                  type="button"
                  disabled={savingAction}
                  onClick={() =>
                    setPendingConfirm({
                      title: `Change ${managingOrg.name} to ${editPlan.toUpperCase()}?`,
                      description: `Workspace "${managingOrg.name}" (${managingOrg.ownerEmail}) will be updated from ${managingOrg.plan.toUpperCase()} to ${editPlan.toUpperCase()}${
                        editPlan === 'business' ? ` (${editSeats} seats)` : ''
                      }${editTrialDays > 0 && editPlan !== 'free' ? ` for ${editTrialDays} trial days` : ''}.`,
                      warning: managingOrg.hasActiveSubscription
                        ? 'This workspace has an active Dodo Payments subscription. Remember to reconcile it in Dodo Payments Dashboard.'
                        : undefined,
                      confirmLabel: 'Confirm Plan Change',
                      tone: 'emerald',
                      payload: {
                        action: 'set_plan',
                        plan: editPlan,
                        ...(editPlan === 'business' ? { seatsPurchased: editSeats } : {}),
                        ...(editTrialDays > 0 && editPlan !== 'free'
                          ? { trialDays: editTrialDays }
                          : {}),
                        ...(editPlan === 'free' && clearBillingSub
                          ? { clearBillingSubscription: true }
                          : {}),
                      },
                      successMsg: `Updated ${managingOrg.name} to ${editPlan.toUpperCase()}${
                        editTrialDays > 0 && editPlan !== 'free' ? ` (${editTrialDays}-day trial)` : ''
                      }.`,
                    })
                  }
                  className="w-full py-2.5 px-4 bg-[#047857] hover:bg-[#065F46] text-white font-semibold rounded-xl cursor-pointer disabled:opacity-50 transition-colors"
                >
                  Apply Plan Change
                </button>
              </div>

              {/* Support Quick Actions */}
              <div className="pt-4 border-t border-slate-100 space-y-2.5">
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  2. Support &amp; Safety Controls
                </p>

                {!managingOrg.emailSendingPaused && (
                  <div className="space-y-1">
                    <label
                      htmlFor="admin-pause-reason"
                      className="block text-[11px] font-semibold text-slate-600"
                    >
                      Customer-Visible Pause Message (if pausing email sending)
                    </label>
                    <input
                      id="admin-pause-reason"
                      type="text"
                      maxLength={300}
                      value={pauseReason}
                      onChange={(e) => setPauseReason(e.target.value)}
                      placeholder="Email sending has been temporarily paused by Free Invoice Support..."
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:border-slate-900"
                    />
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={savingAction}
                    onClick={() => {
                      const nextPaused = !managingOrg.emailSendingPaused;
                      setPendingConfirm({
                        title: nextPaused
                          ? `Pause email sending for ${managingOrg.name}?`
                          : `Resume email sending for ${managingOrg.name}?`,
                        description: nextPaused
                          ? `Users in "${managingOrg.name}" (${managingOrg.ownerEmail}) will be blocked from emailing invoices and shown: "${pauseReason.trim() || 'Email sending has been temporarily paused by Free Invoice Support. Please contact support@freeinvoice.live.'}"`
                          : `Users in "${managingOrg.name}" (${managingOrg.ownerEmail}) will be able to send invoice emails again immediately.`,
                        confirmLabel: nextPaused ? 'Confirm Pause Emailing' : 'Confirm Resume Emailing',
                        tone: nextPaused ? 'rose' : 'emerald',
                        payload: {
                          action: 'set_email_pause',
                          paused: nextPaused,
                          ...(nextPaused && pauseReason.trim() ? { reason: pauseReason.trim() } : {}),
                        },
                        successMsg: nextPaused
                          ? `Paused email sending for ${managingOrg.name}.`
                          : `Resumed email sending for ${managingOrg.name}.`,
                      });
                    }}
                    className={`py-2 px-3 rounded-xl font-semibold border inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 ${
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
                      setPendingConfirm({
                        title: `Reset monthly PDF counter for ${managingOrg.name}?`,
                        description: `This will reset this month's PDF export count for "${managingOrg.name}" (${managingOrg.ownerEmail}) from ${managingOrg.counts.pdfsThisMonth} back to 0.`,
                        confirmLabel: 'Confirm Quota Reset',
                        tone: 'slate',
                        payload: { action: 'reset_monthly_quota' },
                        successMsg: `Reset monthly PDF counter for ${managingOrg.name} to 0.`,
                      })
                    }
                    className="py-2 px-3 rounded-xl font-semibold border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Reset PDF Quota</span>
                  </button>
                </div>
              </div>

              {/* Explicit Confirmation Step Before Sensitive Action Executes */}
              {pendingConfirm && (
                <div
                  role="alertdialog"
                  aria-label={pendingConfirm.title}
                  className="p-4 rounded-xl border-2 border-slate-900 bg-slate-50 space-y-3"
                >
                  <p className="text-xs font-bold text-slate-900">{pendingConfirm.title}</p>
                  <p className="text-[11px] text-slate-700 leading-relaxed">
                    {pendingConfirm.description}
                  </p>
                  {pendingConfirm.warning && (
                    <p className="text-[11px] font-semibold text-amber-900 bg-amber-100/80 border border-amber-200 rounded-lg px-2.5 py-1.5">
                      {pendingConfirm.warning}
                    </p>
                  )}
                  <div className="flex items-center justify-end gap-2 pt-1">
                    <button
                      type="button"
                      disabled={savingAction}
                      onClick={() => setPendingConfirm(null)}
                      className="px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded-lg cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={savingAction}
                      onClick={() =>
                        void runWorkspaceAction(
                          managingOrg.id,
                          pendingConfirm.payload,
                          pendingConfirm.successMsg
                        )
                      }
                      className={`px-3.5 py-1.5 text-xs font-semibold text-white rounded-lg cursor-pointer disabled:opacity-50 ${
                        pendingConfirm.tone === 'rose'
                          ? 'bg-rose-600 hover:bg-rose-700'
                          : pendingConfirm.tone === 'emerald'
                            ? 'bg-[#047857] hover:bg-[#065F46]'
                            : 'bg-[#0F172A] hover:bg-slate-800'
                      }`}
                    >
                      {savingAction ? 'Applying...' : pendingConfirm.confirmLabel}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
