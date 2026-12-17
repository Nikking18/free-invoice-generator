import Link from 'next/link';
import { Lock } from 'lucide-react';

export default function AdminUnauthorizedPage() {
  return (
    <div className="min-h-screen bg-[#F6F7F9] flex items-center justify-center p-6 text-[#0F172A]">
      <div className="max-w-sm w-full bg-white border border-slate-200 rounded-xl p-7 text-center space-y-4 shadow-xs">
        <div className="w-11 h-11 rounded-lg bg-slate-100 text-slate-800 flex items-center justify-center mx-auto">
          <Lock className="w-5 h-5" />
        </div>
        <div className="space-y-1.5">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            HTTP 401 · Authentication Required
          </p>
          <h1 className="text-lg font-bold tracking-tight text-slate-900">
            Founder Admin Console
          </h1>
          <p className="text-xs text-slate-600 leading-relaxed">
            Sign in with the verified Super Admin account to access workspace operations and telemetry.
          </p>
        </div>
        <Link
          href="/login?next=/admin"
          className="w-full py-2.5 px-4 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-lg inline-block transition-colors"
        >
          Sign In
        </Link>
      </div>
    </div>
  );
}
