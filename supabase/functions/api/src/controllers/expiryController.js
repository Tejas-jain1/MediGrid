import { getAllData } from '../db/repository.js';
import { buildForecasts } from '../services/forecastService.js';
import { buildExpiryReport } from '../services/expiryService.js';
import { canAccessPhc, normalizeRole } from '../middleware/auth.js';

function getScopedExpiry(rawData, user, scenario = 'baseline') {
  const isSuperAdmin = normalizeRole(user.role) === 'super_admin';
  const allowedIds = new Set(
    isSuperAdmin ? rawData.phcs.map((p) => p.id) : [user.phcId]
  );

  const scopedData = {
    ...rawData,
    phcs: rawData.phcs.filter((p) => allowedIds.has(p.id)),
    batches: rawData.batches.filter((b) => allowedIds.has(b.phcId)),
    consumptionHistory: rawData.consumptionHistory.filter((c) => allowedIds.has(c.phcId)),
  };

  const forecastResult = buildForecasts(scopedData, scenario);
  const forecastsByKey = new Map(forecastResult.forecasts.map((f) => [f.key, f]));
  return buildExpiryReport(scopedData, forecastsByKey);
}

export async function getExpiryReportHandler(req, res, next) {
  try {
    const rawData = await getAllData();
    const report = getScopedExpiry(rawData, req.user, req.query.scenario || 'baseline');
    res.json({
      dataSource: rawData.dataSource,
      ...report,
    });
  } catch (err) {
    next(err);
  }
}

export async function getExpirySummaryHandler(req, res, next) {
  try {
    const rawData = await getAllData();
    const report = getScopedExpiry(rawData, req.user, req.query.scenario || 'baseline');
    res.json({
      dataSource: rawData.dataSource,
      summary: report.summary,
      alertsCount: report.alerts.length,
    });
  } catch (err) {
    next(err);
  }
}

export async function getBatchExpiryDetail(req, res, next) {
  try {
    const rawData = await getAllData();
    const forecastResult = buildForecasts(rawData, req.query.scenario || 'baseline');
    const forecastsByKey = new Map(forecastResult.forecasts.map((f) => [f.key, f]));
    const fullReport = buildExpiryReport(rawData, forecastsByKey);
    const batch = fullReport.batches.find(
      (b) => b.id === req.params.batchId || b.batchNumber === req.params.batchId
    );
    if (!batch) return res.status(404).json({ error: 'Batch expiry record not found' });

    if (!canAccessPhc(req.user, batch.phcId)) {
      return res.status(403).json({
        error: `Forbidden: Batch belongs to ${batch.phcId}.`,
      });
    }

    res.json({ dataSource: rawData.dataSource, batch });
  } catch (err) {
    next(err);
  }
}
