import express from 'express';
import { getAllData, createMedicine, updateMedicine, addAuditLog } from '../db/repository.js';
import { calculateDaysRemaining } from '../services/expiryService.js';
import { buildForecasts } from '../services/forecastService.js';
import { requireAuth, requireRole } from '../middleware/auth.js';

const router = express.Router();
router.use(requireAuth);

router.get('/', async (req, res, next) => {
  try {
    const rawData = await getAllData();
    const allowedPhcIds = new Set(
      req.user.role === 'DISTRICT_ADMIN'
        ? rawData.phcs
            .filter((p) => p.district.toLowerCase() === req.user.district.toLowerCase())
            .map((p) => p.id)
        : [req.user.phcId]
    );

    const scopedData = {
      ...rawData,
      phcs: rawData.phcs.filter((p) => allowedPhcIds.has(p.id)),
      batches: rawData.batches.filter((b) => allowedPhcIds.has(b.phcId)),
      consumptionHistory: rawData.consumptionHistory.filter((c) => allowedPhcIds.has(c.phcId)),
    };

    const forecastResult = buildForecasts(scopedData, req.query.scenario || 'baseline');

    const enriched = rawData.medicines.map((med) => {
      const medBatches = scopedData.batches.filter((b) => b.medicineId === med.id);
      const usableQuantity = medBatches
        .filter((b) => calculateDaysRemaining(b.expiryDate) > 0)
        .reduce((s, b) => s + b.quantity, 0);
      const expiredQuantity = medBatches
        .filter((b) => calculateDaysRemaining(b.expiryDate) <= 0)
        .reduce((s, b) => s + b.quantity, 0);
      const medForecasts = forecastResult.forecasts.filter((f) => f.medicineId === med.id);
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
    });

    res.json({
      dataSource: rawData.dataSource,
      medicines: enriched,
    });
  } catch (err) {
    next(err);
  }
});

router.post('/', requireRole('PHC_ADMIN', 'DISTRICT_ADMIN'), async (req, res, next) => {
  try {
    const { name, category, supplier } = req.body;
    if (!name || !category || !supplier) {
      return res.status(400).json({ error: 'name, category, and supplier are required' });
    }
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
});

router.patch('/:id', requireRole('PHC_ADMIN', 'DISTRICT_ADMIN'), async (req, res, next) => {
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
});

export default router;
