import { Link, useLocation } from 'react-router-dom';
import { Ban, ArrowLeft } from 'lucide-react';

export default function AccountSuspended() {
  const location = useLocation();
  const reason = location.state?.reason || 'Account suspended by Super Admin.';

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4 dark:bg-slate-950">
      <div className="w-full max-w-md rounded-3xl border border-slate-300 bg-white p-8 text-center shadow-2xl dark:border-slate-700 dark:bg-slate-900">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-slate-100 text-rose-600 dark:bg-slate-800 dark:text-rose-400">
          <Ban className="h-7 w-7" />
        </div>
        <h1 className="mt-4 font-display text-2xl font-bold text-slate-900 dark:text-white">
          Account Suspended
        </h1>
        <p className="mt-3 text-sm text-slate-600 dark:text-slate-300">
          Access to MediGrid for this account has been suspended by a Super Admin.
        </p>
        <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
          <strong>Note:</strong> {reason}
        </div>
        <Link
          to="/login"
          className="mt-6 inline-flex items-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-teal-600"
        >
          <ArrowLeft className="h-4 w-4" />
          Return to Login
        </Link>
      </div>
    </div>
  );
}
