'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  Building2,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Clock,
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
  Webhook,
  X,
} from 'lucide-react';
import { formatUsdCents } from '../../lib/billing/plans';
import { formatCurrency } from '../../lib/calculations';
import { useDialogA11y } from '../../hooks/useDialogA11y';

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
      mode: 'live' | 'test' | 'misconfigured' | 'disabled';
      catalogConfigured: boolean;
      webhookConfigured: boolean;
    };
    database: { connected: boolean };
    redis: { configured: boolean };
    resend: { configured: boolean; webhookConfigured: boolean; domain: string };
    storage: { configured: boolean; provider: string };
    turnstile?: {
      configured: boolean;
      siteKeyConfigured: boolean;
      hostnamesConfigured: boolean;
    };
    stripeConnect?: {
      configured: boolean;
      secretKeyConfigured: boolean;
      webhookConfigured: boolean;
      mode: 'live' | 'test' | 'disabled';
    };
    arCron?: {
      configured: boolean;
      schedule: string;
    };
    autopilot?: {
      llmConfigured: boolean;
      qstashConfigured: boolean;
      killSwitchesActive: string[];
    };
    productionReadiness?: {
      ready: boolean;
      missing: string[];
      warnings: string[];
    };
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

interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPrevPage: boolean;
}

interface UnifiedActivityEvent {
  id: string;
  kind: 'signup' | 'upgrade' | 'delivery' | 'pause' | 'webhook';
  title: string;
  detail: string;
  organizationName: string;
  status: 'ok' | 'warn' | 'error';
  timestamp: string;
}

interface AdminAuditLogEntry {
  id: string;
  organizationId: string | null;
  organizationName: string;
  actorUserId: string | null;
  actorEmail: string | null;
  actorName: string | null;
  actorType: 'admin' | 'user' | 'system' | 'webhook';
  actorRole: string;
  action: string;
  entityType: string;
  entityId: string;
  diffJson: Record<string, unknown> | null;
  requestId: string | null;
  createdAt: string;
}

interface AdminWebhookEventRow {
  id: string;
  provider: string;
  providerEventId: string;
  eventType: string;
  organizationId: string | null;
  organizationName: string;
  status: 'received' | 'processed' | 'ignored_dup' | 'ignored_stale' | 'failed';
  signatureValid: boolean;
  attempts: number;
  lastError: string | null;
  receivedAt: string;
  processedAt: string | null;
  eventTimestamp: string | null;
  summary: Record<string, unknown> | null;
}

interface ActivityResponse {
  webhookEvents?: AdminWebhookEventRow[];
  webhookSummary?: {
    total: number;
    failed: number;
    byProvider: {
      dodo: number;
      resend: number;
      stripe_connect: number;
    };
  };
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
type ActivityKindFilter = 'all' | 'signup' | 'upgrade' | 'delivery' | 'pause' | 'webhook';
type AuditActorFilter = 'admin' | 'all' | 'user' | 'webhook' | 'system';
type WebhookFilter = 'all' | 'failed' | 'dodo' | 'resend' | 'stripe_connect';

const WORKSPACES_PAGE_SIZE = 25;
const AUDIT_LOGS_PAGE_SIZE = 25;

interface TelemetryFetchResult {
  authRedirect?: 'unauth' | 'forbidden';
  overview?: OverviewResponse;
  overviewError?: string;
  workspaces?: AdminWorkspaceRow[];
  workspacesPagination?: PaginationMeta;
  workspacesError?: string | null;
  activity?: ActivityResponse;
  activityError?: string | null;
  auditLogs?: AdminAuditLogEntry[];
  auditPagination?: PaginationMeta;
  auditLogsError?: string | null;
}

async function fetchTelemetrySnapshot(
  q = '',
  filter = 'all',
  wsPage = 1,
  auditActorType: AuditActorFilter = 'admin',
  auditPage = 1,
  auditQuery = ''
): Promise<TelemetryFetchResult> {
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
    auditLogsError: null,
  };

  const auditParams = new URLSearchParams({
    actorType: auditActorType,
    page: String(auditPage),
    limit: String(AUDIT_LOGS_PAGE_SIZE),
  });
  if (auditQuery.trim()) {
    auditParams.set('q', auditQuery.trim());
  }

  const [wsSettled, actSettled, auditSettled] = await Promise.allSettled([
    fetch(
      `/api/admin/workspaces?q=${encodeURIComponent(q)}&filter=${encodeURIComponent(filter)}&page=${wsPage}&limit=${WORKSPACES_PAGE_SIZE}`,
      { cache: 'no-store', credentials: 'same-origin' }
    ),
    fetch('/api/admin/activity', { cache: 'no-store', credentials: 'same-origin' }),
    fetch(`/api/admin/audit-logs?${auditParams.toString()}`, {
      cache: 'no-store',
      credentials: 'same-origin',
    }),
  ]);

  if (wsSettled.status === 'fulfilled') {
    const wsRes = wsSettled.value;
    if (wsRes.status === 401) return { authRedirect: 'unauth' };
    if (wsRes.status === 403) return { authRedirect: 'forbidden' };
    if (wsRes.ok) {
      const wsJson = (await wsRes.json()) as {
        workspaces: AdminWorkspaceRow[];
        total: number;
        pagination?: PaginationMeta;
      };
      result.workspaces = wsJson.workspaces;
      result.workspacesPagination = wsJson.pagination ?? {
        page: wsPage,
        limit: WORKSPACES_PAGE_SIZE,
        total: wsJson.total ?? wsJson.workspaces.length,
        totalPages: Math.max(1, Math.ceil((wsJson.total ?? wsJson.workspaces.length) / WORKSPACES_PAGE_SIZE)),
        hasNextPage: false,
        hasPrevPage: wsPage > 1,
      };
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

  if (auditSettled.status === 'fulfilled') {
    const auditRes = auditSettled.value;
    if (auditRes.status === 401) return { authRedirect: 'unauth' };
    if (auditRes.status === 403) return { authRedirect: 'forbidden' };
    if (auditRes.ok) {
      const auditJson = (await auditRes.json()) as {
        auditLogs: AdminAuditLogEntry[];
        total: number;
        pagination?: PaginationMeta;
      };
      result.auditLogs = auditJson.auditLogs;
      result.auditPagination = auditJson.pagination ?? {
        page: auditPage,
        limit: AUDIT_LOGS_PAGE_SIZE,
        total: auditJson.total ?? auditJson.auditLogs.length,
        totalPages: Math.max(1, Math.ceil((auditJson.total ?? auditJson.auditLogs.length) / AUDIT_LOGS_PAGE_SIZE)),
        hasNextPage: false,
        hasPrevPage: auditPage > 1,
      };
      result.auditLogsError = null;
    } else {
      const errData = await auditRes.json().catch(() => ({}));
      result.auditLogsError =
        (errData as { message?: string }).message ||
        `Failed to load audit logs (HTTP ${auditRes.status}).`;
    }
  } else {
    result.auditLogsError =
      'Network error while loading audit logs. Check your connection and retry.';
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

function formatAuditDiffSummary(diff: Record<string, unknown> | null): string {
  if (!diff) return '';
  const parts = Object.entries(diff)
    .slice(0, 5)
    .map(([k, v]) => {
      const val =
        v === null || v === undefined
          ? 'null'
          : typeof v === 'object'
            ? JSON.stringify(v)
            : String(v);
      return `${k}: ${val}`;
    });
  return parts.join(' · ');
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
  const [auditLogsError, setAuditLogsError] = useState<string | null>(null);
  const [retryingActivity, setRetryingActivity] = useState<boolean>(false);
  const [retryingAuditLogs, setRetryingAuditLogs] = useState<boolean>(false);
  const [overview, setOverview] = useState<OverviewResponse | null>(null);
  const overviewLoadedRef = useRef<boolean>(false);
  const [workspaces, setWorkspaces] = useState<AdminWorkspaceRow[]>([]);
  const [workspacesPagination, setWorkspacesPagination] = useState<PaginationMeta>({
    page: 1,
    limit: WORKSPACES_PAGE_SIZE,
    total: 0,
    totalPages: 1,
    hasNextPage: false,
    hasPrevPage: false,
  });
  const [activity, setActivity] = useState<ActivityResponse | null>(null);
  const [activityFilter, setActivityFilter] = useState<ActivityKindFilter>('all');
  const [webhookFilter, setWebhookFilter] = useState<WebhookFilter>('all');
  const [auditLogs, setAuditLogs] = useState<AdminAuditLogEntry[]>([]);
  const [auditPagination, setAuditPagination] = useState<PaginationMeta>({
    page: 1,
    limit: AUDIT_LOGS_PAGE_SIZE,
    total: 0,
    totalPages: 1,
    hasNextPage: false,
    hasPrevPage: false,
  });
  const [auditActorFilter, setAuditActorFilter] = useState<AuditActorFilter>('admin');
  const [auditSearchQuery, setAuditSearchQuery] = useState<string>('');
  const [refreshing, setRefreshing] = useState<boolean>(false);

  const [searchQuery, setSearchQuery] = useState<string>('');
  const [planFilter, setPlanFilter] = useState<string>('all');
  const [workspacesPage, setWorkspacesPage] = useState<number>(1);
  const [auditPage, setAuditPage] = useState<number>(1);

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
  const manageOrgDialogRef = useRef<HTMLDivElement>(null);
  const closeManageOrgModal = useCallback(() => {
    if (pendingConfirm) {
      setPendingConfirm(null);
    } else {
      setManagingOrg(null);
    }
  }, [pendingConfirm]);
  useDialogA11y(Boolean(managingOrg), closeManageOrgModal, manageOrgDialogRef);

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
    if (snapshot.workspacesPagination !== undefined) {
      setWorkspacesPagination(snapshot.workspacesPagination);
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
    if (snapshot.auditLogs !== undefined) {
      setAuditLogs(snapshot.auditLogs);
    }
    if (snapshot.auditPagination !== undefined) {
      setAuditPagination(snapshot.auditPagination);
    }
    if (snapshot.auditLogsError !== undefined) {
      setAuditLogsError(snapshot.auditLogsError);
    }
  }, []);

  const fetchAll = useCallback(
    async (
      q = '',
      filter = 'all',
      wsPage = 1,
      actorType: AuditActorFilter = 'admin',
      nextAuditPage = 1,
      auditQ = ''
    ) => {
      setRefreshing(true);
      try {
        const snapshot = await fetchTelemetrySnapshot(
          q,
          filter,
          wsPage,
          actorType,
          nextAuditPage,
          auditQ
        );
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
        const snapshot = await fetchTelemetrySnapshot('', 'all', 1, 'admin', 1, '');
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

  const reloadWorkspaces = async (q: string, filter: string, nextPage = 1) => {
    setRefreshing(true);
    try {
      const res = await fetch(
        `/api/admin/workspaces?q=${encodeURIComponent(q)}&filter=${encodeURIComponent(filter)}&page=${nextPage}&limit=${WORKSPACES_PAGE_SIZE}`,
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
        const data = (await res.json()) as {
          workspaces: AdminWorkspaceRow[];
          total: number;
          pagination?: PaginationMeta;
        };
        setWorkspaces(data.workspaces);
        setWorkspacesPage(nextPage);
        setWorkspacesPagination(
          data.pagination ?? {
            page: nextPage,
            limit: WORKSPACES_PAGE_SIZE,
            total: data.total ?? data.workspaces.length,
            totalPages: Math.max(
              1,
              Math.ceil((data.total ?? data.workspaces.length) / WORKSPACES_PAGE_SIZE)
            ),
            hasNextPage: false,
            hasPrevPage: nextPage > 1,
          }
        );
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

  const reloadAuditLogs = async (
    actorType: AuditActorFilter,
    nextPage = 1,
    q = auditSearchQuery
  ) => {
    setRetryingAuditLogs(true);
    try {
      const params = new URLSearchParams({
        actorType,
        page: String(nextPage),
        limit: String(AUDIT_LOGS_PAGE_SIZE),
      });
      if (q.trim()) params.set('q', q.trim());

      const res = await fetch(`/api/admin/audit-logs?${params.toString()}`, {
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
        const data = (await res.json()) as {
          auditLogs: AdminAuditLogEntry[];
          total: number;
          pagination?: PaginationMeta;
        };
        setAuditLogs(data.auditLogs);
        setAuditPage(nextPage);
        setAuditPagination(
          data.pagination ?? {
            page: nextPage,
            limit: AUDIT_LOGS_PAGE_SIZE,
            total: data.total ?? data.auditLogs.length,
            totalPages: Math.max(
              1,
              Math.ceil((data.total ?? data.auditLogs.length) / AUDIT_LOGS_PAGE_SIZE)
            ),
            hasNextPage: false,
            hasPrevPage: nextPage > 1,
          }
        );
        setAuditLogsError(null);
      } else {
        const errData = await res.json().catch(() => ({}));
        setAuditLogsError(
          (errData as { message?: string }).message ||
            `Failed to load audit logs (HTTP ${res.status}).`
        );
      }
    } catch {
      setAuditLogsError(
        'Network error while loading audit logs. Check your connection and retry.'
      );
    } finally {
      setRetryingAuditLogs(false);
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
        'Email sending has been temporarily paused by EgretBill Support. Please contact support@egretbill.com.'
    );
    setPendingConfirm(null);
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
      const data = (await res.json().catch(() => ({}))) as {
        message?: string;
      };
      if (!res.ok) {
        const errText = data.message || `Action failed (HTTP ${res.status}).`;
        setPendingConfirm(null);
        setActionToast({ kind: 'err', text: errText });
      } else {
        setActionToast({ kind: 'ok', text: successMsg });
        setPendingConfirm(null);
        setManagingOrg(null);
        await fetchAll(
          searchQuery,
          planFilter,
          workspacesPage,
          auditActorFilter,
          1,
          auditSearchQuery
        );
        setAuditPage(1);
      }
    } catch {
      const netErr =
        'Network error while applying admin action. Please check your connection and try again.';
      setActionToast({ kind: 'err', text: netErr });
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
                void fetchAll(
                  searchQuery,
                  planFilter,
                  workspacesPage,
                  auditActorFilter,
                  auditPage,
                  auditSearchQuery
                );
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
      {/* Deep Forest Executive Header */}
      <header className="bg-[#112A1F] text-white border-b border-[rgba(203,224,210,0.14)] sticky top-0 z-20">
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
              onClick={() =>
                void fetchAll(
                  searchQuery,
                  planFilter,
                  workspacesPage,
                  auditActorFilter,
                  auditPage,
                  auditSearchQuery
                )
              }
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
                  auditPagination.total > 0
                    ? `Activity & Audit (${auditPagination.total})`
                    : 'Activity & Audit',
                icon: ClipboardList,
              },
              {
                id: 'billing',
                label:
                  (activity?.webhookSummary?.failed ?? 0) > 0
                    ? `Webhooks & Billing (${activity?.webhookSummary?.failed} failed)`
                    : 'Webhooks & Billing',
                icon: CreditCard,
              },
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
                    ? 'border-[#9FE870] text-[#9FE870]'
                    : 'border-transparent text-[#CBE0D2] hover:text-white'
                }`}
              >
                <Icon className={`w-3.5 h-3.5 ${active ? 'text-[#9FE870]' : ''}`} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      </header>

      <main id="main-content" className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6">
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
                onRetry={() =>
                  void fetchAll(
                    searchQuery,
                    planFilter,
                    workspacesPage,
                    auditActorFilter,
                    auditPage,
                    auditSearchQuery
                  )
                }
                retrying={refreshing}
              />
            )}

            {!overviewError && (workspacesError || activityError || auditLogsError) && (
              <InlineErrorBanner
                title="Some telemetry panels failed to load"
                message={[workspacesError, activityError, auditLogsError].filter(Boolean).join(' · ')}
                onRetry={() =>
                  void fetchAll(
                    searchQuery,
                    planFilter,
                    workspacesPage,
                    auditActorFilter,
                    auditPage,
                    auditSearchQuery
                  )
                }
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
                  { label: 'Pro Trial', value: kpis.planBreakdown.trialing, tone: 'text-emerald-700' },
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
                          : systemHealth.billing.mode === 'misconfigured'
                            ? 'Misconfigured'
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
                      href="https://vercel.com/workwebdesign/egretbill/settings/environment-variables"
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

                {systemHealth.turnstile && (
                  <div className="p-4 border border-slate-200 rounded-xl flex items-start justify-between gap-3 bg-slate-50/40">
                    <div className="space-y-1">
                      <p className="font-bold text-slate-900">Cloudflare Turnstile</p>
                      <p className="text-[11px] text-slate-600">
                        Site Key: {systemHealth.turnstile.siteKeyConfigured ? 'Set' : 'Missing'} ·
                        Host Allowlist:{' '}
                        {systemHealth.turnstile.hostnamesConfigured ? 'Strict' : 'Any'}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        Fails closed in production if secret is unset
                      </p>
                    </div>
                    <StatusPill
                      ok={systemHealth.turnstile.configured}
                      warn={!systemHealth.turnstile.configured}
                      label={systemHealth.turnstile.configured ? 'Protected' : 'Unconfigured'}
                    />
                  </div>
                )}

                {systemHealth.stripeConnect && (
                  <div className="p-4 border border-slate-200 rounded-xl flex items-start justify-between gap-3 bg-slate-50/40">
                    <div className="space-y-1">
                      <p className="font-bold text-slate-900">Stripe Connect (0% Fee)</p>
                      {systemHealth.stripeConnect.configured ? (
                        <>
                          <p className="text-[11px] text-slate-600">
                            API Key:{' '}
                            {systemHealth.stripeConnect.secretKeyConfigured ? 'Set' : 'Missing'} ·
                            Webhook: {systemHealth.stripeConnect.webhookConfigured ? 'Active' : 'Missing'}
                          </p>
                          <p className="text-[11px] text-slate-500">
                            Direct client Card &amp; ACH invoice payments
                          </p>
                        </>
                      ) : (
                        <p className="text-[11px] text-slate-600">
                          Retired — users connect their own payment links (0% fee)
                        </p>
                      )}
                    </div>
                    {!systemHealth.stripeConnect.configured ? (
                      <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold text-slate-600 shrink-0">
                        Retired (BYO Links)
                      </span>
                    ) : (
                      <StatusPill
                        ok={systemHealth.stripeConnect.mode === 'live'}
                        warn={systemHealth.stripeConnect.mode !== 'live'}
                        label={
                          systemHealth.stripeConnect.mode === 'live'
                            ? 'Live Mode'
                            : 'Test Mode'
                        }
                      />
                    )}
                  </div>
                )}

                {systemHealth.arCron && (
                  <div className="p-4 border border-slate-200 rounded-xl flex items-start justify-between gap-3 bg-slate-50/40">
                    <div className="space-y-1">
                      <p className="font-bold text-slate-900 inline-flex items-center gap-1.5">
                        <Clock className="w-3.5 h-3.5 text-slate-500" />
                        <span>AR Automation Cron</span>
                      </p>
                      <p className="text-[11px] text-slate-600 font-mono">
                        Schedule: {systemHealth.arCron.schedule} UTC
                      </p>
                      <p className="text-[11px] text-slate-500">
                        CRON_SECRET bearer auth:{' '}
                        {systemHealth.arCron.configured ? 'Configured' : 'Missing'}
                      </p>
                    </div>
                    <StatusPill
                      ok={systemHealth.arCron.configured}
                      warn={!systemHealth.arCron.configured}
                      label={systemHealth.arCron.configured ? 'Armed' : 'Missing Secret'}
                    />
                  </div>
                )}

                {systemHealth.autopilot && (
                  <div className="p-4 border border-slate-200 rounded-xl flex items-start justify-between gap-3 bg-slate-50/40">
                    <div className="space-y-1 min-w-0">
                      <p className="font-bold text-slate-900">Autopilot AI &amp; Queue</p>
                      <p className="text-[11px] text-slate-600">
                        Workers AI: {systemHealth.autopilot.llmConfigured ? 'Ready' : 'Unset'} ·
                        QStash: {systemHealth.autopilot.qstashConfigured ? 'Ready' : 'Unset'}
                      </p>
                      <p className="text-[11px] text-slate-500 break-words">
                        {systemHealth.autopilot.killSwitchesActive.length > 0
                          ? `Paused by: ${systemHealth.autopilot.killSwitchesActive.join(', ')}`
                          : 'Kill switches: none active'}
                      </p>
                    </div>
                    <StatusPill
                      ok={
                        systemHealth.autopilot.killSwitchesActive.length === 0 &&
                        systemHealth.autopilot.llmConfigured &&
                        systemHealth.autopilot.qstashConfigured
                      }
                      warn={
                        systemHealth.autopilot.killSwitchesActive.length > 0 ||
                        !systemHealth.autopilot.llmConfigured ||
                        !systemHealth.autopilot.qstashConfigured
                      }
                      label={
                        systemHealth.autopilot.killSwitchesActive.length > 0
                          ? 'Kill Switch'
                          : systemHealth.autopilot.llmConfigured &&
                              systemHealth.autopilot.qstashConfigured
                            ? 'Ready'
                            : 'Partial'
                      }
                    />
                  </div>
                )}

                {systemHealth.productionReadiness && (
                  <div className="p-4 border border-slate-200 rounded-xl flex items-start justify-between gap-3 bg-slate-50/40">
                    <div className="space-y-1 min-w-0">
                      <p className="font-bold text-slate-900">Production Env Readiness</p>
                      <p className="text-[11px] text-slate-600 break-words">
                        {systemHealth.productionReadiness.missing.length === 0
                          ? 'All required keys present (values hidden).'
                          : `Missing (${systemHealth.productionReadiness.missing.length}): ${systemHealth.productionReadiness.missing.join(', ')}`}
                      </p>
                      {systemHealth.productionReadiness.warnings.length > 0 && (
                        <p className="text-[11px] text-amber-800 break-words">
                          {systemHealth.productionReadiness.warnings.join(' ')}
                        </p>
                      )}
                    </div>
                    <StatusPill
                      ok={
                        systemHealth.productionReadiness.ready &&
                        systemHealth.productionReadiness.warnings.length === 0
                      }
                      warn={
                        !systemHealth.productionReadiness.ready ||
                        systemHealth.productionReadiness.warnings.length > 0
                      }
                      label={
                        !systemHealth.productionReadiness.ready
                          ? 'Missing Keys'
                          : systemHealth.productionReadiness.warnings.length > 0
                            ? 'Warnings'
                            : 'Ready'
                      }
                    />
                  </div>
                )}
              </div>
            </section>

            {auditPagination.total > 0 && auditLogs[0] && (
              <section className="bg-white border border-slate-200 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-2xs text-xs">
                <div className="flex items-start gap-2.5 min-w-0">
                  <Terminal className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <p className="font-bold text-slate-900">
                      {auditPagination.total} persisted audit record
                      {auditPagination.total === 1 ? '' : 's'} in Postgres
                    </p>
                    <p className="text-[11px] text-slate-500 truncate">
                      Latest: {auditLogs[0].action} on {auditLogs[0].organizationName} (
                      {formatShortDateTime(auditLogs[0].createdAt)})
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
                onRetry={() => void reloadWorkspaces(searchQuery, planFilter, workspacesPage)}
                retrying={refreshing}
              />
            )}

            <div className="bg-white border border-slate-200 rounded-2xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-3 shadow-2xs">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void reloadWorkspaces(searchQuery, planFilter, 1);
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
                      void reloadWorkspaces(searchQuery, f.id, 1);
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

            {workspacesPagination.total > 0 && (
              <div className="bg-white border border-slate-200 rounded-2xl px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs shadow-2xs">
                <span className="text-slate-600 tabular-nums">
                  Showing page <strong>{workspacesPagination.page}</strong> of{' '}
                  <strong>{workspacesPagination.totalPages}</strong> (
                  {workspacesPagination.total} matching workspace
                  {workspacesPagination.total === 1 ? '' : 's'})
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={!workspacesPagination.hasPrevPage || refreshing}
                    onClick={() =>
                      void reloadWorkspaces(
                        searchQuery,
                        planFilter,
                        Math.max(1, workspacesPagination.page - 1)
                      )
                    }
                    className="px-3 py-1.5 border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 font-semibold rounded-lg inline-flex items-center gap-1 cursor-pointer disabled:opacity-40"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                    <span>Previous</span>
                  </button>
                  <button
                    type="button"
                    disabled={!workspacesPagination.hasNextPage || refreshing}
                    onClick={() =>
                      void reloadWorkspaces(
                        searchQuery,
                        planFilter,
                        workspacesPagination.page + 1
                      )
                    }
                    className="px-3 py-1.5 border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 font-semibold rounded-lg inline-flex items-center gap-1 cursor-pointer disabled:opacity-40"
                  >
                    <span>Next</span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* TAB 3: ACTIVITY FEED & PERSISTENT POSTGRES AUDIT LOG */}
        {tab === 'activity' && (
          <div className="space-y-6">
            {auditLogsError && (
              <InlineErrorBanner
                title="Unable to load Postgres audit logs"
                message={auditLogsError}
                onRetry={() => void reloadAuditLogs(auditActorFilter, auditPage, auditSearchQuery)}
                retrying={retryingAuditLogs || refreshing}
              />
            )}

            {activityError && (
              <InlineErrorBanner
                title="Unable to load recent platform activity"
                message={activityError}
                onRetry={() => void reloadActivity()}
                retrying={retryingActivity || refreshing}
              />
            )}

            {/* Persistent Postgres Admin Audit Log Panel */}
            <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-2xs">
              <div className="px-5 py-4 border-b border-slate-100 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <Terminal className="w-4 h-4 text-emerald-700 shrink-0" />
                  <h2 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                    Postgres Audit Log ({auditPagination.total})
                  </h2>
                </div>
                <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void reloadAuditLogs(auditActorFilter, 1, auditSearchQuery);
                    }}
                    className="relative"
                  >
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={auditSearchQuery}
                      onChange={(e) => setAuditSearchQuery(e.target.value)}
                      placeholder="Filter action, org, actor..."
                      className="w-full sm:w-52 pl-8 pr-3 py-1.5 text-[11px] border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-700"
                    />
                  </form>
                  <div className="flex flex-wrap items-center gap-1 text-[11px]">
                    {(
                      [
                        { id: 'admin', label: 'Admin Actions' },
                        { id: 'all', label: 'All' },
                        { id: 'user', label: 'Users' },
                        { id: 'webhook', label: 'Webhooks' },
                        { id: 'system', label: 'System' },
                      ] as const
                    ).map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => {
                          setAuditActorFilter(f.id);
                          void reloadAuditLogs(f.id, 1, auditSearchQuery);
                        }}
                        className={`px-2.5 py-1 rounded-lg font-semibold border cursor-pointer transition-colors ${
                          auditActorFilter === f.id
                            ? 'bg-[#0F172A] text-white border-[#0F172A]'
                            : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="px-5 py-3 bg-slate-50/80 border-b border-slate-100 text-[11px] text-slate-600 leading-relaxed flex items-start gap-2">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-700 shrink-0 mt-0.5" />
                <p>
                  <strong>Durable Postgres audit trail:</strong>{' '}
                  {activity?.auditLogInfo?.description ||
                    'All founder console mutations (plan changes, email pauses, and quota resets) are persisted to the append-only audit_logs table in Postgres and mirrored to server logs.'}
                </p>
              </div>

              {auditLogs.length === 0 ? (
                <div className="px-5 py-8 text-center text-xs text-slate-500">
                  {auditLogsError
                    ? 'Audit logs could not be loaded. Click Retry above.'
                    : 'No audit_logs rows match the current filter.'}
                </div>
              ) : (
                <div className="divide-y divide-slate-100 text-xs">
                  {auditLogs.map((entry) => {
                    const diffSummary = formatAuditDiffSummary(entry.diffJson);
                    return (
                      <div
                        key={entry.id}
                        className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                      >
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-[11px] font-bold text-slate-900 bg-slate-100 border border-slate-200 px-2 py-0.5 rounded-md">
                              {entry.action}
                            </span>
                            <span className="font-bold text-slate-900 truncate">
                              {entry.organizationName}
                            </span>
                            <StatusPill
                              ok={entry.actorType === 'admin' || entry.actorType === 'user'}
                              warn={entry.actorType === 'webhook' || entry.actorType === 'system'}
                              label={entry.actorRole ? `${entry.actorType}:${entry.actorRole}` : entry.actorType}
                            />
                          </div>
                          {diffSummary && (
                            <p className="text-[11px] text-slate-600 font-mono truncate">
                              {diffSummary}
                            </p>
                          )}
                          <p className="text-[10px] font-mono text-slate-400">
                            Actor: {entry.actorEmail || entry.actorUserId || entry.actorType} ·{' '}
                            {entry.entityType}:{entry.entityId}
                          </p>
                        </div>
                        <span className="text-[11px] text-slate-500 tabular-nums shrink-0">
                          {formatShortDateTime(entry.createdAt)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}

              {auditPagination.total > 0 && (
                <div className="px-5 py-3 border-t border-slate-100 bg-slate-50/50 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                  <span className="text-slate-600 tabular-nums">
                    Page <strong>{auditPagination.page}</strong> of{' '}
                    <strong>{auditPagination.totalPages}</strong> ({auditPagination.total} total)
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={!auditPagination.hasPrevPage || retryingAuditLogs}
                      onClick={() =>
                        void reloadAuditLogs(
                          auditActorFilter,
                          Math.max(1, auditPagination.page - 1),
                          auditSearchQuery
                        )
                      }
                      className="px-3 py-1 border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 font-semibold rounded-lg inline-flex items-center gap-1 cursor-pointer disabled:opacity-40"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                      <span>Previous</span>
                    </button>
                    <button
                      type="button"
                      disabled={!auditPagination.hasNextPage || retryingAuditLogs}
                      onClick={() =>
                        void reloadAuditLogs(
                          auditActorFilter,
                          auditPagination.page + 1,
                          auditSearchQuery
                        )
                      }
                      className="px-3 py-1 border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 font-semibold rounded-lg inline-flex items-center gap-1 cursor-pointer disabled:opacity-40"
                    >
                      <span>Next</span>
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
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
                      { id: 'webhook', label: 'Webhooks' },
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

        {/* TAB 4: CANONICAL WEBHOOK EVENTS & LEGACY BILLING EVENTS */}
        {tab === 'billing' && (
          <div className="space-y-6">
            {activityError && (
              <InlineErrorBanner
                title="Unable to load webhook & billing events"
                message={activityError}
                onRetry={() => void reloadActivity()}
                retrying={retryingActivity || refreshing}
              />
            )}
            {!activity ? (
              <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center text-xs text-slate-500">
                {activityError ? (
                  'Webhook & billing events could not be loaded. Click Retry above.'
                ) : (
                  <span className="inline-flex items-center gap-2">
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-700" />
                    <span>Loading webhook events...</span>
                  </span>
                )}
              </div>
            ) : (
              <>
                {/* Canonical webhook_events Ledger (Dodo, Resend, Stripe Connect) */}
                <div className="bg-white border border-slate-200 rounded-2xl overflow-x-auto shadow-2xs">
                  <div className="px-5 py-4 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                      <Webhook className="w-4 h-4 text-emerald-700 shrink-0" />
                      <h2 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                        Canonical Webhook Ledger — Dodo, Resend &amp; Stripe Connect (
                        {(activity.webhookEvents ?? []).length})
                      </h2>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                      {(
                        [
                          { id: 'all', label: 'All' },
                          {
                            id: 'failed',
                            label: `Failed (${activity.webhookSummary?.failed ?? 0})`,
                          },
                          {
                            id: 'dodo',
                            label: `Dodo (${activity.webhookSummary?.byProvider.dodo ?? 0})`,
                          },
                          {
                            id: 'resend',
                            label: `Resend (${activity.webhookSummary?.byProvider.resend ?? 0})`,
                          },
                          {
                            id: 'stripe_connect',
                            label: `Stripe Connect (${activity.webhookSummary?.byProvider.stripe_connect ?? 0})`,
                          },
                        ] as const
                      ).map((f) => (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() => setWebhookFilter(f.id)}
                          className={`px-2.5 py-1 rounded-lg font-semibold border cursor-pointer transition-colors ${
                            webhookFilter === f.id
                              ? 'bg-[#0F172A] text-white border-[#0F172A]'
                              : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                          }`}
                        >
                          {f.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <table className="w-full text-left border-collapse min-w-[780px] text-xs">
                    <thead>
                      <tr className="bg-slate-50/80 border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                        <th className="py-3.5 px-4">Provider</th>
                        <th className="py-3.5 px-4">Event Type &amp; Error</th>
                        <th className="py-3.5 px-4">Status</th>
                        <th className="py-3.5 px-4">Workspace</th>
                        <th className="py-3.5 px-4">Provider Event ID</th>
                        <th className="py-3.5 px-4 text-right">Received At</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {(() => {
                        const filtered = (activity.webhookEvents ?? []).filter((ev) => {
                          if (webhookFilter === 'all') return true;
                          if (webhookFilter === 'failed') {
                            return ev.status === 'failed' || !ev.signatureValid;
                          }
                          return ev.provider === webhookFilter;
                        });
                        if (filtered.length === 0) {
                          return (
                            <tr>
                              <td colSpan={6} className="py-10 text-center text-slate-500">
                                No webhook_events rows match this filter yet.
                              </td>
                            </tr>
                          );
                        }
                        return filtered.map((ev) => {
                          const isErr = ev.status === 'failed' || !ev.signatureValid;
                          const isWarn = ev.status === 'ignored_stale' || ev.status === 'received';
                          return (
                            <tr key={ev.id} className="hover:bg-slate-50/70">
                              <td className="py-3.5 px-4 font-mono text-[11px] font-bold uppercase text-slate-700">
                                {ev.provider}
                              </td>
                              <td className="py-3.5 px-4">
                                <p className="font-mono font-semibold text-slate-900">
                                  {ev.eventType}
                                </p>
                                {ev.lastError && (
                                  <p className="text-[11px] text-rose-700 mt-0.5 break-all">
                                    {ev.lastError}
                                  </p>
                                )}
                                {!ev.signatureValid && (
                                  <p className="text-[11px] text-rose-700 mt-0.5">
                                    Invalid webhook signature
                                  </p>
                                )}
                              </td>
                              <td className="py-3.5 px-4">
                                <div className="flex items-center gap-1.5">
                                  <StatusPill
                                    ok={!isErr && !isWarn}
                                    warn={!isErr && isWarn}
                                    label={ev.status}
                                  />
                                  {ev.attempts > 1 && (
                                    <span className="text-[10px] font-mono text-slate-500">
                                      ×{ev.attempts}
                                    </span>
                                  )}
                                </div>
                              </td>
                              <td className="py-3.5 px-4 text-slate-700">{ev.organizationName}</td>
                              <td className="py-3.5 px-4 font-mono text-[11px] text-slate-500">
                                {ev.providerEventId}
                              </td>
                              <td className="py-3.5 px-4 text-right text-slate-500 tabular-nums">
                                {formatShortDateTime(ev.receivedAt)}
                              </td>
                            </tr>
                          );
                        });
                      })()}
                    </tbody>
                  </table>
                </div>

                {/* Legacy billing_events table (backwards-compatible Dodo idempotency log) */}
                <div className="bg-white border border-slate-200 rounded-2xl overflow-x-auto shadow-2xs">
                  <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
                    <h2 className="text-xs font-bold uppercase tracking-wider text-slate-600">
                      Legacy Billing Events Log ({activity.billingEvents.length})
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
                            No legacy billing webhook events recorded yet.
                          </td>
                        </tr>
                      ) : (
                        activity.billingEvents.map((ev) => (
                          <tr key={ev.id} className="hover:bg-slate-50/70">
                            <td className="py-3.5 px-4 font-mono font-semibold text-slate-900">
                              {ev.type}
                            </td>
                            <td className="py-3.5 px-4 text-slate-700">{ev.organizationName}</td>
                            <td className="py-3.5 px-4 font-mono text-[11px] text-slate-500">
                              {ev.id}
                            </td>
                            <td className="py-3.5 px-4 text-right text-slate-500 tabular-nums">
                              {formatShortDateTime(ev.processedAt)}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </>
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
          ref={manageOrgDialogRef}
          tabIndex={-1}
          className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 focus:outline-none"
          role="dialog"
          aria-modal="true"
          aria-labelledby="admin-manage-org-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setManagingOrg(null);
          }}
        >
          <div className="bg-white border border-slate-200 rounded-2xl shadow-2xl max-w-md w-full max-h-[90vh] overflow-y-auto">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50/60">
              <div className="min-w-0">
                <h3 id="admin-manage-org-title" className="text-sm font-bold text-slate-900 truncate">{managingOrg.name}</h3>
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
              {actionToast && (
                <div
                  role={actionToast.kind === 'err' ? 'alert' : 'status'}
                  className={`p-3 rounded-xl border text-xs flex items-start justify-between gap-2 ${
                    actionToast.kind === 'ok'
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
                      : 'bg-rose-50 border-rose-200 text-rose-900'
                  }`}
                >
                  <div className="flex items-start gap-2 min-w-0">
                    {actionToast.kind === 'ok' ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                    ) : (
                      <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                    )}
                    <span className="font-semibold break-words">{actionToast.text}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActionToast(null)}
                    aria-label="Dismiss modal notification"
                    className="text-slate-500 hover:text-slate-900 cursor-pointer p-0.5 shrink-0"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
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
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-3">
                      <label htmlFor="admin-edit-trial" className="text-slate-700 font-semibold">
                        Trial Days (0 = Permanent Comp)
                      </label>
                      <input
                        id="admin-edit-trial"
                        type="number"
                        min={0}
                        max={365}
                        disabled={managingOrg.hasActiveSubscription}
                        value={managingOrg.hasActiveSubscription ? 0 : editTrialDays}
                        onChange={(e) => setEditTrialDays(Math.max(0, Number(e.target.value) || 0))}
                        className="w-24 px-2.5 py-1.5 border border-slate-300 rounded-lg font-mono tabular-nums text-right disabled:bg-slate-100 disabled:text-slate-400 disabled:cursor-not-allowed"
                      />
                    </div>
                    {managingOrg.hasActiveSubscription && (
                      <p className="text-[11px] text-amber-800">
                        Trial days are disabled while an active billing subscription is attached.
                      </p>
                    )}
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
                  onClick={() => {
                    const effectiveTrialDays =
                      !managingOrg.hasActiveSubscription && editPlan !== 'free' ? editTrialDays : 0;
                    setPendingConfirm({
                      title: `Change ${managingOrg.name} to ${editPlan.toUpperCase()}?`,
                      description: `Workspace "${managingOrg.name}" (${managingOrg.ownerEmail}) will be updated from ${managingOrg.plan.toUpperCase()} to ${editPlan.toUpperCase()}${
                        editPlan === 'business' ? ` (${editSeats} seats)` : ''
                      }${effectiveTrialDays > 0 ? ` for ${effectiveTrialDays} trial days` : ''}.`,
                      warning: managingOrg.hasActiveSubscription
                        ? 'This workspace has an active Dodo Payments subscription. Remember to reconcile it in Dodo Payments Dashboard.'
                        : undefined,
                      confirmLabel: 'Confirm Plan Change',
                      tone: 'emerald',
                      payload: {
                        action: 'set_plan',
                        plan: editPlan,
                        ...(editPlan === 'business' ? { seatsPurchased: editSeats } : {}),
                        ...(effectiveTrialDays > 0 ? { trialDays: effectiveTrialDays } : {}),
                        ...(editPlan === 'free' && clearBillingSub
                          ? { clearBillingSubscription: true }
                          : {}),
                        ...(managingOrg.hasActiveSubscription &&
                        (editPlan !== 'free' || !clearBillingSub)
                          ? { confirmActiveSubscriptionOverride: true }
                          : {}),
                      },
                      successMsg: `Updated ${managingOrg.name} to ${editPlan.toUpperCase()}${
                        effectiveTrialDays > 0 ? ` (${effectiveTrialDays}-day trial)` : ''
                      }.`,
                    });
                  }}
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
                      placeholder="Email sending has been temporarily paused by EgretBill Support..."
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
                          ? `Users in "${managingOrg.name}" (${managingOrg.ownerEmail}) will be blocked from emailing invoices and shown: "${pauseReason.trim() || 'Email sending has been temporarily paused by EgretBill Support. Please contact support@egretbill.com.'}"`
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
