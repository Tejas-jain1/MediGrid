import {
  getAllData,
  createPhc,
  updatePhc,
  deletePhc,
  addAuditLog,
} from '../db/repository.js';
import { buildForecasts } from '../services/forecastService.js';
import { buildExpiryReport } from '../services/expiryService.js';
import { buildDashboardOverview } from '../services/dashboardService.js';
import { buildRedistributionRecommendations } from '../services/redistributionService.js';
import { canAccessPhc, normalizeRole } from '../middleware/auth.js';

function buildPhcDetail(data, phc, scenario) {
  const forecastResult = buildForecasts(data, scenario);
  const forecastsByKey = new Map(forecastResult.forecasts.map((f) => [f.key, f]));
  const expiryReport = buildExpiryReport(data, forecastsByKey);

  const phcBatches = expiryReport.batches.filter((b) => b.phcId === phc.id);
  const phcForecasts = forecastResult.forecasts.filter((f) => f.phcId === phc.id);

  const medicineSummary = data.medicines.map((med) => {
    const medBatches = phcBatches.filter((b) => b.medicineId === med.id);
    const usableQty = medBatches.filter((b) => !b.isExpired).reduce((s, b) => s + b.quantity, 0);
    const expiredQty = medBatches.filter((b) => b.isExpired).reduce((s, b) => s + b.quantity, 0);
    const fc = forecastsByKey.get(`${phc.id}::${med.id}`);
    return {
      medicineId: med.id,
      medicineName: med.name,
      category: med.category,
      unit: med.unit,
      minStockThreshold: med.minStockThreshold,
      usableQuantity: usableQty,
      expiredQuantity: expiredQty,
      dailyConsumption: fc?.adjustedDailyConsumption ?? 0,
      daysUntilStockout: fc?.daysUntilStockout ?? null,
      riskLevel: fc?.riskLevel ?? 'No Stock',
      batches: medBatches,
    };
  });

  return {
    dataSource: data.dataSource,
    phc,
    medicineSummary,
    batches: phcBatches,
    forecasts: phcForecasts,
  };
}

export async function listPublicPhcs(req, res, next) {
  try {
    const rawData = await getAllData();
    res.json({
      phcs: rawData.phcs.map((p) => ({
        id: p.id,
        name: p.name,
        district: p.district,
        state: p.state,
      })),
    });
  } catch (err) {
    next(err);
  }
}

export async function listPhcs(req, res, next) {
  try {
    const scenario = req.query.scenario || 'baseline';
    const rawData = await getAllData();
    const isSuperAdmin = normalizeRole(req.user.role) === 'super_admin';
    const allowedPhcs = isSuperAdmin
      ? rawData.phcs
      : rawData.phcs.filter((p) => p.id === req.user.phcId);

    const allowedIds = new Set(allowedPhcs.map((p) => p.id));
    const scopedData = {
      ...rawData,
      phcs: allowedPhcs,
      batches: rawData.batches.filter((b) => allowedIds.has(b.phcId)),
      consumptionHistory: rawData.consumptionHistory.filter((c) => allowedIds.has(c.phcId)),
    };

    const forecastResult = buildForecasts(scopedData, scenario);
    const forecastsByKey = new Map(forecastResult.forecasts.map((f) => [f.key, f]));
    const expiryReport = buildExpiryReport(scopedData, forecastsByKey);
    const redistributionResult = buildRedistributionRecommendations(scopedData, forecastResult);
    const overview = buildDashboardOverview(
      scopedData,
      expiryReport,
      forecastResult,
      redistributionResult
    );

    res.json({
      dataSource: rawData.dataSource,
      phcs: overview.phcSummaries,
    });
  } catch (err) {
    next(err);
  }
}

export async function getPhcDetail(req, res, next) {
  try {
    const scenario = req.query.scenario || 'baseline';
    const data = await getAllData();
    const phc = data.phcs.find((p) => p.id === req.params.id);
    if (!phc) return res.status(404).json({ error: `PHC ${req.params.id} not found` });

    if (!canAccessPhc(req.user, phc.id)) {
      return res.status(403).json({
        error: `Forbidden: You are not authorized to access private inventory for ${phc.name} (${phc.id}).`,
      });
    }

    res.json(buildPhcDetail(data, phc, scenario));
  } catch (err) {
    next(err);
  }
}

export async function getPhcInventory(req, res, next) {
  return getPhcDetail(req, res, next);
}

export async function createPhcHandler(req, res, next) {
  try {
    const created = await createPhc(req.body);
    await addAuditLog({
      actorUserId: req.user.id,
      actorEmail: req.user.email,
      actorRole: req.user.role,
      phcId: created.id,
      district: created.district,
      action: 'PHC_CREATED',
      entityType: 'PHC',
      entityId: created.id,
    });
    res.status(201).json(created);
  } catch (err) {
    next(err);
  }
}

export async function updatePhcHandler(req, res, next) {
  try {
    if (!canAccessPhc(req.user, req.params.id)) {
      return res.status(403).json({ error: `Forbidden: Cannot update PHC ${req.params.id}.` });
    }
    const updated = await updatePhc(req.params.id, req.body);
    await addAuditLog({
      actorUserId: req.user.id,
      actorEmail: req.user.email,
      actorRole: req.user.role,
      phcId: updated.id,
      district: updated.district,
      action: 'PHC_UPDATED',
      entityType: 'PHC',
      entityId: updated.id,
    });
    res.json(updated);
  } catch (err) {
    next(err);
  }
}

export async function deletePhcHandler(req, res, next) {
  try {
    const removed = await deletePhc(req.params.id);
    await addAuditLog({
      actorUserId: req.user.id,
      actorEmail: req.user.email,
      actorRole: req.user.role,
      phcId: removed.id,
      district: removed.district,
      action: 'PHC_DELETED',
      entityType: 'PHC',
      entityId: removed.id,
    });
    res.json({ ok: true, deleted: removed });
  } catch (err) {
    next(err);
  }
}
