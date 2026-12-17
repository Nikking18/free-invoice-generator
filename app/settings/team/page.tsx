'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  Check,
  Copy,
  CreditCard,
  Loader2,
  Mail,
  Minus,
  Plus,
  Shield,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import { useSession } from '../../../lib/auth-client';
import { BUSINESS_INCLUDED_SEATS, MAX_BUSINESS_SEATS } from '../../../lib/billing/plans';
import { SiteFooter } from '../../../components/SiteFooter';

interface TeamMember {
  id: string;
  userId: string;
  name: string;
  email: string;
  image: string | null;
  role: 'owner' | 'admin' | 'member' | 'viewer';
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
  role: 'owner' | 'admin' | 'member' | 'viewer';
  currentUserId: string;
  effectivePlan: 'free' | 'pro' | 'business';
  canManageTeam: boolean;
  canManageBilling: boolean;
  seats: {
    purchased: number;
    activeMembers: number;
    pendingInvites: number;
    used: number;
    available: number;
  };
  members: TeamMember[];
  invitations: TeamInvitation[];
}

const ROLE_DESCRIPTIONS = [
  {
    role: 'Owner',
    desc: 'Full control over invoices, clients, team roles, seat count, and Stripe billing.',
  },
  {
    role: 'Admin',
    desc: 'Manages invoices, clients, business profile, logo, and Member/Viewer invitations.',
  },
  {
    role: 'Member',
    desc: 'Creates, edits, and downloads invoices, clients, and items. Cannot edit business settings or billing.',
  },
  {
    role: 'Viewer (Accountant)',
    desc: 'Read-only access to browse invoices, check totals, and download PDFs.',
  },
];

export default function TeamSettingsPage() {
  const { data: session, isPending: isSessionPending } = useSession();

  const [team, setTeam] = useState<TeamResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [orgName, setOrgName] = useState<string>('');
  const [savingName, setSavingName] = useState<boolean>(false);

  const [inviteEmail, setInviteEmail] = useState<string>('');
  const [inviteRole, setInviteRole] = useState<'admin' | 'member' | 'viewer'>('member');
  const [inviting, setInviting] = useState<boolean>(false);
  const [seatLimitHit, setSeatLimitHit] = useState<boolean>(false);

  const [targetSeats, setTargetSeats] = useState<number>(BUSINESS_INCLUDED_SEATS);
  const [updatingSeats, setUpdatingSeats] = useState<boolean>(false);
  const [upgrading, setUpgrading] = useState<boolean>(false);

  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const loadTeam = useCallback(async () => {
    const res = await fetch('/api/v1/team', {
      cache: 'no-store',
      credentials: 'same-origin',
    });
    if (res.ok) {
      const data: TeamResponse = await res.json();
      setTeam(data);
      setOrgName(data.organization.name);
      setTargetSeats(Math.max(BUSINESS_INCLUDED_SEATS, data.seats.purchased));
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    if (isSessionPending || !session?.user) return;
    let alive = true;
    void fetch('/api/v1/team', {
      cache: 'no-store',
      credentials: 'same-origin',
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: TeamResponse | null) => {
        if (!alive) return;
        if (data) {
          setTeam(data);
          setOrgName(data.organization.name);
          setTargetSeats(Math.max(BUSINESS_INCLUDED_SEATS, data.seats.purchased));
        }
        setLoading(false);
      })
      .catch(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [isSessionPending, session?.user]);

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
    } finally {
      setSavingName(false);
    }
  };

  const handleUpgradeBusiness = async () => {
    setUpgrading(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/billing/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ plan: 'business', interval: 'month', seats: 3 }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.url) {
        setFeedback({ kind: 'err', text: data.message || 'Unable to start Business checkout.' });
        setUpgrading(false);
        return;
      }
      window.location.href = data.url;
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
        if (data.error === 'seat_limit_reached') {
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
          text: `Workspace updated to ${data.seatsPurchased} seats (prorated automatically by Stripe).`,
        });
        await loadTeam();
      }
    } finally {
      setUpdatingSeats(false);
    }
  };

  const handleRoleChange = async (memberId: string, role: 'admin' | 'member' | 'viewer') => {
    setFeedback(null);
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
  };

  const handleRemoveMember = async (memberId: string, label: string) => {
    if (!window.confirm(`Remove ${label} from this workspace?`)) return;
    setFeedback(null);
    const res = await fetch(`/api/v1/team/members/${memberId}`, {
      method: 'DELETE',
      credentials: 'same-origin',
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setFeedback({ kind: 'err', text: data.message || 'Could not remove member.' });
    } else {
      setFeedback({ kind: 'ok', text: `${label} removed from workspace.` });
      await loadTeam();
    }
  };

  const handleRevokeInvite = async (inviteId: string) => {
    setFeedback(null);
    const res = await fetch(`/api/v1/team/invitations/${inviteId}`, {
      method: 'DELETE',
      credentials: 'same-origin',
    });
    if (res.ok) {
      setFeedback({ kind: 'ok', text: 'Invitation revoked and seat freed.' });
      await loadTeam();
    }
  };

  const copyInviteLink = async (inviteId: string) => {
    const url = `${window.location.origin}/invite/${inviteId}`;
    await navigator.clipboard.writeText(url);
    setCopiedId(inviteId);
    setTimeout(() => setCopiedId(null), 2000);
  };

  if (isSessionPending || (session?.user && loading)) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center text-xs text-gray-500 gap-2">
        <Loader2 className="w-4 h-4 animate-spin" />
        <span>Loading team settings...</span>
      </div>
    );
  }

  if (!session?.user || !team) {
    return (
      <div className="min-h-screen bg-gray-50 flex flex-col items-center justify-center p-6 text-center space-y-4">
        <Users className="w-8 h-8 text-gray-700" />
        <h1 className="text-xl font-extrabold text-gray-900">Sign in to manage your team</h1>
        <p className="text-xs text-gray-600 max-w-sm">
          Sign in to invite teammates, manage workspace roles, or upgrade to the Business plan.
        </p>
        <Link
          href="/login?next=/settings/team"
          className="px-4 py-2 bg-gray-900 hover:bg-gray-800 text-white text-xs font-bold uppercase tracking-wider rounded-sm"
        >
          Sign in
        </Link>
      </div>
    );
  }

  const isBusiness = team.effectivePlan === 'business';
  const extraSeatRate = team.organization.billingInterval === 'year' ? '$48/yr' : '$4.99/mo';

  return (
    <div className="min-h-screen flex flex-col bg-gray-50 text-gray-900">
      <header className="bg-white border-b border-gray-200">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <Link
            href="/"
            className="inline-flex items-center gap-2 text-xs sm:text-sm font-bold text-gray-900 hover:opacity-80"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back to Workspace</span>
          </Link>
          <div className="flex items-center gap-2 text-xs font-semibold">
            <Link
              href="/settings/billing"
              className="px-3 py-1.5 rounded-sm border border-gray-200 bg-gray-50 hover:bg-gray-100 text-gray-800 inline-flex items-center gap-1.5"
            >
              <CreditCard className="w-3.5 h-3.5" />
              <span>Billing &amp; Plan</span>
            </Link>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-5xl w-full mx-auto px-4 sm:px-6 py-8 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="space-y-1">
            <h1 className="text-2xl font-extrabold tracking-tight text-gray-900">
              Team &amp; Seats
            </h1>
            <p className="text-xs text-gray-600">
              Collaborate on shared invoices, clients, and templates with role-based permissions.
            </p>
          </div>
          {isBusiness && (
            <div className="inline-flex items-center gap-2 px-3 py-1.5 bg-white border border-gray-200 rounded-sm text-xs">
              <Users className="w-3.5 h-3.5 text-emerald-700" />
              <span className="font-bold text-gray-900">
                {team.seats.used} / {team.seats.purchased} seats used
              </span>
              <span className="text-gray-500">({team.seats.available} open)</span>
            </div>
          )}
        </div>

        {feedback && (
          <div
            className={`p-3.5 rounded-sm border text-xs font-medium ${
              feedback.kind === 'ok'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-rose-50 border-rose-200 text-rose-800'
            }`}
          >
            {feedback.text}
          </div>
        )}

        {/* Non-Business Gate */}
        {!isBusiness ? (
          <section className="bg-white border-2 border-gray-900 rounded-sm p-6 sm:p-8 space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-2 max-w-xl">
                <div className="inline-flex items-center gap-1.5 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider bg-gray-100 text-gray-800 border border-gray-200 rounded-sm">
                  <Building2 className="w-3 h-3" />
                  <span>Business Plan Feature</span>
                </div>
                <h2 className="text-xl font-extrabold text-gray-900">
                  Invite teammates &amp; accountants with Business
                </h2>
                <p className="text-xs text-gray-600 leading-relaxed">
                  Starts at <strong>$19.99/month</strong> (or <strong>$192/year</strong>) with{' '}
                  <strong>3 team seats included</strong>. Add extra seats anytime for just $4.99/mo per seat.
                </p>
              </div>
              {team.canManageBilling ? (
                <button
                  type="button"
                  disabled={upgrading}
                  onClick={() => void handleUpgradeBusiness()}
                  className="shrink-0 px-5 py-2.5 bg-gray-900 hover:bg-gray-800 text-white text-xs font-bold uppercase tracking-wider rounded-sm inline-flex items-center gap-2 cursor-pointer disabled:opacity-60"
                >
                  {upgrading ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <>
                      <span>Upgrade to Business</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </>
                  )}
                </button>
              ) : (
                <Link
                  href="/pricing"
                  className="shrink-0 px-4 py-2 border border-gray-300 text-xs font-bold rounded-sm"
                >
                  View Business Plan
                </Link>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-2 border-t border-gray-100">
              {ROLE_DESCRIPTIONS.map((item) => (
                <div key={item.role} className="p-3 bg-gray-50 border border-gray-200 rounded-sm space-y-1">
                  <p className="text-xs font-bold text-gray-900">{item.role}</p>
                  <p className="text-[11px] text-gray-600 leading-relaxed">{item.desc}</p>
                </div>
              ))}
            </div>
          </section>
        ) : (
          <>
            {/* Workspace Name & Seat Adjuster */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              {/* Workspace Name */}
              <form
                onSubmit={(e) => void handleRenameWorkspace(e)}
                className="bg-white border border-gray-200 rounded-sm p-5 space-y-3"
              >
                <div className="flex items-center gap-2">
                  <Building2 className="w-4 h-4 text-gray-600" />
                  <h2 className="text-sm font-bold text-gray-900">Workspace Name</h2>
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={orgName}
                    onChange={(e) => setOrgName(e.target.value)}
                    disabled={!team.canManageTeam}
                    maxLength={80}
                    className="flex-1 px-3 py-2 text-xs border border-gray-300 rounded-sm focus:outline-none focus:border-gray-900 disabled:bg-gray-50"
                  />
                  {team.canManageTeam && (
                    <button
                      type="submit"
                      disabled={savingName}
                      className="px-3.5 py-2 bg-gray-900 hover:bg-gray-800 text-white text-xs font-bold rounded-sm cursor-pointer disabled:opacity-60"
                    >
                      {savingName ? 'Saving...' : 'Save'}
                    </button>
                  )}
                </div>
              </form>

              {/* Paid Seats Adjuster */}
              <div className="bg-white border border-gray-200 rounded-sm p-5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Users className="w-4 h-4 text-gray-600" />
                    <h2 className="text-sm font-bold text-gray-900">Paid Seats</h2>
                  </div>
                  <span className="text-[11px] text-gray-500">
                    3 included · +{extraSeatRate} extra seat
                  </span>
                </div>

                {team.canManageBilling && team.organization.hasActiveSubscription ? (
                  <div className="flex items-center justify-between gap-3">
                    <div className="inline-flex items-center gap-2">
                      <button
                        type="button"
                        aria-label="Decrease paid seats"
                        disabled={
                          updatingSeats ||
                          targetSeats <= Math.max(BUSINESS_INCLUDED_SEATS, team.seats.activeMembers)
                        }
                        onClick={() => setTargetSeats((s) => s - 1)}
                        className="w-8 h-8 rounded-sm border border-gray-300 bg-white hover:bg-gray-100 flex items-center justify-center disabled:opacity-40 cursor-pointer"
                      >
                        <Minus className="w-3.5 h-3.5" />
                      </button>
                      <span className="w-10 text-center font-mono text-sm font-bold">
                        {targetSeats}
                      </span>
                      <button
                        type="button"
                        aria-label="Increase paid seats"
                        disabled={updatingSeats || targetSeats >= MAX_BUSINESS_SEATS}
                        onClick={() => setTargetSeats((s) => s + 1)}
                        className="w-8 h-8 rounded-sm border border-gray-300 bg-white hover:bg-gray-100 flex items-center justify-center disabled:opacity-40 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <button
                      type="button"
                      disabled={updatingSeats || targetSeats === team.seats.purchased}
                      onClick={() => void handleUpdateSeats(targetSeats)}
                      className="px-3.5 py-2 bg-gray-900 hover:bg-gray-800 text-white text-xs font-bold rounded-sm cursor-pointer disabled:opacity-50"
                    >
                      {updatingSeats ? 'Updating...' : 'Update Seats'}
                    </button>
                  </div>
                ) : (
                  <p className="text-xs text-gray-600">
                    {team.seats.purchased} paid seats ({team.seats.activeMembers} active,{' '}
                    {team.seats.pendingInvites} pending).
                  </p>
                )}
              </div>
            </div>

            {/* Invite Teammate Form */}
            {team.canManageTeam && (
              <section className="bg-white border border-gray-200 rounded-sm p-5 space-y-3">
                <div className="flex items-center gap-2">
                  <UserPlus className="w-4 h-4 text-gray-700" />
                  <h2 className="text-sm font-bold text-gray-900">Invite a Teammate</h2>
                </div>
                <form
                  onSubmit={(e) => void handleInvite(e)}
                  className="flex flex-col sm:flex-row gap-2.5"
                >
                  <div className="relative flex-1">
                    <Mail className="w-3.5 h-3.5 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="email"
                      required
                      value={inviteEmail}
                      onChange={(e) => setInviteEmail(e.target.value)}
                      placeholder="teammate@company.com"
                      className="w-full pl-9 pr-3 py-2 text-xs border border-gray-300 rounded-sm focus:outline-none focus:border-gray-900"
                    />
                  </div>
                  <select
                    value={inviteRole}
                    onChange={(e) =>
                      setInviteRole(e.target.value as 'admin' | 'member' | 'viewer')
                    }
                    aria-label="Member role"
                    className="px-3 py-2 text-xs border border-gray-300 rounded-sm bg-white font-semibold"
                  >
                    <option value="member">Member (Create &amp; Edit)</option>
                    <option value="viewer">Viewer (Read-only Accountant)</option>
                    {team.role === 'owner' && <option value="admin">Admin (Manage Team)</option>}
                  </select>
                  <button
                    type="submit"
                    disabled={inviting}
                    className="px-4 py-2 bg-gray-900 hover:bg-gray-800 text-white text-xs font-bold uppercase tracking-wider rounded-sm inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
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
                  <div className="p-3 bg-amber-50 border border-amber-200 rounded-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-amber-950">
                    <span>
                      All {team.seats.purchased} seats are full. Add 1 extra seat (+{extraSeatRate}, prorated) to
                      invite this teammate right away.
                    </span>
                    <button
                      type="button"
                      disabled={updatingSeats}
                      onClick={() => void handleUpdateSeats(team.seats.purchased + 1)}
                      className="shrink-0 px-3 py-1.5 bg-gray-900 hover:bg-gray-800 text-white font-bold rounded-sm cursor-pointer"
                    >
                      + Add 1 Seat ({extraSeatRate})
                    </button>
                  </div>
                )}
              </section>
            )}

            {/* Members List */}
            <section className="bg-white border border-gray-200 rounded-sm overflow-hidden">
              <div className="px-5 py-3.5 border-b border-gray-100 flex items-center justify-between">
                <h2 className="text-sm font-bold text-gray-900">
                  Team Members ({team.members.length})
                </h2>
              </div>
              <div className="divide-y divide-gray-100">
                {team.members.map((m) => {
                  const canEditRole =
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
                        <p className="font-bold text-gray-900 truncate">
                          {m.name || m.email} {m.isSelf && <span className="text-gray-400 font-normal">(you)</span>}
                        </p>
                        <p className="text-gray-500 truncate">{m.email}</p>
                      </div>
                      <div className="flex items-center gap-2.5 shrink-0">
                        {canEditRole ? (
                          <select
                            value={m.role}
                            aria-label={`Role for ${m.email}`}
                            onChange={(e) =>
                              void handleRoleChange(
                                m.id,
                                e.target.value as 'admin' | 'member' | 'viewer'
                              )
                            }
                            className="px-2.5 py-1 text-xs font-semibold border border-gray-300 rounded-sm bg-white"
                          >
                            <option value="member">Member</option>
                            <option value="viewer">Viewer</option>
                            {team.role === 'owner' && <option value="admin">Admin</option>}
                          </select>
                        ) : (
                          <span className="px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider bg-gray-100 text-gray-700 border border-gray-200 rounded-sm">
                            {m.role}
                          </span>
                        )}

                        {canRemove && (
                          <button
                            type="button"
                            onClick={() => void handleRemoveMember(m.id, m.email)}
                            className="p-1.5 text-gray-400 hover:text-rose-700 hover:bg-rose-50 rounded-sm transition-colors cursor-pointer"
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

            {/* Pending Invitations */}
            {team.invitations.length > 0 && (
              <section className="bg-white border border-gray-200 rounded-sm overflow-hidden">
                <div className="px-5 py-3.5 border-b border-gray-100">
                  <h2 className="text-sm font-bold text-gray-900">
                    Pending Invitations ({team.invitations.length})
                  </h2>
                </div>
                <div className="divide-y divide-gray-100">
                  {team.invitations.map((inv) => (
                    <div
                      key={inv.id}
                      className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                    >
                      <div>
                        <p className="font-bold text-gray-900">{inv.email}</p>
                        <p className="text-gray-500">
                          Role: <span className="uppercase font-semibold">{inv.role}</span> · Expires{' '}
                          {new Date(inv.expiresAt).toLocaleDateString()}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void copyInviteLink(inv.id)}
                          className="px-2.5 py-1 border border-gray-300 bg-white hover:bg-gray-50 text-gray-800 font-semibold rounded-sm inline-flex items-center gap-1 cursor-pointer"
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
                        {team.canManageTeam && (
                          <button
                            type="button"
                            onClick={() => void handleRevokeInvite(inv.id)}
                            className="px-2.5 py-1 border border-rose-200 text-rose-700 hover:bg-rose-50 font-semibold rounded-sm cursor-pointer"
                          >
                            Revoke
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* Role Reference */}
            <section className="bg-white border border-gray-200 rounded-sm p-5 space-y-3">
              <div className="flex items-center gap-2">
                <Shield className="w-4 h-4 text-gray-600" />
                <h2 className="text-sm font-bold text-gray-900">Workspace Role Permissions</h2>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                {ROLE_DESCRIPTIONS.map((item) => (
                  <div
                    key={item.role}
                    className="p-3 bg-gray-50 border border-gray-200 rounded-sm space-y-1"
                  >
                    <p className="text-xs font-bold text-gray-900">{item.role}</p>
                    <p className="text-[11px] text-gray-600 leading-relaxed">{item.desc}</p>
                  </div>
                ))}
              </div>
            </section>
          </>
        )}
      </main>

      <SiteFooter />
    </div>
  );
}
