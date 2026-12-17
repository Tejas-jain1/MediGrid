import { useEffect, useState } from 'react';
import { Info, Calculator, Sparkles, TrendingDown } from 'lucide-react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
} from 'recharts';
import { api } from '../api/client';
import StatusBadge from '../components/StatusBadge';
import AiInsightModal from '../components/AiInsightModal';

export default function Forecasting({ scenario, refreshKey, onDataSource }) {
  const [data, setData] = useState(null);
  const [riskFilter, setRiskFilter] = useState('ALL');
  const [selectedKey, setSelectedKey] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [aiModal, setAiModal] = useState({ open: false, loading: false, insight: null, error: '' });

  useEffect(() => {
    setLoading(true);
    api
      .getForecasts(scenario)
      .then((res) => {
        setData(res);
        setError('');
        onDataSource?.(res.dataSource);
        if (res.forecasts.length > 0 && !selectedKey) {
          setSelectedKey(res.forecasts[0].key);
        }
      })
      .catch((err) => setError(err.message || 'Failed to load forecasts'))
      .finally(() => setLoading(false));
  }, [scenario, refreshKey, onDataSource]);

  const handleExplain = async (item) => {
    setAiModal({ open: true, loading: true, insight: null, error: '' });
    try {
      const insight = await api.explainWithAi('forecast', item);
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

  if (error) {
    return (
      <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 dark:border-rose-800/60 dark:bg-rose-950/40 dark:text-rose-200">
        {error}
      </div>
    );
  }

  if (!data) return null;

  const { summary, forecasts } = data;
  const visible = forecasts.filter((f) =>
    riskFilter === 'ALL' ? true : f.riskLevel === riskFilter
  );
  const selected = forecasts.find((f) => f.key === selectedKey) || visible[0] || forecasts[0];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
            Predictive Stock Shortage & Demand Forecasting
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Explainable 7-day moving-average baseline consumption model with seasonal surge stress testing
          </p>
        </div>
        <span className="rounded-full border border-indigo-200 bg-indigo-50 px-3 py-1 text-xs font-semibold text-indigo-800 dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300">
          Active Scenario: {summary.scenario.label}
        </span>
      </div>

      {/* Transparency & Disclaimer Banner */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="flex items-start gap-3 rounded-2xl border border-teal-200 bg-teal-50/70 p-4 text-xs text-teal-950 dark:border-teal-800/60 dark:bg-teal-950/40 dark:text-teal-200">
          <Calculator className="mt-0.5 h-5 w-5 shrink-0 text-teal-700 dark:text-teal-400" />
          <div>
            <p className="font-bold">Transparent Baseline Forecasting Formula</p>
            <p className="mt-1 font-mono text-[11px] text-teal-900 dark:text-teal-300">
              Estimated days until stockout = Usable current stock ÷ Average daily consumption (7-day moving average)
            </p>
            <p className="mt-1 text-teal-800 dark:text-teal-300/90">
              Expired batches are excluded from usable stock. Zero consumption and insufficient history (&lt;5 days) are flagged explicitly rather than silently extrapolated.
            </p>
          </div>
        </div>

        <div className="flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50/80 p-4 text-xs text-amber-950 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-200">
          <Info className="mt-0.5 h-5 w-5 shrink-0 text-amber-700 dark:text-amber-400" />
          <div>
            <p className="font-bold">
              {summary.isSyntheticDemoForecast
                ? 'Synthetic Demo Forecast Disclaimer'
                : 'Operational Baseline Disclaimer'}
            </p>
            <p className="mt-1 leading-relaxed text-amber-900 dark:text-amber-200/90">
              {summary.disclaimer}
            </p>
          </div>
        </div>
      </div>

      {/* Selected Pair Visual Deep Dive */}
      {selected && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900 lg:col-span-2">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="flex items-center gap-2">
                  <TrendingDown className="h-4 w-4 text-teal-600 dark:text-teal-400" />
                  <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                    14-Day Stock Projection: {selected.medicineName} @ {selected.phcName}
                  </h3>
                </div>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  {selected.explanation}
                </p>
              </div>
              <button
                onClick={() => handleExplain(selected)}
                className="inline-flex items-center gap-1 rounded-lg border border-teal-200 bg-teal-50 px-2.5 py-1.5 text-xs font-semibold text-teal-700 hover:bg-teal-100 dark:border-teal-800 dark:bg-teal-950/60 dark:text-teal-300 dark:hover:bg-teal-900/60"
              >
                <Sparkles className="h-3.5 w-3.5" />
                Ask AI
              </button>
            </div>

            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={selected.projection14Day} margin={{ top: 10, right: 15, left: 0, bottom: 5 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="day" tick={{ fontSize: 11, fill: '#64748b' }} />
                  <YAxis tick={{ fontSize: 11, fill: '#64748b' }} />
                  <Tooltip />
                  <ReferenceLine
                    y={selected.minStockThreshold}
                    stroke="#ef4444"
                    strokeDasharray="4 4"
                    label={{ value: `Min (${selected.minStockThreshold})`, position: 'insideTopRight', fontSize: 11, fill: '#ef4444' }}
                  />
                  <Area
                    type="monotone"
                    dataKey="projectedStock"
                    name={`Projected Stock (${selected.unit})`}
                    stroke="#0d9488"
                    fill="#99f6e4"
                    fillOpacity={0.4}
                    strokeWidth={2.5}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
            <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
              Recent Daily Consumption
            </h3>
            <p className="mb-3 text-xs text-slate-500 dark:text-slate-400">
              Last {selected.historySeries.length} logged day(s) • Data quality:{' '}
              <strong className="text-slate-700 dark:text-slate-200">{selected.dataQuality}</strong>
            </p>
            <div className="h-48">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={selected.historySeries}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="date" tick={{ fontSize: 10, fill: '#64748b' }} />
                  <YAxis tick={{ fontSize: 10, fill: '#64748b' }} />
                  <Tooltip />
                  <Bar dataKey="consumed" name="Units Consumed" fill="#6366f1" radius={[3, 3, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2 rounded-xl bg-slate-50 p-3 text-xs dark:bg-slate-800/70">
              <div>
                <p className="text-slate-500 dark:text-slate-400">7-Day Projected</p>
                <p className="font-mono font-bold text-slate-900 dark:text-white">
                  {selected.predictedStockIn7Days} {selected.unit}
                </p>
              </div>
              <div>
                <p className="text-slate-500 dark:text-slate-400">Est. Stockout Date</p>
                <p className="font-mono font-bold text-rose-700 dark:text-rose-400">
                  {selected.estimatedStockoutDate || 'N/A'}
                </p>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Filter Pills */}
      <div className="flex flex-wrap gap-1.5 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        {['ALL', 'Critical', 'High', 'Moderate', 'Safe', 'No Consumption', 'Insufficient Data'].map(
          (lvl) => (
            <button
              key={lvl}
              onClick={() => setRiskFilter(lvl)}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                riskFilter === lvl
                  ? 'bg-slate-900 text-white dark:bg-teal-600'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
              }`}
            >
              {lvl === 'ALL' ? `All Pairs (${forecasts.length})` : lvl}
            </button>
          )
        )}
      </div>

      {/* Forecasts Table */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-800/70 dark:text-slate-400">
              <tr>
                <th className="px-4 py-3 font-semibold">PHC</th>
                <th className="px-4 py-3 font-semibold">Medicine</th>
                <th className="px-4 py-3 font-semibold">Usable Stock</th>
                <th className="px-4 py-3 font-semibold">Avg Daily Use</th>
                <th className="px-4 py-3 font-semibold">Est. Cover</th>
                <th className="px-4 py-3 font-semibold">Stockout Date</th>
                <th className="px-4 py-3 font-semibold">Risk Level</th>
                <th className="px-4 py-3 font-semibold">Explanation</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {visible.map((f) => (
                <tr
                  key={f.key}
                  onClick={() => setSelectedKey(f.key)}
                  className={`cursor-pointer transition ${
                    selected?.key === f.key
                      ? 'bg-teal-50/70 dark:bg-teal-950/40'
                      : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                  }`}
                >
                  <td className="px-4 py-3 font-medium text-slate-900 dark:text-white">
                    {f.phcName}
                  </td>
                  <td className="px-4 py-3">
                    <div className="font-semibold text-slate-900 dark:text-slate-100">
                      {f.medicineName}
                    </div>
                    <div className="text-[10px] text-slate-400">{f.seasonalTag}</div>
                  </td>
                  <td className="px-4 py-3 font-mono font-semibold">
                    {f.usableStock} {f.unit}
                  </td>
                  <td className="px-4 py-3 font-mono">
                    {f.adjustedDailyConsumption}/day
                    {f.appliedMultiplier > 1 && (
                      <span className="ml-1 rounded bg-rose-100 px-1 text-[10px] font-semibold text-rose-700 dark:bg-rose-950/70 dark:text-rose-300">
                        {f.appliedMultiplier}x
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3 font-mono font-bold text-slate-800 dark:text-slate-200">
                    {f.daysUntilStockout !== null ? `${f.daysUntilStockout} days` : '—'}
                  </td>
                  <td className="px-4 py-3 font-mono text-slate-600 dark:text-slate-400">
                    {f.estimatedStockoutDate || 'N/A'}
                  </td>
                  <td className="px-4 py-3">
                    <StatusBadge status={f.riskLevel} />
                  </td>
                  <td className="max-w-xs px-4 py-3 text-[11px] text-slate-600 dark:text-slate-400">
                    {f.explanation}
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
