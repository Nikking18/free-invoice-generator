'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ClipboardList,
  Loader2,
  RefreshCw,
} from 'lucide-react';

export interface WorkspaceAuditLogEntry {
  id: string;
  actorUserId: string | null;
  actorType: 'user' | 'system' | 'webhook' | 'admin' | string;
  actorRole: string;
  action: string;
  entityType: string;
  entityId: string;
  diffJson: Record<string, unknown> | null;
  requestId: string | null;
  createdAt: string;
}

export interface WorkspaceAuditMemberRef {
  userId: string;
  name: string;
  email: string;
}

interface WorkspaceAuditLogPanelProps {
  organizationId: string;
  organizationName: string;
  members?: WorkspaceAuditMemberRef[];
}

const ENTITY_FILTER_OPTIONS: ReadonlyArray<{ value: string; label: string }> = [
  { value: '', label: 'All activity' },
  { value: 'invoice', label: 'Invoices' },
  { value: 'payment', label: 'Payments' },
  { value: 'credit_note', label: 'Credit notes' },
  { value: 'client', label: 'Clients' },
  { value: 'recurring_schedule', label: 'Recurring schedules' },
  { value: 'member', label: 'Team members' },
  { value: 'invitation', label: 'Invitations' },
  { value: 'tax_rate', label: 'Tax rates' },
  { value: 'business_profile', label: 'Business profile' },
  { value: 'organization', label: 'Workspace' },
];

const ACTION_LABELS: Readonly<Record<string, string>> = {
  'invoice.approved': 'Invoice approved',
  'invoice.voided': 'Invoice voided',
  'invoice.updated': 'Invoice updated',
  'invoice.marked_paid': 'Invoice marked paid',
  'invoice.payment_updated': 'Payment updated',
  'invoice.status_updated': 'Status updated',
  'invoice.draft_deleted': 'Draft deleted',
  'estimate.approved': 'Estimate approved by client',
  'estimate.approval_invalidated': 'Estimate approval invalidated',
  'client.statement_shared': 'Client statement shared',
  'client.statement_revoked': 'Client statement revoked',
  'recurring.schedule_created': 'Recurring schedule created',
  'recurring.schedule_updated': 'Recurring schedule updated',
  'recurring.schedule_deleted': 'Recurring schedule deleted',
  'recurring.invoice_generated': 'Recurring invoice generated',
  'profile.updated': 'Business profile updated',
  'profile.reset': 'Business profile reset',
  'team.member_invited': 'Teammate invited',
  'team.invitation_revoked': 'Invitation revoked',
  'team.invitation_accepted': 'Invitation accepted',
  'team.member_role_updated': 'Member role updated',
  'team.member_removed': 'Member removed',
};

function formatActionLabel(action: string): string {
  if (ACTION_LABELS[action]) return ACTION_LABELS[action];
  return action
    .split(/[._]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

function formatAuditTimestamp(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  return dt.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function summarizeAuditDiff(entry: WorkspaceAuditLogEntry): string {
  const diff = entry.diffJson;
  if (!diff || typeof diff !== 'object') {
    return `${entry.entityType} (${entry.entityId.slice(0, 8)})`;
  }
  const parts: string[] = [];
  if (typeof diff.invoiceNumber === 'string' && diff.invoiceNumber) {
    parts.push(`#${diff.invoiceNumber}`);
  }
  if (typeof diff.clientName === 'string' && diff.clientName) {
    parts.push(diff.clientName);
  }
  if (
    typeof diff.previousStatus === 'string' &&
    typeof diff.nextStatus === 'string' &&
    diff.previousStatus !== diff.nextStatus
  ) {
    parts.push(`${diff.previousStatus} → ${diff.nextStatus}`);
  } else if (typeof diff.status === 'string' && diff.status) {
    parts.push(diff.status);
  }
  if (typeof diff.frequency === 'string' && diff.frequency) {
    parts.push(diff.frequency);
  }
  if (typeof diff.voidReason === 'string' && diff.voidReason) {
    parts.push(`Reason: ${diff.voidReason}`);
  }
  if (typeof diff.note === 'string' && diff.note) {
    parts.push(`Note: ${diff.note}`);
  }
  if (parts.length > 0) return parts.join(' · ');
  return `${entry.entityType} (${entry.entityId.slice(0, 8)})`;
}

export function WorkspaceAuditLogPanel({
  organizationId,
  organizationName,
  members = [],
}: WorkspaceAuditLogPanelProps) {
  const [entries, setEntries] = useState<WorkspaceAuditLogEntry[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [entityType, setEntityType] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(true);
  const [loadingMore, setLoadingMore] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const memberLookup = useMemo(() => {
    const map = new Map<string, string>();
    for (const m of members) {
      map.set(m.userId, m.name?.trim() || m.email);
    }
    return map;
  }, [members]);

  const fetchAuditLogs = useCallback(
    async (opts?: { cursor?: string | null; append?: boolean; filterEntityType?: string }) => {
      const append = Boolean(opts?.append);
      const filter = opts?.filterEntityType ?? entityType;
      if (append) {
        setLoadingMore(true);
      } else {
        setLoading(true);
      }
      setError(null);

      try {
        const params = new URLSearchParams({ limit: '25' });
        if (filter) params.set('entityType', filter);
        if (opts?.cursor) params.set('cursor', opts.cursor);

        const res = await fetch(`/api/v1/audit-logs?${params.toString()}`, {
          cache: 'no-store',
          credentials: 'same-origin',
        });
        const data = (await res.json().catch(() => ({}))) as {
          auditLogs?: WorkspaceAuditLogEntry[];
          nextCursor?: string | null;
          message?: string;
        };
        if (!res.ok) {
          throw new Error(data.message || `Could not load audit logs (HTTP ${res.status}).`);
        }

        const fetched = Array.isArray(data.auditLogs) ? data.auditLogs : [];
        setEntries((prev) => {
          if (!append) return fetched;
          const seen = new Set(prev.map((item) => item.id));
          return [...prev, ...fetched.filter((item) => !seen.has(item.id))];
        });
        setNextCursor(data.nextCursor ?? null);
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : 'Could not load workspace audit logs. Please try again.'
        );
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [entityType]
  );

  useEffect(() => {
    let alive = true;
    const params = new URLSearchParams({ limit: '25' });
    if (entityType) params.set('entityType', entityType);

    void fetch(`/api/v1/audit-logs?${params.toString()}`, {
      cache: 'no-store',
      credentials: 'same-origin',
    })
      .then(async (res) => {
        const data = (await res.json().catch(() => ({}))) as {
          auditLogs?: WorkspaceAuditLogEntry[];
          nextCursor?: string | null;
          message?: string;
        };
        if (!alive) return;
        if (!res.ok) {
          setError(data.message || `Could not load audit logs (HTTP ${res.status}).`);
        } else {
          setEntries(Array.isArray(data.auditLogs) ? data.auditLogs : []);
          setNextCursor(data.nextCursor ?? null);
          setError(null);
        }
        setLoading(false);
      })
      .catch(() => {
        if (!alive) return;
        setError('Could not load workspace audit logs. Please try again.');
        setLoading(false);
      });

    return () => {
      alive = false;
    };
  }, [organizationId, entityType]);

  const resolveActorLabel = (entry: WorkspaceAuditLogEntry): string => {
    if (entry.actorUserId && memberLookup.has(entry.actorUserId)) {
      return memberLookup.get(entry.actorUserId)!;
    }
    const diffName =
      entry.diffJson && typeof entry.diffJson.approvedByName === 'string'
        ? entry.diffJson.approvedByName.trim()
        : '';
    if (diffName) return diffName;
    if (entry.actorType === 'system') return 'System automation';
    if (entry.actorType === 'webhook') return 'Webhook';
    if (entry.actorType === 'admin') return 'Platform admin';
    return entry.actorRole ? `Workspace ${entry.actorRole}` : 'Workspace user';
  };

  return (
    <section
      aria-labelledby="workspace-audit-log-heading"
      className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-2xs"
    >
      <div className="px-5 py-4 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <ClipboardList className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" aria-hidden="true" />
          <div>
            <h2
              id="workspace-audit-log-heading"
              className="text-sm font-bold text-slate-900"
            >
              Audit Log
            </h2>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Immutable activity trail for <strong>{organizationName}</strong> — visible to Owners,
              Admins, and Accountants.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <label htmlFor="audit-log-entity-filter" className="sr-only">
            Filter audit log by entity type
          </label>
          <select
            id="audit-log-entity-filter"
            value={entityType}
            onChange={(e) => {
              setLoading(true);
              setError(null);
              setEntityType(e.target.value);
            }}
            className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white font-semibold text-slate-700"
          >
            {ENTITY_FILTER_OPTIONS.map((opt) => (
              <option key={opt.value || 'all'} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>

          <button
            type="button"
            disabled={loading || loadingMore}
            onClick={() => void fetchAuditLogs({ cursor: null, append: false })}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="m-4 p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-center justify-between gap-3"
        >
          <span className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </span>
          <button
            type="button"
            onClick={() => void fetchAuditLogs({ cursor: null, append: false })}
            className="px-3 py-1 bg-white border border-rose-200 hover:bg-rose-100 rounded-lg font-semibold text-rose-800 cursor-pointer shrink-0"
          >
            Retry
          </button>
        </div>
      )}

      {loading ? (
        <div className="py-10 flex items-center justify-center gap-2 text-xs text-slate-500">
          <Loader2 className="w-4 h-4 animate-spin text-emerald-700" aria-hidden="true" />
          <span>Loading audit log...</span>
        </div>
      ) : entries.length === 0 ? (
        <div className="py-10 px-5 text-center space-y-1">
          <p className="text-xs font-semibold text-slate-800">No audit events recorded yet</p>
          <p className="text-[11px] text-slate-500">
            Invoice approvals, voids, payments, team invitations, and profile updates appear here automatically.
          </p>
        </div>
      ) : (
        <>
          <div className="divide-y divide-slate-100">
            {entries.map((entry) => (
              <div
                key={entry.id}
                className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-start justify-between gap-2.5 text-xs hover:bg-slate-50/70 transition-colors"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-slate-900">
                      {formatActionLabel(entry.action)}
                    </span>
                    <span className="px-1.5 py-0.5 text-[10px] font-mono bg-slate-100 text-slate-600 border border-slate-200 rounded">
                      {entry.action}
                    </span>
                    {entry.actorRole && (
                      <span className="px-2 py-0.5 text-[10px] font-semibold capitalize bg-emerald-50 text-emerald-800 border border-emerald-200 rounded-full">
                        {entry.actorRole}
                      </span>
                    )}
                  </div>
                  <p className="text-slate-600 break-words">
                    <span className="font-medium text-slate-800">{resolveActorLabel(entry)}</span>
                    <span className="text-slate-400 mx-1.5">·</span>
                    <span>{summarizeAuditDiff(entry)}</span>
                  </p>
                  {entry.diffJson && Object.keys(entry.diffJson).length > 0 && (
                    <details className="pt-0.5">
                      <summary className="text-[11px] font-medium text-slate-500 hover:text-slate-800 cursor-pointer inline-flex items-center gap-1 select-none">
                        <ChevronDown className="w-3 h-3" aria-hidden="true" />
                        <span>View details</span>
                      </summary>
                      <pre className="mt-1.5 p-2.5 rounded-lg bg-slate-50 border border-slate-200 text-[10px] font-mono text-slate-700 overflow-x-auto max-w-full">
                        {JSON.stringify(entry.diffJson, null, 2)}
                      </pre>
                    </details>
                  )}
                </div>

                <div className="text-[11px] text-slate-500 font-mono tabular-nums shrink-0 sm:text-right">
                  {formatAuditTimestamp(entry.createdAt)}
                </div>
              </div>
            ))}
          </div>

          {nextCursor && (
            <div className="px-5 py-3.5 border-t border-slate-100 bg-slate-50/50 flex justify-center">
              <button
                type="button"
                disabled={loadingMore}
                onClick={() => void fetchAuditLogs({ cursor: nextCursor, append: true })}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
              >
                {loadingMore && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
                <span>{loadingMore ? 'Loading older events...' : 'Load more events'}</span>
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
