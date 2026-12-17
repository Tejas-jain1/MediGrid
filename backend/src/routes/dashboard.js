import express from 'express';
import { getAllData, resetDemoData } from '../db/repository.js';
import { buildExpiryReport } from '../services/expiryService.js';
import { buildForecasts } from '../services/forecastService.js';
import { buildRedistributionRecommendations } from '../services/redistributionService.js';
import { buildDashboardOverview } from '../services/dashboardService.js';
import { requireAuth, requireRole, normalizeRole, normalizeUserRecord } from '../middleware/auth.js';

const router = express.Router();

function filterDataByUserScope(data, user) {
  if (normalizeRole(user.role) === 'super_admin') {
    return data;
  }

  const ownPhcs = data.phcs.filter((p) => p.id === user.phcId);
  return {
    ...data,
    phcs: ownPhcs,
    batches: data.batches.filter((b) => b.phcId === user.phcId),
    consumptionHistory: data.consumptionHistory.filter((c) => c.phcId === user.phcId),
    transferLogs: (data.transferLogs || []).filter(
      (t) => t.fromPhcId === user.phcId || t.toPhcId === user.phcId
    ),
  };
}

router.get('/', requireAuth, async (req, res, next) => {
  try {
    const scenario = req.query.scenario || 'baseline';
    const rawData = await getAllData();
    const scopedData = filterDataByUserScope(rawData, req.user);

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

    const isSuperAdmin = normalizeRole(req.user.role) === 'super_admin';
    const relevantReqs = rawData.requirements.filter((r) =>
      isSuperAdmin ? true : r.phcId === req.user.phcId
    );
    const relevantOffers = rawData.surplusOffers.filter((o) =>
      isSuperAdmin ? true : o.phcId === req.user.phcId
    );
    const relevantMatches = rawData.matches.filter((m) =>
      isSuperAdmin ? true : m.buyerPhcId === req.user.phcId || m.sellerPhcId === req.user.phcId
    );
    const relevantExchanges = rawData.exchanges.filter((e) =>
      isSuperAdmin ? true : e.buyerPhcId === req.user.phcId || e.sellerPhcId === req.user.phcId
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

    res.json({
      ...overview,
      role: req.user.role,
      scope: isSuperAdmin ? 'All PHCs' : req.user.phcName,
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
      demandVsSurplus,
      recentExchanges: relevantExchanges.slice(0, 6),
    });
  } catch (err) {
    next(err);
  }
});

router.post('/reset-demo', requireAuth, requireRole('super_admin', 'phc_admin'), (req, res) => {
  resetDemoData();
  res.json({ ok: true, message: 'Synthetic demo dataset reset to initial state.' });
});

export default router;
