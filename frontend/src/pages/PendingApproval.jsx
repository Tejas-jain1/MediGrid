import { Link, useLocation } from 'react-router-dom';
import { ClockAlert, ArrowLeft, ShieldCheck } from 'lucide-react';

export default function PendingApproval() {
  const location = useLocation();
  const state = location.state || {};
  const registeredUser = state.user;

  return (
    <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-slate-50 via-teal-50/40 to-sky-50 px-4 dark:from-slate-950 dark:via-slate-900 dark:to-slate-950">
      <div className="w-full max-w-lg rounded-3xl border border-amber-200 bg-white p-8 text-center shadow-2xl dark:border-amber-800/60 dark:bg-slate-900">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-50 text-amber-600 dark:bg-amber-950/60 dark:text-amber-400">
          <ClockAlert className="h-7 w-7" />
        </div>

        <h1 className="mt-4 font-display text-2xl font-bold text-slate-900 dark:text-white">
          Admin Approval Pending
        </h1>

        <p className="mt-3 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
          {state.justRegistered
            ? 'Your MediGrid account has been created successfully. Your registration is pending approval by the Super Admin. You will receive access after your account has been verified.'
            : 'Your MediGrid account is currently awaiting verification and approval from the Super Admin. You will be able to access your assigned PHC dashboard once approved.'}
        </p>

        {registeredUser && (
          <div className="mt-5 rounded-2xl border border-slate-200 bg-slate-50 p-4 text-left text-xs dark:border-slate-800 dark:bg-slate-800/60">
            <div className="flex justify-between py-1">
              <span className="text-slate-500">Full Name:</span>
              <span className="font-semibold text-slate-900 dark:text-white">
                {registeredUser.fullName}
              </span>
            </div>
            <div className="flex justify-between py-1">
              <span className="text-slate-500">Email:</span>
              <span className="font-mono">{registeredUser.email}</span>
            </div>
            <div className="flex justify-between py-1">
              <span className="text-slate-500">PHC Assigned:</span>
              <span className="font-semibold">{registeredUser.phcName}</span>
            </div>
            <div className="flex justify-between py-1">
              <span className="text-slate-500">Approval Status:</span>
              <span className="rounded-full bg-amber-100 px-2 py-0.5 font-bold uppercase text-amber-800">
                pending
              </span>
            </div>
          </div>
        )}

        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          <Link
            to="/login"
            className="inline-flex items-center gap-2 rounded-xl bg-teal-600 px-5 py-2.5 text-xs font-semibold text-white hover:bg-teal-700"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to Login
          </Link>
        </div>

        <p className="mt-5 inline-flex items-center gap-1.5 text-[11px] text-slate-400">
          <ShieldCheck className="h-3.5 w-3.5 text-teal-600" />
          Super Admin verification protects PHC medicine inventory integrity.
        </p>
      </div>
    </div>
  );
}
