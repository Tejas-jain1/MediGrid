import { getAllData, resetDemoData } from '../db/repository.js';
import { buildExpiryReport } from '../services/expiryService.js';
import { buildForecasts } from '../services/forecastService.js';
import { buildRedistributionRecommendations } from '../services/redistributionService.js';
import { buildDashboardOverview } from '../services/dashboardService.js';
import { normalizeRole, normalizeUserRecord } from '../middleware/auth.js';

function filterDataByUserScope(data, user) {
  if (normalizeRole(user.role) === 'super_admin') {
    return data;
  }
  return {
    ...data,
    phcs: data.phcs.filter((p) => p.id === user.phcId),
    batches: data.batches.filter((b) => b.phcId === user.phcId),
    consumptionHistory: data.consumptionHistory.filter((c) => c.phcId === user.phcId),
    transferLogs: (data.transferLogs || []).filter(
      (t) => t.fromPhcId === user.phcId || t.toPhcId === user.phcId
    ),
  };
}

async function computeScopedDashboard(user, scenario = 'baseline') {
  const rawData = await getAllData();
  const scopedData = filterDataByUserScope(rawData, user);

  const forecastResult = buildForecasts(scopedData, scenario);
  const forecastsByKey = new Map(forecastResult.forecasts.map((f) => [f.key, f]));
  const expiryReport = buildExpiryReport(scopedData, forecastsByKey);
  const redistributionResult = buildRedistributionRecommendations(
    rawData,
    buildForecasts(rawData, scenario)
  );
  const overview = buildDashboardOverview(
    scopedData,
    expiryReport,
    forecastResult,
    redistributionResult
  );

  const isSuperAdmin = normalizeRole(user.role) === 'super_admin';
  const relevantReqs = rawData.requirements.filter((r) =>
    isSuperAdmin ? true : r.phcId === user.phcId
  );
  const relevantOffers = rawData.surplusOffers.filter((o) =>
    isSuperAdmin ? true : o.phcId === user.phcId
  );
  const relevantMatches = rawData.matches.filter((m) =>
    isSuperAdmin ? true : m.buyerPhcId === user.phcId || m.sellerPhcId === user.phcId
  );
  const relevantExchanges = rawData.exchanges.filter((e) =>
    isSuperAdmin ? true : e.buyerPhcId === user.phcId || e.sellerPhcId === user.phcId
  );
  const allNormalizedUsers = isSuperAdmin ? rawData.users.map(normalizeUserRecord) : [];

  const demandVsSurplus = rawData.medicines.map((med) => {
    const demand = relevantReqs
      .filter((r) => r.medicineId === med.id && !['Draft', 'Cancelled'].includes(r.status))
      .reduce((s, r) => s + Math.max(0, r.requiredQuantity - (r.fulfilledQuantity || 0)), 0);
    const surplus = relevantOffers
      .filter((o) => o.medicineId === med.id && !['Draft', 'Cancelled', 'Completed'].includes(o.status))
      .reduce((s, o) => s + Math.max(0, o.surplusQuantity - (o.reservedQuantity || 0)), 0);
    return {
      medicine: med.name.replace(' 500mg', '').replace(' (WHO Formula)', ''),
      demand,
      surplus,
    };
  });

  return {
    rawData,
    overview,
    expiryReport,
    forecastResult,
    redistributionResult,
    isSuperAdmin,
    demandVsSurplus,
    relevantExchanges,
    exchangeMetrics: {
      totalUsers: allNormalizedUsers.length,
      approvedUsers: allNormalizedUsers.filter((u) => u.approvalStatus === 'approved').length,
      pendingRegistrations: allNormalizedUsers.filter((u) => u.approvalStatus === 'pending').length,
      rejectedUsers: allNormalizedUsers.filter((u) => u.approvalStatus === 'rejected').length,
      suspendedUsers: allNormalizedUsers.filter((u) => u.approvalStatus === 'suspended').length,
      totalRequirements: relevantReqs.length,
      totalSurplusOffers: relevantOffers.length,
      activeMatches: relevantMatches.filter(
        (m) => m.status === 'MATCHED' || m.status === 'REQUEST_SENT'
      ).length,
      pendingApprovals: relevantExchanges.filter((e) => e.status === 'APPROVAL_PENDING').length,
      completedTransfers: relevantExchanges.filter((e) => e.status === 'COMPLETED').length,
    },
  };
}

export async function getDashboard(req, res, next) {
  try {
    const scenario = req.query.scenario || 'baseline';
    const ctx = await computeScopedDashboard(req.user, scenario);
    res.json({
      ...ctx.overview,
      role: req.user.role,
      scope: ctx.isSuperAdmin ? 'All PHCs' : req.user.phcName,
      exchangeMetrics: ctx.exchangeMetrics,
      demandVsSurplus: ctx.demandVsSurplus,
      recentExchanges: ctx.relevantExchanges.slice(0, 6),
    });
  } catch (err) {
    next(err);
  }
}

export async function getDashboardStats(req, res, next) {
  try {
    const scenario = req.query.scenario || 'baseline';
    const ctx = await computeScopedDashboard(req.user, scenario);
    res.json({
      dataSource: ctx.rawData.dataSource,
      isDemoData: ctx.rawData.isDemoData,
      kpis: ctx.overview.kpis,
      exchangeMetrics: ctx.exchangeMetrics,
      expirySummary: ctx.expiryReport.summary,
      redistributionSummary: ctx.redistributionResult.summary,
    });
  } catch (err) {
    next(err);
  }
}

export async function getDashboardAlerts(req, res, next) {
  try {
    const scenario = req.query.scenario || 'baseline';
    const ctx = await computeScopedDashboard(req.user, scenario);
    res.json({
      dataSource: ctx.rawData.dataSource,
      isDemoData: ctx.rawData.isDemoData,
      alerts: ctx.overview.recentAlerts,
      expiryAlertsCount: ctx.expiryReport.alerts.length,
    });
  } catch (err) {
    next(err);
  }
}

export async function getDashboardStockSummary(req, res, next) {
  try {
    const scenario = req.query.scenario || 'baseline';
    const ctx = await computeScopedDashboard(req.user, scenario);
    res.json({
      dataSource: ctx.rawData.dataSource,
      isDemoData: ctx.rawData.isDemoData,
      phcComparison: ctx.overview.phcComparison,
      stockByCategory: ctx.overview.stockByCategory,
      demandVsSurplus: ctx.demandVsSurplus,
    });
  } catch (err) {
    next(err);
  }
}

export function postResetDemo(req, res, next) {
  try {
    resetDemoData();
    res.json({ ok: true, message: 'Synthetic demo dataset reset to initial state.' });
  } catch (err) {
    next(err);
  }
}
