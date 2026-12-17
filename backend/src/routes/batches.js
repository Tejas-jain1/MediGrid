import express from 'express';
import { getAllData, createBatch, updateBatch, addAuditLog } from '../db/repository.js';
import { buildExpiryReport } from '../services/expiryService.js';
import { requireAuth, canAccessPhc } from '../middleware/auth.js';

const router = express.Router();
router.use(requireAuth);

router.get('/', async (req, res, next) => {
  try {
    const data = await getAllData();
    const phcMap = new Map(data.phcs.map((p) => [p.id, p]));

    if (req.query.phcId) {
      const targetPhc = phcMap.get(req.query.phcId);
      if (!canAccessPhc(req.user, req.query.phcId, targetPhc?.district)) {
        return res.status(403).json({
          error: `Forbidden: Cannot view batches for PHC ${req.query.phcId}.`,
        });
      }
    }

    const report = buildExpiryReport(data);
    let batches = report.batches.filter((b) => {
      const phc = phcMap.get(b.phcId);
      return canAccessPhc(req.user, b.phcId, phc?.district);
    });

    if (req.query.phcId) {
      batches = batches.filter((b) => b.phcId === req.query.phcId);
    }
    if (req.query.medicineId) {
      batches = batches.filter((b) => b.medicineId === req.query.medicineId);
    }

    res.json({
      dataSource: data.dataSource,
      batches,
    });
  } catch (err) {
    next(err);
  }
});

router.post('/', async (req, res, next) => {
  try {
    const { batchNumber, phcId, medicineId, quantity, manufacturingDate, expiryDate } = req.body;
    const targetPhcId = req.user.role === 'DISTRICT_ADMIN' ? phcId || req.user.phcId : req.user.phcId;

    if (phcId && phcId !== targetPhcId && req.user.role !== 'DISTRICT_ADMIN') {
      return res.status(403).json({
        error: `Forbidden: Cannot register batches for another PHC (${phcId}).`,
      });
    }

    if (!batchNumber || !targetPhcId || !medicineId || quantity === undefined || !manufacturingDate || !expiryDate) {
      return res.status(400).json({
        error: 'batchNumber, phcId, medicineId, quantity, manufacturingDate, and expiryDate are required',
      });
    }

    const data = await getAllData();
    const phc = data.phcs.find((p) => p.id === targetPhcId);
    if (!canAccessPhc(req.user, targetPhcId, phc?.district)) {
      return res.status(403).json({ error: 'Forbidden: Target PHC is outside your authorization.' });
    }

    const created = await createBatch({
      ...req.body,
      phcId: targetPhcId,
    });

    await addAuditLog({
      actorUserId: req.user.id,
      actorEmail: req.user.email,
      actorRole: req.user.role,
      phcId: targetPhcId,
      district: phc?.district || req.user.district,
      action: 'BATCH_CREATED',
      entityType: 'BATCH',
      entityId: created.batchNumber,
      details: { medicineId, quantity: created.quantity },
    });

    res.status(201).json(created);
  } catch (err) {
    next(err);
  }
});

router.patch('/:id', async (req, res, next) => {
  try {
    const data = await getAllData();
    const batch = data.batches.find((b) => b.id === req.params.id);
    if (!batch) return res.status(404).json({ error: 'Batch not found.' });

    const phc = data.phcs.find((p) => p.id === batch.phcId);
    if (!canAccessPhc(req.user, batch.phcId, phc?.district)) {
      return res.status(403).json({
        error: `Forbidden: You cannot modify batches belonging to ${batch.phcId}.`,
      });
    }

    const updated = await updateBatch(req.params.id, req.body);
    await addAuditLog({
      actorUserId: req.user.id,
      actorEmail: req.user.email,
      actorRole: req.user.role,
      phcId: batch.phcId,
      district: phc?.district || req.user.district,
      action: 'BATCH_UPDATED',
      entityType: 'BATCH',
      entityId: updated.batchNumber,
      details: { quantity: updated.quantity },
    });
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

export default router;
