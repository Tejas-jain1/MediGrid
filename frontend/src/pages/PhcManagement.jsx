import { useEffect, useState } from 'react';
import { Building2, Phone, Mail, MapPin, Users, GitCompare } from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from 'recharts';
import { api } from '../api/client';
import StatusBadge from '../components/StatusBadge';
import PhcMap from '../components/PhcMap';

export default function PhcManagement({ scenario, refreshKey, onDataSource }) {
  const [phcs, setPhcs] = useState([]);
  const [selectedPhcId, setSelectedPhcId] = useState('');
  const [phcDetail, setPhcDetail] = useState(null);
  const [compareIds, setCompareIds] = useState([]);
  const [compareDetails, setCompareDetails] = useState({});
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    api
      .getPhcs(scenario)
      .then((res) => {
        setPhcs(res.phcs);
        onDataSource?.(res.dataSource);
        if (res.phcs.length > 0) {
          setSelectedPhcId((prev) =>
            prev && res.phcs.some((p) => p.id === prev) ? prev : res.phcs[0].id
          );
          setCompareIds((prev) =>
            prev.length > 0 && prev.every((id) => res.phcs.some((p) => p.id === id))
              ? prev
              : res.phcs.slice(0, 2).map((p) => p.id)
          );
        }
      })
      .finally(() => setLoading(false));
  }, [scenario, refreshKey, onDataSource]);

  useEffect(() => {
    if (!selectedPhcId) return;
    api.getPhcDetail(selectedPhcId, scenario).then(setPhcDetail).catch(console.error);
  }, [selectedPhcId, scenario, refreshKey]);

  useEffect(() => {
    if (compareIds.length === 0) return;
    Promise.all(compareIds.map((id) => api.getPhcDetail(id, scenario)))
      .then((results) => {
        const map = {};
        results.forEach((r) => {
          map[r.phc.id] = r;
        });
        setCompareDetails(map);
      })
      .catch(console.error);
  }, [compareIds, scenario, refreshKey]);

  const toggleComparePhc = (id) => {
    setCompareIds((prev) => {
      if (prev.includes(id)) {
        return prev.length > 1 ? prev.filter((x) => x !== id) : prev;
      }
      if (prev.length >= 3) {
        return [...prev.slice(1), id];
      }
      return [...prev, id];
    });
  };

  const comparisonChartData = (() => {
    const first = compareDetails[compareIds[0]];
    if (!first) return [];
    return first.medicineSummary.map((med) => {
      const row = {
        medicine: med.medicineName.replace(' 500mg', '').replace(' (WHO Formula)', ''),
      };
      compareIds.forEach((pid) => {
        const d = compareDetails[pid];
        const found = d?.medicineSummary.find((m) => m.medicineId === med.medicineId);
        row[d?.phc.name.replace(' PHC', '') || pid] = found?.usableQuantity ?? 0;
      });
      return row;
    });
  })();

  const COMPARE_COLORS = ['#0d9488', '#6366f1', '#f59e0b'];

  if (loading && phcs.length === 0) {
    return (
      <div className="flex h-64 items-center justify-center rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-teal-600 border-t-transparent" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
            Primary Health Centre (PHC) Directory & Comparison
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Select any PHC to inspect inventory & batches, or compare stock levels across centres
          </p>
        </div>
      </div>

      {/* PHC Cards Grid */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        {phcs.map((phc) => {
          const isSelected = phc.id === selectedPhcId;
          const isCompared = compareIds.includes(phc.id);
          return (
            <div
              key={phc.id}
              onClick={() => setSelectedPhcId(phc.id)}
              className={`cursor-pointer rounded-2xl border bg-white p-4 shadow-sm transition-all dark:bg-slate-900 ${
                isSelected
                  ? 'border-teal-500 ring-2 ring-teal-500/20'
                  : 'border-slate-200 hover:border-slate-300 dark:border-slate-800 dark:hover:border-slate-700'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span className="font-mono text-[11px] font-semibold text-teal-700 dark:text-teal-400">
                    {phc.id}
                  </span>
                  <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                    {phc.name}
                  </h3>
                </div>
                <StatusBadge status={phc.stockStatus} />
              </div>

              <div className="mt-3 space-y-1.5 text-xs text-slate-600 dark:text-slate-400">
                <div className="flex items-center gap-2">
                  <MapPin className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                  <span className="truncate">{phc.address}</span>
                </div>
                <div className="flex items-center gap-2">
                  <Phone className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                  <span>
                    {phc.contactPerson} • {phc.contactPhone}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <Users className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                  <span>Catchment: {phc.populationServed.toLocaleString()} residents</span>
                </div>
              </div>

              <div className="mt-4 grid grid-cols-3 gap-2 rounded-xl bg-slate-50 p-2.5 text-center dark:bg-slate-800/70">
                <div>
                  <p className="text-[10px] uppercase text-slate-500 dark:text-slate-400">Usable</p>
                  <p className="font-mono text-sm font-bold text-slate-900 dark:text-white">
                    {phc.usableUnits.toLocaleString()}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] uppercase text-slate-500 dark:text-slate-400">
                    Near Expiry
                  </p>
                  <p className="font-mono text-sm font-bold text-amber-600 dark:text-amber-400">
                    {phc.nearExpiryUnits.toLocaleString()}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] uppercase text-slate-500 dark:text-slate-400">
                    Expired
                  </p>
                  <p className="font-mono text-sm font-bold text-rose-600 dark:text-rose-400">
                    {phc.expiredUnits.toLocaleString()}
                  </p>
                </div>
              </div>

              <div className="mt-3 flex items-center justify-between pt-1">
                <span className="text-[11px] font-medium text-teal-700 dark:text-teal-400">
                  {isSelected ? 'Viewing details below' : 'Click to inspect inventory'}
                </span>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    toggleComparePhc(phc.id);
                  }}
                  className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-semibold ${
                    isCompared
                      ? 'border-indigo-300 bg-indigo-50 text-indigo-700 dark:border-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                  }`}
                >
                  <GitCompare className="h-3 w-3" />
                  {isCompared ? 'In Comparison' : 'Compare'}
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Selected PHC Details & Map */}
      {phcDetail && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900 lg:col-span-2">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
              <div>
                <div className="flex items-center gap-2">
                  <Building2 className="h-4 w-4 text-teal-600 dark:text-teal-400" />
                  <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                    {phcDetail.phc.name} ({phcDetail.phc.id}) — Medicine Inventory
                  </h3>
                </div>
                <p className="mt-0.5 flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                  <Mail className="h-3.5 w-3.5" /> {phcDetail.phc.contactEmail} •{' '}
                  {phcDetail.phc.district}
                </p>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800 dark:text-slate-400">
                    <th className="pb-2 font-semibold">Medicine</th>
                    <th className="pb-2 font-semibold">Usable Qty</th>
                    <th className="pb-2 font-semibold">Min Threshold</th>
                    <th className="pb-2 font-semibold">Daily Rate</th>
                    <th className="pb-2 font-semibold">Est. Cover</th>
                    <th className="pb-2 font-semibold">Batches</th>
                    <th className="pb-2 font-semibold">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {phcDetail.medicineSummary.map((m) => (
                    <tr key={m.medicineId} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                      <td className="py-2.5">
                        <div className="font-semibold text-slate-900 dark:text-white">
                          {m.medicineName}
                        </div>
                        <div className="text-[11px] text-slate-400">{m.category}</div>
                      </td>
                      <td className="py-2.5 font-mono font-semibold text-slate-800 dark:text-slate-200">
                        {m.usableQuantity} {m.unit}
                        {m.expiredQuantity > 0 && (
                          <div className="text-[10px] font-normal text-rose-600 dark:text-rose-400">
                            +{m.expiredQuantity} expired
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 font-mono text-slate-600 dark:text-slate-400">
                        {m.minStockThreshold}
                      </td>
                      <td className="py-2.5 font-mono text-slate-600 dark:text-slate-400">
                        {m.dailyConsumption}/d
                      </td>
                      <td className="py-2.5 font-mono text-slate-800 dark:text-slate-200">
                        {m.daysUntilStockout !== null ? `${m.daysUntilStockout}d` : '—'}
                      </td>
                      <td className="py-2.5 text-slate-600 dark:text-slate-400">
                        {m.batches.length}
                      </td>
                      <td className="py-2.5">
                        <StatusBadge status={m.riskLevel} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
            <h3 className="mb-2 font-display text-base font-bold text-slate-900 dark:text-white">
              PHC Geographic Grid
            </h3>
            <p className="mb-3 text-xs text-slate-500 dark:text-slate-400">
              Click any marker to switch PHC details
            </p>
            <PhcMap phcs={phcs} height="340px" onSelectPhc={setSelectedPhcId} />
          </div>
        </div>
      )}

      {/* Side-by-side PHC Stock Comparison */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
              Cross-PHC Stock Level Comparison
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Select up to 3 PHCs above using the Compare button to spot imbalances
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {compareIds.map((id) => (
              <span
                key={id}
                className="rounded-full bg-indigo-50 px-2.5 py-1 text-xs font-semibold text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300"
              >
                {compareDetails[id]?.phc.name || id}
              </span>
            ))}
          </div>
        </div>

        <div className="h-80">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={comparisonChartData} margin={{ top: 10, right: 15, left: 0, bottom: 15 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
              <XAxis dataKey="medicine" tick={{ fontSize: 11, fill: '#64748b' }} />
              <YAxis tick={{ fontSize: 11, fill: '#64748b' }} />
              <Tooltip />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              {compareIds.map((pid, idx) => {
                const label = compareDetails[pid]?.phc.name.replace(' PHC', '') || pid;
                return (
                  <Bar
                    key={pid}
                    dataKey={label}
                    fill={COMPARE_COLORS[idx % COMPARE_COLORS.length]}
                    radius={[4, 4, 0, 0]}
                  />
                );
              })}
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
}
