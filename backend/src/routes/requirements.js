import express from 'express';
import {
  getAllData,
  createRequirementRecord,
  updateRequirementRecord,
  addAuditLog,
} from '../db/repository.js';
import { calculateDaysRemaining } from '../services/expiryService.js';
import { runMatchingForRequirement } from '../services/matchingService.js';
import { requireAuth } from '../middleware/auth.js';

const router = express.Router();
router.use(requireAuth);

router.get('/', async (req, res, next) => {
  try {
    const data = await getAllData();
    let list = data.requirements;

    if (req.user.role === 'DISTRICT_ADMIN') {
      list = list.filter(
        (r) =>
          r.district.toLowerCase() === req.user.district.toLowerCase() ||
          data.matches.some(
            (m) =>
              m.requirementId === r.id &&
              data.phcs.some(
                (p) =>
                  p.id === m.sellerPhcId &&
                  p.district.toLowerCase() === req.user.district.toLowerCase()
              )
          )
      );
    } else if (req.query.scope === 'mine') {
      list = list.filter((r) => r.phcId === req.user.phcId);
    } else {
      // Own requirements (all statuses including Draft) + other PHCs' open/active requirements
      list = list.filter(
        (r) =>
          r.phcId === req.user.phcId ||
          ['Open', 'Matching Found', 'Request Sent', 'Partially Fulfilled'].includes(r.status)
      );
    }

    res.json({ requirements: list });
  } catch (err) {
    next(err);
  }
});

router.post('/', async (req, res, next) => {
  try {
    const {
      medicineId,
      requiredQuantity,
      requiredByDate,
      priority,
      reason,
      notes,
      status,
    } = req.body;

    if (!medicineId || !requiredQuantity || !requiredByDate || !reason) {
      return res.status(400).json({
        error: 'medicineId, requiredQuantity, requiredByDate, and reason are required.',
      });
    }

    const qty = Number(requiredQuantity);
    if (!Number.isFinite(qty) || qty <= 0) {
      return res.status(400).json({ error: 'Required quantity must be greater than zero.' });
    }

    const data = await getAllData();
    const med = data.medicines.find((m) => m.id === medicineId);
    if (!med) return res.status(404).json({ error: 'Selected medicine not found in catalog.' });

    const phc = data.phcs.find((p) => p.id === req.user.phcId);
    const phcId = phc?.id || req.user.phcId;
    const phcName = phc?.name || req.user.phcName;
    const district = phc?.district || req.user.district;

    // Server-computed current usable stock at user's PHC
    const currentStock = data.batches
      .filter(
        (b) =>
          b.phcId === phcId &&
          b.medicineId === med.id &&
          calculateDaysRemaining(b.expiryDate) > 0
      )
      .reduce((sum, b) => sum + b.quantity, 0);

    const targetStatus = status === 'Draft' ? 'Draft' : 'Open';
    const created = await createRequirementRecord({
      phcId,
      phcName,
      district,
      createdBy: req.user.id,
      medicineId: med.id,
      medicineName: med.name,
      genericName: med.genericName,
      strength: req.body.strength || med.strength,
      dosageForm: req.body.dosageForm || med.dosageForm,
      requiredQuantity: qty,
      unit: req.body.unit || med.unit,
      currentStock,
      minRequiredStock: Number(req.body.minRequiredStock ?? med.minStockThreshold),
      requiredByDate,
      priority: ['Low', 'Medium', 'High', 'Critical'].includes(priority) ? priority : 'Medium',
      reason: reason.trim(),
      notes: (notes || '').trim(),
      status: targetStatus,
    });

    let matches = [];
    if (targetStatus === 'Open') {
      matches = await runMatchingForRequirement(created.id);
    }

    await addAuditLog({
      actorUserId: req.user.id,
      actorEmail: req.user.email,
      actorRole: req.user.role,
      phcId,
      district,
      action: targetStatus === 'Draft' ? 'REQUIREMENT_SAVED_DRAFT' : 'REQUIREMENT_SUBMITTED',
      entityType: 'REQUIREMENT',
      entityId: created.id,
      details: { medicineId: med.id, requiredQuantity: qty, matchesFound: matches.length },
    });

    const refreshed = (await getAllData()).requirements.find((r) => r.id === created.id) || created;
    res.status(201).json({ requirement: refreshed, matches });
  } catch (err) {
    next(err);
  }
});

router.patch('/:id', async (req, res, next) => {
  try {
    const data = await getAllData();
    const existing = data.requirements.find((r) => r.id === req.params.id);
    if (!existing) return res.status(404).json({ error: 'Requirement not found.' });

    if (existing.phcId !== req.user.phcId && req.user.role !== 'DISTRICT_ADMIN') {
      return res.status(403).json({ error: 'Cannot modify another PHC requirement.' });
    }

    const updated = await updateRequirementRecord(existing.id, {
      ...(req.body.requiredQuantity !== undefined
        ? { requiredQuantity: Number(req.body.requiredQuantity) }
        : {}),
      ...(req.body.priority !== undefined ? { priority: req.body.priority } : {}),
      ...(req.body.requiredByDate !== undefined ? { requiredByDate: req.body.requiredByDate } : {}),
      ...(req.body.reason !== undefined ? { reason: req.body.reason } : {}),
      ...(req.body.notes !== undefined ? { notes: req.body.notes } : {}),
      ...(req.body.status !== undefined ? { status: req.body.status } : {}),
    });

    let matches = [];
    if (updated.status === 'Open') {
      matches = await runMatchingForRequirement(updated.id);
    }

    const refreshed = (await getAllData()).requirements.find((r) => r.id === updated.id) || updated;
    res.json({ requirement: refreshed, matches });
  } catch (err) {
    next(err);
  }
});

router.post('/:id/cancel', async (req, res, next) => {
  try {
    const data = await getAllData();
    const existing = data.requirements.find((r) => r.id === req.params.id);
    if (!existing) return res.status(404).json({ error: 'Requirement not found.' });

    if (existing.phcId !== req.user.phcId && req.user.role !== 'DISTRICT_ADMIN') {
      return res.status(403).json({ error: 'Cannot cancel another PHC requirement.' });
    }

    const updated = await updateRequirementRecord(existing.id, { status: 'Cancelled' });
    await addAuditLog({
      actorUserId: req.user.id,
      actorEmail: req.user.email,
      actorRole: req.user.role,
      phcId: req.user.phcId,
      district: req.user.district,
      action: 'REQUIREMENT_CANCELLED',
      entityType: 'REQUIREMENT',
      entityId: existing.id,
    });
    res.json({ requirement: updated });
  } catch (err) {
    next(err);
  }
});

export default router;
