import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Users,
  ClockAlert,
  UserCheck,
  UserX,
  Ban,
  Building2,
  ArrowRight,
} from 'lucide-react';
import { api } from '../api/client';
import StatCard from '../components/StatCard';
import UserManagement from './UserManagement';

export default function AdminDashboard({ refreshKey, triggerRefresh }) {
  const [counts, setCounts] = useState(null);

  useEffect(() => {
    api
      .getAdminSummary()
      .then((res) => setCounts(res.counts))
      .catch(() => {});
  }, [refreshKey]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div>
          <span className="rounded-full bg-teal-600 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white">
            Super Admin Command
          </span>
          <h2 className="mt-1 font-display text-xl font-bold text-slate-900 dark:text-white">
            MediGrid Super Admin Dashboard
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Approve PHC staff registrations, manage role assignments, and monitor all PHCs across the grid
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            Inventory & Grid Analytics <ArrowRight className="h-3.5 w-3.5" />
          </Link>
          <Link
            to="/admin/users"
            className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-700"
          >
            Full User Directory <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      </div>

      {/* 6 Super Admin KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <StatCard
          title="Total Registered Users"
          value={counts?.totalUsers ?? '—'}
          subtitle="All staff, PHC admins & super admins"
          icon={Users}
          tone="indigo"
        />
        <StatCard
          title="Pending Approvals"
          value={counts?.pendingApprovals ?? '—'}
          subtitle="Awaiting Super Admin verification"
          icon={ClockAlert}
          tone="amber"
        />
        <StatCard
          title="Approved Users"
          value={counts?.approvedUsers ?? '—'}
          subtitle="Active verified accounts"
          icon={UserCheck}
          tone="emerald"
        />
        <StatCard
          title="Rejected Users"
          value={counts?.rejectedUsers ?? '—'}
          subtitle="Denied registrations"
          icon={UserX}
          tone="rose"
        />
        <StatCard
          title="Suspended Users"
          value={counts?.suspendedUsers ?? '—'}
          subtitle="Temporarily blocked accounts"
          icon={Ban}
          tone="slate"
        />
        <StatCard
          title="Total PHCs"
          value={counts?.totalPhcs ?? '—'}
          subtitle="Registered health centres in grid"
          icon={Building2}
          tone="teal"
        />
      </div>

      {/* Embedded 4-Tab User Management Section */}
      <UserManagement
        refreshKey={refreshKey}
        triggerRefresh={triggerRefresh}
        embedded
      />
    </div>
  );
}
