import express from 'express';
import { getAllData, resetDemoData } from '../db/repository.js';
import { buildExpiryReport } from '../services/expiryService.js';
import { buildForecasts } from '../services/forecastService.js';
import { buildRedistributionRecommendations } from '../services/redistributionService.js';
import { buildDashboardOverview } from '../services/dashboardService.js';
import { requireAuth, requireRole } from '../middleware/auth.js';

const router = express.Router();

function filterDataByUserScope(data, user) {
  if (user.role === 'DISTRICT_ADMIN') {
    const districtPhcs = data.phcs.filter(
      (p) => p.district.toLowerCase() === user.district.toLowerCase()
    );
    const phcIds = new Set(districtPhcs.map((p) => p.id));
    return {
      ...data,
      phcs: districtPhcs,
      batches: data.batches.filter((b) => phcIds.has(b.phcId)),
      consumptionHistory: data.consumptionHistory.filter((c) => phcIds.has(c.phcId)),
      transferLogs: (data.transferLogs || []).filter(
        (t) => phcIds.has(t.fromPhcId) || phcIds.has(t.toPhcId)
      ),
    };
  }

  // PHC_ADMIN or PHARMACIST: scoped strictly to own PHC for private stock analytics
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
    const redistributionResult = buildRedistributionRecommendations(rawData, buildForecasts(rawData, scenario));
    const overview = buildDashboardOverview(
      scopedData,
      expiryReport,
      forecastResult,
      redistributionResult
    );

    // Extra MediGrid 2.0 operational stats for both PHC and District Admin dashboards
    const districtPhcIds = new Set(scopedData.phcs.map((p) => p.id));
    const isDistrict = req.user.role === 'DISTRICT_ADMIN';
    const relevantReqs = rawData.requirements.filter((r) =>
      isDistrict ? districtPhcIds.has(r.phcId) : r.phcId === req.user.phcId
    );
    const relevantOffers = rawData.surplusOffers.filter((o) =>
      isDistrict ? districtPhcIds.has(o.phcId) : o.phcId === req.user.phcId
    );
    const relevantMatches = rawData.matches.filter((m) =>
      isDistrict
        ? districtPhcIds.has(m.buyerPhcId) || districtPhcIds.has(m.sellerPhcId)
        : m.buyerPhcId === req.user.phcId || m.sellerPhcId === req.user.phcId
    );
    const relevantExchanges = rawData.exchanges.filter((e) =>
      isDistrict
        ? districtPhcIds.has(e.buyerPhcId) || districtPhcIds.has(e.sellerPhcId)
        : e.buyerPhcId === req.user.phcId || e.sellerPhcId === req.user.phcId
    );

    const districtUsers = isDistrict
      ? rawData.users.filter(
          (u) => u.district.toLowerCase() === req.user.district.toLowerCase()
        )
      : [];

    // Demand vs Surplus chart per medicine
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
      scope: isDistrict ? req.user.district : req.user.phcName,
      exchangeMetrics: {
        approvedUsers: districtUsers.filter((u) => u.verificationStatus === 'APPROVED').length,
        pendingRegistrations: districtUsers.filter((u) => u.verificationStatus === 'PENDING').length,
        totalRequirements: relevantReqs.length,
        totalSurplusOffers: relevantOffers.length,
        activeMatches: relevantMatches.filter((m) => m.status === 'MATCHED' || m.status === 'REQUEST_SENT').length,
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

router.post('/reset-demo', requireAuth, requireRole('DISTRICT_ADMIN', 'PHC_ADMIN'), (req, res) => {
  resetDemoData();
  res.json({ ok: true, message: 'Synthetic demo dataset reset to initial state.' });
});

export default router;
