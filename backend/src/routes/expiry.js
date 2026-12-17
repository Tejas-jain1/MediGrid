import express from 'express';
import { getAllData } from '../db/repository.js';
import { buildForecasts } from '../services/forecastService.js';
import { buildExpiryReport } from '../services/expiryService.js';
import { requireAuth } from '../middleware/auth.js';

const router = express.Router();
router.use(requireAuth);

router.get('/', async (req, res, next) => {
  try {
    const rawData = await getAllData();
    const allowedIds = new Set(
      req.user.role === 'DISTRICT_ADMIN'
        ? rawData.phcs
            .filter((p) => p.district.toLowerCase() === req.user.district.toLowerCase())
            .map((p) => p.id)
        : [req.user.phcId]
    );

    const scopedData = {
      ...rawData,
      phcs: rawData.phcs.filter((p) => allowedIds.has(p.id)),
      batches: rawData.batches.filter((b) => allowedIds.has(b.phcId)),
      consumptionHistory: rawData.consumptionHistory.filter((c) => allowedIds.has(c.phcId)),
    };

    const forecastResult = buildForecasts(scopedData, req.query.scenario || 'baseline');
    const forecastsByKey = new Map(forecastResult.forecasts.map((f) => [f.key, f]));
    const report = buildExpiryReport(scopedData, forecastsByKey);
    res.json({
      dataSource: rawData.dataSource,
      ...report,
    });
  } catch (err) {
    next(err);
  }
});

export default router;
