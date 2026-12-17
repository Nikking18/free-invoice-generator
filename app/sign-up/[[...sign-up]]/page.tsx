'use client';

import React, { Suspense, useMemo } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { SignUp } from '@clerk/nextjs';
import { ArrowLeft } from 'lucide-react';
import { isClerkEnabled } from '../../../lib/auth-client';

function sanitizeNextPath(raw: string | null): string {
  if (!raw) return '/';
  const trimmed = raw.trim();
  if (!trimmed.startsWith('/')) return '/';
  if (trimmed.startsWith('//') || trimmed.includes('\\') || trimmed.includes('://')) return '/';
  return trimmed;
}

function SignUpContent() {
  const searchParams = useSearchParams();
  const safeNext = useMemo(() => sanitizeNextPath(searchParams.get('next')), [searchParams]);
  const clerkActive = isClerkEnabled();

  return (
    <div className="min-h-screen bg-[#F8F9FA] text-gray-900 flex flex-col">
      <header className="bg-white border-b border-gray-200">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between">
          <Link
            href="/"
            className="inline-flex items-center gap-2 text-xs font-bold text-gray-700 hover:text-gray-900"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back to Invoice Generator</span>
          </Link>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center px-4 py-10">
        {clerkActive ? (
          <SignUp
            routing="path"
            path="/sign-up"
            signInUrl="/login"
            fallbackRedirectUrl={safeNext}
            appearance={{
              elements: {
                card: 'shadow-xs border border-gray-200 rounded-sm',
                formButtonPrimary:
                  'bg-gray-900 hover:bg-gray-800 text-white rounded-sm text-xs font-bold uppercase tracking-wider',
              },
            }}
          />
        ) : (
          <div className="max-w-sm w-full bg-white border border-gray-200 rounded-sm p-6 text-center space-y-3">
            <h1 className="text-base font-extrabold text-gray-900">Create your Free Account</h1>
            <p className="text-xs text-gray-600">
              Sign up seamlessly with our passwordless email link on the sign-in page.
            </p>
            <Link
              href={`/login?next=${encodeURIComponent(safeNext)}`}
              className="inline-block px-4 py-2 bg-gray-900 text-white text-xs font-bold uppercase tracking-wider rounded-sm"
            >
              Continue to Sign In
            </Link>
          </div>
        )}
      </main>
    </div>
  );
}

export default function SignUpPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#F8F9FA] flex items-center justify-center text-xs text-gray-500">
          Loading sign-up...
        </div>
      }
    >
      <SignUpContent />
    </Suspense>
  );
}
