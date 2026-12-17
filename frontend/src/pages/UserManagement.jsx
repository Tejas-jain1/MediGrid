import { useEffect, useState } from 'react';
import {
  Users,
  CheckCircle2,
  XCircle,
  Ban,
  RotateCcw,
  Eye,
  X,
  UserCog,
  ShieldCheck,
} from 'lucide-react';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import StatusBadge from '../components/StatusBadge';

const TABS = [
  { id: 'pending', label: 'Pending Requests' },
  { id: 'approved', label: 'Approved Users' },
  { id: 'rejected', label: 'Rejected Users' },
  { id: 'suspended', label: 'Suspended Users' },
];

export default function UserManagement({ refreshKey, triggerRefresh, embedded = false }) {
  const { user } = useAuth();
  const [summary, setSummary] = useState(null);
  const [activeTab, setActiveTab] = useState('pending');
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');

  // Modals
  const [detailUser, setDetailUser] = useState(null);
  const [approveModal, setApproveModal] = useState(null); // { target, role, phcId }
  const [rejectModal, setRejectModal] = useState(null); // { target, reason }
  const [assignModal, setAssignModal] = useState(null); // { target, role, phcId }

  const loadData = async () => {
    setLoading(true);
    try {
      const res = await api.getAdminSummary();
      setSummary(res);
      setError('');
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [refreshKey]);

  const users = summary?.users || [];
  const phcs = summary?.phcs || [];
  const adminAuditLogs = summary?.adminAuditLogs || [];
  const visibleUsers = users.filter((u) => u.approvalStatus === activeTab);

  const handleConfirmApprove = async (e) => {
    e.preventDefault();
    if (!approveModal) return;
    setError('');
    setFeedback('');
    try {
      await api.approveUser(approveModal.target.id, {
        role: approveModal.role,
        phcId: approveModal.phcId,
      });
      setFeedback(
        `Approved ${approveModal.target.fullName} as ${approveModal.role} (${approveModal.phcId || 'Central'}).`
      );
      setApproveModal(null);
      triggerRefresh();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleConfirmReject = async (e) => {
    e.preventDefault();
    if (!rejectModal) return;
    setError('');
    setFeedback('');
    try {
      await api.rejectUser(rejectModal.target.id, rejectModal.reason);
      setFeedback(`Rejected registration for ${rejectModal.target.fullName}.`);
      setRejectModal(null);
      triggerRefresh();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleSuspend = async (target) => {
    const reason = window.prompt(`Enter suspension reason for ${target.fullName}:`, 'Policy review');
    if (reason === null) return;
    setError('');
    setFeedback('');
    try {
      await api.suspendUser(target.id, reason);
      setFeedback(`Suspended ${target.fullName}.`);
      triggerRefresh();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleReactivate = async (target) => {
    setError('');
    setFeedback('');
    try {
      await api.reactivateUser(target.id);
      setFeedback(`Reactivated ${target.fullName}.`);
      triggerRefresh();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleSaveAssignment = async (e) => {
    e.preventDefault();
    if (!assignModal) return;
    setError('');
    setFeedback('');
    try {
      await api.updateUserAssignment(assignModal.target.id, {
        role: assignModal.role,
        phcId: assignModal.phcId,
      });
      setFeedback(`Updated role/PHC assignment for ${assignModal.target.fullName}.`);
      setAssignModal(null);
      triggerRefresh();
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <div className="space-y-5">
      {!embedded && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
              Super Admin User & Approval Management
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Review registrations, approve with verified role & PHC assignment, or manage active staff
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-teal-50 px-3 py-1 text-xs font-semibold text-teal-800 dark:bg-teal-950/70 dark:text-teal-300">
            <Users className="h-3.5 w-3.5" />
            Pending Requests: {users.filter((u) => u.approvalStatus === 'pending').length}
          </span>
        </div>
      )}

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

      {/* 4 Tabs */}
      <div className="flex flex-wrap gap-1.5 rounded-2xl border border-slate-200 bg-white p-2.5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        {TABS.map((t) => {
          const count = users.filter((u) => u.approvalStatus === t.id).length;
          return (
            <button
              key={t.id}
              onClick={() => setActiveTab(t.id)}
              className={`rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                activeTab === t.id
                  ? 'bg-teal-600 text-white shadow-sm'
                  : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
            >
              {t.label} ({count})
            </button>
          );
        })}
      </div>

      {/* Users Table */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
        {loading ? (
          <div className="py-12 text-center text-xs text-slate-400">Loading users...</div>
        ) : visibleUsers.length === 0 ? (
          <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
            No users in {TABS.find((t) => t.id === activeTab)?.label}.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-800/70 dark:text-slate-400">
                <tr>
                  <th className="px-4 py-3 font-semibold">Full Name & Email</th>
                  <th className="px-4 py-3 font-semibold">Requested / Active Role</th>
                  <th className="px-4 py-3 font-semibold">Assigned PHC</th>
                  <th className="px-4 py-3 font-semibold">Registered</th>
                  <th className="px-4 py-3 font-semibold">Approval Status</th>
                  <th className="px-4 py-3 font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {visibleUsers.map((u) => (
                  <tr key={u.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                    <td className="px-4 py-3">
                      <div className="font-semibold text-slate-900 dark:text-white">
                        {u.fullName}
                      </div>
                      <div className="font-mono text-[11px] text-slate-400">{u.email}</div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-semibold text-teal-700 dark:text-teal-300">
                        {u.role}
                      </div>
                      {u.requestedRole && u.requestedRole !== u.role && (
                        <div className="text-[10px] text-slate-400">
                          Requested: {u.requestedRole}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-medium text-slate-800 dark:text-slate-200">
                        {u.phcName || 'Central Grid'}
                      </div>
                      <div className="font-mono text-[10px] text-slate-400">
                        {u.phcId || 'ALL'} {u.district ? `• ${u.district}` : ''}
                      </div>
                    </td>
                    <td className="px-4 py-3 font-mono text-[11px] text-slate-500">
                      {new Date(u.createdAt).toLocaleDateString()}
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge status={u.approvalStatus} />
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-1.5">
                        <button
                          onClick={() => setDetailUser(u)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300"
                        >
                          <Eye className="h-3 w-3" /> View Details
                        </button>

                        {u.approvalStatus === 'pending' && (
                          <>
                            <button
                              onClick={() =>
                                setApproveModal({
                                  target: u,
                                  role: u.requestedRole || 'phc_staff',
                                  phcId: u.phcId || phcs[0]?.id || '',
                                })
                              }
                              className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700"
                            >
                              <CheckCircle2 className="h-3 w-3" /> Approve
                            </button>
                            <button
                              onClick={() =>
                                setRejectModal({
                                  target: u,
                                  reason: '',
                                })
                              }
                              className="inline-flex items-center gap-1 rounded-lg border border-rose-200 px-2 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-50 dark:border-rose-800 dark:text-rose-300"
                            >
                              <XCircle className="h-3 w-3" /> Reject
                            </button>
                          </>
                        )}

                        {u.approvalStatus === 'approved' && (
                          <>
                            <button
                              onClick={() =>
                                setAssignModal({
                                  target: u,
                                  role: u.role,
                                  phcId: u.phcId || phcs[0]?.id || '',
                                })
                              }
                              className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 px-2 py-1 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-50 dark:border-indigo-800 dark:text-indigo-300"
                            >
                              <UserCog className="h-3 w-3" /> Role / PHC
                            </button>
                            {u.id !== user?.id && (
                              <button
                                onClick={() => handleSuspend(u)}
                                className="inline-flex items-center gap-1 rounded-lg border border-rose-200 px-2 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-50 dark:border-rose-800 dark:text-rose-300"
                              >
                                <Ban className="h-3 w-3" /> Suspend
                              </button>
                            )}
                          </>
                        )}

                        {(u.approvalStatus === 'suspended' ||
                          u.approvalStatus === 'rejected') && (
                          <button
                            onClick={() => handleReactivate(u)}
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

      {/* Admin Audit Log */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-3 flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-teal-600 dark:text-teal-400" />
          <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
            Admin User-Approval Audit Log ({adminAuditLogs.length})
          </h3>
        </div>
        {adminAuditLogs.length === 0 ? (
          <p className="text-xs text-slate-500">No administrative approval events logged yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 text-slate-500 dark:border-slate-800 dark:text-slate-400">
                <tr>
                  <th className="pb-2 font-semibold">Timestamp</th>
                  <th className="pb-2 font-semibold">Admin</th>
                  <th className="pb-2 font-semibold">Action</th>
                  <th className="pb-2 font-semibold">Target User</th>
                  <th className="pb-2 font-semibold">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {adminAuditLogs.slice(0, 20).map((log) => (
                  <tr key={log.id}>
                    <td className="py-2 font-mono text-[11px] text-slate-500">
                      {new Date(log.createdAt).toLocaleString()}
                    </td>
                    <td className="py-2 font-mono text-[11px]">{log.adminEmail}</td>
                    <td className="py-2 font-mono font-bold text-teal-700 dark:text-teal-400">
                      {log.action}
                    </td>
                    <td className="py-2">
                      {log.targetName || log.targetEmail}
                    </td>
                    <td className="py-2 font-mono text-[10px] text-slate-500">
                      {JSON.stringify(log.details || {})}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* View Details Modal */}
      {detailUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-700 dark:bg-slate-900">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3 dark:border-slate-800">
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                User Account Details
              </h3>
              <button onClick={() => setDetailUser(null)}>
                <X className="h-5 w-5 text-slate-400" />
              </button>
            </div>
            <dl className="mt-4 space-y-2 text-xs">
              <div className="flex justify-between">
                <dt className="text-slate-500">Full Name</dt>
                <dd className="font-semibold">{detailUser.fullName}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500">Email</dt>
                <dd className="font-mono">{detailUser.email}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500">Contact</dt>
                <dd className="font-mono">{detailUser.mobile || '—'}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500">Requested Role</dt>
                <dd className="font-semibold">{detailUser.requestedRole}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500">Assigned Role</dt>
                <dd className="font-semibold text-teal-700 dark:text-teal-400">
                  {detailUser.role}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500">Assigned PHC</dt>
                <dd>
                  {detailUser.phcName} ({detailUser.phcId || 'Grid'})
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500">Approval Status</dt>
                <dd className="font-bold uppercase">{detailUser.approvalStatus}</dd>
              </div>
              {detailUser.rejectionReason && (
                <div className="rounded-lg bg-rose-50 p-2 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300">
                  <strong>Reason:</strong> {detailUser.rejectionReason}
                </div>
              )}
            </dl>
          </div>
        </div>
      )}

      {/* Approve Confirmation Dialog */}
      {approveModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm">
          <form
            onSubmit={handleConfirmApprove}
            className="w-full max-w-md space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-700 dark:bg-slate-900"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3 dark:border-slate-800">
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Confirm User Approval
              </h3>
              <button type="button" onClick={() => setApproveModal(null)}>
                <X className="h-5 w-5 text-slate-400" />
              </button>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              Verify final role and assigned PHC for{' '}
              <strong>{approveModal.target.fullName}</strong> ({approveModal.target.email}).
            </p>
            <div className="space-y-3 text-xs">
              <div>
                <label className="font-semibold text-slate-700 dark:text-slate-300">
                  Final Approved Role
                </label>
                <select
                  value={approveModal.role}
                  onChange={(e) => setApproveModal({ ...approveModal, role: e.target.value })}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                >
                  <option value="phc_staff">phc_staff (PHC Staff / Pharmacist)</option>
                  <option value="phc_admin">phc_admin (PHC Admin)</option>
                  <option value="super_admin">super_admin (Super Admin)</option>
                </select>
              </div>
              <div>
                <label className="font-semibold text-slate-700 dark:text-slate-300">
                  Assigned PHC
                </label>
                <select
                  value={approveModal.phcId}
                  onChange={(e) => setApproveModal({ ...approveModal, phcId: e.target.value })}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                >
                  {phcs.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.id} • {p.district})
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setApproveModal(null)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600 dark:border-slate-700 dark:text-slate-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
              >
                Confirm & Approve
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Reject Reason Dialog */}
      {rejectModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm">
          <form
            onSubmit={handleConfirmReject}
            className="w-full max-w-md space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-700 dark:bg-slate-900"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3 dark:border-slate-800">
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Reject Registration
              </h3>
              <button type="button" onClick={() => setRejectModal(null)}>
                <X className="h-5 w-5 text-slate-400" />
              </button>
            </div>
            <div className="text-xs">
              <label className="font-semibold text-slate-700 dark:text-slate-300">
                Rejection Reason *
              </label>
              <textarea
                required
                rows={3}
                value={rejectModal.reason}
                onChange={(e) => setRejectModal({ ...rejectModal, reason: e.target.value })}
                placeholder="Explain why this registration is rejected..."
                className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRejectModal(null)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600 dark:border-slate-700 dark:text-slate-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-700"
              >
                Confirm Rejection
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Role/PHC Assignment Modal */}
      {assignModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm">
          <form
            onSubmit={handleSaveAssignment}
            className="w-full max-w-md space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-700 dark:bg-slate-900"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3 dark:border-slate-800">
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Update Role & PHC Assignment
              </h3>
              <button type="button" onClick={() => setAssignModal(null)}>
                <X className="h-5 w-5 text-slate-400" />
              </button>
            </div>
            <div className="space-y-3 text-xs">
              <div>
                <label className="font-semibold text-slate-700 dark:text-slate-300">Role</label>
                <select
                  value={assignModal.role}
                  onChange={(e) => setAssignModal({ ...assignModal, role: e.target.value })}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                >
                  <option value="phc_staff">phc_staff</option>
                  <option value="phc_admin">phc_admin</option>
                  <option value="super_admin">super_admin</option>
                </select>
              </div>
              <div>
                <label className="font-semibold text-slate-700 dark:text-slate-300">
                  Assigned PHC
                </label>
                <select
                  value={assignModal.phcId}
                  onChange={(e) => setAssignModal({ ...assignModal, phcId: e.target.value })}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                >
                  {phcs.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.id})
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setAssignModal(null)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600 dark:border-slate-700 dark:text-slate-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-xl bg-teal-600 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-700"
              >
                Save Assignment
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
