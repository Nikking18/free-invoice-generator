'use client';

import React, { Suspense, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { SignIn } from '@clerk/nextjs';
import {
  ArrowLeft,
  Check,
  Globe,
  Mail,
  MailCheck,
  AlertCircle,
  Sparkles,
  ExternalLink,
  Loader2,
} from 'lucide-react';
import { isClerkEnabled, signIn, useSession } from '../../../lib/auth-client';
import { useTranslation } from '../../../lib/i18n/LanguageContext';
import type { AppLanguage } from '../../../lib/i18n/translations';
import { useTurnstile } from '../../../components/TurnstileWidget';

interface AuthProvidersInfo {
  clerkEnabled: boolean;
  googleEnabled: boolean;
  devMagicLink: boolean;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function sanitizeNextPath(raw: string | null): string {
  if (!raw) return '/';
  const trimmed = raw.trim();
  if (!trimmed.startsWith('/')) return '/';
  if (trimmed.startsWith('//') || trimmed.includes('\\') || trimmed.includes('://')) return '/';
  return trimmed;
}

function mapAuthErrorMessage(code: string | null): string | null {
  if (!code) return null;
  const normalized = code.toLowerCase();
  if (normalized.includes('expired') || normalized.includes('invalid_token') || normalized.includes('token')) {
    return 'That sign-in link has expired or was already used. Enter your email below to get a fresh one.';
  }
  if (normalized.includes('access_denied') || normalized.includes('cancelled') || normalized.includes('canceled')) {
    return 'Sign-in was canceled. You can try again below.';
  }
  if (normalized.includes('captcha') || normalized.includes('turnstile')) {
    return 'Security check did not complete. Please try again.';
  }
  if (normalized.includes('rate') || normalized.includes('too_many')) {
    return 'Too many sign-in attempts right now. Please wait a minute and try again.';
  }
  return 'We could not complete sign-in. Please try again.';
}

function LoginPageContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { appLanguage, setAppLanguage, t } = useTranslation();
  const { data: session, isPending: isSessionPending } = useSession();
  const turnstile = useTurnstile();
  const clerkActive = isClerkEnabled();

  const safeNext = useMemo(() => sanitizeNextPath(searchParams.get('next')), [searchParams]);
  const reason = searchParams.get('reason');
  const urlError = searchParams.get('error');

  const [providers, setProviders] = useState<AuthProvidersInfo>({
    clerkEnabled: clerkActive,
    googleEnabled: false,
    devMagicLink: false,
  });
  const [providersLoaded, setProvidersLoaded] = useState<boolean>(clerkActive);

  const [email, setEmail] = useState<string>('');
  const [isSendingLink, setIsSendingLink] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(() => mapAuthErrorMessage(urlError));
  const [sentToEmail, setSentToEmail] = useState<string | null>(null);
  const [resendCooldown, setResendCooldown] = useState<number>(0);
  const [devMagicLinkUrl, setDevMagicLinkUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!isSessionPending && session?.user) {
      router.replace(safeNext);
    }
  }, [isSessionPending, router, safeNext, session?.user]);

  useEffect(() => {
    if (clerkActive) return;
    let alive = true;
    fetch('/api/auth/providers', { cache: 'no-store', credentials: 'same-origin' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: Partial<AuthProvidersInfo> | null) => {
        if (!alive) return;
        if (data) {
          setProviders({
            clerkEnabled: Boolean(data.clerkEnabled),
            googleEnabled: Boolean(data.googleEnabled),
            devMagicLink: Boolean(data.devMagicLink),
          });
        }
        setProvidersLoaded(true);
      })
      .catch(() => {
        if (alive) setProvidersLoaded(true);
      });
    return () => {
      alive = false;
    };
  }, [clerkActive]);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const id = setTimeout(() => setResendCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => clearTimeout(id);
  }, [resendCooldown]);

  const fetchDevMagicLink = async (targetEmail: string) => {
    try {
      const res = await fetch(
        `/api/auth/dev-magic-link?email=${encodeURIComponent(targetEmail)}`,
        { cache: 'no-store', credentials: 'same-origin' }
      );
      if (res.ok) {
        const data = (await res.json()) as { url?: string };
        if (data.url) setDevMagicLinkUrl(data.url);
      }
    } catch {
      // Dev-only convenience
    }
  };

  const handleMagicLinkSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = email.trim().toLowerCase();
    if (!EMAIL_RE.test(cleaned)) {
      setErrorMsg('Please enter a valid email address.');
      return;
    }

    setErrorMsg(null);
    setDevMagicLinkUrl(null);
    setIsSendingLink(true);

    try {
      const captchaToken = await turnstile.getToken();
      const res = await signIn.magicLink({
        email: cleaned,
        callbackURL: safeNext,
        fetchOptions: captchaToken
          ? { headers: { 'x-captcha-response': captchaToken } }
          : undefined,
      });

      if (res?.error) {
        setErrorMsg(res.error.message || 'Could not send sign-in link. Please try again.');
        setIsSendingLink(false);
        return;
      }

      setSentToEmail(cleaned);
      setResendCooldown(60);
      setIsSendingLink(false);

      if (providers.devMagicLink) {
        await fetchDevMagicLink(cleaned);
      }
    } catch {
      setErrorMsg('Could not send sign-in link right now. Please check your connection and try again.');
      setIsSendingLink(false);
    }
  };

  const reasonBanner = (() => {
    if (reason === 'guest_limit') {
      return 'You used your 2 free guest PDFs today. Sign in free for 10 watermark-free PDFs/month & cloud sync.';
    }
    if (reason === 'session_expired') {
      return 'Your session expired. Sign in again to resume your cloud workspace.';
    }
    return null;
  })();

  return (
    <div className="min-h-screen bg-[#F8F9FA] text-gray-900 flex flex-col">
      <header className="bg-white border-b border-gray-200">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-3">
          <Link
            href="/"
            className="inline-flex items-center gap-2 text-xs font-bold text-gray-700 hover:text-gray-900 transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>{t('loginBackToApp')}</span>
          </Link>

          <div className="flex items-center space-x-1 border border-gray-200 bg-gray-50 rounded-sm px-2 py-1">
            <Globe className="w-3.5 h-3.5 text-gray-500 shrink-0" />
            <select
              value={appLanguage}
              onChange={(e) => setAppLanguage(e.target.value as AppLanguage)}
              className="bg-transparent text-xs font-semibold text-gray-800 focus:outline-none cursor-pointer"
              aria-label="Interface Language"
            >
              <option value="en">English (EN)</option>
              <option value="es">Español (ES)</option>
              <option value="fr">Français (FR)</option>
              <option value="de">Deutsch (DE)</option>
            </select>
          </div>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center px-4 py-10">
        <div className="w-full max-w-4xl grid grid-cols-1 md:grid-cols-12 gap-6 items-start">
          {/* Left: Benefits */}
          <div className="md:col-span-5 bg-white border border-gray-200 rounded-sm p-6 space-y-5 shadow-xs">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 bg-gray-900 text-white flex items-center justify-center rounded-sm shrink-0">
                <div className="w-4 h-[2px] bg-white" />
              </div>
              <div>
                <p className="text-xs font-extrabold uppercase tracking-tight text-gray-900">
                  {t('appName')}
                </p>
                <p className="text-[11px] text-gray-500">Cloud Workspace</p>
              </div>
            </div>

            <div className="space-y-1.5">
              <h1 className="text-xl font-extrabold tracking-tight text-gray-900">
                {t('loginTitle')}
              </h1>
              <p className="text-xs text-gray-600 leading-relaxed">{t('loginSubtitle')}</p>
            </div>

            {reasonBanner && (
              <div className="p-3 rounded-sm bg-amber-50 border border-amber-200 text-amber-950 text-xs leading-relaxed">
                {reasonBanner}
              </div>
            )}

            <ul className="space-y-2.5 text-xs text-gray-700 pt-1">
              {[
                '10 watermark-free PDFs / month on Free',
                'Cloud sync for invoices, clients & item library',
                '1-click import from browser + 30-day Pro trial for returning users',
                'Upgrade anytime for unlimited PDFs, custom logo, email & WhatsApp send',
              ].map((benefit) => (
                <li key={benefit} className="flex items-start gap-2">
                  <Check className="w-3.5 h-3.5 text-emerald-700 shrink-0 mt-0.5" />
                  <span>{benefit}</span>
                </li>
              ))}
            </ul>

            <div className="pt-3 border-t border-gray-100 space-y-2">
              <p className="text-[11px] text-gray-500 flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                <span>Need a quick invoice without an account?</span>
              </p>
              <Link
                href="/"
                className="w-full py-2 px-3 border border-gray-300 bg-gray-50 hover:bg-gray-100 text-gray-900 text-xs font-bold rounded-sm inline-flex items-center justify-center transition-colors"
              >
                Continue in Private Guest Mode (2 PDFs/day)
              </Link>
            </div>
          </div>

          {/* Right: Clerk SignIn OR Better Auth Magic Link Fallback */}
          <div className="md:col-span-7 flex flex-col items-center">
            {clerkActive ? (
              <div className="w-full flex justify-center">
                <SignIn
                  routing="path"
                  path="/login"
                  signUpUrl="/sign-up"
                  fallbackRedirectUrl={safeNext}
                  appearance={{
                    elements: {
                      rootBox: 'w-full flex justify-center',
                      card: 'shadow-xs border border-gray-200 rounded-sm w-full',
                      formButtonPrimary:
                        'bg-gray-900 hover:bg-gray-800 text-white rounded-sm text-xs font-bold uppercase tracking-wider',
                    },
                  }}
                />
              </div>
            ) : (
              <div className="w-full max-w-md bg-white border border-gray-200 rounded-sm p-6 sm:p-7 shadow-xs space-y-5">
                <div className="space-y-1">
                  <h2 className="text-base font-extrabold text-gray-900">
                    Sign in with Email Link
                  </h2>
                  <p className="text-xs text-gray-500">
                    No password required — we&apos;ll email you a secure 1-click sign-in link.
                  </p>
                </div>

                {errorMsg && (
                  <div
                    role="alert"
                    className="p-3 rounded-sm bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-start gap-2"
                  >
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{errorMsg}</span>
                  </div>
                )}

                {sentToEmail ? (
                  <div className="p-4 rounded-sm bg-emerald-50 border border-emerald-200 text-emerald-950 space-y-3 text-xs">
                    <div className="flex items-start gap-2.5">
                      <MailCheck className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
                      <div className="space-y-1">
                        <p className="font-bold">Check your inbox</p>
                        <p>
                          We sent a 1-click sign-in link to <strong>{sentToEmail}</strong>.
                        </p>
                      </div>
                    </div>

                    {devMagicLinkUrl && (
                      <a
                        href={devMagicLinkUrl}
                        className="w-full py-2 px-3 bg-emerald-700 hover:bg-emerald-800 text-white font-bold rounded-sm inline-flex items-center justify-center gap-1.5"
                      >
                        <span>Open Dev Sign-In Link</span>
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    )}

                    <div className="flex items-center justify-between pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          setSentToEmail(null);
                          setDevMagicLinkUrl(null);
                        }}
                        className="text-emerald-900 underline font-semibold cursor-pointer"
                      >
                        Use a different email
                      </button>
                      {resendCooldown > 0 && (
                        <span className="text-emerald-800">Resend in {resendCooldown}s</span>
                      )}
                    </div>
                  </div>
                ) : (
                  <form onSubmit={(e) => void handleMagicLinkSubmit(e)} className="space-y-4">
                    <div className="space-y-1.5">
                      <label
                        htmlFor="login-email"
                        className="block text-[11px] font-bold uppercase tracking-wider text-gray-700"
                      >
                        Email Address
                      </label>
                      <div className="relative">
                        <Mail className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          id="login-email"
                          type="email"
                          required
                          autoComplete="email"
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          placeholder="you@company.com"
                          className="w-full pl-9 pr-3 py-2.5 text-sm border border-gray-300 rounded-sm focus:outline-none focus:border-gray-900"
                        />
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={isSendingLink || !providersLoaded}
                      className="w-full py-2.5 px-4 bg-gray-900 hover:bg-gray-800 text-white text-xs font-bold uppercase tracking-wider rounded-sm inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60 cursor-pointer"
                    >
                      {isSendingLink ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span>Sending link...</span>
                        </>
                      ) : (
                        <span>Email me a sign-in link</span>
                      )}
                    </button>
                  </form>
                )}

                {turnstile.widget}
              </div>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#F8F9FA] flex items-center justify-center text-xs text-gray-500">
          Loading sign-in...
        </div>
      }
    >
      <LoginPageContent />
    </Suspense>
  );
}
