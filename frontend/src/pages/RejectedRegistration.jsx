import { Link, useLocation } from 'react-router-dom';
import { XCircle, ArrowLeft } from 'lucide-react';

export default function RejectedRegistration() {
  const location = useLocation();
  const reason = location.state?.reason || 'Registration did not meet verification requirements.';

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4 dark:bg-slate-950">
      <div className="w-full max-w-md rounded-3xl border border-rose-200 bg-white p-8 text-center shadow-2xl dark:border-rose-800/60 dark:bg-slate-900">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-rose-50 text-rose-600 dark:bg-rose-950/60 dark:text-rose-400">
          <XCircle className="h-7 w-7" />
        </div>
        <h1 className="mt-4 font-display text-2xl font-bold text-slate-900 dark:text-white">
          Registration Rejected
        </h1>
        <p className="mt-3 text-sm text-slate-600 dark:text-slate-300">
          Your MediGrid registration request was rejected by the Super Admin.
        </p>
        <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300">
          <strong>Reason:</strong> {reason}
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
