import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Building2,
  Pill,
  Boxes,
  ClockAlert,
  AlertTriangle,
  ArrowLeftRight,
  Sparkles,
  ArrowRight,
  Users,
  FilePlus2,
  PackageCheck,
  ShieldCheck,
} from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  PieChart,
  Pie,
  Cell,
} from 'recharts';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import StatCard from '../components/StatCard';
import StatusBadge from '../components/StatusBadge';
import PhcMap from '../components/PhcMap';
import AiInsightModal from '../components/AiInsightModal';

export default function Dashboard({ scenario, refreshKey, triggerRefresh, onDataSource }) {
  const { user } = useAuth();
  const [data, setData] = useState(null);
  const [pendingUsers, setPendingUsers] = useState([]);
  const [medicines, setMedicines] = useState([]);
  const [batches, setBatches] = useState([]);
  const [consForm, setConsForm] = useState({ medicineId: '', unitsConsumed: '' });
  const [batchForm, setBatchForm] = useState({ batchId: '', quantity: '' });
  const [quickSaving, setQuickSaving] = useState(false);
  const [quickFeedback, setQuickFeedback] = useState('');
  const [quickError, setQuickError] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [aiModal, setAiModal] = useState({ open: false, loading: false, insight: null, error: '' });

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    const promises = [api.getDashboard(scenario), api.getMedicines(scenario)];
    if (user?.role === 'super_admin') {
      promises.push(api.getPendingUsers());
    } else if (user?.phcId) {
      promises.push(api.getBatches({ phcId: user.phcId }));
    }

    Promise.all(promises)
      .then(([res, medRes, thirdRes]) => {
        if (!cancelled) {
          setData(res);
          onDataSource?.(res.dataSource);
          const meds = medRes?.medicines || [];
          setMedicines(meds);
          setConsForm((prev) => ({
            ...prev,
            medicineId: prev.medicineId || meds[0]?.id || '',
          }));
          if (user?.role === 'super_admin') {
            setPendingUsers(thirdRes?.users || []);
          } else {
            const phcBatches = thirdRes?.batches || [];
            setBatches(phcBatches);
            setBatchForm((prev) => ({
              ...prev,
              batchId: prev.batchId || phcBatches[0]?.id || '',
            }));
          }
          setError('');
        }
      })
      .catch((err) => {
        if (!cancelled) setError(err.message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [scenario, refreshKey, onDataSource, user?.role, user?.phcId]);

  const handleQuickConsumption = async (e) => {
    e.preventDefault();
    if (!consForm.medicineId || consForm.unitsConsumed === '') return;
    setQuickSaving(true);
    setQuickError('');
    setQuickFeedback('');
    try {
      await api.logConsumption({
        medicineId: consForm.medicineId,
        unitsConsumed: Number(consForm.unitsConsumed),
      });
      setConsForm((prev) => ({ ...prev, unitsConsumed: '' }));
      setQuickFeedback('Daily consumption saved and synced in real time.');
      triggerRefresh?.();
    } catch (err) {
      setQuickError(err.message);
    } finally {
      setQuickSaving(false);
    }
  };

  const handleQuickBatchUpdate = async (e) => {
    e.preventDefault();
    if (!batchForm.batchId || batchForm.quantity === '') return;
    setQuickSaving(true);
    setQuickError('');
    setQuickFeedback('');
    try {
      await api.updateBatch(batchForm.batchId, { quantity: Number(batchForm.quantity) });
      setBatchForm((prev) => ({ ...prev, quantity: '' }));
      setQuickFeedback('Batch stock updated and synced to Admin in real time.');
      triggerRefresh?.();
    } catch (err) {
      setQuickError(err.message);
    } finally {
      setQuickSaving(false);
    }
  };

  const handleExplainAlert = async (alert) => {
    setAiModal({ open: true, loading: true, insight: null, error: '' });
    try {
      const insight = await api.explainWithAi('alert', alert);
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
      <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-300">
        Failed to load dashboard: {error}
      </div>
    );
  }

  if (!data) return null;

  const { kpis, exchangeMetrics } = data;
  const isSuperAdmin = user?.role === 'super_admin';
  const isDistrictAdmin = isSuperAdmin;

  return (
    <div className="space-y-6">
      {/* Role Header & Quick Exchange Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div>
          <span className="rounded-full bg-teal-50 px-2.5 py-0.5 text-[11px] font-bold text-teal-800 dark:bg-teal-950/70 dark:text-teal-300">
            {isDistrictAdmin ? `District Admin Command • ${user.district}` : `${user?.role} • ${user?.phcName}`}
          </span>
          <h2 className="mt-1 font-display text-lg font-bold text-slate-900 dark:text-white">
            {isDistrictAdmin ? 'District Inventory & Exchange Oversight' : 'PHC Inventory & Redistribution Dashboard'}
          </h2>
        </div>

        <div className="flex flex-wrap gap-2">
          <Link
            to="/post-requirement"
            className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-700"
          >
            <FilePlus2 className="h-3.5 w-3.5" /> Post Requirement
          </Link>
          <Link
            to="/post-surplus"
            className="inline-flex items-center gap-1.5 rounded-xl border border-teal-200 bg-teal-50 px-3.5 py-2 text-xs font-semibold text-teal-800 hover:bg-teal-100 dark:border-teal-800 dark:bg-teal-950/60 dark:text-teal-300"
          >
            <PackageCheck className="h-3.5 w-3.5" /> Post Surplus
          </Link>
          <Link
            to="/exchange"
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            <ArrowLeftRight className="h-3.5 w-3.5" /> Exchange ({exchangeMetrics?.activeMatches || 0} matches)
          </Link>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <StatCard
          title={isDistrictAdmin ? 'District PHCs Monitored' : 'Assigned PHC'}
          value={kpis.totalPhcs}
          subtitle={
            isDistrictAdmin
              ? `${exchangeMetrics?.approvedUsers || 0} approved users • ${exchangeMetrics?.pendingRegistrations || 0} pending`
              : `${user?.phcName} (${user?.phcId})`
          }
          icon={Building2}
          tone="teal"
        />
        <StatCard
          title="Monitored Medicines"
          value={kpis.totalMedicines}
          subtitle={`${exchangeMetrics?.totalRequirements || 0} reqs • ${exchangeMetrics?.totalSurplusOffers || 0} surplus offers`}
          icon={Pill}
          tone="indigo"
        />
        <StatCard
          title="Total Usable Stock"
          value={kpis.totalAvailableStock.toLocaleString()}
          subtitle={`${kpis.expiredQuantity.toLocaleString()} expired units excluded`}
          icon={Boxes}
          tone="emerald"
        />
        <StatCard
          title="Batches Nearing Expiry"
          value={kpis.medicinesNearingExpiry}
          subtitle={`${kpis.quantityAtRiskOfExpiry.toLocaleString()} units at risk (<=60d)`}
          icon={ClockAlert}
          tone="amber"
        />
        <StatCard
          title="Critical / High Shortage"
          value={kpis.criticalStockItems}
          subtitle="PHC-medicine pairs needing replenishment"
          icon={AlertTriangle}
          tone="rose"
        />
        <StatCard
          title="Exchanges & Approvals"
          value={`${exchangeMetrics?.completedTransfers || 0} done`}
          subtitle={`${exchangeMetrics?.pendingApprovals || 0} pending approval • ${kpis.pendingRedistributions} auto-suggestions`}
          icon={ArrowLeftRight}
          tone="teal"
        />
      </div>

      {/* Quick PHC Data Update Panel (Synced in Real Time to Admin) */}
      {!isDistrictAdmin && user?.phcId && (
        <div className="rounded-2xl border border-teal-200/80 bg-white p-5 shadow-sm dark:border-teal-900/60 dark:bg-slate-900">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Quick PHC Data Update
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Updates submitted here are saved to Supabase and visible on the Admin Dashboard in real time
              </p>
            </div>
            <Link
              to="/inventory"
              className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 hover:underline dark:text-teal-400"
            >
              Full Inventory <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          {quickFeedback && (
            <div className="mb-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
              {quickFeedback}
            </div>
          )}
          {quickError && (
            <div className="mb-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-800 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-300">
              {quickError}
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <form
              onSubmit={handleQuickConsumption}
              className="flex flex-wrap items-end gap-2.5 rounded-xl border border-slate-100 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-800/40"
            >
              <div className="min-w-[160px] flex-1">
                <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                  Log Today&apos;s Consumption
                </label>
                <select
                  value={consForm.medicineId}
                  onChange={(e) => setConsForm((p) => ({ ...p, medicineId: e.target.value }))}
                  className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                >
                  {medicines.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="w-28">
                <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                  Units Used
                </label>
                <input
                  type="number"
                  min={0}
                  required
                  value={consForm.unitsConsumed}
                  onChange={(e) => setConsForm((p) => ({ ...p, unitsConsumed: e.target.value }))}
                  placeholder="e.g. 25"
                  className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
              </div>
              <button
                type="submit"
                disabled={quickSaving || medicines.length === 0}
                className="rounded-lg bg-teal-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-50"
              >
                Save Consumption
              </button>
            </form>

            {user?.role === 'phc_admin' && (
              <form
                onSubmit={handleQuickBatchUpdate}
                className="flex flex-wrap items-end gap-2.5 rounded-xl border border-slate-100 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-800/40"
              >
                <div className="min-w-[160px] flex-1">
                  <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                    Update Batch Stock
                  </label>
                  <select
                    value={batchForm.batchId}
                    onChange={(e) => setBatchForm((p) => ({ ...p, batchId: e.target.value }))}
                    className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  >
                    {batches.length === 0 ? (
                      <option value="">No batches yet</option>
                    ) : (
                      batches.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.batchNumber} ({b.medicineName}: {b.quantity})
                        </option>
                      ))
                    )}
                  </select>
                </div>
                <div className="w-28">
                  <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                    New Quantity
                  </label>
                  <input
                    type="number"
                    min={0}
                    required
                    value={batchForm.quantity}
                    onChange={(e) => setBatchForm((p) => ({ ...p, quantity: e.target.value }))}
                    placeholder="e.g. 400"
                    className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  />
                </div>
                <button
                  type="submit"
                  disabled={quickSaving || batches.length === 0}
                  className="rounded-lg bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-teal-700 dark:hover:bg-teal-600"
                >
                  Update Stock
                </button>
              </form>
            )}
          </div>
        </div>
      )}

      {/* District Admin Widgets: Pending Registrations & Demand vs Surplus */}
      {isDistrictAdmin && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
            <div className="mb-3 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Users className="h-4 w-4 text-teal-600 dark:text-teal-400" />
                <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                  Pending User Approvals ({pendingUsers.length})
                </h2>
              </div>
              <Link
                to="/admin/users"
                className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 hover:underline dark:text-teal-400"
              >
                Manage All <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>
            {pendingUsers.length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                No pending user registrations in {user.district}.
              </p>
            ) : (
              <div className="space-y-2">
                {pendingUsers.slice(0, 5).map((u) => (
                  <div
                    key={u.id}
                    className="flex items-center justify-between rounded-xl border border-slate-100 bg-slate-50/70 px-3 py-2.5 text-xs dark:border-slate-800 dark:bg-slate-800/50"
                  >
                    <div>
                      <div className="font-semibold text-slate-900 dark:text-white">{u.fullName}</div>
                      <div className="text-[11px] text-slate-500">
                        {u.role} • {u.phcName}
                      </div>
                    </div>
                    <Link
                      to="/admin/users"
                      className="inline-flex items-center gap-1 rounded-lg bg-teal-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-teal-700"
                    >
                      <ShieldCheck className="h-3 w-3" /> Review
                    </Link>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
            <div className="mb-3 flex items-center justify-between">
              <div>
                <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                  Medicine Demand vs. Surplus Offers
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Open requirements vs. available surplus across {user.district}
                </p>
              </div>
            </div>
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.demandVsSurplus || []}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="medicine" tick={{ fontSize: 10, fill: '#64748b' }} />
                  <YAxis tick={{ fontSize: 10, fill: '#64748b' }} />
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Bar dataKey="demand" name="Requested Units" fill="#f43f5e" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="surplus" name="Surplus Units" fill="#10b981" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      )}

      {/* Charts Row 1 */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900 lg:col-span-2">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                PHC Stock Overview
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Usable stock vs. near-expiry (&lt;=60d) and quarantined expired units
              </p>
            </div>
            <Link
              to="/phcs"
              className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 hover:text-teal-800 dark:text-teal-400 dark:hover:text-teal-300"
            >
              PHC Details <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.phcComparison} margin={{ top: 8, right: 10, left: 0, bottom: 5 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#64748b' }} />
                <YAxis tick={{ fontSize: 11, fill: '#64748b' }} />
                <Tooltip />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="usableUnits" name="Usable Units" fill="#0d9488" radius={[4, 4, 0, 0]} />
                <Bar dataKey="nearExpiryUnits" name="Near Expiry (<=60d)" fill="#f59e0b" radius={[4, 4, 0, 0]} />
                <Bar dataKey="expiredUnits" name="Expired (Excluded)" fill="#64748b" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Expiry Risk Breakdown
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Unit distribution by expiry window
              </p>
            </div>
            <Link
              to="/expiry"
              className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 hover:text-teal-800 dark:text-teal-400 dark:hover:text-teal-300"
            >
              Details <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
          <div className="h-60">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={data.expiryDistribution}
                  dataKey="value"
                  nameKey="name"
                  cx="50%"
                  cy="50%"
                  innerRadius={52}
                  outerRadius={82}
                  paddingAngle={3}
                >
                  {data.expiryDistribution.map((entry) => (
                    <Cell key={entry.name} fill={entry.color} />
                  ))}
                </Pie>
                <Tooltip formatter={(v) => `${Number(v).toLocaleString()} units`} />
                <Legend wrapperStyle={{ fontSize: 11 }} />
              </PieChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Category Overview + Map */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Inventory Overview by Category
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Usable stock within your authorized scope
              </p>
            </div>
            <Link
              to="/inventory"
              className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 hover:text-teal-800 dark:text-teal-400 dark:hover:text-teal-300"
            >
              Manage Stock <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={data.stockByCategory}
                layout="vertical"
                margin={{ top: 5, right: 20, left: 20, bottom: 5 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis type="number" tick={{ fontSize: 11, fill: '#64748b' }} />
                <YAxis
                  dataKey="category"
                  type="category"
                  width={130}
                  tick={{ fontSize: 11, fill: '#64748b' }}
                />
                <Tooltip formatter={(v) => `${Number(v).toLocaleString()} units`} />
                <Bar dataKey="quantity" name="Usable Units" fill="#0f766e" radius={[0, 4, 4, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-3 flex items-center justify-between">
            <div>
              <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                PHC Grid & Active Transfer Corridors
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                OpenStreetMap view of authorized PHCs & redistribution routes
              </p>
            </div>
            <Link
              to="/redistribution"
              className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 hover:text-teal-800 dark:text-teal-400 dark:hover:text-teal-300"
            >
              Transfers <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
          <PhcMap
            phcs={data.phcSummaries}
            routes={data.topRecommendations}
            height="288px"
          />
        </div>
      </div>

      {/* Recent Alerts + Stock Shortage Overview */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Recent Grid Alerts
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Expiry warnings & predicted shortages
              </p>
            </div>
          </div>
          <div className="space-y-2.5">
            {data.recentAlerts.map((alert) => (
              <div
                key={alert.id}
                className="flex items-start justify-between gap-3 rounded-xl border border-slate-100 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-800/50"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusBadge status={alert.severity} />
                    <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                      {alert.type}
                    </span>
                    <span className="text-xs text-slate-500 dark:text-slate-400">
                      • {alert.phcName}
                    </span>
                  </div>
                  <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                    {alert.message}
                  </p>
                </div>
                <button
                  onClick={() => handleExplainAlert(alert)}
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-teal-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-teal-700 hover:bg-teal-50 dark:border-teal-800 dark:bg-slate-900 dark:text-teal-300 dark:hover:bg-teal-950/60"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  Explain
                </button>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Stock Shortage Overview
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Highest-risk PHC medicine pairs (synthetic demo baseline)
              </p>
            </div>
            <Link
              to="/forecasting"
              className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 hover:text-teal-800 dark:text-teal-400 dark:hover:text-teal-300"
            >
              Full Forecast <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800 dark:text-slate-400">
                  <th className="pb-2 font-semibold">Medicine</th>
                  <th className="pb-2 font-semibold">PHC</th>
                  <th className="pb-2 font-semibold">Usable</th>
                  <th className="pb-2 font-semibold">Daily Rate</th>
                  <th className="pb-2 font-semibold">Est. Cover</th>
                  <th className="pb-2 font-semibold">Risk</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {data.shortageOverview.map((item) => (
                  <tr key={item.key} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                    <td className="py-2.5 font-medium text-slate-900 dark:text-slate-100">
                      {item.medicineName}
                    </td>
                    <td className="py-2.5 text-slate-600 dark:text-slate-400">{item.phcName}</td>
                    <td className="py-2.5 font-mono text-slate-700 dark:text-slate-300">
                      {item.usableStock} {item.unit}
                    </td>
                    <td className="py-2.5 font-mono text-slate-600 dark:text-slate-400">
                      {item.adjustedDailyConsumption}/d
                    </td>
                    <td className="py-2.5 font-mono font-semibold text-slate-800 dark:text-slate-200">
                      {item.daysUntilStockout !== null ? `${item.daysUntilStockout}d` : '—'}
                    </td>
                    <td className="py-2.5">
                      <StatusBadge status={item.riskLevel} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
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
