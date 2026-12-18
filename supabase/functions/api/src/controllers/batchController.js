import {
  getAllData,
  createBatch,
  updateBatch,
  addAuditLog,
  createNotification,
} from '../db/repository.js';
import { buildExpiryReport } from '../services/expiryService.js';
import { canAccessPhc, normalizeRole } from '../middleware/auth.js';

export async function listBatches(req, res, next) {
  try {
    const data = await getAllData();
    if (req.query.phcId && !canAccessPhc(req.user, req.query.phcId)) {
      return res.status(403).json({
        error: `Forbidden: Cannot view batches for PHC ${req.query.phcId}.`,
      });
    }

    const report = buildExpiryReport(data);
    let batches = report.batches.filter((b) => canAccessPhc(req.user, b.phcId));

    if (req.query.phcId) {
      batches = batches.filter((b) => b.phcId === req.query.phcId);
    }
    if (req.query.medicineId) {
      batches = batches.filter((b) => b.medicineId === req.query.medicineId);
    }
    if (req.query.status) {
      batches = batches.filter(
        (b) => b.alertLevel.toLowerCase() === String(req.query.status).toLowerCase()
      );
    }

    res.json({
      dataSource: data.dataSource,
      batches,
    });
  } catch (err) {
    next(err);
  }
}

export async function getBatchesExpiry(req, res, next) {
  try {
    const data = await getAllData();
    const report = buildExpiryReport(data);
    const batches = report.batches.filter(
      (b) => canAccessPhc(req.user, b.phcId) && b.alertLevel !== 'Safe'
    );
    res.json({
      dataSource: data.dataSource,
      batches,
    });
  } catch (err) {
    next(err);
  }
}

export async function getBatchById(req, res, next) {
  try {
    const data = await getAllData();
    const report = buildExpiryReport(data);
    const batch = report.batches.find((b) => b.id === req.params.id);
    if (!batch) return res.status(404).json({ error: 'Batch not found.' });

    if (!canAccessPhc(req.user, batch.phcId)) {
      return res.status(403).json({
        error: `Forbidden: Cannot access batches belonging to ${batch.phcId}.`,
      });
    }

    res.json({ dataSource: data.dataSource, batch });
  } catch (err) {
    next(err);
  }
}

export async function createBatchHandler(req, res, next) {
  try {
    const { phcId, medicineId } = req.body;
    const isSuperAdmin = normalizeRole(req.user.role) === 'super_admin';
    const targetPhcId = isSuperAdmin ? phcId || req.user.phcId : req.user.phcId;

    if (phcId && phcId !== targetPhcId && !isSuperAdmin) {
      return res.status(403).json({
        error: `Forbidden: Cannot register batches for another PHC (${phcId}).`,
      });
    }

    const data = await getAllData();
    const phc = data.phcs.find((p) => p.id === targetPhcId);
    if (!canAccessPhc(req.user, targetPhcId)) {
      return res.status(403).json({ error: 'Forbidden: Target PHC is outside your authorization.' });
    }

    const created = await createBatch({
      ...req.body,
      phcId: targetPhcId,
    });

    const daysLeft = Math.ceil(
      (new Date(created.expiryDate).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) /
        86400000
    );
    if (daysLeft <= 30 && created.quantity > 0) {
      const med = data.medicines.find((m) => m.id === medicineId);
      await createNotification({
        recipientPhcId: targetPhcId,
        senderPhcId: targetPhcId,
        title:
          daysLeft <= 0
            ? `Expired Batch Registered: ${created.batchNumber}`
            : `Near-Expiry Batch Alert: ${created.batchNumber}`,
        message: `${med?.name || medicineId} batch ${created.batchNumber} (${created.quantity} units) ${
          daysLeft <= 0 ? 'is expired' : `expires in ${daysLeft} days`
        }.`,
        notificationType: daysLeft <= 0 ? 'EXPIRY_EXPIRED' : 'EXPIRY_CRITICAL',
      });
    }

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
}

export async function updateBatchHandler(req, res, next) {
  try {
    const data = await getAllData();
    const batch = data.batches.find((b) => b.id === req.params.id);
    if (!batch) return res.status(404).json({ error: 'Batch not found.' });

    const phc = data.phcs.find((p) => p.id === batch.phcId);
    if (!canAccessPhc(req.user, batch.phcId)) {
      return res.status(403).json({
        error: `Forbidden: You cannot modify batches belonging to ${batch.phcId}.`,
      });
    }

    const updated = await updateBatch(req.params.id, req.body);

    const med = data.medicines.find((m) => m.id === updated.medicineId);
    if (med && updated.quantity < med.minStockThreshold * 0.5) {
      await createNotification({
        recipientPhcId: updated.phcId,
        senderPhcId: updated.phcId,
        title: `Critical Low Stock Alert: ${med.name}`,
        message: `Batch ${updated.batchNumber} at ${phc?.name || updated.phcId} adjusted to ${updated.quantity} ${med.unit}. Review forecast & redistribution options.`,
        notificationType: 'STOCK_CRITICAL',
      });
    }

    await addAuditLog({
      actorUserId: req.user.id,
      actorEmail: req.user.email,
      actorRole: req.user.role,
      phcId: batch.phcId,
      district: phc?.district || req.user.district,
      action: 'BATCH_UPDATED',
      entityType: 'BATCH',
      entityId: updated.batchNumber,
      details: req.body,
    });

    res.json(updated);
  } catch (err) {
    next(err);
  }
}
