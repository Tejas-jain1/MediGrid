import { useEffect, useState } from 'react';
import { FileBarChart2, ShieldAlert } from 'lucide-react';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import StatusBadge from '../components/StatusBadge';

export default function Reports({ refreshKey }) {
  const { user } = useAuth();
  const [exchanges, setExchanges] = useState([]);
  const [auditLogs, setAuditLogs] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    const promises = [api.getExchanges()];
    if (user?.role === 'DISTRICT_ADMIN' || user?.role === 'PHC_ADMIN') {
      promises.push(api.getAuditLogs());
    }
    Promise.all(promises)
      .then(([exRes, audRes]) => {
        setExchanges(exRes.transferLogs || []);
        if (audRes) setAuditLogs(audRes.auditLogs || []);
      })
      .finally(() => setLoading(false));
  }, [user?.role, refreshKey]);

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
          Inventory Transfer Reports & Security Audit Trail
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Verified transfer logs and administrative action audit records scoped to your authorization
        </p>
      </div>

      {/* Transfer Logs */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-3 flex items-center gap-2">
          <FileBarChart2 className="h-4 w-4 text-teal-600 dark:text-teal-400" />
          <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
            Executed Medicine Transfers ({exchanges.length})
          </h3>
        </div>
        {loading ? (
          <div className="py-8 text-center text-xs text-slate-400">Loading reports...</div>
        ) : exchanges.length === 0 ? (
          <p className="text-xs text-slate-500">No transfer records in your scope yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 text-slate-500 dark:border-slate-800 dark:text-slate-400">
                <tr>
                  <th className="pb-2 font-semibold">Date</th>
                  <th className="pb-2 font-semibold">Medicine</th>
                  <th className="pb-2 font-semibold">Batch</th>
                  <th className="pb-2 font-semibold">From → To</th>
                  <th className="pb-2 font-semibold">Qty</th>
                  <th className="pb-2 font-semibold">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {exchanges.map((t) => (
                  <tr key={t.id}>
                    <td className="py-2 font-mono text-slate-500">
                      {new Date(t.createdAt).toLocaleString()}
                    </td>
                    <td className="py-2 font-semibold text-slate-900 dark:text-white">
                      {t.medicineName}
                    </td>
                    <td className="py-2 font-mono">{t.batchNumber}</td>
                    <td className="py-2">
                      {t.fromPhcName} → {t.toPhcName}
                    </td>
                    <td className="py-2 font-mono font-bold">
                      {t.quantity} {t.unit}
                    </td>
                    <td className="py-2">
                      <StatusBadge status={t.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Audit Trail (PHC Admin & District Admin) */}
      {(user?.role === 'DISTRICT_ADMIN' || user?.role === 'PHC_ADMIN') && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-3 flex items-center gap-2">
            <ShieldAlert className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
            <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
              Compliance Audit Log ({auditLogs.length})
            </h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 text-slate-500 dark:border-slate-800 dark:text-slate-400">
                <tr>
                  <th className="pb-2 font-semibold">Timestamp</th>
                  <th className="pb-2 font-semibold">Actor</th>
                  <th className="pb-2 font-semibold">Action</th>
                  <th className="pb-2 font-semibold">Entity</th>
                  <th className="pb-2 font-semibold">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {auditLogs.slice(0, 40).map((a) => (
                  <tr key={a.id}>
                    <td className="py-2 font-mono text-[11px] text-slate-500">
                      {new Date(a.createdAt).toLocaleString()}
                    </td>
                    <td className="py-2">
                      <div className="font-medium text-slate-800 dark:text-slate-200">
                        {a.actorEmail}
                      </div>
                      <div className="text-[10px] text-slate-400">{a.actorRole}</div>
                    </td>
                    <td className="py-2 font-mono font-semibold text-teal-700 dark:text-teal-400">
                      {a.action}
                    </td>
                    <td className="py-2 font-mono text-slate-600 dark:text-slate-400">
                      {a.entityType} {a.entityId ? `(${a.entityId})` : ''}
                    </td>
                    <td className="py-2 font-mono text-[10px] text-slate-500">
                      {JSON.stringify(a.details || {})}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
