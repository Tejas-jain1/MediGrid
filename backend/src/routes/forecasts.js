import express from 'express';
import { getAllData } from '../db/repository.js';
import { buildForecasts } from '../services/forecastService.js';
import { requireAuth, normalizeRole } from '../middleware/auth.js';

const router = express.Router();
router.use(requireAuth);

router.get('/', async (req, res, next) => {
  try {
    const scenario = req.query.scenario || 'baseline';
    const rawData = await getAllData();
    const isSuperAdmin = normalizeRole(req.user.role) === 'super_admin';
    const allowedIds = new Set(
      isSuperAdmin ? rawData.phcs.map((p) => p.id) : [req.user.phcId]
    );

    const scopedData = {
      ...rawData,
      phcs: rawData.phcs.filter((p) => allowedIds.has(p.id)),
      batches: rawData.batches.filter((b) => allowedIds.has(b.phcId)),
      consumptionHistory: rawData.consumptionHistory.filter((c) => allowedIds.has(c.phcId)),
    };

    const result = buildForecasts(scopedData, scenario);
    res.json({
      dataSource: rawData.dataSource,
      ...result,
    });
  } catch (err) {
    next(err);
  }
});

export default router;
