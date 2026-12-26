'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Loader2,
  LogOut,
  Users,
} from 'lucide-react';
import { useSignOut } from '../../../lib/auth-client';
import { BrandMark } from '../../../components/BrandMark';

interface InviteInfo {
  id: string;
  organizationName: string;
  inviterName: string;
  role: string;
  maskedEmail: string;
  status: string;
  expired: boolean;
  expiresAt: string;
  signedInEmail: string | null;
  emailMatchesCurrentUser: boolean;
}

export default function AcceptInvitePage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const signOut = useSignOut();
  const inviteId = params?.id ?? '';

  const [invite, setInvite] = useState<InviteInfo | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [accepting, setAccepting] = useState<boolean>(false);
  const [accepted, setAccepted] = useState<boolean>(false);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    if (!inviteId) return;
    let alive = true;
    fetch(`/api/v1/team/invitations/${encodeURIComponent(inviteId)}`, {
      cache: 'no-store',
      credentials: 'same-origin',
    })
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (!alive) return;
        if (!res.ok || !data.invitation) {
          setLoadError(data.message || 'This invitation link is invalid or has expired.');
        } else {
          setInvite(data.invitation);
        }
        setLoading(false);
      })
      .catch(() => {
        if (alive) {
          setLoadError('Could not load invitation details. Please refresh.');
          setLoading(false);
        }
      });
    return () => {
      alive = false;
    };
  }, [inviteId]);

  const handleAccept = async () => {
    setAccepting(true);
    setActionError(null);
    try {
      const res = await fetch(
        `/api/v1/team/invitations/${encodeURIComponent(inviteId)}/accept`,
        {
          method: 'POST',
          credentials: 'same-origin',
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setActionError(data.message || 'Could not accept invitation.');
        setAccepting(false);
        return;
      }
      setAccepted(true);
      setTimeout(() => {
        router.push('/builder');
      }, 1000);
    } catch {
      setActionError('Network error accepting invitation. Please try again.');
      setAccepting(false);
    }
  };

  const handleSwitchAccount = async () => {
    await signOut();
    router.push(`/login?next=${encodeURIComponent(`/invite/${inviteId}`)}`);
  };

  if (loading) {
    return (
      <main id="main-content" className="min-h-screen bg-[#F5F8F5] flex items-center justify-center text-xs text-[#4A5D52] gap-2">
        <Loader2 className="w-4 h-4 animate-spin text-[#112A1F]" />
        <span>Checking invitation...</span>
      </main>
    );
  }

  if (loadError || !invite) {
    return (
      <main id="main-content" className="min-h-screen bg-[#F5F8F5] flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-white border border-[#D4DFD7] rounded-2xl p-8 text-center space-y-4 shadow-sm">
          <AlertCircle className="w-8 h-8 text-rose-600 mx-auto" />
          <h1 className="font-display text-lg font-bold text-[#0D1912]">Invitation Unavailable</h1>
          <p className="text-xs text-[#4A5D52] leading-relaxed">{loadError}</p>
          <Link
            href="/builder"
            className="inline-flex items-center gap-1.5 px-5 py-2.5 bg-[#112A1F] hover:bg-[#1B3E2E] text-[#9FE870] text-xs font-bold rounded-full transition-colors"
          >
            Go to FreeInvoice
          </Link>
        </div>
      </main>
    );
  }

  const isPending = invite.status === 'pending' && !invite.expired;

  return (
    <main id="main-content" className="min-h-screen bg-[#F5F8F5] flex items-center justify-center p-4">
      <div className="max-w-md w-full bg-white border border-[#D4DFD7] rounded-2xl shadow-lg p-6 sm:p-8 space-y-6">
        <div className="space-y-2.5 text-center">
          <div className="w-12 h-12 rounded-2xl bg-[#112A1F] text-white flex items-center justify-center mx-auto shadow-xs">
            <BrandMark variant="dark" size={26} />
          </div>
          <p className="text-xs font-semibold text-emerald-700">Team Workspace Invitation</p>
          <h1 className="text-xl font-bold text-slate-900">{invite.organizationName}</h1>
          <p className="text-xs text-slate-600 leading-relaxed">
            <strong>{invite.inviterName}</strong> invited <strong>{invite.maskedEmail}</strong> to join as{' '}
            <span className="capitalize font-semibold text-slate-900">{invite.role}</span>.
          </p>
        </div>

        {accepted ? (
          <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-xl text-center space-y-1.5">
            <CheckCircle2 className="w-6 h-6 text-emerald-700 mx-auto" />
            <p className="text-xs font-bold text-emerald-950">Welcome to {invite.organizationName}!</p>
            <p className="text-[11px] text-emerald-800">Opening your team workspace...</p>
          </div>
        ) : !isPending ? (
          <div className="p-4 bg-amber-50 border border-amber-200 rounded-xl text-center space-y-2">
            <p className="text-xs font-bold text-amber-950">
              {invite.expired
                ? 'This invitation has expired.'
                : `This invitation is already ${invite.status}.`}
            </p>
            <p className="text-[11px] text-amber-900">
              Ask the workspace owner or admin to send a fresh invite.
            </p>
            <Link
              href="/builder"
              className="inline-block mt-1 px-4 py-2 bg-[#0F172A] text-white text-xs font-semibold rounded-xl"
            >
              Open FreeInvoice
            </Link>
          </div>
        ) : !invite.signedInEmail ? (
          <div className="space-y-3">
            <Link
              href={`/login?next=${encodeURIComponent(`/invite/${inviteId}`)}`}
              className="w-full py-2.5 px-4 bg-[#047857] hover:bg-[#065F46] text-white text-xs font-semibold rounded-xl inline-flex items-center justify-center gap-2 transition-colors"
            >
              <span>Sign in to Accept Invitation</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
            <p className="text-[11px] text-center text-slate-500">
              Sign in with <strong>{invite.maskedEmail}</strong> to join this workspace.
            </p>
          </div>
        ) : !invite.emailMatchesCurrentUser ? (
          <div className="space-y-3">
            <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-950 space-y-1">
              <p className="font-bold">Signed in as a different email</p>
              <p>
                You are currently signed in as <strong>{invite.signedInEmail}</strong>, but this invite was sent to{' '}
                <strong>{invite.maskedEmail}</strong>.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handleSwitchAccount()}
              className="w-full py-2.5 px-4 border border-slate-300 bg-white hover:bg-slate-50 text-slate-900 text-xs font-semibold rounded-xl inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign out &amp; switch account</span>
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            <button
              type="button"
              disabled={accepting}
              onClick={() => void handleAccept()}
              className="w-full py-2.5 px-4 bg-[#047857] hover:bg-[#065F46] text-white text-xs font-semibold rounded-xl inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60 transition-colors"
            >
              {accepting ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Joining workspace...</span>
                </>
              ) : (
                <>
                  <Users className="w-3.5 h-3.5" />
                  <span>Accept &amp; Join Workspace</span>
                </>
              )}
            </button>
            <p className="text-[11px] text-center text-slate-500">
              Signed in as {invite.signedInEmail}
            </p>
          </div>
        )}

        {actionError && (
          <p className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3.5 py-2.5 text-center">
            {actionError}
          </p>
        )}
      </div>
    </main>
  );
}
