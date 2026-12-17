import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ShieldAlert,
  AlertTriangle,
  CheckCircle2,
  Sparkles,
  ArrowRight,
  Ban,
} from 'lucide-react';
import { api } from '../api/client';
import StatCard from '../components/StatCard';
import StatusBadge from '../components/StatusBadge';
import AiInsightModal from '../components/AiInsightModal';

export default function ExpiryPrevention({ scenario, refreshKey, onDataSource }) {
  const [report, setReport] = useState(null);
  const [filter, setFilter] = useState('ALL');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [aiModal, setAiModal] = useState({ open: false, loading: false, insight: null, error: '' });

  useEffect(() => {
    setLoading(true);
    api
      .getExpiryReport(scenario)
      .then((res) => {
        setReport(res);
        setError('');
        onDataSource?.(res.dataSource);
      })
      .catch((err) => setError(err.message || 'Failed to load expiry report'))
      .finally(() => setLoading(false));
  }, [scenario, refreshKey, onDataSource]);

  const handleExplain = async (batch) => {
    setAiModal({ open: true, loading: true, insight: null, error: '' });
    try {
      const insight = await api.explainWithAi('expiry', batch);
      setAiModal({ open: true, loading: false, insight, error: '' });
    } catch (err) {
      setAiModal({ open: true, loading: false, insight: null, error: err.message });
    }
  };

  if (loading && !report) {
    return (
      <div className="flex h-64 items-center justify-center rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-teal-600 border-t-transparent" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 dark:border-rose-800/60 dark:bg-rose-950/40 dark:text-rose-200">
        {error}
      </div>
    );
  }

  if (!report) return null;

  const { summary, batches } = report;
  const visibleBatches = batches.filter((b) => {
    if (b.quantity <= 0) return false;
    if (filter === 'ALL') return true;
    return b.alertLevel === filter;
  });

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
          Expiry Prevention & Batch Risk Monitor
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Monitors near-expiry windows (Critical &lt;=30d, Warning 31-60d), quarantines expired batches,
          and identifies receiving PHCs before wastage occurs
        </p>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          title="Expired (Quarantine)"
          value={`${summary.expiredQuantity.toLocaleString()} units`}
          subtitle={`${summary.expiredBatchesCount} batch(es) — Do NOT transfer`}
          icon={Ban}
          tone="slate"
        />
        <StatCard
          title="Critical Expiry (<=30d)"
          value={`${summary.criticalQuantity.toLocaleString()} units`}
          subtitle={`${summary.criticalBatchesCount} batch(es) needing urgent FEFO/transfer`}
          icon={ShieldAlert}
          tone="rose"
        />
        <StatCard
          title="Warning Window (31-60d)"
          value={`${summary.warningQuantity.toLocaleString()} units`}
          subtitle={`${summary.warningBatchesCount} batch(es) to monitor`}
          icon={AlertTriangle}
          tone="amber"
        />
        <StatCard
          title="Safe Stock (>60d)"
          value={`${summary.safeQuantity.toLocaleString()} units`}
          subtitle={`${summary.safeBatchesCount} healthy batch(es)`}
          icon={CheckCircle2}
          tone="emerald"
        />
      </div>

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap gap-1.5">
          {['ALL', 'Expired', 'Critical', 'Warning', 'Safe'].map((level) => (
            <button
              key={level}
              onClick={() => setFilter(level)}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                filter === level
                  ? 'bg-slate-900 text-white dark:bg-teal-600'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
              }`}
            >
              {level === 'ALL' ? 'All Active Batches' : level}
            </button>
          ))}
        </div>

        <Link
          to="/redistribution"
          className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-700"
        >
          Go to Smart Redistribution <ArrowRight className="h-3.5 w-3.5" />
        </Link>
      </div>

      {/* Batch Table */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-800/70 dark:text-slate-400">
              <tr>
                <th className="px-4 py-3 font-semibold">Batch & Medicine</th>
                <th className="px-4 py-3 font-semibold">PHC</th>
                <th className="px-4 py-3 font-semibold">Qty</th>
                <th className="px-4 py-3 font-semibold">Days Remaining</th>
                <th className="px-4 py-3 font-semibold">Risk Category</th>
                <th className="px-4 py-3 font-semibold">Est. Unused at Expiry</th>
                <th className="px-4 py-3 font-semibold">Candidate Receiving PHCs</th>
                <th className="px-4 py-3 font-semibold">AI Insight</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {visibleBatches.map((b) => (
                <tr
                  key={b.id}
                  className={
                    b.isExpired
                      ? 'bg-rose-50/50 dark:bg-rose-950/25'
                      : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                  }
                >
                  <td className="px-4 py-3">
                    <div className="font-mono font-bold text-slate-900 dark:text-white">
                      {b.batchNumber}
                    </div>
                    <div className="text-slate-700 dark:text-slate-300">{b.medicineName}</div>
                  </td>
                  <td className="px-4 py-3 text-slate-700 dark:text-slate-300">{b.phcName}</td>
                  <td className="px-4 py-3 font-mono font-semibold">
                    {b.quantity.toLocaleString()} {b.unit}
                  </td>
                  <td className="px-4 py-3 font-mono">
                    {b.isExpired ? (
                      <span className="font-bold text-rose-700 dark:text-rose-400">
                        -{Math.abs(b.daysRemaining)}d (Expired)
                      </span>
                    ) : (
                      <span className="font-semibold text-slate-800 dark:text-slate-200">
                        {b.daysRemaining} days
                      </span>
                    )}
                    <div className="text-[10px] text-slate-400">Exp: {b.expiryDate}</div>
                  </td>
                  <td className="px-4 py-3">
                    <StatusBadge status={b.alertLevel} />
                  </td>
                  <td className="px-4 py-3 font-mono">
                    {b.isExpired ? (
                      <span className="font-semibold text-rose-700 dark:text-rose-400">
                        {b.quantity} {b.unit} (Wasted)
                      </span>
                    ) : b.estimatedUnusedAtExpiry > 0 ? (
                      <span className="font-semibold text-amber-700 dark:text-amber-400">
                        ~{b.estimatedUnusedAtExpiry} {b.unit}
                      </span>
                    ) : (
                      <span className="text-emerald-700 dark:text-emerald-400">
                        0 (Will consume locally)
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    {b.isExpired ? (
                      <span className="inline-flex items-center gap-1 rounded bg-rose-100 px-2 py-0.5 text-[11px] font-semibold text-rose-800 dark:bg-rose-950/70 dark:text-rose-300">
                        <Ban className="h-3 w-3" /> Transfer Blocked (Expired)
                      </span>
                    ) : b.candidateReceivers?.length > 0 ? (
                      <div className="space-y-1">
                        {b.candidateReceivers.map((rec) => (
                          <div
                            key={rec.phcId}
                            className="rounded bg-teal-50 px-2 py-0.5 text-[11px] text-teal-800 dark:bg-teal-950/60 dark:text-teal-300"
                          >
                            <strong>{rec.phcName}</strong> (can absorb ~{rec.absorbableQuantity}{' '}
                            {b.unit})
                          </div>
                        ))}
                      </div>
                    ) : (
                      <span className="text-slate-400">—</span>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <button
                      onClick={() => handleExplain(b)}
                      className="inline-flex items-center gap-1 rounded-lg border border-teal-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-teal-700 hover:bg-teal-50 dark:border-teal-800 dark:bg-slate-900 dark:text-teal-300 dark:hover:bg-teal-950/60"
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      Explain
                    </button>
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
