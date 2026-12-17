import express from 'express';
import {
  getAllData,
  executeRedistributionTransfer,
  dismissRedistributionRecommendation,
  addAuditLog,
} from '../db/repository.js';
import { buildForecasts } from '../services/forecastService.js';
import { buildRedistributionRecommendations } from '../services/redistributionService.js';
import { requireAuth, canAccessPhc, normalizeRole } from '../middleware/auth.js';

const router = express.Router();
router.use(requireAuth);

router.get('/', async (req, res, next) => {
  try {
    const scenario = req.query.scenario || 'baseline';
    const data = await getAllData();
    const forecastResult = buildForecasts(data, scenario);
    const result = buildRedistributionRecommendations(data, forecastResult);
    const isSuperAdmin = normalizeRole(req.user.role) === 'super_admin';

    const inScope = (fromId, toId) => {
      if (isSuperAdmin) return true;
      return fromId === req.user.phcId || toId === req.user.phcId;
    };

    const recommendations = result.recommendations.filter((r) => inScope(r.fromPhcId, r.toPhcId));
    const transferLogs = result.transferLogs.filter((t) => inScope(t.fromPhcId, t.toPhcId));

    res.json({
      dataSource: data.dataSource,
      summary: {
        ...result.summary,
        pendingCount: recommendations.length,
        urgentCount: recommendations.filter((r) => r.priority === 'Urgent').length,
      },
      recommendations,
      transferLogs,
    });
  } catch (err) {
    next(err);
  }
});

router.post('/execute', async (req, res) => {
  try {
    const authorized =
      canAccessPhc(req.user, req.body.fromPhcId) ||
      canAccessPhc(req.user, req.body.toPhcId);

    if (!authorized) {
      return res.status(403).json({
        error: 'Forbidden: You can only execute transfers involving your authorized PHC.',
      });
    }

    const log = await executeRedistributionTransfer({
      ...req.body,
      actorUserId: req.user.id,
    });
    await addAuditLog({
      actorUserId: req.user.id,
      actorEmail: req.user.email,
      actorRole: req.user.role,
      phcId: req.user.phcId,
      district: req.user.district,
      action: 'REDISTRIBUTION_EXECUTED',
      entityType: 'TRANSFER',
      entityId: log.id,
      details: { batchNumber: log.batchNumber, quantity: log.quantity },
    });
    res.status(201).json({ ok: true, transferLog: log });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.post('/dismiss', async (req, res, next) => {
  try {
    const log = await dismissRedistributionRecommendation({
      ...req.body,
      actorUserId: req.user.id,
    });
    res.status(201).json({ ok: true, transferLog: log });
  } catch (err) {
    next(err);
  }
});

export default router;
