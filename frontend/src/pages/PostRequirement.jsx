import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { FilePlus2, Search, Send, Save, XCircle, ArrowRight, CheckCircle2 } from 'lucide-react';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import StatusBadge from '../components/StatusBadge';

export default function PostRequirement({ refreshKey, triggerRefresh }) {
  const { user } = useAuth();
  const [medicines, setMedicines] = useState([]);
  const [phcBatches, setPhcBatches] = useState([]);
  const [requirements, setRequirements] = useState([]);
  const [medSearch, setMedSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');

  const [form, setForm] = useState({
    medicineId: 'MED-101',
    genericName: '',
    strength: '',
    dosageForm: '',
    requiredQuantity: 250,
    unit: 'tablets',
    minRequiredStock: 250,
    requiredByDate: new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10),
    priority: 'High',
    reason: 'Seasonal demand surge / buffer replenishment',
    notes: '',
  });

  const loadData = async () => {
    setLoading(true);
    try {
      const [medRes, batchRes, reqRes] = await Promise.all([
        api.getMedicines(),
        api.getBatches({ phcId: user.phcId }),
        api.getRequirements('mine'),
      ]);
      setMedicines(medRes.medicines || []);
      setPhcBatches(batchRes.batches || []);
      setRequirements(reqRes.requirements || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (user?.phcId) loadData();
  }, [user?.phcId, refreshKey]);

  const selectedMed = useMemo(
    () => medicines.find((m) => m.id === form.medicineId),
    [medicines, form.medicineId]
  );

  const currentAvailableStock = useMemo(() => {
    return phcBatches
      .filter((b) => b.medicineId === form.medicineId && !b.isExpired)
      .reduce((sum, b) => sum + b.quantity, 0);
  }, [phcBatches, form.medicineId]);

  useEffect(() => {
    if (selectedMed) {
      setForm((prev) => ({
        ...prev,
        genericName: selectedMed.genericName || '',
        strength: selectedMed.strength || '500 mg',
        dosageForm: selectedMed.dosageForm || 'Tablet',
        unit: selectedMed.unit || 'tablets',
        minRequiredStock: selectedMed.minStockThreshold || 100,
      }));
    }
  }, [selectedMed]);

  const filteredMedicines = useMemo(() => {
    if (!medSearch.trim()) return medicines;
    const q = medSearch.toLowerCase();
    return medicines.filter(
      (m) =>
        m.name.toLowerCase().includes(q) ||
        m.genericName.toLowerCase().includes(q) ||
        m.id.toLowerCase().includes(q)
    );
  }, [medicines, medSearch]);

  const handleSubmit = async (targetStatus) => {
    setError('');
    setFeedback('');
    setSubmitting(true);
    try {
      const res = await api.createRequirement({
        ...form,
        status: targetStatus,
      });
      const matchCount = res.matches?.length || 0;
      setFeedback(
        targetStatus === 'Draft'
          ? `Requirement ${res.requirement.id} saved as Draft.`
          : `Requirement ${res.requirement.id} submitted (${res.requirement.status}). ${
              matchCount > 0
                ? `${matchCount} matching surplus offer(s) detected and notified!`
                : 'Matching engine will notify you as soon as matching surplus is posted.'
            }`
      );
      triggerRefresh();
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const handlePublishDraft = async (reqId) => {
    setError('');
    try {
      const res = await api.updateRequirement(reqId, { status: 'Open' });
      setFeedback(
        `Requirement ${reqId} published. ${res.matches?.length || 0} match(es) found.`
      );
      triggerRefresh();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleCancelReq = async (reqId) => {
    setError('');
    try {
      await api.cancelRequirement(reqId);
      setFeedback(`Requirement ${reqId} cancelled.`);
      triggerRefresh();
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
          Post Medicine Requirement
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Submit essential medicine needs for your PHC to automatically match eligible surplus stock
          from partner PHCs
        </p>
      </div>

      {feedback && (
        <div className="flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300">
          <span className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            {feedback}
          </span>
          <Link to="/exchange" className="font-bold underline">
            Open Medicine Exchange →
          </Link>
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-800 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-300">
          {error}
        </div>
      )}

      {/* Requirement Form */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-4 flex items-center gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
          <FilePlus2 className="h-4 w-4 text-teal-600 dark:text-teal-400" />
          <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
            Requirement Specification Form
          </h3>
        </div>

        <div className="grid grid-cols-1 gap-4 text-xs sm:grid-cols-2 lg:grid-cols-3">
          {/* Auto-populated PHC info */}
          <div>
            <label className="font-semibold text-slate-600 dark:text-slate-400">PHC Name</label>
            <input
              readOnly
              value={user?.phcName || ''}
              className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-100 px-3 py-2 font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            />
          </div>
          <div>
            <label className="font-semibold text-slate-600 dark:text-slate-400">PHC ID</label>
            <input
              readOnly
              value={user?.phcId || ''}
              className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-100 px-3 py-2 font-mono font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            />
          </div>
          <div>
            <label className="font-semibold text-slate-600 dark:text-slate-400">District</label>
            <input
              readOnly
              value={user?.district || ''}
              className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-100 px-3 py-2 font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            />
          </div>

          {/* Searchable Medicine Dropdown */}
          <div className="sm:col-span-2 lg:col-span-2">
            <label className="font-semibold text-slate-700 dark:text-slate-300">
              Medicine Name * (Search & Select)
            </label>
            <div className="mt-1 grid grid-cols-1 gap-2 sm:grid-cols-2">
              <div className="relative">
                <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
                <input
                  type="text"
                  value={medSearch}
                  onChange={(e) => setMedSearch(e.target.value)}
                  placeholder="Filter medicine catalog..."
                  className="w-full rounded-xl border border-slate-200 bg-white py-2 pl-8 pr-3 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              </div>
              <select
                value={form.medicineId}
                onChange={(e) => setForm({ ...form, medicineId: e.target.value })}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              >
                {filteredMedicines.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name} ({m.strength} • {m.dosageForm})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="font-semibold text-slate-700 dark:text-slate-300">
              Generic Name
            </label>
            <input
              value={form.genericName}
              onChange={(e) => setForm({ ...form, genericName: e.target.value })}
              className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
          </div>

          <div>
            <label className="font-semibold text-slate-700 dark:text-slate-300">Strength *</label>
            <input
              required
              value={form.strength}
              onChange={(e) => setForm({ ...form, strength: e.target.value })}
              className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
          </div>

          <div>
            <label className="font-semibold text-slate-700 dark:text-slate-300">
              Dosage Form *
            </label>
            <select
              value={form.dosageForm}
              onChange={(e) => setForm({ ...form, dosageForm: e.target.value })}
              className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            >
              <option value="Tablet">Tablet</option>
              <option value="Capsule">Capsule</option>
              <option value="Powder Sachet">Powder Sachet</option>
              <option value="Syrup">Syrup</option>
              <option value="Injection">Injection</option>
              <option value="IV Fluid">IV Fluid</option>
            </select>
          </div>

          <div>
            <label className="font-semibold text-slate-700 dark:text-slate-300">
              Required Quantity *
            </label>
            <input
              type="number"
              min={1}
              required
              value={form.requiredQuantity}
              onChange={(e) => setForm({ ...form, requiredQuantity: Number(e.target.value) })}
              className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono font-bold dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
          </div>

          <div>
            <label className="font-semibold text-slate-700 dark:text-slate-300">Unit *</label>
            <select
              value={form.unit}
              onChange={(e) => setForm({ ...form, unit: e.target.value })}
              className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            >
              <option value="tablets">tablets</option>
              <option value="capsules">capsules</option>
              <option value="strips">strips</option>
              <option value="sachets">sachets</option>
              <option value="bottles">bottles</option>
              <option value="vials">vials</option>
            </select>
          </div>

          <div>
            <label className="font-semibold text-slate-600 dark:text-slate-400">
              Current Available Stock
            </label>
            <input
              readOnly
              value={`${currentAvailableStock} ${form.unit}`}
              className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-100 px-3 py-2 font-mono font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            />
          </div>

          <div>
            <label className="font-semibold text-slate-700 dark:text-slate-300">
              Minimum Required Stock
            </label>
            <input
              type="number"
              min={0}
              value={form.minRequiredStock}
              onChange={(e) => setForm({ ...form, minRequiredStock: Number(e.target.value) })}
              className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
          </div>

          <div>
            <label className="font-semibold text-slate-700 dark:text-slate-300">
              Required By Date *
            </label>
            <input
              type="date"
              required
              value={form.requiredByDate}
              onChange={(e) => setForm({ ...form, requiredByDate: e.target.value })}
              className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
          </div>

          <div>
            <label className="font-semibold text-slate-700 dark:text-slate-300">Priority *</label>
            <select
              value={form.priority}
              onChange={(e) => setForm({ ...form, priority: e.target.value })}
              className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-semibold dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            >
              <option value="Low">Low</option>
              <option value="Medium">Medium</option>
              <option value="High">High</option>
              <option value="Critical">Critical</option>
            </select>
          </div>

          <div className="sm:col-span-2 lg:col-span-2">
            <label className="font-semibold text-slate-700 dark:text-slate-300">
              Reason for Requirement *
            </label>
            <input
              required
              value={form.reason}
              onChange={(e) => setForm({ ...form, reason: e.target.value })}
              className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
          </div>

          <div className="sm:col-span-2 lg:col-span-3">
            <label className="font-semibold text-slate-700 dark:text-slate-300">
              Additional Notes
            </label>
            <textarea
              rows={2}
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              placeholder="Delivery timing, cold-chain notes, or OPD urgency..."
              className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
          </div>
        </div>

        <div className="mt-5 flex flex-wrap justify-end gap-2 border-t border-slate-100 pt-4 dark:border-slate-800">
          <button
            type="button"
            onClick={() => setForm((f) => ({ ...f, notes: '', requiredQuantity: 100 }))}
            className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={() => handleSubmit('Draft')}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            <Save className="h-3.5 w-3.5" />
            Save as Draft
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={() => handleSubmit('Open')}
            className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-5 py-2 text-xs font-semibold text-white shadow-sm hover:bg-teal-700 disabled:opacity-50"
          >
            <Send className="h-3.5 w-3.5" />
            {submitting ? 'Submitting...' : 'Submit Requirement'}
          </button>
        </div>
      </div>

      {/* My PHC Requirements Table */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
            Your PHC Medicine Requirements ({requirements.length})
          </h3>
          <Link
            to="/exchange"
            className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 hover:underline dark:text-teal-400"
          >
            View Matches & Exchange <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        {loading ? (
          <div className="py-8 text-center text-xs text-slate-400">Loading requirements...</div>
        ) : requirements.length === 0 ? (
          <div className="rounded-xl bg-slate-50 p-6 text-center text-xs text-slate-500 dark:bg-slate-800/50 dark:text-slate-400">
            No medicine requirements posted yet for {user?.phcName}.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 text-slate-500 dark:border-slate-800 dark:text-slate-400">
                <tr>
                  <th className="pb-2 font-semibold">Req ID</th>
                  <th className="pb-2 font-semibold">Medicine</th>
                  <th className="pb-2 font-semibold">Qty (Fulfilled / Req)</th>
                  <th className="pb-2 font-semibold">Required By</th>
                  <th className="pb-2 font-semibold">Priority</th>
                  <th className="pb-2 font-semibold">Status</th>
                  <th className="pb-2 font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {requirements.map((r) => (
                  <tr key={r.id}>
                    <td className="py-2.5 font-mono font-bold text-teal-700 dark:text-teal-400">
                      {r.id}
                    </td>
                    <td className="py-2.5">
                      <div className="font-semibold text-slate-900 dark:text-white">
                        {r.medicineName}
                      </div>
                      <div className="text-[11px] text-slate-400">
                        {r.strength} • {r.dosageForm}
                      </div>
                    </td>
                    <td className="py-2.5 font-mono font-semibold">
                      {r.fulfilledQuantity || 0} / {r.requiredQuantity} {r.unit}
                    </td>
                    <td className="py-2.5 font-mono text-slate-600 dark:text-slate-400">
                      {r.requiredByDate}
                    </td>
                    <td className="py-2.5">
                      <StatusBadge status={r.priority} />
                    </td>
                    <td className="py-2.5">
                      <StatusBadge status={r.status} />
                    </td>
                    <td className="py-2.5">
                      <div className="flex gap-1.5">
                        {r.status === 'Draft' && (
                          <button
                            onClick={() => handlePublishDraft(r.id)}
                            className="rounded-lg bg-teal-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-teal-700"
                          >
                            Submit
                          </button>
                        )}
                        {['Draft', 'Open', 'Matching Found'].includes(r.status) && (
                          <button
                            onClick={() => handleCancelReq(r.id)}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"
                          >
                            <XCircle className="h-3 w-3" /> Cancel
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
    </div>
  );
}
