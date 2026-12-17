import {
  getAllData,
  createMedicine,
  updateMedicine,
  deleteMedicine,
  addAuditLog,
} from '../db/repository.js';
import { calculateDaysRemaining } from '../services/expiryService.js';
import { buildForecasts } from '../services/forecastService.js';
import { normalizeRole } from '../middleware/auth.js';

function enrichMedicineRecord(med, scopedBatches, scopedForecasts) {
  const medBatches = scopedBatches.filter((b) => b.medicineId === med.id);
  const usableQuantity = medBatches
    .filter((b) => calculateDaysRemaining(b.expiryDate) > 0)
    .reduce((s, b) => s + b.quantity, 0);
  const expiredQuantity = medBatches
    .filter((b) => calculateDaysRemaining(b.expiryDate) <= 0)
    .reduce((s, b) => s + b.quantity, 0);
  const medForecasts = scopedForecasts.filter((f) => f.medicineId === med.id);
  const totalDailyConsumption = Number(
    medForecasts.reduce((s, f) => s + f.adjustedDailyConsumption, 0).toFixed(2)
  );

  return {
    ...med,
    usableQuantity,
    expiredQuantity,
    totalDailyConsumption,
    batchCount: medBatches.length,
    phcsInShortage: medForecasts.filter(
      (f) => f.riskLevel === 'Critical' || f.riskLevel === 'High'
    ).length,
  };
}

export async function listMedicines(req, res, next) {
  try {
    const rawData = await getAllData();
    const isSuperAdmin = normalizeRole(req.user.role) === 'super_admin';
    const allowedPhcIds = new Set(
      isSuperAdmin ? rawData.phcs.map((p) => p.id) : [req.user.phcId]
    );

    const scopedData = {
      ...rawData,
      phcs: rawData.phcs.filter((p) => allowedPhcIds.has(p.id)),
      batches: rawData.batches.filter((b) => allowedPhcIds.has(b.phcId)),
      consumptionHistory: rawData.consumptionHistory.filter((c) => allowedPhcIds.has(c.phcId)),
    };

    const forecastResult = buildForecasts(scopedData, req.query.scenario || 'baseline');
    const medicines = rawData.medicines.map((med) =>
      enrichMedicineRecord(med, scopedData.batches, forecastResult.forecasts)
    );

    res.json({
      dataSource: rawData.dataSource,
      medicines,
    });
  } catch (err) {
    next(err);
  }
}

export async function getMedicineDetail(req, res, next) {
  try {
    const rawData = await getAllData();
    const med = rawData.medicines.find((m) => m.id === req.params.id);
    if (!med) return res.status(404).json({ error: `Medicine ${req.params.id} not found` });

    const isSuperAdmin = normalizeRole(req.user.role) === 'super_admin';
    const allowedPhcIds = new Set(
      isSuperAdmin ? rawData.phcs.map((p) => p.id) : [req.user.phcId]
    );
    const scopedData = {
      ...rawData,
      phcs: rawData.phcs.filter((p) => allowedPhcIds.has(p.id)),
      batches: rawData.batches.filter((b) => allowedPhcIds.has(b.phcId)),
      consumptionHistory: rawData.consumptionHistory.filter((c) => allowedPhcIds.has(c.phcId)),
    };
    const forecastResult = buildForecasts(scopedData, req.query.scenario || 'baseline');

    res.json({
      dataSource: rawData.dataSource,
      medicine: enrichMedicineRecord(med, scopedData.batches, forecastResult.forecasts),
      batches: scopedData.batches.filter((b) => b.medicineId === med.id),
      forecasts: forecastResult.forecasts.filter((f) => f.medicineId === med.id),
    });
  } catch (err) {
    next(err);
  }
}

export async function createMedicineHandler(req, res, next) {
  try {
    const created = await createMedicine(req.body);
    await addAuditLog({
      actorUserId: req.user.id,
      actorEmail: req.user.email,
      actorRole: req.user.role,
      phcId: req.user.phcId,
      district: req.user.district,
      action: 'MEDICINE_CREATED',
      entityType: 'MEDICINE',
      entityId: created.id,
    });
    res.status(201).json(created);
  } catch (err) {
    next(err);
  }
}

export async function updateMedicineHandler(req, res, next) {
  try {
    const updated = await updateMedicine(req.params.id, req.body);
    await addAuditLog({
      actorUserId: req.user.id,
      actorEmail: req.user.email,
      actorRole: req.user.role,
      phcId: req.user.phcId,
      district: req.user.district,
      action: 'MEDICINE_UPDATED',
      entityType: 'MEDICINE',
      entityId: updated.id,
    });
    res.json(updated);
  } catch (err) {
    next(err);
  }
}

export async function deleteMedicineHandler(req, res, next) {
  try {
    const removed = await deleteMedicine(req.params.id);
    await addAuditLog({
      actorUserId: req.user.id,
      actorEmail: req.user.email,
      actorRole: req.user.role,
      phcId: req.user.phcId,
      district: req.user.district,
      action: 'MEDICINE_DELETED',
      entityType: 'MEDICINE',
      entityId: removed.id,
    });
    res.json({ ok: true, deleted: removed });
  } catch (err) {
    next(err);
  }
}
