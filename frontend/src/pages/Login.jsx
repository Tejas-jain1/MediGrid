import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Activity,
  Mail,
  Lock,
  Eye,
  EyeOff,
  LogIn,
  ShieldCheck,
  Sparkles,
  AlertCircle,
  FlaskConical,
} from 'lucide-react';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';

export default function Login() {
  const { login, user } = useAuth();
  const navigate = useNavigate();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [adminModeHint, setAdminModeHint] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [demoAccounts, setDemoAccounts] = useState([]);

  useEffect(() => {
    if (user) {
      navigate(user.role === 'super_admin' ? '/admin/dashboard' : '/', { replace: true });
    }
  }, [user, navigate]);

  useEffect(() => {
    api
      .getDemoAccounts()
      .then((res) => {
        if (res.enabled) setDemoAccounts(res.accounts || []);
      })
      .catch(() => {});
  }, []);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    if (!email.trim() || !password) {
      setError('Please enter both your email address and password.');
      return;
    }
    setLoading(true);
    try {
      const loggedInUser = await login({ email: email.trim(), password, rememberMe });
      navigate(loggedInUser.role === 'super_admin' ? '/admin/dashboard' : '/', {
        replace: true,
      });
    } catch (err) {
      const status = err.approvalStatus?.toLowerCase();
      if (status === 'pending') {
        navigate('/pending-approval', { state: { email: email.trim() } });
        return;
      }
      if (status === 'rejected') {
        navigate('/rejected', { state: { reason: err.rejectionReason } });
        return;
      }
      if (status === 'suspended') {
        navigate('/suspended', { state: { reason: err.rejectionReason } });
        return;
      }
      setError(err.message || 'Sign in failed.');
    } finally {
      setLoading(false);
    }
  };

  const fillDemoAccount = (acc) => {
    setEmail(acc.email);
    setPassword('MediGrid@2026');
    setAdminModeHint(acc.role === 'super_admin');
    setError('');
  };

  const handleAdminLinkClick = () => {
    setAdminModeHint(true);
    setError('');
    const superDemo = demoAccounts.find((a) => a.role === 'super_admin');
    if (superDemo && !email) {
      setEmail(superDemo.email);
    }
  };

  return (
    <div className="relative flex min-h-screen items-center justify-center overflow-hidden bg-gradient-to-br from-slate-50 via-teal-50/40 to-sky-50 px-4 py-10 dark:from-slate-950 dark:via-slate-900 dark:to-slate-950">
      <div className="pointer-events-none absolute inset-0 overflow-hidden opacity-40 dark:opacity-20">
        <svg className="absolute -left-24 -top-24 h-96 w-96 text-teal-200 dark:text-teal-900" viewBox="0 0 200 200" fill="currentColor">
          <path d="M80 20h40v60h60v40h-60v60H80v-60H20V80h60z" />
        </svg>
        <svg className="absolute -bottom-24 -right-24 h-96 w-96 text-sky-200 dark:text-sky-900" viewBox="0 0 200 200" fill="currentColor">
          <circle cx="100" cy="100" r="80" />
        </svg>
      </div>

      <div className="relative z-10 grid w-full max-w-4xl grid-cols-1 overflow-hidden rounded-3xl border border-slate-200/80 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900 lg:grid-cols-12">
        {/* Left Branding Panel */}
        <div className="flex flex-col justify-between bg-gradient-to-br from-teal-700 via-teal-800 to-emerald-900 p-8 text-white lg:col-span-5">
          <div>
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-white/15 backdrop-blur">
                <Activity className="h-6 w-6 text-teal-200" />
              </div>
              <div>
                <h1 className="font-display text-2xl font-extrabold tracking-tight">MediGrid</h1>
                <p className="text-[11px] font-medium uppercase tracking-wider text-teal-200">
                  PHC Supply & Exchange Network
                </p>
              </div>
            </div>

            <h2 className="mt-8 font-display text-xl font-bold leading-snug">
              MediGrid — Smart Medicine Inventory & Redistribution Network
            </h2>
            <p className="mt-3 text-xs leading-relaxed text-teal-100/90">
              Monitor Primary Health Centre batches, prevent near-expiry wastage, forecast seasonal
              demand surges, and coordinate verified PHC-to-PHC medicine exchanges in real time.
            </p>
          </div>

          <div className="mt-8 space-y-3 rounded-2xl bg-white/10 p-4 text-xs backdrop-blur-sm">
            <div className="flex items-center gap-2 font-semibold text-teal-100">
              <ShieldCheck className="h-4 w-4 text-emerald-300" />
              Super Admin Approval & RBAC
            </div>
            <p className="text-[11px] leading-relaxed text-teal-100/80">
              New PHC staff and PHC Admin registrations require Super Admin verification before
              accessing protected inventory dashboards.
            </p>
          </div>
        </div>

        {/* Right Form Panel */}
        <div className="p-7 sm:p-9 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
                {adminModeHint ? 'Administrator Sign In' : 'Sign in to MediGrid'}
              </h2>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                {adminModeHint
                  ? 'Sign in with your Super Admin credentials to manage approvals & PHCs'
                  : 'Enter your Super Admin, PHC Admin, or Pharmacist credentials'}
              </p>
            </div>
            {demoAccounts.length > 0 && (
              <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 text-[10px] font-bold uppercase text-amber-800 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                <FlaskConical className="h-3 w-3" /> Demo Auth Mode
              </span>
            )}
          </div>

          {adminModeHint && (
            <div className="mt-3 flex items-center justify-between rounded-xl border border-teal-200 bg-teal-50/70 px-3 py-2 text-xs text-teal-900 dark:border-teal-800 dark:bg-teal-950/40 dark:text-teal-200">
              <span className="flex items-center gap-1.5 font-semibold">
                <ShieldCheck className="h-4 w-4 text-teal-600" />
                Super Admin Portal Access
              </span>
              <button
                type="button"
                onClick={() => setAdminModeHint(false)}
                className="text-[11px] font-semibold underline"
              >
                Standard view
              </button>
            </div>
          )}

          {error && (
            <div className="mt-4 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-medium text-rose-800 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-300">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="mt-5 space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Email Address
              </label>
              <div className="relative mt-1.5">
                <Mail className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="superadmin@medigrid.demo"
                  className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-10 pr-3 text-sm text-slate-900 focus:border-teal-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Password
              </label>
              <div className="relative mt-1.5">
                <Lock className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                  className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-10 pr-10 text-sm text-slate-900 focus:border-teal-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((s) => !s)}
                  className="absolute right-3 top-2.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <div className="flex items-center justify-between text-xs">
              <label className="flex items-center gap-2 text-slate-600 dark:text-slate-400">
                <input
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(e) => setRememberMe(e.target.checked)}
                  className="rounded border-slate-300 text-teal-600 focus:ring-teal-500"
                />
                Remember me
              </label>
              <Link
                to="/forgot-password"
                className="font-semibold text-teal-700 hover:text-teal-800 dark:text-teal-400"
              >
                Forgot password?
              </Link>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-teal-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-teal-700 disabled:opacity-60"
            >
              {loading ? (
                <>
                  <span className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" />
                  Signing in...
                </>
              ) : (
                <>
                  <LogIn className="h-4 w-4" />
                  {adminModeHint ? 'Sign In as Administrator' : 'Sign In'}
                </>
              )}
            </button>
          </form>

          <div className="mt-5 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
            <span>
              New PHC staff?{' '}
              <Link
                to="/register"
                className="font-semibold text-teal-700 hover:underline dark:text-teal-400"
              >
                Register here
              </Link>
            </span>

            <button
              type="button"
              onClick={handleAdminLinkClick}
              className="font-semibold text-slate-700 hover:text-teal-700 hover:underline dark:text-slate-300 dark:hover:text-teal-400"
            >
              Administrator? Sign in here
            </button>
          </div>

          {/* Demo Auth Quick-Fill (Shown ONLY in Demo Auth Mode when Supabase is not configured) */}
          {demoAccounts.length > 0 && (
            <div className="mt-5 rounded-2xl border border-amber-200 bg-amber-50/70 p-3.5 dark:border-amber-800/50 dark:bg-amber-950/30">
              <div className="mb-2 flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-amber-800 dark:text-amber-300">
                  <Sparkles className="h-3.5 w-3.5" />
                  Demo Auth Quick-Fill (Password: MediGrid@2026)
                </span>
              </div>
              <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                {demoAccounts.map((acc) => (
                  <button
                    key={acc.email}
                    type="button"
                    onClick={() => fillDemoAccount(acc)}
                    className={`rounded-lg border px-2.5 py-1.5 text-left text-[11px] transition hover:border-teal-400 ${
                      acc.role === 'super_admin'
                        ? 'border-teal-300 bg-teal-50/70 dark:border-teal-700 dark:bg-teal-950/50'
                        : 'border-amber-200/80 bg-white dark:border-slate-700 dark:bg-slate-800'
                    }`}
                  >
                    <div className="flex items-center justify-between font-semibold text-slate-900 dark:text-white">
                      <span className="truncate">{acc.fullName}</span>
                      <span
                        className={`ml-1 rounded px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                          acc.approvalStatus === 'pending'
                            ? 'bg-amber-100 text-amber-800'
                            : acc.role === 'super_admin'
                              ? 'bg-teal-600 text-white'
                              : 'bg-teal-100 text-teal-800 dark:bg-teal-900/60 dark:text-teal-300'
                        }`}
                      >
                        {acc.approvalStatus === 'pending' ? 'pending' : acc.role}
                      </span>
                    </div>
                    <div className="truncate font-mono text-[10px] text-slate-500 dark:text-slate-400">
                      {acc.email}
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
