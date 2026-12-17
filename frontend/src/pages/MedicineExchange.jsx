import { useEffect, useState } from 'react';
import {
  ArrowLeftRight,
  CheckCircle2,
  XCircle,
  Truck,
  PackageCheck,
  ShieldCheck,
  Send,
} from 'lucide-react';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import StatusBadge from '../components/StatusBadge';

const WORKFLOW_STEPS = [
  'REQUEST_SENT',
  'ACCEPTED',
  'APPROVAL_PENDING',
  'APPROVED',
  'DISPATCHED',
  'COMPLETED',
];

export default function MedicineExchange({ refreshKey, triggerRefresh }) {
  const { user } = useAuth();
  const [tab, setTab] = useState('matches');
  const [data, setData] = useState({ matches: [], exchanges: [], transferLogs: [] });
  const [reqQtyMap, setReqQtyMap] = useState({});
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState('');
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');

  const loadData = async () => {
    setLoading(true);
    try {
      const res = await api.getExchanges();
      setData(res);
      const qMap = {};
      (res.matches || []).forEach((m) => {
        qMap[m.id] = m.eligibleQuantity;
      });
      setReqQtyMap(qMap);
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

  const runAction = async (id, fn, successMsg) => {
    setBusyId(id);
    setError('');
    setFeedback('');
    try {
      await fn();
      setFeedback(successMsg);
      triggerRefresh();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyId('');
    }
  };

  const incoming = data.exchanges.filter(
    (e) =>
      e.sellerPhcId === user?.phcId &&
      !['COMPLETED', 'REJECTED', 'CANCELLED'].includes(e.status)
  );
  const outgoing = data.exchanges.filter(
    (e) =>
      e.buyerPhcId === user?.phcId &&
      !['COMPLETED', 'REJECTED', 'CANCELLED'].includes(e.status)
  );
  const pendingApprovals = data.exchanges.filter((e) => e.status === 'APPROVAL_PENDING');
  const completed = data.exchanges.filter((e) =>
    ['COMPLETED', 'REJECTED', 'CANCELLED'].includes(e.status)
  );

  const visibleExchanges =
    tab === 'incoming'
      ? incoming
      : tab === 'outgoing'
        ? outgoing
        : tab === 'approvals'
          ? pendingApprovals
          : tab === 'completed'
            ? completed
            : [];

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
          PHC-to-PHC Medicine Exchange Console
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Review exact formulation matches, send requests, reserve batch stock safely, approve
          transfers, and confirm dispatch & receipt
        </p>
      </div>

      {feedback && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300">
          {feedback}
        </div>
      )}
      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-800 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-300">
          {error}
        </div>
      )}

      {/* Tabs */}
      <div className="flex flex-wrap gap-1.5 rounded-2xl border border-slate-200 bg-white p-2.5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        {[
          { id: 'matches', label: `Matched Offers (${data.matches.length})` },
          { id: 'incoming', label: `Incoming Requests (${incoming.length})` },
          { id: 'outgoing', label: `Outgoing Requests (${outgoing.length})` },
          ...(user?.role === 'DISTRICT_ADMIN'
            ? [{ id: 'approvals', label: `District Approvals (${pendingApprovals.length})` }]
            : []),
          { id: 'completed', label: `Completed / Closed (${completed.length})` },
        ].map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={`rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
              tab === t.id
                ? 'bg-teal-600 text-white shadow-sm'
                : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="flex h-48 items-center justify-center rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          <div className="h-7 w-7 animate-spin rounded-full border-2 border-teal-600 border-t-transparent" />
        </div>
      ) : tab === 'matches' ? (
        data.matches.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
            No active matches yet. Post a Medicine Requirement or Surplus Offer to trigger exact matching.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4">
            {data.matches.map((m) => {
              const isBuyer = m.buyerPhcId === user?.phcId;
              const alreadyRequested = data.exchanges.some(
                (e) =>
                  e.matchId === m.id &&
                  !['REJECTED', 'CANCELLED', 'EXPIRED'].includes(e.status)
              );
              return (
                <div
                  key={m.id}
                  className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-bold text-teal-700 dark:text-teal-400">
                          {m.id}
                        </span>
                        <StatusBadge status={m.status === 'MATCHED' ? 'Safe' : m.status} />
                        <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
                          {m.matchType} • Score {m.matchScore}%
                        </span>
                      </div>
                      <h3 className="mt-1 font-display text-base font-bold text-slate-900 dark:text-white">
                        {m.medicineName} ({m.strength} • {m.dosageForm})
                      </h3>
                    </div>
                    <div className="text-right font-mono text-xs text-slate-500 dark:text-slate-400">
                      <div>Req: {m.requirementId}</div>
                      <div>Offer: {m.offerId}</div>
                    </div>
                  </div>

                  <div className="mt-4 grid grid-cols-1 gap-3 rounded-xl bg-slate-50 p-3.5 text-xs dark:bg-slate-800/70 sm:grid-cols-4">
                    <div>
                      <span className="text-slate-500 dark:text-slate-400">Buyer PHC:</span>
                      <div className="font-semibold text-slate-900 dark:text-white">
                        {m.buyerPhcName}
                      </div>
                    </div>
                    <div>
                      <span className="text-slate-500 dark:text-slate-400">Seller PHC:</span>
                      <div className="font-semibold text-slate-900 dark:text-white">
                        {m.sellerPhcName}
                      </div>
                    </div>
                    <div>
                      <span className="text-slate-500 dark:text-slate-400">Batch & Expiry:</span>
                      <div className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                        {m.batchNumber} • exp {m.expiryDate}
                      </div>
                    </div>
                    <div>
                      <span className="text-slate-500 dark:text-slate-400">Eligible Qty:</span>
                      <div className="font-mono font-bold text-teal-700 dark:text-teal-400">
                        {m.eligibleQuantity} {m.unit} ({m.distanceKm} km)
                      </div>
                    </div>
                  </div>

                  <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
                    {isBuyer && !alreadyRequested && m.status === 'MATCHED' && (
                      <>
                        <input
                          type="number"
                          min={1}
                          max={m.eligibleQuantity}
                          value={reqQtyMap[m.id] ?? m.eligibleQuantity}
                          onChange={(e) =>
                            setReqQtyMap((prev) => ({ ...prev, [m.id]: Number(e.target.value) }))
                          }
                          className="w-24 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs font-bold dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                        />
                        <button
                          disabled={busyId === m.id}
                          onClick={() =>
                            runAction(
                              m.id,
                              () => api.sendExchangeRequest(m.id, reqQtyMap[m.id]),
                              `Exchange request sent to ${m.sellerPhcName}.`
                            )
                          }
                          className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-50"
                        >
                          <Send className="h-3.5 w-3.5" />
                          Send Exchange Request
                        </button>
                      </>
                    )}
                    {alreadyRequested && (
                      <span className="text-xs font-semibold text-teal-700 dark:text-teal-400">
                        Exchange request active — manage in Incoming/Outgoing tabs
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )
      ) : visibleExchanges.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
          No exchanges in this view.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4">
          {visibleExchanges.map((ex) => {
            const isSeller = ex.sellerPhcId === user?.phcId;
            const isBuyer = ex.buyerPhcId === user?.phcId;
            const isDistrictAdmin = user?.role === 'DISTRICT_ADMIN';
            const stepIndex = WORKFLOW_STEPS.indexOf(ex.status);

            return (
              <div
                key={ex.id}
                className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-bold text-teal-700 dark:text-teal-400">
                        {ex.id}
                      </span>
                      <StatusBadge status={ex.status} />
                      {ex.requiresDistrictApproval && (
                        <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                          District Approval Policy
                        </span>
                      )}
                    </div>
                    <h3 className="mt-1 font-display text-base font-bold text-slate-900 dark:text-white">
                      {ex.medicineName} — {ex.requestedQuantity} {ex.unit}
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Seller: <strong>{ex.sellerPhcName}</strong> → Buyer:{' '}
                      <strong>{ex.buyerPhcName}</strong>
                    </p>
                  </div>
                  <div className="text-right font-mono text-[11px] text-slate-500 dark:text-slate-400">
                    <div>
                      Req: {ex.requirementId} | Offer: {ex.offerId}
                    </div>
                    <div>
                      Batch: {ex.batchNumber} (exp {ex.expiryDate})
                    </div>
                    <div>{new Date(ex.createdAt).toLocaleString()}</div>
                  </div>
                </div>

                {/* Workflow Stepper */}
                {stepIndex >= 0 && (
                  <div className="mt-4 flex flex-wrap items-center gap-1.5 text-[10px]">
                    {WORKFLOW_STEPS.map((st, idx) => (
                      <span
                        key={st}
                        className={`rounded-md px-2 py-0.5 font-mono font-semibold ${
                          idx <= stepIndex
                            ? 'bg-teal-100 text-teal-800 dark:bg-teal-950/80 dark:text-teal-300'
                            : 'bg-slate-100 text-slate-400 dark:bg-slate-800 dark:text-slate-500'
                        }`}
                      >
                        {st}
                      </span>
                    ))}
                  </div>
                )}

                {ex.rejectionReason && (
                  <p className="mt-2 rounded-lg bg-rose-50 px-3 py-1.5 text-xs text-rose-700 dark:bg-rose-950/50 dark:text-rose-300">
                    Reason: {ex.rejectionReason}
                  </p>
                )}

                {/* Action Buttons */}
                <div className="mt-4 flex flex-wrap justify-end gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
                  {isSeller && ex.status === 'REQUEST_SENT' && (
                    <>
                      <button
                        disabled={busyId === ex.id}
                        onClick={() =>
                          runAction(
                            ex.id,
                            () => api.rejectExchange(ex.id, 'Stock needed locally'),
                            `Exchange ${ex.id} rejected.`
                          )
                        }
                        className="inline-flex items-center gap-1 rounded-xl border border-rose-200 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-50 dark:border-rose-800 dark:text-rose-300"
                      >
                        <XCircle className="h-3.5 w-3.5" /> Reject
                      </button>
                      <button
                        disabled={busyId === ex.id}
                        onClick={() =>
                          runAction(
                            ex.id,
                            () => api.acceptExchange(ex.id),
                            `Exchange ${ex.id} accepted and batch stock reserved.`
                          )
                        }
                        className="inline-flex items-center gap-1 rounded-xl bg-teal-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-teal-700"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" /> Accept & Reserve Stock
                      </button>
                    </>
                  )}

                  {(isBuyer || isSeller) && ex.status === 'ACCEPTED' && (
                    <button
                      disabled={busyId === ex.id}
                      onClick={() =>
                        runAction(
                          ex.id,
                          () => api.requestExchangeApproval(ex.id),
                          `District Admin approval requested for ${ex.id}.`
                        )
                      }
                      className="inline-flex items-center gap-1 rounded-xl border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-800 dark:border-amber-700 dark:bg-amber-950/50 dark:text-amber-300"
                    >
                      <ShieldCheck className="h-3.5 w-3.5" /> Request District Approval
                    </button>
                  )}

                  {isDistrictAdmin &&
                    (ex.status === 'APPROVAL_PENDING' || ex.status === 'ACCEPTED') && (
                      <button
                        disabled={busyId === ex.id}
                        onClick={() =>
                          runAction(
                            ex.id,
                            () => api.approveExchange(ex.id),
                            `Exchange ${ex.id} approved by District Admin.`
                          )
                        }
                        className="inline-flex items-center gap-1 rounded-xl bg-indigo-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
                      >
                        <ShieldCheck className="h-3.5 w-3.5" /> Approve Transfer
                      </button>
                    )}

                  {isSeller && ['ACCEPTED', 'APPROVED'].includes(ex.status) && (
                    <button
                      disabled={busyId === ex.id}
                      onClick={() =>
                        runAction(
                          ex.id,
                          () => api.dispatchExchange(ex.id),
                          `Exchange ${ex.id} marked as DISPATCHED.`
                        )
                      }
                      className="inline-flex items-center gap-1 rounded-xl bg-teal-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-teal-700"
                    >
                      <Truck className="h-3.5 w-3.5" /> Confirm Dispatch
                    </button>
                  )}

                  {isBuyer && ex.status === 'DISPATCHED' && (
                    <button
                      disabled={busyId === ex.id}
                      onClick={() =>
                        runAction(
                          ex.id,
                          () => api.receiveExchange(ex.id),
                          `Receipt confirmed! Stock transferred and exchange ${ex.id} COMPLETED.`
                        )
                      }
                      className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                    >
                      <PackageCheck className="h-3.5 w-3.5" /> Confirm Receipt & Complete
                    </button>
                  )}

                  {(isBuyer || isSeller) &&
                    ['REQUEST_SENT', 'ACCEPTED', 'APPROVAL_PENDING', 'APPROVED'].includes(
                      ex.status
                    ) && (
                      <button
                        disabled={busyId === ex.id}
                        onClick={() =>
                          runAction(
                            ex.id,
                            () => api.cancelExchange(ex.id),
                            `Exchange ${ex.id} cancelled and stock reservation released.`
                          )
                        }
                        className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"
                      >
                        Cancel
                      </button>
                    )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
