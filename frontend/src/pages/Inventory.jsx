import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Plus, Search, Pencil, PackagePlus, Check, X } from 'lucide-react';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import StatusBadge from '../components/StatusBadge';

export default function Inventory({ scenario, refreshKey, triggerRefresh, onDataSource, defaultTab = 'batches' }) {
  const { user } = useAuth();
  const [searchParams] = useSearchParams();
  const [tab, setTab] = useState(defaultTab);
  const [medicines, setMedicines] = useState([]);
  const [batches, setBatches] = useState([]);
  const [phcs, setPhcs] = useState([]);
  const [search, setSearch] = useState(searchParams.get('q') || '');
  const [phcFilter, setPhcFilter] = useState('ALL');
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    setTab(defaultTab);
  }, [defaultTab]);

  useEffect(() => {
    const q = searchParams.get('q');
    if (q !== null) setSearch(q);
  }, [searchParams]);

  const [showMedForm, setShowMedForm] = useState(false);
  const [medForm, setMedForm] = useState({
    name: '',
    genericName: '',
    category: 'Antipyretic & Analgesic',
    unit: 'tablets',
    minStockThreshold: 200,
    supplier: '',
    seasonalTag: 'General',
  });

  const [showBatchForm, setShowBatchForm] = useState(false);
  const [batchForm, setBatchForm] = useState({
    batchNumber: '',
    phcId: user?.phcId || 'PHC-JPR',
    medicineId: 'MED-101',
    quantity: 250,
    manufacturingDate: new Date(Date.now() - 60 * 86400000).toISOString().slice(0, 10),
    expiryDate: new Date(Date.now() + 180 * 86400000).toISOString().slice(0, 10),
  });

  useEffect(() => {
    if (user?.phcId) {
      setBatchForm((prev) => ({ ...prev, phcId: user.phcId }));
    }
  }, [user?.phcId]);

  const [editingBatchId, setEditingBatchId] = useState(null);
  const [editingBatchQty, setEditingBatchQty] = useState(0);

  const [editingMedId, setEditingMedId] = useState(null);
  const [editingMedThreshold, setEditingMedThreshold] = useState(0);

  const loadData = async () => {
    setLoading(true);
    try {
      const [medRes, batchRes, phcRes] = await Promise.all([
        api.getMedicines(scenario),
        api.getBatches(),
        api.getPhcs(scenario),
      ]);
      setMedicines(medRes.medicines);
      setBatches(batchRes.batches);
      setPhcs(phcRes.phcs);
      onDataSource?.(medRes.dataSource);
      setError('');
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [scenario, refreshKey]);

  const handleAddMedicine = async (e) => {
    e.preventDefault();
    try {
      await api.createMedicine(medForm);
      setShowMedForm(false);
      setMedForm({
        name: '',
        genericName: '',
        category: 'Antipyretic & Analgesic',
        unit: 'tablets',
        minStockThreshold: 200,
        supplier: '',
        seasonalTag: 'General',
      });
      setFeedback('Medicine added to essential catalog.');
      triggerRefresh();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleAddBatch = async (e) => {
    e.preventDefault();
    try {
      await api.createBatch(batchForm);
      setShowBatchForm(false);
      setBatchForm((prev) => ({ ...prev, batchNumber: '', quantity: 250 }));
      setFeedback('New batch registered in PHC inventory.');
      triggerRefresh();
    } catch (err) {
      setError(err.message);
    }
  };

  const saveBatchQty = async (id) => {
    try {
      await api.updateBatch(id, { quantity: Number(editingBatchQty) });
      setEditingBatchId(null);
      setFeedback('Batch quantity updated.');
      triggerRefresh();
    } catch (err) {
      setError(err.message);
    }
  };

  const saveMedThreshold = async (id) => {
    try {
      await api.updateMedicine(id, { minStockThreshold: Number(editingMedThreshold) });
      setEditingMedId(null);
      setFeedback('Minimum stock threshold updated.');
      triggerRefresh();
    } catch (err) {
      setError(err.message);
    }
  };

  const filteredBatches = batches.filter((b) => {
    if (phcFilter !== 'ALL' && b.phcId !== phcFilter) return false;
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return (
      b.batchNumber.toLowerCase().includes(q) ||
      b.medicineName.toLowerCase().includes(q) ||
      b.phcName.toLowerCase().includes(q)
    );
  });

  const filteredMeds = medicines.filter((m) => {
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return (
      m.name.toLowerCase().includes(q) ||
      m.id.toLowerCase().includes(q) ||
      m.category.toLowerCase().includes(q) ||
      m.supplier.toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
            Medicine & Batch Inventory Management
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Track catalog SKUs, minimum thresholds, suppliers, and batch-level expiry dates across PHCs
          </p>
        </div>

        { (user?.role === 'super_admin' || user?.role === 'phc_admin') && (
        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => setShowMedForm(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 shadow-sm hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            <Plus className="h-4 w-4 text-teal-600 dark:text-teal-400" />
            Add Medicine
          </button>
          <button
            onClick={() => setShowBatchForm(true)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-3.5 py-2 text-xs font-semibold text-white shadow-sm hover:bg-teal-700"
          >
            <PackagePlus className="h-4 w-4" />
            Add Batch Stock
          </button>
        </div>
        )}
      </div>

      {feedback && (
        <div className="flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
          <span>{feedback}</span>
          <button onClick={() => setFeedback('')}>
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {error && (
        <div className="flex items-center justify-between rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-medium text-rose-800 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-300">
          <span>{error}</span>
          <button onClick={() => setError('')}>
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Tabs + Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="flex gap-1.5 rounded-xl bg-slate-100 p-1 dark:bg-slate-800">
          <button
            onClick={() => setTab('batches')}
            className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${
              tab === 'batches'
                ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-white'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            Batch-Level Inventory ({batches.length})
          </button>
          <button
            onClick={() => setTab('catalog')}
            className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${
              tab === 'catalog'
                ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-white'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            Medicine Catalog ({medicines.length})
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search batch, medicine, PHC..."
              className="rounded-lg border border-slate-200 bg-white py-1.5 pl-8 pr-3 text-xs focus:border-teal-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>
          {tab === 'batches' && (
            <select
              value={phcFilter}
              onChange={(e) => setPhcFilter(e.target.value)}
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            >
              <option value="ALL">All PHCs</option>
              {phcs.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          )}
        </div>
      </div>

      {/* Table Content */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
        {loading ? (
          <div className="flex h-48 items-center justify-center">
            <div className="h-7 w-7 animate-spin rounded-full border-2 border-teal-600 border-t-transparent" />
          </div>
        ) : tab === 'batches' ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-800/70 dark:text-slate-400">
                <tr>
                  <th className="px-4 py-3 font-semibold">Batch No.</th>
                  <th className="px-4 py-3 font-semibold">Medicine</th>
                  <th className="px-4 py-3 font-semibold">PHC</th>
                  <th className="px-4 py-3 font-semibold">Quantity</th>
                  <th className="px-4 py-3 font-semibold">Mfg Date</th>
                  <th className="px-4 py-3 font-semibold">Expiry Date</th>
                  <th className="px-4 py-3 font-semibold">Expiry Status</th>
                  <th className="px-4 py-3 font-semibold">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredBatches.map((b) => (
                  <tr
                    key={b.id}
                    className={
                      b.isExpired
                        ? 'bg-rose-50/40 dark:bg-rose-950/25'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                    }
                  >
                    <td className="px-4 py-3 font-mono font-semibold text-slate-900 dark:text-white">
                      {b.batchNumber}
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-semibold text-slate-900 dark:text-slate-100">
                        {b.medicineName}
                      </div>
                      <div className="text-[11px] text-slate-400">{b.medicineId}</div>
                    </td>
                    <td className="px-4 py-3 text-slate-700 dark:text-slate-300">{b.phcName}</td>
                    <td className="px-4 py-3 font-mono font-semibold">
                      {editingBatchId === b.id ? (
                        <div className="flex items-center gap-1">
                          <input
                            type="number"
                            min={0}
                            value={editingBatchQty}
                            onChange={(e) => setEditingBatchQty(e.target.value)}
                            className="w-20 rounded border border-teal-400 bg-white px-1.5 py-0.5 text-xs dark:bg-slate-800 dark:text-white"
                          />
                          <button
                            onClick={() => saveBatchQty(b.id)}
                            className="rounded bg-teal-600 p-1 text-white"
                          >
                            <Check className="h-3 w-3" />
                          </button>
                          <button
                            onClick={() => setEditingBatchId(null)}
                            className="rounded bg-slate-200 p-1 text-slate-700 dark:bg-slate-700 dark:text-slate-200"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </div>
                      ) : (
                        <span>
                          {b.quantity.toLocaleString()} {b.unit}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 font-mono text-slate-600 dark:text-slate-400">
                      {b.manufacturingDate}
                    </td>
                    <td className="px-4 py-3 font-mono text-slate-700 dark:text-slate-300">
                      {b.expiryDate}
                      <div className="text-[10px] text-slate-500 dark:text-slate-400">
                        {b.daysRemaining <= 0
                          ? `Expired ${Math.abs(b.daysRemaining)}d ago`
                          : `${b.daysRemaining}d left`}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge status={b.alertLevel} />
                    </td>
                    <td className="px-4 py-3">
                      {(user?.role === 'super_admin' || user?.role === 'phc_admin') ? (
                      <button
                        onClick={() => {
                          setEditingBatchId(b.id);
                          setEditingBatchQty(b.quantity);
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                      >
                        <Pencil className="h-3 w-3" />
                        Update Qty
                      </button>
                      ) : (
                        <span className="text-[11px] text-slate-400">Read-only</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-800/70 dark:text-slate-400">
                <tr>
                  <th className="px-4 py-3 font-semibold">Med ID</th>
                  <th className="px-4 py-3 font-semibold">Medicine & Category</th>
                  <th className="px-4 py-3 font-semibold">Usable Stock</th>
                  <th className="px-4 py-3 font-semibold">Min Threshold / PHC</th>
                  <th className="px-4 py-3 font-semibold">Grid Daily Use</th>
                  <th className="px-4 py-3 font-semibold">Supplier</th>
                  <th className="px-4 py-3 font-semibold">Seasonal Tag</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredMeds.map((m) => (
                  <tr key={m.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                    <td className="px-4 py-3 font-mono font-semibold text-teal-700 dark:text-teal-400">
                      {m.id}
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-semibold text-slate-900 dark:text-white">{m.name}</div>
                      <div className="text-[11px] text-slate-400">
                        {m.genericName} • {m.category}
                      </div>
                    </td>
                    <td className="px-4 py-3 font-mono font-semibold text-slate-800 dark:text-slate-200">
                      {m.usableQuantity.toLocaleString()} {m.unit}
                      {m.expiredQuantity > 0 && (
                        <div className="text-[10px] font-normal text-rose-600 dark:text-rose-400">
                          {m.expiredQuantity} expired
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 font-mono">
                      {editingMedId === m.id ? (
                        <div className="flex items-center gap-1">
                          <input
                            type="number"
                            min={1}
                            value={editingMedThreshold}
                            onChange={(e) => setEditingMedThreshold(e.target.value)}
                            className="w-20 rounded border border-teal-400 bg-white px-1.5 py-0.5 text-xs dark:bg-slate-800 dark:text-white"
                          />
                          <button
                            onClick={() => saveMedThreshold(m.id)}
                            className="rounded bg-teal-600 p-1 text-white"
                          >
                            <Check className="h-3 w-3" />
                          </button>
                        </div>
                      ) : (
                        <button
                          onClick={() => {
                            setEditingMedId(m.id);
                            setEditingMedThreshold(m.minStockThreshold);
                          }}
                          className="inline-flex items-center gap-1.5 text-slate-700 hover:text-teal-700 dark:text-slate-300 dark:hover:text-teal-400"
                          title="Click to edit threshold"
                        >
                          {m.minStockThreshold} {m.unit}
                          <Pencil className="h-3 w-3 text-slate-400" />
                        </button>
                      )}
                    </td>
                    <td className="px-4 py-3 font-mono text-slate-700 dark:text-slate-300">
                      {m.totalDailyConsumption}/day
                    </td>
                    <td className="px-4 py-3 text-slate-600 dark:text-slate-400">{m.supplier}</td>
                    <td className="px-4 py-3">
                      <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                        {m.seasonalTag}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Add Medicine Modal */}
      {showMedForm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm">
          <form
            onSubmit={handleAddMedicine}
            className="w-full max-w-md space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-700 dark:bg-slate-900"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3 dark:border-slate-800">
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Add Essential Medicine
              </h3>
              <button type="button" onClick={() => setShowMedForm(false)}>
                <X className="h-5 w-5 text-slate-400" />
              </button>
            </div>
            <div className="space-y-3 text-xs">
              <div>
                <label className="font-semibold text-slate-700 dark:text-slate-300">
                  Medicine Name *
                </label>
                <input
                  required
                  value={medForm.name}
                  onChange={(e) => setMedForm({ ...medForm, name: e.target.value })}
                  placeholder="e.g., Ibuprofen 400mg"
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold text-slate-700 dark:text-slate-300">
                    Category *
                  </label>
                  <input
                    required
                    value={medForm.category}
                    onChange={(e) => setMedForm({ ...medForm, category: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  />
                </div>
                <div>
                  <label className="font-semibold text-slate-700 dark:text-slate-300">Unit</label>
                  <input
                    value={medForm.unit}
                    onChange={(e) => setMedForm({ ...medForm, unit: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold text-slate-700 dark:text-slate-300">
                    Min Stock Threshold
                  </label>
                  <input
                    type="number"
                    min={10}
                    value={medForm.minStockThreshold}
                    onChange={(e) =>
                      setMedForm({ ...medForm, minStockThreshold: Number(e.target.value) })
                    }
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  />
                </div>
                <div>
                  <label className="font-semibold text-slate-700 dark:text-slate-300">
                    Seasonal Tag
                  </label>
                  <input
                    value={medForm.seasonalTag}
                    onChange={(e) => setMedForm({ ...medForm, seasonalTag: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  />
                </div>
              </div>
              <div>
                <label className="font-semibold text-slate-700 dark:text-slate-300">
                  Supplier / Source *
                </label>
                <input
                  required
                  value={medForm.supplier}
                  onChange={(e) => setMedForm({ ...medForm, supplier: e.target.value })}
                  placeholder="e.g., Jan Aushadhi Central Depot"
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowMedForm(false)}
                className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600 dark:border-slate-700 dark:text-slate-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-lg bg-teal-600 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-700"
              >
                Save Medicine
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Add Batch Modal */}
      {showBatchForm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm">
          <form
            onSubmit={handleAddBatch}
            className="w-full max-w-md space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-700 dark:bg-slate-900"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3 dark:border-slate-800">
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Register Medicine Batch
              </h3>
              <button type="button" onClick={() => setShowBatchForm(false)}>
                <X className="h-5 w-5 text-slate-400" />
              </button>
            </div>
            <div className="space-y-3 text-xs">
              <div>
                <label className="font-semibold text-slate-700 dark:text-slate-300">
                  Batch Number *
                </label>
                <input
                  required
                  value={batchForm.batchNumber}
                  onChange={(e) => setBatchForm({ ...batchForm, batchNumber: e.target.value })}
                  placeholder="e.g., PCM-26X"
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold text-slate-700 dark:text-slate-300">PHC *</label>
                  <select
                    value={batchForm.phcId}
                    onChange={(e) => setBatchForm({ ...batchForm, phcId: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  >
                    {phcs.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="font-semibold text-slate-700 dark:text-slate-300">
                    Medicine *
                  </label>
                  <select
                    value={batchForm.medicineId}
                    onChange={(e) => setBatchForm({ ...batchForm, medicineId: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  >
                    {medicines.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <label className="font-semibold text-slate-700 dark:text-slate-300">
                  Quantity *
                </label>
                <input
                  type="number"
                  min={1}
                  required
                  value={batchForm.quantity}
                  onChange={(e) => setBatchForm({ ...batchForm, quantity: Number(e.target.value) })}
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold text-slate-700 dark:text-slate-300">
                    Manufacturing Date *
                  </label>
                  <input
                    type="date"
                    required
                    value={batchForm.manufacturingDate}
                    onChange={(e) =>
                      setBatchForm({ ...batchForm, manufacturingDate: e.target.value })
                    }
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  />
                </div>
                <div>
                  <label className="font-semibold text-slate-700 dark:text-slate-300">
                    Expiry Date *
                  </label>
                  <input
                    type="date"
                    required
                    value={batchForm.expiryDate}
                    onChange={(e) => setBatchForm({ ...batchForm, expiryDate: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  />
                </div>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowBatchForm(false)}
                className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600 dark:border-slate-700 dark:text-slate-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-lg bg-teal-600 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-700"
              >
                Add Batch
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
