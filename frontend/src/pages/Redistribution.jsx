import { useEffect, useState } from 'react';
import {
  ArrowLeftRight,
  ArrowRight,
  CheckCircle2,
  XCircle,
  Sparkles,
  MapPin,
  Clock,
  History,
} from 'lucide-react';
import { api } from '../api/client';
import StatCard from '../components/StatCard';
import StatusBadge from '../components/StatusBadge';
import PhcMap from '../components/PhcMap';
import AiInsightModal from '../components/AiInsightModal';

export default function Redistribution({ scenario, refreshKey, triggerRefresh, onDataSource }) {
  const [data, setData] = useState(null);
  const [phcs, setPhcs] = useState([]);
  const [qtyEdits, setQtyEdits] = useState({});
  const [busyKey, setBusyKey] = useState('');
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [aiModal, setAiModal] = useState({ open: false, loading: false, insight: null, error: '' });

  useEffect(() => {
    setLoading(true);
    Promise.all([api.getRedistributions(scenario), api.getPhcs(scenario)])
      .then(([redRes, phcRes]) => {
        setData(redRes);
        setPhcs(phcRes.phcs);
        onDataSource?.(redRes.dataSource);
        const initialQty = {};
        redRes.recommendations.forEach((r) => {
          initialQty[r.recommendationKey] = r.suggestedQuantity;
        });
        setQtyEdits(initialQty);
        setError('');
      })
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, [scenario, refreshKey, onDataSource]);

  const handleExecute = async (rec) => {
    const qty = Number(qtyEdits[rec.recommendationKey] ?? rec.suggestedQuantity);
    setBusyKey(rec.recommendationKey);
    setError('');
    try {
      await api.executeTransfer({
        recommendationKey: rec.recommendationKey,
        fromPhcId: rec.fromPhcId,
        toPhcId: rec.toPhcId,
        medicineId: rec.medicineId,
        batchId: rec.batchId,
        batchNumber: rec.batchNumber,
        quantity: qty,
        reason: rec.rationale,
      });
      setFeedback(
        `Transfer executed: ${qty} ${rec.unit} of ${rec.medicineName} (${rec.batchNumber}) moved from ${rec.fromPhcName} to ${rec.toPhcName}.`
      );
      triggerRefresh();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyKey('');
    }
  };

  const handleDismiss = async (rec) => {
    setBusyKey(rec.recommendationKey);
    try {
      await api.dismissTransfer({
        recommendationKey: rec.recommendationKey,
        fromPhcId: rec.fromPhcId,
        toPhcId: rec.toPhcId,
        medicineId: rec.medicineId,
        batchNumber: rec.batchNumber,
        quantity: rec.suggestedQuantity,
        reason: 'Dismissed by administrator',
      });
      setFeedback(`Recommendation for ${rec.medicineName} dismissed.`);
      triggerRefresh();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyKey('');
    }
  };

  const handleExplain = async (rec) => {
    setAiModal({ open: true, loading: true, insight: null, error: '' });
    try {
      const insight = await api.explainWithAi('redistribution', rec);
      setAiModal({ open: true, loading: false, insight, error: '' });
    } catch (err) {
      setAiModal({ open: true, loading: false, insight: null, error: err.message });
    }
  };

  if (loading && !data) {
    return (
      <div className="flex h-64 items-center justify-center rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-teal-600 border-t-transparent" />
      </div>
    );
  }

  if (!data) return null;

  const { summary, recommendations, transferLogs } = data;

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
          Smart Medicine Redistribution Engine
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Matches PHCs holding excess or near-expiry stock with shortage PHCs that can consume the
          stock safely before expiry. Expired batches are strictly excluded.
        </p>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          title="Pending Recommendations"
          value={summary.pendingCount}
          subtitle={`${summary.urgentCount} urgent transfer(s)`}
          icon={ArrowLeftRight}
          tone="teal"
        />
        <StatCard
          title="Units Savable from Expiry"
          value={summary.potentialUnitsSavedFromExpiry.toLocaleString()}
          subtitle="Near-expiry units matched to demand"
          icon={Clock}
          tone="amber"
        />
        <StatCard
          title="Executed Transfers"
          value={summary.executedCount}
          subtitle="Completed inter-PHC dispatches"
          icon={CheckCircle2}
          tone="emerald"
        />
        <StatCard
          title="Total Units Redistributed"
          value={summary.totalUnitsRedistributed.toLocaleString()}
          subtitle="Cumulative grid-balanced stock"
          icon={History}
          tone="indigo"
        />
      </div>

      {feedback && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
          {feedback}
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-800 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-300">
          {error}
        </div>
      )}

      {/* Map of Transfer Corridors */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
          Recommended Transfer Network Map
        </h3>
        <p className="mb-3 text-xs text-slate-500 dark:text-slate-400">
          Dashed corridors connect surplus donor PHCs to recipient PHCs facing shortages (hover lines for details)
        </p>
        <PhcMap phcs={phcs} routes={recommendations} height="300px" />
      </div>

      {/* Recommendations List */}
      <div className="space-y-4">
        <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
          Actionable Transfer Recommendations ({recommendations.length})
        </h3>

        {recommendations.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
            All recommended transfers have been processed or PHCs are currently balanced.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4">
            {recommendations.map((rec) => {
              const isBusy = busyKey === rec.recommendationKey;
              return (
                <div
                  key={rec.recommendationKey}
                  className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:shadow-md dark:border-slate-800 dark:bg-slate-900"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3 dark:border-slate-800">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <StatusBadge status={rec.priority} />
                        <span className="rounded-full bg-teal-50 px-2.5 py-0.5 text-[11px] font-semibold text-teal-800 dark:bg-teal-950/60 dark:text-teal-300">
                          {rec.categoryTag}
                        </span>
                        <span className="font-mono text-xs text-slate-500 dark:text-slate-400">
                          Batch {rec.batchNumber} • Expires in {rec.daysRemaining}d ({rec.expiryDate})
                        </span>
                      </div>
                      <h4 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                        {rec.medicineName}
                      </h4>
                    </div>

                    <div className="flex items-center gap-1.5 rounded-xl bg-slate-50 px-3 py-1.5 text-xs text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                      <MapPin className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
                      <span>{rec.distanceKm} km apart</span>
                    </div>
                  </div>

                  {/* Donor -> Recipient Comparison */}
                  <div className="mt-4 grid grid-cols-1 items-center gap-4 lg:grid-cols-11">
                    <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-800/60 lg:col-span-4">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                        Donor PHC (Excess / Near-Expiry)
                      </p>
                      <p className="mt-0.5 font-display text-sm font-bold text-slate-900 dark:text-white">
                        {rec.fromPhcName}
                      </p>
                      <div className="mt-2 grid grid-cols-2 gap-2 text-xs">
                        <div>
                          <span className="text-slate-500 dark:text-slate-400">Current Stock:</span>{' '}
                          <strong className="font-mono">{rec.donorCurrentStock}</strong>
                        </div>
                        <div>
                          <span className="text-slate-500 dark:text-slate-400">Daily Use:</span>{' '}
                          <strong className="font-mono">{rec.donorDailyConsumption}/d</strong>
                        </div>
                        <div className="col-span-2 text-[11px] text-emerald-700 dark:text-emerald-400">
                          Cover after transfer:{' '}
                          <strong>
                            {rec.donorProjectedCoverAfterTransfer !== null
                              ? `${rec.donorProjectedCoverAfterTransfer} days`
                              : 'N/A'}
                          </strong>
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-col items-center justify-center gap-1.5 lg:col-span-3">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-teal-700 dark:text-teal-400">
                        Suggested Transfer
                      </span>
                      <div className="flex items-center gap-2">
                        <input
                          type="number"
                          min={5}
                          value={qtyEdits[rec.recommendationKey] ?? rec.suggestedQuantity}
                          onChange={(e) =>
                            setQtyEdits((prev) => ({
                              ...prev,
                              [rec.recommendationKey]: e.target.value,
                            }))
                          }
                          className="w-24 rounded-lg border border-teal-300 bg-teal-50/50 px-2.5 py-1.5 text-center font-mono text-sm font-bold text-teal-900 focus:border-teal-500 focus:outline-none dark:border-teal-700 dark:bg-teal-950/60 dark:text-teal-200"
                        />
                        <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
                          {rec.unit}
                        </span>
                      </div>
                      <ArrowRight className="hidden h-5 w-5 text-teal-600 dark:text-teal-400 lg:block" />
                    </div>

                    <div className="rounded-xl border border-rose-200/80 bg-rose-50/40 p-3.5 dark:border-rose-800/60 dark:bg-rose-950/30 lg:col-span-4">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-rose-500 dark:text-rose-400">
                        Recipient PHC (Shortage / High Need)
                      </p>
                      <p className="mt-0.5 font-display text-sm font-bold text-slate-900 dark:text-white">
                        {rec.toPhcName}
                      </p>
                      <div className="mt-2 grid grid-cols-2 gap-2 text-xs">
                        <div>
                          <span className="text-slate-500 dark:text-slate-400">Current Stock:</span>{' '}
                          <strong className="font-mono text-rose-700 dark:text-rose-400">
                            {rec.recipientCurrentStock}
                          </strong>
                        </div>
                        <div>
                          <span className="text-slate-500 dark:text-slate-400">Daily Use:</span>{' '}
                          <strong className="font-mono">{rec.recipientDailyConsumption}/d</strong>
                        </div>
                        <div className="col-span-2 text-[11px] text-slate-700 dark:text-slate-300">
                          Cover:{' '}
                          <strong className="text-rose-700 dark:text-rose-400">
                            {rec.recipientCurrentCoverDays}d
                          </strong>{' '}
                          →{' '}
                          <strong className="text-emerald-700 dark:text-emerald-400">
                            ~{rec.recipientProjectedCoverAfterTransfer}d
                          </strong>
                        </div>
                      </div>
                    </div>
                  </div>

                  <p className="mt-3 rounded-lg bg-slate-50 px-3 py-2 text-xs leading-relaxed text-slate-600 dark:bg-slate-800/60 dark:text-slate-300">
                    {rec.rationale}
                  </p>

                  <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
                    <button
                      onClick={() => handleExplain(rec)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-teal-200 bg-white px-3 py-2 text-xs font-semibold text-teal-700 hover:bg-teal-50 dark:border-teal-800 dark:bg-slate-900 dark:text-teal-300 dark:hover:bg-teal-950/60"
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      Explain with Gemini AI
                    </button>
                    <button
                      disabled={isBusy}
                      onClick={() => handleDismiss(rec)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                    >
                      <XCircle className="h-3.5 w-3.5" />
                      Dismiss
                    </button>
                    <button
                      disabled={isBusy}
                      onClick={() => handleExecute(rec)}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-teal-700 disabled:opacity-50"
                    >
                      <CheckCircle2 className="h-4 w-4" />
                      {isBusy ? 'Processing...' : 'Approve & Execute Transfer'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Transfer Log */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <h3 className="mb-3 font-display text-base font-bold text-slate-900 dark:text-white">
          Redistribution Audit Log
        </h3>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 text-slate-500 dark:border-slate-800 dark:text-slate-400">
              <tr>
                <th className="pb-2 font-semibold">Timestamp</th>
                <th className="pb-2 font-semibold">Medicine</th>
                <th className="pb-2 font-semibold">Batch</th>
                <th className="pb-2 font-semibold">Route</th>
                <th className="pb-2 font-semibold">Quantity</th>
                <th className="pb-2 font-semibold">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {transferLogs.map((log) => (
                <tr key={log.id}>
                  <td className="py-2.5 font-mono text-slate-500 dark:text-slate-400">
                    {new Date(log.createdAt).toLocaleString()}
                  </td>
                  <td className="py-2.5 font-semibold text-slate-900 dark:text-white">
                    {log.medicineName}
                  </td>
                  <td className="py-2.5 font-mono text-slate-600 dark:text-slate-400">
                    {log.batchNumber}
                  </td>
                  <td className="py-2.5 text-slate-700 dark:text-slate-300">
                    {log.fromPhcName} → {log.toPhcName}
                  </td>
                  <td className="py-2.5 font-mono font-semibold">
                    {log.quantity} {log.unit}
                  </td>
                  <td className="py-2.5">
                    <StatusBadge status={log.status} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <AiInsightModal
        open={aiModal.open}
        loading={aiModal.loading}
        insight={aiModal.insight}
        error={aiModal.error}
        onClose={() => setAiModal((s) => ({ ...s, open: false }))}
      />
    </div>
  );
}
