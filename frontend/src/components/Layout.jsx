import { useMemo, useState } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  Building2,
  PackageSearch,
  Layers,
  ClockAlert,
  TrendingDown,
  FilePlus2,
  PackageCheck,
  ArrowLeftRight,
  Bell,
  History,
  FileBarChart2,
  Users,
  Settings,
  RotateCcw,
  Menu,
  X,
  Activity,
  ShieldCheck,
  Sun,
  Moon,
  Search,
  ChevronDown,
  LogOut,
  UserCircle2,
  CheckCheck,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useNotifications } from '../context/NotificationContext';

export default function Layout({
  children,
  scenario,
  onScenarioChange,
  onResetDemo,
  theme,
  onToggleTheme,
  realtimeStatus = 'offline',
}) {
  const { user, dataSource, authMode, logout } = useAuth();
  const { notifications, unreadCount, toasts, dismissToast, markRead, markAllRead } =
    useNotifications();
  const navigate = useNavigate();

  const [mobileOpen, setMobileOpen] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');

  const isDark = theme === 'dark';

  const navItems = useMemo(() => {
    const role = user?.role;
    const base = [
      { to: '/admin/dashboard', label: 'Admin Dashboard', icon: ShieldCheck, roles: ['super_admin'] },
      { to: '/admin/users', label: 'User Approvals', icon: Users, roles: ['super_admin'] },
      { to: '/', label: role === 'super_admin' ? 'Grid Analytics' : 'Dashboard', icon: LayoutDashboard, roles: ['phc_admin', 'phc_staff', 'super_admin'] },
      { to: '/phcs', label: 'PHC Management', icon: Building2, roles: ['phc_admin', 'phc_staff', 'super_admin'] },
      { to: '/inventory', label: 'Inventory', icon: PackageSearch, roles: ['phc_admin', 'phc_staff', 'super_admin'] },
      { to: '/batches', label: 'Medicine Batches', icon: Layers, roles: ['phc_admin', 'phc_staff', 'super_admin'] },
      { to: '/expiry', label: 'Expiry Alerts', icon: ClockAlert, roles: ['phc_admin', 'phc_staff', 'super_admin'] },
      { to: '/forecasting', label: 'Demand Forecasting', icon: TrendingDown, roles: ['phc_admin', 'phc_staff', 'super_admin'] },
      { to: '/post-requirement', label: 'Post Requirement', icon: FilePlus2, roles: ['phc_admin', 'phc_staff', 'super_admin'] },
      { to: '/post-surplus', label: 'Post Surplus', icon: PackageCheck, roles: ['phc_admin', 'phc_staff', 'super_admin'] },
      { to: '/exchange', label: 'Medicine Exchange', icon: ArrowLeftRight, roles: ['phc_admin', 'phc_staff', 'super_admin'] },
      { to: '/notifications', label: 'Notifications', icon: Bell, badge: unreadCount, roles: ['phc_admin', 'phc_staff', 'super_admin'] },
      { to: '/redistribution', label: 'Transfer History', icon: History, roles: ['phc_admin', 'phc_staff', 'super_admin'] },
      { to: '/reports', label: 'Reports', icon: FileBarChart2, roles: ['phc_admin', 'super_admin'] },
      { to: '/profile', label: 'Settings', icon: Settings, roles: ['phc_admin', 'phc_staff', 'super_admin'] },
    ];
    return base.filter((item) => !role || item.roles.includes(role));
  }, [user?.role, unreadCount]);

  const handleReset = async () => {
    setResetting(true);
    try {
      await onResetDemo();
    } finally {
      setResetting(false);
    }
  };

  const handleNotificationClick = async (notif) => {
    if (!notif.isRead) {
      await markRead(notif.id).catch(() => {});
    }
    setNotifOpen(false);
    if (notif.notificationType?.startsWith('USER_')) {
      navigate(user?.role === 'super_admin' ? '/admin/users' : '/profile');
    } else if (notif.relatedExchangeId || notif.relatedMatchId) {
      navigate('/exchange');
    } else if (notif.relatedRequirementId) {
      navigate('/post-requirement');
    } else if (notif.relatedOfferId) {
      navigate('/post-surplus');
    } else {
      navigate('/notifications');
    }
  };

  const handleSearchSubmit = (e) => {
    e.preventDefault();
    if (!searchTerm.trim()) return;
    navigate(`/inventory?q=${encodeURIComponent(searchTerm.trim())}`);
  };

  return (
    <div className="flex min-h-screen bg-slate-50 text-slate-900 transition-colors duration-200 dark:bg-slate-950 dark:text-slate-100">
      {mobileOpen && (
        <div
          className="fixed inset-0 z-30 bg-slate-900/50 lg:hidden"
          onClick={() => setMobileOpen(false)}
        />
      )}

      {/* Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 flex w-64 flex-col border-r border-slate-200 bg-white transition-transform duration-200 dark:border-slate-800 dark:bg-slate-900 lg:static lg:translate-x-0 ${
          mobileOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex h-16 items-center justify-between border-b border-slate-100 px-5 dark:border-slate-800">
          <Link to="/" className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-teal-600 to-emerald-600 text-white shadow-sm">
              <Activity className="h-5 w-5" />
            </div>
            <div>
              <span className="font-display text-lg font-extrabold tracking-tight text-slate-900 dark:text-white">
                Medi<span className="text-teal-600 dark:text-teal-400">Grid</span>
              </span>
              <p className="text-[10px] font-medium uppercase tracking-wider text-slate-400 dark:text-slate-500">
                {user?.role === 'super_admin' ? 'Super Admin' : 'PHC Control'}
              </p>
            </div>
          </Link>
          <button
            className="rounded-lg p-1 text-slate-400 lg:hidden"
            onClick={() => setMobileOpen(false)}
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <nav className="flex-1 space-y-0.5 overflow-y-auto p-3">
          {navItems.map(({ to, label, icon: Icon, badge }) => (
            <NavLink
              key={to}
              to={to}
              end={to === '/'}
              onClick={() => setMobileOpen(false)}
              className={({ isActive }) =>
                `flex items-center justify-between rounded-xl px-3.5 py-2 text-xs font-semibold transition-colors ${
                  isActive
                    ? 'bg-teal-50 text-teal-800 shadow-sm ring-1 ring-teal-200/70 dark:bg-teal-950/60 dark:text-teal-300 dark:ring-teal-800/70'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100'
                }`
              }
            >
              <span className="flex items-center gap-3">
                <Icon className="h-4 w-4 shrink-0" />
                <span>{label}</span>
              </span>
              {badge > 0 && (
                <span className="rounded-full bg-rose-600 px-1.5 py-0.5 text-[10px] font-bold text-white">
                  {badge}
                </span>
              )}
            </NavLink>
          ))}
        </nav>

        <div className="border-t border-slate-100 p-3.5 dark:border-slate-800">
          <div className="rounded-xl bg-slate-50 p-3 text-xs text-slate-600 dark:bg-slate-800/70 dark:text-slate-400">
            <div className="flex items-center gap-1.5 font-semibold text-slate-800 dark:text-slate-200">
              <ShieldCheck className="h-4 w-4 text-teal-600 dark:text-teal-400" />
              {user?.phcName}
            </div>
            <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
              {user?.role} • {user?.district}
            </p>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white/95 px-4 py-2.5 backdrop-blur dark:border-slate-800 dark:bg-slate-900/95 lg:px-6">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setMobileOpen(true)}
              className="rounded-lg border border-slate-200 p-2 text-slate-600 dark:border-slate-700 dark:text-slate-300 lg:hidden"
              aria-label="Open menu"
            >
              <Menu className="h-5 w-5" />
            </button>

            <Link
              to={user?.role === 'super_admin' ? '/admin/dashboard' : '/'}
              className="hidden items-center gap-1.5 rounded-lg bg-slate-100 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200 sm:inline-flex"
            >
              <LayoutDashboard className="h-3.5 w-3.5 text-teal-600" />
              {user?.role === 'super_admin' ? 'Admin Dashboard' : 'Dashboard'}
            </Link>

            <span
              className={`hidden rounded-full px-2 py-0.5 text-[10px] font-bold uppercase lg:inline-block ${
                authMode === 'supabase_auth'
                  ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                  : 'bg-amber-50 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
              }`}
            >
              {authMode === 'supabase_auth' ? 'Supabase Auth' : 'Demo Auth'}
            </span>

            {realtimeStatus === 'live' && (
              <span
                className="hidden items-center gap-1.5 rounded-full bg-teal-50 px-2.5 py-0.5 text-[10px] font-bold uppercase text-teal-700 dark:bg-teal-950/60 dark:text-teal-300 lg:inline-flex"
                title="Connected to Supabase Realtime — dashboard updates sync live"
              >
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500" />
                Live Sync
              </span>
            )}

            <form onSubmit={handleSearchSubmit} className="relative hidden md:block">
              <Search className="absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search medicines, batches..."
                className="w-56 rounded-lg border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-3 text-xs text-slate-800 focus:border-teal-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              />
            </form>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Demand Scenario */}
            <select
              aria-label="Demand Scenario"
              value={scenario}
              onChange={(e) => onScenarioChange(e.target.value)}
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800 shadow-sm focus:border-teal-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            >
              <option value="baseline">Baseline (7d Avg)</option>
              <option value="dengue">Dengue (+45%)</option>
              <option value="malaria">Malaria (+50%)</option>
              <option value="monsoon">Monsoon (+35%)</option>
            </select>

            {dataSource !== 'supabase' && (user?.role === 'super_admin' || user?.role === 'phc_admin') && (
              <button
                onClick={handleReset}
                disabled={resetting}
                className="hidden items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 sm:inline-flex"
                title="Reset demo dataset"
              >
                <RotateCcw className={`h-3.5 w-3.5 ${resetting ? 'animate-spin' : ''}`} />
                Reset
              </button>
            )}

            {/* Notification Bell Dropdown */}
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setNotifOpen((o) => !o);
                  setProfileOpen(false);
                }}
                aria-label="Notifications"
                className="relative flex h-9 w-9 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                <Bell className="h-4 w-4" />
                {unreadCount > 0 && (
                  <span className="absolute -right-1 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-rose-600 px-1 text-[10px] font-bold text-white">
                    {unreadCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900 sm:w-96">
                  <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3 dark:border-slate-800">
                    <span className="font-display text-xs font-bold text-slate-900 dark:text-white">
                      Notifications ({unreadCount} unread)
                    </span>
                    {unreadCount > 0 && (
                      <button
                        onClick={markAllRead}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-teal-700 hover:underline dark:text-teal-400"
                      >
                        <CheckCheck className="h-3.5 w-3.5" /> Mark all read
                      </button>
                    )}
                  </div>
                  <div className="max-h-80 divide-y divide-slate-100 overflow-y-auto dark:divide-slate-800">
                    {notifications.length === 0 ? (
                      <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                        No notifications yet.
                      </div>
                    ) : (
                      notifications.slice(0, 8).map((n) => (
                        <button
                          key={n.id}
                          onClick={() => handleNotificationClick(n)}
                          className={`block w-full px-4 py-3 text-left transition hover:bg-slate-50 dark:hover:bg-slate-800/70 ${
                            !n.isRead ? 'bg-teal-50/50 dark:bg-teal-950/30' : ''
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-slate-900 dark:text-white">
                              {n.title}
                            </span>
                            {!n.isRead && (
                              <span className="h-2 w-2 shrink-0 rounded-full bg-teal-600" />
                            )}
                          </div>
                          <p className="mt-1 line-clamp-2 text-[11px] text-slate-600 dark:text-slate-300">
                            {n.message}
                          </p>
                          <p className="mt-1 font-mono text-[10px] text-slate-400">
                            {new Date(n.createdAt).toLocaleString()}
                          </p>
                        </button>
                      ))
                    )}
                  </div>
                  <Link
                    to="/notifications"
                    onClick={() => setNotifOpen(false)}
                    className="block border-t border-slate-100 bg-slate-50 py-2.5 text-center text-xs font-semibold text-teal-700 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-800/60 dark:text-teal-400"
                  >
                    View Full Notification History
                  </Link>
                </div>
              )}
            </div>

            {/* User Profile Dropdown */}
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setProfileOpen((o) => !o);
                  setNotifOpen(false);
                }}
                className="flex items-center gap-2 rounded-full border border-slate-200 bg-white py-1 pl-2 pr-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                <UserCircle2 className="h-5 w-5 text-teal-600 dark:text-teal-400" />
                <span className="hidden max-w-[120px] truncate sm:inline">{user?.fullName}</span>
                <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
              </button>

              {profileOpen && (
                <div className="absolute right-0 mt-2 w-64 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900">
                  <div className="border-b border-slate-100 px-4 py-3 dark:border-slate-800">
                    <p className="text-xs font-bold text-slate-900 dark:text-white">
                      {user?.fullName}
                    </p>
                    <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                      {user?.email}
                    </p>
                    <div className="mt-1.5 flex items-center gap-1.5">
                      <span className="rounded bg-teal-50 px-2 py-0.5 text-[10px] font-bold text-teal-800 dark:bg-teal-950/70 dark:text-teal-300">
                        {user?.role}
                      </span>
                      <span className="truncate text-[10px] text-slate-500">{user?.phcName}</span>
                    </div>
                  </div>
                  <div className="p-1.5 text-xs">
                    <Link
                      to="/profile"
                      onClick={() => setProfileOpen(false)}
                      className="flex items-center gap-2 rounded-lg px-3 py-2 font-medium text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                      <Settings className="h-4 w-4" /> Profile & Password
                    </Link>
                    <button
                      onClick={() => {
                        setProfileOpen(false);
                        logout();
                      }}
                      className="flex w-full items-center gap-2 rounded-lg px-3 py-2 font-medium text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/40"
                    >
                      <LogOut className="h-4 w-4" /> Logout
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Circular Day / Dark Mode Toggle Button at Top-Right Corner */}
            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={isDark ? 'Switch to Day Mode' : 'Switch to Dark Mode'}
              title={isDark ? 'Switch to Day Mode' : 'Switch to Dark Mode'}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-700 shadow-sm transition-all hover:scale-105 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-amber-300 dark:hover:bg-slate-700"
            >
              {isDark ? (
                <Sun className="h-4 w-4 text-amber-400" />
              ) : (
                <Moon className="h-4 w-4 text-slate-700" />
              )}
            </button>
          </div>
        </header>

        <main className="mx-auto w-full max-w-7xl flex-1 space-y-5 p-4 lg:p-6">
          {children}
        </main>
      </div>

      {/* Real-Time Toast Alerts Stack */}
      {toasts.length > 0 && (
        <div className="fixed bottom-4 right-4 z-50 flex w-80 flex-col gap-2 sm:w-96">
          {toasts.map((t) => (
            <div
              key={t.id}
              className="rounded-2xl border border-teal-200 bg-white p-3.5 shadow-xl dark:border-teal-800 dark:bg-slate-900"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Bell className="h-4 w-4 shrink-0 text-teal-600 dark:text-teal-400" />
                  <p className="text-xs font-bold text-slate-900 dark:text-white">{t.title}</p>
                </div>
                <button
                  onClick={() => dismissToast(t.id)}
                  className="text-slate-400 hover:text-slate-600"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
              <p className="mt-1 text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">
                {t.message}
              </p>
              <button
                onClick={() => {
                  dismissToast(t.id);
                  handleNotificationClick(t);
                }}
                className="mt-2 text-[11px] font-semibold text-teal-700 hover:underline dark:text-teal-400"
              >
                Open Details →
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
