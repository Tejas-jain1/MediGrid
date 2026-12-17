import {
  getAllData,
  syncComputedRecommendations,
  reviewRedistributionRecommendation,
  executeRedistributionTransfer,
  dismissRedistributionRecommendation,
  addAuditLog,
  createNotification,
} from '../db/repository.js';
import { buildForecasts } from '../services/forecastService.js';
import { buildRedistributionRecommendations } from '../services/redistributionService.js';
import { canAccessPhc, normalizeRole } from '../middleware/auth.js';

function mergePersistedRecommendations(computed, stored = []) {
  const storedByKey = new Map(stored.map((r) => [r.recommendationKey, r]));
  return computed
    .map((rec) => {
      const persisted = storedByKey.get(rec.recommendationKey);
      return {
        ...rec,
        id: persisted?.id || rec.recommendationKey,
        status: persisted?.status || 'pending',
        reviewedBy: persisted?.reviewedBy || null,
        reviewedAt: persisted?.reviewedAt || null,
        rejectionReason: persisted?.rejectionReason || '',
      };
    })
    .filter((rec) => !['executed', 'dismissed', 'rejected'].includes(rec.status));
}

function inUserScope(user, fromId, toId) {
  if (normalizeRole(user.role) === 'super_admin') return true;
  return fromId === user.phcId || toId === user.phcId;
}

export async function listRedistributions(req, res, next) {
  try {
    const scenario = req.query.scenario || 'baseline';
    const data = await getAllData();
    const forecastResult = buildForecasts(data, scenario);
    const result = buildRedistributionRecommendations(data, forecastResult);
    await syncComputedRecommendations(result.recommendations);

    const refreshed = await getAllData();
    const merged = mergePersistedRecommendations(
      result.recommendations,
      refreshed.redistributionRecommendations
    );
    const recommendations = merged.filter((r) => inUserScope(req.user, r.fromPhcId, r.toPhcId));
    const transferLogs = result.transferLogs.filter((t) =>
      inUserScope(req.user, t.fromPhcId, t.toPhcId)
    );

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
}

export async function recommendRedistributions(req, res, next) {
  try {
    const scenario = req.body.scenario || req.query.scenario || 'baseline';
    const data = await getAllData();
    const forecastResult = buildForecasts(data, scenario);
    const result = buildRedistributionRecommendations(data, forecastResult);
    await syncComputedRecommendations(result.recommendations);

    const refreshed = await getAllData();
    const merged = mergePersistedRecommendations(
      result.recommendations,
      refreshed.redistributionRecommendations
    ).filter((r) => inUserScope(req.user, r.fromPhcId, r.toPhcId));

    for (const rec of merged.slice(0, 5)) {
      if (rec.status === 'pending') {
        await createNotification({
          recipientPhcId: rec.toPhcId,
          senderPhcId: rec.fromPhcId,
          title: `Redistribution Available: ${rec.medicineName}`,
          message: `${rec.fromPhcName} can transfer ${rec.suggestedQuantity} ${rec.unit} (batch ${rec.batchNumber}) to relieve ${rec.toPhcName}.`,
          notificationType: 'REDISTRIBUTION_RECOMMENDED',
        });
      }
    }

    res.status(201).json({
      dataSource: data.dataSource,
      generatedCount: merged.length,
      recommendations: merged,
    });
  } catch (err) {
    next(err);
  }
}

async function resolveTargetRecommendation(idOrKey, scenario = 'baseline') {
  const data = await getAllData();
  const stored = (data.redistributionRecommendations || []).find(
    (r) => r.id === idOrKey || r.recommendationKey === idOrKey
  );
  const forecastResult = buildForecasts(data, scenario);
  const computed = buildRedistributionRecommendations(data, forecastResult).recommendations;
  const candidate = computed.find(
    (r) =>
      r.recommendationKey === idOrKey ||
      (stored && r.recommendationKey === stored.recommendationKey)
  );
  return { data, stored, candidate };
}

export async function approveRecommendation(req, res, next) {
  try {
    const { stored, candidate } = await resolveTargetRecommendation(req.params.id);
    const rec = stored || candidate;
    if (!rec) return res.status(404).json({ error: 'Recommendation not found' });

    if (!canAccessPhc(req.user, rec.fromPhcId) && !canAccessPhc(req.user, rec.toPhcId)) {
      return res.status(403).json({
        error: 'Forbidden: You can only approve redistributions involving your authorized PHC.',
      });
    }

    const updated = await reviewRedistributionRecommendation(req.params.id, {
      status: 'approved',
      reviewerUserId: req.user.id,
      candidateRec: candidate,
    });

    await createNotification({
      recipientPhcId: updated.fromPhcId,
      senderPhcId: updated.toPhcId,
      title: `Transfer Approved (${updated.batchNumber})`,
      message: `Redistribution of ${updated.suggestedQuantity} units (${updated.recommendationKey}) approved by ${req.user.fullName}. Ready for execution.`,
      notificationType: 'REDISTRIBUTION_APPROVED',
    });

    await addAuditLog({
      actorUserId: req.user.id,
      actorEmail: req.user.email,
      actorRole: req.user.role,
      phcId: req.user.phcId,
      district: req.user.district,
      action: 'REDISTRIBUTION_APPROVED',
      entityType: 'REDISTRIBUTION_RECOMMENDATION',
      entityId: updated.id,
    });

    res.json({ ok: true, recommendation: updated });
  } catch (err) {
    next(err);
  }
}

export async function rejectRecommendation(req, res, next) {
  try {
    const { stored, candidate } = await resolveTargetRecommendation(req.params.id);
    const rec = stored || candidate;
    if (!rec) return res.status(404).json({ error: 'Recommendation not found' });

    if (!canAccessPhc(req.user, rec.fromPhcId) && !canAccessPhc(req.user, rec.toPhcId)) {
      return res.status(403).json({
        error: 'Forbidden: You can only reject redistributions involving your authorized PHC.',
      });
    }

    const updated = await reviewRedistributionRecommendation(req.params.id, {
      status: 'rejected',
      reviewerUserId: req.user.id,
      reason: req.body?.reason || 'Rejected by administrator',
      candidateRec: candidate,
    });

    await addAuditLog({
      actorUserId: req.user.id,
      actorEmail: req.user.email,
      actorRole: req.user.role,
      phcId: req.user.phcId,
      district: req.user.district,
      action: 'REDISTRIBUTION_REJECTED',
      entityType: 'REDISTRIBUTION_RECOMMENDATION',
      entityId: updated.id,
      details: { reason: updated.rejectionReason },
    });

    res.json({ ok: true, recommendation: updated });
  } catch (err) {
    next(err);
  }
}

export async function executeRecommendationById(req, res, next) {
  try {
    const { stored, candidate } = await resolveTargetRecommendation(req.params.id);
    const rec = stored || candidate;
    if (!rec) return res.status(404).json({ error: 'Recommendation not found' });

    const authorized =
      canAccessPhc(req.user, rec.fromPhcId) || canAccessPhc(req.user, rec.toPhcId);
    if (!authorized) {
      return res.status(403).json({
        error: 'Forbidden: You can only execute transfers involving your authorized PHC.',
      });
    }

    const log = await executeRedistributionTransfer({
      recommendationId: stored?.id || null,
      recommendationKey: rec.recommendationKey,
      fromPhcId: rec.fromPhcId,
      toPhcId: rec.toPhcId,
      medicineId: rec.medicineId,
      batchId: rec.batchId,
      batchNumber: rec.batchNumber,
      quantity: rec.suggestedQuantity,
      reason: req.body?.reason || rec.rationale,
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
    next(err);
  }
}

export async function executeTransferLegacy(req, res, next) {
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
    next(err);
  }
}

export async function dismissRecommendationLegacy(req, res, next) {
  try {
    const authorized =
      !req.body.fromPhcId ||
      canAccessPhc(req.user, req.body.fromPhcId) ||
      canAccessPhc(req.user, req.body.toPhcId);
    if (!authorized) {
      return res.status(403).json({ error: 'Forbidden: Outside your authorized PHC scope.' });
    }
    const log = await dismissRedistributionRecommendation({
      ...req.body,
      actorUserId: req.user.id,
    });
    res.status(201).json({ ok: true, transferLog: log });
  } catch (err) {
    next(err);
  }
}

export async function getRedistributionHistory(req, res, next) {
  try {
    const data = await getAllData();
    const forecastResult = buildForecasts(data, req.query.scenario || 'baseline');
    const result = buildRedistributionRecommendations(data, forecastResult);
    const history = result.transferLogs.filter((t) =>
      inUserScope(req.user, t.fromPhcId, t.toPhcId)
    );
    res.json({
      dataSource: data.dataSource,
      history,
    });
  } catch (err) {
    next(err);
  }
}
