'use client';

import React, { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  Check,
  ChevronDown,
  Copy,
  Loader2,
  Mail,
  Minus,
  Plus,
  RefreshCw,
  Shield,
  ShieldCheck,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import { useSession } from '../../../lib/auth-client';
import {
  clearCloudWorkspaceCache,
  warmCloudWorkspaceCache,
} from '../../../hooks/useRepository';
import { useDialogA11y } from '../../../hooks/useDialogA11y';
import {
  BUSINESS_INCLUDED_SEATS,
  MAX_BUSINESS_SEATS,
  PLAN_PRICING,
  computePlanCostCents,
  formatUsdCents,
  type BillingInterval,
} from '../../../lib/billing/plans';
import {
  applyPromoDiscountCents,
  getActivePromoCodeSnapshot,
  getActivePromoServerSnapshot,
  getActivePromoSource,
  normalizePromoCode,
  subscribePromoChange,
} from '../../../lib/billing/promo';
import { trackBeginCheckout } from '../../../lib/analytics';
import { formatSafeDate } from '../../../lib/invoiceDefaults';
import { currencyMinorDigits } from '../../../lib/server/money';
import {
  hasPermission,
  isFreeSeatRole,
  MAX_FREE_OBSERVER_SEATS,
  ROLE_LABELS,
  type InvitableRole,
  type OrgRole,
} from '../../../lib/roles';
import type {
  DualApprovalPolicy,
  WorkspaceApiResponse,
  WorkspaceSummary,
} from '../../../lib/repo/types';
import { VoltAppShell } from '../../../components/VoltAppNav';
import { WorkspaceAuditLogPanel } from '../../../components/WorkspaceAuditLogPanel';

interface TeamMember {
  id: string;
  userId: string;
  name: string;
  email: string;
  image: string | null;
  role: OrgRole;
  createdAt: string;
  isSelf: boolean;
}

interface TeamInvitation {
  id: string;
  email: string;
  role: string;
  status: string;
  expiresAt: string;
  createdAt: string;
}

interface TeamResponse {
  organization: {
    id: string;
    name: string;
    type: string;
    plan: 'free' | 'pro' | 'business';
    subscriptionStatus: string;
    billingInterval: 'month' | 'year' | null;
    seatsPurchased: number;
    hasActiveSubscription: boolean;
  };
  role: OrgRole;
  currentUserId: string;
  effectivePlan: 'free' | 'pro' | 'business';
  canManageTeam: boolean;
  canManageBilling: boolean;
  dualApproval?: DualApprovalPolicy;
  seats: {
    purchased: number;
    activeMembers: number;
    pendingInvites: number;
    used: number;
    available: number;
    freeSeats?: {
      active: number;
      pending: number;
      limit?: number;
    };
  };
  members: TeamMember[];
  invitations: TeamInvitation[];
}

import { TERMS_STORAGE_KEY, TERMS_VERSION } from '../../../lib/terms';

const ROLE_DESCRIPTIONS = [
  {
    role: 'Owner',
    desc: 'Full control over invoices, clients, team roles, seat count, and subscription billing.',
  },
  {
    role: 'Admin',
    desc: 'Manages invoices, clients, business profile, logo, and team invitations (except Admins).',
  },
  {
    role: 'Accountant (Free Seat)',
    desc: 'Creates/edits/voids invoices, marks Paid, manages tax rates, and views audit logs. No billing or team access.',
  },
  {
    role: 'Approver (Free Seat)',
    desc: 'Read-only access plus invoice approval permission. Does not count toward paid seats.',
  },
  {
    role: 'Member',
    desc: 'Creates, edits, sends, and downloads invoices, clients, and items. Deletes own drafts only.',
  },
  {
    role: 'Viewer',
    desc: 'Read-only access to browse invoices, verify totals, download PDFs, and export CSV ledgers.',
  },
];

export default function TeamSettingsPage() {
  const { data: session, isPending: isSessionPending } = useSession();

  const [team, setTeam] = useState<TeamResponse | null>(null);
  const [workspaces, setWorkspaces] = useState<WorkspaceSummary[]>([]);
  const [wsMenuOpen, setWsMenuOpen] = useState<boolean>(false);
  const [switchingOrgId, setSwitchingOrgId] = useState<string | null>(null);
  const wsMenuRef = useRef<HTMLDivElement>(null);

  const [loading, setLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [orgName, setOrgName] = useState<string>('');
  const [savingName, setSavingName] = useState<boolean>(false);

  const [inviteEmail, setInviteEmail] = useState<string>('');
  const [inviteRole, setInviteRole] = useState<InvitableRole>('member');
  const [inviting, setInviting] = useState<boolean>(false);
  const [seatLimitHit, setSeatLimitHit] = useState<boolean>(false);

  const [targetSeats, setTargetSeats] = useState<number>(BUSINESS_INCLUDED_SEATS);
  const [updatingSeats, setUpdatingSeats] = useState<boolean>(false);
  const [upgradeInterval, setUpgradeInterval] = useState<BillingInterval>('year');
  const [upgrading, setUpgrading] = useState<boolean>(false);
  const [termsAccepted, setTermsAccepted] = useState<boolean>(false);
  const termsCheckboxRef = useRef<HTMLInputElement>(null);

  const [daEnabled, setDaEnabled] = useState<boolean>(false);
  const [daThresholdDollars, setDaThresholdDollars] = useState<string>('5000');
  const [daRequireDiff, setDaRequireDiff] = useState<boolean>(true);
  const [daCurrencyCode, setDaCurrencyCode] = useState<string>('USD');
  const [savingDa, setSavingDa] = useState<boolean>(false);

  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [pendingRemoveMember, setPendingRemoveMember] = useState<{
    id: string;
    label: string;
    isSelf: boolean;
  } | null>(null);
  const [removingMember, setRemovingMember] = useState<boolean>(false);
  const cancelRemoveBtnRef = useRef<HTMLButtonElement>(null);
  const removeTriggerRef = useRef<HTMLButtonElement | null>(null);
  const activePromoCode = useSyncExternalStore(
    subscribePromoChange,
    getActivePromoCodeSnapshot,
    getActivePromoServerSnapshot
  );
  const activePromo = normalizePromoCode(activePromoCode);
  const bizMonthlyCents = computePlanCostCents('business', 'month', BUSINESS_INCLUDED_SEATS).totalCents;
  const bizYearlyCents = computePlanCostCents('business', 'year', BUSINESS_INCLUDED_SEATS).totalCents;
  const bizMonthlyDiscounted = applyPromoDiscountCents(bizMonthlyCents, activePromo);
  const bizYearlyDiscounted = applyPromoDiscountCents(bizYearlyCents, activePromo);
  const bizYearlyMonthlyDiscounted = Math.round(bizYearlyDiscounted / 12);
  const bizExtraSeatYearly = applyPromoDiscountCents(
    PLAN_PRICING.business.extraSeatYearlyCents!,
    activePromo
  );
  const bizExtraSeatYearlyMonthly = Math.round(bizExtraSeatYearly / 12);
  const bizExtraSeatMonthly = applyPromoDiscountCents(
    PLAN_PRICING.business.extraSeatMonthlyCents!,
    activePromo
  );

  useEffect(() => {
    if (!wsMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (wsMenuRef.current && !wsMenuRef.current.contains(e.target as Node)) {
        setWsMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setWsMenuOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [wsMenuOpen]);

  const loadTeam = useCallback(async () => {
    setLoadError(null);
    try {
      const [teamRes, wsRes] = await Promise.all([
        fetch('/api/v1/team', {
          cache: 'no-store',
          credentials: 'same-origin',
        }),
        fetch('/api/v1/workspace', {
          cache: 'no-store',
          credentials: 'same-origin',
        }).catch(() => null),
      ]);
      if (!teamRes.ok) {
        const errData = await teamRes.json().catch(() => ({}));
        setLoadError(
          (errData as { message?: string }).message ||
            `Could not load team settings (HTTP ${teamRes.status}).`
        );
      } else {
        const data: TeamResponse = await teamRes.json();
        setTeam(data);
        setOrgName(data.organization.name);
        setTargetSeats(Math.max(BUSINESS_INCLUDED_SEATS, data.seats.purchased));
        if (data.dualApproval) {
          const scale = 10 ** currencyMinorDigits(data.dualApproval.currencyCode || 'USD');
          setDaEnabled(data.dualApproval.enabled);
          setDaThresholdDollars(String(Math.round(data.dualApproval.thresholdMu / scale)));
          setDaRequireDiff(data.dualApproval.requireDifferentApprover);
          if (data.dualApproval.currencyCode) {
            setDaCurrencyCode(data.dualApproval.currencyCode);
          }
        }
      }
      if (wsRes && wsRes.ok) {
        const wsData = (await wsRes.json().catch(() => null)) as WorkspaceApiResponse | null;
        if (wsData?.workspaces) {
          setWorkspaces(wsData.workspaces);
        }
      }
    } catch {
      setLoadError('Network error while loading team settings. Please try again.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isSessionPending || !session?.user) return;
    let alive = true;
    void Promise.all([
      fetch('/api/v1/team', {
        cache: 'no-store',
        credentials: 'same-origin',
      }),
      fetch('/api/v1/workspace', {
        cache: 'no-store',
        credentials: 'same-origin',
      }).catch(() => null),
    ])
      .then(async ([res, wsRes]) => {
        if (!alive) return;
        if (!res.ok) {
          const errData = await res.json().catch(() => ({}));
          setLoadError(
            (errData as { message?: string }).message ||
              `Could not load team settings (HTTP ${res.status}).`
          );
        } else {
          const data: TeamResponse = await res.json();
          setTeam(data);
          setOrgName(data.organization.name);
          setTargetSeats(Math.max(BUSINESS_INCLUDED_SEATS, data.seats.purchased));
          if (data.dualApproval) {
            const scale = 10 ** currencyMinorDigits(data.dualApproval.currencyCode || 'USD');
            setDaEnabled(data.dualApproval.enabled);
            setDaThresholdDollars(String(Math.round(data.dualApproval.thresholdMu / scale)));
            setDaRequireDiff(data.dualApproval.requireDifferentApprover);
            if (data.dualApproval.currencyCode) {
              setDaCurrencyCode(data.dualApproval.currencyCode);
            }
          }
          setLoadError(null);
        }
        if (wsRes && wsRes.ok) {
          const wsData = (await wsRes.json().catch(() => null)) as WorkspaceApiResponse | null;
          if (alive && wsData?.workspaces) {
            setWorkspaces(wsData.workspaces);
          }
        }
        setLoading(false);
      })
      .catch(() => {
        if (alive) {
          setLoadError('Network error while loading team settings. Please try again.');
          setLoading(false);
        }
      });
    return () => {
      alive = false;
    };
  }, [isSessionPending, session?.user]);

  const handleSwitchWorkspace = async (organizationId: string, name: string) => {
    if (organizationId === team?.organization.id) {
      setWsMenuOpen(false);
      return;
    }
    setFeedback(null);
    setSeatLimitHit(false);
    setSwitchingOrgId(organizationId);
    try {
      const res = await fetch('/api/v1/workspace/switch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ organizationId }),
      });
      const data = (await res.json().catch(() => ({}))) as { message?: string };
      if (!res.ok) {
        setFeedback({ kind: 'err', text: data.message || 'Could not switch workspace.' });
        return;
      }
      clearCloudWorkspaceCache(session?.user?.id);
      if (session?.user?.id) {
        void warmCloudWorkspaceCache(session.user.id);
      }
      setWsMenuOpen(false);
      await loadTeam();
      setFeedback({ kind: 'ok', text: `Switched active workspace to ${name}.` });
    } catch {
      setFeedback({ kind: 'err', text: 'Network error switching workspace. Please try again.' });
    } finally {
      setSwitchingOrgId(null);
    }
  };

  const handleRenameWorkspace = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!orgName.trim()) return;
    setSavingName(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/v1/workspace', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ name: orgName.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFeedback({ kind: 'err', text: data.message || 'Could not update workspace name.' });
      } else {
        setFeedback({ kind: 'ok', text: 'Workspace name saved.' });
        await loadTeam();
      }
    } catch {
      setFeedback({ kind: 'err', text: 'Network error while saving workspace name. Please try again.' });
    } finally {
      setSavingName(false);
    }
  };

  const handleSaveDualApproval = async () => {
    setSavingDa(true);
    setFeedback(null);
    const parsedDollars = Math.max(0, Number(daThresholdDollars) || 0);
    try {
      const res = await fetch('/api/v1/team/approval-policy', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          enabled: daEnabled,
          thresholdDollars: parsedDollars,
          requireDifferentApprover: daRequireDiff,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        dualApproval?: DualApprovalPolicy;
        message?: string;
      };
      if (!res.ok) {
        setFeedback({
          kind: 'err',
          text: data.message || 'Could not update Dual Approval guardrail.',
        });
      } else {
        if (data.dualApproval) {
          const scale =
            10 ** currencyMinorDigits(data.dualApproval.currencyCode || daCurrencyCode || 'USD');
          setDaEnabled(data.dualApproval.enabled);
          setDaThresholdDollars(String(Math.round(data.dualApproval.thresholdMu / scale)));
          setDaRequireDiff(data.dualApproval.requireDifferentApprover);
          if (data.dualApproval.currencyCode) {
            setDaCurrencyCode(data.dualApproval.currencyCode);
          }
        }
        setFeedback({
          kind: 'ok',
          text: daEnabled
            ? `Dual Approval guardrail enabled for invoices >= $${parsedDollars.toLocaleString('en-US')}.`
            : 'Dual Approval guardrail paused.',
        });
      }
    } catch {
      setFeedback({
        kind: 'err',
        text: 'Network error while saving Dual Approval guardrail.',
      });
    } finally {
      setSavingDa(false);
    }
  };

  const requiresTermsConsent = Boolean(team && !team.organization.hasActiveSubscription);
  const hasConsent = !requiresTermsConsent || termsAccepted;

  const handleUpgradeBusiness = async () => {
    if (!hasConsent) {
      setFeedback({
        kind: 'err',
        text: 'Please accept the Terms of Service (v2.0), Privacy Policy, Cookie Policy, and Refund Policy before starting checkout.',
      });
      termsCheckboxRef.current?.focus();
      return;
    }
    setUpgrading(true);
    setFeedback(null);
    try {
      const promoSource = activePromo ? getActivePromoSource() : null;
      const res = await fetch('/api/billing/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          plan: 'business',
          interval: upgradeInterval,
          seats: 3,
          ...(activePromo ? { promoCode: activePromo.code } : {}),
          ...(promoSource ? { promoSource } : {}),
          ...(termsAccepted ? { acceptedTermsVersion: TERMS_VERSION } : {}),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.url) {
        setFeedback({ kind: 'err', text: data.message || 'Unable to start Business checkout.' });
        setUpgrading(false);
        return;
      }
      if (data.action !== 'portal') {
        const checkoutCents =
          upgradeInterval === 'year' ? bizYearlyDiscounted : bizMonthlyDiscounted;
        trackBeginCheckout({
          plan: 'business',
          interval: upgradeInterval,
          seats: BUSINESS_INCLUDED_SEATS,
          valueUsd: checkoutCents / 100,
          coupon: activePromo?.code ?? null,
        });
      }
      window.location.assign(data.url);
    } catch {
      setFeedback({ kind: 'err', text: 'Network error starting checkout.' });
      setUpgrading(false);
    }
  };

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inviteEmail.trim()) return;
    setInviting(true);
    setSeatLimitHit(false);
    setFeedback(null);
    try {
      const res = await fetch('/api/v1/team/invitations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ email: inviteEmail.trim(), role: inviteRole }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (data.error === 'seat_limit_reached' && !isFreeSeatRole(inviteRole)) {
          setSeatLimitHit(true);
        }
        setFeedback({ kind: 'err', text: data.message || 'Could not send invitation.' });
      } else {
        setInviteEmail('');
        setFeedback({
          kind: 'ok',
          text: data.emailDelivered
            ? `Invitation emailed to ${data.invitation.email}.`
            : `Invitation created for ${data.invitation.email}. Copy and share the invite link below.`,
        });
        await loadTeam();
      }
    } catch {
      setFeedback({ kind: 'err', text: 'Network error while sending invitation. Please try again.' });
    } finally {
      setInviting(false);
    }
  };

  const handleUpdateSeats = async (nextSeats: number) => {
    setUpdatingSeats(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/billing/seats', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ seats: nextSeats }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFeedback({ kind: 'err', text: data.message || 'Could not update seat count.' });
      } else {
        setSeatLimitHit(false);
        setFeedback({
          kind: 'ok',
          text: `Workspace updated to ${data.seatsPurchased} seats (prorated automatically by Dodo Payments).`,
        });
        await loadTeam();
      }
    } catch {
      setFeedback({ kind: 'err', text: 'Network error while updating seats. Please try again.' });
    } finally {
      setUpdatingSeats(false);
    }
  };

  const handleRoleChange = async (memberId: string, role: InvitableRole) => {
    setFeedback(null);
    try {
      const res = await fetch(`/api/v1/team/members/${memberId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ role }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFeedback({ kind: 'err', text: data.message || 'Could not update role.' });
      } else {
        setFeedback({ kind: 'ok', text: 'Member role updated.' });
        await loadTeam();
      }
    } catch {
      setFeedback({ kind: 'err', text: 'Network error while updating member role. Please try again.' });
    }
  };

  const removeDialogRef = useRef<HTMLDivElement>(null);

  const closeRemoveDialog = useCallback(() => {
    if (removingMember) return;
    setPendingRemoveMember(null);
    const trigger = removeTriggerRef.current;
    if (trigger) {
      requestAnimationFrame(() => trigger.focus());
    }
  }, [removingMember]);

  useDialogA11y(Boolean(pendingRemoveMember), closeRemoveDialog, removeDialogRef);

  useEffect(() => {
    if (!pendingRemoveMember) return;
    cancelRemoveBtnRef.current?.focus();
  }, [pendingRemoveMember]);

  const handleConfirmRemoveMember = async () => {
    if (!pendingRemoveMember) return;
    const { id, label, isSelf } = pendingRemoveMember;
    setRemovingMember(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/v1/team/members/${id}`, {
        method: 'DELETE',
        credentials: 'same-origin',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFeedback({ kind: 'err', text: data.message || 'Could not remove member.' });
      } else {
        setFeedback({
          kind: 'ok',
          text: isSelf ? 'You left the workspace.' : `${label} removed from workspace.`,
        });
        setPendingRemoveMember(null);
        await loadTeam();
      }
    } catch {
      setFeedback({ kind: 'err', text: 'Network error while removing member. Please try again.' });
    } finally {
      setRemovingMember(false);
    }
  };

  const handleRevokeInvite = async (inviteId: string) => {
    setFeedback(null);
    try {
      const res = await fetch(`/api/v1/team/invitations/${inviteId}`, {
        method: 'DELETE',
        credentials: 'same-origin',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFeedback({ kind: 'err', text: data.message || 'Could not revoke invitation.' });
      } else {
        setFeedback({ kind: 'ok', text: 'Invitation revoked and seat freed.' });
        await loadTeam();
      }
    } catch {
      setFeedback({ kind: 'err', text: 'Network error while revoking invitation. Please try again.' });
    }
  };

  const copyInviteLink = async (inviteId: string) => {
    const url = `${window.location.origin}/invite/${inviteId}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedId(inviteId);
      setTimeout(() => setCopiedId(null), 2000);
    } catch {
      setFeedback({
        kind: 'err',
        text: `Could not access clipboard automatically. Share this invite URL manually: ${url}`,
      });
    }
  };

  if (isSessionPending || (session?.user && loading)) {
    return (
      <main id="main-content" className="min-h-screen bg-[#F5F8F5] flex items-center justify-center text-xs text-[#4A5D52] gap-2">
        <Loader2 className="w-4 h-4 animate-spin text-[#112A1F]" />
        <span>Loading team settings...</span>
      </main>
    );
  }

  if (session?.user && loadError && !team) {
    return (
      <main id="main-content" className="min-h-screen bg-[#F5F8F5] flex flex-col items-center justify-center p-6 text-center space-y-4">
        <div className="w-12 h-12 rounded-2xl bg-amber-50 border border-amber-200 flex items-center justify-center shadow-2xs">
          <AlertTriangle className="w-6 h-6 text-amber-700" />
        </div>
        <h1 className="text-xl font-bold text-[#0D1912]">Unable to load team settings</h1>
        <p className="text-xs text-[#4A5D52] max-w-sm leading-relaxed">{loadError}</p>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => {
              setLoading(true);
              void loadTeam();
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-[#112A1F] hover:bg-[#1B3E2E] text-[#9FE870] text-xs font-bold rounded-full cursor-pointer transition-colors"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Retry</span>
          </button>
          <Link
            href="/"
            className="px-4 py-2.5 border border-[#D4DFD7] bg-white hover:bg-[#EFF5F0] text-[#0D1912] text-xs font-semibold rounded-full transition-colors"
          >
            Back to Workspace
          </Link>
        </div>
      </main>
    );
  }

  if (!session?.user || !team) {
    return (
      <main id="main-content" className="min-h-screen bg-[#F5F8F5] flex flex-col items-center justify-center p-6 text-center space-y-4">
        <div className="w-12 h-12 rounded-2xl bg-white border border-[#D4DFD7] flex items-center justify-center shadow-2xs">
          <Users className="w-6 h-6 text-[#112A1F]" />
        </div>
        <h1 className="font-display text-2xl font-extrabold text-[#0D1912]">Sign in to manage your team</h1>
        <p className="text-xs text-[#4A5D52] max-w-sm leading-relaxed">
          Sign in to invite teammates, manage workspace roles, or upgrade to the Business plan.
        </p>
        <Link
          href="/login?next=/settings/team"
          className="px-5 py-2.5 bg-[#9FE870] hover:bg-[#B1F087] text-[#0B1F16] text-xs font-bold rounded-full transition-colors"
        >
          Sign in
        </Link>
      </main>
    );
  }

  const isBusiness = team.effectivePlan === 'business';
  const hasExistingTeamAccess = team.members.length > 1 || team.invitations.length > 0;
  const allocatedSeats = team.seats.activeMembers + team.seats.pendingInvites;
  const minAdjustableSeats = Math.max(BUSINESS_INCLUDED_SEATS, allocatedSeats);
  const extraSeatRate = team.organization.billingInterval === 'year' ? '$60/yr' : '$7/mo';
  const isPaidActiveSubscription =
    team.organization.hasActiveSubscription &&
    team.organization.subscriptionStatus === 'active';
  const canAdjustSeats = team.canManageBilling && isPaidActiveSubscription;
  const seatStatusNotice =
    team.organization.subscriptionStatus === 'trialing'
      ? 'Paid seat changes unlock once your 7-day free trial activates into a paid Business subscription.'
      : team.organization.subscriptionStatus === 'past_due'
        ? 'Your Business subscription is past due. Update your payment method before adjusting seats.'
        : null;

  return (
    <VoltAppShell
      active="team"
      workspaceCount={workspaces.length}
      initialPlan={team.effectivePlan}
    >
      <main id="main-content" className="flex-1 max-w-5xl w-full mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-bold tracking-tight text-slate-900">
                Team &amp; Seats
              </h1>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-slate-100 border border-slate-200 text-[11px] font-semibold text-slate-700">
                <Building2 className="w-3 h-3 text-slate-500 shrink-0" />
                <span>{team.organization.name}</span>
                <span className="text-slate-400">·</span>
                <span className="capitalize text-slate-600">{team.role}</span>
              </span>
            </div>
            <p className="text-xs text-slate-600">
              Collaborate on shared invoices, clients, and templates with role-based permissions.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            {workspaces.length > 1 && (
              <div ref={wsMenuRef} className="relative shrink-0">
                <button
                  type="button"
                  aria-label="Switch active workspace"
                  aria-haspopup="menu"
                  aria-expanded={wsMenuOpen}
                  disabled={switchingOrgId !== null}
                  onClick={() => setWsMenuOpen((prev) => !prev)}
                  className="inline-flex items-center gap-2 px-3.5 py-2 min-h-[38px] rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800 shadow-2xs transition-colors cursor-pointer disabled:opacity-60"
                >
                  {switchingOrgId ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-700 shrink-0" />
                  ) : (
                    <Building2 className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                  )}
                  <span className="max-w-[180px] truncate">{team.organization.name}</span>
                  <ChevronDown className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                </button>

                {wsMenuOpen && (
                  <div
                    role="menu"
                    aria-label="Workspaces"
                    className="absolute right-0 mt-2 w-72 bg-white border border-slate-200 rounded-xl shadow-xl z-40 p-1.5 space-y-1 text-xs"
                  >
                    <p className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                      Switch Workspace ({workspaces.length})
                    </p>
                    {workspaces.map((wsItem) => {
                      const isActive = wsItem.id === team.organization.id;
                      return (
                        <button
                          key={wsItem.id}
                          type="button"
                          role="menuitem"
                          disabled={switchingOrgId !== null}
                          onClick={() => void handleSwitchWorkspace(wsItem.id, wsItem.name)}
                          className={`w-full px-2.5 py-2 rounded-lg text-left flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                            isActive
                              ? 'bg-emerald-50/80 border border-emerald-200 text-slate-900 font-semibold'
                              : 'text-slate-700 hover:bg-slate-50'
                          }`}
                        >
                          <div className="min-w-0">
                            <p className="truncate font-semibold text-slate-900">{wsItem.name}</p>
                            <p className="text-[10px] text-slate-500 capitalize">
                              {wsItem.effectivePlan} · {wsItem.role}
                            </p>
                          </div>
                          {isActive && <Check className="w-3.5 h-3.5 text-emerald-700 shrink-0" />}
                        </button>
                      );
                    })}
                    <div className="pt-1 mt-1 border-t border-slate-100">
                      <Link
                        href="/workspaces"
                        role="menuitem"
                        onClick={() => setWsMenuOpen(false)}
                        className="w-full px-2.5 py-2 rounded-lg text-left text-xs font-bold text-[#1A6E35] hover:bg-emerald-50/70 flex items-center justify-between transition-colors"
                      >
                        <span>All Client Workspaces →</span>
                      </Link>
                    </div>
                  </div>
                )}
              </div>
            )}

            {isBusiness && (
              <div className="inline-flex items-center gap-2 px-3.5 py-2 bg-white border border-slate-200 rounded-xl text-xs shadow-2xs">
                <Users className="w-3.5 h-3.5 text-emerald-700" />
                <span className="font-semibold font-mono tabular-nums text-slate-900">
                  {team.seats.used} / {team.seats.purchased} seats used
                </span>
                <span className="text-slate-500 tabular-nums">({team.seats.available} open)</span>
              </div>
            )}
          </div>
        </div>

        {feedback && (
          <div
            role="status"
            className={`p-3.5 rounded-xl border text-xs font-medium ${
              feedback.kind === 'ok'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-rose-50 border-rose-200 text-rose-800'
            }`}
          >
            {feedback.text}
          </div>
        )}

        {/* Non-Business Gate (inviting & seat scaling require Business, while existing members remain manageable below) */}
        {!isBusiness ? (
          <section className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 space-y-6 shadow-2xs">
            {hasExistingTeamAccess && (
              <div
                role="status"
                className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-950 text-xs leading-relaxed"
              >
                <strong>Business plan is currently inactive.</strong> Existing teammates and pending
                invitations remain visible below so you can review or remove access at any time. Upgrade
                back to Business to invite new members or expand team seats.
              </div>
            )}
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
              <div className="space-y-2 max-w-xl">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200 rounded-full">
                    <Building2 className="w-3 h-3" />
                    <span>Business Plan Feature</span>
                  </div>
                  {activePromo && (
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-bold bg-emerald-700 text-white rounded-full">
                      <span>{activePromo.percentOff}% Off Applied ({activePromo.code})</span>
                    </span>
                  )}
                </div>
                <h2 className="text-xl font-bold text-slate-900">
                  Invite teammates &amp; accountants with Business
                </h2>
                <p className="text-xs text-slate-600 leading-relaxed">
                  {upgradeInterval === 'year' ? (
                    activePromo ? (
                      <>
                        <span className="line-through text-slate-400 mr-1.5">$28/mo ($336/yr)</span>
                        <strong className="text-emerald-800">
                          {formatUsdCents(bizYearlyMonthlyDiscounted)}/mo billed yearly ({formatUsdCents(bizYearlyDiscounted)}/yr · {activePromo.percentOff}% off with {activePromo.code})
                        </strong>{' '}
                        with <strong>3 team seats included</strong>. Extra seats {formatUsdCents(bizExtraSeatYearly)}/yr ({formatUsdCents(bizExtraSeatYearlyMonthly)}/mo) each.
                      </>
                    ) : (
                      <>
                        <strong>$28/mo billed yearly ($336/yr · Save 20%)</strong> with{' '}
                        <strong>3 team seats included</strong>. Add extra seats anytime for $60/yr ($5/mo) per seat.
                      </>
                    )
                  ) : activePromo ? (
                    <>
                      <span className="line-through text-slate-400 mr-1.5">$35/month</span>
                      <strong className="text-emerald-800">
                        {formatUsdCents(bizMonthlyDiscounted)}/month
                      </strong>{' '}
                      (or <strong>{formatUsdCents(bizYearlyDiscounted)}/year · {activePromo.percentOff}% off with {activePromo.code}</strong>) with{' '}
                      <strong>3 team seats included</strong>. Extra seats {formatUsdCents(bizExtraSeatMonthly)}/mo each.
                    </>
                  ) : (
                    <>
                      Starts at <strong>$35/month</strong> (or <strong>$336/year · Save 20%</strong>) with{' '}
                      <strong>3 team seats included</strong>. Add extra seats anytime for $7/mo per seat.
                    </>
                  )}
                </p>
              </div>
              {team.canManageBilling ? (
                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 shrink-0">
                  <div
                    role="group"
                    aria-label="Business billing interval"
                    className="inline-flex items-center justify-center bg-slate-100 p-1 rounded-xl border border-slate-200 text-xs font-semibold"
                  >
                    <button
                      type="button"
                      aria-pressed={upgradeInterval === 'month'}
                      onClick={() => setUpgradeInterval('month')}
                      className={`px-3 py-1.5 rounded-lg transition-colors cursor-pointer ${
                        upgradeInterval === 'month'
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Monthly
                    </button>
                    <button
                      type="button"
                      aria-pressed={upgradeInterval === 'year'}
                      onClick={() => setUpgradeInterval('year')}
                      className={`px-3 py-1.5 rounded-lg transition-colors inline-flex items-center gap-1.5 cursor-pointer ${
                        upgradeInterval === 'year'
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      <span>Yearly</span>
                      <span className="px-1.5 py-0.5 text-[10px] font-bold bg-emerald-100 text-emerald-800 rounded-full">
                        Save 20%
                      </span>
                    </button>
                  </div>

                  <button
                    type="button"
                    disabled={upgrading}
                    onClick={() => void handleUpgradeBusiness()}
                    className="shrink-0 px-5 py-2.5 bg-[#047857] hover:bg-[#065F46] text-white text-xs font-semibold rounded-xl inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60 transition-colors shadow-xs whitespace-nowrap"
                  >
                    {upgrading ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <>
                        <span>
                          Upgrade to Business —{' '}
                          {upgradeInterval === 'year'
                            ? `${formatUsdCents(bizYearlyDiscounted)}/yr`
                            : `${formatUsdCents(bizMonthlyDiscounted)}/mo`}
                          {activePromo ? ` (${activePromo.code})` : ''}
                        </span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </>
                    )}
                  </button>
                </div>
              ) : (
                <Link
                  href="/pricing"
                  className="shrink-0 px-4 py-2.5 border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold rounded-xl"
                >
                  View Business Plan
                </Link>
              )}
            </div>

            {team.canManageBilling && !team.organization.hasActiveSubscription && (
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 px-4 py-3 text-left">
                <label className="flex items-start gap-2.5 text-xs text-slate-700 leading-relaxed cursor-pointer">
                  <input
                    ref={termsCheckboxRef}
                    type="checkbox"
                    checked={termsAccepted}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      setTermsAccepted(checked);
                      if (checked) {
                        setFeedback((prev) => (prev?.kind === 'err' ? null : prev));
                        try {
                          window.localStorage.setItem(
                            TERMS_STORAGE_KEY,
                            JSON.stringify({
                              version: TERMS_VERSION,
                              acceptedAt: new Date().toISOString(),
                            })
                          );
                        } catch {
                          // Ignore storage errors
                        }
                      }
                    }}
                    className="mt-0.5 h-4 w-4 rounded border-slate-400 text-[#112A1F] focus:ring-2 focus:ring-emerald-700 shrink-0 cursor-pointer"
                  />
                  <span>
                    I agree to EgretBill&apos;s{' '}
                    <Link href="/terms" target="_blank" className="text-emerald-700 underline font-medium">
                      Terms of Service (v2.0)
                    </Link>
                    ,{' '}
                    <Link href="/privacy" target="_blank" className="text-emerald-700 underline font-medium">
                      Privacy Policy
                    </Link>
                    ,{' '}
                    <Link href="/cookies" target="_blank" className="text-emerald-700 underline font-medium">
                      Cookie Policy
                    </Link>
                    , and{' '}
                    <Link href="/refund-policy" target="_blank" className="text-emerald-700 underline font-medium">
                      Refund Policy
                    </Link>{' '}
                    for checkout via Dodo Payments.
                  </span>
                </label>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 pt-4 border-t border-slate-100">
              {ROLE_DESCRIPTIONS.map((item) => (
                <div
                  key={item.role}
                  className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-1"
                >
                  <p className="text-xs font-bold text-slate-900">{item.role}</p>
                  <p className="text-[11px] text-slate-600 leading-relaxed">{item.desc}</p>
                </div>
              ))}
            </div>

            <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-600">
              <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                <span>Secured by Dodo Payments (Merchant of Record)</span>
              </span>
              <span className="hidden sm:inline text-slate-300" aria-hidden="true">·</span>
              <span>Cards, Apple Pay, Google Pay, PayPal &amp; UPI</span>
              <span className="hidden sm:inline text-slate-300" aria-hidden="true">·</span>
              <span>Automatic VAT/GST receipts · 7-day free trial for eligible new users</span>
            </div>
          </section>
        ) : (
          <>
            {/* Workspace Name & Seat Adjuster */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              {/* Workspace Name */}
              <form
                onSubmit={(e) => void handleRenameWorkspace(e)}
                className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3 shadow-2xs"
              >
                <div className="flex items-center gap-2">
                  <Building2 className="w-4 h-4 text-slate-600" />
                  <h2 className="text-sm font-bold text-slate-900">Workspace Name</h2>
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={orgName}
                    onChange={(e) => setOrgName(e.target.value)}
                    disabled={!team.canManageTeam}
                    maxLength={80}
                    className="flex-1 px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-700 disabled:bg-slate-50"
                  />
                  {team.canManageTeam && (
                    <button
                      type="submit"
                      disabled={savingName}
                      className="px-4 py-2 bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-semibold rounded-lg cursor-pointer disabled:opacity-60 transition-colors"
                    >
                      {savingName ? 'Saving...' : 'Save'}
                    </button>
                  )}
                </div>
              </form>

              {/* Paid Seats Adjuster */}
              <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3 shadow-2xs">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Users className="w-4 h-4 text-slate-600" />
                    <h2 className="text-sm font-bold text-slate-900">Paid Seats</h2>
                  </div>
                  <span className="text-[11px] text-slate-500">
                    3 included · +{extraSeatRate} extra seat
                  </span>
                </div>

                {canAdjustSeats ? (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-3">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          aria-label="Decrease paid seats"
                          disabled={updatingSeats || targetSeats <= minAdjustableSeats}
                          onClick={() => setTargetSeats((s) => Math.max(minAdjustableSeats, s - 1))}
                          className="w-8 h-8 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 flex items-center justify-center disabled:opacity-40 cursor-pointer"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <span className="w-10 text-center font-mono tabular-nums text-sm font-bold text-slate-900">
                          {targetSeats}
                        </span>
                        <button
                          type="button"
                          aria-label="Increase paid seats"
                          disabled={updatingSeats || targetSeats >= MAX_BUSINESS_SEATS}
                          onClick={() => setTargetSeats((s) => s + 1)}
                          className="w-8 h-8 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 flex items-center justify-center disabled:opacity-40 cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <button
                        type="button"
                        disabled={
                          updatingSeats ||
                          targetSeats === team.seats.purchased ||
                          targetSeats < minAdjustableSeats
                        }
                        onClick={() => void handleUpdateSeats(targetSeats)}
                        className="px-4 py-2 bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-semibold rounded-lg cursor-pointer disabled:opacity-50 transition-colors"
                      >
                        {updatingSeats ? 'Updating...' : 'Update Seats'}
                      </button>
                    </div>
                    {team.seats.pendingInvites > 0 && (
                      <p className="text-[11px] text-slate-500">
                        {team.seats.activeMembers} active + {team.seats.pendingInvites} pending{' '}
                        {team.seats.pendingInvites === 1 ? 'invite' : 'invites'} ({allocatedSeats} allocated).
                        Revoke pending invitations below to reduce seats further.
                      </p>
                    )}
                  </div>
                ) : (
                  <div className="space-y-2">
                    <p className="text-xs text-slate-600 tabular-nums">
                      {team.seats.purchased} paid seats ({team.seats.activeMembers} active,{' '}
                      {team.seats.pendingInvites} pending).
                    </p>
                    {team.canManageBilling && team.organization.hasActiveSubscription && seatStatusNotice && (
                      <p className="text-[11px] text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-2 leading-relaxed">
                        {seatStatusNotice}{' '}
                        <Link href="/settings/billing" className="font-semibold underline hover:text-amber-950">
                          Manage billing
                        </Link>
                      </p>
                    )}
                  </div>
                )}
                {team.seats.freeSeats && (() => {
                  const freeLimit = team.seats.freeSeats.limit ?? MAX_FREE_OBSERVER_SEATS;
                  const freeUsed = team.seats.freeSeats.active + team.seats.freeSeats.pending;
                  return (
                    <p className="text-[11px] text-emerald-700 font-medium tabular-nums">
                      {freeUsed} / {freeLimit} free seats used ({team.seats.freeSeats.active} active,{' '}
                      {team.seats.freeSeats.pending} pending Accountant &amp; Approver).
                    </p>
                  );
                })()}
              </div>
            </div>

            {/* Invite Teammate Form */}
            {team.canManageTeam && (
              <section className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3 shadow-2xs">
                <div className="flex items-center gap-2">
                  <UserPlus className="w-4 h-4 text-emerald-700" />
                  <h2 className="text-sm font-bold text-slate-900">Invite a Teammate</h2>
                </div>
                <form
                  onSubmit={(e) => void handleInvite(e)}
                  className="flex flex-col sm:flex-row gap-2.5"
                >
                  <div className="relative flex-1">
                    <Mail className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="email"
                      required
                      value={inviteEmail}
                      onChange={(e) => setInviteEmail(e.target.value)}
                      placeholder="teammate@company.com"
                      className="w-full pl-9 pr-3 py-2.5 text-xs border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-700"
                    />
                  </div>
                  <select
                    value={inviteRole}
                    onChange={(e) =>
                      setInviteRole(e.target.value as InvitableRole)
                    }
                    aria-label="Member role"
                    className="px-3 py-2.5 text-xs border border-slate-300 rounded-lg bg-white font-semibold text-slate-800"
                  >
                    <option value="member">Member (Create &amp; Edit)</option>
                    <option value="accountant">{ROLE_LABELS.accountant}</option>
                    <option value="approver">{ROLE_LABELS.approver}</option>
                    <option value="viewer">Viewer (Read-only)</option>
                    {team.role === 'owner' && <option value="admin">Admin (Manage Team)</option>}
                  </select>
                  <button
                    type="submit"
                    disabled={inviting}
                    className="px-4 py-2.5 bg-[#047857] hover:bg-[#065F46] text-white text-xs font-semibold rounded-lg inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60 transition-colors"
                  >
                    {inviting ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <UserPlus className="w-3.5 h-3.5" />
                    )}
                    <span>Send Invite</span>
                  </button>
                </form>

                {seatLimitHit && team.canManageBilling && team.organization.hasActiveSubscription && (
                  canAdjustSeats ? (
                    <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-amber-950">
                      <span>
                        All {team.seats.purchased} seats are full. Add 1 extra seat (+{extraSeatRate}, prorated) to
                        invite this teammate right away.
                      </span>
                      <button
                        type="button"
                        disabled={updatingSeats}
                        onClick={() => void handleUpdateSeats(team.seats.purchased + 1)}
                        className="shrink-0 px-3.5 py-2 bg-[#0F172A] hover:bg-slate-800 text-white font-semibold rounded-lg cursor-pointer"
                      >
                        + Add 1 Seat ({extraSeatRate})
                      </button>
                    </div>
                  ) : (
                    <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-amber-950">
                      <span>
                        All {team.seats.purchased} seats are full.{' '}
                        {seatStatusNotice || 'Seat adjustments require an active paid Business subscription.'}
                      </span>
                      <Link
                        href="/settings/billing"
                        className="shrink-0 px-3.5 py-2 bg-[#0F172A] hover:bg-slate-800 text-white font-semibold rounded-lg text-center"
                      >
                        Billing Settings
                      </Link>
                    </div>
                  )
                )}
              </section>
            )}
          </>
        )}

        {/* Members List — ALWAYS visible for Business OR any downgraded workspace with existing teammates */}
        {(isBusiness || hasExistingTeamAccess) && (
          <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-2xs">
            <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-900">
                Team Members ({team.members.length})
              </h2>
            </div>
            <div className="divide-y divide-slate-100">
              {team.members.map((m) => {
                const canEditRole =
                  isBusiness &&
                  m.role !== 'owner' &&
                  !m.isSelf &&
                  (team.role === 'owner' || (team.role === 'admin' && m.role !== 'admin'));
                const canRemove =
                  m.role !== 'owner' &&
                  (m.isSelf ||
                    team.role === 'owner' ||
                    (team.role === 'admin' && m.role !== 'admin'));

                return (
                  <div
                    key={m.id}
                    className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-slate-900 truncate">
                        {m.name || m.email}{' '}
                        {m.isSelf && <span className="text-slate-400 font-normal">(you)</span>}
                      </p>
                      <p className="text-slate-500 truncate">{m.email}</p>
                    </div>
                    <div className="flex items-center gap-2.5 shrink-0">
                      {canEditRole ? (
                        <select
                          value={m.role}
                          aria-label={`Role for ${m.email}`}
                          onChange={(e) =>
                            void handleRoleChange(
                              m.id,
                              e.target.value as InvitableRole
                            )
                          }
                          className="px-2.5 py-1.5 text-xs font-semibold border border-slate-300 rounded-lg bg-white text-slate-800"
                        >
                          <option value="member">Member</option>
                          <option value="accountant">{ROLE_LABELS.accountant}</option>
                          <option value="approver">{ROLE_LABELS.approver}</option>
                          <option value="viewer">Viewer</option>
                          {team.role === 'owner' && <option value="admin">Admin</option>}
                        </select>
                      ) : (
                        <span className="px-2.5 py-1 text-[11px] font-semibold bg-slate-100 text-slate-700 border border-slate-200 rounded-full">
                          {ROLE_LABELS[m.role] ?? m.role}
                        </span>
                      )}

                      {canRemove && (
                        <button
                          type="button"
                          onClick={(e) => {
                            removeTriggerRef.current = e.currentTarget;
                            setPendingRemoveMember({ id: m.id, label: m.email, isSelf: m.isSelf });
                          }}
                          className="p-2 text-slate-400 hover:text-rose-700 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                          aria-label={m.isSelf ? 'Leave workspace' : `Remove ${m.email}`}
                          title={m.isSelf ? 'Leave workspace' : 'Remove member'}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* Pending Invitations — ALWAYS visible if any exist so Owners can revoke even after downgrade */}
        {team.invitations.length > 0 && (
          <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-2xs">
            <div className="px-5 py-3.5 border-b border-slate-100">
              <h2 className="text-sm font-bold text-slate-900">
                Pending Invitations ({team.invitations.length})
              </h2>
            </div>
            <div className="divide-y divide-slate-100">
              {team.invitations.map((inv) => {
                const canRevoke =
                  team.canManageTeam && (team.role === 'owner' || inv.role !== 'admin');
                return (
                  <div
                    key={inv.id}
                    className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                  >
                    <div>
                      <p className="font-semibold text-slate-900">{inv.email}</p>
                      <p className="text-slate-500">
                        Role:{' '}
                        <span className="font-semibold">
                          {inv.role in ROLE_LABELS
                            ? ROLE_LABELS[inv.role as OrgRole]
                            : inv.role}
                        </span>{' '}
                        · Expires {formatSafeDate(inv.expiresAt, '—')}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      {isBusiness && (
                        <button
                          type="button"
                          onClick={() => void copyInviteLink(inv.id)}
                          className="px-3 py-1.5 border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 font-semibold rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          {copiedId === inv.id ? (
                            <>
                              <Check className="w-3 h-3 text-emerald-700" />
                              <span>Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3 h-3" />
                              <span>Copy Link</span>
                            </>
                          )}
                        </button>
                      )}
                      {canRevoke && (
                        <button
                          type="button"
                          onClick={() => void handleRevokeInvite(inv.id)}
                          className="px-3 py-1.5 border border-rose-200 text-rose-700 hover:bg-rose-50 font-semibold rounded-lg cursor-pointer"
                        >
                          Revoke
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* Dual Approval Guardrail — optional team segregation of duties over $X */}
        <section className="bg-white border border-[#D4DFD7] rounded-2xl p-6 space-y-4 shadow-[0_1px_2px_rgba(13,25,18,0.04)]">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-[#112A1F]" aria-hidden="true" />
                <h2 className="text-sm font-bold text-[#0D1912]">Dual Approval Guardrail</h2>
                <span
                  className={`font-mono text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${
                    daEnabled
                      ? 'bg-[#EBF9E1] text-[#1A6E35] border border-[#B7E999]'
                      : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {daEnabled ? 'Active' : 'Off'}
                </span>
              </div>
              <p className="text-xs text-[#4A5D52]">
                Require an approved review before high-value invoices can be sent by email or
                Autopilot. Off by default.
              </p>
            </div>
          </div>

          {team.members.length < 2 && (
            <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-950">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" aria-hidden="true" />
              <span>
                You are currently the only member in this workspace. Invite a teammate (free
                Approver or Accountant seat on Business) before enabling &ldquo;Approver must be
                different from creator&rdquo; so invoices are not blocked from sending.
              </span>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="flex items-start justify-between gap-4 rounded-xl border border-[#E4ECE6] bg-[#FBFDFB] p-3.5">
              <div className="space-y-0.5">
                <p className="text-xs font-bold text-[#0D1912]">
                  Require teammate approval over threshold
                </p>
                <p className="text-[11px] text-[#4A5D52]">
                  Blocks unapproved email &amp; Autopilot sends at or above the dollar threshold.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={daEnabled}
                aria-label="Require teammate approval over threshold"
                disabled={!isBusiness || !team.canManageTeam || savingDa}
                onClick={() => setDaEnabled((v) => !v)}
                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors cursor-pointer disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9FE870] focus-visible:ring-offset-2 ${
                  daEnabled
                    ? 'bg-[#112A1F] border-[#112A1F]'
                    : 'bg-[#DCE5DF] border-[#C5D2C9]'
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`inline-block h-4 w-4 transform rounded-full transition-transform shadow-xs ${
                    daEnabled ? 'translate-x-5.5 bg-[#9FE870]' : 'translate-x-1 bg-white'
                  }`}
                />
              </button>
            </div>

            <div className="flex items-start justify-between gap-4 rounded-xl border border-[#E4ECE6] bg-[#FBFDFB] p-3.5">
              <div className="space-y-0.5">
                <p className="text-xs font-bold text-[#0D1912]">
                  Approver must be different from creator
                </p>
                <p className="text-[11px] text-[#4A5D52]">
                  Prevents self-approval on invoices at or above the threshold.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={daRequireDiff}
                aria-label="Approver must be different from creator"
                disabled={!isBusiness || !team.canManageTeam || savingDa}
                onClick={() => setDaRequireDiff((v) => !v)}
                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors cursor-pointer disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9FE870] focus-visible:ring-offset-2 ${
                  daRequireDiff
                    ? 'bg-[#112A1F] border-[#112A1F]'
                    : 'bg-[#DCE5DF] border-[#C5D2C9]'
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`inline-block h-4 w-4 transform rounded-full transition-transform shadow-xs ${
                    daRequireDiff ? 'translate-x-5.5 bg-[#9FE870]' : 'translate-x-1 bg-white'
                  }`}
                />
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="space-y-1">
              <label className="block text-xs font-semibold text-[#0D1912]">
                Approval Threshold ({daCurrencyCode} equivalent)
                <input
                  type="number"
                  min="0"
                  step="1"
                  value={daThresholdDollars}
                  disabled={!isBusiness || !team.canManageTeam || savingDa}
                  onChange={(e) => setDaThresholdDollars(e.target.value)}
                  className="mt-1 block w-44 rounded-xl border border-[#D4DFD7] bg-[#FBFDFB] px-3 py-2 text-xs font-mono tabular-nums text-[#0D1912] focus:outline-none focus:ring-2 focus:ring-[#9FE870] disabled:opacity-60"
                />
              </label>
              <p className="text-[11px] text-[#4A5D52]">
                Applies to {daCurrencyCode} invoices at or above this amount.
              </p>
            </div>
            {team.canManageTeam && (
              <button
                type="button"
                disabled={!isBusiness || savingDa}
                onClick={() => void handleSaveDualApproval()}
                className="inline-flex items-center gap-1.5 rounded-full bg-[#112A1F] hover:bg-[#193B2C] text-[#9FE870] px-5 py-2 text-xs font-bold cursor-pointer disabled:opacity-50 transition-colors"
              >
                {savingDa && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
                Save Rule
              </button>
            )}
          </div>
        </section>

        {/* Workspace Audit Log — visible to Owner, Admin, and Accountant roles */}
        {hasPermission(team.role, 'audit:read') && (
          <WorkspaceAuditLogPanel
            organizationId={team.organization.id}
            organizationName={team.organization.name}
            members={team.members.map((m) => ({
              userId: m.userId,
              name: m.name,
              email: m.email,
            }))}
          />
        )}

        {/* Role Reference (for Business workspaces; non-business card already shows it above) */}
        {isBusiness && (
          <section className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3 shadow-2xs">
            <div className="flex items-center gap-2">
              <Shield className="w-4 h-4 text-slate-600" />
              <h2 className="text-sm font-bold text-slate-900">Workspace Role Permissions</h2>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {ROLE_DESCRIPTIONS.map((item) => (
                <div
                  key={item.role}
                  className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-1"
                >
                  <p className="text-xs font-bold text-slate-900">{item.role}</p>
                  <p className="text-[11px] text-slate-600 leading-relaxed">{item.desc}</p>
                </div>
              ))}
            </div>
          </section>
        )}
      </main>

      {pendingRemoveMember && (
        <div
          ref={removeDialogRef}
          tabIndex={-1}
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-remove-member-title"
          aria-describedby="confirm-remove-member-desc"
          onClick={(e) => {
            if (e.target === e.currentTarget) closeRemoveDialog();
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4 focus:outline-none"
        >
          <div className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-5 shadow-2xl space-y-4">
            <div className="space-y-1.5">
              <h3
                id="confirm-remove-member-title"
                className="text-sm font-bold text-slate-900"
              >
                {pendingRemoveMember.isSelf ? 'Leave workspace?' : 'Remove workspace member?'}
              </h3>
              <p
                id="confirm-remove-member-desc"
                className="text-xs text-slate-600 leading-relaxed"
              >
                {pendingRemoveMember.isSelf
                  ? 'You will lose access to this shared workspace until an admin invites you again.'
                  : `Remove ${pendingRemoveMember.label} from this workspace?`}
              </p>
            </div>
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                ref={cancelRemoveBtnRef}
                type="button"
                disabled={removingMember}
                onClick={closeRemoveDialog}
                className="px-4 py-2 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={removingMember}
                onClick={() => void handleConfirmRemoveMember()}
                className="px-4 py-2 text-xs font-semibold text-white bg-rose-700 hover:bg-rose-800 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
              >
                {removingMember
                  ? 'Removing...'
                  : pendingRemoveMember.isSelf
                    ? 'Leave workspace'
                    : 'Remove member'}
              </button>
            </div>
          </div>
        </div>
      )}
    </VoltAppShell>
  );
}
