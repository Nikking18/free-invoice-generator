'use client';

import React, { Suspense, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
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
import { signIn, useSession } from '../../lib/auth-client';
import { useTranslation } from '../../lib/i18n/LanguageContext';
import type { AppLanguage } from '../../lib/i18n/translations';
import { useTurnstile } from '../../components/TurnstileWidget';

interface AuthProvidersInfo {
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
    return 'Google sign-in was canceled. You can try again or sign in with an email link.';
  }
  if (normalized.includes('captcha') || normalized.includes('turnstile')) {
    return 'Security check did not complete. Please try again.';
  }
  if (normalized.includes('rate') || normalized.includes('too_many')) {
    return 'Too many sign-in attempts right now. Please wait a minute and try again.';
  }
  return 'We could not complete sign-in. Please try again.';
}

function GoogleIcon() {
  return (
    <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.745 12.27c0-.79-.07-1.54-.19-2.27h-11.3v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
      />
      <path
        fill="#34A853"
        d="M12.255 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96h-3.98v3.09C3.515 21.3 7.565 24 12.255 24z"
      />
      <path
        fill="#FBBC05"
        d="M5.525 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62h-3.98a11.86 11.86 0 000 10.76l3.98-3.09z"
      />
      <path
        fill="#EA4335"
        d="M12.255 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C18.205 1.19 15.495 0 12.255 0c-4.69 0-8.74 2.7-10.71 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
      />
    </svg>
  );
}

function LoginPageContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { appLanguage, setAppLanguage, t } = useTranslation();
  const { data: session, isPending: isSessionPending } = useSession();
  const turnstile = useTurnstile();

  const safeNext = useMemo(() => sanitizeNextPath(searchParams.get('next')), [searchParams]);
  const reason = searchParams.get('reason');
  const urlError = searchParams.get('error');

  const [providers, setProviders] = useState<AuthProvidersInfo>({
    googleEnabled: false,
    devMagicLink: false,
  });
  const [providersLoaded, setProvidersLoaded] = useState<boolean>(false);

  const [email, setEmail] = useState<string>('');
  const [isGoogleLoading, setIsGoogleLoading] = useState<boolean>(false);
  const [isSendingLink, setIsSendingLink] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(() => mapAuthErrorMessage(urlError));
  const [sentToEmail, setSentToEmail] = useState<string | null>(null);
  const [resendCooldown, setResendCooldown] = useState<number>(0);
  const [devMagicLinkUrl, setDevMagicLinkUrl] = useState<string | null>(null);

  // Redirect immediately if already signed in
  useEffect(() => {
    if (!isSessionPending && session?.user) {
      router.replace(safeNext);
    }
  }, [isSessionPending, router, safeNext, session?.user]);

  // Query available auth providers from backend
  useEffect(() => {
    let alive = true;
    fetch('/api/auth/providers', { cache: 'no-store', credentials: 'same-origin' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: Partial<AuthProvidersInfo> | null) => {
        if (!alive) return;
        if (data) {
          setProviders({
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
  }, []);

  // Resend countdown timer
  useEffect(() => {
    if (resendCooldown <= 0) return;
    const id = setTimeout(() => setResendCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => clearTimeout(id);
  }, [resendCooldown]);

  const handleGoogleSignIn = async () => {
    setErrorMsg(null);
    setIsGoogleLoading(true);
    try {
      const res = await signIn.social({
        provider: 'google',
        callbackURL: safeNext,
        errorCallbackURL: '/login?error=access_denied',
      });
      if (res?.error) {
        setErrorMsg(res.error.message || 'Could not start Google sign-in. Please try again.');
        setIsGoogleLoading(false);
      }
    } catch {
      setErrorMsg('Could not reach the sign-in service. Check your connection and try again.');
      setIsGoogleLoading(false);
    }
  };

  const fetchDevMagicLink = async (targetEmail: string) => {
    try {
      const res = await fetch(
        `/api/auth/dev-magic-link?email=${encodeURIComponent(targetEmail)}`,
        { cache: 'no-store', credentials: 'same-origin' }
      );
      if (!res.ok) return;
      const data = (await res.json()) as { url?: string };
      if (data.url) {
        setDevMagicLinkUrl(data.url);
      }
    } catch {
      /* optional dev helper */
    }
  };

  const sendMagicLinkRequest = async (targetEmail: string) => {
    const trimmed = targetEmail.trim().toLowerCase();
    if (!EMAIL_RE.test(trimmed)) {
      setErrorMsg('Please enter a valid email address (for example, you@company.com).');
      return;
    }

    setErrorMsg(null);
    setDevMagicLinkUrl(null);
    setIsSendingLink(true);

    try {
      const token = await turnstile.getToken();
      const res = await signIn.magicLink({
        email: trimmed,
        callbackURL: safeNext,
        errorCallbackURL: '/login?error=EXPIRED_TOKEN',
        fetchOptions: token ? { headers: { 'x-captcha-response': token } } : undefined,
      });

      if (res?.error) {
        setErrorMsg(
          res.error.message || 'We could not send your sign-in link right now. Please try again.'
        );
        return;
      }

      setSentToEmail(trimmed);
      setResendCooldown(60);

      if (providers.devMagicLink) {
        await fetchDevMagicLink(trimmed);
      }
    } catch {
      setErrorMsg('Could not reach the server. Check your internet connection and try again.');
    } finally {
      turnstile.reset();
      setIsSendingLink(false);
    }
  };

  const handleMagicLinkSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await sendMagicLinkRequest(email);
  };

  const handleResend = async () => {
    if (!sentToEmail || resendCooldown > 0 || isSendingLink) return;
    await sendMagicLinkRequest(sentToEmail);
  };

  if (!isSessionPending && session?.user) {
    return (
      <div className="min-h-screen bg-[#F8F9FA] flex items-center justify-center p-4">
        <div className="bg-white border border-gray-200 rounded-sm px-6 py-5 shadow-xs flex items-center gap-3 text-sm text-gray-700">
          <Loader2 className="w-4 h-4 animate-spin text-gray-900" />
          <span>Redirecting to your workspace...</span>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F8F9FA] text-gray-900 font-sans flex flex-col">
      {/* Slim Top Bar */}
      <header className="bg-white border-b border-gray-200">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-3">
          <Link
            href="/"
            className="inline-flex items-center gap-2 text-xs font-semibold text-gray-700 hover:text-gray-900 transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>{t('btnBackToGenerator')}</span>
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

      {/* Main Centered Auth Card */}
      <main className="flex-1 flex items-center justify-center p-4 sm:p-6">
        <div className="max-w-md w-full bg-white border border-gray-200 rounded-sm p-6 sm:p-8 shadow-xs space-y-6">
          {/* Brand Mark */}
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 bg-gray-900 text-white flex items-center justify-center rounded-sm font-bold shrink-0">
              <div className="w-4 h-[2px] bg-white" />
            </div>
            <span className="text-sm font-bold uppercase tracking-tight text-gray-900">
              {t('appName')}
            </span>
          </div>

          {/* Contextual Reason Callout */}
          {reason === 'guest_limit' && (
            <div className="p-3 rounded-sm bg-amber-50 border border-amber-300 text-xs text-amber-900 leading-relaxed">
              You&apos;ve used today&apos;s 2 guest PDFs. Create a free account ($0, no card) for{' '}
              <strong>10 clean, watermark-free PDFs every month</strong>.
            </div>
          )}

          {reason === 'migrate' && (
            <div className="p-3 rounded-sm bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 leading-relaxed flex items-start gap-2">
              <Sparkles className="w-4 h-4 shrink-0 mt-0.5 text-emerald-700" />
              <span>
                Sign in to copy your saved browser invoices to the cloud and activate your{' '}
                <strong>30-day free Pro Trial</strong>.
              </span>
            </div>
          )}

          {reason === 'session_expired' && (
            <div className="p-3 rounded-sm bg-gray-50 border border-gray-200 text-xs text-gray-700 leading-relaxed">
              Your session expired. Sign back in — your unsaved draft is waiting for you.
            </div>
          )}

          {/* Error Banner */}
          {errorMsg && (
            <div
              role="alert"
              className="p-3 rounded-sm bg-rose-50 border border-rose-300 text-xs text-rose-900 flex items-start gap-2"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
              <span>{errorMsg}</span>
            </div>
          )}

          {sentToEmail ? (
            /* Confirmation View: Check Your Inbox */
            <div className="space-y-5" aria-live="polite">
              <div className="flex items-start gap-3">
                <div className="p-2.5 bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-sm shrink-0">
                  <MailCheck className="w-6 h-6" />
                </div>
                <div className="space-y-1">
                  <h1 className="text-lg font-bold tracking-tight text-gray-900">
                    {t('magicLinkSentTitle')}
                  </h1>
                  <p className="text-xs text-gray-600 leading-relaxed">
                    {t('magicLinkSentDesc')}{' '}
                    <strong className="text-gray-900 break-all">{sentToEmail}</strong>.
                  </p>
                </div>
              </div>

              <p className="text-xs text-gray-500 bg-gray-50 border border-gray-200 rounded-sm p-3 leading-relaxed">
                {t('magicLinkExpiryNote')}
              </p>

              {/* Local Dev One-Click Sign-In Helper (only rendered when backend exposes devMagicLink) */}
              {providers.devMagicLink && devMagicLinkUrl && (
                <div className="p-3.5 rounded-sm bg-emerald-50 border border-emerald-300 space-y-2">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-900">
                    Local Dev Mode (No Email Server Needed)
                  </p>
                  <a
                    href={devMagicLinkUrl}
                    className="w-full min-h-[44px] px-4 py-2.5 text-xs font-bold uppercase tracking-wider text-white bg-emerald-700 hover:bg-emerald-800 rounded-sm inline-flex items-center justify-center gap-2 transition-colors"
                  >
                    <ExternalLink className="w-4 h-4" />
                    <span>Open Local Sign-In Link (Dev Mode)</span>
                  </a>
                </div>
              )}

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2 pt-1">
                <button
                  type="button"
                  onClick={handleResend}
                  disabled={resendCooldown > 0 || isSendingLink}
                  className="min-h-[44px] px-4 py-2 text-xs font-bold text-gray-800 bg-gray-100 hover:bg-gray-200 border border-gray-300 rounded-sm transition-colors disabled:opacity-50 cursor-pointer"
                >
                  {isSendingLink
                    ? t('btnSendingLink')
                    : resendCooldown > 0
                    ? `${t('btnResendLink')} (${resendCooldown}s)`
                    : t('btnResendLink')}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setSentToEmail(null);
                    setDevMagicLinkUrl(null);
                    setErrorMsg(null);
                  }}
                  className="min-h-[44px] px-3 py-2 text-xs font-semibold text-gray-600 hover:text-gray-900 underline underline-offset-2 cursor-pointer"
                >
                  {t('btnUseDifferentEmail')}
                </button>
              </div>
            </div>
          ) : (
            /* Sign-In Form View */
            <div className="space-y-5">
              <div className="space-y-1.5">
                <h1 className="text-xl font-bold tracking-tight text-gray-900">
                  {t('loginTitle')}
                </h1>
                <p className="text-xs text-gray-600 leading-relaxed">{t('loginSubtitle')}</p>
              </div>

              {/* Free Account Benefits */}
              <ul className="space-y-1.5 bg-gray-50 border border-gray-200 rounded-sm p-3.5 text-xs text-gray-700">
                <li className="flex items-start gap-2">
                  <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                  <span>{t('loginBenefit1')}</span>
                </li>
                <li className="flex items-start gap-2">
                  <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                  <span>{t('loginBenefit2')}</span>
                </li>
                <li className="flex items-start gap-2">
                  <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                  <span>{t('loginBenefit3')}</span>
                </li>
              </ul>

              {/* Google OAuth Button (shown only when configured on backend) */}
              {providersLoaded && providers.googleEnabled && (
                <>
                  <button
                    type="button"
                    onClick={handleGoogleSignIn}
                    disabled={isGoogleLoading || isSendingLink}
                    className="w-full min-h-[44px] px-4 py-2.5 text-xs font-bold text-gray-900 bg-white hover:bg-gray-50 border border-gray-300 rounded-sm shadow-xs inline-flex items-center justify-center gap-2.5 transition-colors disabled:opacity-60 cursor-pointer focus:outline-none focus:ring-2 focus:ring-gray-900 focus:ring-offset-1"
                  >
                    {isGoogleLoading ? (
                      <Loader2 className="w-4 h-4 animate-spin text-gray-700" />
                    ) : (
                      <GoogleIcon />
                    )}
                    <span>{t('btnContinueGoogle')}</span>
                  </button>

                  <div className="relative flex items-center py-0.5">
                    <div className="flex-grow border-t border-gray-200" />
                    <span className="shrink-0 mx-3 text-[11px] text-gray-400 font-medium">
                      {t('loginOrEmail')}
                    </span>
                    <div className="flex-grow border-t border-gray-200" />
                  </div>
                </>
              )}

              {/* Passwordless Magic Link Form */}
              <form onSubmit={handleMagicLinkSubmit} noValidate className="space-y-3">
                <div>
                  <label
                    htmlFor="login-email"
                    className="block text-[11px] font-bold uppercase tracking-wider text-gray-700 mb-1.5"
                  >
                    {t('lblEmailMagicLink')}
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="login-email"
                      type="email"
                      required
                      autoComplete="email"
                      value={email}
                      onChange={(e) => {
                        setEmail(e.target.value);
                        if (errorMsg) setErrorMsg(null);
                      }}
                      placeholder="you@company.com"
                      aria-invalid={Boolean(errorMsg)}
                      className="w-full min-h-[44px] pl-9 pr-3 py-2 text-sm rounded-sm border border-gray-300 bg-white text-gray-900 focus:outline-none focus:border-gray-900 focus:ring-1 focus:ring-gray-900"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={isSendingLink || isGoogleLoading}
                  className="w-full min-h-[44px] px-4 py-2.5 text-xs font-bold uppercase tracking-wider text-white bg-gray-900 hover:bg-gray-800 rounded-sm shadow-xs inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60 cursor-pointer focus:outline-none focus:ring-2 focus:ring-gray-900 focus:ring-offset-1"
                >
                  {isSendingLink && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>{isSendingLink ? t('btnSendingLink') : t('btnSendMagicLink')}</span>
                </button>
              </form>
            </div>
          )}

          {/* Turnstile widget host (always mounted so Resend can also acquire fresh tokens) */}
          {turnstile.widget}

          {/* Reassuring Footer */}
          <div className="pt-4 border-t border-gray-100 space-y-2.5 text-center text-xs text-gray-500">
            <p>{t('loginNoPasswordNote')}</p>
            <div>
              <Link
                href="/"
                className="inline-flex items-center gap-1 font-semibold text-gray-800 hover:text-black underline underline-offset-2"
              >
                <span>{t('btnContinueGuest')}</span>
              </Link>
            </div>
            <p className="text-[11px] text-gray-400">
              By signing in, you agree to our{' '}
              <Link href="/privacy" className="underline hover:text-gray-700">
                {t('footerPrivacyPolicy')}
              </Link>
              .
            </p>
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
        <div className="min-h-screen bg-[#F8F9FA] flex items-center justify-center p-4">
          <div className="bg-white border border-gray-200 rounded-sm px-6 py-5 shadow-xs flex items-center gap-3 text-sm text-gray-700">
            <Loader2 className="w-4 h-4 animate-spin text-gray-900" />
            <span>Loading sign-in...</span>
          </div>
        </div>
      }
    >
      <LoginPageContent />
    </Suspense>
  );
}
