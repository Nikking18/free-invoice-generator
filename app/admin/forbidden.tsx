import Link from 'next/link';
import { ArrowLeft, ShieldAlert } from 'lucide-react';

export default function AdminForbiddenPage() {
  return (
    <div className="min-h-screen bg-[#F6F7F9] flex items-center justify-center p-6 text-[#0F172A]">
      <div className="max-w-md w-full bg-white border border-slate-200 rounded-xl p-7 text-center space-y-4 shadow-xs">
        <div className="w-11 h-11 rounded-lg bg-rose-50 text-rose-700 flex items-center justify-center mx-auto border border-rose-200">
          <ShieldAlert className="w-5 h-5" />
        </div>
        <div className="space-y-1.5">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-rose-700">
            HTTP 403 · Access Restricted
          </p>
          <h1 className="text-lg font-bold tracking-tight text-slate-900">
            Super Admin Access Required
          </h1>
          <p className="text-xs text-slate-600 leading-relaxed">
            Your signed-in account does not have Super Admin authorization for this console.
          </p>
        </div>
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-lg transition-colors"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back to Invoice Generator</span>
        </Link>
      </div>
    </div>
  );
}
