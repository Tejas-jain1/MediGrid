import { useEffect, useState } from 'react';
import { Users, CheckCircle2, XCircle, Ban, RotateCcw, Eye, X } from 'lucide-react';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import StatusBadge from '../components/StatusBadge';

export default function UserManagement({ refreshKey, triggerRefresh }) {
  const { user } = useAuth();
  const [users, setUsers] = useState([]);
  const [filter, setFilter] = useState('ALL');
  const [selectedUser, setSelectedUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');

  const loadUsers = async () => {
    setLoading(true);
    try {
      const res = await api.getUsers();
      setUsers(res.users || []);
      setError('');
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadUsers();
  }, [refreshKey]);

  const handleAction = async (target, action) => {
    setError('');
    setFeedback('');
    try {
      if (action === 'approve') await api.approveUser(target.id);
      if (action === 'reject') await api.rejectUser(target.id, 'Rejected by District Admin');
      if (action === 'suspend') await api.suspendUser(target.id, 'Suspended by District Admin');
      if (action === 'reactivate') await api.reactivateUser(target.id);
      setFeedback(`Updated ${target.fullName} (${action}).`);
      setSelectedUser(null);
      triggerRefresh();
    } catch (err) {
      setError(err.message);
    }
  };

  const visible = users.filter((u) =>
    filter === 'ALL' ? true : u.verificationStatus === filter
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
            User Approval Management ({user?.district} District)
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Verify PHC registrations, approve or reject new accounts, and manage active staff access
          </p>
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-full bg-teal-50 px-3 py-1 text-xs font-semibold text-teal-800 dark:bg-teal-950/70 dark:text-teal-300">
          <Users className="h-3.5 w-3.5" />
          Pending Approvals: {users.filter((u) => u.verificationStatus === 'PENDING').length}
        </span>
      </div>

      {feedback && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300">
          {feedback}
        </div>
      )}
      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-medium text-rose-800 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-300">
          {error}
        </div>
      )}

      <div className="flex flex-wrap gap-1.5 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        {['ALL', 'PENDING', 'APPROVED', 'REJECTED', 'SUSPENDED'].map((st) => (
          <button
            key={st}
            onClick={() => setFilter(st)}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              filter === st
                ? 'bg-slate-900 text-white dark:bg-teal-600'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300'
            }`}
          >
            {st}
          </button>
        ))}
      </div>

      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
        {loading ? (
          <div className="py-12 text-center text-xs text-slate-400">Loading users...</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-800/70 dark:text-slate-400">
                <tr>
                  <th className="px-4 py-3 font-semibold">User</th>
                  <th className="px-4 py-3 font-semibold">Mobile</th>
                  <th className="px-4 py-3 font-semibold">Role</th>
                  <th className="px-4 py-3 font-semibold">PHC & District</th>
                  <th className="px-4 py-3 font-semibold">Registered</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                  <th className="px-4 py-3 font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {visible.map((u) => (
                  <tr key={u.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                    <td className="px-4 py-3">
                      <div className="font-semibold text-slate-900 dark:text-white">
                        {u.fullName}
                      </div>
                      <div className="text-[11px] text-slate-400">{u.email}</div>
                    </td>
                    <td className="px-4 py-3 font-mono text-slate-600 dark:text-slate-400">
                      {u.mobile}
                    </td>
                    <td className="px-4 py-3 font-semibold text-teal-700 dark:text-teal-300">
                      {u.role}
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-medium text-slate-800 dark:text-slate-200">
                        {u.phcName}
                      </div>
                      <div className="font-mono text-[10px] text-slate-400">
                        {u.phcId} • {u.district}
                      </div>
                    </td>
                    <td className="px-4 py-3 font-mono text-[11px] text-slate-500">
                      {new Date(u.createdAt).toLocaleDateString()}
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge
                        status={u.verificationStatus === 'APPROVED' ? 'Optimal' : u.verificationStatus}
                      />
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-1.5">
                        <button
                          onClick={() => setSelectedUser(u)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300"
                        >
                          <Eye className="h-3 w-3" /> Details
                        </button>
                        {u.verificationStatus === 'PENDING' && (
                          <>
                            <button
                              onClick={() => handleAction(u, 'approve')}
                              className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700"
                            >
                              <CheckCircle2 className="h-3 w-3" /> Approve
                            </button>
                            <button
                              onClick={() => handleAction(u, 'reject')}
                              className="inline-flex items-center gap-1 rounded-lg border border-rose-200 px-2 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-50 dark:border-rose-800 dark:text-rose-300"
                            >
                              <XCircle className="h-3 w-3" /> Reject
                            </button>
                          </>
                        )}
                        {u.verificationStatus === 'APPROVED' && u.id !== user?.id && (
                          <button
                            onClick={() => handleAction(u, 'suspend')}
                            className="inline-flex items-center gap-1 rounded-lg border border-rose-200 px-2 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-50 dark:border-rose-800 dark:text-rose-300"
                          >
                            <Ban className="h-3 w-3" /> Suspend
                          </button>
                        )}
                        {(u.verificationStatus === 'SUSPENDED' ||
                          u.verificationStatus === 'REJECTED') && (
                          <button
                            onClick={() => handleAction(u, 'reactivate')}
                            className="inline-flex items-center gap-1 rounded-lg bg-teal-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-teal-700"
                          >
                            <RotateCcw className="h-3 w-3" /> Reactivate
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {selectedUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-700 dark:bg-slate-900">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3 dark:border-slate-800">
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Applicant Details
              </h3>
              <button onClick={() => setSelectedUser(null)}>
                <X className="h-5 w-5 text-slate-400" />
              </button>
            </div>
            <dl className="mt-4 space-y-2 text-xs">
              <div className="flex justify-between">
                <dt className="text-slate-500">Full Name</dt>
                <dd className="font-semibold text-slate-900 dark:text-white">
                  {selectedUser.fullName}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500">Email</dt>
                <dd className="font-mono">{selectedUser.email}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500">Mobile</dt>
                <dd className="font-mono">{selectedUser.mobile}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500">Designation</dt>
                <dd>{selectedUser.designation}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500">PHC</dt>
                <dd>
                  {selectedUser.phcName} ({selectedUser.phcId})
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500">District / State</dt>
                <dd>
                  {selectedUser.district}, {selectedUser.state}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500">Staff ID</dt>
                <dd className="font-mono">{selectedUser.staffId || 'N/A'}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500">Status</dt>
                <dd className="font-bold">{selectedUser.verificationStatus}</dd>
              </div>
            </dl>
          </div>
        </div>
      )}
    </div>
  );
}
