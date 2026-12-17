import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { PackageCheck, Search, Send, Save, CheckCircle2, AlertTriangle, XCircle } from 'lucide-react';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import StatusBadge from '../components/StatusBadge';

export default function PostSurplus({ refreshKey, triggerRefresh }) {
  const { user } = useAuth();
  const [medicines, setMedicines] = useState([]);
  const [phcBatches, setPhcBatches] = useState([]);
  const [offers, setOffers] = useState([]);
  const [medSearch, setMedSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');

  const [form, setForm] = useState({
    medicineId: 'MED-101',
    batchId: '',
    surplusQuantity: 250,
    minStockRetain: 250,
    offerValidUntil: new Date(Date.now() + 21 * 86400000).toISOString().slice(0, 10),
    priority: 'High',
    notes: '',
  });

  const loadData = async () => {
    setLoading(true);
    try {
      const [medRes, batchRes, offerRes] = await Promise.all([
        api.getMedicines(),
        api.getBatches({ phcId: user.phcId }),
        api.getOffers('mine'),
      ]);
      setMedicines(medRes.medicines || []);
      setPhcBatches(batchRes.batches || []);
      setOffers(offerRes.offers || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (user?.phcId) loadData();
  }, [user?.phcId, refreshKey]);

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

  const selectedMed = useMemo(
    () => medicines.find((m) => m.id === form.medicineId),
    [medicines, form.medicineId]
  );

  // Eligible non-expired batches for this medicine at user's PHC
  const eligibleBatches = useMemo(() => {
    return phcBatches.filter(
      (b) => b.medicineId === form.medicineId && !b.isExpired && b.quantity - (b.reservedQuantity || 0) > 0
    );
  }, [phcBatches, form.medicineId]);

  const selectedBatch = useMemo(
    () => phcBatches.find((b) => b.id === form.batchId),
    [phcBatches, form.batchId]
  );

  useEffect(() => {
    if (selectedMed) {
      setForm((prev) => ({
        ...prev,
        minStockRetain: selectedMed.minStockThreshold ?? 100,
      }));
    }
  }, [selectedMed]);

  useEffect(() => {
    if (eligibleBatches.length > 0 && !eligibleBatches.some((b) => b.id === form.batchId)) {
      setForm((prev) => ({ ...prev, batchId: eligibleBatches[0].id }));
    } else if (eligibleBatches.length === 0 && form.batchId) {
      setForm((prev) => ({ ...prev, batchId: '' }));
    }
  }, [eligibleBatches, form.batchId]);

  const maxEligibleSurplus = useMemo(() => {
    if (!selectedBatch) return 0;
    const totalUsableMed = phcBatches
      .filter((b) => b.medicineId === form.medicineId && !b.isExpired)
      .reduce((s, b) => s + (b.quantity - (b.reservedQuantity || 0)), 0);
    const alreadyOffered = offers
      .filter(
        (o) =>
          o.batchId === selectedBatch.id &&
          ['Available', 'Partially Reserved', 'Transfer Pending'].includes(o.status)
      )
      .reduce((s, o) => s + Math.max(0, o.surplusQuantity - (o.reservedQuantity || 0)), 0);

    const batchFree = Math.max(
      0,
      selectedBatch.quantity - (selectedBatch.reservedQuantity || 0) - alreadyOffered
    );
    const safetyFree = Math.max(0, totalUsableMed - alreadyOffered - Number(form.minStockRetain || 0));
    return Math.min(batchFree, safetyFree);
  }, [selectedBatch, phcBatches, offers, form.medicineId, form.minStockRetain]);

  const handleSubmit = async (targetStatus) => {
    setError('');
    setFeedback('');
    if (!form.batchId) {
      setError('No eligible non-expired batch selected for this medicine.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await api.createOffer({
        ...form,
        status: targetStatus,
      });
      const matchCount = res.matches?.length || 0;
      setFeedback(
        targetStatus === 'Draft'
          ? `Surplus offer ${res.offer.id} saved as Draft.`
          : `Surplus offer ${res.offer.id} published! ${
              matchCount > 0
                ? `${matchCount} matching PHC requirement(s) found and notified!`
                : 'Partner PHCs will be notified when matching requirements are posted.'
            }`
      );
      triggerRefresh();
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const handlePublishDraft = async (offerId) => {
    setError('');
    try {
      const res = await api.updateOffer(offerId, { status: 'Available' });
      setFeedback(`Offer ${offerId} published. ${res.matches?.length || 0} match(es) found.`);
      triggerRefresh();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleCancelOffer = async (offerId) => {
    setError('');
    try {
      await api.cancelOffer(offerId);
      setFeedback(`Offer ${offerId} cancelled.`);
      triggerRefresh();
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
          Post Surplus Medicine Offer
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Offer excess non-expired batch stock above your PHC safety threshold to help shortage PHCs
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
        <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-800 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-300">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-4 flex items-center gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
          <PackageCheck className="h-4 w-4 text-teal-600 dark:text-teal-400" />
          <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
            Surplus Batch Declaration Form
          </h3>
        </div>

        <div className="grid grid-cols-1 gap-4 text-xs sm:grid-cols-2 lg:grid-cols-3">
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
                  placeholder="Filter medicine..."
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
            <label className="font-semibold text-slate-600 dark:text-slate-400">
              Generic / Strength / Form
            </label>
            <input
              readOnly
              value={
                selectedMed
                  ? `${selectedMed.genericName} • ${selectedMed.strength} • ${selectedMed.dosageForm}`
                  : ''
              }
              className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-100 px-3 py-2 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            />
          </div>

          {/* Batch selector */}
          <div>
            <label className="font-semibold text-slate-700 dark:text-slate-300">
              Batch Number * (Active Non-Expired)
            </label>
            <select
              value={form.batchId}
              onChange={(e) => setForm({ ...form, batchId: e.target.value })}
              className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-xs font-semibold dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            >
              {eligibleBatches.length === 0 ? (
                <option value="">No eligible non-expired batches</option>
              ) : (
                eligibleBatches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.batchNumber} ({b.quantity - (b.reservedQuantity || 0)} free • exp {b.expiryDate})
                  </option>
                ))
              )}
            </select>
          </div>

          <div>
            <label className="font-semibold text-slate-600 dark:text-slate-400">
              Manufacturing Date
            </label>
            <input
              readOnly
              value={selectedBatch?.manufacturingDate || '—'}
              className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-100 px-3 py-2 font-mono text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            />
          </div>

          <div>
            <label className="font-semibold text-slate-600 dark:text-slate-400">
              Expiry Date (Auto-fetched)
            </label>
            <input
              readOnly
              value={
                selectedBatch
                  ? `${selectedBatch.expiryDate} (${selectedBatch.daysRemaining}d left)`
                  : '—'
              }
              className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-100 px-3 py-2 font-mono text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            />
          </div>

          <div>
            <label className="font-semibold text-slate-700 dark:text-slate-300">
              Available Surplus Quantity * (Max eligible: {maxEligibleSurplus})
            </label>
            <input
              type="number"
              min={1}
              required
              value={form.surplusQuantity}
              onChange={(e) => setForm({ ...form, surplusQuantity: Number(e.target.value) })}
              className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono font-bold dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
          </div>

          <div>
            <label className="font-semibold text-slate-600 dark:text-slate-400">Unit</label>
            <input
              readOnly
              value={selectedMed?.unit || 'tablets'}
              className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-100 px-3 py-2 font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            />
          </div>

          <div>
            <label className="font-semibold text-slate-700 dark:text-slate-300">
              Minimum Stock to Retain (Safety)
            </label>
            <input
              type="number"
              min={0}
              value={form.minStockRetain}
              onChange={(e) => setForm({ ...form, minStockRetain: Number(e.target.value) })}
              className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
          </div>

          <div>
            <label className="font-semibold text-slate-700 dark:text-slate-300">
              Offer Valid Until *
            </label>
            <input
              type="date"
              required
              value={form.offerValidUntil}
              onChange={(e) => setForm({ ...form, offerValidUntil: e.target.value })}
              className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
          </div>

          <div>
            <label className="font-semibold text-slate-700 dark:text-slate-300">Priority</label>
            <select
              value={form.priority}
              onChange={(e) => setForm({ ...form, priority: e.target.value })}
              className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-semibold dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            >
              <option value="Low">Low</option>
              <option value="Medium">Medium</option>
              <option value="High">High</option>
              <option value="Critical">Critical (Near-Expiry)</option>
            </select>
          </div>

          <div className="sm:col-span-2 lg:col-span-3">
            <label className="font-semibold text-slate-700 dark:text-slate-300">
              Additional Notes
            </label>
            <textarea
              rows={2}
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              placeholder="Packaging details, pickup window, or expiry prevention priority..."
              className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
          </div>
        </div>

        <div className="mt-5 flex flex-wrap justify-end gap-2 border-t border-slate-100 pt-4 dark:border-slate-800">
          <button
            type="button"
            onClick={() => setForm((f) => ({ ...f, notes: '' }))}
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
            Save Draft
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={() => handleSubmit('Available')}
            className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-5 py-2 text-xs font-semibold text-white shadow-sm hover:bg-teal-700 disabled:opacity-50"
          >
            <Send className="h-3.5 w-3.5" />
            {submitting ? 'Publishing...' : 'Publish Surplus Offer'}
          </button>
        </div>
      </div>

      {/* Published Offers Table */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <h3 className="mb-3 font-display text-base font-bold text-slate-900 dark:text-white">
          Your PHC Surplus Offers ({offers.length})
        </h3>
        {loading ? (
          <div className="py-8 text-center text-xs text-slate-400">Loading surplus offers...</div>
        ) : offers.length === 0 ? (
          <div className="rounded-xl bg-slate-50 p-6 text-center text-xs text-slate-500 dark:bg-slate-800/50 dark:text-slate-400">
            No surplus offers published yet for {user?.phcName}.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 text-slate-500 dark:border-slate-800 dark:text-slate-400">
                <tr>
                  <th className="pb-2 font-semibold">Offer ID</th>
                  <th className="pb-2 font-semibold">Medicine & Batch</th>
                  <th className="pb-2 font-semibold">Qty (Reserved / Total)</th>
                  <th className="pb-2 font-semibold">Expiry</th>
                  <th className="pb-2 font-semibold">Status</th>
                  <th className="pb-2 font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {offers.map((o) => (
                  <tr key={o.id}>
                    <td className="py-2.5 font-mono font-bold text-teal-700 dark:text-teal-400">
                      {o.id}
                    </td>
                    <td className="py-2.5">
                      <div className="font-semibold text-slate-900 dark:text-white">
                        {o.medicineName}
                      </div>
                      <div className="font-mono text-[11px] text-slate-400">
                        Batch {o.batchNumber} • {o.strength} {o.dosageForm}
                      </div>
                    </td>
                    <td className="py-2.5 font-mono font-semibold">
                      {o.reservedQuantity || 0} / {o.surplusQuantity} {o.unit}
                    </td>
                    <td className="py-2.5 font-mono text-slate-600 dark:text-slate-400">
                      {o.expiryDate}
                    </td>
                    <td className="py-2.5">
                      <StatusBadge status={o.status} />
                    </td>
                    <td className="py-2.5">
                      <div className="flex gap-1.5">
                        {o.status === 'Draft' && (
                          <button
                            onClick={() => handlePublishDraft(o.id)}
                            className="rounded-lg bg-teal-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-teal-700"
                          >
                            Publish
                          </button>
                        )}
                        {['Draft', 'Available'].includes(o.status) && (o.reservedQuantity || 0) === 0 && (
                          <button
                            onClick={() => handleCancelOffer(o.id)}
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
