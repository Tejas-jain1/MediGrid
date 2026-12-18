import express from 'express';
import {
  getAllData,
  createSurplusOfferRecord,
  updateSurplusOfferRecord,
  addAuditLog,
} from '../db/repository.js';
import { calculateDaysRemaining } from '../services/expiryService.js';
import { runMatchingForOffer } from '../services/matchingService.js';
import { requireAuth, normalizeRole } from '../middleware/auth.js';

const router = express.Router();
router.use(requireAuth);

router.get('/', async (req, res, next) => {
  try {
    const data = await getAllData();
    let list = data.surplusOffers;

    if (normalizeRole(req.user.role) === 'super_admin') {
      // Super Admin sees all surplus offers
    } else if (req.query.scope === 'mine') {
      list = list.filter((o) => o.phcId === req.user.phcId);
    } else {
      list = list.filter(
        (o) =>
          o.phcId === req.user.phcId ||
          ['Available', 'Partially Reserved'].includes(o.status)
      );
    }

    res.json({ offers: list });
  } catch (err) {
    next(err);
  }
});

router.post('/', async (req, res, next) => {
  try {
    const {
      batchId,
      surplusQuantity,
      minStockRetain,
      offerValidUntil,
      priority,
      notes,
      status,
    } = req.body;

    if (!batchId || !surplusQuantity || !offerValidUntil) {
      return res.status(400).json({
        error: 'batchId, surplusQuantity, and offerValidUntil are required.',
      });
    }

    const qty = Number(surplusQuantity);
    const retain = Math.max(0, Number(minStockRetain ?? 0));
    if (!Number.isFinite(qty) || qty <= 0) {
      return res.status(400).json({ error: 'Surplus quantity must be greater than zero.' });
    }

    const data = await getAllData();
    const batch = data.batches.find((b) => b.id === batchId);
    if (!batch) return res.status(404).json({ error: 'Selected batch not found.' });

    // Strict ownership check: user can only offer batches belonging to their own PHC
    if (batch.phcId !== req.user.phcId) {
      return res.status(403).json({
        error: 'You can only publish surplus offers from your own PHC inventory batches.',
      });
    }

    // Rule 1: Do not allow expired medicine offers
    const daysToExpiry = calculateDaysRemaining(batch.expiryDate);
    if (daysToExpiry <= 0) {
      return res.status(400).json({
        error: `Cannot offer expired batch ${batch.batchNumber} (expired on ${batch.expiryDate}).`,
      });
    }

    // Rule 2: Compute total usable stock for this medicine at this PHC and unreserved batch quantity
    const med = data.medicines.find((m) => m.id === batch.medicineId);
    if (!med) return res.status(404).json({ error: 'Medicine catalog item not found.' });

    const batchUnreserved = batch.quantity - (batch.reservedQuantity || 0);
    const totalPhcUsable = data.batches
      .filter(
        (b) =>
          b.phcId === req.user.phcId &&
          b.medicineId === med.id &&
          calculateDaysRemaining(b.expiryDate) > 0
      )
      .reduce((sum, b) => sum + (b.quantity - (b.reservedQuantity || 0)), 0);

    // Account for existing active unreserved offers on the same batch
    const alreadyOfferedOnBatch = data.surplusOffers
      .filter(
        (o) =>
          o.batchId === batch.id &&
          ['Available', 'Partially Reserved', 'Transfer Pending'].includes(o.status)
      )
      .reduce((sum, o) => sum + Math.max(0, o.surplusQuantity - (o.reservedQuantity || 0)), 0);

    const maxEligibleFromBatch = Math.max(0, batchUnreserved - alreadyOfferedOnBatch);
    const maxAboveSafety = Math.max(0, totalPhcUsable - alreadyOfferedOnBatch - retain);
    const maxEligible = Math.min(maxEligibleFromBatch, maxAboveSafety);

    if (qty > maxEligible) {
      return res.status(400).json({
        error: `Cannot offer ${qty} ${med.unit}. Maximum eligible surplus is ${maxEligible} ${med.unit} (Batch unreserved: ${maxEligibleFromBatch}, Safety stock retained: ${retain}).`,
      });
    }

    const phc = data.phcs.find((p) => p.id === req.user.phcId);
    const targetStatus = status === 'Draft' ? 'Draft' : 'Available';

    const created = await createSurplusOfferRecord({
      phcId: req.user.phcId,
      phcName: phc?.name || req.user.phcName,
      district: phc?.district || req.user.district,
      createdBy: req.user.id,
      medicineId: med.id,
      medicineName: med.name,
      genericName: med.genericName,
      strength: med.strength,
      dosageForm: med.dosageForm,
      surplusQuantity: qty,
      unit: med.unit,
      batchId: batch.id,
      batchNumber: batch.batchNumber,
      manufacturingDate: batch.manufacturingDate,
      expiryDate: batch.expiryDate,
      minStockRetain: retain,
      offerValidUntil,
      priority: ['Low', 'Medium', 'High', 'Critical'].includes(priority) ? priority : 'Medium',
      notes: (notes || '').trim(),
      status: targetStatus,
    });

    let matches = [];
    if (targetStatus === 'Available') {
      matches = await runMatchingForOffer(created.id);
    }

    await addAuditLog({
      actorUserId: req.user.id,
      actorEmail: req.user.email,
      actorRole: req.user.role,
      phcId: req.user.phcId,
      district: req.user.district,
      action: targetStatus === 'Draft' ? 'SURPLUS_SAVED_DRAFT' : 'SURPLUS_PUBLISHED',
      entityType: 'SURPLUS_OFFER',
      entityId: created.id,
      details: { batchNumber: batch.batchNumber, surplusQuantity: qty, matchesFound: matches.length },
    });

    res.status(201).json({ offer: created, matches });
  } catch (err) {
    next(err);
  }
});

router.patch('/:id', async (req, res, next) => {
  try {
    const data = await getAllData();
    const existing = data.surplusOffers.find((o) => o.id === req.params.id);
    if (!existing) return res.status(404).json({ error: 'Surplus offer not found.' });

    if (existing.phcId !== req.user.phcId && normalizeRole(req.user.role) !== 'super_admin') {
      return res.status(403).json({ error: 'Cannot modify another PHC surplus offer.' });
    }

    const updated = await updateSurplusOfferRecord(existing.id, {
      ...(req.body.offerValidUntil !== undefined ? { offerValidUntil: req.body.offerValidUntil } : {}),
      ...(req.body.priority !== undefined ? { priority: req.body.priority } : {}),
      ...(req.body.notes !== undefined ? { notes: req.body.notes } : {}),
      ...(req.body.status !== undefined ? { status: req.body.status } : {}),
    });

    let matches = [];
    if (updated.status === 'Available') {
      matches = await runMatchingForOffer(updated.id);
    }

    res.json({ offer: updated, matches });
  } catch (err) {
    next(err);
  }
});

router.post('/:id/cancel', async (req, res, next) => {
  try {
    const data = await getAllData();
    const existing = data.surplusOffers.find((o) => o.id === req.params.id);
    if (!existing) return res.status(404).json({ error: 'Surplus offer not found.' });

    if (existing.phcId !== req.user.phcId && normalizeRole(req.user.role) !== 'super_admin') {
      return res.status(403).json({ error: 'Cannot cancel another PHC surplus offer.' });
    }
    if ((existing.reservedQuantity || 0) > 0) {
      return res.status(400).json({
        error: 'Cannot cancel an offer with reserved exchanges. Cancel or reject active exchanges first.',
      });
    }

    const updated = await updateSurplusOfferRecord(existing.id, { status: 'Cancelled' });
    await addAuditLog({
      actorUserId: req.user.id,
      actorEmail: req.user.email,
      actorRole: req.user.role,
      phcId: req.user.phcId,
      district: req.user.district,
      action: 'SURPLUS_CANCELLED',
      entityType: 'SURPLUS_OFFER',
      entityId: existing.id,
    });
    res.json({ offer: updated });
  } catch (err) {
    next(err);
  }
});

export default router;
