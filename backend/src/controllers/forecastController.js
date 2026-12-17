import { getAllData, createConsumptionRecord, addAuditLog } from '../db/repository.js';
import { buildForecasts } from '../services/forecastService.js';
import { canAccessPhc, normalizeRole } from '../middleware/auth.js';

function scopeData(rawData, user) {
  const isSuperAdmin = normalizeRole(user.role) === 'super_admin';
  const allowedIds = new Set(
    isSuperAdmin ? rawData.phcs.map((p) => p.id) : [user.phcId]
  );
  return {
    ...rawData,
    phcs: rawData.phcs.filter((p) => allowedIds.has(p.id)),
    batches: rawData.batches.filter((b) => allowedIds.has(b.phcId)),
    consumptionHistory: rawData.consumptionHistory.filter((c) => allowedIds.has(c.phcId)),
  };
}

export async function listConsumption(req, res, next) {
  try {
    const rawData = await getAllData();
    if (req.query.phcId && !canAccessPhc(req.user, req.query.phcId)) {
      return res.status(403).json({ error: `Forbidden: Cannot access logs for ${req.query.phcId}.` });
    }
    let logs = scopeData(rawData, req.user).consumptionHistory;
    if (req.query.phcId) logs = logs.filter((c) => c.phcId === req.query.phcId);
    if (req.query.medicineId) logs = logs.filter((c) => c.medicineId === req.query.medicineId);
    res.json({
      dataSource: rawData.dataSource,
      isDemoData: rawData.isDemoData,
      consumptionHistory: logs,
    });
  } catch (err) {
    next(err);
  }
}

export async function logConsumption(req, res, next) {
  try {
    const isSuperAdmin = normalizeRole(req.user.role) === 'super_admin';
    const targetPhcId = isSuperAdmin ? req.body.phcId || req.user.phcId : req.user.phcId;
    if (req.body.phcId && req.body.phcId !== targetPhcId && !isSuperAdmin) {
      return res.status(403).json({ error: 'Forbidden: Cannot log consumption for another PHC.' });
    }
    const logDate = req.body.logDate || new Date().toISOString().slice(0, 10);
    const created = await createConsumptionRecord({
      phcId: targetPhcId,
      medicineId: req.body.medicineId,
      logDate,
      unitsConsumed: req.body.unitsConsumed,
      isSyntheticDemo: false,
    });
    await addAuditLog({
      actorUserId: req.user.id,
      actorEmail: req.user.email,
      actorRole: req.user.role,
      phcId: targetPhcId,
      district: req.user.district,
      action: 'CONSUMPTION_LOGGED',
      entityType: 'CONSUMPTION',
      entityId: `${targetPhcId}::${req.body.medicineId}::${logDate}`,
      details: { unitsConsumed: created.unitsConsumed },
    });
    res.status(201).json(created);
  } catch (err) {
    next(err);
  }
}

export async function listForecasts(req, res, next) {
  try {
    const scenario = req.query.scenario || 'baseline';
    const rawData = await getAllData();
    const scopedData = scopeData(rawData, req.user);
    const result = buildForecasts(scopedData, scenario);
    res.json({
      dataSource: rawData.dataSource,
      ...result,
    });
  } catch (err) {
    next(err);
  }
}

export async function getPhcMedicineForecast(req, res, next) {
  try {
    const { phcId, medicineId } = req.params;
    if (!canAccessPhc(req.user, phcId)) {
      return res.status(403).json({
        error: `Forbidden: Cannot access demand forecast for ${phcId}.`,
      });
    }
    const scenario = req.query.scenario || 'baseline';
    const rawData = await getAllData();
    const result = buildForecasts(rawData, scenario);
    const forecast = result.forecasts.find(
      (f) => f.phcId === phcId && f.medicineId === medicineId
    );
    if (!forecast) {
      return res.status(404).json({ error: `Forecast not found for ${phcId} / ${medicineId}` });
    }
    const history = rawData.consumptionHistory
      .filter((c) => c.phcId === phcId && c.medicineId === medicineId)
      .sort((a, b) => a.logDate.localeCompare(b.logDate));

    res.json({
      dataSource: rawData.dataSource,
      scenario: result.scenario,
      forecast,
      history,
    });
  } catch (err) {
    next(err);
  }
}
